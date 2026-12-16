/* ASKI APARATLARI — çekirdek (arayüz: Hinges.tsx › 5 · düzenleyici: Accessories.HangerEditor · sahne: Scene.BackHangers · delikler: PanelEngine son geçiş).
   Dolabı duvara asan aparat; YAN PANEL ile ARKALIK arasındaki köşeye yerleşir (solda sol yan panel, sağda sağ yan panel).
   1) APARAT (kütüphane): tip — İÇ (gövdesi dolabın içinde, arkalığın ÖNÜNDE; kancası arkalıktan geçer → arkalık KERTİLİR) · DIŞ / gizli
      (arkalığın ARKASINDA, arkalık ile duvar arasındaki payda; içeriden yalnız ayar delikleri görünür → arkalığa DELİK).
      YAN PANEL delikleri: derinlik boyunca `x` (yan panelin ARKA kenarından ya da ARKALIKTAN) · `y` üst panelin ALTINDAN · Ø · derinlik.
      ARKALIK: yok · kertik (en = yan panelin iç yüzünden, yükseklik = üst panelin altından) · delikler (yandan · üstten · Ø · oval boyu).
      Yıldızlı aparat VARSAYILAN'dır: dolap asılınca kendiliğinden o gelir.
   2) ÇÖZÜM (`bodyHangers`): arkalığın iki ucundaki yan panel + üst / alt panel bulunur; köşe başına (üst sol · üst sağ varsayılan; alt sol /
      alt sağ isteğe bağlı) delikler, kertik ve temsili modelin çerçevesi hesaplanır. Üsttekiler `drop` kadar AŞAĞI kayar; alttakiler aparatın
      yüksekliğiyle alt panele oturur, `rise` kadar YUKARI kalkar — delikler, kertik ve model birlikte kayar. Saf hesap: panel, sahne ve
      delikler aynı sonucu okur.
   3) KESİCİLER: yan panele delik silindirleri (`hangerHoleCuttersFor`), arkalığa delik + kertik / oval kutuları (`hangerBoxCuttersFor`).
   4) ARKALIK özelinde ayar (BackGroup.hanger): aparat · köşeler · kaydırma — arkalık kartının yanındaki panelden.
   Temsili modeller Goker'in örnek DWG'lerindendir (iç · dış askı aparatı): ağ bu dosyada gömülüdür (ayrı paket dosyası yok).
   Kısıt: dik duran arkalık (dolabın arka yüzü); kutular eksen-hizalı okunur. */
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  type BackGroup, type BackHangerSpec, type CavityBox, type Hanger, type HangerBackHole, type HangerCut, type HangerHole, type HangerKind,
  childPanelsOf, panelOfVf, requestRebuild, shapeById, useAppStore,
} from '../store';
import { type Vec3, genId, round1 } from './Geometry';
import { panelLocalBox, planeAxes } from './PanelGroupService';
import { isDoorPanel } from './DoorService';
import { isBackPanel } from './BackService';
import { HANGERS_ID, type HoleCutter, holeCutterOf, libraryPut } from './AccessoryService';

type St = ReturnType<typeof useAppStore.getState>;
type Ax = 0 | 1 | 2;
type Sg = 1 | -1;
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const num = (v: unknown, d: number, min = 0, max = 1e5): number => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
const txt = <K extends string>(k: K, v: unknown): Partial<Record<K, string>> => (typeof v === 'string' && v.trim() ? { [k]: v.trim() } as Record<K, string> : {});
const fmtMm = (v: number): string => String(round1(v));

// ═════════════════════════════════════════ 1. APARAT (kütüphane) ═════════════════════════════════════════
export const HANGER_KINDS: HangerKind[] = ['inner', 'outer'];
export const HANGER_KIND_LABEL: Record<HangerKind, string> = { inner: 'Inside hanger', outer: 'Concealed hanger' };
export const HANGER_KIND_SUB: Record<HangerKind, string> = {
  inner: 'inside the cabinet, in front of the back panel — the hook goes through a notch',
  outer: 'hidden behind the back panel — only the adjusting holes show inside',
};
export const HANGER_CUT_LABEL: Record<HangerCut, string> = { none: 'Nothing', notch: 'Notch', holes: 'Holes' };
export const HANGER_HOLE_MAX = 8;
const sh = (x: number, y: number, d = 10, depth = 12.5): HangerHole => ({ id: genId('hh'), x, y, d, depth });
const bh = (x: number, y: number, d: number, len = 0): HangerBackHole => ({ id: genId('hb'), x, y, d, len });
type HangerNums = Omit<Hanger, 'id' | 'name' | 'kind' | 'createdAt' | 'updatedAt' | 'layerId' | 'brand' | 'code' | 'note' | 'isDefault'>;
/* Varsayılanlar = ÖRNEK kayıtların ölçüleri (Goker'in iki DWG'si; her biri düzenleyicide değişir):
     inner — "iç askı aparatı": gövde 61.4 × 41 × 23, üst panele ve arkalığın ön yüzüne dayalı; yan yüzünde iki vida deliği arkalıktan 21 ve 53.4,
             üst panelin 30 altında. Kanca 17.5 genişliğinde, üstten 24'e iniyor → kertik 20 × 30 (DWG'de arkalık kertilmemiş).
     outer — "dış askı aparatı" (Hettich SAH 215 yapısında): 159 boyunda sac, yan panele üç Ø10 pim 32 arayla (üst panelin 69 / 101 / 133 altı).
             Pim ekseni katalogdaki gibi arkalığın arka yüzünden 5 (DWG'de 8 — arkadaki pay yalnız 12 çizilmiş); arkalıkta iki Ø15 ayar deliği
             yandan 19, ilk pimin 4 ve 54 altında (SAH 215 föyündeki ilişki). */
export const HANGER_DEFAULTS: Record<HangerKind, () => HangerNums> = {
  inner: () => ({ side: [sh(21, 30, 3, 10), sh(53.4, 30, 3, 10)], xRef: 'back', cut: 'notch', notchW: 20, notchH: 30, backHoles: [], minGap: 0, size: [61.4, 41, 23] }),
  outer: () => ({ side: [sh(5, 69), sh(5, 101), sh(5, 133)], xRef: 'back', cut: 'holes', notchW: 20, notchH: 30, backHoles: [bh(19, 73, 15), bh(19, 123, 15)], minGap: 16, size: [13.8, 159, 42.5] }),
};
const normSide = (raw: unknown, d: HangerHole[]): HangerHole[] => (Array.isArray(raw) ? (raw as Array<Partial<HangerHole>>) : d).slice(0, HANGER_HOLE_MAX).map(h => ({
  id: h?.id || genId('hh'), x: round1(num(h?.x, 20, -100, 1000)), y: round1(num(h?.y, 30, -500, 3000)), d: round1(num(h?.d, 10, 0.5, 60)), depth: round1(num(h?.depth, 12, 0.5, 60)),
}));
const normBack = (raw: unknown, d: HangerBackHole[]): HangerBackHole[] => (Array.isArray(raw) ? (raw as Array<Partial<HangerBackHole>>) : d).slice(0, HANGER_HOLE_MAX).map(h => {
  const dia = round1(num(h?.d, 15, 0.5, 120)), len = round1(num(h?.len, 0, 0, 400));
  return { id: h?.id || genId('hb'), x: round1(num(h?.x, 19, -100, 1000)), y: round1(num(h?.y, 60, -500, 3000)), d: dia, len: len > dia + 0.05 ? len : 0 };
});
export function normalizeHanger(raw: Partial<Hanger> & { id: string }): Hanger {
  const kind: HangerKind = raw.kind === 'outer' ? 'outer' : 'inner', d = HANGER_DEFAULTS[kind](), sz = Array.isArray(raw.size) ? raw.size : d.size;
  const cut: HangerCut = raw.cut === 'none' || raw.cut === 'notch' || raw.cut === 'holes' ? raw.cut : d.cut;
  return {
    id: raw.id, name: String(raw.name ?? '').trim() || HANGER_KIND_LABEL[kind], kind, layerId: raw.layerId ?? null, createdAt: raw.createdAt ?? Date.now(), updatedAt: raw.updatedAt, isDefault: !!raw.isDefault,
    ...txt('brand', raw.brand), ...txt('code', raw.code), ...txt('note', raw.note),
    side: normSide(raw.side, d.side), xRef: raw.xRef === 'edge' || raw.xRef === 'back' ? raw.xRef : d.xRef,
    cut, notchW: round1(num(raw.notchW, d.notchW, 1, 600)), notchH: round1(num(raw.notchH, d.notchH, 1, 1500)), backHoles: normBack(raw.backHoles, d.backHoles),
    minGap: kind === 'outer' ? round1(num(raw.minGap, d.minGap, 0, 100)) : 0,
    size: [num(sz[0], d.size[0], 4, 400), num(sz[1], d.size[1], 10, 600), num(sz[2], d.size[2], 4, 200)],
  };
}
export function nextHangerName(kind: HangerKind, list = useAppStore.getState().hangers): string {
  const base = HANGER_KIND_LABEL[kind], used = new Set(list.map(l => l.name));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
}
export const newHanger = (kind: HangerKind): Hanger => normalizeHanger({ id: genId('hanger'), kind, name: nextHangerName(kind), ...HANGER_DEFAULTS[kind](), createdAt: Date.now() });
/** Tipi değiştirilen taslak: o tipin tipik delikleri ve arkalık işlemi gelir. */
export const hangerWithKind = (h: Hanger, kind: HangerKind): Hanger => normalizeHanger({ ...h, ...HANGER_DEFAULTS[kind](), kind, name: h.name === HANGER_KIND_LABEL[h.kind] ? nextHangerName(kind) : h.name });
export const hangerSummary = (h: Hanger): string => {
  const n = h.side.length, back = h.cut === 'notch' ? `notch ${fmtMm(h.notchW)} × ${fmtMm(h.notchH)}` : h.cut === 'holes' ? `${h.backHoles.length} back hole${h.backHoles.length === 1 ? '' : 's'}` : 'back untouched';
  return `${n ? `${n} side hole${n === 1 ? '' : 's'} Ø${fmtMm(h.side[0].d)}` : 'no side holes'} · ${back}`;
};
/** VARSAYILAN aparat: işaretli olan, yoksa ilki. */
export const defaultHanger = (st: Pick<St, 'hangers'> = useAppStore.getState()): Hanger | null => st.hangers.find(h => h.isDefault) ?? st.hangers[0] ?? null;
export function saveHangers(list: Hanger[]): Promise<void> {
  useAppStore.getState().setHangers(list);
  return libraryPut('settings', { id: HANGERS_ID, list });
}
export function saveHanger(h: Hanger): Promise<void> {
  const list = useAppStore.getState().hangers, next = { ...normalizeHanger(h), updatedAt: Date.now() };
  const merged = list.some(x => x.id === h.id) ? list.map(x => (x.id === h.id ? next : x)) : [...list, next];
  return saveHangers(next.isDefault ? merged.map(x => (x.id === next.id ? x : { ...x, isDefault: false })) : merged);   // varsayılan tektir
}
export const setDefaultHanger = (id: string): Promise<void> => saveHangers(useAppStore.getState().hangers.map(h => ({ ...h, isDefault: h.id === id })));
export const deleteHanger = (id: string): Promise<void> => saveHangers(useAppStore.getState().hangers.filter(h => h.id !== id));
export function duplicateHanger(id: string): Promise<void> {
  const list = useAppStore.getState().hangers, src = list.find(h => h.id === id); if (!src) return Promise.resolve();
  const used = new Set(list.map(h => h.name));
  let name = `${src.name} copy`;
  for (let i = 2; used.has(name); i++) name = `${src.name} copy ${i}`;
  return saveHangers([...list, { ...clone(src), id: genId('hanger'), name, isDefault: false, createdAt: Date.now(), updatedAt: Date.now(),
    side: src.side.map(x => ({ ...x, id: genId('hh') })), backHoles: src.backHoles.map(x => ({ ...x, id: genId('hb') })) }]);
}
/** Aparatı ELLE seçmiş arkalık sayısı (varsayılanla gelenler sayılmaz). */
export const hangerUseCount = (id: string, groups = useAppStore.getState().backGroups): number => groups.filter(g => g.hanger?.hangerId === id).length;

/* HAZIR APARATLAR — üretici kataloglarından (16 Ara 2026). Bu kez föylerin ÇİZİMLERİ görüldü (tarayıcıda, büyütülerek); her kaydın GÜVEN düzeyi:
     2 = bütün değerler üreticinin çiziminden (yeşil ✓) · 1 = çizimden; bir değer föyde yok, tahmin edildi (sarı !) · 0 = temsili.
   `seen` = çizimden okunan, `guess` = föyde olmayan (ikisi de kaydın notunda yazar).
   Blum — katalog 2022/23 s. 586, "Wall hanging bracket" (gövde 57 × 41 × 18): vidalı 48N0510 — iki vida arkalıktan 14 ve 46 (yan panelin arka
     kenarından 31–45), üst panelin 33 altı; çakmalı 48N0610 — iki Ø10 × en az 11.5 delik, arkalıktan 14 ve 46, üst panelin 24 altı; ikisinde de
     arkalık kertiği 22 × 33.
   Hettich — Technik & Anwendung 2023: SAH 130 (iç, çakmalı; s. 831) — iki Ø10 × 11.5, arkalıktan 20.5 ve 52.5, üst panelin 23.7 altı, kertik
     18 × 29; SAH 215 (arkalığın arkası; s. 823) — üç Ø10 × 12.5, eksen arkalığın arka yüzünden 5, üst panelin en az 56 altı, 32 arayla; arkalıkta
     iki Ø15, yandan 19, üstten en az 60, 50 arayla; arkada en az 16 pay.
   Häfele — UK katalog 2023 s. 7.220–7.231: gizli askı 290.03.935/936 (üç Ø10 × 12.5, eksen arkalıktan 5, 32 arayla; arkalıkta iki Ø12, yandan 18,
     ilk pimin 4 altında, 50 arayla); Libra H2 290.41.910 (dört Ø10, üstten 37, 32 arayla; arkalıkta Ø35 yandan 19, üstten 51.5 — ya da 12 × 42 oval);
     Libra H1 290.41.900 (vidalı; arkalıkta iki Ø30 yandan 18.5, üstten 40 ve 64.5 — ya da 12 × 42.5 oval); iç tipler: çelik 290.02.700/701
     (vidalar arkalıktan 11 ve 43, üstten 39; kertik 24 × 28), plastik vidalı 290.00.740 (15 / 47, üstten 32; kertik yüksekliği 40),
     plastik Ø10 pimli 290.18.450/451 (14 / 46, üstten 24; kertik yüksekliği 25), plastik vidalı 290.00.400/401 (28 / 52, üstten 28; kertik 35).
   Samet — Teknik Bilgi Kataloğu s. 531, Daset: iki delik arkalığın ön yüzünden 21 ve 53 (32 arayla), üst panelin 30 altı; arkalık köşesi
     19 × 35.5 boşaltılır; arkalık arka kenardan 15–30 içeride (Knape & Vogt'un Daset föyünde aynı ölçüler).
   Mesan — ürün föyleri (Ara 2025): HANGSET — iki delik arkalıktan 20 ve 52, üst panelin 34 altı (arka delik arka kenardan 38–45);
     HANGSET XL — dört Ø10 × 11 delik, 32 × 64 kare, arka sıra arka kenardan 38–45; Gizli Dolap Askı Elemanı Set 105-02-31 — üç Ø10 pim
     üst panelin 66 / 98 / 130 altında, arkalık arka kenardan en az 16 içeride, arkalıkta 20 × 62 oval (yandan 19, üstten 13);
     Creox ve Yeni Dolap Askı Elemanı — föyde yalnız gövde çizimi var: delikler gövdenin arka ucundan ve üstünden ölçülü (gövde üst panele
     ve arkalığa dayalı varsayıldı). Force, 105-02-13, Derin (pimli), 105-02-04 / 06 eklenmedi: dolaptaki delik yeri föyde yok.
   Grass: üreticinin askı aparatı föyü bulunamadı — kayıt eklenmedi (uydurma ölçü girilmez). */
interface CatHanger { key: string; brand: string; model: string; code?: string; kind: HangerKind; trust: 0 | 1 | 2; n: Partial<HangerNums>; seen: string; guess?: string }
const pilot = (xs: number[], y: number): HangerHole[] => xs.map(x => sh(x, y, 3, 10));
const dowels = (xs: number[], ys: number[], depth: number): HangerHole[] => ys.flatMap(y => xs.map(x => sh(x, y, 10, depth)));
const HANGER_CATALOG: CatHanger[] = [
  // ── İÇ (arkalığın önünde; arkalık kertilir) ──
  { key: 'blum-screw', brand: 'Blum', model: 'Wall hanging bracket · screw-on', code: '48N0510', kind: 'inner', trust: 1, n: { side: pilot([14, 46], 33), notchW: 22, notchH: 33, size: [57, 41, 18] },
    seen: 'two fixing screws 14 and 46 mm in front of the back panel (31–45 mm from the rear edge of the cabinet side, 32 apart), 33 mm below the top panel; back cut-out 22 mm wide and 33 mm high; housing 57 × 41 × 18 mm; 130 kg per pair',
    guess: 'the screw diameter is not on the sheet — the holes here are Ø3 × 10 pilot holes' },
  { key: 'blum-knock', brand: 'Blum', model: 'Wall hanging bracket · knock-in', code: '48N0610', kind: 'inner', trust: 2, n: { side: dowels([14, 46], [24], 11.5), notchW: 22, notchH: 33, size: [57, 41, 18] },
    seen: 'two holes Ø10 × min. 11.5 mm, 14 and 46 mm in front of the back panel (31–45 mm from the rear edge of the cabinet side, 32 apart), 24 mm below the top panel; back cut-out 22 mm wide and 33 mm high; housing 57 × 41 × 18 mm' },
  { key: 'hettich-sah130', brand: 'Hettich', model: 'SAH 130', code: '0 079 724', kind: 'inner', trust: 2, n: { side: dowels([20.5, 52.5], [23.7], 11.5), notchW: 18, notchH: 29, size: [60, 41, 18] },
    seen: 'press-in hanger inside the cabinet: two holes Ø10 × 11.5 mm, 20.5 and 52.5 mm in front of the back panel (32 apart), 23.7 mm below the top panel; back panel cut-out 18 mm wide and 29 mm high; back panel 3–5 mm thick, at least 16 mm in from the rear edge; 35 kg each' },
  { key: 'hafele-steel', brand: 'Häfele', model: 'Cabinet hanger · steel, screw fixing', code: '290.02.700', kind: 'inner', trust: 1, n: { side: pilot([11, 43], 39), notchW: 24, notchH: 28, size: [60, 46, 15.5] },
    seen: 'two fixing screws 11 and 43 mm in front of the rear panel (32 apart), 39 mm below the top panel; rear panel cut-out 24 mm wide and 28 mm high; rear panel at least 10 mm in from the rear edge; body 55 × 30 × 15.5 mm, 60 × 46 × 27 overall',
    guess: 'the screw diameter is not on the sheet — Ø3 × 10 pilot holes' },
  { key: 'hafele-plastic-screw', brand: 'Häfele', model: 'Cabinet hanger · plastic, screw fixing', code: '290.00.740', kind: 'inner', trust: 1, n: { side: pilot([15, 47], 32), notchW: 18, notchH: 40, size: [60, 44.5, 16] },
    seen: 'two fixing screws 15 and 47 mm in front of the rear panel (32 apart), 32 mm below the top panel; rear panel cut-out 40 mm high; housing 60 × 44.5 × 16 mm, hook 15 mm wide; screws Ø4.5',
    guess: 'the WIDTH of the cut-out is not dimensioned — 18 mm is taken (housing 16 mm); Ø3 × 10 pilot holes' },
  { key: 'hafele-plastic-dowel', brand: 'Häfele', model: 'Cabinet hanger · plastic, Ø10 dowels', code: '290.18.450', kind: 'inner', trust: 1, n: { side: dowels([14, 46], [24], 12), notchW: 18, notchH: 25, size: [64, 39, 15] },
    seen: 'two dowel holes Ø10, 14 and 46 mm in front of the rear panel (32 apart), 24 mm below the top panel; rear panel cut-out 25 mm high; rear panel 17–20 mm in from the rear edge; housing 64 × 39 × 15 mm',
    guess: 'the hole depth (12 mm taken) and the WIDTH of the cut-out (18 mm taken) are not on the sheet' },
  { key: 'hafele-plastic-screw2', brand: 'Häfele', model: 'Cabinet hanger · plastic, screw fixing 28 / 52', code: '290.00.400', kind: 'inner', trust: 1, n: { side: pilot([28, 52], 28), notchW: 18, notchH: 35, size: [60, 38, 15] },
    seen: 'two fixing screws 28 and 52 mm in front of the rear panel (24 apart), 28 mm below the top panel; rear panel cut-out 35 mm high; housing 60 × 38 × 15 mm; screws Ø4.5',
    guess: 'the WIDTH of the cut-out is not dimensioned — 18 mm is taken; Ø3 × 10 pilot holes' },
  // ── DIŞ / gizli (arkalığın arkasında; arkalığa ayar delikleri) ──
  { key: 'hettich-sah215', brand: 'Hettich', model: 'SAH 215', code: '9 277 719', kind: 'outer', trust: 2, n: { side: dowels([5], [56, 88, 120], 12.5), backHoles: [bh(19, 60, 15), bh(19, 110, 15)], minGap: 16, size: [13.8, 159, 42.5] },
    seen: 'behind the back panel: three side pins — holes Ø10 × 12.5 mm, axis 5 mm behind the rear face of the back panel, the first at least 56 mm below the top panel, 32 apart; two holes Ø15 in the back panel 19 mm from the cabinet side, the first at least 60 mm below the top, 50 apart; at least 16 mm behind the back panel; must also be screwed into the cabinet side (Ø3.5 × 20); 45 kg each; fit in the upper third of the cabinet when there is no top panel' },
  { key: 'hafele-concealed', brand: 'Häfele', model: 'Concealed cabinet hanger · press-fit dowels', code: '290.03.935', kind: 'outer', trust: 1, n: { side: dowels([5], [56, 88, 120], 12.5), backHoles: [bh(18, 60, 12), bh(18, 110, 12)], minGap: 16, size: [16, 104, 30] },
    seen: 'three holes Ø10 × 12.5 mm in the cabinet side, axis 5 mm behind the rear panel, 32 apart; two holes Ø12 in the rear panel 18 mm from the cabinet side, the upper one 4 mm below the top dowel hole, 50 apart; at least 16 mm behind the rear panel; hanger 30 mm wide, 104 mm high; 130 kg per pair',
    guess: 'the height of the first hole is not dimensioned (the sheet only says "upper third of the cabinet") — 56 mm below the top panel is taken' },
  { key: 'hafele-libra-h2', brand: 'Häfele', model: 'Libra H2 · dowels', code: '290.41.910', kind: 'outer', trust: 2, n: { side: dowels([5], [37, 69, 101, 133], 13), backHoles: [bh(19, 51.5, 35)], minGap: 16, size: [15, 142.2, 39.4] },
    seen: 'four face borings Ø10 in the cabinet side, axis 5 mm behind the rear panel, the first 37 mm below the top panel, 32 apart, 13 mm deep; in the rear panel a round hole Ø35 for the cover cap, 19 mm from the cabinet side and 51.5 mm below the top panel — or instead an oval hole 12 mm wide from 40 to 82 mm below the top; service gap 16–20 mm; hanger 39.4 × 142.2 × 15 mm; 150 kg per pair' },
  { key: 'hafele-libra-h1', brand: 'Häfele', model: 'Libra H1 · screw mounting', code: '290.41.900', kind: 'outer', trust: 1, n: { side: [], backHoles: [bh(18.5, 40, 30), bh(18.5, 64.5, 30)], minGap: 16, size: [15, 100, 36] },
    seen: 'screwed to the cabinet side with Ø3.5 × 20 screws; in the rear panel two overlapping holes Ø30, 18.5 mm from the cabinet side, 40 and 64.5 mm below the top panel — or instead an oval hole 12 mm wide from 31 to 73.5 mm below the top; service gap 16–21 mm; hanger 36 × 100 × 15 mm; 150 kg per pair',
    guess: 'the positions of the fixing screws are not on the sheet — no side holes are drilled; add pilot holes if you want them' },
  // ── SAMET ──
  { key: 'samet-daset', brand: 'Samet', model: 'Daset', code: '1990441 / 1990442', kind: 'inner', trust: 1, n: { side: pilot([21, 53], 30), notchW: 19, notchH: 35.5, size: [65, 35, 19] },
    seen: 'Samet technical catalogue p. 531: two fixing holes 21 and 53 mm in front of the back panel (32 apart), 30 mm below the top panel; the back panel is cut away 19 mm from the cabinet side and 35.5 mm down from the top panel; back panel 15–30 mm in from the rear edge; 80 kg per pair (the Knape & Vogt Daset sheet shows the same measures)',
    guess: 'the screw diameter is not on the sheet — Ø3 × 10 pilot holes; housing size (65 × 35 × 19) is only for the picture' },
  // ── MESAN ──
  { key: 'mesan-hangset-dowel', brand: 'Mesan', model: 'HANGSET · dowels', code: '105-02-54 / 105-02-55', kind: 'inner', trust: 1, n: { side: dowels([20, 52], [34], 11), notchW: 25, notchH: 45, size: [62, 40, 24] },
    seen: 'Mesan HANGSET sheet: two holes 20 and 52 mm in front of the back panel (32 apart), 34 mm below the top panel; rear hole 38–45 mm from the rear edge with wall bracket 105-03-28, 30–38 mm with rail 105-03-08 (back panel 18–25 mm in); hook 15 × 18 mm; 150 kg per pair',
    guess: 'the hole size is not on the HANGSET sheet — Ø10 × 11 is taken from the HANGSET XL sheet (same dowels); the back-panel cut-out is not dimensioned — 25 × 45 mm is taken, check it on a sample' },
  { key: 'mesan-hangset-screw', brand: 'Mesan', model: 'HANGSET · screws', code: '105-02-51 / 105-02-52', kind: 'inner', trust: 1, n: { side: pilot([20, 52], 34), notchW: 25, notchH: 45, size: [62, 40, 24] },
    seen: 'Mesan HANGSET sheet: two chipboard screws 20 and 52 mm in front of the back panel (32 apart), 34 mm below the top panel; rear hole 38–45 mm from the rear edge with wall bracket 105-03-28, 30–38 mm with rail 105-03-08; 150 kg per pair',
    guess: 'the screw diameter is not on the sheet — Ø3 × 10 pilot holes; the back-panel cut-out is not dimensioned — 25 × 45 mm is taken, check it on a sample' },
  { key: 'mesan-hangset-xl', brand: 'Mesan', model: 'HANGSET XL · dowels', code: '105-02-56 / 105-02-57', kind: 'inner', trust: 1, n: { side: dowels([38, 70], [34, 98], 11), xRef: 'edge', notchW: 25, notchH: 45, size: [70, 120, 24] },
    seen: 'Mesan HANGSET XL sheet: four holes Ø10 × 11 mm in a 32 × 64 mm square; the rear row 38–45 mm from the rear edge of the cabinet side with wall bracket 105-03-28 (30–38 mm with rail 105-03-08) — the smallest value, 38, is used',
    guess: 'the height of the top row is not on the sheet — 34 mm below the top panel is taken from the HANGSET sheet; the back-panel cut-out is not dimensioned — 25 × 45 mm is taken, check it on a sample' },
  { key: 'mesan-creox', brand: 'Mesan', model: 'Creox · dowels', code: '105-02-34', kind: 'inner', trust: 1, n: { side: dowels([15, 47], [25], 11), notchW: 26, notchH: 40, size: [62, 35, 24.5] },
    seen: 'Mesan Creox sheet (drawing of the hanger only): housing 62 × 35 × 24.5 mm, two Ø10 × 10 plastic dowels 15 and 47 mm from the rear end of the housing (32 apart), 25 mm below its top; hook 13.5 mm high, 15–30 mm behind the housing; 150 kg per pair',
    guess: 'the sheet has no cabinet drilling plan — the housing is taken to sit against the top panel and the back panel, so the holes are 15 / 47 mm in front of the back panel and 25 mm below the top panel; hole depth 11 and the back-panel cut-out (26 × 40) are taken' },
  { key: 'mesan-yeni', brand: 'Mesan', model: 'Yeni Dolap Askı Elemanı · screws', code: '105-02-18 / 105-02-19', kind: 'inner', trust: 1, n: { side: [sh(24, 32, 3, 10), sh(56, 32, 3, 10)], notchW: 27, notchH: 42, size: [60, 40, 25] },
    seen: 'Mesan sheet (drawing of the hanger only): housing 60 × 40 × 25 mm, two Ø4.5 screw holes 24 and 56 mm from the rear end of the housing (32 apart), 32 mm below its top; hook 35 mm behind the housing; 150 kg per pair',
    guess: 'the sheet has no cabinet drilling plan — the housing is taken to sit against the top panel and the back panel, so the screws are 24 / 56 mm in front of the back panel and 32 mm below the top panel (Ø3 × 10 pilot holes); the back-panel cut-out (27 × 42) is taken' },
  { key: 'mesan-concealed', brand: 'Mesan', model: 'Gizli Dolap Askı Elemanı · 3 dowels', code: '105-02-31', kind: 'outer', trust: 1, n: { side: dowels([3], [66, 98, 130], 11), backHoles: [bh(29, 44, 20, 62)], minGap: 16, size: [11, 146, 55] },
    seen: 'Mesan concealed hanger set sheet: three Ø10 dowels in the cabinet side, 66, 98 and 130 mm below the top panel (32 apart); back panel at least 16 mm in from the rear edge; in the back panel an oval hole 20 mm wide and 62 mm long, 19 mm from the cabinet side and 13 mm below the top panel (for the adjusting screws); hanger 55 × 146 × 11 mm; 100 kg each; fit in the upper third of the cabinet when there is no top panel',
    guess: 'the distance of the dowels behind the back panel is not dimensioned — 3 mm is measured off the drawing; hole depth 11 (dowels stand 10 out) is taken — check both on a sample before drilling' },
];
const hangerCatId = (key: string) => `hanger-cat-${key}`;
const TRUST_NOTE = ['Representative — enter the hole positions from the maker\'s template before drilling', 'From the maker\'s drawing; one value is not on the sheet and was taken — see below', 'Checked: every value is read from the maker\'s drawing'];
function catalogHanger(c: CatHanger, createdAt = Date.now()): Hanger {
  return normalizeHanger({ id: hangerCatId(c.key), kind: c.kind, name: `${c.brand} ${c.model}`, brand: c.brand, code: c.code, createdAt, ...HANGER_DEFAULTS[c.kind](), ...c.n,
    note: `${TRUST_NOTE[c.trust]}. From the ${c.brand} sheet: ${c.seen}.${c.guess ? ` Not on the sheet: ${c.guess}.` : ''}` });
}
export const HANGER_BRANDS = [...new Set(HANGER_CATALOG.map(c => c.brand))];
const HANGER_CATALOG_KEY = 'yago.hangers.catalog', HANGER_CATALOG_V = 1;
const HANGER_SEED: Array<[HangerKind, string, boolean]> = [['inner', 'Inside hanger (sample)', true], ['outer', 'Concealed hanger (sample)', false]];
const SEED_INFO: Record<HangerKind, string> = {
  inner: 'From your inside-hanger drawing: housing 61.4 × 41 × 23 mm against the top panel and the back panel, two screw holes 21 and 53.4 mm in front of the back panel, 30 mm below the top panel (Ø3 × 10 pilot holes). Not in the drawing: the notch in the back panel — 20 × 30 mm is taken (the hook is 17.5 mm wide and reaches 24 mm below the top)',
  outer: 'From your concealed-hanger drawing: plate 159 mm high, three side pins Ø10, 69 / 101 / 133 mm below the top panel. Taken from the Hettich SAH 215 sheet (the same build): pin axis 5 mm behind the back panel (your drawing has 8 with only 12 mm behind the back — the sheet needs 16), holes 12.5 deep, two Ø15 holes in the back panel 19 mm from the side, 4 and 54 mm below the first pin',
};
const seedHanger = (k: HangerKind, name: string, isDefault: boolean, createdAt: number, id = `hanger-std-${k}`): Hanger =>
  normalizeHanger({ id, kind: k, name, isDefault, ...HANGER_DEFAULTS[k](), note: `${TRUST_NOTE[1]}. ${SEED_INFO[k]}.`, createdAt });
/** GÜVEN ROZETİ: dokunulmamış hazır kayıt / örnek için 0 | 1 | 2; kullanıcının kaydettiği (kendi ölçüleri) için null. */
export function hangerTrust(h: Pick<Hanger, 'id' | 'updatedAt'>): 0 | 1 | 2 | null {
  if (h.updatedAt) return null;
  const c = HANGER_CATALOG.find(x => hangerCatId(x.key) === h.id); if (c) return c.trust;
  return HANGER_SEED.some(([k]) => `hanger-std-${k}` === h.id) ? 1 : null;
}
export const HANGER_TRUST_TITLE = TRUST_NOTE;
/** KÜTÜPHANE AÇILIŞI: kayıt hiç yoksa iki örnek gelir (iç örnek VARSAYILAN); ardından hazır aparatlar bir kez eklenir (silinen geri gelmez,
 *  sürüm artınca dokunulmamışlar yenilenir). */
export async function loadHangerLibrary(rec: { list?: Hanger[] } | undefined): Promise<void> {
  let list = Array.isArray(rec?.list) ? rec!.list!.filter(h => h && h.id).map(normalizeHanger) : null;
  const first = !list;
  if (!list) list = HANGER_SEED.map(([k, name, def], i) => seedHanger(k, name, def, Date.now() + i));
  let seen: { v: number; ids: string[] } = { v: 0, ids: [] };
  try { const raw = JSON.parse(localStorage.getItem(HANGER_CATALOG_KEY) ?? 'null') as typeof seen | null; if (raw && typeof raw === 'object') seen = { v: Number(raw.v) || 0, ids: Array.isArray(raw.ids) ? raw.ids : [] }; } catch { /* ilk kez */ }
  const stale = seen.v < HANGER_CATALOG_V;
  list = list.map(h => {
    if (!stale || h.updatedAt) return h;
    const c = HANGER_CATALOG.find(x => hangerCatId(x.key) === h.id), seed = HANGER_SEED.find(([k]) => `hanger-std-${k}` === h.id);
    return c ? { ...catalogHanger(c, h.createdAt), isDefault: h.isDefault } : seed ? seedHanger(seed[0], h.name, !!h.isDefault, h.createdAt, h.id) : h;
  });
  const add = HANGER_CATALOG.filter(c => !seen.ids.includes(hangerCatId(c.key)) && !list!.some(h => h.id === hangerCatId(c.key)));
  list = [...list, ...add.map((c, i) => catalogHanger(c, Date.now() + 10 + i))];
  try { localStorage.setItem(HANGER_CATALOG_KEY, JSON.stringify({ v: HANGER_CATALOG_V, ids: [...new Set([...seen.ids, ...HANGER_SEED.map(([k]) => `hanger-std-${k}`), ...HANGER_CATALOG.map(c => hangerCatId(c.key))])] })); } catch { /* yok */ }
  if (first || add.length || stale) await saveHangers(list); else useAppStore.getState().setHangers(list);
}

// ═════════════════════════════════════════ 2. ÇÖZÜM ═════════════════════════════════════════
export type HangerSpotKey = 'tl' | 'tr' | 'bl' | 'br';
export const HANGER_SPOTS: HangerSpotKey[] = ['tl', 'tr', 'bl', 'br'];
export const HANGER_SPOT_LABEL: Record<HangerSpotKey, string> = { tl: 'top left', tr: 'top right', bl: 'bottom left', br: 'bottom right' };
/** Köşe açık mı: üsttekiler varsayılan AÇIK, alttakiler varsayılan KAPALI. */
export const hangerSpotOn = (s: BackHangerSpec | undefined, k: HangerSpotKey): boolean => (k === 'tl' || k === 'tr' ? s?.[k] !== false : s?.[k] === true);
export interface HangerHoleAt { center: Vec3; dir: Vec3; d: number; depth: number; id: string; vfId: string; kind: 'hanger-side' | 'hanger-back'; ok: boolean }
export interface HangerBoxAt { vfId: string; box: CavityBox; key: string }
export interface HangerSpot {
  key: HangerSpotKey; end: 'left' | 'right'; row: 'top' | 'bottom'; hostVf: string | null; ok: boolean; note: string | null;
  /** üst panelin altından aşağı kayma (üstte `drop`; altta aparat alt panele oturacak kadar − `rise`) */ shift: number;
  side: HangerHoleAt[]; back: HangerHoleAt[]; /** arkalıktan çıkarılan kutular: kertik + oval deliklerin düz kısmı */ boxes: HangerBoxAt[];
  /** kertiğin arkalık düzlemindeki dikdörtgeni (önizleme): [e0, e1, w0, w1] gövde-yerel */ notch: [number, number, number, number] | null;
  /** temsili modelin çerçevesi (Matrix4, 16 sayı): kanonik (yandan içeri · öne · yukarı) → gövde-yerel; sağ uçta aynalı */ frame: number[] | null;
}
export interface BackHangers {
  groupId: string; shapeId: string; on: boolean; hanger: Hanger | null; spec: BackHangerSpec | undefined; custom: boolean;
  na: Ax; ns: Sg; ea: Ax; /** önden bakışta SOL ucun `ea` eksenindeki yönü */ leftSign: Sg;
  /** arkalığın (parçaların birleşimi) kutusu · iki yan panelin iç yüzü · üst panelin altı · alt panelin üstü (yoksa null) */
  box: CavityBox; faces: { left: number | null; right: number | null }; roof: number | null; floor: number | null;
  /** arkalığın arkasındaki pay (yan panelin arka kenarına kadar) · çakma (yan panelin arka kenarında) mı */ gap: number; nailed: boolean;
  spots: HangerSpot[]; notes: string[]; error: string | null;
}
interface Host { vfId: string; box: CavityBox; thin: Ax }
const thinAxis = (b: CavityBox): Ax => { const d = [0, 1, 2].map(i => b.max[i] - b.min[i]); return d.indexOf(Math.min(...d)) as Ax; };
const lap = (a: CavityBox, b: CavityBox, i: number): number => Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]);
const boxKey = (b: CavityBox): string => `${b.min.map(round1).join(',')}/${b.max.map(round1).join(',')}`;
/** Temsili modelin DWG'deki bağlama noktası (kanonik): dış tipte en üst pimin ekseni (arkalığın arka yüzünden 8 geride, sacın tepesinden 69 aşağıda). */
const OUTER_PIN = { y: -8, z: -69, gap: 3 } as const;
/** Kanonik çerçeve → gövde-yerel (sütunlar: yandan içeri · dolabın önüne · yukarı; `o` = yan panelin iç yüzü ∩ arkalık yüzü ∩ üst başvuru). */
export const hangerFrame = (o: Vec3, ex: Vec3, ey: Vec3, ez: Vec3): number[] =>
  [ex[0], ex[1], ex[2], 0, ey[0], ey[1], ey[2], 0, ez[0], ez[1], ez[2], 0, o[0], o[1], o[2], 1];
let _memo: { key: unknown[]; map: Map<string, BackHangers[]> } | null = null;
/** Gövdenin arkalıklarının askı çözümü — askısız arkalıklar da listede (`on` = false; arkalık kartının şeridi okur). */
export function bodyHangers(shapeId: string, st: St = useAppStore.getState()): BackHangers[] {
  const key = [st.shapes, st.backGroups, st.hangers];
  if (!_memo || _memo.key.some((x, i) => x !== key[i])) _memo = { key, map: new Map() };
  let out = _memo.map.get(shapeId);
  if (!out) { out = solveBody(shapeId, st); _memo.map.set(shapeId, out); }
  return out;
}
export const groupHangers = (g: Pick<BackGroup, 'id' | 'shapeId'>, st: St = useAppStore.getState()): BackHangers | null => bodyHangers(g.shapeId, st).find(x => x.groupId === g.id) ?? null;
function solveBody(shapeId: string, st: St): BackHangers[] {
  const groups = st.backGroups.filter(g => g.shapeId === shapeId && !g.drawerBottom), parent = groups.length ? shapeById(shapeId, st.shapes) : undefined;
  if (!parent) return [];
  const hosts: Host[] = [];
  for (const p of childPanelsOf(shapeId, st.shapes)) {
    const vfId = (p.parameters as { virtualFaceId?: string } | undefined)?.virtualFaceId, box = vfId && !isDoorPanel(p) && !isBackPanel(p) ? panelLocalBox(p, parent) : null;
    if (vfId && box) hosts.push({ vfId, box, thin: thinAxis(box) });
  }
  return groups.map(g => solveGroup(g, hosts, st));
}
function solveGroup(g: BackGroup, hosts: Host[], st: St): BackHangers {
  const na = g.axis as Ax, ns = g.side as Sg, { u, v } = planeAxes(g.axis), ea = u as Ax, wa = v as Ax, fd = -ns as Sg;   // fd: dolabın ÖNÜNE doğru
  const L: Sg = na === 2 ? ns : -ns as Sg;   // önden bakan için sol = (arkaya bakış yönü × yukarı)'nın tersi
  const spec = g.hanger, on = !!spec, hanger = on ? (spec!.hangerId ? st.hangers.find(h => h.id === spec!.hangerId) : undefined) ?? defaultHanger(st) : null;
  const custom = !!spec && (spec.hangerId != null || spec.tl === false || spec.tr === false || !!spec.bl || !!spec.br || !!spec.drop || !!spec.rise);
  const parent = shapeById(g.shapeId, st.shapes);
  const pieces: Array<{ vfId: string; box: CavityBox }> = [];
  for (const vfId of g.memberVfIds) { const p = panelOfVf(vfId, st.shapes), box = p && parent ? panelLocalBox(p, parent) : null; if (box) pieces.push({ vfId, box }); }
  const B: CavityBox = { min: [0, 0, 0], max: [0, 0, 0] };
  for (const k of [0, 1, 2] as Ax[]) { B.min[k] = pieces.length ? Math.min(...pieces.map(p => p.box.min[k])) : 0; B.max[k] = pieces.length ? Math.max(...pieces.map(p => p.box.max[k])) : 0; }
  const base = { groupId: g.id, shapeId: g.shapeId, on, hanger, spec, custom, na, ns, ea, leftSign: L, box: B };
  const none = (error: string | null): BackHangers => ({ ...base, faces: { left: null, right: null }, roof: null, floor: null, gap: 0, nailed: false, spots: [], notes: [], error });
  if (!pieces.length) return none(on ? 'The back panel is not built yet' : null);
  if (wa !== 1 || na === 1) return none(on ? 'Hangers are placed on upright back panels only' : null);
  const rear = ns < 0 ? B.min[na] : B.max[na], front = ns < 0 ? B.max[na] : B.min[na], T = Math.abs(front - rear);
  // Yan paneller: arkalığın ucunda duran DİK parça (iç yüzü arkalığın kenarına en yakın olan); arkalık ona girer (kanallı) ya da arka kenarını örter (çakma).
  const rearOf = (b: CavityBox) => (ns < 0 ? b.min[na] : b.max[na]), frontOf = (b: CavityBox) => (ns < 0 ? b.max[na] : b.min[na]);
  const near = (b: CavityBox) => fd * (rear - rearOf(b)) > -T - 2 && fd * (rear - rearOf(b)) < 90 && fd * (frontOf(b) - front) > 30;
  const sideAt = (sg: Sg): { h: Host; face: number } | null => {
    const e = sg < 0 ? B.min[ea] : B.max[ea];
    let best: { h: Host; face: number; s: number } | null = null;
    for (const h of hosts) {
      if (h.thin !== ea || lap(h.box, B, wa) < Math.min(60, (B.max[wa] - B.min[wa]) * 0.3) || !near(h.box)) continue;
      const face = sg < 0 ? h.box.max[ea] : h.box.min[ea], ov = sg < 0 ? face - e : e - face;
      if (ov < -15 || ov > 45) continue;
      const s = lap(h.box, B, wa) - Math.abs(ov);
      if (!best || s > best.s) best = { h, face, s };
    }
    return best;
  };
  const capAt = (top: boolean): number | null => {
    const e = top ? B.max[wa] : B.min[wa];
    let best: number | null = null, gapBest = 1e9;
    for (const h of hosts) {
      if (h.thin !== wa || lap(h.box, B, ea) < (B.max[ea] - B.min[ea]) * 0.3 || !near(h.box)) continue;
      const face = top ? h.box.min[wa] : h.box.max[wa], ov = top ? e - face : face - e;
      if (ov < -15 || ov > 45 || Math.abs(ov) > gapBest) continue;
      best = face; gapBest = Math.abs(ov);
    }
    return best;
  };
  const hitL = sideAt(L), hitR = sideAt(-L as Sg), roof = capAt(true), floor = capAt(false);
  const hostRear = hitL ?? hitR, gap = hostRear ? Math.max(0, round1(fd * (rear - rearOf(hostRear.h.box)))) : 0, nailed = !!hostRear && fd * (front - rearOf(hostRear.h.box)) < 0.5;
  const shared = { faces: { left: hitL?.face ?? null, right: hitR?.face ?? null }, roof, floor, gap, nailed };
  if (!on) return { ...base, ...shared, spots: [], notes: [], error: null };
  if (!hanger) return { ...base, ...shared, spots: [], notes: [], error: 'No hanger in the library yet — add one under Accessories › Hangers' };
  const y0 = roof ?? B.max[wa], yF = floor ?? B.min[wa], notes: string[] = [];
  const P = (axE: number, axN: number, axW: number): Vec3 => { const p: Vec3 = [0, 0, 0]; p[ea] = axE; p[na] = axN; p[wa] = axW; return p; };
  const inside = (b: CavityBox, p: Vec3, a: Ax, c: Ax, m: number) => p[a] >= b.min[a] + m && p[a] <= b.max[a] - m && p[c] >= b.min[c] + m && p[c] <= b.max[c] - m;
  const dirN: Vec3 = [0, 0, 0]; dirN[na] = ns;   // arkalık delikleri içeriden (ön yüzden) arkaya doğru delinir
  const spots = HANGER_SPOTS.filter(k => hangerSpotOn(spec, k)).map((key): HangerSpot => {
    const end = key[1] === 'l' ? 'left' : 'right', row = key[0] === 't' ? 'top' : 'bottom', sg = (end === 'left' ? L : -L) as Sg, hit = end === 'left' ? hitL : hitR, tag = `${g.id}:${key}`;
    const shift = round1(Math.max(0, row === 'top' ? num(spec?.drop, 0, 0, 5000) : y0 - yF - hanger.size[1] - num(spec?.rise, 0, 0, 5000)));
    if (!hit) return { key, end, row, hostVf: null, ok: false, note: `No side panel at the ${end} end of the back panel`, shift, side: [], back: [], boxes: [], notch: null, frame: null };
    const hb = hit.h.box, f = hit.face, edge = rearOf(hb), top = y0 - shift;
    const dirE: Vec3 = [0, 0, 0]; dirE[ea] = sg;
    // YAN PANEL: derinlikte arka kenardan içeri ya da arkalıktan (iç tipte ön yüzünden öne, dış tipte arka yüzünden arkaya).
    const side = hanger.side.map((h): HangerHoleAt => {
      const n = hanger.xRef === 'edge' ? edge + fd * h.x : hanger.kind === 'inner' ? front + fd * h.x : rear - fd * h.x;
      const center = P(f, n, top - h.y);
      return { center, dir: dirE, d: h.d, depth: h.depth, id: `${tag}:s:${h.id}`, vfId: hit.h.vfId, kind: 'hanger-side', ok: inside(hb, center, na, wa, h.d / 2 + 1) && h.depth <= hb.max[ea] - hb.min[ea] - 1 };
    });
    // ARKALIK: kertik (köşede; aşağı kaymışsa yandan açılan pencere) ya da delikler (yuvarlak / oval).
    const back: HangerHoleAt[] = [], boxes: HangerBoxAt[] = [];
    let notch: HangerSpot['notch'] = null, cutOk = true;
    const n0 = Math.min(rear, front) - 3, n1 = Math.max(rear, front) + 3;
    const pushBox = (e0: number, e1: number, w0: number, w1: number): boolean => {
      const box: CavityBox = { min: [0, 0, 0], max: [0, 0, 0] };
      box.min[ea] = Math.min(e0, e1); box.max[ea] = Math.max(e0, e1); box.min[wa] = Math.min(w0, w1); box.max[wa] = Math.max(w0, w1); box.min[na] = n0; box.max[na] = n1;
      const hits = pieces.filter(p => lap(p.box, box, ea) > 0.05 && lap(p.box, box, wa) > 0.05);
      for (const p of hits) boxes.push({ vfId: p.vfId, box, key: boxKey(box) });
      return hits.length > 0;
    };
    if (hanger.cut === 'notch') {
      const w1 = top - hanger.notchH;
      notch = [f, f - sg * hanger.notchW, w1, top];
      // köşede kertik arkalığın kenarlarından dışarı taşar (kanala giren kısım da kesilsin); alt panele değiyorsa aşağı da
      cutOk = pushBox(f + sg * 60, f - sg * hanger.notchW, w1 <= yF + 0.5 ? w1 - 60 : w1, shift < 0.5 ? top + 60 : top);
    } else if (hanger.cut === 'holes') {
      for (const h of hanger.backHoles) {
        const cx = f - sg * h.x, cy = top - h.y, r = h.d / 2, half = h.len > h.d ? (h.len - h.d) / 2 : 0;
        const piece = pieces.find(p => inside(p.box, P(cx, front, cy), ea, wa, 0));
        const ok = !!piece && inside(piece.box, P(cx, front, cy + half), ea, wa, r) && inside(piece.box, P(cx, front, cy - half), ea, wa, r);
        for (const dy of half > 0 ? [half, -half] : [0]) back.push({ center: P(cx, front, cy + dy), dir: dirN, d: h.d, depth: T + 2, id: `${tag}:b:${h.id}:${dy > 0 ? 'a' : dy < 0 ? 'b' : 'o'}`, vfId: piece?.vfId ?? '', kind: 'hanger-back', ok });
        if (half > 0 && piece) boxes.push((() => { const box: CavityBox = { min: [0, 0, 0], max: [0, 0, 0] }; box.min[ea] = cx - r; box.max[ea] = cx + r; box.min[wa] = cy - half; box.max[wa] = cy + half; box.min[na] = n0; box.max[na] = n1; return { vfId: piece.vfId, box, key: boxKey(box) }; })());
      }
    }
    const badS = side.filter(x => !x.ok).length, badB = back.filter(x => !x.ok).length;
    const note = badS ? `${HANGER_SPOT_LABEL[key]}: ${badS} side hole${badS === 1 ? ' falls' : 's fall'} off the side panel` : badB ? `${HANGER_SPOT_LABEL[key]}: a back panel hole falls off the back panel` : !cutOk ? `${HANGER_SPOT_LABEL[key]}: the notch misses the back panel` : null;
    if (note) notes.push(note);
    // TEMSİLİ MODEL: iç tip köşeye dayalı (yan panelin iç yüzü · arkalığın ön yüzü · üst başvuru); dış tip en üst pimiyle yan paneldeki ilk deliğe
    // oturur (üst panelin altını aşmaz), delik yoksa arkalığın arka yüzüne dayanır.
    const ex: Vec3 = [0, 0, 0], ey: Vec3 = [0, 0, 0], ez: Vec3 = [0, 0, 0]; ex[ea] = -sg; ey[na] = fd; ez[wa] = 1;
    const firstS = [...side].sort((a, b) => b.center[wa] - a.center[wa])[0];
    const o = hanger.kind === 'inner' ? P(f, front, top) : firstS ? P(f, firstS.center[na] - fd * OUTER_PIN.y, Math.min(top, firstS.center[wa] - OUTER_PIN.z)) : P(f, rear + fd * OUTER_PIN.gap, top);
    return { key, end, row, hostVf: hit.h.vfId, ok: true, note, shift, side, back, boxes, notch, frame: hangerFrame(o, ex, ey, ez) };
  });
  for (const s of spots) if (!s.ok && s.note) notes.push(s.note);
  if (roof == null) notes.push('No top panel above the back panel — heights are measured from the top edge of the back panel');
  if (hanger.kind === 'outer' && nailed) notes.push('The back panel is nailed on the rear edges — a concealed hanger needs a grooved back panel set in from the rear');
  else if (hanger.kind === 'outer' && hanger.minGap > 0 && gap < hanger.minGap - 0.05) notes.push(`Only ${fmtMm(gap)} mm behind the back panel — ${hanger.name} needs ${fmtMm(hanger.minGap)} mm (raise the setback of the back panel)`);
  if (spots.some(s => s.row === 'bottom') && floor == null) notes.push('No bottom panel under the back panel — the lower hangers sit on the bottom edge of the back panel');
  return { ...base, ...shared, spots, notes, error: spots.length && spots.every(s => !s.ok) ? spots[0].note ?? 'No side panel to carry the hanger' : null };
}
export function hangerTotals(b: BackHangers | null): { n: number; bad: number } {
  return !b || !b.on ? { n: 0, bad: 0 } : { n: b.spots.filter(s => s.ok).length, bad: (b.error ? 1 : 0) + b.notes.length };
}

// ═════════════════════════════════════════ 3. KESİCİLER (PanelEngine son geçiş) ═════════════════════════════════════════
const liveOf = (panel: { parameters?: Record<string, unknown> }, st: St): { vfId: string; list: BackHangers[] } | null => {
  const pp = panel.parameters as { parentShapeId?: string; virtualFaceId?: string } | undefined;
  if (!pp?.parentShapeId || !pp.virtualFaceId || !st.hangers.length || !st.backGroups.some(g => g.hanger && g.shapeId === pp.parentShapeId)) return null;
  return { vfId: pp.virtualFaceId, list: bodyHangers(pp.parentShapeId, st).filter(b => b.on && !b.error && b.hanger) };
};
/** Bu panelin askı delikleri: yan panelde aparatın pim / vida delikleri, arkalıkta ayar delikleri (oval deliğin iki ucu). */
export function hangerHoleCuttersFor(panel: { parameters?: Record<string, unknown> }, st: St = useAppStore.getState()): HoleCutter[] {
  const live = liveOf(panel, st); if (!live) return [];
  const out: HoleCutter[] = [];
  for (const b of live.list) for (const s of b.spots) for (const x of [...s.side, ...s.back]) {
    if (!x.ok || x.vfId !== live.vfId) continue;
    out.push(holeCutterOf({ center: x.center, dir: x.dir, radius: Math.max(0.25, x.d / 2), depth: Math.max(0.5, x.depth) }, [0, 0, 0], `hg:${x.id}`,
      { kind: x.kind, backGroupId: b.groupId, hangerId: b.hanger!.id, spot: s.key }));
  }
  return out;
}
/** Bu ARKALIK parçasından çıkarılan kutular: kertik + oval deliklerin düz kısmı. */
export function hangerBoxCuttersFor(panel: { parameters?: Record<string, unknown> }, st: St = useAppStore.getState()): CavityBox[] {
  const live = liveOf(panel, st); if (!live) return [];
  const out: CavityBox[] = [], seen = new Set<string>();
  for (const b of live.list) for (const s of b.spots) for (const x of s.boxes) {
    if (x.vfId !== live.vfId || seen.has(x.key)) continue;
    seen.add(x.key); out.push({ min: [...x.box.min] as Vec3, max: [...x.box.max] as Vec3 });
  }
  return out;
}
/** Kutu kesicilerinin imzası (PanelEngine aksesuar imzasına eklenir: kertik değişince arkalık yeniden kesilsin). */
export const hangerBoxSig = (panel: { parameters?: Record<string, unknown> }, st: St = useAppStore.getState()): string => {
  const boxes = hangerBoxCuttersFor(panel, st);
  return boxes.length ? `|N${boxes.map(boxKey).sort().join(';')}` : '';
};
/* YENİLEME: askıyı etkileyen bir şey değişince (arkalık özelinde ayar, kütüphanedeki aparat) yalnız deliği / kertiği değişen paneller yeniden
   üretilir. Geometriyi değiştiren işlemler zaten gövdeyi üretir (kesiciler orada gelir). */
function cutSig(shapeId: string, st: St): string {
  const parts: string[] = [];
  for (const b of bodyHangers(shapeId, st)) {
    if (!b.on || b.error) continue;
    for (const s of b.spots) {
      for (const x of [...s.side, ...s.back]) if (x.ok) parts.push(`${x.center.map(round1).join(',')}/${x.d}/${x.depth}`);
      for (const x of s.boxes) parts.push(`${x.vfId}:${x.key}`);
    }
  }
  return parts.join(';');
}
const _sigs = new Map<string, string>();
let _queued = false;
function refreshHangerCuts(): void {
  _queued = false;
  const st = useAppStore.getState();
  if (st.drawerEdit || st.drawerSampleBusy) return;
  const bodies = new Set(st.backGroups.filter(g => !g.drawerBottom && (g.hanger || _sigs.has(g.shapeId))).map(g => g.shapeId));
  for (const id of [..._sigs.keys()]) if (!bodies.has(id)) _sigs.delete(id);
  for (const id of bodies) {
    if (!shapeById(id, st.shapes)) continue;
    const sig = cutSig(id, st);
    if (sig === (_sigs.get(id) ?? '')) continue;
    _sigs.set(id, sig);
    void requestRebuild(id, { connectorsOnly: true }).catch(e => console.warn('[YAGO][ASKI] delikler yenilenemedi:', e));
  }
}
useAppStore.subscribe((st, prev) => {
  if (_queued || (st.backGroups === prev.backGroups && st.hangers === prev.hangers)) return;
  _queued = true;
  setTimeout(refreshHangerCuts, 260);
});

// ═════════════════════════════════════════ 4. ARKALIK ÖZELİNDE AYAR ═════════════════════════════════════════
/** Askı ayarını yazar: `null` = dolap asılmıyor (aparatlar kalkar); yama = alanlar birleşir (undefined alan varsayılana döner). */
export function setBackHanger(groupId: string, patch: Partial<BackHangerSpec> | null): void {
  const st = useAppStore.getState(), g = st.backGroups.find(x => x.id === groupId); if (!g) return;
  if (!patch) { if (g.hanger) st.updateBackGroup(groupId, { hanger: undefined }); return; }
  const next: BackHangerSpec = { ...(g.hanger ?? {}), ...patch };
  for (const k of Object.keys(next) as Array<keyof BackHangerSpec>) if (next[k] === undefined) delete next[k];
  st.updateBackGroup(groupId, { hanger: next });
}
/** Köşeyi aç / kapat (üsttekiler varsayılan açık, alttakiler kapalı). */
export const setBackHangerSpot = (g: Pick<BackGroup, 'id' | 'hanger'>, k: HangerSpotKey, on: boolean): void =>
  setBackHanger(g.id, { [k]: k === 'tl' || k === 'tr' ? (on ? undefined : false) : (on ? true : undefined) } as Partial<BackHangerSpec>);
/** Askı panelini aç (arkalık kartının yanında); dolap henüz asılı değilse varsayılan aparatla üst iki köşeye asar. */
export function openHangerPanel(g: Pick<BackGroup, 'id' | 'shapeId' | 'hanger'>, label?: string): void {
  if (!g.hanger) setBackHanger(g.id, {});
  useAppStore.getState().setHangerFit({ shapeId: g.shapeId, groupId: g.id, label });
}

// ═════════════════════════════════════════ 5. TEMSİLİ MODELLER (Goker'in örnek DWG'leri) ═════════════════════════════════════════
/* İki DWG'nin (iç_askı_aparatı · askı_aparatı_dış) aparat ağları, kanonik çerçevede: x yan panelin iç yüzünden dolabın içine · y arkalık yüzünden
   dolabın önüne (iç tipte arkalığın ÖN yüzü, dış tipte ARKA yüzü; arkası eksi) · z üst panelin altından yukarı (aşağısı eksi). Köşe noktaları
   0.01 mm adımlı int16, üçgenler uint16 dizin; base64. Ağ küçük olduğu için (3 500 üçgen) kaynakta durur: ayrı paket dosyası yüklenmez. */
export type HangerTone = 'shell' | 'zinc' | 'satin';
/** Parça tonları → donanım malzemesi (Scene.MetalMat): plastik gövde (açık renk) · çinko kanca / sac · saten duvar parçası. */
export const HANGER_MAT: Record<HangerTone, { kind: 'plastic' | 'zinc' | 'satin'; color?: string }> = { shell: { kind: 'plastic', color: '#d3cdc0' }, zinc: { kind: 'zinc' }, satin: { kind: 'satin' } };
export interface HangerModelPart { tone: HangerTone; geo: THREE.BufferGeometry }
const MODEL_SRC: Record<'innerBody' | 'innerHook' | 'outerHanger' | 'outerWall', [string, string]> = {
  innerBody: ['AAAAACjxAAAAAPDxAAAAAAAAAACMACjxAACMAPDxAACMAAAAAABsB0j0AACHB+TzAACHB6z0AADQB5vzAADQB/X0AAA0CIDzAAA0CBD1AACYCJvzAACYCPX0AADhCOTzAADhCKz0AAD8CEj0AACCCvDxAADaDPzvAADCEOTzAABME/DxAAAUFEj0AAAvFOTzAAAvFKz0AAB4FJvzAAB4FPX0AADcFIDzAADcFBD1AABAFZvzAABAFfX0AACJFeTzAACJFaz0AACkFUj0AAAIFvDxAADHFhbyAABqF4LyAADWFyXzAAD8F+TzAAD8FwAAHQAAAOHwHQCMAOHwZAAAAMTwZACMAMTwyAAAAKbyyAAAAEr/yACkBqbyyACkBkr/wgEAAMz3wgEAAHz8wgGkBsz3wgGkBnz8WAIAAMz3WAIAAHz8WAKkBsz3WAKkBnz84gQAAMz34gQAAHz84gSkBsz34gSkBnz8eAUAAMz3eAUAAHz8eAWkBsz3eAWkBnz8owUAAEr/owWkBkr/uAUAAEP/uAWkBkP/ywUAAC//ywWkBi//3AUAAKby3AUAAPD+3AWkBqby3AWkBvD+OgeMAPDxOgeMAAAAOgdsB0j0OgeHB+TzOgeHB6z0OgfQB5vzOgfQB/X0Ogc0CIDzOgc0CBD1OgeYCJvzOgeYCPX0OgfhCOTzOgfhCKz0Ogf8CEj0OgeCCvDxOgfaDPzvOgfCEOTzOgdME/DxOgcUFEj0OgcvFOTzOgcvFKz0Ogd4FJvzOgd4FPX0OgfcFIDzOgfcFBD1OgdAFZvzOgdAFfX0OgeJFeTzOgeJFaz0OgekFUj0OgcIFvDxOgfHFhbyOgdqF4LyOgfWFyXzOgf8F+TzOgf8FwAAmAgAAMTwmAgAAAAAmAiMAMTwmAiMAAAA3wgAAOHw3wgAAOP/3wiMAOHw3wiMAOP//AgAACjx/AgAAPDx/AgAAJz//AiMACjx/AiMAPDx/AiMAJz/', 'MQAyADMAMQAzADIAMgAxADAAMgAwADEAPwA8AD0APwA9ADwAPAA/AD4APAA+AD8AMQA3ADUAMQA1ADcANwAxADMANwAzADEANgAyADAANgAwADIAMAA0ADYAMAA2ADQANwA0ADUANwA1ADQANAA3ADYANAA2ADcAOwA/AD0AOwA9AD8APQA5ADsAPQA7ADkAPgA6ADgAPgA4ADoAOAA8AD4AOAA+ADwAOQA6ADsAOQA7ADoAOgA5ADgAOgA4ADkAAgAEAAUAAgAFAAQAAQADAAQAAQAEAAMABAACAAEABAABAAIAAwABAAAAAwAAAAEAdQBxAHsAdQB7AHEASwB7AHEASwBxAHsAegB7AEoAegBKAHsASwBKAHsASwB7AEoAKwBKAAQAKwAEAEoASgBwAHoASgB6AHAAAwArAAQAAwAEACsAKwBwAEoAKwBKAHAAdAB5AHAAdABwAHkAcAB5AHoAcAB6AHkAKQArAAMAKQADACsAbgArACoAbgAqACsAKwBuAHAAKwBwAG4AKgB3AG4AKgBuAHcAbgB2AHIAbgByAHYAAAAqACgAAAAoACoAKgABAHcAKgB3AAEAdwB2AG4AdwBuAHYAAQAqAAAAAQAAACoAAQAtACwAAQAsAC0ARgABACwARgAsAAEARgB4AHcARgB3AHgAAQBGAHcAAQB3AEYARwB4AEYARwBGAHgARwBEAG8ARwBvAEQAAgBAAC0AAgAtAEAAAQACAC0AAQAtAAIAbwBAAAIAbwACAEAAQgBvAEQAQgBEAG8AeABHAG8AeABvAEcAeABvAHMAeABzAG8AbwBCAEAAbwBAAEIASwBxAG8ASwBvAHEABQBLAAIABQACAEsAbwACAEsAbwBLAAIAewB3AHgAewB4AHcAegB2AHcAegB3AHYAdwB7AHoAdwB6AHsAdgB6AHkAdgB5AHoAIAAmAB4AIAAeACYAJwAeACYAJwAmAB4AIQAfACYAIQAmAB8AIAAhACYAIAAmACEAJwAaABwAJwAcABoAFAAWABgAFAAYABYAFAAYABoAFAAaABgAJwAcAB4AJwAeABwAFAAaACcAFAAnABoAJAAfACMAJAAjAB8AIwAfACIAIwAiAB8AHwAkACUAHwAlACQAFQAiABsAFQAbACIAIgAdABsAIgAbAB0AFQAbABkAFQAZABsAIgAfAB0AIgAdAB8AHwAlACYAHwAmACUAFwAVABkAFwAZABUAFwAWABQAFwAUABYAFAAOABAAFAAQAA4AEQASABQAEQAUABIAEAARABQAEAAUABEADgAUACcADgAnABQACgAMAAUACgAFAAwADgAFAAwADgAMAAUABQAIAAoABQAKAAgACAAEAAYACAAGAAQABAAIAAUABAAFAAgADgAnAAUADgAFACcAFAASABMAFAATABIADwASABEADwARABIAEgAPAA0AEgANAA8AEgAJAAQAEgAEAAkABwAEAAkABwAJAAQACwAJABIACwASAAkABAAHAAYABAAGAAcAEgANAAsAEgALAA0AFwAUABUAFwAVABQAWwAiABUAWwAVACIAIgBbAGgAIgBoAFsAWwAUAFoAWwBaABQAFABbABUAFAAVAFsAEwBaABQAEwAUAFoAWgATAFkAWgBZABMAWQASAFgAWQBYABIAEgBZABMAEgATAFkASgASAAQASgAEABIAEgBKAFgAEgBYAEoABQBtAEsABQBLAG0AbQAFACcAbQAnAAUAJgBtACcAJgAnAG0AbQAmAGwAbQBsACYAbAAmACUAbAAlACYAbAAlAGsAbABrACUAJABrACUAJAAlAGsAagBrACQAagAkAGsAaAAjACIAaAAiACMAaQBqACQAaQAkAGoAIwBoAGkAIwBpAGgAIwBpACQAIwAkAGkATgBKAEsATgBLAEoAUABOAEsAUABLAE4ATABKAE4ATABOAEoATQBKAEwATQBMAEoASwBSAFAASwBQAFIAVABaAFYAVABWAFoAWgBXAFYAWgBWAFcAVABSAEsAVABLAFIAbQBaAFQAbQBUAFoAUQBYAE8AUQBPAFgASgBPAFgASgBYAE8AUQBTAFgAUQBYAFMATwBKAE0ATwBNAEoAVQBXAFgAVQBYAFcAWgBYAFcAWgBXAFgAWABaAFkAWABZAFoAWwBaAF0AWwBdAFoAUwBVAFgAUwBYAFUAbQBUAEsAbQBLAFQAbQBiAGAAbQBgAGIAWgBeAFwAWgBcAF4AYABeAFoAYABaAF4AbABmAGQAbABkAGYAYgBtAGQAYgBkAG0AZgBsAGcAZgBnAGwAbABlAGcAbABnAGUAbQBsAGQAbQBkAGwAYABaAG0AYABtAFoAXwBhAFsAXwBbAGEAaABhAGMAaABjAGEAWwBhAGgAWwBoAGEAaQBlAGoAaQBqAGUAZQBoAGMAZQBjAGgAZQBpAGgAZQBoAGkAZQBrAGoAZQBqAGsAZQBsAGsAZQBrAGwAXQBfAFsAXQBbAF8AWgBcAF0AWgBdAFwAEQBWAFcAEQBXAFYAEABUAFYAEABWAFQADABQAFIADABSAFAACABMAE4ACABOAEwATgBQAAoATgAKAFAAUgBUAA4AUgAOAFQAVgARABAAVgAQABEAVAAQAA4AVAAOABAAUAAMAAoAUAAKAAwATAAIAAYATAAGAAgATgAKAAgATgAIAAoAUgAOAAwAUgAMAA4AIABmAGcAIABnAGYAHgBkAGYAHgBmAGQAGgBgAGIAGgBiAGAAGABcAF4AGABeAFwAXgBgABoAXgAaAGAAYgBkABwAYgAcAGQAZwAhACAAZwAgACEAZgAgAB4AZgAeACAAYgAcABoAYgAaABwAXAAYABYAXAAWABgAXgAaABgAXgAYABoAZAAeABwAZAAcAB4AKAArACkAKAApACsAAwAAACkAAwApAAAAKwAoACoAKwAqACgAKQAAACgAKQAoAAAAdgB5AHIAdgByAHkAdAByAHkAdAB5AHIAbgB0AHAAbgBwAHQAcgB0AG4AcgBuAHQAewB4AHMAewBzAHgAdQB7AHMAdQBzAHsAcQB1AG8AcQBvAHUAcwBvAHUAcwB1AG8AQwBAAEIAQwBCAEAAQABDAEEAQABBAEMAQwBCAEQAQwBEAEIASQBEAEcASQBHAEQARABJAEUARABFAEkAQwBEAEUAQwBFAEQARwBIAEkARwBJAEgASABHAEYASABGAEcALABIAEYALABGAEgASAAsAC4ASAAuACwALgAsAC0ALgAtACwALQAvAC4ALQAuAC8AQAAvAC0AQAAtAC8ALwBAAEEALwBBAEAANgAuADIANgAyAC4ASAAuADYASAA2AC4APgBIADoAPgA6AEgAOgBIADYAOgA2AEgANwA7ADoANwA6ADsAOgA2ADcAOgA3ADYASQBIAD4ASQA+AEgALwAyAC4ALwAuADIANwAzAC8ANwAvADMASQA/ADsASQA7AD8ANwBBADsANwA7AEEALwAzADIALwAyADMALwBBADcALwA3AEEAQQBFAEkAQQBJAEUARQBBAEMARQBDAEEAQQBJADsAQQA7AEkAPgA/AEkAPgBJAD8ABgBNAEwABgBMAE0ABwBPAE0ABwBNAE8ACwBTAFEACwBRAFMADwBXAFUADwBVAFcAVQBTAA0AVQANAFMAUQBPAAkAUQAJAE8ATQAGAAcATQAHAAYATwAHAAkATwAJAAcAUwALAA0AUwANAAsAVwAPABEAVwARAA8AVQANAA8AVQAPAA0AUQAJAAsAUQALAAkAFgBdAFwAFgBcAF0AFwBfAF0AFwBdAF8AHQBjAGEAHQBhAGMAIQBnAGUAIQBlAGcAZQBjAB8AZQAfAGMAYQBfABsAYQAbAF8AXQAWABcAXQAXABYAXwAXABkAXwAZABcAYQAbAB0AYQAdABsAZQAfACEAZQAhAB8AYwAdAB8AYwAfAB0AXwAZABsAXwAbABkA'],
  innerHook: ['ZAA89sD5ZAA89nz8ZACg9sD5ZABu+Q35ZACl+er4ZAC6+cz3ZAC6+az4ZADA+cz3ZADA+Xz8ZQAs9rj5aAAg9qr5bgAR9on5egD99UL5gQD19Xz8gQAH+sz3gQAH+nz8lADn9bH4yADY9Yz3yADY9Xz8yAAk+sz3yAAk+nz88gDY9aD28gCg9qD2LAGg9sD5LAGg9nz8LAFu+Q35LAGl+er4LAG6+az4LAG6+fr4LAG6+Xz8XgEk+sz3XgEk+nz8ggHY9aD2ggHY9cz3ggGg9qD2ggGg9sz3pQFB+sz3pQFB+nz8wgGI+sz3wgGI+nz8wgEAAMz3wgEAAHz89AG6+cz39AG6+fr49AG6+Xz8OwLX+cz3OwLX+fr4OwLX+Xz8WAIe+sz3WAIe+vr4WAIe+nz8WAIk+sz3WAIk+nz8WAIAAMz3WAIAAHz84gQe+sz34gQe+vr44gQe+nz84gQk+sz34gQk+nz84gQAAMz34gQAAHz8/wTX+cz3/wTX+fr4/wTX+Xz8RgW6+cz3RgW6+fr4RgW6+Xz8eAWI+sz3eAWI+nz8eAUAAMz3eAUAAHz8lQVB+sz3lQVB+nz8uAXY9aD2uAXY9cz3uAWg9qD2uAWg9sz33AUk+sz33AUk+nz8Dgag9sD5Dgag9nz8DgZu+Q35Dgal+er4Dga6+az4Dga6+fr4Dga6+Xz8SAbY9aD2SAag9qD2cgbY9Yz3cgbY9Xz8cgYk+sz3cgYk+nz8pgbn9bH4uQb19Xz8uQYH+sz3uQYH+nz8wAb99UL5zAYR9on50gYg9qr51QYs9rj51gY89sD51gY89nz81gag9sD51gZu+Q351gal+er41ga6+cz31ga6+az41gbA+cz31gbA+Xz8', 'RwBEAEUARwBFAEQARABHAEYARABGAEcAPAA6AEQAPABEADoASABEADoASAA6AEQARgA8AEQARgBEADwAOgBOAEgAOgBIAE4AOwBJAE8AOwBPAEkAOwBFAEkAOwBJAEUARwBFAD0ARwA9AEUAOwA9AEUAOwBFAD0AOAA6ADsAOAA7ADoAOwA5ADgAOwA4ADkAOgA4ADcAOgA3ADgAJwAoACkAJwApACgAKAAnACYAKAAmACcAMwAkAB4AMwAeACQAMwAmACQAMwAkACYAKAAmADUAKAA1ACYAMwA1ACYAMwAmADUANgA0ACcANgAnADQAJQAnADQAJQA0ACcAKQA2ACcAKQAnADYANAAfACUANAAlAB8ANAAxADIANAAyADEAMAAxADMAMAAzADEANAAzADEANAAxADMABwAIAAYABwAGAAgABAAGAAgABAAIAAYABgAFAAcABgAHAAUAAAACAAEAAAABAAIACAACAAMACAADAAIAAwAEAAgAAwAIAAQAAgAIAAEAAgABAAgAaABQAGcAaABnAFAAUABoAFIAUABSAGgAZwBlAGYAZwBmAGUAZwBtAGgAZwBoAG0AbQBnAGYAbQBmAGcAawBpAG0AawBtAGkAaABtAGkAaABpAG0AagBrAGwAagBsAGsAbQBsAGsAbQBrAGwAGQACABcAGQAXAAIAAgAZAAMAAgADABkAGQAXAB0AGQAdABcAGAAdABcAGAAXAB0AGQAcABoAGQAaABwAHAAbABoAHAAaABsAHQAcABkAHQAZABwAUgBVAFYAUgBWAFUAUwBUAFUAUwBVAFQAVgBQAFIAVgBSAFAAUgBTAFUAUgBVAFMAUABWAFEAUABRAFYAFwBRABgAFwAYAFEAUQAXAFAAUQBQABcAYgBlAGcAYgBnAGUAZABlAGMAZABjAGUAYgBjAGUAYgBlAGMAYgBnAGEAYgBhAGcAYQBnAF0AYQBdAGcAWABdAGcAWABnAF0AXQBYAFkAXQBZAFgAVwBZAFgAVwBYAFkAWABMAEoAWABKAEwASgBXAFgASgBYAFcASwBMAE0ASwBNAEwATABLAEoATABKAEsAIwAgACEAIwAhACAAIAAjACIAIAAiACMASwAjACEASwAhACMAIwBLAE0AIwBNAEsAIAAVABEAIAARABUASgBZAFcASgBXAFkAEQAhACAAEQAgACEASwAhABIASwASACEAEQASACEAEQAhABIAWgBZAEsAWgBLAFkASwBZAEoASwBKAFkAEgBaAEsAEgBLAFoAIAAWABUAIAAVABYAFgAgACIAFgAiACAAIwAXAAIAIwACABcATQBnAFAATQBQAGcAUAAXAE0AUABNABcAFwAjAE0AFwBNACMAIwACABYAIwAWAAIAWABNAEwAWABMAE0AZwBNAFgAZwBYAE0AFgAiACMAFgAjACIADAAQAAIADAACABAAFgACABAAFgAQAAIAFQAWABEAFQARABYAEAARABYAEAAWABEACwACAAAACwAAAAIACwAAAAoACwAKAAAACQAKAAAACQAAAAoADAACAAsADAALAAIAWgBmAF4AWgBeAGYAUQBmAFoAUQBaAGYATwBWAEMATwBDAFYAbQBmAFEAbQBRAGYAUQBaABIAUQASAFoAVgBtAFEAVgBRAG0AYABtAFwAYABcAG0AXABtAFYAXABWAG0AQwA5ADsAQwA7ADkAOwBPAEMAOwBDAE8ATwBcAFYATwBWAFwAQAA5AEMAQABDADkAGAAIAB0AGAAdAAgAHwAsAB0AHwAdACwAAQASAA0AAQANABIAGAASAAEAGAABABIAEgAYAFEAEgBRABgAAQAIABgAAQAYAAgAMgAvACwAMgAsAC8AMgAsADQAMgA0ACwAFAAIAA8AFAAPAAgAFAAfAB0AFAAdAB8AHwA0ACwAHwAsADQAHQAIABQAHQAUAAgAEwAHAAUAEwAFAAcABwATAA4ABwAOABMAEwAFAB4AEwAeAAUAMAAqAC0AMAAtACoAHgAqADMAHgAzACoAMAAzACoAMAAqADMABQAqAB4ABQAeACoANwA+AEEANwBBAD4AQQA6ADcAQQA3ADoAOgBBAE4AOgBOAEEAWwBqAGwAWwBsAGoATgBqAFsATgBbAGoAXwBbAGwAXwBsAFsAQQBqAE4AQQBOAGoAEwAfABQAEwAUAB8AHwATAB4AHwAeABMAagBBAFQAagBUAEEAQgBUAEEAQgBBAFQAawBqAFQAawBUAGoAQgBVAFQAQgBUAFUAGwAqAAUAGwAFACoABgAbAAUABgAFABsAKwAbABwAKwAcABsAKgAbACsAKgArABsAHQArABwAHQAcACsAKwAdACwAKwAsAB0AQwBVAEIAQwBCAFUAVQBDAFYAVQBWAEMAOwA8AD0AOwA9ADwAPAA7ADoAPAA6ADsANgAzADQANgA0ADMAMwA2ADUAMwA1ADYATgBcAE8ATgBPAFwAXABOAFsAXABbAE4ATgBPAEkATgBJAE8ASABOAEkASABJAE4ARABIAEUARABFAEgASQBFAEgASQBIAEUAJwAkACYAJwAmACQAJQAeACQAJQAkAB4AHwAeACUAHwAlAB4AJwAlACQAJwAkACUADgAPAAgADgAIAA8AEwAUAA8AEwAPABQACAAHAA4ACAAOAAcADwAOABMADwATAA4AYABsAG0AYABtAGwAXwBsAGAAXwBgAGwAWwBfAFwAWwBcAF8AYABcAF8AYABfAFwAXgBmAGMAXgBjAGYAZgBlAGQAZgBkAGUAYwBmAGQAYwBkAGYAXgBjAGIAXgBiAGMAWgBdAFkAWgBZAF0AYQBdAF4AYQBeAF0AWgBeAF0AWgBdAF4AYgBhAF4AYgBeAGEADQALAAoADQAKAAsADQAQAAwADQAMABAAEgARABAAEgAQABEADAALAA0ADAANAAsACQAAAAEACQABAAAAEAANABIAEAASAA0ADQAKAAEADQABAAoAAQAKAAkAAQAJAAoANwA4AD8ANwA/ADgAPgA3AD8APgA/ADcAQQA+AEIAQQBCAD4APwBCAD4APwA+AEIAOAA5AD8AOAA/ADkAQAA/ADkAQAA5AD8AQgBAAEMAQgBDAEAAPwBAAEIAPwBCAEAAMQAwAC0AMQAtADAALgAxAC0ALgAtADEAKwAuACoAKwAqAC4ALQAqAC4ALQAuACoAMgAxAC4AMgAuADEALwAyAC4ALwAuADIALAAvACsALAArAC8ALgArAC8ALgAvACsAawBUAFMAawBTAFQAaQBrAFMAaQBTAGsAaABpAFIAaABSAGkAUwBSAGkAUwBpAFIAGwAGAAQAGwAEAAYAGgAbAAQAGgAEABsAGQAaAAMAGQADABoABAADABoABAAaAAMA'],
  outerHanger: ['bvvs+gzMbvvs+ozYbvvs+gzlbvt++6rKbvt++27Nbvt++yrXbvt+++7Zbvt++6rjbvt++27mbvvg/BjKbvvg/ADObvvg/JjWbvvg/IDabvvg/Bjjbvvg/ADnbvtC/qrKbvtC/m7NbvtC/irXbvtC/u7ZbvtC/qrjbvtC/m7mbvvU/gzMbvvU/ozYbvvU/gzl7P9w+eTB7P9w+czF7P9w+Rj87P9w+QAA7P9u++TB7P9u+8zF7P9u+xj87P9u+wAAAAAs/MzFAAAs/DrKAAAs/N7NAAAs/LrWAAAs/F7aAAAs/DrjAAAs/N7mAAAs/FjpAAA2/FjpAAA2/Pj4AABn/CfKAABn/PHNAABn/KfWAABn/HHaAABn/CfjAABn/PHmAACk/MzFAACk/BzKAACk/PzNAACk/JzWAACk/HzaAACk/BzjAACk/PzmAACk/FjpAADU/ljpAADU/vj4ZABw+eTBZABw+czFZABw+Rj8ZABw+QAAZAA8++TBZAA8+8zFZAA8+xj8ZAA8+wAAeAA2/FjpeAA2/Pj4eACk/FjpeABc/ljpeABc/vj4qgAs/MzFIgGk/MzFIgGk/BzKIgGk/PzNIgGk/JzWIgGk/HzaIgGk/BzjIgGk/PzmIgGk/FjpJAGm/NjDJAGm/Az+QAHC/BnKQAHC/JnWQAHC/BnjTQHP/EvDTQHP/GXETQHP/H/9TQHP/Jn+VAEs/MzFVAEs/DrKVAEs/N7NVAEs/LrWVAEs/F7aVAEs/DrjVAEs/N7mVAEs/FjpXgHg/BjKXgHg/JjWXgHg/BjjeQFR/NjDeQFR/Az+lwEY/f3NlwEY/X3alwEY/f3mogF6/EvDogF6/GXEogF6/H/9ogF6/Jn+rAGE/CDKrAGE/PjNrAGE/KDWrAGE/HjarAGE/CDjrAGE/PjmsQEz/RDDsQEz/aDEsQEz/UT9sQEz/dT+tAE2/R/KtAE2/Z/WtAE2/R/jBgLe/BDDBgLe/KDEBgLe/ET9BgLe/NT+CAIE+3HLCAIE+6fMCAIE+/HXCAIE+yfZCAIE+3HkCAIE+6flCAK6+3fKCAK6+6HNCAK6+/fWCAK6+yHaCAK6+3fjCAK6+6HmCALg/BjKCALg/ADOCALg/JjWCALg/IDaCALg/BjjCALg/ADnCAKK/TbKCAKK/eLNCAKK/bbWCAKK/WLaCAKK/TbjCAKK/eLmCAJ5/u3KCAJ5/ivNCAJ5/m3XCAJ5/qvZCAJ5/u3jCAJ5/ivmCALU/gzMCALU/ozYCALU/gzlFQKX/UvDFQKX/WXEFQKX/X/9FQKX/Zn+PwLA/djDPwLA/Qz+agJC/UvDagJC/WXEagJC/X/9agJC/Zn+lAJs/djDlAJs/Qz+2gJc/ljpUgPU/uTBUgPU/ljpUgPU/hj8UgPU/gAAhANc/uTBhANc/ljphANc/hj8hANc/gAAuwPi+mrXuwPi+pbYuwOa/GrXuwOa/JbYOARc/vj4OARc/hj8OATU/vj4OATU/hj8zgTK+WrXzgTK+ZbYzgTe+TLTzgTe+arTzgSS+mDczgSS+tjczgTi+mrXzgTi+pbYzgSa/GrXzgSa/JbYzgSy/WrXzgSy/ZbYzgRc/jLTzgRc/qrTzgRc/mDczgRc/tjckQVc/vTPkQXU/vTPlgW++z7RlgVc/hjylgXU/hjymwUF/DLT5gWv+jLTJQZc/o/OJQZc/lnRJQbU/o/OJQbU/lnRKAZc+j7RKAYg/T7RKAZc/rbwKAZc/nrzKAbU/rbwKAbU/nrzQgY4/TLTRQZc/nzjRQbU/nzjkAa+++bTkAa++2rXkAa++5bYkAa++0zckAZc/mjFkAZc/rzpkAbU/mjFkAbU/rzppAZc/pbipAZc/mLkpAbU/pbipAbU/mLkqQa++6rTqQa+++bT1ga++0zc1ga++2Dc1ga++9jc1ga++9zd2QYN++bT2QYN+2rX2QYN+5bY2QYN+0zc2QZv/ObT2QZv/GrX2QZv/JbY2QZv/Ezc2QZc/rfE2QZc/hnG2QZc/gvp2QZc/m3q2QbU/rfE2QbU/hnG2QbU/gvp2QbU/m3q6wYf+6rT6wYf++bT6wZd/KrT6wZd/ObT/gbe+TLTCwc/+0zcCwc/+2DcCwc/+9jcCwc/+9zdCwc9/EzcCwc9/GDcCwc9/NjcCwc9/NzdQwfP+TLTigfK+T7RigfK+TLTigfE+ubTigfE+mrXigfE+pbYigfE+kzcigfd+qrTigfd+ubTigcK+0zcigcK+2DcigcK+9jcigcK+9zdigdy/Ezcigdy/GDcigdy/Njcigdy/Nzdigef/KrTigef/ObTige4/ObTige4/GrXige4/JbYige4/Ezcigey/T7Rigey/TLTigdc/m7Eigdc/mLGigdc/vvNigdc/u3Rigdc/jfiigdc/sHkigdc/sLoigdc/rbqigdc/iTwigdc/gz0igfU/m7EigfU/mLGigfU/vvNigfU/u3RigfU/jfiigfU/sHkigfU/sLoigfU/rbqigfU/iTwigfU/gz00QfP+TLTCQg/+0zcCQg/+2DcCQg/+9jcCQg/+9zdCQg9/EzcCQg9/GDcCQg9/NjcCQg9/NzdFgje+TLTKQgf+6rTKQgf++bTKQhd/KrTKQhd/ObTOwgN++bTOwgN+2rXOwgN+5bYOwgN+0zcOwhv/ObTOwhv/GrXOwhv/JbYOwhv/EzcOwhc/rfEOwhc/hnGOwhc/gvpOwhc/m3qOwjU/rfEOwjU/hnGOwjU/gvpOwjU/m3qPgi++0zcPgi++2DcPgi++9jcPgi++9zdawi++6rTawi+++bTcAhc/pbicAhc/mLkcAjU/pbicAjU/mLkhAi+++bThAi++2rXhAi++5bYhAi++0zchAhc/mjFhAhc/rzphAjU/mjFhAjU/rzpzwhc/nzjzwjU/nzj0gg4/TLT7Ahc+j7R7Agg/T7R7Ahc/rbw7Ahc/nrz7AjU/rbw7AjU/nrz7whc/o/O7whc/lnR7wjU/o/O7wjU/lnRLgmv+jLTLglc/gz+LgnU/gz+dwlc/lv9dwlc/r3+dwnU/lv9dwnU/r3+eQkF/DLTfgm++z7Rfglc/hjyfgnU/hjygwlc/vTPgwnU/vTPKApc/hL9KApc/gb/KArU/hL9KArU/gb/RgrK+WrXRgrK+ZbYRgre+TLTRgre+arTRgqS+mDcRgqS+tjcRgri+mrXRgri+pbYRgqa/GrXRgqa/JbYRgqy/WrXRgqy/ZbYRgpc/jLTRgpc/qrTRgpc/mDcRgpc/tjc2Qpc/lv92Qpc/r3+2QrU/lv92QrU/r3+Igtc/gz+IgvU/gz+WQvi+mrXWQvi+pbYWQua/GrXWQua/JbYkAsS/eTBkAsS/VjpkAtc/uTBkAtc/ljpCAwS/eTBCAwS/VjpCAxc/ljpCAxc/gAACAzU/uTBCAzU/gAA', 'VgBkAGoAVgBqAGQAoAB7AKYAoACmAHsAdABqAHsAdAB7AGoAVgBQAGQAVgBkAFAAdAB7AKAAdACgAHsAagB0AFYAagBWAHQAqQCjAKYAqQCmAKMApgCjAKAApgCgAKMAnwClAHoAnwB6AKUAVQBpAGQAVQBkAGkAcwB6AGkAcwBpAHoApQCfAKMApQCjAJ8AaQBVAHMAaQBzAFUAZABQAFUAZABVAFAAcwCfAHoAcwB6AJ8AqQClAKMAqQCjAKUApwBsAGsApwBrAGwAawBsAGUAawBlAGwApwBrAHwApwB8AGsAfQCnAKoAfQCqAKcAqgCoAH0AqgB9AKgAbACnAH0AbAB9AKcAWABlAGwAWABsAGUAogB9AKgAogCoAH0AdgBsAH0AdgB9AGwAZQBYAFEAZQBRAFgAfQCiAHYAfQB2AKIAqACkAKIAqACiAKQAdgBYAGwAdgBsAFgApACoAKoApACqAKgApACnAKEApAChAKcAdQB8AGsAdQBrAHwAoQCnAHwAoQB8AKcAdQChAHwAdQB8AKEAUQBXAGUAUQBlAFcAawBXAHUAawB1AFcAawBlAFcAawBXAGUAqgCnAKQAqgCkAKcAxQDHAPgAxQD4AMcAJAH4AMcAJAHHAPgAwwC3AMUAwwDFALcAJAHHAJUBJAGVAccA+ADiAMUA+ADFAOIAwwC1ALcAwwC3ALUAvQDDAPQAvQD0AMMA4gD0AMMA4gDDAPQAFAG9APQAFAH0AL0AwwDFAOIAwwDiAMUAkwFmAVABkwFQAWYBkQFmAZMBkQGTAWYBUAGVAZMBUAGTAZUBlQFQASQBlQEkAVABowGhAZMBowGTAaEBiwEUAUwBiwFMARQBZgGRAUwBZgFMAZEBTAGRAYsBTAGLAZEBkQGTAaEBkQGhAZMBvQAUAYsBvQCLARQBkgGUAU8BkgFPAZQBIwFPAZQBIwGUAU8BkAGiAZIBkAGSAaIBIwGUAcYAIwHGAJQBTwFlAZIBTwGSAWUBkAGgAaIBkAGiAaABigGQAUsBigFLAZABZQFLAZABZQGQAUsBEwGKAUsBEwFLAYoBkAGSAWUBkAFlAZIBxADhAPcAxAD3AOEAwgDhAMQAwgDEAOEA9wDGAMQA9wDEAMYAxgD3ACMBxgAjAfcAtgC0AMQAtgDEALQAvAATAfMAvADzABMB4QDCAPMA4QDzAMIA8wDCALwA8wC8AMIAwgDEALQAwgC0AMQAigETAbwAigG8ABMBtgC1ALQAtgC0ALUAtQC2ALcAtQC3ALYAtQDCALQAtQC0AMIAwgC1AMMAwgDDALUAwgC9ALwAwgC8AL0AvQDCAMMAvQDDAMIAvQCKAbwAvQC8AIoBigG9AIsBigGLAb0AigGRAZABigGQAZEBkQGKAYsBkQGLAYoBkQGgAZABkQGQAaABoAGRAaEBoAGhAZEBoAGjAaIBoAGiAaMBowGgAaEBowGhAaABkgGjAZMBkgGTAaMBowGSAaIBowGiAZIBkgGVAZQBkgGUAZUBlQGSAZMBlQGTAZIBxgCVAccAxgDHAJUBlQHGAJQBlQGUAcYAxgDFAMQAxgDEAMUAxQDGAMcAxQDHAMYAtgDFALcAtgC3AMUAxQC2AMQAxQDEALYA8wASAfIA8wDyABIB9wDgAPYA9wD2AOAA4QDyAOAA4QDgAPIA8wATARIB8wASARMB4QDgAPcA4QD3AOAA8gDhAPMA8gDzAOEAIgEjAfYAIgH2ACMB9gAjAfcA9gD3ACMBTwFOAWQBTwFkAU4BSwFKARIBSwESAUoBZQFkAUoBZQFKAWQBTgFPASMBTgEjAU8BSgFLAWUBSgFlAUsBEgETAUsBEgFLARMBZQFPAWQBZQFkAU8BIgFOASMBIgEjAU4BAwEWAQIBAwECARYBBQHsAAQBBQEEAewA7QACAewA7QDsAAIBAwEXARYBAwEWARcB7QDsAAUB7QAFAewAAgHtAAMBAgEDAe0AIAEhAQQBIAEEASEBBAEhAQUBBAEFASEBSQFIAV4BSQFeAUgBRwFGARYBRwEWAUYBXwFeAUYBXwFGAV4BSAFJASEBSAEhAUkBRgFHAV8BRgFfAUcBFgEXAUcBFgFHARcBXwFJAV4BXwFeAUkBIAFIASEBIAEhAUgBCgEaAQkBCgEJARoBDgHwAA0BDgENAfAA8QAJAfAA8QDwAAkBCgEbARoBCgEaARsB8QDwAA4B8QAOAfAACQHxAAoBCQEKAfEAHgEfAQ0BHgENAR8BDQEfAQ4BDQEOAR8BRAFDAVwBRAFcAUMBQAE/ARoBQAEaAT8BXQFcAT8BXQE/AVwBQwFEAR8BQwEfAUQBPwFAAV0BPwFdAUABGgEbAUABGgFAARsBXQFEAVwBXQFcAUQBHgFDAR8BHgEfAUMBgQFwASYBgQEmAXABJgFvAYEBJgGBAW8BbwEmAc4AbwHOACYBzgDXAG8BzgBvAdcA1wAQAW8B1wBvARAB2ADOACYB2AAmAc4AEAEPAREBEAERAQ8B1wAGARAB1wAQAQYBzgDSANcAzgDXANIA2ADRAM4A2ADOANEAEAEGAQ8BEAEPAQYB1wDSAAYB1wAGAdIA2ADdANEA2ADRAN0A3QAmAScB3QAnASYB0QDSAM4A0QDOANIAJgHdANgAJgHYAN0AbgEmAXABbgFwASYBeQGBAW8BeQFvAYEBRQFvARABRQEQAW8BgAFwAYEBgAGBAXABcAGAAW4BcAFuAYABgQF5AYABgQGAAXkBEAE8AUUBEAFFATwBEAERATwBEAE8AREBRQF5AW8BRQFvAXkBJwEmAW4BJwFuASYBRQEPAQYBRQEGAQ8BEQEPATwBEQE8AQ8BRQE8AQ8BRQEPATwBXwFOAUkBXwFJAU4BIgFJAU4BIgFOAUkBSQEiASEBSQEhASIBBQEhASIBBQEiASEBRwFkAV8BRwFfAWQBTgFfAWQBTgFkAV8BFwFKAUcBFwFHAUoBZAFHAUoBZAFKAUcB7QAFAfYA7QD2AAUBIgH2AAUBIgEFAfYA8gDtAOAA8gDgAO0A9gDgAO0A9gDtAOAASgEXARIBSgESARcBAwESARcBAwEXARIBEgEDAfIAEgHyAAMB7QDyAAMB7QADAfIA9QAUAfQA9QD0ABQB+QDiAPgA+QD4AOIA4wD0AOIA4wDiAPQA9QAVARQB9QAUARUB4wDiAPkA4wD5AOIA9ADjAPUA9AD1AOMAJAElAfgAJAH4ACUB+AAlAfkA+AD5ACUBUQFQAWYBUQFmAVABTQFMARQBTQEUAUwBZwFmAUwBZwFMAWYBUAFRASUBUAElAVEBTAFNAWcBTAFnAU0BFAEVAU0BFAFNARUBZwFRAWYBZwFmAVEBJAFQASUBJAElAVAB4wD5AAsB4wALAfkAHAELAfkAHAH5AAsB+QAlARwB+QAcASUBUQEcASUBUQElARwBBwHjAO4ABwHuAOMACwHuAOMACwHjAO4AGAH1AAcBGAEHAfUA4wAHAfUA4wD1AAcBZwFBAVEBZwFRAUEBHAFRAUEBHAFBAVEBPQFaAWcBPQFnAVoBQQFnAVoBQQFaAWcB9QAYARUB9QAVARgBTQEVARgBTQEYARUBGAE9AU0BGAFNAT0BZwFNAT0BZwE9AU0BCAEYAQcBCAEHARgBDAHuAAsBDAELAe4A7wAHAe4A7wDuAAcBCAEZARgBCAEYARkB7wDuAAwB7wAMAe4ABwHvAAgBBwEIAe8AHAEdAQsBHAELAR0BCwEdAQwBCwEMAR0BQgFBAVoBQgFaAUEBPgE9ARgBPgEYAT0BWwFaAT0BWwE9AVoBQgEdAUEBQgFBAR0BWwFCAVoBWwFaAUIBPgFbAT0BPgE9AVsBPgEYARkBPgEZARgBHAFBAR0BHAEdAUEB8QAOAR8B8QAfAQ4BHwEKAfEAHwHxAAoBCgEfAUABCgFAAR8BHwFdAUABHwFAAV0BQAEbAQoBQAEKARsBXQEfAUQBXQFEAR8BygDBAMAAygDAAMEAwQDKAMsAwQDLAMoADQHLAB4BDQEeAcsAmQEeAcsAmQHLAB4B8ADLAA0B8AANAcsACQHBAPAACQHwAMEAywDwAMEAywDBAPAAGgHBAAkBGgEJAcEAXAFDAZkBXAGZAUMBHgGZAUMBHgFDAZkBjwFcAZkBjwGZAVwBjwEaAT8BjwE/ARoBXAGPAT8BXAE/AY8BwQAaAY8BwQCPARoBQgGYAR0BQgEdAZgBygAdAZgBygCYAR0BWwGYAUIBWwFCAZgBPgGOAVsBPgFbAY4BmAFbAY4BmAGOAVsBGQGOAT4BGQE+AY4B7wAMAcoA7wDKAAwBHQHKAAwBHQEMAcoAwADvAMoAwADKAO8AwAAZAQgBwAAIARkB7wDAAAgB7wAIAcAAjgEZAcAAjgHAABkBwQCOAcAAwQDAAI4BjgHBAI8BjgGPAcEAjgGZAZgBjgGYAZkBmQGOAY8BmQGPAY4ByAC/AL4AyAC+AL8AvwDIAMkAvwDJAMgABAHJACABBAEgAckAlwEgAckAlwHJACAB7ADJAAQB7AAEAckAAgG/AOwAAgHsAL8AyQDsAL8AyQC/AOwAFgG/AAIBFgECAb8AXgFIAZcBXgGXAUgBIAGXAUgBIAFIAZcBjQFeAZcBjQGXAV4BjQEWAUYBjQFGARYBXgGNAUYBXgFGAY0BvwAWAY0BvwCNARYBgAGWAW4BgAFuAZYBJwFuAZYBJwGWAW4BjAGWAYABjAGAAZYBRQGMAXkBRQF5AYwBgAF5AYwBgAGMAXkB3QAnAcgA3QDIACcBlgHIACcBlgEnAcgA0QDdAMgA0QDIAN0AvgAGAdIAvgDSAAYB0gDRAL4A0gC+ANEAyAC+ANEAyADRAL4AvwAGAb4AvwC+AAYBvwBFAQYBvwAGAUUBjAFFAY0BjAGNAUUBvwCNAUUBvwBFAY0BjAGXAZYBjAGWAZcBlwGMAY0BlwGNAYwBDQB5AJQADQCUAHkAmgCeABcAmgAXAJ4AEwCUAJoAEwCaAJQAlQAUAJsAlQCbABQAiQByAI8AiQCPAHIAFwCeAJsAFwCbAJ4ADgCVAGgADgBoAJUADQBjAHkADQB5AGMAEwANAJQAEwCUAA0AmgAXABMAmgATABcANgAOAGgANgBoAA4AlQAOABQAlQAUAA4ALwAOADYALwA2AA4AJgAOAC8AJgAvAA4AmwAUABcAmwAXABQAaABOADYAaAA2AE4AJgBfAIkAJgCJAF8AgwCCAAIAgwACAIIACACJAIMACACDAIkAcgCJAF8AcgBfAIkAcQCIAI4AcQCOAIgAiABxAF4AiABeAHEABwCCAIgABwCIAIIAiABeACUAiAAlAF4AgwACAAgAgwAIAAIAiAAlAAcAiAAHACUAiQAIACYAiQAmAAgABwACAIIABwCCAAIABwAlAA0ABwANACUADgAmAAgADgAIACYANQBNAFQANQBUAE0ADQAuADUADQA1AC4AYwA1AFQAYwBUADUAJQAuAA0AJQANAC4ANQBjAA0ANQANAGMAggCPAI4AggCOAI8AiACCAI4AiACOAIIAiQCPAIMAiQCDAI8AggCDAI8AggCPAIMAmwCeAJoAmwCaAJ4AmwCaAJUAmwCVAJoAlACVAJoAlACaAJUAAgAHAA0AAgANAAcAAgAOAAgAAgAIAA4AFwACAA0AFwANAAIAAgAXAA4AAgAOABcAFwAUAA4AFwAOABQAEwAXAA0AEwANABcAUABHAB0AUAAdAEcARwBWAEgARwBIAFYAUgBJAEgAUgBIAEkAHABQAB0AHAAdAFAAHABVAFAAHABQAFUAUgBIAGEAUgBhAEgAdwBhAEgAdwBIAGEASABWAHQASAB0AFYAUABWAEcAUABHAFYAVQAcAHMAVQBzABwAUwBLAEoAUwBKAEsATABUAE0ATABNAFQAYwBMAGcAYwBnAEwASgBiAFMASgBTAGIAaABPAE4AaABOAE8AYwBUAEwAYwBMAFQAZgBiAEoAZgBKAGIASAB0AKAASACgAHQAkABIAKAAkACgAEgAkAB3AEgAkABIAHcAowCfAKwAowCsAJ8AcwCsAJ8AcwCfAKwArACgAKMArACjAKAArACQAKAArACgAJAAkACsAJEAkACRAKwAkQCsAJIAkQCSAKwArABzABwArAAcAHMAeABmAJEAeACRAGYAZwCTAHkAZwB5AJMAeQCTAJQAeQCUAJMAeQBjAGcAeQBnAGMAkwCtAJQAkwCUAK0ArQCTAJIArQCSAJMAqwCVAK0AqwCtAJUArQCVAJQArQCUAJUAlQCrAE8AlQBPAKsArQCSAKwArQCsAJIAkgB4AJEAkgCRAHgAaACVAE8AaABPAJUAeABiAGYAeABmAGIANABNADUANAA1AE0ATQA0AEwATQBMADQAJQAkAC4AJQAuACQALQAuACQALQAkAC4ANQAtADQANQA0AC0ALgAtADUALgA1AC0AJQBdACQAJQAkAF0AXQAlAF4AXQBeACUACwB4AJIACwCSAHgAmACdABYAmAAWAJ0AEQCSAJgAEQCYAJIAkwASAJkAkwCZABIAhwBwAI0AhwCNAHAAFgCdAJkAFgCZAJ0ADACTAGcADABnAJMACwBiAHgACwB4AGIAEQALAJIAEQCSAAsAmAAWABEAmAARABYANAAMAGcANABnAAwAkwAMABIAkwASAAwALQAMADQALQA0AAwAJAAMAC0AJAAtAAwAmQASABYAmQAWABIAZwBMADQAZwA0AEwAJABdAIcAJACHAF0AgQCAAAEAgQABAIAABgCHAIEABgCBAIcAcACHAF0AcABdAIcAbwCGAIwAbwCMAIYAhgBvAFwAhgBcAG8ABQCAAIYABQCGAIAAhgBcACMAhgAjAFwAgQABAAYAgQAGAAEAhgAjAAUAhgAFACMAhwAGACQAhwAkAAYABQABAIAABQCAAAEABQAjAAsABQALACMADAAkAAYADAAGACQAMwBLAFMAMwBTAEsACwAsADMACwAzACwAYgAzAFMAYgBTADMAIwAsAAsAIwALACwAMwBiAAsAMwALAGIAgACNAIwAgACMAI0AhgCAAIwAhgCMAIAAhwCNAIEAhwCBAI0AgACBAI0AgACNAIEAmQCdAJgAmQCYAJ0AmQCYAJMAmQCTAJgAkgCTAJgAkgCYAJMAAQAFAAsAAQALAAUAAQAMAAYAAQAGAAwAFgABAAsAFgALAAEAAQAWAAwAAQAMABYAFgASAAwAFgAMABIAEQAWAAsAEQALABYAMgBLADMAMgAzAEsASwAyAEoASwBKADIAIwAiACwAIwAsACIAKwAsACIAKwAiACwAMwArADIAMwAyACsALAArADMALAAzACsAIwBbACIAIwAiAFsAWwAjAFwAWwBcACMAkQCXAJwAkQCcAJcAnACQAJEAnACRAJAAlgCQAJwAlgCcAJAAigB/AIsAigCLAH8AhAB+AIoAhACKAH4AhQCLAH8AhQB/AIsAfgB/AIoAfgCKAH8ACQB3AJAACQCQAHcAlgCcABUAlgAVAJwADwCQAJYADwCWAJAAkQAQAJcAkQCXABAAhQBuAIsAhQCLAG4AFQCcAJcAFQCXAJwACgCRAGYACgBmAJEACQBhAHcACQB3AGEADwAJAJAADwCQAAkAlgAVAA8AlgAPABUAMgAKAGYAMgBmAAoAkQAKABAAkQAQAAoAKwAKADIAKwAyAAoAIgAKACsAIgArAAoAlwAQABUAlwAVABAAZgBKADIAZgAyAEoAIgBbAIUAIgCFAFsAfwB+AAAAfwAAAH4ABACFAH8ABAB/AIUAbgCFAFsAbgBbAIUAbQCEAIoAbQCKAIQAhABtAFoAhABaAG0AAwB+AIQAAwCEAH4AhABaACEAhAAhAFoAfwAAAAQAfwAEAAAAhAAhAAMAhAADACEAhQAEACIAhQAiAAQAAwAAAH4AAwB+AAAAAwAhAAkAAwAJACEACgAiAAQACgAEACIAMQBJAFIAMQBSAEkACQAqADEACQAxACoAYQAxAFIAYQBSADEAIQAqAAkAIQAJACoAMQBhAAkAMQAJAGEAAAADAAkAAAAJAAMAAAAKAAQAAAAEAAoAFQAAAAkAFQAJAAAAAAAVAAoAAAAKABUAFQAQAAoAFQAKABAADwAVAAkADwAJABUAIQBHACAAIQAgAEcAWQBHAFoAWQBaAEcAIQBaAEcAIQBHAFoAMABJADEAMAAxAEkASQAwAEgASQBIADAANgBEADcANgA3AEQATwBEAE4ATwBOAEQANgBOAEQANgBEAE4AKgAhACAAKgAgACEAKgAgADEAKgAxACAAMAAxACAAMAAgADEALwAoACcALwAnACgANwApACgANwAoACkALwAnACYALwAmACcAKAA2ADcAKAA3ADYAOQA3ADgAOQA4ADcAKQA3ADkAKQA5ADcALwA2ACgALwAoADYAmwGfAZ0BmwGdAZ8BfQGJAX8BfQF/AYkBhwGdAYkBhwGJAZ0BmwGeAZ8BmwGfAZ4BhwGJAX0BhwF9AYkBnQGHAZsBnQGbAYcBegF9AXsBegF7AX0BewF9AX8BewF/AX0BhgF+AYgBhgGIAX4BngGcAZ8BngGfAZwBmgGIAZwBmgGcAYgBfgF8AXoBfgF6AXwBiAGaAYYBiAGGAZoBnAGeAZoBnAGaAZ4BhgF8AX4BhgF+AXwBewF+AXoBewF6AX4BcgGDAXQBcgF0AYMB2gA7AdwA2gDcADsBMQF0ATsBMQE7AXQBcgGCAYMBcgGDAYIBMQE7AdoAMQHaADsBdAExAXIBdAFyATEBzwDaANAAzwDQANoA0ADaANwA0ADcANoAMAHbADoBMAE6AdsAggFzAYMBggGDAXMBcQE6AXMBcQFzAToB2wDZAM8A2wDPANkAOgFxATABOgEwAXEBcwGCAXEBcwFxAYIBMAHZANsAMAHbANkA0ADbAM8A0ADPANsAYgFsAWABYgFgAWwB6gAsAegA6gDoACwBNgFgASwBNgEsAWABYgFtAWwBYgFsAW0BNgEsAeoANgHqACwBYAE2AWIBYAFiATYB3wDqAN4A3wDeAOoA3gDqAOgA3gDoAOoANwHpAC0BNwEtAekAbQFhAWwBbQFsAWEBYwEtAWEBYwFhAS0B6QDrAN8A6QDfAOsALQFjATcBLQE3AWMBYQFtAWMBYQFjAW0BNwHrAOkANwHpAOsA3gDpAN8A3gDfAOkAdwGEAXUBdwF1AYQB1QAqAdMA1QDTACoBNAF1ASoBNAEqAXUBdwGFAYQBdwGEAYUBNAEqAdUANAHVACoBdQE0AXcBdQF3ATQBzADNANMAzADTAM0A0wDNANUA0wDVAM0ANQHUACsBNQErAdQAhQF2AYQBhQGEAXYBeAErAXYBeAF2ASsB1gDNAMwA1gDMAM0AKwF4ATUBKwE1AXgBdgGFAXgBdgF4AYUBNQHWANQANQHUANYA1ADWAMwA1ADMANYAVgFoAVIBVgFSAWgB/gAoAfoA/gD6ACgBMgFSASgBMgEoAVIBVgFqAWgBVgFoAWoBMgEoAf4AMgH+ACgBUgEyAVYBUgFWATIB5gD+AOQA5gDkAP4A5AD+APoA5AD6AP4AMwH7ACkBMwEpAfsAagFTAWgBagFoAVMBVwEpAVMBVwFTASkB+wD/AOYA+wDmAP8AKQFXATMBKQEzAVcBUwFqAVcBUwFXAWoBMwH/APsAMwH7AP8A5AD7AOYA5ADmAPsAVQFrAVkBVQFZAWsB/QA5AQEB/QABATkBLwFZATkBLwE5AVkBVQFpAWsBVQFrAWkBLwE5Af0ALwH9ADkBWQEvAVUBWQFVAS8B5QD9AOcA5QDnAP0A5wD9AAEB5wABAf0ALgEAATgBLgE4AQABaQFYAWsBaQFrAVgBVAE4AVgBVAFYATgBAAH8AOUAAAHlAPwAOAFUAS4BOAEuAVQBWAFpAVQBWAFUAWkBLgH8AAABLgEAAfwA5wAAAeUA5wDlAAABsgC7AK4AsgCuALsAuwCyALkAuwC5ALIAsgCuAEAAsgBAAK4AGgBAAB4AGgAeAEAArgAeAEAArgBAAB4AQAAaADwAQAA8ABoAugC5ALgAugC4ALkAuQC6ALsAuQC7ALoAswBAAEEAswBBAEAAQACzALIAQACyALMAPABBAEAAPABAAEEAQQA8AD0AQQA9ADwAGwA8ABoAGwAaADwAPAAbAD0APAA9ABsAHgAbABoAHgAaABsAGwAeAB8AGwAfAB4AVwAeAHUAVwB1AB4ArgB1AB4ArgAeAHUAUQAeAFcAUQBXAB4AWAAfAFEAWABRAB8AHgBRAB8AHgAfAFEAdgAfAFgAdgBYAB8ApAChAK4ApACuAKEAdQCuAKEAdQChAK4ArwCkAK4ArwCuAKQArwB2AKIArwCiAHYApACvAKIApACiAK8AHwB2AK8AHwCvAHYAGwAfAEEAGwBBAB8ArwBBAB8ArwAfAEEAQQA9ABsAQQAbAD0AswCvAK0BswCtAa8ArQGrAbMArQGzAKsBQQCvALMAQQCzAK8AKQA5AEYAKQBGADkAugBGADkAugA5AEYAQwApAEYAQwBGACkAugC4AEYAugBGALgAKQBCACgAKQAoAEIAQgApAEMAQgBDACkARABGAEUARABFAEYAQwBEAEIAQwBCAEQARgBEAEMARgBDAEQARQCrADgARQA4AKsArQA4AKsArQCrADgARABFADcARAA3AEUAOAA3AEUAOABFADcAqgGlAacBqgGnAaUBpQGqAakBpQGpAaoBJwBfACYAJwAmAF8AXwAnAGAAXwBgACcAYAAnAEIAYABCACcAKABCACcAKAAnAEIAQgBEAE8AQgBPAEQAYACrALEAYACxAKsAQgBPAGAAQgBgAE8AqwBgAE8AqwBPAGAAMABHAEgAMABIAEcARwAwACAARwAgADAAGQA6ABgAGQAYADoAOgAZADsAOgA7ABkAOgA/AD4AOgA+AD8APwA6ADsAPwA7ADoAcQBdAF4AcQBeAF0AjwByAGAAjwBgAHIAcQCOAHAAcQBwAI4AjABuAG8AjABvAG4AcABdAHEAcABxAF0AXwBgAHIAXwByAGAAWwBcAG8AWwBvAFwAbQBZAFoAbQBaAFkAPwBkAD4APwA+AGQAWQBqAD8AWQA/AGoAWQB7AGoAWQBqAHsAagBkAD8AagA/AGQAPgBkAGkAPgBpAGQAbQCKAFkAbQBZAIoAbgBbAG8AbgBvAFsAegA+AGkAegBpAD4AbgCMAIsAbgCLAIwAjgCPALEAjgCxAI8AYACxAI8AYACPALEAsQCNAI4AsQCOAI0AsQCMAI0AsQCNAIwAjACxALAAjACwALEAjQBwAI4AjQCOAHAAWQCKAKYAWQCmAIoAsACmAIoAsACKAKYAsAClAKkAsACpAKUApgCwAKkApgCpALAAegClALAAegCwAKUAsACKAIsAsACLAIoApgB7AFkApgBZAHsAsACLAIwAsACMAIsAPgB6ALAAPgCwAHoAKAGwAPoAKAH6ALAA5AD6ALAA5ACwAPoA5ACwAPsA5AD7ALAA0wCwAMwA0wDMALAAsADTAPsAsAD7ANMAUwEpASoBUwEqASkB+wAqASkB+wApASoBKgH7ANMAKgHTAPsApgGwACgBpgEoAbAAKwHUAMgAKwHIANQAsADJAMgAsADIAMkAygDJALEAygCxAMkAyQCwALEAyQCxALAA1ADMAMgA1ADIAMwAmAHJAMoAmAHKAMkAywCxAN4AywDeALEALAHLAOgALAHoAMsAywDeAOgAywDoAN4AsQDLAMoAsQDKAMsAsADIAMwAsADMAMgApgFSAWgBpgFoAVIBpgFoAVMBpgFTAWgBdQFTASoBdQEqAVMBhAGmAXUBhAF1AaYBUwF1AaYBUwGmAXUBlgGEAXYBlgF2AYQBlgGmAYQBlgGEAaYBdgErAZYBdgGWASsBKAFSAaYBKAGmAVIBmQEsAWABmQFgASwBVAFhAS0BVAEtAWEBpgGWAZcBpgGXAZYBKwHIAJYBKwGWAcgAmQFsAacBmQGnAWwBpwGXAZgBpwGYAZcBbAGZAWABbAFgAZkBpgGXAacBpgGnAZcBYQGnAWwBYQFsAacByQCYAZcByQCXAZgBywAsAZkBywCZASwBpwGYAZkBpwGZAZgBLQHpAPwALQH8AOkA6QDeALEA6QCxAN4AsQDZAP0AsQD9ANkA/ACxAOUA/ADlALEAsQD9AOUAsQDlAP0AqwDZALEAqwCxANkAsQD8AOkAsQDpAPwA/AAuAS0B/AAtAS4B/QAwAS8B/QAvATABRQDZAKsARQCrANkA2gBGALgA2gC4AEYAswC5ALIAswCyALkA/QDZADAB/QAwAdkAzwBGANoAzwDaAEYAuAAxAdoAuADaADEB2QBFAM8A2QDPAEUAfAG4ALkAfAG5ALgAegG5ALMAegGzALkARgDPAEUARgBFAM8AVQEvATABVQEwAS8BpwFUAWkBpwFpAVQBpwFpAVUBpwFVAWkBcQFVATABcQEwAVUBcQGqAacBcQGnAaoBmgGCAXIBmgFyAYIBqgFxAYIBqgGCAXEBcQGnAVUBcQFVAacBqwGqAYIBqwGCAaoBcgExAYYBcgGGATEBpwFhAVQBpwFUAWEBuACGATEBuAAxAYYBswB9AXoBswB6AX0BhgG4AHwBhgF8AbgAggGeAasBggGrAZ4BqwGbAYcBqwGHAZsBswCHAX0BswB9AYcBngGbAasBngGrAZsBmgGeAYIBmgGCAZ4BhwGzAKsBhwGrAbMAcgGGAZoBcgGaAYYBfAG5AHoBfAF6AbkAVAEtAS4BVAEuAS0BpwGlAaQBpwGkAaUBpAGmAacBpAGnAaYBpQGoAaQBpQGkAagBqAGlAakBqAGpAaUBrQGsAaoBrQGqAawBqAGqAawBqAGsAaoBqwGtAaoBqwGqAa0BqAGpAaoBqAGqAakBuwCvAK4AuwCuAK8AugB+AbsAugC7AH4BugDcADsBugA7AdwA3AC6ADkA3AA5ALoAewGvALsAewG7AK8A3AA5ANAA3ADQADkAugA7AYgBugCIATsBOADbANAAOADQANsAOQA4ANAAOQDQADgArQDbADgArQA4ANsAAQE6AdsAAQHbADoBrQABAdsArQDbAAEBAQGtAOcAAQHnAK0AOQE6AQEBOQEBAToBrwB7AX8BrwB/AXsBfgF7AbsAfgG7AHsBnQGtAYkBnQGJAa0BiQGtAa8AiQGvAK0BrQGdAZ8BrQGfAZ0BgwGtAZ8BgwGfAa0BfwGJAa8AfwGvAIkBugCIAX4BugB+AYgBcwE6AVkBcwFZAToBawFzAVkBawFZAXMBnAGIAXQBnAF0AYgBawGDAXMBawFzAYMBgwGcAXQBgwF0AZwBbQGtAYMBbQGDAa0BgwGfAZwBgwGcAZ8BOwF0AYgBOwGIAXQBOQFZAToBOQE6AVkBawFtAYMBawGDAW0BAAHnAK0AAAGtAOcArQDrAAABrQAAAesAzQDfAK0AzQCtAN8ANwE4AQABNwEAATgB6wA3AQAB6wAAATcBWAE4ATcBWAE3ATgBNQE2AeoANQHqADYB3wDrAK0A3wCtAOsA3wDWAOoA3wDqANYA3wDNANYA3wDWAM0ArADVAM0ArADNANUA/wDVAKwA/wCsANUArAD+AOYArADmAP4A/wCsAOYA/wDmAKwA1QD/ADQB1QA0Af8A/gCsADIB/gAyAawA1gA1AeoA1gDqADUBrQCsAM0ArQDNAKwAYwFYATcBYwE3AVgBNQFiATYBNQE2AWIBawFjAW0BawFtAWMBeAFtAWIBeAFiAW0BbQF4AYUBbQGFAXgBeAFiATUBeAE1AWIBrAFtAYUBrAGFAW0BWAFjAWsBWAFrAWMBVwE0ATMBVwEzATQB/wAzATQB/wA0ATMBdwE0AVcBdwFXATQBdwFXAawBdwGsAVcBrAFXAWoBrAFqAVcBagFWAawBagGsAVYBMgGsAVYBMgFWAawBhQF3AawBhQGsAXcBrAEyAawArAGsADIBrQFtAawBrQGsAW0BHAAZABgAHAAYABkAGQAcAB0AGQAdABwAGQAdAD8AGQA/AB0ARwA/AB0ARwAdAD8AOwAZAD8AOwA/ABkARwBZAD8ARwA/AFkAsACmAawAsACsAKYBrAGsAKYBrAGmAawApAGoAaYBpAGmAagBrAGmAagBrAGoAaYBPgCsABwAPgAcAKwAOgA+ABgAOgAYAD4AHAAYAD4AHAA+ABgArAA+ALAArACwAD4A'],
  outerWall: ['zAEw9975zAF995D2zAGs+Kv2zAEQ+VzyzAFa+if6zAEs+43y/QEp+Unx/QFK+3rxgALj9+75gAIg+FP3gAJP+W73gALD+WzygAJa+if6gAIs+43yiwI/+VjwiwJk+4nwpgLW+ZfxpgJD+7jxFAPn+dzwFANX+/3wnQNp+YXunQOW+7fu/AO0+J3o/AM++Una/AN1+V3X/AN9+QXZ/AOZ+XDs/APV+dTp/AMG+lva/AOH+hnW/AOx+hDY/APv+tXY/AMR+1nX/AOm+zXZ/APP+6Ps/APW+xvX/AMr/NzV/ANr/PfY/AON/HvX/APL/EDY/AOO/cTW/AMA/lzYBgS+9r/zBgR999HzBgR995D2BgQ7+KH2RgQW+tPuRgSP+/XusARr+VnosAR1+V3XsAR9+QXZsATy+VnasAQG+lvasARM+oDssASH+hnWsASQ+pXpsASx+hDYsATv+tXYsAQR+1nXsASm+zXZsATP+6PssATW+xvXsAQr/NzVsARr/PfYsASN/HvXsATL/EDYsASO/cTWsAQA/lzYlgX2+OPolgUT+cfelgXD+ZzqlgXG+djelgXV+dTplgUB+vvolgV2+qzqlgWQ+pXp1wW0+J3oKAaj+fzrKAZX+gzsKgZr+VnoMAYg+XPdMAbT+YPdNga4+D3oNgYT+cfeNgZr+U3oNgbG+djekAZl+bHukAYY+sHu2QZV+WHv2QZ1+QHu2QYI+nLv2QYo+hHu9AYU+TLy9AbH+ULyIAcK+ZvyIAcd+cjxIAe9+avyIAfR+djxigcG+cfyigch+Zzxigcl+efcigdO+arvigd7+bjtigeW+Y7sige6+dfyigfV+azxigfZ+ffcigcC+rrvigcu+sjtigdJ+p7s9AcK+Zvy9Acd+cjx9Ae9+avy9AfR+djxIAgU+TLyIAjH+ULyOwhV+WHvOwh1+QHuOwgI+nLvOwgo+hHuhAhl+bHuhAgY+sHu3gi4+D3o3ggT+cfe3ghr+U3o3gjG+dje5Agg+XPd5AjT+YPd6ghr+Vno7Aij+fzr7AhX+gzsPQm0+J3ofgn2+OPofgkT+cfefgnD+ZzqfgnG+djefgnV+dTpfgkB+vvofgl2+qzqfgmQ+pXpZApr+VnoZAp1+V3XZAp9+QXZZAry+VnaZAoG+lvaZApM+oDsZAqH+hnWZAqQ+pXpZAqx+hDYZArv+tXYZAoR+1nXZAqm+zXZZArP+6PsZArW+xvXZAor/NzVZApr/PfYZAqN/HvXZArL/EDYZAqO/cTWZAoA/lzYzgoW+tPuzgqP+/XuDgu+9r/zDgt999HzDgt995D2Dgs7+KH2GAu0+J3oGAs++UnaGAt1+V3XGAt9+QXZGAuZ+XDsGAvV+dTpGAsG+lvaGAuH+hnWGAux+hDYGAvv+tXYGAsR+1nXGAum+zXZGAvP+6PsGAvW+xvXGAsr/NzVGAtr/PfYGAuN/HvXGAvL/EDYGAuO/cTWGAsA/lzYdwtp+YXudwuW+7fuAAzn+dzwAAxX+/3wbgzW+ZfxbgxD+7jxiQw/+VjwiQxk+4nwlAzj9+75lAwg+FP3lAxP+W73lAzD+WzylAxa+if6lAws+43yFw0p+UnxFw1K+3rxSA0w9975SA1995D2SA2s+Kv2SA0Q+VzySA1a+if6SA0s+43y', 'LAAqACsALAArACoAKwAtACwAKwAsAC0AowCkAKUAowClAKQApACjAKIApACiAKMAzADOAM8AzADPAM4AzQDMAM8AzQDPAMwAygDMAMsAygDLAMwAzgDMAMoAzgDKAMwAtgCZAJwAtgCcAJkAtQCdAJsAtQCbAJ0AtwCcAJ0AtwCdAJwAtgCzAJkAtgCZALMAtwCdALUAtwC1AJ0AnAC3ALYAnAC2ALcAsQC1AJcAsQCXALUAlwC1AJsAlwCbALUArgCVAJQArgCUAJUAswCWAJkAswCZAJYAsACUAJYAsACWAJQAlQCvALEAlQCxAK8AlACwAK4AlACuALAAlgCzALAAlgCwALMArgCvAJUArgCVAK8AlwCVALEAlwCxAJUAQAAjACYAQAAmACMAPwAnACUAPwAlACcAQQAmACcAQQAnACYAQAA9ACMAQAAjAD0AQQAnAD8AQQA/ACcAJgBBAEAAJgBAAEEAIQA7ACUAIQAlADsAJQA7AD8AJQA/ADsAOAAfAB4AOAAeAB8APQAgACMAPQAjACAAOgAeACAAOgAgAB4AHwA5ADsAHwA7ADkAHgA6ADgAHgA4ADoAIAA9ADoAIAA6AD0AOAA5AB8AOAAfADkAIQAfADsAIQA7AB8AYAAKAAsAYAALAAoACwBdAGAACwBgAF0AXQALABAAXQAQAAsAaAAKAGAAaABgAAoAXQASAGEAXQBhABIAawBpAGEAawBhAGkAEgBaAGEAEgBhAFoAWgBrAGEAWgBhAGsAWgASAC4AWgAuABIAEAASAF0AEABdABIAxABoAHAAxABwAGgAcADFAMQAcADEAMUAxQBwAHMAxQBzAHAACgBoAMQACgDEAGgAdgC8AHEAdgBxALwAvgBzALwAvgC8AHMAcQC8AHMAcQBzALwAxQBzAL4AxQC+AHMAawB2AHEAawBxAHYAcQBpAGsAcQBrAGkAWwBXAC4AWwAuAFcAbABbAG0AbABtAFsANQBbAC4ANQAuAFsASgA1ADcASgA3ADUANQBKAE4ANQBOAEoANwBLAEoANwBKAEsATgBtAFsATgBbAG0AWwA1AE4AWwBOADUAbQB3AGwAbQBsAHcAdwCgAHkAdwB5AKAAdgB5AKAAdgCgAHkAdwCRAKAAdwCgAJEAggB3AG0AggBtAHcAvAB2AKAAvACgAHYAkQCCAIoAkQCKAIIAkQCKAJMAkQCTAIoAiwCTAIoAiwCKAJMAdwCCAJEAdwCRAIIALgBXAFoALgBaAFcACgAMAA0ACgANAAwACwAKAA0ACwANAAoACAAKAAkACAAJAAoADAAKAAgADAAIAAoAxwDFAL4AxwC+AMUAvwDHAL4AvwC+AMcAvQC/ALwAvQC8AL8AvgC8AL8AvgC/ALwAoQC9AKAAoQCgAL0AvACgAL0AvAC9AKAAoQCRAJgAoQCYAJEAoACRAKEAoAChAJEAxADCAMMAxADDAMIAxgDCAMQAxgDEAMIAxADHAMYAxADGAMcAxQDHAMQAxQDEAMcALwA8ADUALwA1ADwALgAvADUALgA1AC8ALwAuABMALwATAC4AEgATAC4AEgAuABMAEQATABIAEQASABMAEAARABIAEAASABEAEQAQAA0AEQANABAACwANABAACwAQAA0AyQC/AL0AyQC9AL8AzwDHAL8AzwC/AMcAzwDOAMYAzwDGAM4AxwDPAMYAxwDGAM8AzwC/AMkAzwDJAL8AyQC9AMEAyQDBAL0AmAC7AKEAmAChALsAnwCyAJgAnwCYALIAoQC7AMEAoQDBALsAnwC5ALIAnwCyALkAsgC7AJgAsgCYALsAvQChAMEAvQDBAKEAlACOAI0AlACNAI4AjQCSAJYAjQCWAJIAjgCUAJUAjgCVAJQAlACNAJYAlACWAI0AkACOAJUAkACVAI4AkACMAI8AkACPAIwAjACQAJsAjACbAJAAmACRAJMAmACTAJEAjACfAJMAjACTAJ8AlwCQAJUAlwCVAJAAmQCWAJIAmQCSAJYAnACaAJ4AnACeAJoAnQCcAJ4AnQCeAJwAmQCaAJwAmQCcAJoAmQCSAJoAmQCaAJIAmwCQAJcAmwCXAJAAjACbAJ8AjACfAJsAnwCbAJ0AnwCdAJsAngCfAJ0AngCdAJ8AkwCfAJgAkwCYAJ8ASQBLADcASQA3AEsATwBJADAATwAwAEkANwAwAEkANwBJADAACQAKAMQACQDEAAoAxADDAAkAxAAJAMMAiQCTAIsAiQCLAJMAjACJAIAAjACAAIkAkwCJAIwAkwCMAIkAVABPADAAVAAwAE8AMwBHADAAMwAwAEcARwBUADAARwAwAFQAfACMAIAAfACAAIwAfACHAIwAfACMAIcARwBVAFQARwBUAFUAjwBqADMAjwAzAGoAUQAzAGoAUQBqADMAUQBHADMAUQAzAEcAfAB9AIcAfACHAH0AhwB/AI8AhwCPAH8AagCPAH8AagB/AI8AjACHAI8AjACPAIcACQDCAAgACQAIAMIAwgAJAMMAwgDDAAkAiQCIAIQAiQCEAIgAigCGAIgAigCIAIYAiACLAIoAiACKAIsAiQCLAIgAiQCIAIsAgQCKAIIAgQCCAIoAhgCKAIEAhgCBAIoAggBnAIEAggCBAGcAbQBnAIIAbQCCAGcATQBOAEoATQBKAE4ATgBNAGcATgBnAE0ASgBGAE0ASgBNAEYAbQBOAGcAbQBnAE4ASABKAEsASABLAEoASQBIAEsASQBLAEgASQBEAEgASQBIAEQASgBIAEYASgBGAEgAVABSAE8AVABPAFIATABPAFIATABSAE8ATwBEAEkATwBJAEQATABEAE8ATABPAEQAFwCnAI8AFwCPAKcArACPAKcArACnAI8AHAAXADMAHAAzABcAjwAzABcAjwAXADMAMwA0ABwAMwAcADQArACQAI8ArACPAJAABQANAAQABQAEAA0ABwARAAUABwAFABEABAANAAwABAAMAA0ABwATABEABwARABMAEQANAAUAEQAFAA0AEwAHAA8AEwAPAAcAPAAVACIAPAAiABUALwAPABUALwAVAA8APAAvABUAPAAVAC8AIgBDADwAIgA8AEMAIgApAEMAIgBDACkAEwAPAC8AEwAvAA8AQQBCAEAAQQBAAEIAPgBAAEIAPgBCAEAAOgA9ADYAOgA2AD0APgA2AD0APgA9ADYAQAA+AD0AQAA9AD4APwBDAEEAPwBBAEMAQgBBAEMAQgBDAEEAPwAwAEMAPwBDADAAPwA7ADQAPwA0ADsAPABDADcAPAA3AEMAMgA5ADgAMgA4ADkAOAAxADIAOAAyADEAMQA4ADoAMQA6ADgAOgA2ADEAOgAxADYANAA5ADIANAAyADkAPAA3ADUAPAA1ADcAMAA0ADMAMAAzADQAQwAwADcAQwA3ADAAPwA0ADAAPwAwADQAOQA0ADsAOQA7ADQAkACpAI4AkACOAKkAqQCQAKwAqQCsAJAAuACfAJ4AuACeAJ8AtACeAJoAtACaAJ4AnwC4ALkAnwC5ALgAngC0ALgAngC4ALQAtACaAJIAtACSAJoAqACSAI0AqACNAJIAqQCNAI4AqQCOAI0AkgCoAK0AkgCtAKgAjQCpAKgAjQCoAKkAtACSAK0AtACtAJIAQgApACgAQgAoACkAPgAoACQAPgAkACgAKQBCAEMAKQBDAEIAKAA+AEIAKABCAD4APgAkAB0APgAdACQAMQAdABgAMQAYAB0AMgAYABkAMgAZABgAHQAxADYAHQA2ADEAGAAyADEAGAAxADIAPgAdADYAPgA2AB0AAAAsAAEAAAABACwAygCkACwAygAsAKQAywCkAMoAywDKAKQAAADKACwAAAAsAMoAhACmAIMAhACDAKYAqwCEAIgAqwCIAIQApgCEAKsApgCrAIQARABMABYARAAWAEwASABEABsASAAbAEQAFgAbAEQAFgBEABsApACiACoApAAqAKIAKgAsAKQAKgCkACwAKwAqAKIAKwCiACoAogCjACsAogArAKMAKwClAC0AKwAtAKUApQArAKMApQCjACsApQCkAMsApQDLAKQALAAtAAEALAABAC0AAgClAMwAAgDMAKUAywDMAKUAywClAMwAAQAtAAIAAQACAC0ApQACAC0ApQAtAAIARgBIABsARgAbAEgARgAaAE0ARgBNABoAGgBGABsAGgAbAEYAVgAaABQAVgAUABoAWQBmAGcAWQBnAGYAWQBnAE0AWQBNAGcAGgBWAFkAGgBZAFYAVgAUAFgAVgBYABQAGgBZAE0AGgBNAFkAhgCqAKsAhgCrAKoAiACGAKsAiACrAIYAqgCGAIEAqgCBAIYAgQB1AKoAgQCqAHUAugCqAHgAugB4AKoAdQB4AKoAdQCqAHgAdAC6AHgAdAB4ALoAdQCBAGcAdQBnAIEAZwBmAHUAZwB1AGYADgBfAFgADgBYAF8AYwBlAF8AYwBfAGUAZQBYAF8AZQBfAFgAXAAOAAYAXAAGAA4AFAAOAFgAFABYAA4AXgADAAIAXgACAAMAXABfAA4AXAAOAF8AAwBeAFwAAwBcAF4AXgACAGIAXgBiAAIAAwBcAAYAAwAGAFwAdABlAG8AdABvAGUAbwBlAGMAbwBjAGUAdABvAMAAdADAAG8AcgDIAMAAcgDAAMgAugB0AMAAugDAAHQAcgDAAG8AcgBvAMAAzABuAGIAzABiAG4AcgBuAM0AcgDNAG4AzADNAG4AzABuAM0AyAByAM0AyADNAHIAzABiAAIAzAACAGIAHAAyABkAHAAZADIAMgAcADQAMgA0ABwAFwBFAFAAFwBQAEUAZAAXAFAAZABQABcAfgCnAGQAfgBkAKcAFwBkAKcAFwCnAGQAhQCnAH4AhQB+AKcAFgBSAEUAFgBFAFIAUgAWAEwAUgBMABYAFgBFABcAFgAXAEUApgCFAHoApgB6AIUAegCFAHsAegB7AIUAegCDAKYAegCmAIMApwCFAKYApwCmAIUARQBSAFMARQBTAFIAUgBUAFUAUgBVAFQAVQBTAFIAVQBSAFMAVQBFAFMAVQBTAEUARQBVAEcARQBHAFUARQBHAFEARQBRAEcARQBRAFAARQBQAFEAagBkAFAAagBQAGQAagBQAFEAagBRAFAAhQB/AIcAhQCHAH8AagB/AH4AagB+AH8AhQB+AH8AhQB/AH4AZABqAH4AZAB+AGoAhwB7AIUAhwCFAHsAewCHAH0AewB9AIcAfQB6AHsAfQB7AHoAegB9AHwAegB8AH0AugDAAMEAugDBAMAAuwC6AMEAuwDBALoAugC7AKoAugCqALsAsgCqALsAsgC7AKoAzQDPAMgAzQDIAM8AyQDIAM8AyQDPAMgAwADJAMEAwADBAMkAyADJAMAAyADAAMkAAgAAAAEAAgABAAAABAAAAAIABAACAAAAAgAFAAQAAgAEAAUAAwAFAAIAAwACAAUAFAAaABUAFAAVABoAIgAVABoAIgAaABUAFAAPAA4AFAAOAA8AFQAPABQAFQAUAA8ABgAOAAcABgAHAA4ADwAHAA4ADwAOAAcABgAFAAMABgADAAUABwAFAAYABwAGAAUAVgBXAFsAVgBbAFcAdQBsAHcAdQB3AGwAWQBbAGwAWQBsAFsAWwBZAFYAWwBWAFkAbAB1AGYAbABmAHUAdwB4AHUAdwB1AHgAZgBZAGwAZgBsAFkAeAB3AHkAeAB5AHcAdAB5AHYAdAB2AHkAZQBrAFoAZQBaAGsAZQB2AGsAZQBrAHYAZQB0AHYAZQB2AHQAVgBYAFcAVgBXAFgAWgBYAGUAWgBlAFgAWgBXAFgAWgBYAFcAeAB5AHQAeAB0AHkAXABdAGEAXABhAF0AbwBpAHEAbwBxAGkAXwBhAGkAXwBpAGEAYQBfAFwAYQBcAF8AaQBvAGMAaQBjAG8AcQByAG8AcQBvAHIAYwBfAGkAYwBpAF8AcgBxAHMAcgBzAHEAbgBzAHAAbgBwAHMAYgBoAGAAYgBgAGgAYgBwAGgAYgBoAHAAYgBuAHAAYgBwAG4AXABeAF0AXABdAF4AYABeAGIAYABiAF4AYABdAF4AYABeAF0AcgBzAG4AcgBuAHMAhACAAIkAhACJAIAAgwCAAIQAgwCEAIAAfACAAHoAfAB6AIAAgwB6AIAAgwCAAHoAHgAZABgAHgAYABkAGAAdACAAGAAgAB0AGQAeAB8AGQAfAB4AHgAYACAAHgAgABgAHAAZAB8AHAAfABkAHAAWABcAHAAXABYAFgAlABsAFgAbACUAFgAcACUAFgAlABwAIgAaABsAIgAbABoAIQAcAB8AIQAfABwAIwAgAB0AIwAdACAAJgAkACgAJgAoACQAJwAmACgAJwAoACYAIwAkACYAIwAmACQAIwAdACQAIwAkAB0AJQAcACEAJQAhABwAGwAlACkAGwApACUAKQAlACcAKQAnACUAKAApACcAKAAnACkAGwApACIAGwAiACkAtwC4ALYAtwC2ALgAtAC2ALgAtAC4ALYAsACzAK0AsACtALMAtACtALMAtACzAK0AtgC0ALMAtgCzALQAtQC5ALcAtQC3ALkAuAC3ALkAuAC5ALcAtQCrALkAtQC5AKsAtQCxAKwAtQCsALEAsgC5AKsAsgCrALkAqQCvAK4AqQCuAK8ArgCoAKkArgCpAKgAqACuALAAqACwAK4AsACtAKgAsACoAK0ArACvAKkArACpAK8ApgC1AKwApgCsALUAqwC1AKYAqwCmALUApwCmAKwApwCsAKYAsgCrAKoAsgCqAKsArwCsALEArwCxAKwAwgDGAM4AwgDOAMYACAAEAAwACAAMAAQACADCAMoACADKAMIAzgDKAMIAzgDCAMoABAAIAAAABAAAAAgAygAAAAgAygAIAAAA'],
};
const MODEL_PARTS: Record<HangerKind, Array<[keyof typeof MODEL_SRC, HangerTone]>> = { inner: [['innerBody', 'shell'], ['innerHook', 'zinc']], outer: [['outerHanger', 'zinc'], ['outerWall', 'satin']] };
const b64 = (s: string): Uint8Array => { const bin = atob(s), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
function decodeModel([v, i]: [string, string]): THREE.BufferGeometry {
  const vb = b64(v), ib = b64(i), verts = new Int16Array(vb.buffer, 0, vb.length >> 1), idx = new Uint16Array(ib.buffer, 0, ib.length >> 1), pos = new Float32Array(idx.length * 3);
  for (let k = 0; k < idx.length; k++) { const a = idx[k] * 3; pos[k * 3] = verts[a] / 100; pos[k * 3 + 1] = verts[a + 1] / 100; pos[k * 3 + 2] = verts[a + 2] / 100; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const out = toCreasedNormals(g, THREE.MathUtils.degToRad(28));
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}
const _models = new Map<HangerKind, HangerModelPart[]>();
/** Tipin temsili modeli (parça parça: plastik gövde · çinko kanca / sac · duvar parçası); ilk istekte çözülür, paylaşılır (dispose edilmez). */
export function hangerModel(kind: HangerKind): HangerModelPart[] {
  let m = _models.get(kind);
  if (!m) { m = MODEL_PARTS[kind].map(([k, tone]) => ({ tone, geo: decodeModel(MODEL_SRC[k]) })); _models.set(kind, m); }
  return m;
}
/** Düzenleyici sahnesi için: modelin kanonik çerçevedeki ötelemesi (y, z) — `solveGroup` ile aynı kural. `first` = en üstteki yan panel deliği
 *  (kanonik: arkalığın arka yüzünden öne +, üst başvurudan yukarı +); iç tip köşeye dayalıdır (öteleme yok). */
export function hangerModelShift(kind: HangerKind, first: [number, number] | null): [number, number] {
  if (kind === 'inner') return [0, 0];
  return first ? [first[0] - OUTER_PIN.y, Math.min(0, first[1] - OUTER_PIN.z)] : [OUTER_PIN.gap, 0];
}
