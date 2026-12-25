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
   Kısıt: kutuları eksen-hizalı okur. AÇILAMAYAN yere menteşe konmaz: dönmüş (açılı) kapak · menteşe kenarı gönyeli olmayan kapak (kendi düzleminde
   dönmüş, eğik ya da 45° kesilmiş kenar) · dönmüş (açılı) taşıyıcı panel. Kenarın yalnız bir kısmı gönyeliyse menteşeler o kısma dizilir.
   8) KULPLAR (dosyanın sonunda): kulp = model + kapaktaki delikler · yer şablonu ayrı; kulp menteşenin karşı kenarına göre yerleşir.
   7) KALKAR KAPAK MEKANİZMALARI (dosyanın sonunda): katlanarak kalkar · piston / makas · tek kalkar — kütüphane, çözüm, delikler; kalkar /
      katlanır kapağın MENTEŞESİNİ mekanizma yönetir (`liftHingeRule`: yok · setten · mekanizmanın kendi delik ölçüleri). */
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  type CavityBox, type DoorGroup, type DoorHandleSpec, type DoorHingeSpec, type DoorLiftSpec, type DoorType, type GapSpec, type Handle, type HandleCat, type HandleHole, type HandleKind, type HandlePlace, type HandlePoint, type HandleRule, type HandleShape, type Hinge, type HingeHoles, type HingeKind, type HingeLayoutMode, type HingePlate,
  type HingeRange, type HingeSet, type HingeSpot, type Lift, type LiftHingeMode, type LiftHole, type LiftKind, type LiftRef, type Shape, childPanelsOf, panelOfVf, placementOf, requestRebuild, shapeById, useAppStore,
} from './store';
import { type Vec3, genId, localBboxOf, panelIsTiltedSlab, round1, cloneJson as clone } from './Geometry';
import { applyGapEditProportional, cycleGapMode, panelLocalBox, planeAxes, rescaleGaps } from './PanelGroupService';
import { doorLeafMembers, doorLeaves, isDoorPanel } from './DoorService';
import { HANDLES_ID, HANDLE_PLACES_ID, HINGES_ID, HINGE_SETS_ID, HOLE_MOUTH, LIFTS_ID, type HoleCutter, holeCutterOf, libraryPut, ltxt as txt } from './AccessoryService';

type St = ReturnType<typeof useAppStore.getState>;
type Ax = 0 | 1 | 2;
type Sg = 1 | -1;
type P2 = [number, number];
/** Sayı alanı: sonlu değilse `d`, değilse [min, max] aralığına kıstırılır (askı servisi de kullanır). */
export function num(v: unknown, d: number, min = 0, max = 1e5): number { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; }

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
  /** menteşe kenarının GÖNYELİ kısımları, kenar boyunca [baş, son] (kapağın alt / sol ucundan); boş = kenar gönyeli değil · null = ağ okunamadı (denetlenmez) */ square: P2[] | null;
  set: HingeSet | null; /** kapak grubunda menteşe kapalı ya da bu kapakta kapalı */ off: boolean; spec: DoorHingeSpec | undefined; custom: boolean;
  autoKind: HingeKind | null; kind: HingeKind; hinge: Hinge | null; mount: HingeMount | null; layout: HingeDoorLayout;
  /** kalkar / katlanır kapakta menteşeyi MEKANİZMA yönetiyorsa: none = menteşe yok · own = mekanizmanın kendi delik ölçüleri (yoksa null) */ byLift: LiftHingeMode | null;
  /** `notes` = sorunlar (yerleşmeyen / çakışan menteşe) · `infos` = bilgi (kendiliğinden kaydırılan menteşe) */
  items: HingeItem[]; notes: string[]; infos: string[]; error: string | null;
}
/** Parça ağlarını tek ağda birleştirir (indeksli olanlar açılır); liste boşsa null. */
const join = (l: THREE.BufferGeometry[]) => (l.length ? mergeGeometries(l.map(g => (g.index ? g.toNonIndexed() : g)), false) : null);
/** Kutunun ince ekseni · iki kutunun `i` eksenindeki örtüşmesi (askı servisi de kullanır). */
export function thinAxis(b: CavityBox): Ax { const d = [0, 1, 2].map(i => b.max[i] - b.min[i]); return d.indexOf(Math.min(...d)) as Ax; }
export function lap(a: CavityBox, b: CavityBox, i: number): number { return Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]); }
/** `turned` = parça dönmüş (açılı): kutusu gerçek yüzünü göstermez, üstüne menteşe tabanı / mekanizma oturmaz. */
interface Host { vfId: string; box: CavityBox; thin: Ax; door: boolean; turned: boolean }
/** Kapağın bir kenarının GÖNYELİ (dik açılı) kısımları — kenar boyunca [baş, son] aralıkları (`lo` = kapak kutusunun o eksendeki başı).
 *  Gönyeli = kenar yüzü kapağın genişlik eksenine dik ve kutunun kenar çizgisinde duruyor. Kendi düzleminde dönmüş, eğik kesilmiş ya da 45°
 *  (gönyeburun) kenarda bu yüz yoktur: öyle kenarda menteşe ekseni oluşmaz, kapak açılmaz. Dönmüş (açılı) kapakta boş liste; ağ okunamıyorsa ya da
 *  kutu ağla örtüşmüyorsa null (denetim yapılmaz). */
function squareEdgeSpans(panel: Shape, parent: Shape, wa: Ax, ea: Ax, sign: Sg, edge: number, lo: number): P2[] | null {
  const geo = panel.geometry as THREE.BufferGeometry | undefined, pos = geo?.getAttribute?.('position') as THREE.BufferAttribute | undefined;
  if (!geo || !pos || pos.count < 3) return null;
  if (panelIsTiltedSlab(panel)) return [];
  const dw = (panel.position?.[wa] ?? 0) - (parent.position?.[wa] ?? 0), de = (panel.position?.[ea] ?? 0) - (parent.position?.[ea] ?? 0);
  let ext = -Infinity;
  for (let i = 0; i < pos.count; i++) ext = Math.max(ext, sign * pos.getComponent(i, wa));
  if (Math.abs(sign * ext + dw - edge) > 1) return null;
  const idx = geo.getIndex(), n = idx ? idx.count : pos.count, spans: P2[] = [];
  for (let t = 0; t + 2 < n; t += 3) {
    let a = Infinity, b = -Infinity, flat = true;
    for (let k = 0; k < 3 && flat; k++) {
      const v = idx ? idx.getX(t + k) : t + k;
      if (ext - sign * pos.getComponent(v, wa) > 0.5) flat = false;
      else { const e = pos.getComponent(v, ea) + de - lo; a = Math.min(a, e); b = Math.max(b, e); }
    }
    if (flat && b - a > 0.5) spans.push([a, b]);
  }
  spans.sort((x, y) => x[0] - y[0]);
  const out: P2[] = [];
  for (const sp of spans) { const last = out[out.length - 1]; if (last && sp[0] <= last[1] + 1) last[1] = Math.max(last[1], sp[1]); else out.push([sp[0], sp[1]]); }
  return out.map(sp => [round1(sp[0]), round1(sp[1])] as P2);
}

let _memo: { key: unknown[]; map: Map<string, HingeDoor[]> } | null = null;
/** Gövdenin menteşeli kapaklarının çözümü (üye sırasıyla). Depo dizileri değişmedikçe aynı sonuç döner (delik kesicileri panel başına sorar). */
export function bodyHinges(shapeId: string, st: St = useAppStore.getState()): HingeDoor[] {
  const key = [st.shapes, st.doorGroups, st.hinges, st.hingeSets, st.lifts];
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
    if (vfId && box) hosts.push({ vfId, box, thin: thinAxis(box), door: isDoorPanel(p), turned: panelIsTiltedSlab(p) });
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
        const edge = hs.sign > 0 ? box.max[wa] : box.min[wa];
        out.push(solveDoor({
          key: hingeKey(leaf.id, k), groupId: g.id, leafId: leaf.id, leaf: k, vfId, panelId: panel.id, num: first + k + 1, type: leaf.type, box, na, ns, wa, ws, ea,
          edge, square: squareEdgeSpans(panel, parent, wa, ea, hs.sign, edge, box.min[ea]), inner: ns > 0 ? box.min[na] : box.max[na],
          length: round1(box.max[ea] - box.min[ea]), width: round1(box.max[wa] - box.min[wa]), thickness: round1(box.max[na] - box.min[na]), upright: ea === 1,
        }, g, set, hosts, sibling, st));
      }
    }
  }
  return out;
}
type DoorGeo = Pick<HingeDoor, 'key' | 'groupId' | 'leafId' | 'leaf' | 'vfId' | 'panelId' | 'num' | 'type' | 'box' | 'na' | 'ns' | 'wa' | 'ws' | 'ea' | 'edge' | 'inner' | 'length' | 'width' | 'thickness' | 'upright' | 'square'>;
/** Bağlanacak parça: `want` türüne göre aranır (tür yoksa bini durumundan türü de verir). */
function findMount(d: DoorGeo, hosts: Host[], want: HingeKind | null, sibling: string | undefined, withTurned = false): { mount: HingeMount; kind: HingeKind } | null {
  const X = (c: number) => d.ws * (c - d.edge), Z = (c: number) => -d.ns * (c - d.inner);
  const span = (b: CavityBox, ax: Ax, f: (c: number) => number): P2 => { const a = f(b.min[ax]), c = f(b.max[ax]); return [Math.min(a, c), Math.max(a, c)]; };
  const need = Math.min(60, d.length * 0.3), others = hosts.filter(h => h.vfId !== d.vfId && (withTurned || !h.turned));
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
  const spec = g.hinges?.[d.key], rule = liftHingeRule(g, d, st), off = g.hingeSetId === null || !!spec?.off || rule?.mode === 'none';
  const custom = !!spec && (spec.kind != null || spec.hingeId != null || spec.count != null || !!spec.pos?.some(Boolean) || spec.soft != null || !!spec.off || spec.mode != null);
  const auto = findMount(d, hosts, null, sibling), found = spec?.kind ? findMount(d, hosts, spec.kind, sibling) : auto;
  const kind: HingeKind = spec?.kind ?? auto?.kind ?? 'full', mount = found?.mount ?? null;
  const bottom = set?.bottom ?? 100, top = set?.top ?? 100;
  const base = { ...d, set, off, spec, custom, autoKind: auto?.kind ?? null, kind, mount, byLift: rule && rule.mode !== 'set' ? rule.mode : null };
  const none = (error: string | null): HingeDoor => ({ ...base, hinge: null, items: [], notes: [], infos: [], error, layout: { mode: 'even', gaps: [], bottom, top, own: false } });
  if (off) return none(null);
  /* AÇILAMAYAN KAPAK — menteşe HİÇ konmaz (yer işareti de çizilmez), nedeni yazılır: kapak dönmüş (açılı) · menteşe kenarı gönyeli değil (en az bir
     menteşenin — tas + iki vida — sığacağı kadar düz kısım yok) · menteşe yanındaki taşıyıcı panel dönmüş (açılı). */
  const sq = d.square, sqLen = sq ? sq.reduce((a, s) => a + s[1] - s[0], 0) : d.length;
  const blocked = d.thickness > g.thickness + 3 ? 'This door is turned (angled) — it cannot swing, so no hinges are placed'
    : sq && sqLen < Math.min(80, d.length * 0.3) ? 'The hinge edge of this door is not square (turned, slanted or mitred) — it cannot swing there, so no hinges are placed'
    : !mount && findMount(d, hosts, spec?.kind ?? null, sibling, true) ? 'The panel at the hinge side is turned (angled) — hinges cannot be mounted on it' : null;
  if (blocked) return none(blocked);
  const hinge = rule?.hinge ?? (spec?.hingeId ? st.hinges.find(h => h.id === spec.hingeId) : undefined) ?? (set?.byKind[kind] ? st.hinges.find(h => h.id === set.byKind[kind]) : undefined) ?? null;
  const range = set ? hingeRangeFor(set, d.length) : null, count = Math.max(1, Math.min(HINGE_MAX, Math.round(spec?.count ?? range?.count ?? 2)));
  // Dizilim: kapağın kendi dizilimi (`spec.mode`) · yoksa boy aralığınınki (adet aynıysa) · yoksa düz eşit.
  const own = spec?.mode != null, plan = hingeLayoutSpots(d.length, count, bottom, top, own ? spec : range && range.count === count ? range : null, spec?.pos);
  const ats = plan.ats, isFixed = (i: number) => !!spec?.pos?.[i] || plan.mode === 'gaps' || plan.dev[i] !== 0;
  const softOf = (i: number) => spec?.soft?.[i] ?? range?.soft[i] ?? softDefault(count)[i];
  let error: string | null = null;
  if (!set && !rule?.hinge) error = 'No hinge set yet — add one under Accessories › Hinge sets';
  else if (!hinge) error = `The set "${set?.name ?? ''}" has no hinge for ${HINGE_KIND_LABEL[kind].toLowerCase()} doors`;
  else if (!mount) error = spec?.kind ? `Nothing to mount a ${HINGE_KIND_LABEL[kind].toLowerCase()} hinge on at the hinge side` : 'No panel at the hinge side to carry the hinges';
  /* YER DENETİMİ — 0 uygun · 1 arkasında bağlanacak parça yok (parça o yüksekliğe uzanmıyor) · 2 taban delikleri parçanın dışına düşüyor (parça
     yeterince derin değil) · 3 taban bir rafa / panele denk geliyor · 4 kapağın kenarı orada gönyeli değil (eğik / kesik kısım).
     KURTAR: yeri KENDİLİĞİNDEN gelen menteşe 1 / 3 / 4 durumunda en yakın uygun yere kaydırılır (4 mm adımla; uçtaki menteşe önce kapağın ortasına
     doğru, bulunamazsa uca doğru; uca 40 mm'den, komşu menteşeye 60 mm'den fazla yaklaşmaz; 4'te kapak boyunca aranır). Elle verilen yer
     kaydırılmaz — sorunu yazılır. */
  // Gönyeli kısmın İÇ ucuna tas + vidalar kadar pay (kapağın kendi ucunda pay aranmaz: orası eskisi gibi serbest).
  const sqPad = hinge ? Math.max(hinge.cupD, hinge.screwGap) / 2 + 4 : 24;
  const onSquare = (at: number) => !sq || sq.some(s => at >= (s[0] > 1 ? s[0] + sqPad : -1) && at <= (s[1] < d.length - 1 ? s[1] - sqPad : d.length + 1));
  const probe = (at: number): 0 | 1 | 2 | 3 | 4 => {
    if (!hinge || !mount) return 0;
    if (!onSquare(at)) return 4;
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
    for (let step = 4, far = st0 === 4 ? d.length : 240; step <= far; step += 4) { if (end) tries.push(inward * step); else tries.push(step, -step); }
    if (end) for (let step = 4; step <= 60; step += 4) tries.push(-inward * step);
    const hit = tries.find(t => free(at + t));
    if (hit == null) return;
    ats[i] = at + hit;
    infos.push(`Hinge ${i + 1} moved ${Math.abs(hit)} mm ${st0 === 3 ? 'to clear a panel' : st0 === 4 ? 'onto the square part of the door edge' : 'to sit on the panel behind it'}`);
  });
  const PROBLEM = ['', 'no panel behind it', 'the mounting holes fall off the panel', 'meets a shelf or panel — move it', 'the door edge is not square there'];
  const notes: string[] = [], items: HingeItem[] = ats.map((at, i) => {
    const state = error ? 0 : probe(at), note = state ? `Hinge ${i + 1}: ${PROBLEM[state]}` : null;
    if (note) notes.push(note);
    const fixed = isFixed(i);
    return { i, at: round1(at), soft: !!softOf(i), spot: spec?.pos?.[i] ?? null, ok: !error && state !== 1 && state !== 2 && state !== 4, note, base: round1(plan.base[i]), dev: fixed && plan.mode === 'even' ? round1(at - plan.base[i]) : 0, fixed };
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
  // + kalkar mekanizmalarının delikleri (aynı yenileme yolu)
  for (const d of bodyLifts(shapeId, st)) {
    if (d.off || d.error) continue;
    for (const sp of d.spots) for (const x of [...sp.body, ...sp.door]) if (x.ok) parts.push(`L${x.center.map(round1).join(',')}/${x.d}/${x.depth}`);
  }
  // + kulp delikleri
  for (const d of bodyHandles(shapeId, st)) {
    if (d.error || !d.handle) continue;
    for (const sp of d.spots) for (const x of sp.holes) if (x.ok) parts.push(`K${x.center.map(round1).join(',')}/${x.d}/${x.depth}`);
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
/** Kapaklı bir gövdenin yerleşim tipi (alt / üst dolap) ya da yüksekliği değişti: kendiliğinden kulp noktası — ve deliği — yer değiştirebilir. */
const handleLevelChanged = (st: St, prev: St): boolean => st.shapes !== prev.shapes && st.doorGroups.some(g => {
  const a = shapeById(g.shapeId, st.shapes), b = shapeById(g.shapeId, prev.shapes);
  return !!a && !!b && a !== b && (placementOf(a) !== placementOf(b) || a.position?.[1] !== b.position?.[1]);
});
useAppStore.subscribe((st, prev) => {
  if (_queued || (st.doorGroups === prev.doorGroups && st.hinges === prev.hinges && st.hingeSets === prev.hingeSets && st.lifts === prev.lifts && st.handles === prev.handles && st.handlePlaces === prev.handlePlaces && !handleLevelChanged(st, prev))) return;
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
function hingeSolid(h: Hinge, c: HingeCtx): Record<HingeTone, THREE.BufferGeometry[]> {
  const out: Record<HingeTone, THREE.BufferGeometry[]> = { metal: [], dark: [], screw: [], soft: [] };
  const wide = h.kind === 'wide', pt = wide ? 11.5 : 6.6, aT = wide ? 24 : 15, hw = wide ? 12.5 : 8, bf = h.bodyFront, cr = h.cupD / 2;
  // KAPAK YÜZÜ (X–Y, kalınlık +Z) · BAĞLANTI YÜZÜ (s boyunca d, Y, kalınlık n yönünde)
  const doorB = new THREE.Matrix4();
  const faceB = new THREE.Matrix4().makeBasis(new THREE.Vector3(c.d[0], 0, c.d[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(c.n[0], 0, c.n[1])).setPosition(c.F[0], 0, c.F[1]);
  const FP = (s: number, y: number, o: number): Vec3 => [c.F[0] + c.d[0] * s + c.n[0] * o, y, c.F[1] + c.d[1] * s + c.n[1] * o];
  // 1) TAS + kapak yüzünde flanş (kulaklar vida deliklerinin çevresinde) + flanşın tas çevresindeki kabarık halkası + vida başları
  out.metal.push(cyl([0, 0, -(h.cupDepth - 0.4)], [0, 0, 0.2], cr - 0.4, 36));
  const ex = h.screwGap / 2 + 6.2, fx0 = -h.screwOff - 6.2, fx1 = Math.max(cr * 0.62, 9);
  out.metal.push(slab(rrect(fx0, fx1, -ex, ex, 6), 0, 1.5, doorB));
  out.metal.push(cyl([0, 0, 0], [0, 0, 2.4], cr - 1.2, 36));
  for (const sy of [-1, 1]) {
    out.screw.push(cyl([-h.screwOff, sy * h.screwGap / 2, 1.5], [-h.screwOff, sy * h.screwGap / 2, 2.7], 3.7, 20));
    out.dark.push(slab(rrect(-h.screwOff - 2.2, -h.screwOff + 2.2, sy * h.screwGap / 2 - 0.35, sy * h.screwGap / 2 + 0.35, 0.2, 1), 2.7, 2.85, doorB));   // vida başındaki yarık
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
  const mesh: HingeMesh = { metal: join(by.metal), dark: join(by.dark), screw: join(by.screw), soft: join(by.soft) };
  if (_meshes.size > 160) _meshes.clear();
  _meshes.set(key, mesh);
  return mesh;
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

// ═════════════════════════════════════════ 7. KALKAR KAPAK MEKANİZMALARI ═════════════════════════════════════════
/* Menteşeyle aynı düzen: KÜTÜPHANE (Accessories › Lift systems) → ÇÖZÜM (`bodyLifts`) → DELİKLER (`liftHoleCuttersFor`) → kapak kartının
   yanındaki panel (Hinges.tsx). Kalkar (`up`) ve katlanır (`fold`) kapak yerleşir yerleşmez o tipin VARSAYILAN mekanizmasıyla gelir.
     fold — katlanarak kalkar: gövde delikleri iki yan panelde, kol ALT kapağa bağlanır (üst kapağa da delik girilebilir). Menteşe SORULUR:
            yok · setten · mekanizmanın kendi delik ölçüleriyle (üst menteşe + iki kapak arası ara menteşe).
     stay — piston / makas: kapağı menteşe taşır; menteşe bini durumuna göre SETTEN kendiliğinden gelir (sorulmaz).
     lift — tek kalkar: mekanizma menteşe görevi görür; menteşe atılmaz, hiçbir yerde sorulmaz.
   KAÇ MEKANİZMA: katlanır ve tek kalkar HER ZAMAN iki yanda (sorulmaz). Piston / makas: kapak genişliği `twoFrom`dan itibaren iki yanda, altında
   tek — `single` yanında (önden bakışa göre sol / sağ); `twoFrom` zorunlu kuraldır (Goker, 15 Ara 2026: "sağ sol sorunca diğer kalkar kapağı
   hangi genişlikten sonra atacağını kural olarak belirlemem gerekiyor").
   Yan panel: kapağın ucunda, arkasında duran DİK parça (yan / dikme). Üst başvuru: üst panelin ALTI (yoksa kapağın üst kenarı). */
export const LIFT_KINDS: LiftKind[] = ['fold', 'stay', 'scissor', 'lift'];
export const LIFT_KIND_LABEL: Record<LiftKind, string> = { fold: 'Bi-fold lift', stay: 'Gas piston', scissor: 'Scissor stay', lift: 'Lift mechanism' };
export const LIFT_KIND_SUB: Record<LiftKind, string> = {
  fold: 'a two-part front folds up — the arm holds the lower door',
  stay: 'one door on hinges, held open by a gas piston',
  scissor: 'one door on hinges, held open by a folding scissor stay',
  lift: 'one door carried by the mechanism itself — no hinges',
};
export const LIFT_HINGE_LABEL: Record<LiftHingeMode, string> = { none: 'No hinges', set: 'From the hinge set', own: 'Own holes' };
/** Mekanizma tipi hangi KAPAK tipine gider: katlanır → `fold`, piston / makas ve tek kalkar → `up`. */
export const liftDoorType = (k: LiftKind): 'fold' | 'up' => (k === 'fold' ? 'fold' : 'up');
/** Tek mekanizma olabilen (sağ / sol sorulan) tipler: piston ve makas. Katlanır ve tek kalkar hep iki yanda. */
export const liftSided = (k: LiftKind): boolean => k === 'stay' || k === 'scissor';
export const LIFT_HOLE_MAX = 12;
const lh = (x: number, y: number, d = 5, depth = 12): LiftHole => ({ id: genId('lh'), x, y, d, depth });
type LiftNums = Omit<Lift, 'id' | 'name' | 'kind' | 'createdAt' | 'updatedAt' | 'layerId' | 'brand' | 'code' | 'note' | 'isDefault' | 'topHinge' | 'midHinge'>;
const holesOf = ({ cupEdge, cupD, cupDepth, screwOff, screwGap, screwD, screwDepth, plate, bodyFront, bodyGap, bodyD, bodyDepth }: HingeHoles): HingeHoles =>
  ({ cupEdge, cupD, cupDepth, screwOff, screwGap, screwD, screwDepth, plate, bodyFront, bodyGap, bodyD, bodyDepth });
/* Varsayılanlar = ÖRNEK kayıtların ölçüleri (her biri düzenleyicide değişir). Kaynaklar (15 Ara 2026, 7. tur):
     fold    — Blum AVENTOS HF top, sistem vidası: Ø5 × 11.5 · üst panelin 116 altı (KH 520–1200) + 64 altında ikinci sıra · önden 101 ve 229.
     stay    — Goker'in pistonlu DWG'si = 90° açılış: yan paneldeki bilyalı pim önden 30, üst panelin 239 altı (Häfele gazlı piston 90° örneği:
               X 25 · Y 238 · Z 80); kapaktaki bağlantı yandan 13.5, üst panelin 50 / 82 altı.
     scissor — Blum AVENTOS HK-XS (DWG + katalog): gövde önden 37, üstten 137 ve 169 (H = 137 + D + K); kapak yandan 15.5, üstten 126 / 158.
     lift    — Blum AVENTOS HK top, sunta vidalı (DWG + katalog): gövde önden 28 / 39 / 130 / 141, üstten 33 / 33 / 42 / 42; kapakta yandan 12.5,
               üstten 62 + 3 × 32. Sunta vidasının yeri Ø3 × 10 kılavuz deliğidir (katalog: ön delme şart değil). */
const col = (x: number, ys: number[], d = 3, depth = 10): LiftHole[] => ys.map(y => lh(x, y, d, depth));
const grid = (xs: number[], ys: number[], d = 5, depth = 11.5): LiftHole[] => ys.flatMap(y => xs.map(x => lh(x, y, d, depth)));
export const LIFT_DEFAULTS: Record<LiftKind, () => LiftNums> = {
  fold: () => ({ body: grid([101, 229], [116, 180]), door: [], door2: col(30, [45, 77]), xRef: 'cabinet', yRef: 'cabinet', door2From: 'top',
    hinge: 'set', twoFrom: 0, single: 'left', halfAdd: 0, insetAdd: 0, minH: 520, maxH: 1200, maxW: 1800, size: [230, 150, 26] }),
  stay: () => ({ body: col(30, [231, 247]), door: col(13.5, [50, 82]), door2: [], xRef: 'cabinet', yRef: 'cabinet', door2From: 'top',
    hinge: 'set', twoFrom: 900, single: 'left', halfAdd: 0, insetAdd: 0, minH: 240, maxH: 600, maxW: 1200, size: [64, 30, 14] }),
  scissor: () => ({ body: col(37, [137, 169], 2.5, 12), door: col(15.5, [126, 158], 2.5, 10), door2: [], xRef: 'cabinet', yRef: 'cabinet', door2From: 'top',
    hinge: 'set', twoFrom: 900, single: 'left', halfAdd: 9.5, insetAdd: 18, minH: 240, maxH: 600, maxW: 1200, size: [92, 173, 21] }),
  lift: () => ({ body: [lh(28, 33, 3, 10), lh(39, 33, 3, 10), lh(130, 42, 3, 10), lh(141, 42, 3, 10)], door: col(12.5, [62, 94, 126, 158]), door2: [],
    xRef: 'cabinet', yRef: 'cabinet', door2From: 'top', hinge: 'none', twoFrom: 0, single: 'left', halfAdd: 0, insetAdd: 0, minH: 205, maxH: 600, maxW: 1800, size: [187, 91, 30] }),
};
/** Katlanırın KENDİ menteşeleri — örnek DWG'den (katlanarak kalkar): üst menteşenin tası kapağın üstünden ~24, taban üst panelde önden ~37;
 *  ara menteşenin tası alt kapağın üst kenarından ~26 (10.5 derin), tabanı üst kapağın alt kenarından ~34. */
const FOLD_TOP_HINGE: Partial<HingeHoles> = { cupEdge: 24 }, FOLD_MID_HINGE: Partial<HingeHoles> = { cupEdge: 26, cupDepth: 10.5, bodyFront: 34 };
const normHoles = (raw: unknown, d: LiftHole[]): LiftHole[] => (Array.isArray(raw) ? (raw as Array<Partial<LiftHole>>) : d).slice(0, LIFT_HOLE_MAX).map(h => ({
  id: h?.id || genId('lh'), x: round1(num(h?.x, 37, -200, 2000)), y: round1(num(h?.y, 50, -2000, 3000)), d: round1(num(h?.d, 5, 0.5, 60)), depth: round1(num(h?.depth, 12, 0.5, 60)),
}));
const normHingeHoles = (raw: Partial<HingeHoles> | undefined, kind: HingeKind): HingeHoles => holesOf(normalizeHinge({ id: 'x', kind, ...HINGE_DEFAULTS[kind], ...(raw ?? {}) }));
export function normalizeLift(raw: Partial<Lift> & { id: string }): Lift {
  const kind: LiftKind = LIFT_KINDS.includes(raw.kind as LiftKind) ? (raw.kind as LiftKind) : 'stay', d = LIFT_DEFAULTS[kind]();
  const ref = (v: unknown, dv: LiftRef): LiftRef => (v === 'door' || v === 'cabinet' ? v : dv), sz = Array.isArray(raw.size) ? raw.size : d.size;
  return {
    id: raw.id, name: String(raw.name ?? '').trim() || LIFT_KIND_LABEL[kind], kind, layerId: raw.layerId ?? null, createdAt: raw.createdAt ?? Date.now(), updatedAt: raw.updatedAt, isDefault: !!raw.isDefault,
    ...txt('brand', raw.brand), ...txt('code', raw.code), ...txt('note', raw.note),
    // eski kayıt: yükseklik katsayısı (yK × kabin yüksekliği) 600'lük dolaba göre sabit mesafeye çevrilir — mekanizma hep üste göre durur
    body: normHoles(raw.body, d.body).map(h => ({ ...h, y: round1(h.y + num((raw as { yK?: number }).yK, 0, 0, 1) * 600) })), door: normHoles(raw.door, d.door), door2: kind === 'fold' ? normHoles(raw.door2, d.door2) : [],
    xRef: ref(raw.xRef, d.xRef), yRef: ref(raw.yRef, d.yRef), door2From: raw.door2From === 'bottom' ? 'bottom' : 'top',
    // Menteşe: tek kalkarda yok, piston / makasta hep setten (bini durumuna göre); yalnız katlanırda seçilir.
    hinge: kind === 'lift' ? 'none' : kind !== 'fold' ? 'set' : raw.hinge === 'none' || raw.hinge === 'own' ? raw.hinge : 'set',
    topHinge: normHingeHoles(raw.topHinge ?? FOLD_TOP_HINGE, 'full'), midHinge: normHingeHoles(raw.midHinge ?? FOLD_MID_HINGE, 'fold'),
    twoFrom: liftSided(kind) ? Math.round(num(raw.twoFrom, 0, 0, 5000)) || d.twoFrom : 0, single: raw.single === 'right' ? 'right' : 'left',
    // bini farkı yalnız menteşeli tek kapaklarda (piston / makas) anlamlıdır; eski kayıtta yoktur → 0
    halfAdd: liftSided(kind) ? round1(num(raw.halfAdd, 0, 0, 60)) : 0, insetAdd: liftSided(kind) ? round1(num(raw.insetAdd, 0, 0, 60)) : 0,
    minH: Math.round(num(raw.minH, d.minH, 0, 5000)), maxH: Math.round(num(raw.maxH, d.maxH, 0, 5000)), maxW: Math.round(num(raw.maxW, d.maxW, 0, 6000)),
    size: [num(sz[0], d.size[0], 10, 600), num(sz[1], d.size[1], 10, 600), num(sz[2], d.size[2], 4, 120)],
  };
}
export function nextLiftName(kind: LiftKind, list = useAppStore.getState().lifts): string {
  const base = LIFT_KIND_LABEL[kind], used = new Set(list.map(l => l.name));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
}
export const newLift = (kind: LiftKind): Lift => normalizeLift({ id: genId('lift'), kind, name: nextLiftName(kind), ...LIFT_DEFAULTS[kind](), createdAt: Date.now() });
/** Tipi değiştirilen taslak: o tipin tipik delikleri gelir. */
export const liftWithKind = (l: Lift, kind: LiftKind): Lift => normalizeLift({ ...l, ...LIFT_DEFAULTS[kind](), kind, isDefault: false, name: l.name === LIFT_KIND_LABEL[l.kind] ? nextLiftName(kind) : l.name });
export const liftSummary = (l: Lift): string => {
  const doorN = l.door.length + l.door2.length, hinge = l.kind === 'lift' ? 'no hinges' : l.kind !== 'fold' ? 'hinges from the set' : l.hinge === 'none' ? 'no hinges' : l.hinge === 'own' ? 'own hinge holes' : 'hinges from the set';
  return `${l.body.length} cabinet · ${doorN} door hole${doorN === 1 ? '' : 's'} · ${hinge} · ${liftSided(l.kind) ? `${l.single} · two from ${l.twoFrom} mm` : 'both sides'}`;
};
/** O kapak tipinin VARSAYILAN mekanizması: işaretli olan, yoksa o tipe giden ilki. */
export function defaultLiftFor(type: 'fold' | 'up', st: Pick<St, 'lifts'> = useAppStore.getState()): Lift | null {
  const pool = st.lifts.filter(l => liftDoorType(l.kind) === type);
  return pool.find(l => l.isDefault) ?? pool[0] ?? null;
}
export function saveLifts(list: Lift[]): Promise<void> {
  useAppStore.getState().setLifts(list);
  return libraryPut('settings', { id: LIFTS_ID, list });
}
export function saveLift(l: Lift): Promise<void> {
  const list = useAppStore.getState().lifts, next = { ...normalizeLift(l), updatedAt: Date.now() }, type = liftDoorType(next.kind);
  const merged = list.some(x => x.id === l.id) ? list.map(x => (x.id === l.id ? next : x)) : [...list, next];
  // Varsayılan, kapak tipi başına tektir.
  return saveLifts(next.isDefault ? merged.map(x => (x.id === next.id || liftDoorType(x.kind) !== type ? x : { ...x, isDefault: false })) : merged);
}
export function setDefaultLift(id: string): Promise<void> {
  const list = useAppStore.getState().lifts, cur = list.find(l => l.id === id); if (!cur) return Promise.resolve();
  const type = liftDoorType(cur.kind);
  return saveLifts(list.map(l => (liftDoorType(l.kind) === type ? { ...l, isDefault: l.id === id } : l)));
}
export const deleteLift = (id: string): Promise<void> => saveLifts(useAppStore.getState().lifts.filter(l => l.id !== id));
export function duplicateLift(id: string): Promise<void> {
  const list = useAppStore.getState().lifts, src = list.find(l => l.id === id); if (!src) return Promise.resolve();
  const used = new Set(list.map(l => l.name));
  let name = `${src.name} copy`;
  for (let i = 2; used.has(name); i++) name = `${src.name} copy ${i}`;
  const fresh = (hs: LiftHole[]) => hs.map(h => ({ ...h, id: genId('lh') }));
  return saveLifts([...list, { ...clone(src), id: genId('lift'), name, isDefault: false, createdAt: Date.now(), updatedAt: Date.now(), body: fresh(src.body), door: fresh(src.door), door2: fresh(src.door2) }]);
}
/** Mekanizmayı ELLE seçmiş kapak sayısı (varsayılanla gelenler sayılmaz). */
export const liftUseCount = (id: string, groups = useAppStore.getState().doorGroups): number =>
  groups.reduce((a, g) => a + Object.values(g.lifts ?? {}).filter(s => s.liftId === id).length, 0);

/* HAZIR MEKANİZMALAR — üretici kataloglarından (15 Ara 2026, 7. tur: bütün delikler elden geçti). Yalnız NORMAL (kulplu) sürümler; bas-aç
   (TIP-ON / push) kayıtları yok. Her kaydın GÜVEN düzeyi vardır (`trust`, arayüzde rozet):
     2 = üreticinin 3B modeli (Goker'in DWG'si) + katalog ölçüsü birbirini tutuyor (yeşil ✓);
     1 = katalogdaki sayılar; çizim GÖRÜLEMEDİ (yalnız metni okunabildi), deliklerin dizilişi sayılardan çıkarıldı (sarı !);
     0 = temsili: tip / menteşe / çap doğru, delik YERLERİ şablondan girilmeli (sarı !).
   `seen` = katalogdan okunan, `guess` = doğrulanamayan (ikisi de kaydın notunda yazar).
   Blum — AVENTOS top ailesi (HF / HS / HL top): sistem vidası Ø5 × min 11.5, önden 101 ve 229 (128 arayla), iki sıra 64 arayla; HF top'ta üst
     sıra H = 116 (KH 520–1200) / 93.5 (KH 480–519), HS / HL top'ta 63. Ön bağlantı (HK / HS / HL top aynı parça): yandan 12.5 + bini, 4 vida 32
     arayla; ilk vida üstten HK top 62, HS top 195, HL top kol setine göre 113 / 153 / 203 / 256 (+ üst bini). HK top sunta vidalı: önden 28 / 39 /
     130 / 141, üstten 33 / 42 (DWG ile aynı). HK-XS: H = 137 + D + K (+ üst panel), önden 37, 32 arayla DİK; ön bağlantı 15.5 + bini / 126 + D + K
     + üst bini; K = menteşe kolunun kırımı (yarım bini 9.5 · içte 18) → `halfAdd` / `insetAdd`.
   Samet — Slim-Mech: Xd 37 · Hd 164 (yarım 173 · içte 182) · Kd 132 (kapağın üstünden) · Sd 18 + bini; Multi-Mech: pim yeri kabin yüksekliğine bağlı.
   Häfele — gazlı piston 90°: X 25 · Y 238 · Z 80; Duo forte: ölçüler açıya göre (75° / 90° / 110°); Free flap: yan panel Ø5 × 12, 37 hattı.
   Grass (Kinvaro) ve Hettich (Lift Advanced) — tip ve çap katalogdan; delik yerleri TEMSİLİ (çizimler okunamadı). */
interface CatLift { key: string; brand: string; model: string; code?: string; kind: LiftKind; trust: 0 | 1 | 2; n: Partial<LiftNums>; seen: string; guess: string }
const pair = (x: number, y: number, dy = 32): LiftHole[] => col(x, [y, y + dy]);
const AV_TOP = (h: number) => grid([101, 229], [h, h + 64]), AV_FRONT = (y: number) => col(12.5, [y, y + 32, y + 64, y + 96]);
const AV_SEEN = 'system screws Ø5 × min. 11.5: holes 101 and 229 mm from the front edge (128 apart), two rows 64 apart';
const AV_GUESS = 'the hole layout was read from the catalogue numbers without seeing the drawing (2 rows × 2 columns), heights taken from the underside of the top panel';
const HL = (key: string, lever: string, y: number): CatLift => ({ key, brand: 'Blum', model: `AVENTOS HL top · lever ${lever}`, code: lever, kind: 'lift', trust: 1,
  n: { body: AV_TOP(63), door: AV_FRONT(y), minH: 300, maxH: 580, maxW: 1800, size: [230, 150, 28] },
  seen: `lifts the front straight up, no hinges; ${AV_SEEN}, upper row 63 mm below the top panel; front bracket 12.5 mm + overlay from the side, first screw ${y} mm + overlay below the top panel for lever arm set ${lever}, 4 screws 32 apart; cabinet height 300–580 mm, width up to 1800 mm, inner depth from 264 mm`,
  guess: `${AV_GUESS}; the lever arm set depends on the cabinet height — pick the record with your lever set (22L3200 113 · 22L3500 153 · 22L3800 203 · 22L3900 256)` });
const LIFT_CATALOG: CatLift[] = [
  // ── katlanarak kalkar ──
  { key: 'blum-hf', brand: 'Blum', model: 'AVENTOS HF top', code: '22F2x10', kind: 'fold', trust: 1, n: { body: AV_TOP(116), door2: pair(30, 45), minH: 520, maxH: 1200, maxW: 1800 },
    seen: `cabinet height 520–1200 mm: ${AV_SEEN}, upper row H = 116 mm below the top panel — the same for every height in this range; CLIP top 120° hinges + centre hinges, 3 from 1200 mm cabinet width or 12 kg, 4 from 1800 mm or 20 kg; width up to 1800 mm, inner depth from 264 mm`,
    guess: `${AV_GUESS}; the lever-arm plate on the lower front is still representative (catalogue: Z = 189)` },
  { key: 'blum-hf-low', brand: 'Blum', model: 'AVENTOS HF top · low cabinet', code: '22F2x10', kind: 'fold', trust: 1, n: { body: AV_TOP(93.5), door2: pair(30, 45), minH: 480, maxH: 519, maxW: 1800 },
    seen: `cabinet height 480–519 mm: ${AV_SEEN}, upper row H = 93.5 mm below the top panel; hinges as AVENTOS HF top`,
    guess: `${AV_GUESS}; the lever-arm plate on the lower front is still representative (catalogue: Z = 170)` },
  { key: 'samet-multi', brand: 'Samet', model: 'Multi-Mech', kind: 'fold', trust: 0, n: { body: grid([37, 69], [123, 155], 5, 5), door2: pair(30, 45), minH: 480, maxH: 1040, maxW: 1200 },
    seen: 'cabinet height 480–1040 mm, width up to 1200 mm, pin holes Ø5 × 5 (Ø5 for Euro screws), an upper and a middle hinge with cup distance 3–6, lower door bracket 13 mm + overlay from the side',
    guess: 'the position of the pin holes — in the manual it changes with the cabinet height (distance B); enter it for your cabinet height — and the bracket height on the lower door' },
  { key: 'hafele-fold', brand: 'Häfele', model: 'Free fold', code: '372.37.xxx', kind: 'fold', trust: 0, n: { body: [lh(37, 57, 5, 12), lh(69, 57, 5, 12), lh(101, 57, 5, 12)], door2: pair(30, 45), minH: 450, maxH: 1040, maxW: 1800 },
    seen: 'side panel holes Ø5 × 12 in the 32 / 64 mm pattern, cabinet height 450–1040 mm, concealed hinge on the top flap + connecting hinge between the flaps',
    guess: 'the height of the hole row (it depends on the model / cabinet height) and the bracket position on the lower flap' },
  { key: 'grass-f20', brand: 'Grass', model: 'Kinvaro F-20', kind: 'fold', trust: 0, n: { body: grid([37, 69], [208, 240], 5, 12), door2: pair(30, 45), minH: 520, maxH: 900, maxW: 0 },
    seen: 'folding flap fitting; side wall holes Ø5 × 12 (dimensions 31 / 32 / 63 / 64 / 128 on the drawing), their height B comes from a table by cabinet height (e.g. 600–609 mm: B 208); front fixing 11 mm + side overlay and 50 mm + side overlay, Ø4 × 13 (pre-drill Ø2); link hinges in the set, 3 top hinges from 900 mm width, sprung hinges need 120°',
    guess: 'the hole layout and the reference of B; the fitting position changes with the cabinet height — enter it from the Grass table' },
  { key: 'hettich-hf', brand: 'Hettich', model: 'Lift Advanced HF', kind: 'fold', trust: 0, n: { body: grid([37, 69], [118, 150], 5, 12), door2: pair(30, 45), minH: 440, maxH: 925, maxW: 0 },
    seen: 'folding flap fitting, cabinet height 440–925 mm, width from 300 mm, inner depth from 182 mm; carcase holes Ø5 × 12 for Euro screws 6.3 × 14 — one drilling pattern for Lift Advanced HF / HK / HL / HS (dimensions 118 / 22 / 75 / 41 / 85 on the drawing)',
    guess: 'the hole layout (the drawing could not be read) and the bracket position on the lower front' },
  // ── gazlı piston (menteşeli) ──
  { key: 'hafele-gas', brand: 'Häfele', model: 'Gas strut 90°', code: '373.82.9xx', kind: 'stay', trust: 1, n: { body: col(25, [230, 246]), door: col(13.5, [64, 96]), yRef: 'door', minH: 300, maxH: 600, maxW: 0 },
    seen: 'gas-filled lid stay 60–150 N, 267 mm long, used with full overlay hinges; sample mounting dimensions X 25 · Z 80 for every opening angle and Y 260 (75°) · 238 (90°) · 215 (110°) — this record is the 90° set; lid height 300–600 mm; two stays double the load',
    guess: 'X is taken as the distance of the cabinet bracket from the front edge, Y as its height below the top panel and Z as the lid bracket below the top edge of the lid (the catalogue page does not label them); the screw spacing of both brackets (16 / 32)' },
  { key: 'hettich-hk', brand: 'Hettich', model: 'Lift Advanced HK', kind: 'stay', trust: 0, n: { body: col(37, [118, 150], 5, 12), door: col(15.5, [55, 87]), minH: 276, maxH: 720, maxW: 0, twoFrom: 600 },
    seen: 'upward opening flap fitting with gas springs 150–650 N, flap height 276–720 mm; needs 95° sprung hinges (soft-closing recommended); carcase holes Ø5 × 12 for Euro screws 6.3 × 14 (dimensions 118 / 22 / 75 / 41 / 85), front bracket dimensions 15.5 + A and B + 158',
    guess: 'the hole layout on the cabinet and on the flap (the drawing could not be read)' },
  // ── makas / yaylı kol (menteşeli) ──
  { key: 'blum-hkxs', brand: 'Blum', model: 'AVENTOS HK-XS', code: '20K1x01', kind: 'scissor', trust: 2, n: { body: col(37, [137, 169], 2.5, 12), door: col(15.5, [126, 158], 2.5, 10), halfAdd: 9.5, insetAdd: 18, minH: 240, maxH: 600, maxW: 1200, twoFrom: 900 },
    seen: 'cabinet fixing 37 mm from the front edge, H = 137 mm below the top panel + plate spacing D + hinge crank K (half overlay 9.5 · inset 18), second screw 32 lower; front bracket 15.5 mm + overlay from the side, 126 + D + K below the top panel, second screw 32 lower; chipboard screws Ø3.5 × 15 (pre-drill Ø2.5 in hard boards); needs CLIP top hinges — 3 from 900 mm cabinet width, 4 from 1200 mm; inner depth from 125 mm; one side or both (doubles the power factor)',
    guess: 'nothing on the holes — the same values are in your HK-XS drawing; the width from which a second mechanism is used (900) follows the power factor of your door, set it to your own rule' },
  { key: 'samet-slim', brand: 'Samet', model: 'Slim-Mech', kind: 'scissor', trust: 1, n: { body: col(37, [164, 196], 2, 12), door: col(18, [132, 164], 2, 10), yRef: 'door', halfAdd: 9, insetAdd: 18, minH: 250, maxH: 600, maxW: 1200, twoFrom: 900 },
    seen: 'cabinet holes Xd 37 mm from the front and Hd 164 mm below the top (half overlay 173, inset 182), door bracket Sd 18 mm + overlay from the side and Kd 132 mm from the top of the door, holes 32 apart, screws Ø3.5 × 16 (pilot Ø2); works with Master hinges; cabinet 250–600 mm high, up to 1200 mm wide, one piece up to 900 mm',
    guess: 'that the second hole of each pair is 32 mm BELOW the first (as on the Blum HK-XS, which has the same build)' },
  { key: 'hafele-maxi', brand: 'Häfele', model: 'Maxi', code: '373.85.xxx', kind: 'scissor', trust: 0, n: { body: col(37, [160, 192], 3.5, 12), door: pair(19, 189), minH: 200, maxH: 600, maxW: 1200, twoFrom: 600 },
    seen: 'a flap stay used with concealed hinges; mounting dimensions 160 and 189 with 32 mm hole spacing for the 90° opening, flap height up to 600 mm, screws Ø3.5',
    guess: 'which of the two dimensions is on the cabinet and which on the flap, and the distances from the front / side' },
  { key: 'hafele-duo', brand: 'Häfele', model: 'Duo forte', code: '373.66.xxx', kind: 'scissor', trust: 0, n: { body: col(37, [160, 192], 3.5, 12), door: pair(19, 189), minH: 200, maxH: 700, maxW: 1200, twoFrom: 600 },
    seen: 'a lid stay used with 110° concealed hinges; the mounting dimensions change with the opening angle — 75°: 224 / 196 · 90°: 160 / 189 (or 197 / 144) · 110°: 167 / 138, hole spacing 32, edge distance 19 / 37, screws Ø3.5; installation depth from 175 mm; lid height 200–700 mm, one or two stays by lid weight',
    guess: 'this record is the 90° set; which dimension is on the cabinet and which on the lid, and the distances from the front / side' },
  // ── tek kalkar (menteşesiz) ──
  { key: 'blum-hktop', brand: 'Blum', model: 'AVENTOS HK top', code: '22K2x00', kind: 'lift', trust: 2, n: { body: [lh(28, 33, 3, 10), lh(39, 33, 3, 10), lh(130, 42, 3, 10), lh(141, 42, 3, 10)], door: AV_FRONT(62), minH: 205, maxH: 600, maxW: 1800 },
    seen: 'no hinges; lift mechanism with 4 chipboard screws Ø4 × 35 (positioning template): 28 / 39 / 130 / 141 mm from the front edge, 33 / 33 / 42 / 42 mm below the top panel — the mechanism touches the top panel; front bracket 12.5 mm + overlay from the side, first screw 62 mm + overlay below the top panel, 4 screws 32 apart; the same position for every cabinet height; cabinet up to 600 mm high and 1800 mm wide, inner height from 173 mm, inner depth from 261 mm',
    guess: 'nothing on the holes — the same values are in your lift-mechanism drawing; the catalogue needs no pre-drilling for this version, the holes here are Ø3 pilot holes' },
  { key: 'blum-hktop-sys', brand: 'Blum', model: 'AVENTOS HK top · system screws', code: '22K2x10', kind: 'lift', trust: 1, n: { body: grid([37, 69, 133, 165], [36]), door: AV_FRONT(62), minH: 205, maxH: 600, maxW: 1800 },
    seen: 'no hinges; lift mechanism with pre-mounted system screws: four holes Ø5 × 11.5 in the 32 mm system (dimensions 36 · 37 · 64 · 32 · 32 on the drawing); front bracket as AVENTOS HK top (12.5 + overlay / 62 + overlay, 4 screws 32 apart — checked on the 3D model)',
    guess: 'the layout of the four cabinet holes: read as ONE row 36 mm below the top panel at 37 / 69 / 133 / 165 mm from the front; the drawing could not be seen — check with the Blum template before drilling' },
  { key: 'blum-hks', brand: 'Blum', model: 'AVENTOS HK-S', code: '20K2x01', kind: 'lift', trust: 0, n: { body: [lh(37, 74, 5, 5), lh(101, 74, 5, 5)], door: pair(12.5, 50), minH: 180, maxH: 600, maxW: 0, size: [120, 90, 24] },
    seen: 'no hinges; small stay lift fixed with 3 chipboard screws Ø4 × 35, positioning pegs Ø5 × 5; cabinet height up to 600 mm, inner depth from 240 mm',
    guess: 'the peg position (74 mm below the top, 37 and 101 mm from the front) and the bracket position on the front' },
  HL('blum-hl', '22L3200', 113), HL('blum-hl-35', '22L3500', 153), HL('blum-hl-38', '22L3800', 203), HL('blum-hl-39', '22L3900', 256),
  { key: 'blum-hs', brand: 'Blum', model: 'AVENTOS HS top', code: '22S2x10', kind: 'lift', trust: 1, n: { body: AV_TOP(63), door: AV_FRONT(195), minH: 350, maxH: 800, maxW: 1800, size: [230, 150, 28] },
    seen: `swings the front up and over the cabinet, no hinges; ${AV_SEEN}, upper row 63 mm below the top panel; front bracket 12.5 mm + overlay from the side, first screw 195 mm + overlay below the top panel, 4 screws 32 apart; cabinet height 350–800 mm, width up to 1800 mm, inner depth from 264 mm`,
    guess: `${AV_GUESS}; that 195 is the UPPER screw of the front bracket (as on HK top)` },
  { key: 'hafele-flap', brand: 'Häfele', model: 'Free flap 3.15', code: '372.91.xxx', kind: 'lift', trust: 0, n: { body: col(37, [38, 70, 102, 134], 5, 12), door: col(15.5, [34, 66, 98]), minH: 350, maxH: 650, maxW: 0, size: [131, 150, 36] },
    seen: 'hinge and lid stay in one (no hinges), opening 107° (can be limited to 90°); cabinet holes Ø5 × 12 on the 37 mm line, 32 apart (dimensions 38 · 32 · 32 · 32 on the drawing); front panel dimensions 15.5 · 24.5 · 34 · 64 · 166 with 32 spacing; flap height 350–650 mm, inner depth from 132 mm',
    guess: 'the number of holes and the height of the first one (38 read as the distance below the top panel); the whole front-panel pattern' },
  { key: 'hafele-up', brand: 'Häfele', model: 'Free up', code: '372.33.xxx', kind: 'lift', trust: 0, n: { body: grid([37, 101], [60, 92], 5, 12), door: [...pair(20, 80), ...pair(52, 80)], minH: 350, maxH: 660, maxW: 1800, size: [277, 150, 26] },
    seen: 'parallel lift-up front without hinges; fitting 277 mm long and 25.5 mm slim, flap height 350–660 mm, screw fixing on a pre-drilled side panel',
    guess: 'the hole pattern and the bracket position on the front' },
  { key: 'grass-t57', brand: 'Grass', model: 'Kinvaro T-57', kind: 'lift', trust: 0, n: { body: [lh(37, 30, 5, 12), lh(37, 94, 5, 12), lh(69, 30, 5, 12)], door: col(27, [32, 96]), minH: 200, maxH: 500, maxW: 0, size: [150, 138, 26] },
    seen: 'lift-up flap fitting (75° / 90°), no hinges; side wall holes Ø5 × 12: 37 mm from the front, 32 spacing along the depth, 30 and 64 on the height; front fixing 27 mm + side overlay, 64 / 32 on the height, Ø4 × 13 (pre-drill Ø2); needs 138 mm height inside',
    guess: 'how many holes there are and which is where (the drawing could not be seen); the heights on the front' },
  { key: 'grass-l80', brand: 'Grass', model: 'Kinvaro L-80', kind: 'lift', trust: 0, n: { body: [lh(37, 36, 5, 12), lh(69, 36, 5, 12), lh(197, 36, 5, 12), lh(229, 36, 5, 12), lh(69, 100, 5, 12)], door: col(15, [190, 222, 254, 286]), minH: 350, maxH: 600, maxW: 0, size: [260, 186, 28] },
    seen: 'parallel lift flap fitting, no hinges; 5 side wall holes Ø5 × 12 (dimensions 37 · 32 · 128 · 32 along the depth, 36 · 32 · 64 on the height); front fixing 15 mm + side overlay, 3 × 32, first hole X by cabinet height (350–369: 190 · 370–389: 210 · 390–409: 230 · 410–429: 250 · 430–600: 270); needs 260 mm depth and 186 mm height',
    guess: 'the layout of the five holes; X on the front is set for a 350–369 mm cabinet — change it for your height' },
];
const liftCatId = (key: string) => `lift-cat-${key}`;
const TRUST_NOTE = ['Representative — enter the hole positions from the maker\'s template before drilling', 'Catalogue values; the drawing itself could not be seen — check once against the maker\'s template', 'Checked: the maker\'s 3D model and the catalogue agree'];
function catalogLift(c: CatLift, createdAt = Date.now()): Lift {
  return normalizeLift({ id: liftCatId(c.key), kind: c.kind, name: `${c.brand} ${c.model}`, brand: c.brand, code: c.code, createdAt, ...LIFT_DEFAULTS[c.kind](), halfAdd: 0, insetAdd: 0, ...c.n,
    note: `${TRUST_NOTE[c.trust]}. From the ${c.brand} sheet: ${c.seen}. Not confirmed: ${c.guess}.` });
}
export const LIFT_BRANDS = [...new Set(LIFT_CATALOG.map(c => c.brand))];
const LIFT_CATALOG_KEY = 'yago.lifts.catalog', LIFT_CATALOG_V = 6;   // 6: delikler katalog + DWG ile elden geçti (HK-XS dik çift, HK top, HF / HS / HL top), güven rozeti, Grass + Hettich, bini farkı · 5: HK-XS makas tipinde · 4: makas ayrı tip · 3: katlanırlar dolabın üstüne göre · 2: örnekler DWG'lerdeki yerlere
const LIFT_SEED: Array<[LiftKind, string, boolean]> = [['fold', 'Bi-fold lift (sample)', true], ['stay', 'Gas piston + hinges (sample)', true], ['scissor', 'Scissor stay + hinges (sample)', false], ['lift', 'Lift mechanism (sample)', false]];
/** Örneklerin kaynağı (notta yazar) ve güven düzeyi. */
const SEED_INFO: Record<LiftKind, [0 | 1 | 2, string]> = {
  fold: [1, 'Blum AVENTOS HF top values (cabinet 520–1200 mm): system screws Ø5 × 11.5, 116 and 180 mm below the top panel, 101 and 229 mm from the front edge. Not confirmed: the hole layout (read from the catalogue numbers, the drawing could not be seen) and the plate on the lower door'],
  stay: [1, 'From your gas-piston drawing = 90° opening: ball stud on the side panel 30 mm from the front edge and 239 mm below the top panel, door bracket 13.5 mm from the side, screws 50 and 82 mm below the top panel (Häfele gives X 25 · Y 238 · Z 80 for 90°). Not confirmed: the screw spacing of the side bracket (16 mm here) — it depends on the bracket'],
  scissor: [2, 'Blum AVENTOS HK-XS values — your drawing and the catalogue agree: cabinet 37 mm from the front, 137 and 169 mm below the top panel; door 15.5 mm from the side, 126 and 158 mm below the top panel; half overlay + 9.5, inset + 18'],
  lift: [2, 'Blum AVENTOS HK top values (chipboard screws) — your drawing and the catalogue agree: cabinet 28 / 39 / 130 / 141 mm from the front, 33 / 33 / 42 / 42 mm below the top panel; door 12.5 mm from the side, 62 / 94 / 126 / 158 mm below the top panel'],
};
const seedLift = (k: LiftKind, name: string, isDefault: boolean, createdAt: number, id = `lift-std-${k}`): Lift =>
  normalizeLift({ id, kind: k, name, isDefault, ...LIFT_DEFAULTS[k](), note: `${TRUST_NOTE[SEED_INFO[k][0]]}. ${SEED_INFO[k][1]}.`, createdAt });
/** GÜVEN ROZETİ: dokunulmamış hazır kayıt / örnek için 0 | 1 | 2; kullanıcının kaydettiği (kendi ölçüleri) için null. */
export function liftTrust(l: Pick<Lift, 'id' | 'updatedAt'>): 0 | 1 | 2 | null {
  if (l.updatedAt) return null;
  const c = LIFT_CATALOG.find(x => liftCatId(x.key) === l.id); if (c) return c.trust;
  const seed = LIFT_SEED.find(([k]) => `lift-std-${k}` === l.id);
  return seed ? SEED_INFO[seed[0]][0] : null;
}
export const LIFT_TRUST_TITLE = TRUST_NOTE;
/** KÜTÜPHANE AÇILIŞI: kayıt hiç yoksa her tipten bir örnek gelir (katlanır ve pistonlu örnek o kapak tipinin varsayılanı — menteşeler setten
 *  gelmeye devam eder); ardından hazır mekanizmalar bir kez eklenir (silinen geri gelmez, sürüm artınca dokunulmamışlar yenilenir). */
export async function loadLiftLibrary(rec: { list?: Lift[] } | undefined): Promise<void> {
  let lifts = Array.isArray(rec?.list) ? rec!.list!.filter(l => l && l.id).map(normalizeLift) : null;
  const first = !lifts;
  if (!lifts) lifts = LIFT_SEED.map(([k, name, def], i) => seedLift(k, name, def, Date.now() + i));
  let seen: { v: number; ids: string[] } = { v: 0, ids: [] };
  try { const raw = JSON.parse(localStorage.getItem(LIFT_CATALOG_KEY) ?? 'null') as typeof seen | null; if (raw && typeof raw === 'object') seen = { v: Number(raw.v) || 0, ids: Array.isArray(raw.ids) ? raw.ids : [] }; } catch { /* ilk kez */ }
  const stale = seen.v < LIFT_CATALOG_V;
  lifts = lifts.map(l => {
    if (!stale || l.updatedAt) return l;
    const c = LIFT_CATALOG.find(x => liftCatId(x.key) === l.id), seed = LIFT_SEED.find(([k]) => `lift-std-${k}` === l.id);
    // dokunulmamış hazır kayıt / örnek yenilenir (varsayılan işareti korunur)
    return c ? { ...catalogLift(c, l.createdAt), isDefault: l.isDefault } : seed ? seedLift(seed[0], l.name, !!l.isDefault, l.createdAt, l.id) : l;
  });
  const add = LIFT_CATALOG.filter(c => !seen.ids.includes(liftCatId(c.key)) && !lifts!.some(l => l.id === liftCatId(c.key)));
  // sonradan gelen örnekler (makas): kütüphanesi olan kullanıcıya da bir kez eklenir
  const seeds = LIFT_SEED.filter(([k]) => !seen.ids.includes(`lift-std-${k}`) && !lifts!.some(l => l.id === `lift-std-${k}`))
    .map(([k, name], i) => seedLift(k, name, false, Date.now() + i));
  lifts = [...lifts, ...seeds, ...add.map((c, i) => catalogLift(c, Date.now() + 10 + i))];
  try { localStorage.setItem(LIFT_CATALOG_KEY, JSON.stringify({ v: LIFT_CATALOG_V, ids: [...new Set([...seen.ids, ...LIFT_SEED.map(([k]) => `lift-std-${k}`), ...LIFT_CATALOG.map(c => liftCatId(c.key))])] })); } catch { /* yok */ }
  if (first || add.length || seeds.length || stale) await saveLifts(lifts); else useAppStore.getState().setLifts(lifts);
}

/* ───────── ÇÖZÜM ───────── */
export interface LiftHoleAt { center: Vec3; dir: Vec3; d: number; depth: number; id: string; vfId: string; kind: 'lift-body' | 'lift-door'; ok: boolean }
export interface LiftSpot {
  end: 'left' | 'right'; hostVf: string | null; ok: boolean; note: string | null; body: LiftHoleAt[]; door: LiftHoleAt[];
  /** temsili model (gövde-yerel): yan paneldeki gövde · kapaklardaki bağlantı plakaları · kolun iki ucu */ housing: CavityBox | null; plates: CavityBox[]; arm: [Vec3, Vec3] | null;
  /** örnek-DWG modelinin çerçevesi (Matrix4, 16 sayı): kanonik (yandan içeri · kapağın arkasına · yukarı) → gövde-yerel; sağ uçta aynalı */ frame: number[] | null;
}
export interface LiftDoor {
  key: string; groupId: string; leafId: string; num: number; type: 'up' | 'fold'; /** üst kapak önce */ vfIds: string[]; boxes: CavityBox[];
  na: Ax; ns: Sg; ea: Ax; wa: Ax; /** önden bakışta SOL ucun `ea` eksenindeki yönü */ leftSign: Sg; width: number; height: number; thickness: number; /** yan panelin boyu (kabin yüksekliği) */ cabinetH: number;
  lift: Lift | null; spec: DoorLiftSpec | undefined; custom: boolean; off: boolean; hingeMode: LiftHingeMode; count: 1 | 2; autoCount: 1 | 2; side: 'left' | 'right';
  /** kapağın ÜST panele oturuşu (menteşe türüyle aynı kural) ve ondan gelen bini farkı (mm aşağı) */ seat: 'full' | 'half' | 'inset'; kAdd: number;
  spots: LiftSpot[]; notes: string[]; error: string | null;
}
const liftOfLeaf = (g: Pick<DoorGroup, 'lifts'>, leafId: string, type: 'up' | 'fold', st: Pick<St, 'lifts'>): Lift | null => {
  const id = g.lifts?.[leafId]?.liftId, own = id ? st.lifts.find(l => l.id === id && liftDoorType(l.kind) === type) : undefined;
  return own ?? defaultLiftFor(type, st);
};
/** Menteşe kipi: tek kalkarda yok · piston / makasta setten · katlanırda kapağın seçimi, yoksa mekanizmanınki. */
export const liftHingeMode = (l: Lift, spec?: DoorLiftSpec): LiftHingeMode => (l.kind === 'lift' ? 'none' : l.kind !== 'fold' ? 'set' : spec?.hinge ?? l.hinge);
/** MENTEŞE KURALI (solveDoor sorar): kalkar / katlanır kapağın mekanizması menteşeyi kapatır (`off`) ya da kendi delik ölçüleriyle verir. */
function liftHingeRule(g: DoorGroup, d: Pick<HingeDoor, 'type' | 'leafId' | 'leaf'>, st: St): { mode: LiftHingeMode; hinge?: Hinge } | null {
  if (d.type !== 'up' && d.type !== 'fold') return null;
  const spec = g.lifts?.[d.leafId]; if (spec?.off) return null;
  const lift = liftOfLeaf(g, d.leafId, d.type, st); if (!lift) return null;
  const mode = liftHingeMode(lift, spec);
  if (mode !== 'own') return { mode };
  const mid = d.leaf === 1;
  return { mode, hinge: normalizeHinge({ id: `lift:${lift.id}:${d.leaf}`, kind: mid ? 'fold' : 'full', name: `${lift.name} · ${mid ? 'centre' : 'top'} hinge`, ...(mid ? lift.midHinge : lift.topHinge), createdAt: 0 }) };
}
let _liftMemo: { key: unknown[]; map: Map<string, LiftDoor[]> } | null = null;
/** Gövdenin kalkar / katlanır kapaklarının mekanizma çözümü (depo dizileri değişmedikçe aynı sonuç). */
export function bodyLifts(shapeId: string, st: St = useAppStore.getState()): LiftDoor[] {
  const key = [st.shapes, st.doorGroups, st.lifts];
  if (!_liftMemo || _liftMemo.key.some((x, i) => x !== key[i])) _liftMemo = { key, map: new Map() };
  let out = _liftMemo.map.get(shapeId);
  if (!out) { out = solveLifts(shapeId, st); _liftMemo.map.set(shapeId, out); }
  return out;
}
export const groupLifts = (g: Pick<DoorGroup, 'id' | 'shapeId'>, st: St = useAppStore.getState()): LiftDoor[] => bodyLifts(g.shapeId, st).filter(d => d.groupId === g.id);
function solveLifts(shapeId: string, st: St): LiftDoor[] {
  const groups = st.doorGroups.filter(g => g.shapeId === shapeId), parent = groups.length ? shapeById(shapeId, st.shapes) : undefined;
  if (!parent) return [];
  const hosts: Host[] = [];
  for (const p of childPanelsOf(shapeId, st.shapes)) {
    const vfId = (p.parameters as { virtualFaceId?: string } | undefined)?.virtualFaceId, box = vfId ? panelLocalBox(p, parent) : null;
    // dönmüş (açılı) panel taşıyıcı sayılmaz: kutusu gerçek yüzünü göstermez, mekanizma üstüne oturmaz
    if (vfId && box && !isDoorPanel(p) && !panelIsTiltedSlab(p)) hosts.push({ vfId, box, thin: thinAxis(box), door: false, turned: false });
  }
  const out: LiftDoor[] = [];
  for (const g of groups) {
    const { u, v } = planeAxes(g.axis);
    let i = 0;
    for (const leaf of doorLeaves(g.tree)) {
      const n = doorLeafMembers(leaf.type), first = i;
      i += n;
      if (leaf.type !== 'up' && leaf.type !== 'fold') continue;
      const hs = hingeSideOf(g, leaf.type, 0), parts: LiftPart[] = [];
      for (let k = 0; k < n; k++) {
        const vfId = g.memberVfIds[first + k], panel = vfId ? panelOfVf(vfId, st.shapes) : undefined, box = panel ? panelLocalBox(panel, parent) : null;
        if (vfId && panel && box) parts.push({ vfId, box, square: hs ? squareEdgeSpans(panel, parent, v as Ax, u as Ax, hs.sign, hs.sign > 0 ? box.max[v] : box.min[v], box.min[u]) : null });
      }
      if (!hs || parts.length !== n) continue;
      out.push(solveLift(g, leaf.id, leaf.type, first + 1, parts, hs.sign, u as Ax, v as Ax, hosts, st));
    }
  }
  return out;
}
/** Kalkar kapağın kanadı; `square` = ÜST (menteşe) kenarının gönyeli kısımları (`squareEdgeSpans`). */
interface LiftPart { vfId: string; box: CavityBox; square: P2[] | null }
function solveLift(g: DoorGroup, leafId: string, type: 'up' | 'fold', num: number, parts: LiftPart[], top: Sg, ea: Ax, wa: Ax, hosts: Host[], st: St): LiftDoor {
  const na = g.axis as Ax, ns = g.side as Sg, ws = -top as Sg;
  // Üst kapak önce (üst kenara yakın olan).
  const sorted = [...parts].sort((a, b) => top * ((b.box.max[wa] + b.box.min[wa]) - (a.box.max[wa] + a.box.min[wa])));
  const A = sorted[0].box, all: CavityBox = { min: [0, 0, 0], max: [0, 0, 0] };
  for (const k of [0, 1, 2] as Ax[]) { all.min[k] = Math.min(...sorted.map(p => p.box.min[k])); all.max[k] = Math.max(...sorted.map(p => p.box.max[k])); }
  const edgeTop = (b: CavityBox) => (top > 0 ? b.max[wa] : b.min[wa]), edgeBot = (b: CavityBox) => (top > 0 ? b.min[wa] : b.max[wa]);
  const inner = ns > 0 ? A.min[na] : A.max[na], width = round1(A.max[ea] - A.min[ea]), height = round1(all.max[wa] - all.min[wa]), thickness = round1(A.max[na] - A.min[na]);
  const spec = g.lifts?.[leafId], lift = liftOfLeaf(g, leafId, type, st), off = !!spec?.off;
  const custom = !!spec && (!!spec.off || spec.liftId != null || spec.count != null || spec.side != null || spec.hinge != null);
  // katlanır / tek kalkar hep iki yanda (kapakta elle verilen adet / yan okunmaz); piston / makas kurala göre, kapakta değiştirilebilir
  const sided = !!lift && liftSided(lift.kind);
  const autoCount: 1 | 2 = !sided || width >= lift!.twoFrom - 0.05 ? 2 : 1, count: 1 | 2 = sided ? spec?.count ?? autoCount : 2, side = (sided ? spec?.side : undefined) ?? lift?.single ?? 'left';
  const L: Sg = (g.axis === 2 && g.side < 0) || (g.axis === 0 && g.side > 0) ? 1 : -1;   // önden bakışta SOL ucun eksendeki yönü (hingeSideOf ile aynı)
  const base = { key: leafId, groupId: g.id, leafId, num, type, vfIds: sorted.map(p => p.vfId), boxes: sorted.map(p => p.box), na, ns, ea, wa, leftSign: L, width, height, thickness, lift, spec, custom, off,
    hingeMode: lift ? liftHingeMode(lift, spec) : 'set' as LiftHingeMode, count, autoCount, side };
  const none = (error: string | null, cabinetH = height): LiftDoor => ({ ...base, seat: 'full', kAdd: 0, cabinetH, spots: [], notes: [], error });
  if (off) return none(null);
  if (!lift) return none(`No ${type === 'fold' ? 'bi-fold lift' : 'lift system'} in the library yet — add one under Accessories › Lift systems`);
  if (wa !== 1) return none('Lift systems are placed on upright fronts only');
  if (thickness > g.thickness + 3) return none('This door is turned (angled) — lift systems on turned doors are not placed yet');
  const sq = sorted[0].square;
  if (sq && sq.reduce((a, s) => a + s[1] - s[0], 0) < Math.min(80, width * 0.3)) return none('The top edge of this door is not square (turned, slanted or mitred) — it cannot swing up, so no lift system is placed');
  // Yan paneller: kapağın ucunda, ARKASINDA duran dik parça; iç yüzü kapağın ucuna en yakın olan.
  const Z = (c: number) => -ns * (c - inner), need = Math.min(60, height * 0.3);
  const sideAt = (sg: Sg): { h: Host; face: number } | null => {
    const e = sg < 0 ? A.min[ea] : A.max[ea];
    let best: { h: Host; face: number; s: number } | null = null;
    for (const h of hosts) {
      if (h.thin !== ea || lap(h.box, all, wa) < need) continue;
      const z0 = Z(h.box.min[na]), z1 = Z(h.box.max[na]), face = sg < 0 ? h.box.max[ea] : h.box.min[ea], ov = sg < 0 ? face - e : e - face;
      if (Math.max(z0, z1) < 40 || Math.min(z0, z1) > 30 || ov < -12 || ov > 70) continue;
      const s = lap(h.box, all, wa) - Math.abs(ov);
      if (!best || s > best.s) best = { h, face, s };
    }
    return best;
  };
  // Üst panel: kapağın üst kenarının hizasında, arkasında duran yatay parça — "üstten" ölçüsü ALTINDAN başlar.
  let roof: number | null = null, roofGap = 1e9, roofOv = 0, roofT = 0;
  for (const h of hosts) {
    if (h.thin !== wa || lap(h.box, A, ea) < width * 0.3) continue;
    const z0 = Z(h.box.min[na]), z1 = Z(h.box.max[na]), under = top > 0 ? h.box.min[wa] : h.box.max[wa], gap = top * (edgeTop(A) - under);
    if (Math.max(z0, z1) < 40 || Math.min(z0, z1) > 30 || gap < -12 || gap > 80 || Math.abs(gap) > roofGap) continue;
    roof = under; roofGap = Math.abs(gap); roofOv = gap; roofT = h.box.max[wa] - h.box.min[wa];
  }
  // BİNİ FARKI (katalogdaki "+ K"): kapak üst panele yarım biniyorsa / içteyse menteşeli mekanizma o kadar aşağı iner (menteşe türü kuralıyla aynı eşik).
  const seat: LiftDoor['seat'] = roof == null ? 'full' : roofOv < 0.5 ? 'inset' : roofOv > roofT * 0.6 ? 'full' : 'half';
  const kAdd = seat === 'half' ? lift.halfAdd : seat === 'inset' ? lift.insetAdd : 0;
  const ends: Array<'left' | 'right'> = count === 2 ? ['left', 'right'] : [side], notes: string[] = [];
  let cabinetH = height;
  const spots = ends.map((end): LiftSpot => {
    const sg = (end === 'left' ? L : -L) as Sg, hit = sideAt(sg), tag = `${g.id}:${leafId}:${end}`;
    if (!hit) return { end, hostVf: null, ok: false, note: `No side panel behind the ${end} end of the door`, body: [], door: [], housing: null, plates: [], arm: null, frame: null };
    const hb = hit.h.box, f = hit.face, hostFront = ns > 0 ? hb.max[na] : hb.min[na], front = ns > 0 ? Math.min(hostFront, inner) : Math.max(hostFront, inner);
    const KH = round1(hb.max[wa] - hb.min[wa]), y0 = roof ?? edgeTop(A);
    cabinetH = KH;
    const P = (axE: number, axN: number, axW: number): Vec3 => { const p: Vec3 = [0, 0, 0]; p[ea] = axE; p[na] = axN; p[wa] = axW; return p; };
    const dirE: Vec3 = [0, 0, 0], dirN: Vec3 = [0, 0, 0]; dirE[ea] = sg; dirN[na] = ns;
    const inside = (b: CavityBox, p: Vec3, a: Ax, c: Ax, m: number) => p[a] >= b.min[a] + m && p[a] <= b.max[a] - m && p[c] >= b.min[c] + m && p[c] <= b.max[c] - m;
    const body = lift.body.map((h): LiftHoleAt => {
      const center = P(f, front - ns * h.x, y0 + ws * (h.y + kAdd));
      return { center, dir: dirE, d: h.d, depth: h.depth, id: `${tag}:b:${h.id}`, vfId: hit.h.vfId, kind: 'lift-body', ok: inside(hb, center, na, wa, h.d / 2 + 1) };
    });
    const leafHoles = (j: number): LiftHoleAt[] => {
      const part = sorted[j], list = j === 0 ? lift.door : lift.door2; if (!part) return [];
      const b = part.box, le = sg < 0 ? b.min[ea] : b.max[ea], x0 = lift.xRef === 'cabinet' ? f : le, lin = ns > 0 ? b.min[na] : b.max[na];
      return list.map((h): LiftHoleAt => {
        const y = j === 0 ? (lift.yRef === 'cabinet' ? y0 + ws * (h.y + kAdd) : edgeTop(b) + ws * h.y) : lift.door2From === 'top' ? edgeTop(b) + ws * h.y : edgeBot(b) - ws * h.y;
        const center = P(x0 - sg * h.x, lin, y);
        return { center, dir: dirN, d: h.d, depth: h.depth, id: `${tag}:d${j}:${h.id}`, vfId: part.vfId, kind: 'lift-door', ok: inside(b, center, ea, wa, h.d / 2 + 0.5) && h.depth <= b.max[na] - b.min[na] - 1 };
      });
    };
    const door = [...leafHoles(0), ...(type === 'fold' ? leafHoles(1) : [])];
    const badB = body.filter(x => !x.ok).length, badD = door.filter(x => !x.ok).length;
    const note = badB ? `${end}: ${badB} cabinet hole${badB === 1 ? ' falls' : 's fall'} off the side panel` : badD ? `${end}: ${badD} door hole${badD === 1 ? '' : 's'} off the door or deeper than it is thick` : null;
    if (note) notes.push(note);
    // TEMSİLİ MODEL: gövde yan panelin iç yüzünde (deliklerin çevresinde), plakalar kapakların iç yüzünde, kol ikisinin arasında.
    const [sl, sh, stt] = lift.size, bx = (list: LiftHoleAt[], a: Ax): [number, number] => [Math.min(...list.map(x => x.center[a])), Math.max(...list.map(x => x.center[a]))];
    let housing: CavityBox | null = null;
    if (body.length) {
      const n0 = bx(body, na), w0 = bx(body, wa), cn = (n0[0] + n0[1]) / 2, cw = (w0[0] + w0[1]) / 2, ln = Math.max(sl, n0[1] - n0[0] + 24), lw = Math.max(sh, w0[1] - w0[0] + 24);
      // gövde kapağın arkasında başlar (kapağın içine girmez) ve üst panele taşmaz
      const nA = ns > 0 ? Math.min(cn + ln / 2, front - 2) : Math.max(cn - ln / 2, front + 2), wA = top > 0 ? Math.min(cw + lw / 2, y0 - 2) : Math.max(cw - lw / 2, y0 + 2);
      housing = { min: [0, 0, 0], max: [0, 0, 0] };
      housing.min[ea] = Math.min(f, f - sg * stt); housing.max[ea] = Math.max(f, f - sg * stt);
      housing.min[na] = Math.min(nA, nA - ns * ln); housing.max[na] = Math.max(nA, nA - ns * ln);
      housing.min[wa] = Math.min(wA, wA - top * lw); housing.max[wa] = Math.max(wA, wA - top * lw);
    }
    const plates: CavityBox[] = [];
    for (const j of [0, 1]) {
      const list = door.filter(x => x.vfId === sorted[j]?.vfId); if (!list.length) continue;
      const e0 = bx(list, ea), w0 = bx(list, wa), b: CavityBox = { min: [0, 0, 0], max: [0, 0, 0] }, lin = list[0].center[na];
      b.min[ea] = e0[0] - 9; b.max[ea] = e0[1] + 9; b.min[wa] = w0[0] - 9; b.max[wa] = w0[1] + 9; b.min[na] = Math.min(lin, lin - ns * 5); b.max[na] = Math.max(lin, lin - ns * 5);
      plates.push(b);
    }
    let arm: [Vec3, Vec3] | null = null;
    const last = plates[plates.length - 1];
    if (housing && last) {
      const mid = (b: CavityBox, a: Ax) => (b.min[a] + b.max[a]) / 2, xe = f - sg * Math.min(stt * 0.6, 14);
      arm = [P(xe, ns > 0 ? housing.max[na] - 12 : housing.min[na] + 12, mid(housing, wa)), P(xe, ns > 0 ? last.min[na] : last.max[na], mid(last, wa))];
    }
    // Örnek-DWG modeli: orijin = yan panelin iç yüzü · kapağın arka yüzü · üst panelin altı (üst panel yoksa kapağın üstünden 16.5 aşağısı).
    const ex: Vec3 = [0, 0, 0], ey: Vec3 = [0, 0, 0], ez: Vec3 = [0, 0, 0]; ex[ea] = -sg; ey[na] = -ns; ez[wa] = top;
    const frame = liftModelFrame(P(f, inner, roof ?? edgeTop(A) - top * 16.5), ex, ey, ez);
    return { end, hostVf: hit.h.vfId, ok: true, note, body, door, housing, plates, arm, frame };
  });
  for (const s of spots) if (!s.ok && s.note) notes.push(s.note);
  if (lift.minH > 0 && cabinetH < lift.minH - 0.5) notes.push(`Cabinet ${fmtMm(cabinetH)} mm high — ${lift.name} starts at ${lift.minH} mm`);
  if (lift.maxH > 0 && cabinetH > lift.maxH + 0.5) notes.push(`Cabinet ${fmtMm(cabinetH)} mm high — ${lift.name} goes up to ${lift.maxH} mm`);
  if (lift.maxW > 0 && width > lift.maxW + 0.5) notes.push(`Door ${fmtMm(width)} mm wide — ${lift.name} goes up to ${lift.maxW} mm`);
  if (type === 'fold' && sorted.length < 2) notes.push('A bi-fold lift needs the two doors of a bi-fold front');
  return { ...base, seat, kAdd, cabinetH, spots, notes, error: spots.every(s => !s.ok) ? spots[0]?.note ?? 'No side panel to carry the lift system' : null };
}
const fmtMm = (v: number): string => String(round1(v));
export function liftTotals(doors: LiftDoor[]): { n: number; doors: number; bad: number } {
  const live = doors.filter(d => !d.off);
  return { n: live.reduce((a, d) => a + d.spots.filter(s => s.ok).length, 0), doors: live.length, bad: live.filter(d => d.error || d.notes.length).length };
}
/** PanelEngine son geçişte sorar: bu panelin (yan panel ya da kalkar / katlanır kapak) mekanizma delikleri. */
export function liftHoleCuttersFor(panel: { parameters?: Record<string, unknown> }, st: St = useAppStore.getState()): HoleCutter[] {
  const pp = panel.parameters as { parentShapeId?: string; virtualFaceId?: string } | undefined;
  if (!pp?.parentShapeId || !pp.virtualFaceId || !st.doorGroups.length || !st.lifts.length) return [];
  const out: HoleCutter[] = [];
  for (const d of bodyLifts(pp.parentShapeId, st)) {
    if (d.off || d.error || !d.lift) continue;
    for (const s of d.spots) for (const x of [...s.body, ...s.door]) {
      if (!x.ok || x.vfId !== pp.virtualFaceId) continue;
      out.push(holeCutterOf({ center: x.center, dir: x.dir, radius: Math.max(0.25, x.d / 2), depth: Math.max(0.5, x.depth) }, [0, 0, 0], `lf:${x.id}`,
        { kind: x.kind, doorGroupId: d.groupId, leafId: d.leafId, liftId: d.lift.id, end: s.end }));
    }
  }
  return out;
}
/* Kapak özelinde ayar (DoorGroup.lifts[yaprak]). */
function writeLiftSpec(groupId: string, leafId: string, fn: (s: DoorLiftSpec) => DoorLiftSpec | null): void {
  const st = useAppStore.getState(), g = st.doorGroups.find(x => x.id === groupId); if (!g) return;
  const map = { ...(g.lifts ?? {}) }, next = fn({ ...(map[leafId] ?? {}) });
  if (!next || (!next.off && next.liftId == null && next.count == null && next.side == null && next.hinge == null)) delete map[leafId]; else map[leafId] = next;
  st.updateDoorGroup(groupId, { lifts: Object.keys(map).length ? map : undefined });
}
type LiftRefKey = Pick<LiftDoor, 'groupId' | 'leafId'>;
export const resetDoorLift = (d: LiftRefKey): void => writeLiftSpec(d.groupId, d.leafId, () => null);
export const setDoorLiftOff = (d: LiftRefKey, off: boolean): void => writeLiftSpec(d.groupId, d.leafId, s => ({ ...s, off: off || undefined }));
/** Mekanizma (null = o kapak tipinin varsayılanı). Mekanizma değişince menteşe seçimi yeni mekanizmanınkine döner. */
export const setDoorLiftModel = (d: LiftRefKey, liftId: string | null): void => writeLiftSpec(d.groupId, d.leafId, s => ({ ...s, liftId: liftId ?? undefined, hinge: undefined }));
/** Adet (null = genişliğe göre kendiliğinden) · tek mekanizmanın yanı (null = mekanizmanın kuralı). */
export const setDoorLiftCount = (d: LiftRefKey, count: 1 | 2 | null): void => writeLiftSpec(d.groupId, d.leafId, s => ({ ...s, count: count ?? undefined }));
export const setDoorLiftSide = (d: LiftRefKey, side: 'left' | 'right' | null): void => writeLiftSpec(d.groupId, d.leafId, s => ({ ...s, side: side ?? undefined }));
export const setDoorLiftHinge = (d: LiftRefKey, hinge: LiftHingeMode | null): void => writeLiftSpec(d.groupId, d.leafId, s => ({ ...s, hinge: hinge ?? undefined }));
/** Kalkar panelini aç (kapak kartının yanında). */
export function openLiftPanel(g: Pick<DoorGroup, 'id' | 'shapeId'>, label?: string, pick?: string | null): void {
  const st = useAppStore.getState(), doors = groupLifts(g, st);
  st.setLiftFit({ shapeId: g.shapeId, groupId: g.id, label, pick: pick ?? doors[0]?.key ?? null });
}

/* ───────── TEMSİLİ MODELLER: Goker'in örnek DWG'leri (public/lift-models.pack) ─────────
   Üç DWG (pistonlu kalkar · tek kalkar · katlanarak kalkar) reponun dwg2stl koduyla çevrildi; kapak, kulp ve vidalar atıldı, kalan parçalar
   KANONİK çerçeveye taşındı ve tona göre birleştirildi (paket biçimi connector-models.pack ile aynı: [u32 başlık boyu][JSON {ad: [başlangıç, boy]}][STL'ler]).
     stay / lift  — SOL takım: x = yan panelin iç yüzünden içeri · y = kapağın arka yüzünden dolabın içine · z = yukarı (0 = üst panelin altı).
     foldTop      — katlanırın üst menteşesi: x = menteşe ekseni ortası · y = kapağın arka yüzünden içeri · z = yukarı (0 = kapağın üst kenarı).
     foldMid      — ara menteşe: aynı, z = 0 alt kapağın üst kenarı.
   Katlanır DWG'sinde KOL / mekanizma yok (yalnız iki menteşe): katlanırın kolu basit temsili çizilir. Paket yüklenene (ya da yüklenemezse)
   kadar bütün tiplerde basit kutu + kol çizilir. */
export type LiftTone = 'nickel' | 'satin' | 'coat' | 'zinc';
export type LiftModelKey = 'stay' | 'lift' | 'foldTop' | 'foldMid';
export type LiftModel = Array<{ tone: LiftTone; geo: THREE.BufferGeometry }>;
const LIFT_TONES: LiftTone[] = ['nickel', 'satin', 'coat', 'zinc'];
let _liftModels: Partial<Record<LiftModelKey, LiftModel>> | null = null, _liftModelLoad: Promise<void> | null = null, _liftModelV = 0;
const _liftModelSubs = new Set<() => void>();
export const onLiftModels = (l: () => void): (() => void) => { _liftModelSubs.add(l); return () => { _liftModelSubs.delete(l); }; };
export const liftModelsVersion = (): number => _liftModelV;
async function loadLiftModels(): Promise<void> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}lift-models.pack`); if (!res.ok) return;
    const buf = await res.arrayBuffer(), dv = new DataView(buf), hl = dv.getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))) as Record<string, [number, number]>, out: Partial<Record<LiftModelKey, LiftModel>> = {};
    for (const [name, [start, len]] of Object.entries(head)) {
      const [key, tone] = name.split(':') as [LiftModelKey, LiftTone], o = 4 + hl + start, n = dv.getUint32(o + 80, true);
      if (!LIFT_TONES.includes(tone) || 84 + n * 50 > len) continue;
      const pos = new Float32Array(n * 9);
      for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) pos[i * 9 + k] = dv.getFloat32(o + 84 + i * 50 + 12 + k * 4, true);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      (out[key] ??= []).push({ tone, geo: toCreasedNormals(g, Math.PI / 5) });
    }
    _liftModels = out; _liftModelV++;
    for (const l of _liftModelSubs) l();
  } catch (e) { console.warn('[YAGO][KALKAR] temsili modeller yüklenemedi:', e); }
}
/** Tipin örnek-DWG modeli (ton başına ağ). Paket ilk istekte yüklenir; yüklenene dek null (çağıran basit modeli çizer). */
export function liftModel(key: LiftModelKey): LiftModel | null {
  if (!_liftModelLoad && typeof fetch === 'function') _liftModelLoad = loadLiftModels();
  return _liftModels?.[key] ?? null;
}
/** Kanonik çerçeve → hedef: `o` orijin, `ex` / `ey` / `ez` kanonik x / y / z eksenlerinin hedefteki yönleri (ayna olabilir). */
export const liftModelFrame = (o: Vec3, ex: Vec3, ey: Vec3, ez: Vec3): number[] =>
  new THREE.Matrix4().makeBasis(new THREE.Vector3(...ex), new THREE.Vector3(...ey), new THREE.Vector3(...ez)).setPosition(o[0], o[1], o[2]).toArray();

/* ───────── KATLANIR MEKANİZMA (ayrıntılı, kanonik çerçevede) ─────────
   Örnek DWG'de (katlanarak kalkar) mekanizma YOK — yalnız menteşeler. Model, Blum AVENTOS HF / Samet Multi-Mech'in görünüşünden çizilir ve
   DELİKLERE BAĞLIDIR: gövde yan paneldeki deliklerin üstüne oturur, kol gövdenin pimi ile ALT KAPAKTAKİ bağlantının mafsalı arasında uzanır
   (kapak kapalı). Parçalar: yan panel plakası · gövde (çelik) · plastik kapak + güç ayar düğmesi + ayar göstergesi · pim yatağı · teleskopik kol
   (dış kademe + iç kademe + perçinler) · mafsal · kapak plakası + klips gövdesi + vida başları.
   Çerçeve: x = yan panelin iç yüzünden içeri · y = kapağın arka yüzünden dolabın içine · z = yukarı (0 = üst panelin altı). */
export interface FoldLiftInput { /** gövde delikleri (y, z) */ body: Array<[number, number]>; /** alt kapaktaki bağlantı delikleri (x, z); y = 0 kapağın iç yüzü */ door: Array<[number, number]> }
const _foldMeshes = new Map<string, Record<LiftTone, THREE.BufferGeometry | null>>();
export function foldLiftMesh(inp: FoldLiftInput): Record<LiftTone, THREE.BufferGeometry | null> {
  const key = JSON.stringify([inp.body.map(p => p.map(round1)), inp.door.map(p => p.map(round1))]);
  const hit = _foldMeshes.get(key); if (hit) return hit;
  const out: Record<LiftTone, THREE.BufferGeometry[]> = { nickel: [], satin: [], coat: [], zinc: [] };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // gövde: (u, v) = (y, z), kalınlık x boyunca
  const side = new THREE.Matrix4().makeBasis(V(0, 1, 0), V(0, 0, 1), V(1, 0, 0));
  const ys = inp.body.map(p => p[0]), zs = inp.body.map(p => p[1]);
  const y0 = ys.length ? Math.min(...ys) : 40, y1 = ys.length ? Math.max(...ys) : 100, z0 = zs.length ? Math.min(...zs) : -120, z1 = zs.length ? Math.max(...zs) : -60;
  const L = Math.max(196, y1 - y0 + 70), H = Math.max(86, z1 - z0 + 48);
  const ya = Math.max(5, (y0 + y1) / 2 - L / 2), yb = ya + L, zt = Math.min(-4, (z0 + z1) / 2 + H / 2), zb = zt - H;
  // 1) yan panel plakası (deliklerin üstünde, gövdenin altından taşar) + vida başları
  out.satin.push(slab(rrect(ya - 4, yb + 4, zb - 4, zt + 3, 7), 0, 1.6, side));
  for (const [y, z] of inp.body) out.zinc.push(cyl([1.6, y, z], [3.4, y, z], 4.4, 20));
  // 2) çelik gövde: önü (pim tarafı) aşağıya doğru yuvarlak, arkası düz
  const body = roundPoly([[ya, zb + 18], [ya + 22, zb], [yb, zb], [yb, zt], [ya, zt]], 10, 5);
  out.satin.push(slab(body, 1.6, 19.5, side));
  // 3) plastik kapak (içe bakan yüz) — kenardan 2.5 içeride, köşeleri yuvarlak; üzerinde ayar penceresi ve kademe çizgileri
  out.coat.push(slab(roundPoly([[ya + 3, zb + 19], [ya + 23, zb + 3], [yb - 3, zb + 3], [yb - 3, zt - 3], [ya + 3, zt - 3]], 9, 5), 19.5, 22.5, side));
  const wy = ya + L * 0.5, wz = zt - H * 0.34;
  out.satin.push(slab(rrect(wy - 22, wy + 22, wz - 5.5, wz + 5.5, 4), 22.5, 23.1, side));
  for (let i = -3; i <= 3; i++) out.zinc.push(slab(rrect(wy + i * 5.6 - 0.5, wy + i * 5.6 + 0.5, wz - 3.5, wz + 3.5, 0.3, 1), 23.1, 23.5, side));
  // güç ayar düğmesi (arkada) + yıldız yuvası
  const dy = yb - 26, dz = zb + H * 0.42;
  out.zinc.push(cyl([22.5, dy, dz], [25.6, dy, dz], 10.5, 32));
  out.satin.push(cyl([25.6, dy, dz], [26.4, dy, dz], 6.2, 28));
  for (const a of [0, Math.PI / 2]) out.coat.push(slab(rrect(-0.7, 0.7, -4.6, 4.6, 0.3, 1).map(([u, v]) => [dy + u * Math.cos(a) - v * Math.sin(a), dz + u * Math.sin(a) + v * Math.cos(a)] as P2), 26.4, 26.9, side));
  // 4) pim yatağı (gövdenin önünde, altta)
  const py = ya + 24, pz = zb + 22, P = V(25, py, pz);
  out.zinc.push(cyl([19.5, py, pz], [31, py, pz], 12, 32));
  out.satin.push(cyl([31, py, pz], [33.5, py, pz], 5, 22));
  // 5) KOL: pimden alt kapaktaki mafsala (kapak yoksa gövdenin altına doğru temsili)
  const dx = inp.door.length ? inp.door.reduce((a, p) => a + p[0], 0) / inp.door.length : 28;
  const dzm = inp.door.length ? inp.door.reduce((a, p) => a + p[1], 0) / inp.door.length : zb - 160;
  const B = V(Math.max(26, dx), 15, dzm), dir = B.clone().sub(P), len = dir.length();
  if (len > 30) {
    dir.normalize();
    // kolun düzlemi: x eksenine dik → genişlik y–z düzleminde, kalınlık x boyunca
    const xw = V(1, 0, 0), wv = new THREE.Vector3().crossVectors(xw, dir).normalize();
    const armB = (x0: number) => new THREE.Matrix4().makeBasis(dir.clone(), wv.clone(), xw.clone()).setPosition(x0, P.y, P.z);
    const a0 = armB(0);
    // dış kademe (U profil hissi: geniş gövde + kenar dudakları)
    const sOut = len * 0.62;
    out.nickel.push(slab(rrect(-14, sOut, -13, 13, 8, 5), 30.5, 37.5, a0));
    out.satin.push(slab(rrect(6, sOut - 10, -7, 7, 3, 3), 37.5, 38.3, a0));
    // iç kademe (daha dar, dıştakinin içinden çıkar) + uç başlığı
    out.zinc.push(slab(rrect(sOut - 40, len - 2, -8.5, 8.5, 4, 4), 31.5, 36.5, a0));
    out.nickel.push(slab(rrect(len - 20, len + 12, -11, 11, 9, 5), 30.5, 37.5, a0));
    // perçinler (kademe geçişi + ayar)
    for (const s of [sOut - 22, sOut - 6]) { const c = P.clone().addScaledVector(dir, s); out.satin.push(cyl([37.5, c.y, c.z], [39.2, c.y, c.z], 3.4, 18)); }
    // pimdeki göz
    out.nickel.push(cyl([30.5, py, pz], [37.5, py, pz], 13.5, 32));
    out.satin.push(cyl([37.5, py, pz], [39.4, py, pz], 4.6, 20));
    // 6) mafsal (kolun ucunda, kapak plakasına klipslenir)
    const bx = B.x;
    out.satin.push(cyl([Math.min(30, bx - 9), B.y, B.z], [Math.max(39, bx + 9), B.y, B.z], 6.5, 26));
  }
  // 7) KAPAK PLAKASI (alt kapağın iç yüzünde): taban plakası + klips gövdesi + vida başları
  if (inp.door.length) {
    const xs = inp.door.map(p => p[0]), zz = inp.door.map(p => p[1]);
    const doorB = new THREE.Matrix4().makeBasis(V(1, 0, 0), V(0, 0, 1), V(0, 1, 0));
    const px0 = Math.min(...xs) - 11, px1 = Math.max(...xs) + 11, pz0 = Math.min(...zz) - 13, pz1 = Math.max(...zz) + 13;
    out.satin.push(slab(rrect(px0, px1, pz0, pz1, 6), 0, 2.4, doorB));
    out.coat.push(slab(rrect(px0 + 3, px1 - 3, (pz0 + pz1) / 2 - 11, (pz0 + pz1) / 2 + 11, 5), 2.4, 13, doorB));
    for (const [x, z] of inp.door) out.zinc.push(cyl([x, 2.4, z], [x, 4, z], 3.7, 18));
  }
  const mesh: Record<LiftTone, THREE.BufferGeometry | null> = { nickel: join(out.nickel), satin: join(out.satin), coat: join(out.coat), zinc: join(out.zinc) };
  if (_foldMeshes.size > 60) _foldMeshes.clear();
  _foldMeshes.set(key, mesh);
  return mesh;
}

/* ───────── PİSTON · MAKAS · TEK KALKAR (ayrıntılı, deliklere bağlı; kanonik çerçeve — bkz. foldLiftMesh) ─────────
   Goker'in örnek DWG'lerindeki parçalar referans alınarak çizilir (paket dosyasına bağlı değildir — her ortamda aynı görünür):
     stay (PİSTON)  — yan panelde küçük plaka + bilyalı pim · kapakta L bağlantı + bilyalı pim · aralarında gazlı piston (uç yuvaları, gövde
                      borusu, bilezikler, mil). Örnek: pistonlu kalkar DWG'si (piston kapağın hemen arkasında, neredeyse dik durur).
     scissor (MAKAS) — yan panelde yaylı gövde · kapakta bağlantı · iki yassı kol dirsekte perçinle birleşir (kapak kapalıyken katlı durur).
     lift (TEK KALKAR) — yan panelde plaka + çelik gövde + plastik kapak (ayar vidası, gösterge) · gövdeden çıkan kollar · kapağın arkasında dik
                      U kol · kapakta klipsli plaka. Örnek: tek kalkar DWG'si (gövde 30 × 185 × 91).
   Girdi `FoldLiftInput` ile aynı: `body` = yan panel delikleri (y, z) · `door` = kapaktaki delikler (x, z). */
const _mechMeshes = new Map<string, Record<LiftTone, THREE.BufferGeometry | null>>();
export function liftMesh(kind: LiftKind, inp: FoldLiftInput): Record<LiftTone, THREE.BufferGeometry | null> {
  if (kind === 'fold') return foldLiftMesh(inp);
  const key = JSON.stringify([kind, inp.body.map(p => p.map(round1)), inp.door.map(p => p.map(round1))]);
  const hit = _mechMeshes.get(key); if (hit) return hit;
  const out: Record<LiftTone, THREE.BufferGeometry[]> = { nickel: [], satin: [], coat: [], zinc: [] };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const side = new THREE.Matrix4().makeBasis(V(0, 1, 0), V(0, 0, 1), V(1, 0, 0)), doorB = new THREE.Matrix4().makeBasis(V(1, 0, 0), V(0, 0, 1), V(0, 1, 0));
  const avg = (l: number[], d: number) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : d), lo = (l: number[], d: number) => (l.length ? Math.min(...l) : d), hi = (l: number[], d: number) => (l.length ? Math.max(...l) : d);
  const bys = inp.body.map(p => p[0]), bzs = inp.body.map(p => p[1]), dxs = inp.door.map(p => p[0]), dzs = inp.door.map(p => p[1]);
  /** y–z düzleminde yassı kol (kalınlık x boyunca x0…x1): uçları yuvarlak. */
  const bar = (py: number, pz: number, qy: number, qz: number, w: number, x0: number, x1: number, r = w / 2, ext = w / 2): THREE.BufferGeometry => {
    const d = V(0, qy - py, qz - pz), len = Math.max(1, d.length()); d.normalize();
    const m = new THREE.Matrix4().makeBasis(d, new THREE.Vector3().crossVectors(V(1, 0, 0), d).normalize(), V(1, 0, 0)).setPosition(0, py, pz);
    return slab(rrect(-ext, len + ext, -w / 2, w / 2, r, 6), x0, x1, m);
  };
  const rivet = (y: number, z: number, x0: number, x1: number, r = 3.8) => { out.zinc.push(cyl([x0, y, z], [x1, y, z], r, 20)); };
  const screwsBody = (x: number) => { for (const [y, z] of inp.body) out.zinc.push(cyl([x, y, z], [x + 1.6, y, z], 4.2, 20)); };
  /** Kapaktaki plaka (iç yüzde) + vida başları; `clip` > 0 ise üstünde klips gövdesi. */
  const doorPlate = (clip: number): { x: number; z0: number; z1: number } => {
    const x = avg(dxs, 13), z0 = lo(dzs, -110), z1 = hi(dzs, -60);
    out.satin.push(slab(rrect(lo(dxs, x) - 9, hi(dxs, x) + 9, z0 - 12, z1 + 12, 5), 0, 2.4, doorB));
    if (clip > 0) out.coat.push(slab(rrect(x - 6.5, x + 6.5, z0 - 3, z1 + 3, 4), 2.4, 2.4 + clip, doorB));
    for (const [hx, hz] of inp.door) out.zinc.push(cyl([hx, 2.4 + clip, hz], [hx, 3.8 + clip, hz], 3.6, 18));
    return { x, z0, z1 };
  };
  if (kind === 'stay') {
    // PİSTON: mil ucu yan paneldeki pimde (altta), boru ucu kapaktaki pimde (üstte).
    const by = avg(bys, 32), bz = avg(bzs, -245), dp = doorPlate(0), xs = Math.max(11.5, dp.x), dz = (dp.z0 + dp.z1) / 2;
    out.satin.push(slab(rrect(lo(bys, by) - 11, hi(bys, by) + 11, lo(bzs, bz) - 11, hi(bzs, bz) + 11, 6), 0, 2.2, side));
    screwsBody(2.2);
    out.zinc.push(cyl([2.2, by, bz], [xs - 4, by, bz], 3.2, 18)); out.zinc.push(cyl([xs - 4.5, by, bz], [xs + 4.5, by, bz], 5.6, 24));
    // kapaktaki L bağlantı: plakadan dolabın içine uzanan kulak + pim
    out.satin.push(slab(rrect(0, 24, dz - 10, dz + 10, 7), xs + 4.6, xs + 7, side));
    out.zinc.push(cyl([xs - 4.5, 15, dz], [xs + 4.6, 15, dz], 5.6, 24));
    const A = V(xs, by, bz), B = V(xs, 15, dz), d = A.clone().sub(B), L = d.length(); d.normalize();
    if (L > 24) {
      const at = (s: number): Vec3 => { const p = B.clone().addScaledVector(d, s); return [p.x, p.y, p.z]; };
      const tube = 16 + Math.max(4, (L - 32) * 0.56);
      out.coat.push(cyl(at(4), at(16), 6.4, 22)); out.coat.push(cyl(at(L - 16), at(L - 4), 6.4, 22));       // uç yuvaları
      out.satin.push(cyl(at(16), at(tube), 9.2, 30));                                                       // gövde borusu
      out.zinc.push(cyl(at(15), at(18.5), 10, 30)); out.zinc.push(cyl(at(tube - 4), at(tube), 10, 30));      // bilezikler
      out.coat.push(cyl(at(tube - 30), at(tube - 12), 9.5, 30));                                             // etiket bandı
      out.nickel.push(cyl(at(tube), at(L - 16), 4.1, 20));                                                   // mil
    }
  } else if (kind === 'scissor') {
    /* MAKAS / YAYLI KOL — Blum AVENTOS HK-XS'in DWG'sinden (Goker, 15 Ara 2026): yan panelde DİK bağlantı plakası (iki vida alt alta; altında
       pim) · pimden yukarı-arkaya YATIK duran yaylı gövde (kartuş, ~157 boy) · kartuşun üst ucundaki pimden öne-aşağı inen KOL · kolun ucundaki
       mafsal, kapaktaki dik plakanın pimine takılır. Hepsi deliklere bağlıdır: plaka gövde deliklerinin, kapak plakası kapak deliklerinin üstünde. */
    const by = avg(bys, 38.5), zT = hi(bzs, -137), zB = lo(bzs, -169), dp = doorPlate(0), dz = (dp.z0 + dp.z1) / 2, xc = Math.max(13, dp.x);
    const y0 = lo(bys, by) - 10.3, y1 = hi(bys, by) + 10.3;
    out.satin.push(slab(rrect(y0, y1, zB - 26.3, zT + 10.3, 6), 0, 1.6, side));                             // yan paneldeki plaka
    out.satin.push(slab(rrect(y0 + 2.2, y1 - 2.2, zB - 24.5, zB - 6.5, 5), 1.6, 4.6, side));                // pim yuvası
    screwsBody(1.6);
    const A: P2 = [by + 1.5, zB - 16], LEN = 157.5, up = Math.min(147.3, -34 - A[1]), back = Math.sqrt(Math.max(30 * 30, LEN * LEN - up * up));
    const T: P2 = [A[0] + back, A[1] + up], B: P2 = [12.5, dz];
    // yaylı gövde (kartuş): çelik kılıf + plastik kapak + güç ayar vidası + gösterge çizgileri
    const ux = (T[0] - A[0]) / LEN, uz = (T[1] - A[1]) / LEN, at = (t: number, o = 0): P2 => [A[0] + ux * t - uz * o, A[1] + uz * t + ux * o];
    out.satin.push(bar(A[0], A[1], T[0], T[1], 27, xc - 10, xc + 10, 5, 12));
    const c0 = at(14), c1 = at(LEN - 30);
    out.coat.push(bar(c0[0], c0[1], c1[0], c1[1], 21, xc + 10, xc + 11.4, 4, 4));
    const sv = at(30);
    out.zinc.push(cyl([xc + 11.4, sv[0], sv[1]], [xc + 12.8, sv[0], sv[1]], 5, 24));
    out.satin.push(slab(rrect(-3.4, 3.4, -0.6, 0.6, 0.3, 1).map(([u, v]) => [sv[0] + u * ux - v * uz, sv[1] + u * uz + v * ux] as P2), xc + 12.8, xc + 13.2, side));
    for (let i = 0; i < 5; i++) { const g0 = at(52 + i * 7, -6), g1 = at(52 + i * 7, 6); out.zinc.push(bar(g0[0], g0[1], g1[0], g1[1], 1.1, xc + 11.4, xc + 11.8, 0.3, 0)); }
    rivet(A[0], A[1], 1.6, xc + 10.6, 3.1); out.zinc.push(cyl([xc + 10, A[0], A[1]], [xc + 10.7, A[0], A[1]], 5.2, 22));
    rivet(T[0], T[1], xc - 10.7, xc + 10.7, 3.5);
    // kol: üst pimin çevresinde üçgen baş, düz gövde, kapağa yakın mafsal (plastik klips)
    const K: P2 = [B[0] + 19, B[1] + 30], kd = Math.hypot(T[0] - K[0], T[1] - K[1]) || 1, kx = (K[0] - T[0]) / kd, kz = (K[1] - T[1]) / kd;
    out.nickel.push(slab(roundPoly([[T[0] + 13, T[1] + 9], [T[0] + 9, T[1] - 15], [T[0] + kx * 34 - kz * 6, T[1] + kz * 34 + kx * 6], [T[0] + kx * 30 + kz * 7, T[1] + kz * 30 - kx * 7], [T[0] - 6, T[1] + 13]], 4, 4), xc - 6.5, xc + 6.5, side));
    out.nickel.push(bar(T[0] + kx * 24, T[1] + kz * 24, K[0], K[1], 9, xc - 4, xc + 4, 2, 3));
    out.satin.push(bar(T[0] + kx * 34, T[1] + kz * 34, K[0] - kx * 8, K[1] - kz * 8, 3.4, xc + 4, xc + 4.8, 1, 0));
    out.coat.push(slab(roundPoly([[B[0] - 3.5, B[1] - 9], [B[0] + 9, B[1] - 11], [K[0] + 8, K[1] - 4], [K[0] + 1, K[1] + 5], [B[0] - 3.5, B[1] + 9]], 3.5, 4), xc - 6.5, xc + 6.5, side));
    rivet(K[0] - 3, K[1] - 6, xc - 7.2, xc + 7.2, 2.4);
    // kapaktaki plakanın iki kulağı + pim
    for (const x0 of [xc - 8.7, xc + 6.9]) out.satin.push(slab(roundPoly([[2.4, dz - 13], [B[0] + 4, dz - 4.5], [B[0] + 4, dz + 4.5], [2.4, dz + 13]], 2.5, 3), x0, x0 + 1.8, side));
    rivet(B[0], B[1], xc - 9.4, xc + 9.4, 2);
  } else {
    // TEK KALKAR: gövde üst panelin hemen altında, kollar öne-aşağı kapağın arkasındaki dik kola iner.
    const yc = avg(bys, 100), zc = avg(bzs, -46), Lh = Math.max(185, hi(bys, yc) - lo(bys, yc) + 58), Hh = Math.max(91, hi(bzs, zc) - lo(bzs, zc) + 58);
    const ya = Math.max(3, yc - Lh / 2), yb = ya + Lh, zt = Math.min(-3.6, zc + Hh / 2), zb = zt - Hh;
    const shell = (g: number): P2[] => [[ya + g, zt - g], [yb - g, zt - g], [yb - g, zb + g], [ya + 64 + g * 0.4, zb + g], [ya + 30 + g * 0.4, zb + 32 + g], [ya + g, zb + 32 + g]];
    out.satin.push(slab(rrect(ya - 3, yb + 3, zb - 3, zt + 2, 7), 0, 1.8, side));
    out.satin.push(slab(roundPoly(shell(0), 9, 5), 1.8, 23, side));
    out.coat.push(slab(roundPoly(shell(3), 8, 5), 23, 29, side));
    screwsBody(29);
    out.satin.push(slab(rrect(yb - 78, yb - 30, zt - 25, zt - 15, 3), 29, 29.6, side));                    // marka şeridi
    const sy = yb - 22, sz = zb + 22;                                                                      // güç ayar vidası + gösterge
    out.zinc.push(cyl([29, sy, sz], [31.2, sy, sz], 8.5, 30)); out.satin.push(cyl([31.2, sy, sz], [31.9, sy, sz], 5, 24));
    for (const a of [0, Math.PI / 2]) out.coat.push(slab(rrect(-0.7, 0.7, -3.8, 3.8, 0.3, 1).map(([u, v]) => [sy + u * Math.cos(a) - v * Math.sin(a), sz + u * Math.sin(a) + v * Math.cos(a)] as P2), 31.9, 32.4, side));
    out.satin.push(slab(rrect(sy - 46, sy - 16, sz - 5, sz + 5, 3), 29, 29.6, side));
    for (let i = 0; i < 5; i++) out.zinc.push(slab(rrect(sy - 42 + i * 5.6, sy - 41 + i * 5.6, sz - 3, sz + 3, 0.3, 1), 29.6, 30, side));
    // kapak plakası (klipsli) + arkasındaki dik U kol
    const dp = doorPlate(6), f0 = dp.z0 - 22, f1 = dp.z1 + 30;
    for (const [x0, x1] of [[4.5, 7], [18, 20.5]] as P2[]) out.nickel.push(slab(rrect(4, 26, f0, f1, 6), x0, x1, side));
    out.satin.push(slab(rrect(7, 18, f0 + 3, f1 - 3, 2), 21, 24, doorB));
    // kollar: gövdenin ön-alt köşesindeki iki pimden dik kola
    const P1: P2 = [ya + 42, zb + 22], P2b: P2 = [ya + 76, zb + 13], K: P2 = [27, Math.min(P1[1] - 6, f1 + 16)], J1: P2 = [15, f1 - 12], J2: P2 = [15, f0 + (f1 - f0) * 0.42];
    out.nickel.push(bar(P1[0], P1[1], K[0], K[1], 18, 8.6, 15.4)); out.nickel.push(bar(K[0], K[1], J1[0], J1[1], 18, 8.6, 15.4));
    out.satin.push(bar(P2b[0], P2b[1], J2[0], J2[1], 13, 15.6, 18.6));
    out.zinc.push(bar(ya + 54, zb + 30, 17, f1 - 44, 6, 10, 13));
    rivet(P1[0], P1[1], 6, 24, 4.6); rivet(P2b[0], P2b[1], 6, 24, 4.2); rivet(K[0], K[1], 7.6, 16.6, 3.4); rivet(J1[0], J1[1], 4, 21.2); rivet(J2[0], J2[1], 4, 21.2);
  }
  const mesh: Record<LiftTone, THREE.BufferGeometry | null> = { nickel: join(out.nickel), satin: join(out.satin), coat: join(out.coat), zinc: join(out.zinc) };
  if (_mechMeshes.size > 80) _mechMeshes.clear();
  _mechMeshes.set(key, mesh);
  return mesh;
}
/** Gerçek dolaptaki mekanizmanın girdisi: yan panel delikleri ve kapaktaki delikler (katlanırda ALT kapağınkiler), yerin çerçevesine göre kanonik. */
export function liftInputOf(d: LiftDoor, sp: LiftSpot): FoldLiftInput | null {
  if (!sp.frame || !d.lift) return null;
  const inv = new THREE.Matrix4().fromArray(sp.frame).invert(), want = d.type === 'fold' ? d.vfIds[1] : d.vfIds[0];
  const toC = (p: Vec3) => new THREE.Vector3(...p).applyMatrix4(inv);
  return {
    body: sp.body.map(h => { const c = toC(h.center); return [c.y, c.z] as [number, number]; }),
    door: sp.door.filter(h => h.vfId === want).map(h => { const c = toC(h.center); return [c.x, c.z] as [number, number]; }),
  };
}

// ═════════════════════════════════════════ 8. KULPLAR ═════════════════════════════════════════
/* KATALOG (sol yuvada "Handles" sekmesi: kulp = model + delikler; model sahneye / alt dolaplara / üst dolaplara / modüle / karta uygulanır) →
   ÇÖZÜM (`bodyHandles`) → DELİKLER (`handleHoleCuttersFor`: kapağa boydan boya ya da kör). YER kapak kartında seçilir: kapağın önden görünüşünde
   yedi nokta; menteşe tarafındakiler kapalı (menteşe çözümüyle aynı `hingeSideOf`), kapak başına 0 · 1 · 2 kulp.
   İŞ BÖLÜMÜ: modül (kapak kartı) YERİ ve SAYIYI bilir — model seçilmemişken de (şemada kesik çizgili yer tutucu); MODELİ yalnız katalog verir.
   Katalogdan model takmak sayıyı değiştirmez: 0 olan kapak kulpsuz kalır.
   Kulp çerçevesi: x = boy · y = en · z = kapaktan DIŞARI; orijin kulpun kapağa oturan yüzünün ortası. 1. delik kulpun ortasından, öbürleri 1. delikten.
   Sahnenin kulpu yoksa kapaklar kulpsuzdur (eski projelerde kendiliğinden delik açılmaz). */
export const HANDLE_SHAPES: HandleShape[] = ['bar', 'bridge', 'knob'];
export const HANDLE_SHAPE_LABEL: Record<HandleShape, string> = { bar: 'Bar', bridge: 'Bridge', knob: 'Knob' };
/** Seçim kartları (liste · düzenleyici): üç temsili biçim + kendi modeli; düzenleyicinin adımları. */
export type HandlePick = HandleShape | 'model';
export const HANDLE_PICKS: HandlePick[] = ['bar', 'bridge', 'knob', 'model'];
export const HANDLE_PICK_LABEL: Record<HandlePick, string> = { bar: 'Bar', bridge: 'Bridge', knob: 'Knob', model: 'Own model' };
export const HANDLE_PICK_SUB: Record<HandlePick, string> = { bar: 'round bar on two posts', bridge: 'flat bridge on two posts', knob: 'a single knob, one hole', model: 'your own drawing: DWG, DXF, STL, STEP … — holes are placed on it' };
export const handlePickOf = (h: Pick<Handle, 'kind' | 'shape'>): HandlePick => (h.kind === 'model' ? 'model' : h.shape);
export type HandleStep = 'type' | 'holes';
export const HANDLE_STEP_HINT: Record<HandleStep, string> = { type: 'The handle on a door', holes: 'Holes in the door · click to move the orange hole' };
export const HANDLE_HOLE_MAX = 8;
export const HANDLE_CATS: HandleCat[] = ['door', 'flap', 'drawer'];
export const HANDLE_CAT_LABEL: Record<HandleCat, string> = { door: 'Doors', flap: 'Lift-up · drop-down', drawer: 'Drawers' };
const HANDLE_SHAPE_DEF: Record<HandleShape, { size: [number, number, number]; holes: Array<[number, number]> }> = {
  bar: { size: [188, 12, 32], holes: [[-64, 0], [128, 0]] }, bridge: { size: [138, 10, 28], holes: [[-64, 0], [128, 0]] }, knob: { size: [28, 28, 26], holes: [[0, 0]] },
};
export const HANDLE_RULE_DEF: Record<HandleCat, HandleRule> = {
  door: { orient: 'auto', edgeGap: 30, endGap: 60 }, flap: { orient: 'auto', edgeGap: 60, endGap: 30 }, drawer: { orient: 'auto', edgeGap: 60, endGap: 30 },
};
export const HANDLE_POINTS: HandlePoint[] = ['tl', 'tc', 'tr', 'c', 'bl', 'bc', 'br'];
export const HANDLE_POINT_LABEL: Record<HandlePoint, string> = { tl: 'top left', tc: 'top middle', tr: 'top right', c: 'centre', bl: 'bottom left', bc: 'bottom middle', br: 'bottom right' };
const newHandleHoleId = (i: number) => `hh-${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 5)}`;
export const handleHolesOf = (shape: HandleShape): HandleHole[] => HANDLE_SHAPE_DEF[shape].holes.map(([x, y], i) => ({ id: newHandleHoleId(i), x, y, d: 5, depth: 0 }));
export function normalizeHandle(raw: Partial<Handle> & { id: string }): Handle {
  const shape: HandleShape = HANDLE_SHAPES.includes(raw.shape as HandleShape) ? raw.shape as HandleShape : 'bar', def = HANDLE_SHAPE_DEF[shape];
  const kind: HandleKind = raw.kind === 'model' ? 'model' : 'rep', sz = Array.isArray(raw.size) ? raw.size : def.size;
  const holes = (Array.isArray(raw.holes) ? raw.holes : handleHolesOf(shape)).slice(0, HANDLE_HOLE_MAX).map((h, i) => ({
    id: typeof h?.id === 'string' && h.id ? h.id : newHandleHoleId(i), x: round1(num(h?.x, 0, -3000, 3000)), y: round1(num(h?.y, 0, -3000, 3000)), d: round1(num(h?.d, 5, 0.5, 60)), depth: round1(num(h?.depth, 0, 0, 100)),
  }));
  return {
    id: raw.id, name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : kind === 'model' ? 'Handle' : HANDLE_SHAPE_LABEL[shape], kind, shape,
    size: [round1(num(sz[0], def.size[0], 4, 3000)), round1(num(sz[1], def.size[1], 2, 600)), round1(num(sz[2], def.size[2], 2, 400))],
    modelId: kind === 'model' ? raw.modelId ?? null : null, out: raw.out === 'x' || raw.out === 'z' ? raw.out : 'y', flip: !!raw.flip || undefined, swap: !!raw.swap || undefined,
    holes, layerId: raw.layerId ?? null, isDefault: !!raw.isDefault || undefined, createdAt: raw.createdAt ?? Date.now(), ...(raw.updatedAt ? { updatedAt: raw.updatedAt } : {}),
    ...txt('brand', raw.brand), ...txt('code', raw.code), ...txt('note', raw.note),
  };
}
export function nextHandleName(base: string, list = useAppStore.getState().handles): string {
  const names = new Set(list.map(h => h.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}
export const newHandle = (kind: HandleKind, shape: HandleShape = 'bar'): Handle =>
  normalizeHandle({ id: genId('handle'), kind, shape, name: nextHandleName(kind === 'model' ? 'Handle' : HANDLE_SHAPE_LABEL[shape]), size: HANDLE_SHAPE_DEF[shape].size, holes: handleHolesOf(shape), createdAt: Date.now() });
/** Tip / biçim değişince ölçü ve delikler o biçimin olağanına döner (kendi modelinde delikler kalır). */
export const handleWithKind = (h: Handle, kind: HandleKind): Handle => normalizeHandle({ ...h, kind, modelId: kind === 'model' ? h.modelId : null });
export const handleWithShape = (h: Handle, shape: HandleShape): Handle =>
  normalizeHandle({ ...h, shape, size: HANDLE_SHAPE_DEF[shape].size, holes: handleHolesOf(shape), name: h.name === HANDLE_SHAPE_LABEL[h.shape] ? nextHandleName(HANDLE_SHAPE_LABEL[shape]) : h.name });
type ModelSizes = Array<{ id: string; size: Vec3 }>;
/** Kendi modelinde eksenler: [boy, en, dışarı] hangi model ekseni + dışarı yönü ters mi. Boy = kalan iki eksenden uzun olanı (`swap` yer değiştirir). */
function handleAxes(h: Pick<Handle, 'out' | 'swap'>, size: Vec3): [Ax, Ax, Ax] {
  const c: Ax = h.out === 'x' ? 0 : h.out === 'z' ? 2 : 1, rest = ([0, 1, 2] as Ax[]).filter(i => i !== c), long = size[rest[0]] >= size[rest[1]] ? 0 : 1, a = rest[h.swap ? 1 - long : long], b = rest[h.swap ? long : 1 - long];
  return [a, b, c];
}
/** Kulpun ölçüsü: [boy, en, kapaktan çıkıntı] (mm). Kendi modelinde içe aktarılan dosyanın ölçüsünden; dosya yoksa temsili ölçü. */
export function handleExtent(h: Handle, models: ModelSizes = useAppStore.getState().accessoryModels): [number, number, number] {
  const m = h.kind === 'model' && h.modelId ? models.find(x => x.id === h.modelId) : undefined;
  if (!m) return h.size;
  const [a, b, c] = handleAxes(h, m.size);
  return [m.size[a], m.size[b], m.size[c]];
}
/** İçe aktarılan (normalize: XZ ortada, taban y = 0) model → kulp çerçevesi (ortası orijinde, kapağa oturan yüzü z = 0). */
export function handleModelMatrix(h: Pick<Handle, 'out' | 'swap' | 'flip'>, size: Vec3): THREE.Matrix4 {
  const [a, b, c] = handleAxes(h, size), ctr: Vec3 = [0, size[1] / 2, 0], sc = h.flip ? -1 : 1, e = (i: Ax, k: number) => { const v: Vec3 = [0, 0, 0]; v[i] = k; return new THREE.Vector3(...v); };
  // satırlar: x' = a ekseni · y' = b ekseni (sağ el kalsın diye işareti ayarlanır) · z' = ±c ekseni
  const X = e(a, 1), Z = e(c, sc), Y = new THREE.Vector3().crossVectors(Z, X), sb = Y.getComponent(b) >= 0 ? 1 : -1;
  const m = new THREE.Matrix4().set(
    X.x, X.y, X.z, -ctr[a],
    Y.x, Y.y, Y.z, -sb * ctr[b],
    Z.x, Z.y, Z.z, -sc * ctr[c] + size[c] / 2,
    0, 0, 0, 1);
  return m;
}
/** Deliklerin kulp çerçevesindeki YERLERİ: 1. delik girildiği gibi (kulpun ortasından), sonrakiler 1. deliğe eklenerek. */
export function handleHolesAbs(h: Pick<Handle, 'holes'>): HandleHole[] {
  const f = h.holes[0];
  return h.holes.map((x, i) => (i === 0 || !f ? x : { ...x, x: round1(f.x + x.x), y: round1(f.y + x.y) }));
}
export const handleSummary = (h: Handle, models?: ModelSizes): string => {
  const [L, W, P] = handleExtent(h, models), abs = handleHolesAbs(h), span = abs.length > 1 ? round1(Math.hypot(abs[abs.length - 1].x - abs[0].x, abs[abs.length - 1].y - abs[0].y)) : 0;
  return `${round1(L)} × ${round1(W)} × ${round1(P)} mm · ${abs.length ? `${abs.length} hole${abs.length === 1 ? '' : 's'}${span ? ` · ${span} mm apart` : ''}` : 'no holes'}`;
};
const _handleGeo = new Map<string, THREE.BufferGeometry>();
/** TEMSİLİ kulbun ağı (kulp çerçevesinde): çubuk = iki ayak + yuvarlak boru · köprü = iki ayak + yassı köprü · düğme = sap + baş. Ayaklar deliklerin üstünde. */
export function handleRepMesh(h: Pick<Handle, 'shape' | 'size' | 'holes'>): THREE.BufferGeometry {
  const [L, W, P] = h.size, abs = handleHolesAbs(h), key = `${h.shape}|${L}|${W}|${P}|${abs.map(a => `${a.x},${a.y}`).join(';')}`;
  const hit = _handleGeo.get(key); if (hit) return hit;
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => { const g = new THREE.BoxGeometry(Math.max(0.2, x1 - x0), Math.max(0.2, y1 - y0), Math.max(0.2, z1 - z0)).toNonIndexed(); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return tidy(g, false); };
  const posts: Array<[number, number]> = abs.length >= 2 ? [[abs[0].x, abs[0].y], [abs[abs.length - 1].x, abs[abs.length - 1].y]] : [[-L * 0.34, 0], [L * 0.34, 0]];
  const parts: THREE.BufferGeometry[] = [];
  if (h.shape === 'knob') {
    const r = Math.max(L, W) / 2, at: [number, number] = abs[0] ? [abs[0].x, abs[0].y] : [0, 0];
    parts.push(cyl([at[0], at[1], 0], [at[0], at[1], P * 0.55], Math.max(2, r * 0.42), 28), cyl([at[0], at[1], P * 0.5], [at[0], at[1], P], r, 36));
  } else if (h.shape === 'bar') {
    const r = W / 2, zc = Math.max(r, P - r);
    for (const [x, y] of posts) parts.push(cyl([x, y, 0], [x, y, zc], Math.max(2, r * 0.72), 20));
    parts.push(cyl([-L / 2, 0, zc], [L / 2, 0, zc], r, 28));
  } else {
    const t = Math.min(P * 0.4, Math.max(4, W * 0.7));
    for (const [x, y] of posts) parts.push(box(x - W / 2, x + W / 2, y - W / 2, y + W / 2, 0, P - t));
    parts.push(box(-L / 2, L / 2, -W / 2, W / 2, P - t, P));
  }
  const g = join(parts) ?? new THREE.BufferGeometry();
  parts.forEach(x => x.dispose());
  _handleGeo.set(key, g);
  return g;
}

/* ───────── KÜTÜPHANE ───────── */
export const defaultHandle = (st: Pick<St, 'handles'> = useAppStore.getState()): Handle | null => st.handles.find(h => h.isDefault) ?? null;
export function saveHandles(list: Handle[]): Promise<void> {
  useAppStore.getState().setHandles(list);
  return libraryPut('settings', { id: HANDLES_ID, list });
}
export function saveHandle(h: Handle): Promise<void> {
  const list = useAppStore.getState().handles, next = { ...normalizeHandle(h), updatedAt: Date.now() };
  const merged = list.some(x => x.id === h.id) ? list.map(x => (x.id === h.id ? next : x)) : [...list, next];
  return saveHandles(next.isDefault ? merged.map(x => (x.id === next.id ? x : { ...x, isDefault: undefined })) : merged);
}
export const deleteHandle = (id: string): Promise<void> => saveHandles(useAppStore.getState().handles.filter(h => h.id !== id));
export function duplicateHandle(id: string): Promise<void> {
  const list = useAppStore.getState().handles, src = list.find(h => h.id === id);
  if (!src) return Promise.resolve();
  return saveHandles([...list, normalizeHandle({ ...clone(src), id: genId('handle'), name: nextHandleName(`${src.name} copy`, list), isDefault: false, createdAt: Date.now(), updatedAt: Date.now() })]);
}
export const handleUseCount = (id: string, groups = useAppStore.getState().doorGroups): number =>
  groups.filter(g => g.handleId === id || Object.values(g.handles ?? {}).some(s => s.handleId === id)).length;

const normRule = (raw: Partial<HandleRule> | undefined, d: HandleRule): HandleRule => ({
  orient: raw?.orient === 'v' || raw?.orient === 'h' || raw?.orient === 'auto' ? raw.orient : d.orient,
  edgeGap: round1(num(raw?.edgeGap, d.edgeGap, 0, 3000)), endGap: round1(num(raw?.endGap, d.endGap, 0, 3000)),
});
export function normalizeHandlePlace(raw: Partial<HandlePlace> & { id: string }): HandlePlace {
  const r = (raw.rules ?? {}) as Partial<Record<HandleCat, Partial<HandleRule>>>;
  return {
    id: raw.id, name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Standard', createdAt: raw.createdAt ?? Date.now(), ...(raw.updatedAt ? { updatedAt: raw.updatedAt } : {}),
    rules: { door: normRule(r.door, HANDLE_RULE_DEF.door), flap: normRule(r.flap, HANDLE_RULE_DEF.flap), drawer: normRule(r.drawer, HANDLE_RULE_DEF.drawer) },
  };
}
/** KULP PAYLARI: tek kayıt (kütüphane değil). */
export const handlePlaceOf = (st: Pick<St, 'handlePlaces'> = useAppStore.getState()): HandlePlace => st.handlePlaces[0] ?? normalizeHandlePlace({ id: 'hplace-std' });
export function saveHandleRule(cat: HandleCat, patch: Partial<HandleRule>): Promise<void> {
  const cur = handlePlaceOf(), next = normalizeHandlePlace({ ...cur, rules: { ...cur.rules, [cat]: { ...cur.rules[cat], ...patch } }, updatedAt: Date.now() });
  useAppStore.getState().setHandlePlaces([next]);
  return libraryPut('settings', { id: HANDLE_PLACES_ID, list: [next] });
}
/** KATALOG AÇILIŞI: kayıt hiç yoksa üç temsili kulp gelir (hiçbiri sahnenin kulpu değil → kapaklar kulpsuz başlar). */
export async function loadHandleLibrary(rec: { list?: Handle[] } | undefined, placeRec: { list?: HandlePlace[] } | undefined): Promise<void> {
  const st = useAppStore.getState();
  if (Array.isArray(rec?.list)) st.setHandles(rec!.list!.filter(h => h && h.id).map(normalizeHandle));
  else await saveHandles(HANDLE_SHAPES.map((shape, i) => normalizeHandle({ id: `handle-std-${shape}`, kind: 'rep', shape, name: shape === 'knob' ? 'Knob (sample)' : `${HANDLE_SHAPE_LABEL[shape]} handle (sample)`, createdAt: Date.now() + i })));
  st.setHandlePlaces([normalizeHandlePlace(placeRec?.list?.[0]?.id ? placeRec.list[0] : { id: 'hplace-std' })]);
}

/* ───────── ÇÖZÜM ───────── */
export interface HandleHoleAt { id: string; /** kapağın DIŞ yüzünde (gövde-yerel) */ center: Vec3; /** ekranda, kapağın sol-alt köşesinden */ sx: number; sy: number; d: number; depth: number; ok: boolean }
/** Kapaktaki BİR kulp: noktası · ekrandaki ortası ve ölçüsü (kapağın sol-alt köşesinden) · dik mi · delikleri. */
export interface HandleSpot { point: HandlePoint; cx: number; cy: number; ex: number; ey: number; vert: boolean; holes: HandleHoleAt[]; error: string | null }
export interface HandleDoor {
  key: string; groupId: string; leafId: string; leaf: number; vfId: string; panelId: string; num: number; type: DoorType; cat: HandleCat; box: CavityBox;
  /** kapak ekseni + dışa yön · ekranda SAĞA (ua · us) ve YUKARI (va · vs) */ na: Ax; ns: Sg; ua: Ax; us: Sg; va: Ax; vs: Sg;
  width: number; height: number; thickness: number; /** serbest (menteşesiz) kenar ekranda; çekmecede yok */ free: 'L' | 'R' | 'T' | 'B' | null;
  handle: Handle | null; rule: HandleRule; spec: DoorHandleSpec | undefined;
  /** kulp sayısı (0 = kulpsuz) · seçilebilen noktalar · seçili noktalar (sayı kadar) · her kulbun yeri */ n: 0 | 1 | 2; open: HandlePoint[]; pts: HandlePoint[]; spots: HandleSpot[];
  /** yedi noktanın ekrandaki yeri (kapağın sol-alt köşesinden; kulp o noktadayken ortası) — kapak şeması bunları çizer */ at: Record<HandlePoint, [number, number]>;
  notes: string[]; error: string | null;
}
let _handleMemo: { key: unknown[]; map: Map<string, HandleDoor[]> } | null = null;
/** Gövdenin kulp alabilen kapaklarının çözümü (üye sırasıyla). Depo dizileri değişmedikçe aynı sonuç döner. */
export function bodyHandles(shapeId: string, st: St = useAppStore.getState()): HandleDoor[] {
  const key = [st.shapes, st.doorGroups, st.handles, st.handlePlaces, st.accessoryModels];
  if (!_handleMemo || _handleMemo.key.some((x, i) => x !== key[i])) _handleMemo = { key, map: new Map() };
  let out = _handleMemo.map.get(shapeId);
  if (!out) { out = solveHandles(shapeId, st); _handleMemo.map.set(shapeId, out); }
  return out;
}
export const groupHandles = (g: Pick<DoorGroup, 'id' | 'shapeId'>, st: St = useAppStore.getState()): HandleDoor[] => bodyHandles(g.shapeId, st).filter(d => d.groupId === g.id);
const HANDLE_CAT_OF: Partial<Record<DoorType, HandleCat>> = { left: 'door', right: 'door', double: 'door', up: 'flap', fold: 'flap', down: 'flap', drawer: 'drawer' };
/** SEÇİLEBİLEN NOKTALAR: menteşe tarafındakiler kapalı; katlanır kapakta yalnız alt orta. `all` (kartta "All points") hepsini açar. */
function handleOpenPoints(type: DoorType, free: HandleDoor['free'], all: boolean): HandlePoint[] {
  if (all) return HANDLE_POINTS;
  if (type === 'fold') return ['bc'];
  return HANDLE_POINTS.filter(p => (free === 'R' ? p[1] !== 'l' : free === 'L' ? p[1] !== 'r' : free === 'B' ? p[0] !== 't' : free === 'T' ? p[0] !== 'b' : true));
}
/** KENDİLİĞİNDEN NOKTALAR (seçilmemişse; Goker, 25 Ara 2026): çekmecede üst orta · yan menteşeli kapakta menteşenin karşı kenarı — alt dolapta
 *  üst köşe, üst dolapta (`wall`) alt köşe · menteşesi üstte olanda (kalkar / katlanır) alt orta · düşer kapakta üst orta.
 *  İki kulpta o kenarın iki köşesi. */
function handleAutoPoints(type: DoorType, free: HandleDoor['free'], wall: boolean, n: 0 | 1 | 2): HandlePoint[] {
  if (free === 'R') return wall ? ['br', 'tr'] : ['tr', 'br'];
  if (free === 'L') return wall ? ['bl', 'tl'] : ['tl', 'bl'];
  if (free === 'B' || type === 'fold') return n === 2 ? ['bl', 'br'] : ['bc'];
  return n === 2 ? ['tl', 'tr'] : ['tc'];
}
function solveHandles(shapeId: string, st: St): HandleDoor[] {
  const groups = st.doorGroups.filter(g => g.shapeId === shapeId && !g.bay), parent = groups.length ? shapeById(shapeId, st.shapes) : undefined;
  if (!parent) return [];
  const out: HandleDoor[] = [], defHandle = defaultHandle(st), place = handlePlaceOf(st), floor = parent.position?.[1] ?? 0, wallBody = placementOf(parent) === 'wall';
  for (const g of groups) {
    const { u, v } = planeAxes(g.axis), ua = u as Ax, va = v as Ax, na = g.axis as Ax, ns = g.side as Sg;
    // ekranda SOL ucun u yönü ve ÜST ucun v yönü — hingeSideOf / hingeScreen ile aynı sözleşme
    const L: Sg = (g.axis === 2 && g.side < 0) || (g.axis === 0 && g.side > 0) ? 1 : -1, us = -L as Sg, vs: Sg = g.axis === 1 && g.side > 0 ? -1 : 1;
    const gHandle = g.handleId === null ? null : (g.handleId ? st.handles.find(h => h.id === g.handleId) : undefined) ?? defHandle;
    let i = 0;
    for (const leaf of doorLeaves(g.tree)) {
      const n = doorLeafMembers(leaf.type), first = i, cat = HANDLE_CAT_OF[leaf.type];
      i += n;
      if (!cat) continue;
      for (let k = 0; k < n; k++) {
        if (leaf.type === 'fold' && k === 0) continue;   // katlanır kapakta kulp yalnız alt kanatta
        const vfId = g.memberVfIds[first + k], panel = vfId ? panelOfVf(vfId, st.shapes) : undefined, box = panel ? panelLocalBox(panel, parent) : null;
        if (!vfId || !panel || !box) continue;
        const hs = hingeSideOf(g, leaf.type, k), key = hingeKey(leaf.id, k), spec = g.handles?.[key];
        const free: HandleDoor['free'] = !hs ? null : hs.along === 'u' ? (hs.sign === -us ? 'R' : 'L') : hs.sign === vs ? 'B' : 'T';
        const width = round1(box.max[ua] - box.min[ua]), height = round1(box.max[va] - box.min[va]), thickness = round1(box.max[na] - box.min[na]);
        const handle = spec?.handleId === null ? null : (spec?.handleId ? st.handles.find(h => h.id === spec.handleId) : undefined) ?? gHandle ?? null, rule = place.rules[cat];
        const open = handleOpenPoints(leaf.type, free, !!g.handleAll), wall = va === 1 && (wallBody || floor + box.min[1] >= 1000);   // üst dolap (Placement) ya da yerden yüksekte duran kapak
        const want: 0 | 1 | 2 = spec?.n === 0 ? 0 : spec?.n === 2 ? 2 : 1, count = Math.min(want, open.length) as 0 | 1 | 2;   // model seçilmemişken de: yer ve sayı modülün işi
        // seçili noktalar: elle seçilenler (açık olanlar) + eksik kalan kendiliğinden
        const pts = [...new Set([...(spec?.pts ?? []).filter(p => open.includes(p)), ...handleAutoPoints(leaf.type, free, wall, count).filter(p => open.includes(p)), ...open])].slice(0, count);
        const [Lh, Wh] = handle ? handleExtent(handle, st.accessoryModels) : [128, 12], side = free === 'L' || free === 'R';
        const spotOf = (p: HandlePoint) => {
          // auto: yan menteşeli kapağın yan köşelerinde dik (boyu kapağa sığıyorsa), öbür her yerde yatık
          const vert = rule.orient === 'v' || (rule.orient === 'auto' && side && p !== 'c' && p[1] !== 'c' && Lh + 2 * rule.endGap <= height), ex = vert ? Wh : Lh, ey = vert ? Lh : Wh;
          const cx = p === 'c' || p[1] === 'c' ? width / 2 : p[1] === 'l' ? rule.edgeGap + ex / 2 : width - rule.edgeGap - ex / 2;
          const cy = p === 'c' ? height / 2 : p[0] === 't' ? height - rule.endGap - ey / 2 : rule.endGap + ey / 2;
          // pay kapağa sığmıyorsa kulp kapağın içine çekilir (kulp kapaktan büyükse hata aşağıda yazılır)
          const fit = (c: number, e: number, size: number) => (e + 4 > size ? c : Math.max(e / 2 + 2, Math.min(size - e / 2 - 2, c)));
          return { cx: round1(fit(cx, ex, width)), cy: round1(fit(cy, ey, height)), ex: round1(ex), ey: round1(ey), vert };
        };
        const at = Object.fromEntries(HANDLE_POINTS.map(p => { const sp = spotOf(p); return [p, [sp.cx, sp.cy]]; })) as HandleDoor['at'];
        const d: HandleDoor = { key, groupId: g.id, leafId: leaf.id, leaf: k, vfId, panelId: panel.id, num: first + k + 1, type: leaf.type, cat, box, na, ns, ua, us, va, vs, width, height, thickness, free,
          handle, rule, spec, n: count, open, pts, spots: [], at, notes: [], error: null };
        if (handle && handle.kind === 'model' && !handle.modelId) d.error = 'This handle has no model yet — load one in the Handles tab';
        else for (const p of pts) {
          const sp = spotOf(p), spot: HandleSpot = { point: p, ...sp, holes: [], error: null };
          // model seçilmemiş: yalnız yer tutucu (delik yok, sahnede kulp yok)
          if (handle) {
            if (sp.cx - sp.ex / 2 < 1 || sp.cx + sp.ex / 2 > width - 1 || sp.cy - sp.ey / 2 < 1 || sp.cy + sp.ey / 2 > height - 1) spot.error = `The handle (${sp.ex} × ${sp.ey} mm) does not fit at the ${HANDLE_POINT_LABEL[p]} of this ${width} × ${height} mm front`;
            // kulp çerçevesi ekranda: yatık kulpta x → sağa, y → yukarı · dik kulpta x → yukarı, y → sola
            else for (const x of handleHolesAbs(handle)) {
              const sx = sp.cx + (sp.vert ? -x.y : x.x), sy = sp.cy + (sp.vert ? x.x : x.y), m = x.d / 2 + 1, ok = sx >= m && sx <= width - m && sy >= m && sy <= height - m;
              spot.holes.push({ id: x.id, center: handlePoint(d, sx, sy), sx: round1(sx), sy: round1(sy), d: x.d, depth: x.depth > 0 ? Math.min(x.depth, thickness) : 0, ok });
              if (!ok) d.notes.push(`A hole of the ${HANDLE_POINT_LABEL[p]} handle falls off the front`);
            }
            if (spot.error) d.notes.push(spot.error);
          }
          d.spots.push(spot);
        }
        if (handle && count > 0 && !handle.holes.length) d.notes.push('This handle has no holes — nothing is drilled');
        out.push(d);
      }
    }
  }
  return out;
}
/** Ekran noktası (kapağın sol-alt köşesinden mm) → gövde-yerel nokta, kapağın DIŞ yüzünde. */
const handlePoint = (d: Pick<HandleDoor, 'box' | 'na' | 'ns' | 'ua' | 'us' | 'va' | 'vs'>, sx: number, sy: number): Vec3 => {
  const p: Vec3 = [0, 0, 0];
  p[d.ua] = d.us > 0 ? d.box.min[d.ua] + sx : d.box.max[d.ua] - sx; p[d.va] = d.vs > 0 ? d.box.min[d.va] + sy : d.box.max[d.va] - sy; p[d.na] = d.ns > 0 ? d.box.max[d.na] : d.box.min[d.na];
  return p;
};
/** Kulp çerçevesi → gövde-yerel (Matrix4, 16 sayı): orijin kulpun ortası, kapağın dış yüzünde. */
export function handleMatrix(d: HandleDoor, sp: HandleSpot): number[] {
  const U = new THREE.Vector3(), V = new THREE.Vector3(), N = new THREE.Vector3();
  U.setComponent(d.ua, d.us); V.setComponent(d.va, d.vs); N.setComponent(d.na, d.ns);
  const X = sp.vert ? V : U, Y = sp.vert ? U.clone().negate() : V;
  return new THREE.Matrix4().makeBasis(X, Y, N).setPosition(new THREE.Vector3(...handlePoint(d, sp.cx, sp.cy))).toArray();
}
/** Kapak şemasının kulp katmanı: kapak (`yaprak:kanat`) → kulpların kutuları + yedi nokta (hepsi kapağın sol-alt köşesinden 0…1).
 *  `ghost`: modeli henüz seçilmemiş kulp — yalnız yeri bellidir (şemada kesik çizgili). */
export interface HandleCell { n: number; marks: Array<{ x0: number; y0: number; x1: number; y1: number; ok: boolean; ghost: boolean }>; points: Array<{ id: HandlePoint; x: number; y: number; on: boolean; open: boolean }> }
export function doorHandleCells(g: DoorGroup, st: St = useAppStore.getState()): Record<string, HandleCell> {
  const out: Record<string, HandleCell> = {};
  for (const d of groupHandles(g, st)) {
    const W = Math.max(1, d.width), H = Math.max(1, d.height);
    out[d.key] = {
      n: d.n, marks: d.spots.map(s => ({ x0: (s.cx - s.ex / 2) / W, x1: (s.cx + s.ex / 2) / W, y0: (s.cy - s.ey / 2) / H, y1: (s.cy + s.ey / 2) / H, ok: !s.error && !d.error, ghost: !d.handle })),
      points: d.n > 0 ? HANDLE_POINTS.map(p => ({ id: p, x: d.at[p][0] / W, y: d.at[p][1] / H, on: d.pts.includes(p), open: d.open.includes(p) })) : [],
    };
  }
  return out;
}
/** PanelEngine son geçişte sorar: bu kapağın kulp delikleri — kapağın DIŞ yüzünden içeri; derinlik 0 = boydan boya. */
export function handleHoleCuttersFor(panel: { parameters?: Record<string, unknown> }, st: St = useAppStore.getState()): HoleCutter[] {
  const pp = panel.parameters as { parentShapeId?: string; virtualFaceId?: string } | undefined;
  if (!pp?.parentShapeId || !pp.virtualFaceId || !st.doorGroups.length || !st.handles.length) return [];
  const out: HoleCutter[] = [];
  for (const d of bodyHandles(pp.parentShapeId, st)) {
    if (d.vfId !== pp.virtualFaceId || d.error || !d.handle) continue;
    const dir: Vec3 = [0, 0, 0]; dir[d.na] = -d.ns;
    for (const sp of d.spots) for (const x of sp.holes) if (x.ok) out.push(holeCutterOf({ center: x.center, dir, radius: Math.max(0.25, x.d / 2), depth: x.depth > 0 ? x.depth : d.thickness + HOLE_MOUTH }, [0, 0, 0],
      `hd:${d.groupId}:${d.key}:${sp.point}:${x.id}`, { kind: 'handle', doorGroupId: d.groupId, leafId: d.leafId, handleId: d.handle.id }));
  }
  return out;
}

/* ───────── KAPAK KARTI: sayı · nokta ───────── */
function writeHandleSpec(groupId: string, key: string, fn: (s: DoorHandleSpec) => DoorHandleSpec): void {
  const st = useAppStore.getState(), g = st.doorGroups.find(x => x.id === groupId); if (!g) return;
  const map = { ...(g.handles ?? {}) }, next = fn({ ...(map[key] ?? {}) });
  const clean = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== undefined && !(k === 'n' && v === 1) && !(k === 'pts' && !(v as HandlePoint[]).length))) as DoorHandleSpec;
  if (!Object.keys(clean).length) delete map[key]; else map[key] = clean;
  st.updateDoorGroup(groupId, { handles: Object.keys(map).length ? map : undefined });
}
/** Verilen yaprakların (bölge seçimi; null = kartın hepsi) kapaklarına kulp sayısı: 0 = kulpsuz · 1 · 2. */
export function setDoorHandleCount(g: Pick<DoorGroup, 'id' | 'shapeId'>, leafIds: string[] | null, n: 0 | 1 | 2): void {
  for (const d of groupHandles(g)) if (!leafIds || leafIds.includes(d.leafId)) writeHandleSpec(d.groupId, d.key, s => ({ ...s, n }));
}
/** Şemada bir noktaya tık: tek kulpta kulp oraya gider; iki kulpta en eski seçilen nokta yerini yenisine bırakır (seçili noktaya tık bir şey yapmaz). */
export function pickDoorHandlePoint(groupId: string, key: string, p: HandlePoint): void {
  const st = useAppStore.getState(), g = st.doorGroups.find(x => x.id === groupId), d = g ? groupHandles(g, st).find(x => x.key === key) : undefined;
  if (!d || !d.n || !d.open.includes(p) || d.pts.includes(p)) return;
  writeHandleSpec(groupId, key, s => ({ ...s, pts: d.n === 1 ? [p] : [d.pts[d.pts.length - 1], p].filter(Boolean) as HandlePoint[] }));
}
/** "All points": menteşe tarafındaki noktalar da seçilebilir. Kapanınca kapalı noktalardaki kulplar kendiliğinden noktaya döner. */
export const setGroupHandleAll = (groupId: string, on: boolean): void => useAppStore.getState().updateDoorGroup(groupId, { handleAll: on || undefined });

/* ───────── KATALOGDAN UYGULAMA ───────── */
/** NEREYE: `fronts` sahnede tıklanan kapaklar · `module` seçili modül (seçili yoksa sahnede tıklanan) · `base` / `wall` · `scene`. */
export type HandleScope = 'scene' | 'base' | 'wall' | 'module' | 'fronts';
export const HANDLE_SCOPES: HandleScope[] = ['fronts', 'module', 'base', 'wall', 'scene'];
export const HANDLE_SCOPE_LABEL: Record<HandleScope, string> = { fronts: 'Fronts I click', module: 'Module', base: 'Base cabinets', wall: 'Wall cabinets', scene: 'Whole scene' };
export const HANDLE_SCOPE_SUB: Record<HandleScope, string> = {
  fronts: 'the doors / drawer fronts you click in the scene, one by one', module: 'every front of the selected module — with none selected, of the module you click in the scene',
  base: 'every front of the cabinets standing on the floor', wall: 'every front of the cabinets hung on the wall', scene: 'every front in the scene — new doors get it too',
};
/** Gövde üst dolap mı: alt kenarı yerden 900 mm'nin üstünde. */
const isWallBody = (b: Shape): boolean => { const bb = localBboxOf(b.geometry); return (b.position?.[1] ?? 0) + (bb?.min.y ?? 0) >= 900; };
/** Kapsamdaki kapak grupları (`fronts` grup değil tek kapaktır → boş). `bodyId`: "module"de seçili modül yerine bu gövde (sahnede tıklanan). */
export function handleScopeTargets(scope: HandleScope, st: St = useAppStore.getState(), bodyId?: string): DoorGroup[] {
  const groups = st.doorGroups.filter(g => !g.bay && doorLeaves(g.tree).some(l => HANDLE_CAT_OF[l.type])), bodyOf = (g: DoorGroup) => shapeById(g.shapeId, st.shapes);
  if (scope === 'scene') return groups;
  if (scope === 'base' || scope === 'wall') return groups.filter(g => { const b = bodyOf(g); return !!b && isWallBody(b) === (scope === 'wall'); });
  if (scope !== 'module') return [];
  const sel = bodyId ? undefined : st.selectedShapeId ? shapeById(st.selectedShapeId, st.shapes) : undefined, id = bodyId ?? (sel ? (sel.type === 'panel' ? String(sel.parameters?.parentShapeId ?? '') : sel.id) : '');
  return id ? groups.filter(g => g.shapeId === id || bodyOf(g)?.parameters?.drawerHost === id) : [];
}
/** Kapsamdaki kulp alabilen ön sayısı (kapsam düğmelerinin yanındaki sayı). */
export const handleScopeCount = (scope: HandleScope, st: St = useAppStore.getState(), bodyId?: string): number =>
  handleScopeTargets(scope, st, bodyId).reduce((a, g) => a + groupHandles(g, st).length, 0);
/** MODELİ TAK (`id` null = modeli kaldır). Whole scene: sahnenin kulpu olur (yeni kapaklar da alır) ve bütün kartlar ona döner. Öbür kapsamlar:
 *  o kartların kulpu olur; "Selected fronts"ta yalnız seçili kapaklara yazılır. SAYIYA ve YERE dokunmaz (onlar kapak kartında): kulp sayısı 0
 *  olan kapak kulpsuz kalır, modeli kaldırılan kapağın yeri durur. */
export async function applyHandle(scope: HandleScope, id: string | null, bodyId?: string): Promise<number> {
  const st = useAppStore.getState(), ids = new Set(handleScopeTargets(scope, st, bodyId).map(g => g.id)), n = handleScopeCount(scope, st, bodyId);
  if (scope === 'scene') await saveHandles(st.handles.map(h => ({ ...h, isDefault: h.id === id ? true : undefined })));
  useAppStore.setState({ doorGroups: useAppStore.getState().doorGroups.map(g => {
    if (!ids.has(g.id)) return g;
    const next = { ...g }, specs = { ...(g.handles ?? {}) };
    if (scope === 'scene') delete next.handleId; else next.handleId = id;
    // kapağa özel model kayıtları kalkar (kart tek modele döner); sayı ve noktalar durur
    for (const key of Object.keys(specs)) { const s = { ...specs[key] }; delete s.handleId; if (Object.keys(s).length) specs[key] = s; else delete specs[key]; }
    next.handles = Object.keys(specs).length ? specs : undefined;
    return next;
  }) });
  return n;
}
/** TEK KAPAĞA (sahnede tıklanan): kartın kulpu aynı kalır, model o kapağa özel yazılır (`id` null = o kapakta model yok). Sayıya / yere dokunmaz. */
export function applyHandleToDoor(d: Pick<HandleDoor, 'groupId' | 'key'>, id: string | null): void {
  const st = useAppStore.getState(), g = st.doorGroups.find(x => x.id === d.groupId); if (!g) return;
  st.updateDoorGroup(g.id, { handles: { ...(g.handles ?? {}), [d.key]: { ...(g.handles?.[d.key] ?? {}), handleId: id } } });
}
/** Sahnede vurulan şekil → kulp hedefi: `door` o şekil bir kapaksa (katlanırın üst kanadı alt kanadı gösterir), `bodyId` modülü (çekmece kasası
 *  ev sahibi gövdeye çıkar). Kulp alabilen önü olmayan modül → null. */
export function handleTargetOfShape(shapeId: string, st: St = useAppStore.getState()): { door: HandleDoor | null; bodyId: string; label: string } | null {
  const sh = shapeById(shapeId, st.shapes); if (!sh) return null;
  const ownId = sh.type === 'panel' ? String(sh.parameters?.parentShapeId ?? '') : sh.id, own = shapeById(ownId, st.shapes); if (!own) return null;
  const bodyId = String(own.parameters?.drawerHost ?? own.id), vfId = sh.type === 'panel' ? (sh.parameters?.virtualFaceId as string | undefined) : undefined;
  let door: HandleDoor | null = null;
  if (vfId) for (const g of st.doorGroups) {
    if (g.shapeId !== ownId || g.bay) continue;
    const at = g.memberVfIds.indexOf(vfId); if (at < 0) continue;
    let i = 0;
    for (const leaf of doorLeaves(g.tree)) {
      const n = doorLeafMembers(leaf.type);
      if (at >= i && at < i + n) { const ds = groupHandles(g, st).filter(d => d.leafId === leaf.id); door = ds.find(d => d.vfId === vfId) ?? ds[0] ?? null; break; }
      i += n;
    }
    break;
  }
  if (!door && !handleScopeCount('module', st, bodyId)) return null;
  return { door, bodyId, label: door ? `${door.cat === 'drawer' ? 'Drawer front' : 'Door'} ${door.num}` : String(shapeById(bodyId, st.shapes)?.parameters?.name ?? 'Module') };
}
