/* MALZEME YÖNETİCİSİ — çekirdek (arayüz: Materials.tsx).
   Goker (19 Ara 2026): "panellere, zemine, duvara ya da katmanı farklı herhangi bir nesneye tıklayıp yüzeyinin malzemesini değiştireyim.
   Her malzeme bir etiketle (başlık) bağlı; başlığa tıklayınca altındaki malzemeler görünsün. Malzemede type bilgisi olsun (ileride type'lara
   roller atanacak, şimdilik alan açılsın). Desen yönü: önemli / önemsiz — önemliyse parça plakaya o eksende yerleşir (ileride). Yüklenen
   JPEG'in deseni dikse program içinde sanal olarak X eksenine yatırılsın. Panel okları: desen okun yönünde görünür (ilk atışta doğru gelir);
   desen önemsizse ok yerleştirmede önemsizleşir ama ölçü listelerinde yönü yine belirler."

   VERİ
   · Kategori (etiket / başlık) · malzeme (ad, kategori, type, yüzey = renk | doku, sanal dönüş, gerçek ölçü, desen yönü, yüzey bitişi).
   · Doku her zaman "desen X ekseninde" hâline getirilir: görüntü yüklenince desen yönü kendiliğinden kestirilir (gradyan enerjisi),
     kullanıcı 90° adımlarla çevirebilir. Dönüş SANALDIR: asıl görüntü olduğu gibi saklanır, doku kurulurken döndürülerek çizilir.
   · Ölçü "along" = desen boyunca (X), "across" = desene dik — dokunun bir karesinin gerçek ölçüsü (mm). Bütün UV'ler mm cinsindendir.
   · Atama: nesne anahtarı → malzeme kimliği. Panel `vf:<vfId>` (yeniden üretimde panel kimliği değişse de satır kalır), duvar / kolon /
     kiriş `wall:<id>`, zemin `floor`, kapı / pencere parçası `open:<id>:<parça>`.
   · Kütüphane IndexedDB'de (`yago-materials`): `lib` (listeler) + `imgs` (görüntü Blob'ları). İlk açılışta hazır kütüphane gelir (kodla
     üretilen ahşap / mermer / beton / fırçalanmış metal dokuları — dosya / ağ yok, yayında sorun çıkarmaz).

   PANEL DESENİ: panel çerçevesinde (dönmüş panel kendi çerçevesine çevrilir) desen ekseni = panelin OK ekseni (liste satırının ilk ölçüsü;
   Turn ile değişir). Kutu izdüşümü: geniş yüzler ve uzun kenarlar desen boyunca, uç kenarlar enine. Her panele kimliğinden türeyen küçük
   bir kaydırma verilir (yan yana iki panel aynı deseni tekrarlamasın). Bantsız (ham) kenarlar dokulu panelde de MDF / yonga kahvesidir:
   köşe rengi ham olan yerlerde doku örneklenmez (RAW_EDGE_OBC).

   ÜST BAŞLIKLAR (Goker, 20 Ara 2026): "My library'deki başlıkları bir üst başlık içine toplayabileyim. Lakeleri normal malzeme gibi ekle — lakeye
   özel yapı kurma; temel kullanılan lakeleri al, tek yüz / çift yüz ayır. Üst başlıklar: Paneller · Cam · Mekan (zemin, duvar, tezgah, duvar
   seramiği, yer seramiği) · Metal — hepsinin içi dolu olsun. API ile bağlı kütüphanelerin başlıkları da My library'ninkilerle aynı olsun."
   · Grup (üst başlık) → kategori (başlık) → malzeme. Kategori sürüklenip başka gruba bırakılabilir.
   · Hazır kütüphanedeki dokuların çoğu ÇEVRİMİÇİ BAĞLI (`net`): kutucukta kaynağın önizlemesi (ambientCG topu / Poly Haven karesi), yüzeyde
     önizlemenin ortalama rengi. İlk kullanımda (fırça / Edit / boyama) 1K renk + normal + pürüzlülük + AO indirilir ve malzeme tam doku olur —
     kütüphane yüzlerce MB indirmeden dolu gelir.
   · Çevrimiçi sekmeler My library'nin grup / kategorilerini gösterir; her kategorinin kaynağa sorgusu (kaynak kategorileri + anahtar kelimeler)
     `SEED_CATS`'ta, kullanıcının açtığı kategoride adından türetilir. İndirilen doku o kategoriye gelir. */
import * as THREE from 'three';
import { create } from 'zustand';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { kickFrames, useAppStore, type Shape } from './store';
import { LIB_DBS, cloudLib, hazirFetch, libDbName } from '../Cloud';
import { geoAxes, getSharedPreviewRenderer, panelFrameOf } from './PanelSchematics';

// ═════════════════════════════════════════ TÜRLER ═════════════════════════════════════════
export type Grain = 'matters' | 'free';
export type Rot = 0 | 90 | 180 | 270;
export type ProcKind = 'wood' | 'planks' | 'marble' | 'concrete' | 'brushed' | 'tile' | 'fluted';
/** Kodla üretilen doku: tür + iki ton + tohum. */
export interface ProcSpec { k: ProcKind; a: string; b: string; seed: number }
/** Üst başlık (Panels · Glass · Space · Metal …). */
export interface MatGroup { id: string; name: string; order: number }
export interface MatCategory { id: string; name: string; order: number; /** üst başlık (grup) kimliği */ group?: string }
/** Çevrimiçi kaynağa bağlı, henüz indirilmemiş doku. `key` = ambientCG CDN klasör anahtarı, `dims` = gerçek ölçü (mm), `tone` = renk önizlemeden alındı. */
export interface NetLink { src: NetSrc; id: string; key?: string; dims?: [number, number]; tone?: 1 }
export interface YMat {
  id: string; name: string;
  /** kategori (etiket) kimliği */ cat: string;
  /** tür — ileride türlere roller atanacak */ type: string;
  /** yüzey: düz renk ya da doku (yüklenen görüntü / üretilen desen) */ surface: 'color' | 'image';
  /** düz renkte yüzeyin rengi, dokuda ton (beyaz = dokunun kendisi) */ color: string;
  /** yüklenen görüntünün kimliği (imgs deposu) */ img?: string;
  /** üretilen desen (görüntü yoksa) */ proc?: ProcSpec;
  /** sanal dönüş: görüntü bu kadar döndürülünce desen X ekseninde yatar */ rot: Rot;
  /** dokunun bir karesinin gerçek ölçüsü: desen boyunca / desene dik (mm) */ along: number; across: number;
  grain: Grain;
  /** pürüzlülük 0 (ayna) … 1 (mat) */ finish: number;
  metal: boolean;
  /** 0..1 (cam) */ opacity: number;
  createdAt: number;
  /** kaynak (indirilen kütüphane) — kartta atıf: "Poly Haven" / "ambientCG" + varlık kimliği */ src?: string; srcId?: string;
  /** PBR haritaları (imgs deposundaki görüntüler; renkle aynı yönde, sanal dönüş uygulanmadan saklanır) */ maps?: { normal?: string; rough?: string; ao?: string };
  /** kabartma şiddeti 0 – 2 (yoksa: gerçek normal 1, renkten türetilen 0.5) */ relief?: number;
  /** çevrimiçi bağ: haritalar ilk kullanımda indirilir; o zamana dek yüzey düz renk (`color` = önizlemenin ortalaması) */ net?: NetLink;
  /** lake: tek yüz (1) / çift yüz (2) */ sides?: 1 | 2;
}
export const FINISHES: Array<{ key: string; label: string; v: number }> = [
  { key: 'matt', label: 'Matt', v: 0.85 }, { key: 'satin', label: 'Satin', v: 0.5 }, { key: 'gloss', label: 'Gloss', v: 0.2 }, { key: 'mirror', label: 'Mirror', v: 0.04 },
];
export const finishKey = (v: number) => FINISHES.reduce((b, f) => (Math.abs(f.v - v) < Math.abs(b.v - v) ? f : b), FINISHES[0]).key;
export const DEFAULT_TYPES = ['Board', 'Edge band', 'Veneer', 'Lacquer', 'Paint', 'Flooring', 'Wall', 'Tile', 'Countertop', 'Stone', 'Metal', 'Glass', 'Mirror', 'Fabric', 'Leather'];

// ═════════════════════════════════════════ DEPO ═════════════════════════════════════════
/** UYGULAMA KİPİ (Goker, 19 Ara 2026): Nesneye ata (tıklanan tek nesne) · Modülün katmanına ata (o dolabın / kapı-pencerenin o katmandaki bütün
 *  parçaları) · Katmana ata (sahnede o katmandaki her şey — tek seferde). */
export type MatMode = 'object' | 'module' | 'layer';
interface MatState {
  loaded: boolean;
  groups: MatGroup[]; cats: MatCategory[]; mats: YMat[]; types: string[];
  /** çevrimiçi bağlı malzemenin haritaları iniyor / indirilemedi (mesaj) */ netBusy: Record<string, 1>; netErr: Record<string, string>;
  /** anahtar → malzeme kimliği. Anahtar: nesne (`vf:` `wall:` `floor` `open:`), modül katmanı (`mod:<modül>:<katman>`), katman (`layer:<id>`) */
  assign: Record<string, string>;
  /** fırça: tıklanan nesneye uygulanacak malzeme */ brush: string | null;
  /** araç: boya (fırça) · damlalık (malzemeyi nesneden al) · silgi (malzemeyi kaldır) */ tool: 'paint' | 'pick' | 'erase' | null;
  mode: MatMode;
  /** imlecin altındaki hedefin YAZILACAK anahtarı — o anahtarı zincirinde taşıyan her nesne fırçanın malzemesiyle önizlenir */
  preview: { keys: string[]; id: string | null } | null;
  /** açık kategori ve ayarları açık malzeme */ openCat: string | null; selId: string | null;
  /** doku / küçük resim hazır oldu (yeniden çizim) */ texVer: number; thumbVer: number;
}
const MODE_KEY = 'yago.materials.mode';
const savedMode = (): MatMode => { try { const v = localStorage.getItem(MODE_KEY); return v === 'module' || v === 'layer' ? v : 'object'; } catch { return 'object'; } };
export const useMats = create<MatState>(() => ({
  loaded: false, groups: [], cats: [], mats: [], types: [...DEFAULT_TYPES], netBusy: {}, netErr: {}, assign: {}, brush: null, tool: null, mode: savedMode(), preview: null, openCat: null, selId: null, texVer: 0, thumbVer: 0,
}));
const get = useMats.getState, set = useMats.setState;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
export function setMatMode(m: MatMode): void { set({ mode: m, preview: null }); try { localStorage.setItem(MODE_KEY, m); } catch { /* özel kip */ } }

/** ZİNCİR: bir nesnenin anahtarları, öncelik sırasıyla [nesne, modül katmanı, katman] (katmanı yoksa null). İlk atanmış olan geçerli.
 *  Önizlemede yazılacak anahtar zincirde varsa fırçanın malzemesi görünür (silgide düz). */
export type MatChain = [string, string | null, string | null];
/** Çizilen nesnelerin zincirleri (katmana / modüle atarken o kapsamdaki nesne atamaları temizlenir → sonuç önizlemeyle aynı). */
const CHAINS = new Map<string, MatChain>();
/** Malzeme dizini (kimlik → malzeme): liste değişince bir kez kurulur — hazır levhalarla liste ~2000 satır, her panel her değişimde arar. */
const _index = new WeakMap<YMat[], Map<string, YMat>>();
function matById(mats: YMat[], id: string | null | undefined): YMat | undefined {
  if (!id) return undefined;
  let m = _index.get(mats);
  if (!m) _index.set(mats, (m = new Map(mats.map(x => [x.id, x]))));
  return m.get(id);
}
function resolveChain(s: MatState, c: MatChain): YMat | null {
  const pv = s.preview;
  if (pv && (pv.keys.includes(c[0]) || (c[1] && pv.keys.includes(c[1])) || (c[2] && pv.keys.includes(c[2])))) return matById(s.mats, pv.id) ?? null;
  for (const k of c) { const m = k ? matById(s.mats, s.assign[k]) : undefined; if (m) return m; }
  return null;
}
const chainOf = (c: MatChain | string): MatChain => (typeof c === 'string' ? [c, null, null] : c);
/** Zincirin malzemesi (canlı). Zincir kaydedilir. */
export function useMatChain(c: MatChain | string | null | undefined): YMat | null {
  const ch = c ? chainOf(c) : null;
  if (ch) CHAINS.set(ch[0], ch);
  const k = ch ? `${ch[0]}|${ch[1] ?? ''}|${ch[2] ?? ''}` : '';
  return useMats(s => (k ? resolveChain(s, ch!) : null));
}
export function matForChain(c: MatChain | string): YMat | null { const ch = chainOf(c); CHAINS.set(ch[0], ch); return resolveChain(get(), ch); }
export const matForNow = (key: string): YMat | null => resolveChain(get(), CHAINS.get(key) ?? [key, null, null]);
/** Atama / önizleme / kütüphane / doku değişince yeniden çizim (birden çok anahtarı birlikte okuyan bileşenler). */
export function useMatsTick(): void { useMats(s => s.assign); useMats(s => s.preview); useMats(s => s.mats); useMats(s => s.texVer); }
/** Panelin malzeme anahtarı. */
export const panelMatKey = (vfId: string) => `vf:${vfId}`;
const grainOfMat = (m: YMat | null | undefined): Grain | null => (m ? (m.surface === 'image' ? m.grain : 'free') : null);
/** Panelin deseni: önemli / önemsiz (malzemesi yoksa null) — kesim yerleşimi bunu okuyacak. */
export function panelGrain(vfId: string): Grain | null { return grainOfMat(matForNow(panelMatKey(vfId))); }
/** Liste: panelin deseni (zincirle: nesne → modül → katman). */
export function grainFrom(s: Pick<MatState, 'assign' | 'mats'>, vfId: string): Grain | null {
  const c = CHAINS.get(panelMatKey(vfId)) ?? [panelMatKey(vfId), null, null];
  for (const k of c) { const m = k ? matById(s.mats, s.assign[k]) : undefined; if (m) return grainOfMat(m); }
  return null;
}
export const matUseCount = (id: string, s: Pick<MatState, 'assign'> = get()) => Object.values(s.assign).reduce((n, v) => n + (v === id ? 1 : 0), 0);

// ── atama ──
/** Anahtara malzeme yazar (null = kaldırır). Modül / katman anahtarında o kapsamın altındaki nesne (ve modül) atamaları temizlenir: katmana
 *  atanan malzeme o katmandaki her şeyde görünür, sonra tek tek nesneye atananlar yine öne geçer. */
export function assignMat(keys: string[], id: string | null): void {
  const a = { ...get().assign };
  for (const k of keys) {
    if (id) a[k] = id; else delete a[k];
    const lvl = k.startsWith('layer:') ? 2 : k.startsWith('mod:') ? 1 : 0;
    if (!lvl) continue;
    for (const [obj, c] of CHAINS) {
      if (c[lvl] !== k) continue;
      delete a[obj];
      if (lvl === 2 && c[1]) delete a[c[1]];
    }
  }
  set({ assign: a });
  kickFrames(400);
}
export function setPreview(p: MatState['preview']): void {
  const cur = get().preview;
  if (!p && !cur) return;
  if (p && cur && p.id === cur.id && p.keys.length === cur.keys.length && p.keys.every((k, i) => k === cur.keys[i])) return;
  set({ preview: p });
}
/** Fırça seçilince çevrimiçi bağlı malzemenin haritaları inmeye başlar (boyamadan önce çoğu zaman hazır olur). */
export function setBrush(id: string | null): void { set({ brush: id, tool: id ? 'paint' : null, preview: null }); warm(id); }
/** Seçilen malzemenin dokusu boyamadan önce hazırlanır: çevrimiçi bağlıysa haritaları iner, hazır levhaysa dosyası açılır. */
function warm(id: string | null): void {
  const m = matById(get().mats, id); if (!m) return;
  void fetchNetMat(m.id);
  if (m.img?.startsWith(FILE_IMG)) ensureRt(m);
}
export function setMatTool(t: MatState['tool']): void { set({ tool: t, preview: null, ...(t === 'paint' && !get().brush ? { tool: null } : {}) }); }
export function selectMat(id: string | null): void {
  const m = id ? get().mats.find(x => x.id === id) : null;
  set({ selId: id, ...(m ? { openCat: m.cat, brush: id, tool: 'paint' } : {}), preview: null });
  warm(id);
}
export const setOpenCat = (id: string | null) => set({ openCat: id });

// ═════════════════════════════════════════ KATMANLAR (panel) ═════════════════════════════════════════
type AppSt = ReturnType<typeof useAppStore.getState>;
let _plCache: { vfs: unknown; ol: unknown; bg: unknown; ly: unknown; map: Map<string, string | null> } | null = null;
/** Panel → katman: elle verilen (`vf:`) → grubunki (`grp:` raf / dikme · kapak · arkalık) → rolüne göre (kapak / çekmece → Door, diğer → Body). */
export function panelLayerMap(st: AppSt = useAppStore.getState()): Map<string, string | null> {
  const c = _plCache;
  if (c && c.vfs === st.virtualFaces && c.ol === st.objectLayers && c.bg === st.backGroups && c.ly === st.accessoryLayers) return c.map;
  const byName = (n: string) => st.accessoryLayers.find(l => l.name.trim().toLowerCase() === n)?.id ?? null;
  const body = byName('body'), door = byName('door'), ol = st.objectLayers;
  const has = (id: string | undefined) => !!id && st.accessoryLayers.some(l => l.id === id);
  const drawerBottoms = new Set(st.backGroups.filter(g => g.drawerBottom).map(g => g.id));
  const map = new Map<string, string | null>();
  for (const f of st.virtualFaces) {
    const own = ol[`vf:${f.id}`], grp = [f.groupId, f.doorGroupId, f.backGroupId].map(g => (g ? ol[`grp:${g}`] : undefined)).find(has);
    const auto = f.doorGroupId || f.drawerPart || (f.backGroupId && drawerBottoms.has(f.backGroupId)) ? door : body;
    map.set(f.id, has(own) ? own! : grp ?? auto);
  }
  _plCache = { vfs: st.virtualFaces, ol: st.objectLayers, bg: st.backGroups, ly: st.accessoryLayers, map };
  return map;
}
/** Panelin malzeme zinciri: [panel, dolabın o katmanı, katman]. */
export function panelChain(vfId: string, st: AppSt = useAppStore.getState()): MatChain {
  const L = panelLayerMap(st).get(vfId) ?? null, body = st.virtualFaces.find(f => f.id === vfId)?.shapeId;
  return [panelMatKey(vfId), L && body ? `mod:${body}:${L}` : null, L ? `layer:${L}` : null];
}
/** Bileşen: panelin zinciri (dize olarak seçilir — yalnız değişince yeniden çizer). */
export function usePanelChain(vfId: string | null | undefined): MatChain | null {
  const k = useAppStore(st => (vfId ? panelChain(vfId, st).map(x => x ?? '').join('|') : ''));
  if (!k) return null;
  const [a, b, c] = k.split('|');
  return [a, b || null, c || null];
}
/** Panelin katmanı (görüntülemek için). */
export const usePanelLayer = (vfId: string | null | undefined): string | null => useAppStore(st => (vfId ? panelLayerMap(st).get(vfId) ?? null : null));
/** Katman yöneticisi: bu katmandaki panel sayısı. */
export function panelLayerCount(layerId: string, st: AppSt = useAppStore.getState()): number {
  let n = 0;
  const map = panelLayerMap(st);
  for (const f of st.virtualFaces) if (f.hasPanel && map.get(f.id) === layerId) n++;
  return n;
}
/* YERLEŞTİRİRKEN KATMAN: "Current layer" seçiliyse yeni gelen paneller (gövde paneli / hızlı gövde parçası) ve yeni gruplar (raf / dikme · kapak ·
   arkalık) o katmana yazılır. Grup üyeleri grubun katmanını alır (yeniden üretimde üye kimliği değişse de katman grupta kalır). */
const _seen = new Set<string>();
let _seeded = false;
const idsOf = (st: AppSt): string[] => [
  ...st.virtualFaces.filter(f => !f.groupId && !f.doorGroupId && !f.backGroupId).map(f => `vf:${f.id}`),
  ...st.panelGroups.map(g => `grp:${g.id}`), ...st.doorGroups.map(g => `grp:${g.id}`), ...st.backGroups.map(g => `grp:${g.id}`),
];
useAppStore.subscribe((st, prev) => {
  if (_seeded && st.virtualFaces === prev.virtualFaces && st.panelGroups === prev.panelGroups && st.doorGroups === prev.doorGroups && st.backGroups === prev.backGroups) return;
  const ids = idsOf(st), fresh = ids.filter(k => !_seen.has(k));
  for (const k of fresh) _seen.add(k);
  if (!_seeded) { _seeded = true; return; }
  const L = st.placementLayerId;
  if (!L || !fresh.length || !st.accessoryLayers.some(l => l.id === L)) return;
  const o = { ...st.objectLayers };
  for (const k of fresh) if (!o[k]) o[k] = L;
  useAppStore.setState({ objectLayers: o });
});

// ── düzenleme ──
export function patchMat(id: string, p: Partial<YMat>): void {
  set({ mats: get().mats.map(m => (m.id === id ? { ...m, ...p } : m)) });
  const m = get().mats.find(x => x.id === id);
  if (m) refreshRuntime(m);
  saveSoon();
}
export function addMat(cat: string, base?: Partial<YMat>): YMat {
  const c = get().cats.find(x => x.id === cat), d = c ? catDefaults(c) : null;
  const m: YMat = {
    id: uid('mat'), name: 'New material', cat, type: d?.type ?? 'Board', surface: 'color', color: '#d9d2c7', rot: 0, along: 1000, across: 1000, grain: 'free',
    finish: d?.finish ?? 0.85, metal: d?.metal ?? false, opacity: d?.opacity ?? 1, createdAt: Date.now(), ...(d?.sides ? { sides: d.sides } : {}), ...base,
  };
  set({ mats: [...get().mats, m], selId: m.id, openCat: cat, brush: m.id, tool: 'paint' });
  saveSoon();
  return m;
}
export function duplicateMat(id: string): void {
  const m = get().mats.find(x => x.id === id); if (!m) return;
  const copy: YMat = { ...m, id: uid('mat'), name: `${m.name} copy`, createdAt: Date.now(), proc: m.proc ? { ...m.proc } : undefined };
  const i = get().mats.findIndex(x => x.id === id), list = get().mats.slice();
  list.splice(i + 1, 0, copy);
  set({ mats: list, selId: copy.id, brush: copy.id, tool: 'paint' });
  saveSoon();
}
export function deleteMat(id: string): void {
  const s = get(), m = s.mats.find(x => x.id === id);
  const assign = Object.fromEntries(Object.entries(s.assign).filter(([, v]) => v !== id));
  set({ mats: s.mats.filter(x => x.id !== id), assign, selId: s.selId === id ? null : s.selId, brush: s.brush === id ? null : s.brush, tool: s.brush === id ? null : s.tool });
  dropRuntime(id);
  if (BOARDS.has(id)) goneIds.add(id);
  if (m?.img && !get().mats.some(x => x.img === m.img)) void idbDel('imgs', m.img);
  for (const k of Object.values(m?.maps ?? {})) if (k && !get().mats.some(x => Object.values(x.maps ?? {}).includes(k))) void idbDel('imgs', k);
  kickFrames(400);
  saveSoon();
}
/** Yeni kategori — verilen grubun sonuna (yoksa son gruba). */
export function addCategory(name: string, group?: string): MatCategory {
  const gs = sortedGroups(), g = group && gs.some(x => x.id === group) ? group : gs[gs.length - 1]?.id;
  const c: MatCategory = { id: uid('cat'), name: name.trim() || 'New category', order: Math.max(0, ...get().cats.map(x => x.order)) + 1, ...(g ? { group: g } : {}) };
  set({ cats: [...get().cats, c], openCat: c.id });
  saveSoon();
  return c;
}
export function renameCategory(id: string, name: string): void {
  const n = name.trim(); if (!n) return;
  set({ cats: get().cats.map(c => (c.id === id ? { ...c, name: n } : c)) }); saveSoon();
}
/** Boş kategori silinir; doluysa malzemeleri aynı gruptaki (yoksa herhangi) ilk kategoriye taşınır. */
export function deleteCategory(id: string): void {
  const s = get(), me = s.cats.find(c => c.id === id), rest = s.cats.filter(c => c.id !== id);
  if (!rest.length) return;
  const to = [...rest].sort((a, b) => a.order - b.order).find(c => c.group === me?.group) ?? rest[0];
  set({ cats: rest, mats: s.mats.map(m => (m.cat === id ? { ...m, cat: to.id } : m)), openCat: s.openCat === id ? null : s.openCat });
  saveSoon();
}
// ── üst başlıklar (gruplar) ──
export const sortedGroups = (gs: MatGroup[] = get().groups) => [...gs].sort((a, b) => a.order - b.order);
/** Kategorinin grubu (grubu silinmiş / hiç atanmamışsa ilk grup). */
export const groupOf = (c: MatCategory, gs: MatGroup[] = get().groups): string | null =>
  (c.group && gs.some(g => g.id === c.group) ? c.group : sortedGroups(gs)[0]?.id ?? null);
export function addGroup(name: string): MatGroup {
  const g: MatGroup = { id: uid('grp'), name: name.trim() || 'New group', order: Math.max(0, ...get().groups.map(x => x.order)) + 1 };
  set({ groups: [...get().groups, g] }); saveSoon();
  return g;
}
export function renameGroup(id: string, name: string): void {
  const n = name.trim(); if (!n) return;
  set({ groups: get().groups.map(g => (g.id === id ? { ...g, name: n } : g)) }); saveSoon();
}
/** Grup silinir; kategorileri komşu gruba (öncekine, yoksa sonrakine) geçer. Son grup silinmez. */
export function deleteGroup(id: string): void {
  const gs = sortedGroups(), i = gs.findIndex(g => g.id === id);
  if (i < 0 || gs.length < 2) return;
  const to = (gs[i - 1] ?? gs[i + 1]).id;
  set({ groups: gs.filter(g => g.id !== id), cats: get().cats.map(c => (groupOf(c, gs) === id ? { ...c, group: to } : c)) });
  saveSoon();
}
/** Kategoriyi gruba taşır: `before` verilirse o kategorinin önüne, yoksa grubun sonuna. Sıra numaraları baştan yazılır. */
export function moveCategory(id: string, group: string, before?: string | null): void {
  const gs = get().groups, list = [...get().cats].sort((a, b) => a.order - b.order), me = list.find(c => c.id === id);
  if (!me || !gs.some(g => g.id === group) || before === id) return;
  const rest = list.filter(c => c.id !== id), moved = { ...me, group };
  let at = before ? rest.findIndex(c => c.id === before) : -1;
  if (at < 0) { const last = rest.map(c => groupOf(c, gs)).lastIndexOf(group); at = last < 0 ? rest.length : last + 1; }
  rest.splice(at, 0, moved);
  set({ cats: rest.map((c, i) => ({ ...c, order: i + 1 })) });
  saveSoon();
}
export function addType(t: string): void {
  const n = t.trim(); if (!n || get().types.includes(n)) return;
  set({ types: [...get().types, n] }); saveSoon();
}

/** Görüntü yükle: en uzun kenar ≤ 2048 px'e küçültülür, desen yönü kestirilir (dikse 90° sanal dönüş), gerçek ölçü oranı görüntüden. */
export async function importImage(id: string, file: File, opt?: { /** görüntünün gerçek ölçüsü (mm, görüntü yönünde) */ dims?: [number, number]; grain?: Grain }): Promise<void> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 2048 / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const png = /png|webp/i.test(file.type);
  const blob = await new Promise<Blob | null>(r => c.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.92));
  if (!blob) throw new Error('The image could not be read');
  const imgId = uid('img');
  await idbPut('imgs', { id: imgId, blob });
  imgCache.set(imgId, c);
  const rot: Rot = grainIsVertical(c) ? 90 : 0;
  const [gw, gh] = rot === 90 ? [h, w] : [w, h];
  const old = get().mats.find(m => m.id === id);
  // Gerçek ölçü bilinen görüntüde (Poly Haven) dönüşle yer değiştirir; bilinmiyorsa desen boyu korunur, eni görüntü oranından.
  const d = opt?.dims, along = d ? Math.round(rot === 90 ? d[1] : d[0]) : old?.surface === 'image' && old.img ? old.along : 1000;
  const across = d ? Math.round(rot === 90 ? d[0] : d[1]) : Math.round(along * gh / gw);
  // İlk görüntü (renkten dokuya geçiş): desen yönü "önemli" başlar — damarlı yüzeylerin çoğu yönlüdür; kullanıcı Free'ye çevirebilir.
  patchMat(id, { surface: 'image', img: imgId, proc: undefined, rot, along, across, color: '#ffffff', grain: opt?.grain ?? (old?.surface === 'image' ? old.grain : 'matters') });
  if (old?.img && !get().mats.some(x => x.img === old.img)) void idbDel('imgs', old.img);
}
/** Desen yönü kestirimi: çizgiler yatay akıyorsa düşey gradyan baskındır. Küçük gri kopyada |dx| ↔ |dy| enerjisi. */
function grainIsVertical(src: HTMLCanvasElement): boolean {
  const S = 128, c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(src, 0, 0, S, S);
  const d = g.getImageData(0, 0, S, S).data, L = (x: number, y: number) => { const i = (y * S + x) * 4; return d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; };
  let ex = 0, ey = 0;
  for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) { ex += Math.abs(L(x + 1, y) - L(x - 1, y)); ey += Math.abs(L(x, y + 1) - L(x, y - 1)); }
  return ex > ey * 1.15;
}
/** Sanal 90° çevir (desen X'e yatsın): gerçek ölçü de yer değiştirir. */
export function rotateMat(id: string): void {
  const m = get().mats.find(x => x.id === id); if (!m) return;
  patchMat(id, { rot: (((m.rot + 90) % 360) as Rot), along: m.across, across: m.along });
}

// ═════════════════════════════════════════ ÇEVRİMİÇİ KÜTÜPHANELER (Poly Haven · ambientCG) ═════════════════════════════════════════
/* Goker (19–20 Ara 2026): "Poly Haven kütüphanesini kur" → "Poly Haven gibi başka ne kullanabiliyorsam API yöntemiyle ekleyelim" → "API ile
   bağladığım başlıklar da My library başlıklarıyla aynı olsun". Anahtarsız, herkese açık iki CC0 kaynak: Poly Haven (api.polyhaven.com) ve
   ambientCG. Sekmeler My library'nin üst başlık / başlıklarını gösterir; başlığın dokuları kaynağın kategorilerinden ve anahtar kelimelerden
   süzülür (`catNet`). Dokuya tık → 1K renk + normal + pürüzlülük + AO indirilir, gerçek ölçüsüyle O BAŞLIĞA malzeme olur; desen yönü
   kendiliğinden X'e yatırılır. ambientCG haritaları tek ZIP'te gelir (tarayıcının DecompressionStream'i ile açılır — ek kütüphane yok). */
export type NetSrc = 'ph' | 'acg';
export interface NetAsset { src: NetSrc; id: string; name: string; dims: [number, number] | null; thumb: string; cats: string[]; tags: string[]; downloads: number; zip?: string }
export const NET_SRC: Record<NetSrc, { label: string; page: (id: string) => string; home: string }> = {
  ph: { label: 'Poly Haven', page: id => `https://polyhaven.com/a/${id}`, home: 'https://polyhaven.com/textures' },
  acg: { label: 'ambientCG', page: id => `https://ambientcg.com/view?id=${id}`, home: 'https://ambientcg.com/list?type=material' },
};
const PH_API = 'https://api.polyhaven.com';
/* ambientCG: ambientcg.com (API ve /get indirme adresi) tarayıcıya CORS izni VERMİYOR ("MissingAllowOriginHeader" — Goker'in Chrome'unda
   20 Ara 2026'da denendi). StackBlitz'te Vite proxy de işe yaramaz: WebContainer'ın sunucu istekleri de tarayıcının fetch'inden geçer.
   İzin veren yalnız CDN'ler: küçük resimler acg-media…, ZIP'ler acg-download… (/get bunlara yönlendirir; klasör adı = <id>_<anahtar>).
   Bu yüzden katalog uygulamayla gelir: public/ambientcg.json (popüler sırada 311 doku, Chrome'da ambientCG sayfasından derlendi) — ızgara ve
   indirme ambientcg.com'a hiç gitmeden CDN'den çalışır. Satır: id | indirme anahtarı | çipler | etiketler | gerçek genişlik (cm, 0 = yok). */
const ACG_MEDIA = 'https://acg-media.struffelproductions.com/file/ambientCG-Web/media/thumbnail/256-PNG/';
const ACG_DL = 'https://acg-download.struffelproductions.com/file/ambientCG-Web/download/';
let acgRows: Promise<string[]> | null = null;
const acgCatalog = (): Promise<string[]> => {
  if (!acgRows) {
    acgRows = fetch(`${import.meta.env.BASE_URL}ambientcg.json`).then(async r => {
      if (!r.ok) throw new Error(`the catalogue file is missing (${r.status})`);
      return ((await r.json()) as { rows?: string[] }).rows ?? [];
    });
    acgRows.catch(() => { acgRows = null; });
  }
  return acgRows;
};
/** "WoodFloor051" → "Wood Floor 051", "PaintedWood008C" → "Painted Wood 008C". */
const acgTitle = (id: string) => id.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/, '$1 $2');
/** Kaynağın küçük önizlemesi (ambientCG: gri zeminde top · Poly Haven: kare). */
export const netThumb = (n: Pick<NetLink, 'src' | 'id'>) =>
  (n.src === 'acg' ? `${ACG_MEDIA}${n.id}.png` : `https://cdn.polyhaven.com/asset_img/thumbs/${n.id}.png?width=256&height=256`);
const getJson = async <T,>(url: string): Promise<T> => {
  const r = await fetch(url, { mode: 'cors' });
  if (!r.ok) throw new Error(`the server answered ${r.status}`);
  return r.json() as Promise<T>;
};
const getBlob = async (url: string): Promise<Blob> => {
  const r = await fetch(url, { mode: 'cors' });
  if (!r.ok) throw new Error(`download failed (${r.status})`);
  return r.blob();
};
/** Hazır levha dosyası (Yago'nun dağıtım deposundan). */
const readyBlob = async (path: string): Promise<Blob> => { const r = await hazirFetch(path); if (!r.ok) throw new Error(`download failed (${r.status})`); return r.blob(); };
const netLists = new Map<string, Promise<NetAsset[]>>();
/** Kaynak kategorisinin dokuları ('' = hepsi; en çok indirilen önce). Oturumda bir kez indirilir. */
export function netAssets(src: NetSrc, cat: string): Promise<NetAsset[]> {
  const key = `${src}:${cat}`;
  let p = netLists.get(key);
  if (!p) {
    p = src === 'ph' ? (async () => {
      const j = await getJson<Record<string, { name: string; dimensions?: number[]; thumbnail_url?: string; categories?: string[]; tags?: string[]; download_count?: number }>>(
        `${PH_API}/assets?t=textures${cat ? `&categories=${encodeURIComponent(cat)}` : ''}`);
      return Object.entries(j).map(([id, a]): NetAsset => ({
        src, id, name: a.name, dims: a.dimensions?.[0] ? [a.dimensions[0], a.dimensions[1] || a.dimensions[0]] : null,
        thumb: a.thumbnail_url || netThumb({ src, id }), cats: a.categories ?? [], tags: a.tags ?? [], downloads: a.download_count ?? 0,
      })).sort((a, b) => b.downloads - a.downloads);
    })() : (async () => (await acgCatalog()).flatMap((row, i): NetAsset[] => {
      const [id, key, chips, tags, w] = row.split('|');
      if (!id || !key || (cat && !chips.split(',').includes(cat))) return [];
      const cm = Number(w) || 0;
      return [{
        src, id, name: acgTitle(id), dims: cm > 0 ? [cm * 10, cm * 10] : null, cats: chips.split(','), tags: tags ? tags.split(',') : [], downloads: 10000 - i,
        thumb: netThumb({ src, id }), zip: `${ACG_DL}${id}_${key}/${id}_1K-JPG.zip`,
      }];
    }))();
    p.catch(() => netLists.delete(key));
    netLists.set(key, p);
  }
  return p;
}

// ── başlık ↔ kaynak: sorgu + varsayılanlar ──
/** Kaynak sorgusu: kaynağın kategorileri (boş = hepsi) · en az biri geçmeli (any) · hiçbiri geçmemeli (not) — ad, kimlik, etiket, kategoride. */
export interface SrcQuery { cats: string[]; any?: string[]; not?: string[] }
/** null = bu başlığın çevrimiçi karşılığı yok (lake, cam — düz renk / kodla üretilen). */
export type CatNet = Partial<Record<NetSrc, SrcQuery>> | null;
/** Başlığa gelen (yeni / indirilen) malzemenin varsayılanları. */
export interface CatDefaults { type: string; finish: number; metal: boolean; grain: Grain; along: number; opacity?: number; sides?: 1 | 2 }
interface SeedCat { name: string; group: string; d: CatDefaults; net: CatNet }
const D = (type: string, finish: number, grain: Grain, along: number, o: Partial<CatDefaults> = {}): CatDefaults => ({ type, finish, metal: false, grain, along, ...o });
const NOT_BOARD = ['floor', 'plank', 'parquet', 'bark', 'log', 'wicker', 'bamboo', 'painted', 'rough', 'damaged', 'dirty'];
const metalQ = (any: string[], not?: string[]): CatNet => ({ ph: { cats: ['metal'], any, not }, acg: { cats: ['metal'], any, not } });
export const SEED_GROUPS: Array<[string, string]> = [['g-panels', 'Panels'], ['g-glass', 'Glass'], ['g-space', 'Space'], ['g-metal', 'Metal']];
/** Hazır başlıklar (sıra = görünüş sırası). Kimlikler kalıcı: kütüphane yükseltmesi ve çevrimiçi sorgu bunlara bağlı. */
export const SEED_CATS: Record<string, SeedCat> = {
  'c-lacquer': { name: 'Single-sided lacquer', group: 'g-panels', d: D('Lacquer', 0.85, 'free', 1000, { sides: 1 }), net: null },
  'c-lacquer2': { name: 'Double-sided lacquer', group: 'g-panels', d: D('Lacquer', 0.85, 'free', 1000, { sides: 2 }), net: null },
  'c-melamine': { name: 'Melamine', group: 'g-panels', d: D('Board', 0.7, 'matters', 1000), net: {
    ph: { cats: ['wood'], any: ['clean', 'smooth', 'even', 'plywood', 'laminate', 'fine', 'veneer', 'polished', 'table'], not: NOT_BOARD },
    acg: { cats: ['wood'], any: ['smooth', 'clean', 'plain', 'fine', 'polished', 'furniture', 'elegant', 'light'], not: NOT_BOARD } } },
  'c-veneer': { name: 'Veneer', group: 'g-panels', d: D('Veneer', 0.55, 'matters', 1000), net: {
    ph: { cats: ['raw wood', 'wood'], any: ['veneer', 'plywood', 'raw wood', 'grain', 'fine', 'natural'], not: NOT_BOARD },
    acg: { cats: ['wood'], any: ['fine', 'grain', 'dark', 'orange', 'brown', 'espresso', 'smooth'], not: NOT_BOARD } } },
  'c-glass': { name: 'Clear glass', group: 'g-glass', d: D('Glass', 0.03, 'free', 1000, { opacity: 0.3 }), net: null },
  'c-tinted': { name: 'Tinted glass', group: 'g-glass', d: D('Glass', 0.03, 'free', 1000, { opacity: 0.55 }), net: null },
  'c-frosted': { name: 'Frosted glass', group: 'g-glass', d: D('Glass', 0.55, 'free', 1000, { opacity: 0.8 }), net: null },
  'c-patterned': { name: 'Patterned glass', group: 'g-glass', d: D('Glass', 0.1, 'matters', 1000, { opacity: 0.55 }), net: null },
  'c-mirror': { name: 'Mirror', group: 'g-glass', d: D('Mirror', 0.03, 'free', 1000, { metal: true }), net: null },
  'c-floor': { name: 'Floor', group: 'g-space', d: D('Flooring', 0.6, 'matters', 2000), net: {
    ph: { cats: ['floor'], any: ['wood', 'parquet', 'laminate', 'plank', 'herringbone'] }, acg: { cats: ['floor'] } } },
  'c-wall': { name: 'Wall', group: 'g-space', d: D('Wall', 0.9, 'free', 1500), net: {
    ph: { cats: ['plaster', 'brick', 'concrete'], not: ['road', 'asphalt', 'pavement', 'cobblestone', 'gravel', 'floor'] },
    acg: { cats: ['plaster', 'concrete'], not: ['asphalt', 'pebbles', 'drainage', 'damaged', 'broken', 'moss', 'mesh'] } } },
  'c-counter': { name: 'Countertop', group: 'g-space', d: D('Countertop', 0.2, 'free', 1500), net: {
    ph: { cats: ['rock', 'tiles', 'floor', 'wood'], any: ['marble', 'granite', 'terrazzo', 'travertine', 'onyx', 'quartz', 'countertop', 'worktop', 'polished'] },
    acg: { cats: ['marble', 'wood', 'tiles', 'concrete'], any: ['marble', 'onyx', 'travertine', 'countertop', 'terrazzo', 'polished', 'reflective', 'glossy'] } } },
  'c-walltile': { name: 'Wall tiles', group: 'g-space', d: D('Tile', 0.3, 'free', 1000), net: {
    ph: { cats: ['tiles'], not: ['floor', 'marble', 'terrazzo', 'paving'] },
    acg: { cats: ['tiles'], any: ['bathroom', 'kitchen', 'modern', 'white', 'black', 'pool', 'penny', 'hexagon', 'mosaic', 'painted', 'offset'],
      not: ['floor', 'marble', 'terrazzo', 'broken', 'derelict', 'castle', 'medieval', 'paving', 'dirty', 'damaged', 'corroded', 'aged'] } } },
  'c-floortile': { name: 'Floor tiles', group: 'g-space', d: D('Tile', 0.45, 'free', 1200), net: {
    ph: { cats: ['tiles', 'floor'], any: ['tile', 'marble', 'terrazzo', 'checker', 'limestone', 'travertine'], not: ['wood', 'parquet', 'laminate', 'plank'] },
    acg: { cats: ['tiles'], any: ['floor', 'marble', 'terrazzo', 'checkered', 'limestone', 'stone', 'square', 'random'],
      not: ['kitchen', 'pool', 'penny', 'hexagon', 'mosaic', 'broken', 'derelict', 'castle', 'medieval', 'bunker'] } } },
  'c-fabric': { name: 'Fabric & leather', group: 'g-space', d: D('Fabric', 0.95, 'free', 500), net: { ph: { cats: ['fabric', 'leather'] }, acg: { cats: ['fabric', 'leather'] } } },
  'c-metal': { name: 'Steel', group: 'g-metal', d: D('Metal', 0.35, 'free', 1000, { metal: true }),
    net: metalQ(['steel', 'stainless', 'brushed', 'chrome', 'silver', 'sheet', 'galvan', 'scratch', 'smooth'], ['gold', 'copper', 'brass', 'alumin', 'rust', 'paint', 'black', 'iron', 'cobalt', 'damaged']) },
  'c-alu': { name: 'Aluminium', group: 'g-metal', d: D('Metal', 0.35, 'free', 1000, { metal: true }), net: metalQ(['alumin']) },
  'c-brass': { name: 'Brass & copper', group: 'g-metal', d: D('Metal', 0.3, 'free', 1000, { metal: true }), net: metalQ(['brass', 'copper', 'gold', 'bronze']) },
  'c-blackmetal': { name: 'Black & painted', group: 'g-metal', d: D('Metal', 0.5, 'free', 1000, { metal: true }), net: metalQ(['paint', 'black', 'coated', 'covered', 'powder'], ['rust', 'gold']) },
  'c-rawmetal': { name: 'Raw & patina', group: 'g-metal', d: D('Metal', 0.6, 'free', 1000, { metal: true }),
    net: metalQ(['rust', 'corrugated', 'iron', 'patina', 'oxid', 'plate', 'diamond', 'corten', 'aged', 'cobalt']) },
};
/** Kullanıcının açtığı başlık: varsayılanlar adından kestirilir. */
function guessDefaults(name: string): CatDefaults {
  const n = name.toLowerCase(), h = (...k: string[]) => k.some(x => n.includes(x));
  if (h('lacquer', 'lake')) return D('Lacquer', 0.85, 'free', 1000);
  if (h('mirror', 'ayna')) return D('Mirror', 0.03, 'free', 1000, { metal: true });
  if (h('glass', 'cam')) return D('Glass', 0.05, 'free', 1000, { opacity: 0.35 });
  if (h('metal', 'steel', 'alumin', 'brass', 'copper', 'chrome', 'iron')) return D('Metal', 0.35, 'free', 1000, { metal: true });
  if (h('leather', 'deri')) return D('Leather', 0.6, 'free', 600);
  if (h('fabric', 'textile', 'carpet', 'cloth', 'kumaş')) return D('Fabric', 0.95, 'free', 500);
  if (h('tile', 'seramik', 'ceramic')) return D('Tile', 0.4, 'free', 1200);
  if (h('floor', 'zemin', 'parquet', 'parke')) return D('Flooring', 0.6, 'matters', 2000);
  if (h('marble', 'stone', 'granite', 'counter', 'worktop', 'tezgah')) return D('Countertop', 0.2, 'free', 1500);
  if (h('veneer')) return D('Veneer', 0.55, 'matters', 1000);
  if (h('wood', 'melamine', 'board', 'panel', 'oak', 'walnut', 'ahşap')) return D('Board', 0.7, 'matters', 1000);
  if (h('paint', 'boya')) return D('Paint', 0.9, 'free', 1500);
  if (h('wall', 'plaster', 'concrete', 'brick', 'duvar')) return D('Wall', 0.9, 'free', 1500);
  return D('Board', 0.85, 'free', 1000);
}
export const catDefaults = (c: MatCategory): CatDefaults => SEED_CATS[c.id]?.d ?? guessDefaults(c.name);
/** Başlığın çevrimiçi sorgusu: hazır başlıkta tablodan, kullanıcınınkinde adının kelimelerinden (bütün kaynak). */
export function catNet(c: MatCategory): CatNet {
  const s = SEED_CATS[c.id]; if (s) return s.net;
  if (c.id.startsWith(BOARD_CAT)) return null;   // levha markası: çevrimiçi karşılığı yok
  const w = c.name.toLowerCase().split(/[^a-z0-9]+/).filter(x => x.length >= 3).map(x => x.replace(/(ies|es|s)$/, ''));
  return w.length ? { ph: { cats: [], any: w }, acg: { cats: [], any: w } } : null;
}
const textOf = (a: NetAsset) => `${a.name} ${a.id} ${a.tags.join(' ')} ${a.cats.join(' ')}`.toLowerCase();
/** Başlığın kaynaktaki dokuları (kaynak kategorileri birleştirilir, kelimelerle süzülür; en çok indirilen önce). */
export async function netForCat(src: NetSrc, c: MatCategory): Promise<NetAsset[]> {
  const q = catNet(c)?.[src]; if (!q) return [];
  const lists = await Promise.all((q.cats.length ? q.cats : ['']).map(k => netAssets(src, k)));
  const seen = new Set<string>(), out: NetAsset[] = [];
  for (const l of lists) for (const a of l) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    const t = textOf(a);
    if ((q.any && !q.any.some(k => t.includes(k))) || q.not?.some(k => t.includes(k))) continue;
    out.push(a);
  }
  return out.sort((a, b) => b.downloads - a.downloads);
}
/** Kütüphanede var mı (indirilmiş ya da hazır kütüphanede bağlı). */
export const netAdded = (a: Pick<NetAsset, 'src' | 'id'>, mats: YMat[] = get().mats): YMat | null =>
  mats.find(m => (m.srcId === a.id && m.src === NET_SRC[a.src].label) || (m.net?.src === a.src && m.net.id === a.id)) ?? null;
/** ZIP'ten istenen dosyaları çıkarır (merkez dizin; "stored" ya da "deflate"). Sunucu Range destekliyorsa (ambientCG CDN'i destekler)
    yalnız dizin ve istenen dosyalar indirilir — 1K paketi 7–10 MB'tır (blend / usdc / displacement da içinde), gereken haritalar ~1–2 MB. */
async function unzipUrl(url: string, want: (name: string) => boolean): Promise<Map<string, Blob>> {
  let size = 0;
  try { const h = await fetch(url, { method: 'HEAD', mode: 'cors' }); if (h.ok) size = Number(h.headers.get('content-length')) || 0; } catch { /* tam indirmeye düş */ }
  let whole: Uint8Array | null = null;
  const read = async (a: number, b: number): Promise<Uint8Array> => {   // [a, b) aralığı
    if (whole) return whole.subarray(a, b);
    const r = await fetch(url, { mode: 'cors', headers: { Range: `bytes=${a}-${b - 1}` } });
    if (r.status === 206) return new Uint8Array(await r.arrayBuffer());
    if (!r.ok) throw new Error(`download failed (${r.status})`);
    whole = new Uint8Array(await r.arrayBuffer()); size = whole.byteLength;   // Range yok → bütün dosya geldi
    return whole.subarray(a, b);
  };
  if (!size) {
    const r = await fetch(url, { mode: 'cors' });
    if (!r.ok) throw new Error(`download failed (${r.status})`);
    whole = new Uint8Array(await r.arrayBuffer()); size = whole.byteLength;
  }
  const tailStart = Math.max(0, size - 65558);
  const tail = await read(tailStart, size), tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let e = tail.byteLength - 22;
  while (e >= 0 && tv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('the download is not a ZIP file');
  const n = tv.getUint16(e + 10, true), cdSize = tv.getUint32(e + 12, true), cdOff = tv.getUint32(e + 16, true);
  let cd: Uint8Array;
  if (cdOff >= tailStart) cd = tail.subarray(cdOff - tailStart, cdOff - tailStart + cdSize);
  else cd = await read(cdOff, cdOff + cdSize);
  const v = new DataView(cd.buffer, cd.byteOffset, cd.byteLength), out = new Map<string, Blob>();
  const jobs: Array<Promise<void>> = [];
  for (let i = 0, p = 0; i < n && p + 46 <= cd.byteLength && v.getUint32(p, true) === 0x02014b50; i++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
    const lh = v.getUint32(p + 42, true), name = new TextDecoder().decode(cd.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (!want(name)) continue;
    jobs.push((async () => {
      let chunk = await read(lh, Math.min(size, lh + 30 + nl + 512 + csize));
      const lv = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      const at = 30 + lv.getUint16(26, true) + lv.getUint16(28, true);
      if (at + csize > chunk.byteLength) chunk = await read(lh, lh + at + csize);
      const data = chunk.slice(at, at + csize);
      if (method === 0) out.set(name, new Blob([data]));
      else if (method === 8) out.set(name, await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw' as CompressionFormat))).blob());
    })());
  }
  await Promise.all(jobs);
  return out;
}
/** Haritaları indirir: renk zorunlu, normal / pürüzlülük / AO varsa. */
async function netFiles(a: NetAsset): Promise<{ color: Blob; normal?: Blob; rough?: Blob; ao?: Blob }> {
  if (a.src === 'ph') {
    type F = Record<string, Record<string, { jpg?: { url: string } }>>;
    const f = await getJson<F>(`${PH_API}/files/${a.id}`), url = (k: string) => f[k]?.['1k']?.jpg?.url;
    const color = url('Diffuse');
    if (!color) throw new Error('this texture has no colour map');
    const opt = async (k: string) => { const u = url(k); if (!u) return undefined; try { return await getBlob(u); } catch { return undefined; } };
    const [c, normal, rough, ao] = await Promise.all([getBlob(color), opt('nor_gl'), opt('Rough'), opt('AO')]);
    return { color: c, normal, rough, ao };
  }
  const files = await unzipUrl(a.zip!, nm => /_(Color|NormalGL|Roughness|AmbientOcclusion)\.(jpe?g|png)$/i.test(nm));
  const pick = (k: string) => [...files.entries()].find(([nm]) => new RegExp(`_${k}\\.(jpe?g|png)$`, 'i').test(nm))?.[1];
  const color = pick('Color');
  if (!color) throw new Error('the ZIP has no colour map');
  return { color, normal: pick('NormalGL'), rough: pick('Roughness'), ao: pick('AmbientOcclusion') };
}
const storeBlob = async (b: Blob): Promise<string> => { const id = uid('img'); await idbPut('imgs', { id, blob: b }); return id; };
type NetFiles = Awaited<ReturnType<typeof netFiles>>;
/** İndirilen haritaları malzemeye yazar: normal / pürüzlülük / AO (varsa) + renk görüntüsü (gerçek ölçü, desen yönü). */
async function fillMaps(id: string, f: NetFiles, dims: [number, number], grain: Grain): Promise<void> {
  const [normal, rough, ao] = await Promise.all([f.normal && storeBlob(f.normal), f.rough && storeBlob(f.rough), f.ao && storeBlob(f.ao)]);
  const maps = { ...(normal ? { normal } : {}), ...(rough ? { rough } : {}), ...(ao ? { ao } : {}) };
  if (Object.keys(maps).length) patchMat(id, { maps, relief: normal ? 1 : undefined });
  await importImage(id, new File([f.color], `${id}.jpg`, { type: f.color.type || 'image/jpeg' }), { dims, grain });
}
/** Dokuyu indirip verilen başlığa malzeme yapar (varsayılanlar başlıktan). */
export async function netImport(a: NetAsset, catId: string): Promise<YMat> {
  await loadMaterials();
  const hit = netAdded(a); if (hit) return hit;
  const c = get().cats.find(x => x.id === catId) ?? sortedCats()[0];
  const t = textOf(a), d = catDefaults(c), leather = t.includes('leather');
  const type = leather ? 'Leather' : d.type, grain: Grain = d.metal && t.includes('brushed') ? 'matters' : d.grain;
  if (!get().types.includes(type)) addType(type);
  const m = addMat(c.id, { name: a.name, type, finish: leather ? 0.6 : d.finish, metal: d.metal, grain, src: NET_SRC[a.src].label, srcId: a.id, color: '#ffffff' });
  try { await fillMaps(m.id, await netFiles(a), a.dims ?? [d.along, d.along], grain); } catch (e) { deleteMat(m.id); throw e; }
  return get().mats.find(x => x.id === m.id) ?? m;
}
const sortedCats = () => [...get().cats].sort((a, b) => a.order - b.order);
/** Hazır kütüphanedeki bağlı malzemenin haritalarını indirir (ilk kullanımda — fırça / Edit / boyama). Ad, başlık, bitiş gibi kullanıcı ayarları
 *  korunur; yüzey dokuya döner, bağ kaynak atfına (src / srcId) dönüşür. Aynı malzeme için tek iş. */
const netJobs = new Map<string, Promise<void>>();
export function fetchNetMat(id: string): Promise<void> {
  const m = get().mats.find(x => x.id === id), n = m?.net;
  if (!m || !n) return Promise.resolve();
  const run = netJobs.get(id); if (run) return run;
  const err = { ...get().netErr }; delete err[id];
  set({ netBusy: { ...get().netBusy, [id]: 1 }, netErr: err });
  const p = (async () => {
    try {
      const key = n.src === 'acg' ? n.key ?? (await acgCatalog()).find(r => r.startsWith(`${n.id}|`))?.split('|')[1] : undefined;
      if (n.src === 'acg' && !key) throw new Error('not in the ambientCG catalogue');
      const a: NetAsset = { src: n.src, id: n.id, name: m.name, dims: n.dims ?? null, thumb: netThumb(n), cats: [], tags: [], downloads: 0,
        ...(key ? { zip: `${ACG_DL}${n.id}_${key}/${n.id}_1K-JPG.zip` } : {}) };
      const f = await netFiles(a), cur = get().mats.find(x => x.id === id);
      if (!cur?.net) return;
      await fillMaps(id, f, n.dims ?? [cur.along, cur.across], cur.grain);
      patchMat(id, { net: undefined, src: NET_SRC[n.src].label, srcId: n.id });
    } catch (e) { set({ netErr: { ...get().netErr, [id]: (e as Error).message || 'network blocked' } }); }
    finally { netJobs.delete(id); const b = { ...get().netBusy }; delete b[id]; set({ netBusy: b }); }
  })();
  netJobs.set(id, p);
  return p;
}
/** Önizleme yüklenince yüzey rengi önizlemenin ortalaması olur — doku inene dek panelde / duvarda bu renk görünür. */
export function setNetTone(id: string, hex: string): void {
  const m = get().mats.find(x => x.id === id);
  if (!m?.net || m.net.tone) return;
  patchMat(id, { color: hex, net: { ...m.net, tone: 1 } });
}

// ═════════════════════════════════════════ LAKE — temel renkler ═════════════════════════════════════════
/* Goker (20 Ara 2026): "lakeleri normal malzeme gibi ekle, lakeye özel yapı kurma; piyasada temel kullanılanları al, tek yüz / çift yüz ayır".
   Mobilyada en çok kullanılan RAL Classic tonları (ekran rengi yaklaşık — Wikipedia "List of RAL colours"; bağlayıcı olan RAL kartelasıdır).
   Aynı liste iki başlıkta: Single-sided lacquer (yalnız ön yüz lake, `sides: 1`) · Double-sided lacquer (iki yüz lake, `sides: 2`). */
const LACQUER_RAL: Array<[string, string, string]> = [
  ['9010', 'Pure white', 'F7F9EF'], ['9016', 'Traffic white', 'F7FBF5'], ['9003', 'Signal white', 'F4F8F4'], ['9001', 'Cream', 'EFEBDC'],
  ['1013', 'Oyster white', 'E3D9C6'], ['1015', 'Light ivory', 'E6D2B5'], ['1001', 'Beige', 'D0B084'], ['1019', 'Grey beige', 'A48F7A'],
  ['7044', 'Silk grey', 'BDBDB2'], ['7035', 'Light grey', 'CBD0CC'], ['7030', 'Stone grey', '939388'], ['7039', 'Quartz grey', '6B695F'],
  ['7022', 'Umbra grey', '4B4D46'], ['7016', 'Anthracite grey', '373F43'], ['7021', 'Black grey', '2E3234'], ['7024', 'Graphite grey', '474A50'],
  ['9005', 'Jet black', '0A0A0D'], ['6021', 'Pale green', '86A47C'], ['6011', 'Reseda green', '68825B'], ['5014', 'Pigeon blue', '6C7C98'],
  ['5011', 'Steel blue', '232C3F'], ['3012', 'Beige red', 'CB8D73'], ['3004', 'Purple red', '701F29'], ['8017', 'Chocolate brown', '44322D'],
];

// ═════════════════════════════════════════ KALICILIK (IndexedDB) ═════════════════════════════════════════
/* Veritabanı adı / sürümü Cloud.LIB_DBS'te; ad firmaya özeldir, her yazma / silme buluta da gider → firma klasörü / kutuphane / malzeme / … */
const DB_V = LIB_DBS.malzeme.version, SEED_V = 2;
let dbp: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  return (dbp ??= new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const r = indexedDB.open(libDbName('malzeme'), DB_V);
      r.onupgradeneeded = () => { for (const s of ['lib', 'imgs']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => { console.warn('[YAGO] materials: IndexedDB unavailable', r.error); resolve(null); };
    } catch (e) { console.warn('[YAGO] materials: IndexedDB unavailable', e); resolve(null); }
  }));
}
async function idbGet<T>(store: 'lib' | 'imgs', id: string): Promise<T | null> {
  const d = await db(); if (!d) return null;
  return new Promise(r => { const q = d.transaction(store, 'readonly').objectStore(store).get(id); q.onsuccess = () => r((q.result as T) ?? null); q.onerror = () => r(null); });
}
async function idbPut(store: 'lib' | 'imgs', v: unknown): Promise<void> {
  const d = await db(); if (!d) return;
  await new Promise<void>(r => { const t = d.transaction(store, 'readwrite'); t.objectStore(store).put(v); t.oncomplete = () => r(); t.onerror = () => r(); });
  cloudLib.put('malzeme', store, v);
}
async function idbDel(store: 'lib' | 'imgs', id: string): Promise<void> {
  const d = await db(); if (!d) return;
  await new Promise<void>(r => { const t = d.transaction(store, 'readwrite'); t.objectStore(store).delete(id); t.oncomplete = () => r(); t.onerror = () => r(); });
  cloudLib.del('malzeme', store, id);
}
interface LibRec { id: 'library'; v?: number; groups?: MatGroup[]; cats: MatCategory[]; mats: YMat[]; types?: string[]; seeded?: string[]; /** silinen hazır levhalar */ gone?: string[] }
/** Bugüne dek sunulmuş hazır kimlikler (başlık + malzeme) — kullanıcının sildiği hazır öğe yükseltmede geri gelmez. */
let seededIds: string[] = [];
let saveT: ReturnType<typeof setTimeout> | null = null;
function saveSoon(): void {
  if (!get().loaded) return;
  if (saveT) clearTimeout(saveT);
  saveT = setTimeout(() => {
    saveT = null;
    const s = get();
    void idbPut('lib', { id: 'library', v: SEED_V, groups: s.groups, cats: s.cats, mats: s.mats.filter(m => BOARDS.get(m.id) !== m), types: s.types, seeded: seededIds, ...(goneIds.size ? { gone: [...goneIds] } : {}) });
  }, 400);
}
let loading: Promise<void> | null = null;
/** Kütüphaneyi yükler (ilk kez: hazır kütüphane; eski kayıt: yükseltilir). Panel ilk açıldığında ya da ilk atamada çağrılır. */
export function loadMaterials(): Promise<void> {
  return (loading ??= cloudLib.quiet(async () => {
    const [rec, boards] = await Promise.all([idbGet<LibRec>('lib', 'library'), readBoards()]);
    goneIds = new Set(rec?.gone ?? []);
    if (rec && Array.isArray(rec.mats) && Array.isArray(rec.cats)) {
      const { lib, changed } = upgrade(rec), added = addBoards(lib, boards);
      set({ ...lib, loaded: true });
      if (changed || added) saveSoon();
    } else {
      const s = seedLibrary();
      seededIds = s.seeded;
      const lib = { groups: s.groups, cats: s.cats, mats: s.mats };
      addBoards(lib, boards);
      set({ ...lib, types: [...DEFAULT_TYPES], loaded: true });
      saveSoon();
    }
  }));
}
const normalize = (m: YMat): YMat => ({
  ...m, type: m.type || 'Board', surface: m.surface === 'image' ? 'image' : 'color', color: m.color || '#ffffff', rot: ([0, 90, 180, 270].includes(m.rot) ? m.rot : 0) as Rot,
  along: m.along > 0 ? m.along : 1000, across: m.across > 0 ? m.across : 1000, grain: m.grain === 'matters' ? 'matters' : 'free',
  finish: Number.isFinite(m.finish) ? Math.min(1, Math.max(0, m.finish)) : 0.85, metal: !!m.metal, opacity: Number.isFinite(m.opacity) ? Math.min(1, Math.max(0.05, m.opacity)) : 1,
});
/** İlk sürümün (v1) hazır malzemeleri → o zamanki başlıkları. */
const V1_CAT: Record<string, string> = {
  'seed-white': 'c-melamine', 'seed-cashmere': 'c-melamine', 'seed-anthracite': 'c-melamine', 'seed-oak': 'c-melamine', 'seed-elm': 'c-melamine', 'seed-walnut': 'c-melamine',
  'seed-gloss-white': 'c-lacquer', 'seed-sage': 'c-lacquer', 'seed-navy': 'c-lacquer', 'seed-black': 'c-lacquer', 'seed-oak-veneer': 'c-veneer', 'seed-walnut-veneer': 'c-veneer',
  'seed-plaster': 'c-wall', 'seed-warm-grey': 'c-wall', 'seed-concrete': 'c-wall', 'seed-planks': 'c-floor', 'seed-stone-tile': 'c-floor', 'seed-carrara': 'c-stone',
  'seed-marquina': 'c-stone', 'seed-steel': 'c-metal', 'seed-black-steel': 'c-metal', 'seed-brass': 'c-metal', 'seed-clear-glass': 'c-glass', 'seed-smoked-glass': 'c-glass',
};
const V1_SEEDED = ['c-melamine', 'c-lacquer', 'c-veneer', 'c-wall', 'c-floor', 'c-stone', 'c-metal', 'c-glass', ...Object.keys(V1_CAT)];
/** Grubu olmayan (eski / kullanıcı) başlık: adından üst başlık. */
function guessGroup(name: string, gs: MatGroup[]): string {
  const n = name.toLowerCase(), h = (...k: string[]) => k.some(x => n.includes(x));
  const g = h('glass', 'mirror') ? 'g-glass' : h('metal', 'steel', 'alumin', 'brass', 'copper', 'chrome', 'iron') ? 'g-metal'
    : h('lacquer', 'melamine', 'veneer', 'wood', 'board', 'panel', 'laminate', 'oak', 'walnut') ? 'g-panels' : 'g-space';
  return gs.some(x => x.id === g) ? g : sortedGroups(gs)[0].id;
}
/** KÜTÜPHANE YÜKSELTMESİ: üst başlıklar kurulur, başlıklar gruba bağlanır, hazır kütüphanenin yeni başlık / malzemeleri eklenir. v1'den gelende
 *  eski hazır malzemeler (kullanıcı taşımadıysa) yeni başlıklarına geçer, adı değişmemiş eski başlıklar yeni adını alır, boşalan "Stone" kalkar. */
function upgrade(rec: LibRec): { lib: Pick<MatState, 'groups' | 'cats' | 'mats' | 'types'>; changed: boolean } {
  const seed = seedLibrary(), had = new Set(rec.seeded ?? V1_SEEDED), v1 = (rec.v ?? 1) < 2;
  let changed = v1 || !rec.groups?.length;
  const groups = rec.groups?.length ? rec.groups : seed.groups.map(g => ({ ...g }));
  let cats = rec.cats.map(c => ({ ...c })), mats = rec.mats.map(normalize);
  if (v1) {
    const ren: Record<string, [string, string]> = { 'c-lacquer': ['Lacquer', 'Single-sided lacquer'], 'c-metal': ['Metal', 'Steel'], 'c-glass': ['Glass', 'Clear glass'] };
    cats = cats.map(c => (ren[c.id] && c.name === ren[c.id][0] ? { ...c, name: ren[c.id][1] } : c));
    const to = new Map(seed.mats.map(m => [m.id, m.cat]));
    mats = mats.map(m => { const t = to.get(m.id); return t && V1_CAT[m.id] === m.cat && t !== m.cat ? { ...m, cat: t } : m; });
    mats = mats.map(m => (m.cat === 'c-lacquer' && m.type === 'Lacquer' && !m.sides ? { ...m, sides: 1 as const } : m));
  }
  for (const c of seed.cats) if (!had.has(c.id) && !cats.some(x => x.id === c.id)) { cats.push({ ...c }); changed = true; }
  for (const m of seed.mats) if (!had.has(m.id) && !mats.some(x => x.id === m.id) && cats.some(c => c.id === m.cat)) { mats.push(m); changed = true; }
  const before = cats.length;
  cats = cats.filter(c => !(c.id === 'c-stone' && c.name === 'Stone' && !mats.some(m => m.cat === c.id)));
  if (cats.length !== before) changed = true;
  const gids = new Set(groups.map(g => g.id));
  if (cats.some(c => !c.group || !gids.has(c.group))) {
    changed = true;
    cats = cats.map(c => (c.group && gids.has(c.group) ? c : { ...c, group: gids.has(SEED_CATS[c.id]?.group ?? '') ? SEED_CATS[c.id].group : guessGroup(c.name, groups) }));
  }
  if (changed) {
    // sıra: grup grup; hazır başlıklar kendi sırasında, kullanıcınınkiler arkasında (eski sırasıyla)
    const seedOrder = Object.keys(SEED_CATS), go = new Map(sortedGroups(groups).map((g, i) => [g.id, i]));
    const k = (c: MatCategory) => (go.get(c.group!) ?? 99) * 10000 + (seedOrder.includes(c.id) ? seedOrder.indexOf(c.id) : 1000 + c.order);
    cats = cats.sort((a, b) => k(a) - k(b)).map((c, i) => ({ ...c, order: i + 1 }));
  }
  seededIds = [...new Set([...had, ...seed.seeded])];
  const types = [...new Set([...(rec.types?.length ? rec.types : []), ...DEFAULT_TYPES])];
  if (types.length !== (rec.types?.length ?? 0)) changed = true;
  return { lib: { groups, cats, mats, types }, changed };
}

// ═════════════════════════════════════════ HAZIR KÜTÜPHANE ═════════════════════════════════════════
/* Paneller (lake tek / çift yüz · melamin · kaplama) · Cam (şeffaf · renkli · buzlu · desenli · ayna) · Mekan (zemin · duvar · tezgah · duvar
   seramiği · yer seramiği · kumaş & deri) · Metal (çelik · alüminyum · pirinç & bakır · siyah & boyalı · ham & patina).
   Düz renkler ve kodla üretilen desenler hemen hazır; ambientCG / Poly Haven satırları ÇEVRİMİÇİ BAĞLI (ilk kullanımda iner). ambientCG satırı:
   kimlik · CDN anahtarı · ad · gerçek genişlik (cm, 0 = başlığın varsayılanı) · önizleme gelene dek ton. Kimlik + anahtar public/ambientcg.json'dan. */
type AcgRow = [string, string, string, number, string];
const ACG_SEED: Record<string, AcgRow[]> = {
  'c-melamine': [
    ['Wood048', 'OZqjXdJD', 'Light Plain Wood 048', 80, '#d9c4aa'],
    ['Wood050', 'eakbMEiB', 'Light Plain Wood 050', 80, '#d9c4aa'],
    ['Wood047', 'Km94niGz', 'Light Plain Wood 047', 80, '#d9c4aa'],
    ['Wood049', 'sJ2V5ZlI', 'Furniture Grain 049', 80, '#c9ab86'],
    ['Wood066', 'rcTJ0iNR', 'Brown Smooth Wood 066', 40, '#c9ab86'],
    ['Wood068', 'EFRWlHyr', 'Beige Smooth Wood 068', 40, '#d9c4aa'],
    ['Wood093', '1Tr6HgVS', 'Matte Polished Wood 093', 80, '#c9ab86'],
    ['Wood095', 'nuMFLYaB', 'Beige Clean Wood 095', 0, '#d9c4aa'],
    ['Wood097', '5FlfE91A', 'Smooth Wood 097', 0, '#c9ab86'],
    ['Wood058', 'VOtqJ3DH', 'Fine Smooth Wood 058', 40, '#c9ab86'],
  ],
  'c-veneer': [
    ['Wood051', 'V8GxOuBK', 'Espresso Veneer 051', 80, '#472f1f'],
    ['Wood092', 'rsQP24AV', 'Warm Fine Veneer 092', 80, '#8e5f3e'],
    ['Wood052', 'dOunkeLj', 'Orange Plain Veneer 052', 80, '#8e5f3e'],
    ['Wood026', 'FTV3HLhs', 'Brown Fine Veneer 026', 0, '#8e5f3e'],
    ['Wood027', '6zi4tfPW', 'Dark Fine Veneer 027', 0, '#472f1f'],
    ['Wood030', 'BGZfd1ka', 'Warm Brown Veneer 030', 0, '#8e5f3e'],
    ['Wood021', 'KYEwC5mG', 'Clean Fine Veneer 021', 0, '#8e5f3e'],
    ['Wood067', 'fVZMvFDa', 'Dark Smooth Veneer 067', 40, '#472f1f'],
    ['Wood028', 'e7OoazXR', 'Black Brown Veneer 028', 0, '#2b2b2c'],
  ],
  'c-floor': [
    ['WoodFloor051', 'jClsRFWK', 'Brown Plank Floor 051', 180, '#a37c56'],
    ['WoodFloor043', '2xbnOC1a', 'Parquet Planks 043', 130, '#a37c56'],
    ['WoodFloor040', 'VETFv53l', 'Parquet Planks 040', 190, '#a37c56'],
    ['WoodFloor041', '5b24lHmJ', 'Parquet Planks 041', 190, '#a37c56'],
    ['WoodFloor039', 'Yp2xwJog', 'Parquet Planks 039', 190, '#a37c56'],
    ['WoodFloor034', 'XsgISpbn', 'Herringbone 034', 190, '#a37c56'],
    ['WoodFloor036', '8MIygSqB', 'Herringbone 036', 190, '#a37c56'],
    ['WoodFloor044', '0mZ9I7Rb', 'Parquet Planks 044', 130, '#a37c56'],
    ['WoodFloor052', 'OqpnlKvL', 'Parquet 052', 180, '#a37c56'],
    ['WoodFloor054', 'v9Pw0FaZ', 'Parquet 054', 160, '#a37c56'],
    ['WoodFloor046', 'mxGeUvP8', 'Dark Smooth Floor 046', 130, '#513e2b'],
    ['WoodFloor048', 'Zn0wJ472', 'Dark Smooth Floor 048', 130, '#513e2b'],
    ['WoodFloor057', 'FH90CQ2Y', 'Wide Parquet 057', 320, '#a37c56'],
    ['WoodFloor064', '1GwVfS7g', 'Dark Clean Floor 064', 0, '#513e2b'],
    ['WoodFloor070', '6JCoHfNw', 'Beige Clean Floor 070', 0, '#bea388'],
    ['Planks021', 'yegAs7bi', 'Raw Planks 021', 140, '#a37c56'],
  ],
  'c-wall': [
    ['Plaster001', 'SLyYfa9J', 'Clean Plaster 001', 0, '#d6d1c9'],
    ['Plaster002', 'Kzg7l8CO', 'Rough Plaster 002', 0, '#d6d1c9'],
    ['Plaster004', 'IlBEv2YA', 'White Plaster 004', 0, '#e9e7e2'],
    ['PaintedPlaster017', 'kZF8yCTI', 'Painted White Plaster 017', 0, '#e9e7e2'],
    ['Concrete034', 'jUQtDlJO', 'Light Plaster 034', 110, '#e2ded9'],
    ['Concrete046', '9IwbLMmX', 'Plain Grey Concrete 046', 240, '#d6d1c9'],
    ['Concrete030', 'e17iVOy5', 'Smooth Concrete 030', 0, '#d6d1c9'],
    ['Concrete016', 'OhRyufDx', 'Light Smooth Concrete 016', 0, '#e2ded9'],
    ['Concrete017', 'zFbMsHQP', 'Dark Smooth Concrete 017', 0, '#6b6864'],
    ['Concrete045', 'NeEzQjRD', 'Industrial Pattern 045', 200, '#d6d1c9'],
  ],
  'c-counter': [
    ['Marble012', 'uZys50mU', 'Grey Glossy Marble 012', 0, '#cdc7be'],
    ['Marble016', '7ZKE2x3V', 'Black Marble 016', 0, '#2b2b2c'],
    ['Marble021', 'ieK3XGU2', 'Bright White Marble 021', 0, '#e9e7e2'],
    ['Marble014', 'Xqn3wdfc', 'Beige Marble 014', 0, '#dcd7d1'],
    ['Marble020', 'KY76XiPe', 'Beige Polished Marble 020', 0, '#dcd7d1'],
    ['Marble006', 'NrAwvB2j', 'Dark Grey Marble 006', 0, '#2b2b2c'],
    ['Marble009', 'ivcTsBhx', 'Dark Green Marble 009', 0, '#2b2b2c'],
    ['Travertine001', 'olPgXfq4', 'Travertine 001', 120, '#dcd7d1'],
    ['Travertine009', 'pNQneZJD', 'Light Travertine 009', 120, '#dcd7d1'],
    ['Onyx015', 'XPjFVKUs', 'Polished Onyx 015', 0, '#cdc7be'],
    ['Onyx003', '3BWx7fly', 'Banded Onyx 003', 0, '#dcd7d1'],
    ['Wood090A', 'KQ1ml0q6', 'Birch Worktop 090A', 140, '#dcd7d1'],
  ],
  'c-walltile': [
    ['Tiles107', 'g2v4Tz5w', 'White Tiles 107', 100, '#e9e7e2'],
    ['Tiles105', 'mG1vyDBd', 'White Tiles 105', 100, '#e9e7e2'],
    ['Tiles108', 'sOVEgvz3', 'Black Tiles 108', 100, '#2b2b2c'],
    ['Tiles133A', 'fkNFKDw0', 'Kitchen Tiles 133A', 0, '#e3e1dc'],
    ['Tiles136A', '8PO5VDzo', 'Offset Kitchen Tiles 136A', 0, '#e3e1dc'],
    ['Tiles135A', 'CgUFJnG3', 'Dark Blue Tiles 135A', 0, '#71706e'],
    ['Tiles132A', 'QbRa4EKn', 'Pool Blue Tiles 132A', 0, '#e3e1dc'],
    ['Tiles036', 'qUVo067m', 'Bright Bathroom Tiles 036', 0, '#e9e7e2'],
    ['Tiles032', 'vNrdEzKu', 'Green Bathroom Tiles 032', 0, '#71706e'],
    ['Tiles071', 'BWKaewvg', 'Hexagon Mosaic 071', 45, '#e3e1dc'],
    ['Tiles129B', 'XMbl97hA', 'Penny Round 129B', 0, '#e3e1dc'],
    ['Tiles101', 'NV0CKHje', 'Painted Pattern Tiles 101', 100, '#e3e1dc'],
    ['Tiles131', '9KtoD3wM', 'Intricate Mosaic 131', 150, '#e3e1dc'],
  ],
  'c-floortile': [
    ['Tiles143', 'EvFni1Zs', 'Limestone Tiles 143', 200, '#dfdad2'],
    ['Tiles141', 'yu3Lvt1G', 'Beige Bathroom Floor 141', 200, '#dfdad2'],
    ['Tiles139', 'ruj6DWvc', 'Checkered Classic 139', 200, '#dfdad2'],
    ['Tiles144', 'V9236rkX', 'Golden Beige Tiles 144', 200, '#dfdad2'],
    ['Tiles142', 'Pid5U3kL', 'Cream Tiles 142', 200, '#dfdad2'],
    ['Tiles074', 'IbpcsdCS', 'Marble Floor Tiles 074', 210, '#d2cbc0'],
    ['Tiles075', 'R1m9wF3e', 'Marble Floor Tiles 075', 135, '#d2cbc0'],
    ['Tiles078', '7BKeNYA8', 'Marble Floor Tiles 078', 0, '#d2cbc0'],
    ['Tiles002', 'E8z2GJK3', 'Stone Floor Tiles 002', 0, '#d2cbc0'],
    ['Tiles040', 'clNIBUoY', 'Terrazzo 040', 0, '#d2cbc0'],
    ['Tiles043', 'C06KoljA', 'Grey Terrazzo 043', 0, '#d2cbc0'],
    ['Tiles052', 'TXOrjbiJ', 'Black Square Tiles 052', 0, '#2b2b2c'],
    ['Tiles138', 'Fy5a7pTm', 'Black Stone Tiles 138', 0, '#2b2b2c'],
    ['Tiles093', 'kMpjbqFo', 'Dark Random Tiles 093', 245, '#2b2b2c'],
  ],
  'c-fabric': [
    ['Fabric036', 'conBCXhd', 'Woven Fabric 036', 0, '#a49f96'],
    ['Fabric039', 'Ij2n5uHb', 'Woven Fabric 039', 0, '#a49f96'],
    ['Fabric040', '5X9MDU3j', 'Woven Fabric 040', 0, '#a49f96'],
    ['Fabric030', 'Pu23GKtr', 'Grey Cloth 030', 0, '#a49f96'],
    ['Fabric031', 'e5QVaRFO', 'Grey Weave 031', 0, '#a49f96'],
    ['Fabric019', 'w6BnNVMD', 'White Weave 019', 0, '#e9e7e2'],
    ['Fabric034', 'fxWY3Srb', 'Grey Felt 034', 0, '#e9e7e2'],
    ['Carpet016', 'dnZavRoU', 'Beige Carpet 016', 170, '#bfbbb5'],
    ['Carpet014', 'h9MzfPJU', 'White Woven Carpet 014', 0, '#e9e7e2'],
    ['Leather037', '4mWfZc5P', 'Dark Brown Leather 037', 0, '#524f4b'],
    ['Leather026', 'Mz5Jbq7X', 'Black Leather 026', 0, '#2b2b2c'],
    ['Leather039', 'SsD43VcL', 'Light Leather 039', 0, '#e9e7e2'],
    ['Leather035D', 'LFjn6qPZ', 'Beige Leather 035D', 30, '#e9e7e2'],
    ['Leather029', 'DvnFMhZg', 'Light Brown Leather 029', 45, '#bfbbb5'],
    ['Leather033A', 'c482aiAX', 'Brown Leather 033A', 30, '#a49f96'],
  ],
  'c-metal': [
    ['Metal009', 'YvADakOS', 'Brushed Steel 009', 0, '#b9bcbf'],
    ['Metal011', 'LREPzVwv', 'Brushed Steel 011', 0, '#b9bcbf'],
    ['Metal012', 'Bwzi0dmn', 'Brushed Steel 012', 0, '#b9bcbf'],
    ['Metal038', '27fAeJTu', 'Scratched Steel 038', 0, '#b9bcbf'],
    ['Metal032', '3bfDWlSa', 'Grey Smooth Metal 032', 0, '#b9bcbf'],
    ['Metal036', 'pcFAbk0Y', 'Grey Smooth Metal 036', 0, '#b9bcbf'],
    ['Metal049A', 'Pma453Y2', 'Clean Silver 049A', 0, '#b9bcbf'],
  ],
  'c-alu': [
    ['Metal050A', 'qpDLl6hA', 'Clean Aluminium 050A', 0, '#c6c8ca'],
    ['Metal050C', '3gyaAZFe', 'Scratched Aluminium 050C', 0, '#c6c8ca'],
    ['Metal051A', 'IRF1BAdO', 'Brushed Aluminium 051A', 0, '#c6c8ca'],
  ],
  'c-brass': [
    ['Metal034', 'Kn28jRDr', 'Smooth Gold 034', 0, '#c09a4e'],
    ['Metal048A', 'd04oPVs7', 'Clean Gold 048A', 0, '#c09a4e'],
    ['Metal042A', '7EMhGofw', 'Decorative Gold 042A', 0, '#c09a4e'],
    ['Metal007', 'y67bckUG', 'Hammered Gold 007', 0, '#c09a4e'],
    ['Metal057A', 'is8D6u7Y', 'Clean Copper 057A', 0, '#b4714c'],
    ['Metal035', 'Hg2bnjQr', 'Copper 035', 0, '#b4714c'],
    ['Metal058A', 'j3tkwZRY', 'Smudged Copper 058A', 0, '#b4714c'],
  ],
  'c-blackmetal': [
    ['Metal046A', 'iETd6QjZ', 'Clean Black Metal 046A', 0, '#2b2b2c'],
    ['Metal027', 'p0GZtgiM', 'Painted Black 027', 0, '#2b2b2c'],
    ['Metal028', 'XEQAzi5I', 'Painted Black 028', 0, '#2b2b2c'],
    ['Metal029', 'qGg3CeOj', 'Painted Black 029', 0, '#2b2b2c'],
    ['Metal063', '8lUe7gV6', 'Aged Dark Metal 063', 0, '#2b2b2c'],
  ],
  'c-rawmetal': [
    ['Metal055A', 'ADgPOyYL', 'Iron 055A', 0, '#6b5848'],
    ['Metal041A', 'cU1j4pql', 'Clean Iron 041A', 0, '#6b5848'],
    ['Metal052A', 'sRdbSfMl', 'Smooth Iron 052A', 0, '#6b5848'],
    ['Metal053B', 'kCtdHFjg', 'Rusty Iron 053B', 0, '#7a4a2e'],
    ['Metal064', 'kPpCsfxt', 'Rusted Metal 064', 0, '#7a4a2e'],
    ['MetalPlates013', '2SPlCeab', 'Corten Plates 013', 160, '#7a4a2e'],
    ['Metal058C', 'PYmGDcAb', 'Copper Patina 058C', 0, '#b4714c'],
    ['DiamondPlate009', 'uckpaj1K', 'Diamond Plate 009', 0, '#6b5848'],
    ['MetalPlates006', 'RzVulJpA', 'Decorative Plates 006', 0, '#6b5848'],
  ],

};
/** Poly Haven satırı: kimlik · ad · gerçek ölçü (mm) · ton (api.polyhaven.com'dan doğrulandı, 20 Ara 2026). */
const PH_SEED: Record<string, Array<[string, string, number, string]>> = {
  'c-veneer': [['plywood', 'Plywood', 500, '#c8a77c']],
  'c-floor': [['laminate_floor_02', 'Laminate Floor 02', 1700, '#9a7553']],
  'c-wall': [['brick_wall_003', 'Brick Wall 003', 4000, '#b59a7d'], ['brick_wall_001', 'Brick Wall 001', 3000, '#8f5a45'], ['red_brick_03', 'Red Brick 03', 1000, '#8a4e3c'],
    ['yellow_brick', 'Yellow Brick', 2000, '#b79a68'], ['white_sandstone_bricks_03', 'White Sandstone Bricks 03', 2000, '#d6cdbd']],
};
function seedLibrary(): { groups: MatGroup[]; cats: MatCategory[]; mats: YMat[]; seeded: string[] } {
  const groups = SEED_GROUPS.map(([id, name], i): MatGroup => ({ id, name, order: i + 1 }));
  const cats = Object.entries(SEED_CATS).map(([id, c], i): MatCategory => ({ id, name: c.name, group: c.group, order: i + 1 }));
  let t = 0;
  const M = (id: string, name: string, cat: string, p: Partial<YMat>): YMat => {
    const d = SEED_CATS[cat].d;
    return { id: `seed-${id}`, name, cat, type: d.type, surface: 'color', color: '#ffffff', rot: 0, along: d.along, across: d.along, grain: 'free', finish: d.finish,
      metal: d.metal, opacity: d.opacity ?? 1, createdAt: ++t, ...(d.sides ? { sides: d.sides } : {}), ...p };
  };
  const C = (id: string, name: string, cat: string, color: string, p: Partial<YMat> = {}) => M(id, name, cat, { color, ...p });
  const P = (id: string, name: string, cat: string, proc: ProcSpec, along: number, across: number, p: Partial<YMat> = {}) =>
    M(id, name, cat, { surface: 'image', proc, along, across, grain: SEED_CATS[cat].d.grain, ...p });
  const wood = (a: string, b: string, seed: number): ProcSpec => ({ k: 'wood', a, b, seed });
  const mats: YMat[] = [];
  const net = (cat: string) => {
    const d = SEED_CATS[cat].d;
    for (const [id, key, name, cm, tone] of ACG_SEED[cat] ?? []) {
      const leather = id.startsWith('Leather'), brushed = name.includes('Brushed'), mm = cm * 10;
      mats.push(M(`acg-${id}`, name, cat, {
        color: tone, net: { src: 'acg', id, key, ...(mm ? { dims: [mm, mm] as [number, number] } : {}) }, ...(mm ? { along: mm, across: mm } : {}),
        grain: brushed ? 'matters' : d.grain, ...(leather ? { type: 'Leather', finish: 0.6, along: mm || 600, across: mm || 600 } : {}),
      }));
    }
    for (const [id, name, mm, tone] of PH_SEED[cat] ?? []) mats.push(M(`ph-${id}`, name, cat, { color: tone, net: { src: 'ph', id, dims: [mm, mm] }, along: mm, across: mm, grain: d.grain }));
  };
  // PANELLER
  for (const [cat, s] of [['c-lacquer', 1], ['c-lacquer2', 2]] as const)
    for (const [code, name, hex] of LACQUER_RAL) mats.push(C(`ral${s}-${code}`, `RAL ${code} ${name}`, cat, `#${hex.toLowerCase()}`, { src: 'RAL Classic', srcId: code }));
  mats.push(
    C('white', 'Pure White', 'c-melamine', '#f4f3ef'), C('cashmere', 'Cashmere', 'c-melamine', '#d8cdbf', { finish: 0.75 }), C('light-grey', 'Light Grey', 'c-melamine', '#c9cac6'),
    C('sand', 'Sand', 'c-melamine', '#cdbfa8'), C('stone-grey', 'Stone Grey', 'c-melamine', '#8d8b86'), C('anthracite', 'Anthracite', 'c-melamine', '#3d4044'),
    C('black-board', 'Black', 'c-melamine', '#28282a'),
    P('oak', 'Natural Oak', 'c-melamine', wood('#d2b38c', '#a8885f', 11), 1400, 700), P('elm', 'Elm', 'c-melamine', wood('#bfa080', '#8c6b4e', 23), 1400, 700),
    P('walnut', 'Walnut', 'c-melamine', wood('#80563a', '#4b2f1e', 37), 1400, 700, { finish: 0.65 }),
  );
  net('c-melamine');
  mats.push(P('oak-veneer', 'Oak Veneer', 'c-veneer', wood('#d6b48c', '#ab855c', 51), 1800, 600), P('walnut-veneer', 'American Walnut', 'c-veneer', wood('#6e472f', '#3d2618', 67), 1800, 600, { finish: 0.5 }));
  net('c-veneer');
  // CAM
  mats.push(
    C('clear-glass', 'Clear Glass', 'c-glass', '#dbe7ec'), C('extra-clear', 'Extra Clear Glass', 'c-glass', '#eef4f5', { opacity: 0.22 }),
    C('smoked-glass', 'Smoked Grey', 'c-tinted', '#59606a'), C('bronze-glass', 'Bronze', 'c-tinted', '#8a6a4a'), C('dark-glass', 'Dark Grey', 'c-tinted', '#34383c', { opacity: 0.72 }),
    C('blue-glass', 'Blue Tint', 'c-tinted', '#7f97a6', { opacity: 0.45 }),
    C('satin-white', 'Satin White', 'c-frosted', '#eef1f1'), C('satin-grey', 'Satin Grey', 'c-frosted', '#9ea3a6'), C('satin-bronze', 'Satin Bronze', 'c-frosted', '#a5896a'),
    P('fluted-clear', 'Fluted Clear', 'c-patterned', { k: 'fluted', a: '#eef3f4', b: '#b9c9cf', seed: 1 }, 1000, 200),
    P('fluted-grey', 'Fluted Grey', 'c-patterned', { k: 'fluted', a: '#9aa1a6', b: '#5d656b', seed: 2 }, 1000, 200, { opacity: 0.65 }),
    P('fluted-bronze', 'Fluted Bronze', 'c-patterned', { k: 'fluted', a: '#b49473', b: '#7c6046', seed: 3 }, 1000, 200, { opacity: 0.65 }),
    C('mirror-silver', 'Silver Mirror', 'c-mirror', '#e3e6e8', { finish: 0.02 }), C('mirror-bronze', 'Bronze Mirror', 'c-mirror', '#b79a7a', { finish: 0.02 }),
    C('mirror-grey', 'Grey Mirror', 'c-mirror', '#6f7478', { finish: 0.02 }),
  );
  // MEKAN
  mats.push(P('planks', 'Light Oak Planks', 'c-floor', { k: 'planks', a: '#d4b48b', b: '#a9845b', seed: 77 }, 2400, 1200));
  net('c-floor');
  mats.push(
    C('plaster', 'White Plaster', 'c-wall', '#ece7de', { finish: 0.95, type: 'Paint' }), C('off-white', 'Off White', 'c-wall', '#f1ede4', { finish: 0.95, type: 'Paint' }), C('warm-grey', 'Warm Grey', 'c-wall', '#c8c0b5', { finish: 0.95, type: 'Paint' }),
    C('greige', 'Greige', 'c-wall', '#bfb5a6', { finish: 0.95, type: 'Paint' }), C('sage-wall', 'Sage', 'c-wall', '#a9b29a', { finish: 0.95, type: 'Paint' }), C('clay', 'Clay', 'c-wall', '#c49a7d', { finish: 0.95, type: 'Paint' }),
    C('charcoal', 'Charcoal', 'c-wall', '#4a4a48', { finish: 0.95, type: 'Paint' }),
    P('concrete', 'Concrete', 'c-wall', { k: 'concrete', a: '#bdb8b1', b: '#8f8a84', seed: 5 }, 1600, 1600),
  );
  net('c-wall');
  mats.push(
    C('quartz-white', 'White Quartz', 'c-counter', '#f2f0ec'), C('quartz-grey', 'Concrete Grey Quartz', 'c-counter', '#9c9a96', { finish: 0.3 }),
    C('quartz-black', 'Black Quartz', 'c-counter', '#232325'),
    P('carrara', 'Carrara Marble', 'c-counter', { k: 'marble', a: '#efedea', b: '#8e8f93', seed: 3 }, 1600, 1600, { finish: 0.15 }),
    P('marquina', 'Nero Marquina', 'c-counter', { k: 'marble', a: '#1f1f21', b: '#d9d7d2', seed: 8 }, 1600, 1600, { finish: 0.12 }),
  );
  net('c-counter');
  net('c-walltile');
  mats.push(P('stone-tile', 'Grey Stone Tile', 'c-floortile', { k: 'tile', a: '#b9b5ae', b: '#8d8881', seed: 9 }, 1800, 1800, { finish: 0.55 }));
  net('c-floortile');
  net('c-fabric');
  // METAL
  mats.push(
    P('steel', 'Brushed Steel', 'c-metal', { k: 'brushed', a: '#c9ccd0', b: '#9ea3a9', seed: 4 }, 600, 600, { grain: 'matters' }),
    C('stainless', 'Satin Stainless', 'c-metal', '#c4c8cc', { finish: 0.3 }), C('chrome', 'Polished Chrome', 'c-metal', '#dfe3e6', { finish: 0.05 }),
  );
  net('c-metal');
  mats.push(
    C('anod-natural', 'Anodised Natural', 'c-alu', '#c9cbcc'), C('anod-champagne', 'Anodised Champagne', 'c-alu', '#c8b48f'), C('anod-bronze', 'Anodised Bronze', 'c-alu', '#6e5a45'),
    C('anod-black', 'Anodised Black', 'c-alu', '#2b2b2d'),
  );
  net('c-alu');
  mats.push(C('brass', 'Brass', 'c-brass', '#b8924a'), C('brushed-brass', 'Brushed Brass', 'c-brass', '#b59a5a', { finish: 0.42 }), C('copper', 'Copper', 'c-brass', '#b87350'));
  net('c-brass');
  mats.push(
    C('black-steel', 'Black Steel', 'c-blackmetal', '#2b2c2e', { finish: 0.45 }),
    C('powder-white', 'Powder Coat White', 'c-blackmetal', '#efeeea', { metal: false }), C('powder-anthracite', 'Powder Coat Anthracite', 'c-blackmetal', '#3b3f42', { metal: false }),
  );
  net('c-blackmetal');
  net('c-rawmetal');
  return { groups, cats, mats, seeded: [...cats.map(c => c.id), ...mats.map(m => m.id)] };
}

// ═════════════════════════════════════════ HAZIR LEVHALAR (public/boards) ═════════════════════════════════════════
/* Goker (30 Ara 2026): "bu klasördeki malzemeleri json'daki kategorisine göre bizim programda bir kategori açıp görselleriyle ekle."
   Dosyadaki 9 kategori (Egger · Kastamonu Entegre · Yıldız Entegre parlak / mat · AGT · Orma · Gizir matte / polyac · RAL) Panels altında birer başlık.
   · boards.json: `cats` [kimlik, ad] + satırlar "kimlik|ad|başlık no|#renk ya da @doku|bitiş|B(oard) / L(acquer)[|dönüş|along|across|desen önemli]".
     Düz renkli levhanın görseli yok (yalnız renk); dokular tek tek webp, ilk kullanımda iner.
   · Kütüphane kaydına YALNIZ kullanıcının değiştirdiği levha yazılır (değişmeyen = BOARDS'taki nesnenin kendisi) → kayıt ve bulut eşitlemesi
     büyümez; silinenler `gone` listesinde durur, geri gelmez.
   · Toplar önceden çizilmiş (b<sayfa>.webp, 8 × 5 top): ilk sayfa her başlığın ilk 4 topu (kapalı başlığın minikleri), sonrası başlık başına 40'ar.
     Bir başlık açılınca yüzlerce doku indirilip çizilmez; levhanın görünüşü değiştirilirse topu ötekiler gibi canlı çizilir. */
const FILE_IMG = 'file:', BOARD_CAT = 'c-b-', BOARD_DIR = 'boards/';
export const BALL = { cell: 220, cols: 8, n: 40, first: 4 };
/** Kimlik → hazır levha (dosyadaki hâli). */
const BOARDS = new Map<string, YMat>();
/** Kimlik → topun sayfası ve sayfadaki sırası. */
export const BALL_AT = new Map<string, { page: string; i: number }>();
let goneIds = new Set<string>();
async function readBoards(): Promise<MatCategory[]> {
  try {
    const r = await hazirFetch(`${BOARD_DIR}boards.json`); if (!r.ok) throw new Error(String(r.status));
    const j = (await r.json()) as { cats: Array<[string, string]>; rows: string[] }, nth = j.cats.map(() => 0);
    j.rows.forEach((row, t) => {
      const [slug, name, c, skin, fin, ty, rot, along, across, g] = row.split('|'), ci = +c, id = `bd-${slug}`, k = nth[ci]++;
      const tex = skin[0] === '@', finish = +fin;
      BOARDS.set(id, {
        id, name, cat: j.cats[ci][0], type: ty === 'L' ? 'Lacquer' : 'Board', surface: tex ? 'image' : 'color', color: tex ? '#ffffff' : skin, rot: (tex ? +rot : 0) as Rot,
        along: tex ? +along : 1000, across: tex ? +across : 1000, grain: tex && g === '1' ? 'matters' : 'free', finish, metal: false, opacity: 1, createdAt: t + 1,
        // parlak levhanın yüzü düzdür: desen baskıdır, kabartma yok
        ...(tex ? { img: `${FILE_IMG}${skin.slice(1)}`, relief: finish < 0.3 ? 0 : 0.3 } : {}),
      });
      BALL_AT.set(id, k < BALL.first ? { page: '0', i: ci * BALL.first + k } : { page: `${ci + 1}-${Math.floor((k - BALL.first) / BALL.n)}`, i: (k - BALL.first) % BALL.n });
    });
    return j.cats.map(([id, name], i) => ({ id, name, order: i }));
  } catch (e) { console.warn('[YAGO] materials: board catalogue unavailable', e); return []; }
}
/** Hazır levhaları kütüphaneye katar: ilk kez gelen başlıklar Panels'in sonuna; silinmiş ya da kullanıcının değiştirdiği (kayıttaki) levha eklenmez. */
function addBoards(lib: Pick<MatState, 'groups' | 'cats' | 'mats'>, bc: MatCategory[]): boolean {
  const had = new Set(seededIds), gid = lib.groups.some(g => g.id === 'g-panels') ? 'g-panels' : sortedGroups(lib.groups)[0].id;
  const fresh = bc.filter(c => !had.has(c.id) && !lib.cats.some(x => x.id === c.id)).map(c => ({ ...c, group: gid }));
  if (fresh.length) {
    const list = [...lib.cats].sort((a, b) => a.order - b.order), last = list.map(c => groupOf(c, lib.groups)).lastIndexOf(gid);
    list.splice(last < 0 ? list.length : last + 1, 0, ...fresh);
    lib.cats = list.map((c, i) => ({ ...c, order: i + 1 }));
    seededIds = [...seededIds, ...fresh.map(c => c.id)];
  }
  const cats = new Set(lib.cats.map(c => c.id)), own = new Set(lib.mats.map(m => m.id));
  lib.mats = [...lib.mats, ...[...BOARDS.values()].filter(m => cats.has(m.cat) && !own.has(m.id) && !goneIds.has(m.id))];
  return fresh.length > 0;
}
/** Sayfa → topu beklenen levhalar. Sayfa inince hepsi birden kesilir; canlı çizim sırasını (thumbQ) beklemez. */
const ballWait = new Map<string, Set<string>>();
/** Hazır levhanın topu önceden çizilmiş sayfadan gelir → true. Görünüşü değiştirilmişse ya da sayfa yoksa false (canlı çizilir). */
function boardBall(m: YMat, sig: string): boolean {
  const at = BALL_AT.get(m.id), b = BOARDS.get(m.id);
  if (!at || !b || (b !== m && thumbSig(b) !== sig)) return false;
  THUMBS.set(m.id, { sig, url: null });
  const w = ballWait.get(at.page);
  if (w) { w.add(m.id); return true; }
  ballWait.set(at.page, new Set([m.id]));
  cutBalls(at.page);
  return true;
}
/** Sayfalar birlikte iner, SIRAYLA açılır (açılmış sayfa ~9 MB: aramada onlarcası birden bellekte durmasın). */
let ballTurn: Promise<void> = Promise.resolve();
function cutBalls(page: string): void {
  const file = readyBlob(`${BOARD_DIR}b${page}.webp`).catch(() => null);
  ballTurn = ballTurn.then(async () => cutPage(page, await file)).catch(e => console.warn('[YAGO] materials: board previews failed', e));
}
async function cutPage(page: string, file: Blob | null): Promise<void> {
  const bmp = file && (await createImageBitmap(file).catch(() => null));
  const ids = ballWait.get(page) ?? []; ballWait.delete(page);
  const S = BALL.cell, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!;
  for (const id of ids) {
    const at = BALL_AT.get(id), t = THUMBS.get(id);
    if (!bmp || !at) { BALL_AT.delete(id); THUMBS.delete(id); continue; }   // sayfa yok → sonraki çizimde canlı
    if (!t || t.url) continue;
    g.clearRect(0, 0, S, S);
    g.drawImage(bmp, (at.i % BALL.cols) * S, Math.floor(at.i / BALL.cols) * S, S, S, 0, 0, S, S);
    t.url = c.toDataURL('image/webp', 0.9);
  }
  bmp?.close();
  set({ thumbVer: get().thumbVer + 1 });
}

// ═════════════════════════════════════════ ÜRETİLEN DOKULAR ═════════════════════════════════════════
/* Periyodik değer gürültüsü (karo sınırında dikişsiz): kafes koordinatları periyoda göre sarılır. */
function h2(x: number, y: number, s: number): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 974634281)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967295;
}
const mod = (a: number, p: number) => ((a % p) + p) % p;
function vn(x: number, y: number, px: number, py: number, s: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const x0 = mod(ix, px), x1 = mod(ix + 1, px), y0 = mod(iy, py), y1 = mod(iy + 1, py);
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = h2(x0, y0, s), b = h2(x1, y0, s), c = h2(x0, y1, s), d = h2(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(u: number, v: number, fx: number, fy: number, oct: number, s: number): number {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < oct; o++) { sum += amp * vn(u * fx, v * fy, fx, fy, s + o * 17); norm += amp; amp *= 0.5; fx *= 2; fy *= 2; }
  return sum / norm;
}
const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rgbOf = (hex: string): [number, number, number] => { const c = new THREE.Color(hex); return [c.r * 255, c.g * 255, c.b * 255]; };
/** Ahşap: yıllık halkalar desen boyunca (X) akar, kıvrımlı; lif çizgileri ve gözenekler. u, v ∈ [0, 1) karo içinde. */
function woodAt(u: number, v: number, s: number, rings: number): number {
  const w1 = fbm(u, v, 2, 3, 3, s), w2 = fbm(u, v, 5, 2, 2, s + 5);
  const ring = v * rings + (w1 - 0.5) * 1.5 + (w2 - 0.5) * 0.45, t = ring - Math.floor(ring);
  const band = Math.pow(sstep(0, 0.42, t) * (1 - sstep(0.5, 1, t)), 1.5);
  const fiber = fbm(u, v, 4, 140, 3, s + 11), fine = vn(u * 24, v * 560, 24, 560, s + 29);
  const pore = fine < 0.13 ? (0.13 - fine) * 4.5 : 0;
  return Math.min(1, Math.max(0, 0.2 + 0.44 * band + 0.34 * (fiber - 0.5) + 0.2 * (w2 - 0.5) + pore * 0.5));
}
type Px = (u: number, v: number) => [number, number, number];
function procPixel(p: ProcSpec): Px {
  const A = rgbOf(p.a), B = rgbOf(p.b), s = p.seed;
  const mix = (k: number): [number, number, number] => [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k];
  switch (p.k) {
    case 'wood': return (u, v) => mix(woodAt(u, v, s, 13));
    case 'planks': return (u, v) => {
      // 6 tahta sırası, her sırada iki tahta (sıra başına kaydırma); tahta başına ton ve desen kayması; araları ince koyu derz.
      const rows = 6, r = Math.floor(v * rows), lv = v * rows - r, off = h2(r, 3, s), uu = mod(u + off, 1), b = Math.floor(uu * 2), lu = uu * 2 - b;
      const seed = s + r * 31 + b * 7, tone = (h2(r, b, s) - 0.5) * 0.22;
      let k = woodAt(mod(lu * 0.5 + h2(b, r, s + 1), 1), mod(lv / rows + h2(r, b, s + 2), 1), seed, 9) + tone;
      const seam = Math.min(lv, 1 - lv) * 200, end = Math.min(lu, 1 - lu) * 1200;
      if (seam < 1 || end < 1) k = 1.25;
      else if (seam < 2.4 || end < 2.4) k += 0.22;
      return mix(Math.min(1.3, Math.max(0, k)));
    };
    case 'marble': return (u, v) => {
      const w = fbm(u, v, 3, 3, 5, s), w2 = fbm(u, v, 6, 6, 4, s + 9);
      const vein = Math.pow(1 - Math.abs(Math.sin(Math.PI * (2 * u + 3 * v) + w * 9)), 22), fine = Math.pow(1 - Math.abs(Math.sin(Math.PI * (5 * u - 2 * v) + w2 * 12)), 40);
      const cloud = (fbm(u, v, 4, 4, 4, s + 3) - 0.5) * 0.18;
      return mix(Math.min(1, Math.max(0, vein * 0.85 + fine * 0.45 + cloud + 0.04)));
    };
    case 'concrete': return (u, v) => {
      const n = fbm(u, v, 6, 6, 5, s), pit = vn(u * 160, v * 160, 160, 160, s + 4);
      return mix(Math.min(1, Math.max(0, (n - 0.5) * 1.05 + 0.3 + (pit > 0.955 ? 0.32 : 0))));
    };
    case 'brushed': return (u, v) => {
      const n = fbm(u, v, 3, 420, 3, s), l = fbm(u, v, 2, 4, 2, s + 6);
      return mix(Math.min(1, Math.max(0, 0.35 + (n - 0.5) * 1.3 + (l - 0.5) * 0.5)));
    };
    case 'tile': return (u, v) => {
      // 3 × 3 karo, 3 mm derz (1800 mm karede ≈ %0,17)
      const g = 3, cu = u * g, cv = v * g, iu = Math.floor(cu), iv = Math.floor(cv), lu = cu - iu, lv = cv - iv, joint = Math.min(lu, 1 - lu, lv, 1 - lv);
      if (joint < 0.0028) return mix(1.05);
      const tone = (h2(iu, iv, s) - 0.5) * 0.25, sp = fbm(u, v, 24, 24, 3, s + iu * 3 + iv * 5);
      return mix(Math.min(1, Math.max(0, 0.3 + tone + (sp - 0.5) * 0.55 + (joint < 0.006 ? 0.1 : 0))));
    };
    case 'fluted': return (u, v) => {
      // Oluklu (fluted / reeded) cam: desen boyunca (X) akan 10 yuvarlak oluk; ölçü 1000 × 200 mm karede oluk ≈ 20 mm. Kabartma renkten türer.
      const f = v * 10 - Math.floor(v * 10), rib = Math.sin(Math.PI * f), n = fbm(u, v, 3, 2, 2, s);
      return mix(Math.min(1, Math.max(0, 0.08 + (1 - rib) * 0.78 + (n - 0.5) * 0.06)));
    };
  }
}
/** Üretilen dokuyu tuvale çizer. `slow` = satır dilimleri arasında ana iş parçacığına nefes aldırır (sahne dokusu); küçük resimde anında. */
async function drawProc(p: ProcSpec, W: number, H: number, slow: boolean): Promise<HTMLCanvasElement> {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!, img = g.createImageData(W, H), d = img.data, px = procPixel(p);
  let last = performance.now();
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const [r, gg, b] = px((x + 0.5) / W, v), i = (y * W + x) * 4;
      d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255;
    }
    if (slow && performance.now() - last > 12) { await new Promise(r => setTimeout(r, 0)); last = performance.now(); }
  }
  g.putImageData(img, 0, 0);
  return c;
}

// ═════════════════════════════════════════ ÇALIŞMA ZAMANI: DOKU · KÜÇÜK RESİM ═════════════════════════════════════════
const imgCache = new Map<string, HTMLCanvasElement>();
async function loadImg(id: string): Promise<HTMLCanvasElement | null> {
  const hit = imgCache.get(id); if (hit) return hit;
  // `file:` = programla gelen levha dokusu (public/boards), ötekiler kütüphanenin görüntü deposunda
  const blob = id.startsWith(FILE_IMG) ? await readyBlob(`${BOARD_DIR}${id.slice(FILE_IMG.length)}.webp`) : (await idbGet<{ blob: Blob }>('imgs', id))?.blob;
  if (!blob) return null;
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0); bmp.close?.();
  imgCache.set(id, c);
  return c;
}
/** Kaynağı sanal dönüşle çizer (desen X'e yatar); en uzun kenar ≤ max. */
function rotated(src: HTMLCanvasElement, rot: Rot, max: number): HTMLCanvasElement {
  const sw = src.width, sh = src.height, k = Math.min(1, max / Math.max(sw, sh)), w = Math.round(sw * k), h = Math.round(sh * k);
  const [W, H] = rot === 90 || rot === 270 ? [h, w] : [w, h];
  if (!rot && k === 1) return src;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.translate(W / 2, H / 2); g.rotate((rot * Math.PI) / 180); g.drawImage(src, -w / 2, -h / 2, w, h);
  return c;
}
/** Malzemenin doku kaynağının imzası (değişince doku yeniden kurulur). */
const texSig = (m: YMat) => (m.surface !== 'image' ? '' : m.img ? `i:${m.img}:${m.rot}` : m.proc ? `p:${JSON.stringify(m.proc)}:${m.rot}:${Math.round(m.along / m.across * 100)}` : '');
/* PBR HARİTALARI (Goker, 20 Ara 2026: "uygulanan dokuların derinlikleri de olsun — bump haritası ya da başka detaylar, en profesyonel nasılsa"):
   renk + NORMAL (kabartma / derinlik) + PÜRÜZLÜLÜK + AO (gölgelenme). İndirilen dokuda (Poly Haven / ambientCG) gerçek haritalar gelir; yalnız
   renk görüntüsü olan malzemede (yüklenen JPEG, üretilen desen) normal haritası renkten türetilir (parlaklık = yükseklik, Sobel). Bütün haritalar
   aynı sanal dönüşle çevrilir; normal haritasında dönüşle birlikte X / Y bileşenleri de döndürülür (yoksa ışık ters yönden vururmuş gibi olur).
   Kabartma şiddeti malzemede (Relief, 0 – 2). Dokular mm UV'li yüzeylerde tekrar = 1 / gerçek ölçü — bütün haritalarda aynı. */
export type PbrSet = { color: THREE.CanvasTexture | null; normal: THREE.CanvasTexture | null; rough: THREE.CanvasTexture | null; ao: THREE.CanvasTexture | null };
type PbrCanvas = { color: HTMLCanvasElement | null; normal: HTMLCanvasElement | null; rough: HTMLCanvasElement | null; ao: HTMLCanvasElement | null };
/** Kabartma şiddeti (varsayılan: gerçek normal haritası 1, renkten türetilen 0.5, düz renk 0). */
const PROC_RELIEF: Record<string, number> = { wood: 0.45, planks: 0.7, tile: 0.9, concrete: 0.6, brushed: 0.35, marble: 0.15, fluted: 0.9 };
export const reliefOf = (m: YMat): number => (m.surface !== 'image' ? 0 : m.relief ?? (m.maps?.normal ? 1 : m.proc ? PROC_RELIEF[m.proc.k] ?? 0.5 : 0.5));
const mapsSig = (m: YMat) => (m.surface !== 'image' ? '' : `${texSig(m)}|n:${m.maps?.normal ?? 'auto'}|r:${m.maps?.rough ?? ''}|a:${m.maps?.ao ?? ''}`);
type Rt = { sig: string; tex: PbrSet | null; canv: PbrCanvas | null; ready: Promise<void> };
const RT = new Map<string, Rt>();
function ensureRt(m: YMat): Rt | null {
  if (m.surface !== 'image') return null;
  const sig = mapsSig(m); if (!texSig(m)) return null;
  let r = RT.get(m.id);
  if (r && r.sig !== sig) { disposePbr(r.tex); RT.delete(m.id); r = undefined; }
  if (!r) {
    const nr: Rt = { sig, tex: null, canv: null, ready: Promise.resolve() };
    nr.ready = buildTex(m, nr);
    RT.set(m.id, nr);
    r = nr;
  }
  if (r.tex) for (const t of [r.tex.color, r.tex.normal, r.tex.rough, r.tex.ao]) t?.repeat.set(1 / Math.max(1, m.along), 1 / Math.max(1, m.across));
  return r;
}
const disposePbr = (t: PbrSet | null) => { if (t) for (const x of [t.color, t.normal, t.rough, t.ao]) x?.dispose(); };
/** Sahne dokusu (renk). Hazır değilse kurulmaya başlanır, null döner (hazır olunca texVer artar). */
export function matTexture(m: YMat | null): THREE.Texture | null { return (m && ensureRt(m)?.tex?.color) || null; }
/** Bütün haritalar (renk · normal · pürüzlülük · AO). */
export function matMaps(m: YMat | null): PbrSet | null { return (m && ensureRt(m)?.tex) || null; }
/** Normal haritasını döndürür: görüntü saat yönünde 90° dönünce (x, y) → (y, −x). */
function rotatedNormal(src: HTMLCanvasElement, rot: Rot, max: number): HTMLCanvasElement {
  const c = rotated(src, rot, max);
  if (!rot) return c;
  const out = c === src ? (() => { const k = document.createElement('canvas'); k.width = c.width; k.height = c.height; k.getContext('2d')!.drawImage(c, 0, 0); return k; })() : c;
  const g = out.getContext('2d', { willReadFrequently: true })!, img = g.getImageData(0, 0, out.width, out.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const x = d[i] - 127.5, y = d[i + 1] - 127.5;
    const [nx, ny] = rot === 90 ? [y, -x] : rot === 180 ? [-x, -y] : [-y, x];
    d[i] = nx + 127.5; d[i + 1] = ny + 127.5;
  }
  g.putImageData(img, 0, 0);
  return out;
}
/** Renkten normal haritası (parlaklık = yükseklik; karo sınırında sarar → dikişsiz). */
function normalFromColor(src: HTMLCanvasElement, max = 1024, strength = 3): HTMLCanvasElement {
  const k = Math.min(1, max / Math.max(src.width, src.height)), W = Math.max(8, Math.round(src.width * k)), H = Math.max(8, Math.round(src.height * k));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(src, 0, 0, W, H);
  const img = g.getImageData(0, 0, W, H), d = img.data, L = new Float32Array(W * H);
  for (let i = 0, j = 0; j < L.length; i += 4, j++) L[j] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
  const at = (x: number, y: number) => L[((y + H) % H) * W + ((x + W) % W)];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    let nx = -dx * strength, ny = dy * strength, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * W + x) * 4;
    d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
async function buildTex(m: YMat, r: Rt): Promise<void> {
  try {
    let c: HTMLCanvasElement | null = null;
    if (m.img) { const src = await loadImg(m.img); if (src) c = rotated(src, m.rot, 2048); }
    else if (m.proc) {
      const ratio = m.along / m.across, W = ratio >= 1 ? 1024 : Math.round(1024 * ratio), H = ratio >= 1 ? Math.round(1024 / ratio) : 1024;
      c = await drawProc(m.proc, Math.max(64, W), Math.max(64, H), true);
    }
    if (RT.get(m.id) !== r || !c) return;
    const load = async (id: string | undefined, normal = false) => { if (!id) return null; const src = await loadImg(id); return src ? (normal ? rotatedNormal(src, m.rot, 1024) : rotated(src, m.rot, 1024)) : null; };
    const [nm, rough, ao] = await Promise.all([load(m.maps?.normal, true), load(m.maps?.rough), load(m.maps?.ao)]);
    const normal = nm ?? normalFromColor(c);
    if (RT.get(m.id) !== r) return;
    const mk = (cv: HTMLCanvasElement | null, srgb = false) => {
      if (!cv) return null;
      const t = new THREE.CanvasTexture(cv);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.repeat.set(1 / Math.max(1, m.along), 1 / Math.max(1, m.across));
      return t;
    };
    r.canv = { color: c, normal, rough, ao };
    r.tex = { color: mk(c, true), normal: mk(normal), rough: mk(rough), ao: mk(ao) };
    set({ texVer: get().texVer + 1 });
    kickFrames();
  } catch (e) { console.warn('[YAGO] materials: texture failed', e); }
}
/** Ayar değişince: doku kaynağı değiştiyse yeniden kurulur; küçük resim yenilenir; sahne kopyaları güncellenir. */
function refreshRuntime(m: YMat): void {
  const r = RT.get(m.id);
  if (r && r.sig !== mapsSig(m)) ensureRt(m);
  for (const [k, x] of SKINS) if (k.startsWith(`${m.id}|`)) syncSkin(x, m);
  const rt = RTW.get(m.id); if (rt) syncRt(rt, m);
  set({ texVer: get().texVer + 1 });
  kickFrames(400);
}
function dropRuntime(id: string): void {
  const r = RT.get(id); disposePbr(r?.tex ?? null); RT.delete(id);
  for (const [k, x] of SKINS) if (k.startsWith(`${id}|`)) { x.dispose(); SKINS.delete(k); }
  RTW.get(id)?.dispose(); RTW.delete(id);
  THUMBS.delete(id); FLATS.delete(id);
}

// ── küçük resim: bir levha örneği (yuvarlatılmış kenarlı, 3/4 üstten), stüdyo ortamında — parlaklık / metal / cam görünür ──
const THUMBS = new Map<string, { sig: string; url: string | null }>();
const thumbSig = (m: YMat) => `${mapsSig(m)}|${m.color}|${m.finish}|${m.metal}|${m.opacity}|${m.along}|${m.across}|${m.surface}|${reliefOf(m)}`;
const thumbQ: string[] = [];
let thumbBusy = false;
/** Malzemenin küçük resmi (data URL); yoksa sıraya girer — hazır olunca thumbVer artar. */
export function matThumb(m: YMat): string | null {
  const sig = thumbSig(m), hit = THUMBS.get(m.id);
  if (hit && hit.sig === sig) return hit.url;
  if (boardBall(m, sig)) return hit?.url ?? null;
  if (!thumbQ.includes(m.id)) thumbQ.push(m.id);
  if (!thumbBusy) { thumbBusy = true; requestAnimationFrame(() => void runThumbs()); }
  return hit?.url ?? null;
}
let thumbEnv: { r: THREE.WebGLRenderer; env: THREE.Texture } | null = null;
async function runThumbs(): Promise<void> {
  try {
    while (thumbQ.length) {
      // fırça / ayarı açık malzemenin topu sıranın önüne geçer (kodla üretilen dokular sırayı birkaç saniye meşgul edebilir)
      const s = get(), pi = thumbQ.findIndex(x => x === s.brush || x === s.selId);
      const id = pi > 0 ? thumbQ.splice(pi, 1)[0] : thumbQ.shift()!, m = s.mats.find(x => x.id === id);
      if (!m) continue;
      const sig = thumbSig(m);
      if (THUMBS.get(id)?.sig === sig) continue;
      const url = await renderThumb(m);
      THUMBS.set(id, { sig, url });
      set({ thumbVer: get().thumbVer + 1 });
      await new Promise(r => setTimeout(r, 0));
    }
  } finally { thumbBusy = false; }
}
const TW = 300, TH = 300;
async function thumbCanvas(m: YMat): Promise<HTMLCanvasElement | null> {
  if (m.surface !== 'image') return null;
  if (m.img) { const src = await loadImg(m.img); return src ? rotated(src, m.rot, 384) : null; }
  if (m.proc) { const ratio = m.along / m.across; return drawProc(m.proc, ratio >= 1 ? 256 : Math.round(256 * ratio), ratio >= 1 ? Math.round(256 / ratio) : 256, false); }
  return null;
}
async function renderThumb(m: YMat): Promise<string | null> {
  const r = getSharedPreviewRenderer(); if (!r) return null;
  if (!thumbEnv || thumbEnv.r !== r) {
    const pm = new THREE.PMREMGenerator(r);
    thumbEnv = { r, env: pm.fromScene(new RoomEnvironment(), 0.04).texture };
    pm.dispose();
  }
  // Küçük resim sahnenin haritalarının KÜÇÜK kopyalarıyla çizilir (önizleme bağlamına 1K–2K dokular yüklenmez).
  const rt = ensureRt(m);
  if (rt) await rt.ready;
  const cv = rt?.canv;
  const scene = new THREE.Scene();
  scene.environment = thumbEnv.env;
  // KÜRE (malzeme topu): 1 birim = 600 mm çap. UV u çevre boyunca (≈ 1885 mm), v yarım çevre (≈ 942 mm) → desen X'te yatay akar.
  const geo = new THREE.SphereGeometry(0.5, 128, 96);
  const small = (c: HTMLCanvasElement | null | undefined, max: number, srgb: boolean) => {
    if (!c) return null;
    const k = Math.min(1, max / Math.max(c.width, c.height)), x = document.createElement('canvas');
    x.width = Math.max(4, Math.round(c.width * k)); x.height = Math.max(4, Math.round(c.height * k));
    x.getContext('2d')!.drawImage(c, 0, 0, x.width, x.height);
    const t = new THREE.CanvasTexture(x);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    t.repeat.set(1885 / Math.max(1, m.along), 942 / Math.max(1, m.across));
    return t;
  };
  const tex = small(cv?.color, 512, true), nrm = small(cv?.normal, 512, false), rgh = small(cv?.rough, 256, false), ao = small(cv?.ao, 256, false);
  const rel = reliefOf(m) * 1.6;   // küre küçük görünür: kabartma biraz abartılır, derinlik okunsun
  const mat = new THREE.MeshPhysicalMaterial({
    color: m.color, map: tex, roughness: rgh ? Math.min(1, m.finish * 1.5) : m.finish, roughnessMap: rgh, metalness: m.metal ? 1 : 0, envMapIntensity: m.metal ? 1.2 : 0.95,
    normalMap: nrm && rel > 0 ? nrm : null, normalScale: new THREE.Vector2(rel, rel), aoMap: ao, aoMapIntensity: 0.9,
    clearcoat: !m.metal && m.finish < 0.3 ? 0.6 : 0, clearcoatRoughness: m.finish,
    transparent: m.opacity < 1, opacity: m.opacity, side: THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.set(0.32, -0.7, 0.08);
  scene.add(mesh);
  const key = new THREE.DirectionalLight(0xffffff, 1.7); key.position.set(-1.6, 2.2, 2.0); scene.add(key);
  const rim = new THREE.DirectionalLight(0xfff1e0, 0.9); rim.position.set(2.0, 0.6, -1.4); scene.add(rim);
  scene.add(new THREE.AmbientLight(0xffffff, 0.18));
  const cam = new THREE.PerspectiveCamera(27, TW / TH, 0.1, 20);
  // Top kareyi ~%92 doldurur — çevrimiçi kütüphanelerin (Poly Haven / ambientCG) önizlemeleriyle aynı ölçek (Goker, 20 Ara 2026).
  cam.position.set(0, 0.06, 2.25); cam.lookAt(0, 0, 0);
  const prev = { tm: r.toneMapping, te: r.toneMappingExposure, pr: r.getPixelRatio() };
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  r.setPixelRatio(1); r.setSize(TW, TH, false);
  r.setClearColor(0x000000, 0); r.clear();
  r.render(scene, cam);
  const url = r.domElement.toDataURL('image/png');
  r.toneMapping = prev.tm; r.toneMappingExposure = prev.te; r.setPixelRatio(prev.pr);
  r.renderLists.dispose();
  geo.dispose(); mat.dispose(); for (const t of [tex, nrm, rgh, ao]) t?.dispose();
  return url;
}

// ── düz doku önizlemesi (ayar kartı): sanal dönüşü uygulanmış küçük kopya — desen her zaman yatay görünür ──
const FLATS = new Map<string, { sig: string; url: string | null }>();
export function matFlat(m: YMat): string | null {
  if (m.surface !== 'image') return null;
  const sig = texSig(m), hit = FLATS.get(m.id);
  if (hit && hit.sig === sig) return hit.url;
  FLATS.set(m.id, { sig, url: hit?.url ?? null });
  void thumbCanvas(m).then(c => {
    if (FLATS.get(m.id)?.sig !== sig) return;
    FLATS.set(m.id, { sig, url: c ? c.toDataURL('image/jpeg', 0.88) : null });
    set({ thumbVer: get().thumbVer + 1 });
  });
  return hit?.url ?? null;
}

// ── yüzey kopyaları (duvar / zemin / kapı-pencere parçası): şablon malzeme + bu malzemenin rengi / dokusu / bitişi ──
const SKINS = new Map<string, THREE.MeshStandardMaterial>();
/** Kopyayı malzemeye giydirir (renk / doku / bitiş / saydamlık). */
export function dressMat(x: THREE.MeshStandardMaterial, m: YMat): void { syncSkin(x, m); }
/** PBR haritalarını standart malzemeye yazar (harita var / yok değişince yeniden derlenir). Pürüzlülük haritası bitişle çarpılır. */
function applyPbr(x: THREE.MeshStandardMaterial, m: YMat, ao: boolean): void {
  const p = matMaps(m), rel = reliefOf(m);
  const want = { map: p?.color ?? null, normalMap: rel > 0 ? p?.normal ?? null : null, roughnessMap: p?.rough ?? null, aoMap: ao ? p?.ao ?? null : null };
  let dirty = false;
  for (const k of Object.keys(want) as Array<keyof typeof want>) if ((x[k] ?? null) !== want[k]) { if (!x[k] !== !want[k]) dirty = true; x[k] = want[k]; }
  if (dirty) x.needsUpdate = true;
  x.normalScale.set(rel, rel);
  x.roughness = want.roughnessMap ? Math.min(1, m.finish * 1.5) : m.finish;
}
function syncSkin(x: THREE.MeshStandardMaterial, m: YMat): void {
  applyPbr(x, m, false);
  x.color.set(m.color);
  x.metalness = m.metal ? 1 : 0;
  const tr = m.opacity < 1 || !!x.userData.baseTransparent;
  if (x.transparent !== tr) { x.transparent = tr; x.needsUpdate = true; }
  x.opacity = Math.min(m.opacity, x.userData.baseOpacity ?? 1);
  x.depthWrite = x.opacity >= 1;
}
/** Şablonun bu malzemeyle kopyası (önbellekli). `lit` = şablonun ışık ayarı (onBeforeCompile klonlanmaz). `tag` = vurgu türü (hover / sel). */
export function skinMat(template: THREE.MeshStandardMaterial, m: YMat, tag: string, lit?: (x: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const k = `${m.id}|${template.uuid}|${tag}`;
  let x = SKINS.get(k);
  if (!x) {
    const ud = template.userData; template.userData = {};   // clone userData'yı JSON'a çevirir: içindeki malzeme bağları bozulmasın
    x = template.clone(); template.userData = ud;
    if (lit) x = lit(x);
    x.normalMap = null; x.roughnessMap = null; x.aoMap = null;
    x.userData = { baseOpacity: template.opacity, baseTransparent: template.transparent && template.opacity < 1 };
    SKINS.set(k, x);
  }
  syncSkin(x, m);
  return x;
}

// ── panel: Realtime render eşi (Lambert → standart; bitiş / metal izde görünsün) ──
const RTW = new Map<string, THREE.MeshStandardMaterial>();
function syncRt(x: THREE.MeshStandardMaterial, m: YMat): void {
  applyPbr(x, m, true);
  x.color.set(m.color);
  x.metalness = m.metal ? 1 : 0;
  x.transparent = m.opacity < 1; x.opacity = m.opacity;
}
export function panelRtMat(m: YMat): THREE.MeshStandardMaterial {
  let x = RTW.get(m.id);
  if (!x) { x = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, vertexColors: true }); RTW.set(m.id, x); }
  syncRt(x, m);
  return x;
}

/** Dokulu panelde ham (bantsız) kenar: köşe rengi ham olan yerde doku örneklenmez → MDF / yonga kahvesi kalır (kenar bandı dili). */
export const RAW_EDGE_OBC = (sh: { fragmentShader: string }) => {
  sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
    sampledDiffuseColor = mix( sampledDiffuseColor, vec4( 1.0 ), step( vColor.r + vColor.g + vColor.b, 2.97 ) );
  #endif
  diffuseColor *= sampledDiffuseColor;
#endif`);
};
export const RAW_EDGE_KEY = 'yago-raw-edge-v1';
/** Malzemenin kendi derleme kancası (giriş animasyonunun gölgelendiricisi bunu zincirler, bitince geri koyar). */
export const OWN_OBC = new WeakMap<THREE.Material, { obc: (sh: { fragmentShader: string }) => void; key: string }>();
/** Panel malzemesi: dokuluysa ham kenar kancası takılır, değilse kaldırılır. */
export function setRawEdge(mat: THREE.Material, on: boolean): void {
  const had = OWN_OBC.has(mat);
  if (on === had) return;
  if (on) { OWN_OBC.set(mat, { obc: RAW_EDGE_OBC, key: RAW_EDGE_KEY }); mat.onBeforeCompile = RAW_EDGE_OBC as typeof mat.onBeforeCompile; mat.customProgramCacheKey = () => RAW_EDGE_KEY; }
  else { OWN_OBC.delete(mat); mat.onBeforeCompile = THREE.Material.prototype.onBeforeCompile; mat.customProgramCacheKey = THREE.Material.prototype.customProgramCacheKey; }
  mat.needsUpdate = true;
}
// ═════════════════════════════════════════ UV ═════════════════════════════════════════
const _uvSig = new WeakMap<THREE.BufferGeometry, string>();
/** Panel UV'si (mm): desen ekseni = panelin ok ekseni. Panel kimliğinden türeyen kaydırma → komşu paneller aynı deseni tekrarlamaz. */
export function ensurePanelUV(shape: Shape): void {
  const geo = shape.geometry as THREE.BufferGeometry | undefined; if (!geo) return;
  const fr = panelFrameOf(shape), ax = fr ? geoAxes(fr.geo) : null; if (!fr || !ax) return;
  const thin = ax.axes[0].i, pa = ax.axes.slice(1).map(a => a.i).sort((a, b) => a - b);
  const g = shape.parameters?.arrowRotated ? pa[1] : pa[0], o = pa[0] === g ? pa[1] : pa[0];
  const pos = fr.geo.getAttribute('position') as THREE.BufferAttribute;
  const sig = `${fr.geo.uuid}|${pos.count}|${g}${o}${thin}`;
  if (_uvSig.get(geo) === sig && geo.getAttribute('uv')) return;
  if (!fr.geo.getAttribute('normal')) fr.geo.computeVertexNormals();
  const nrm = fr.geo.getAttribute('normal') as THREE.BufferAttribute, mn = ax.bbox.min;
  const seed = [...String(shape.parameters?.virtualFaceId ?? shape.id)].reduce((n, ch) => (Math.imul(n, 31) + ch.charCodeAt(0)) | 0, 7);
  const offU = h2(seed, 1, 9) * 900, offV = h2(seed, 2, 9) * 600;
  const uv = new Float32Array(pos.count * 2), p = [0, 0, 0], n = [0, 0, 0], lo = [mn.x, mn.y, mn.z];
  for (let i = 0; i < pos.count; i++) {
    p[0] = pos.getX(i) - lo[0]; p[1] = pos.getY(i) - lo[1]; p[2] = pos.getZ(i) - lo[2];
    n[0] = Math.abs(nrm.getX(i)); n[1] = Math.abs(nrm.getY(i)); n[2] = Math.abs(nrm.getZ(i));
    const a = n[0] >= n[1] && n[0] >= n[2] ? 0 : n[1] >= n[2] ? 1 : 2;
    const [u, v] = a === thin ? [p[g], p[o]] : a === o ? [p[g], p[thin]] : [p[o], p[thin]];
    uv[i * 2] = u + offU; uv[i * 2 + 1] = v + offV;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  _uvSig.set(geo, sig);
}
/** Kutu izdüşümlü UV (mm) — UV'siz parçalar (kapı / pencere): baskın normal ekseni dışındaki iki eksen. Desen yatay eksende. */
export function ensureBoxUV(geo: THREE.BufferGeometry): void {
  if (geo.getAttribute('uv') && _uvSig.get(geo) === 'box') return;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute; if (!pos) return;
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute, uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i)), az = Math.abs(nrm.getZ(i)), x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const [u, v] = ax >= ay && ax >= az ? [y, z] : ay >= az ? [x, z] : [x, y];
    uv[i * 2] = u; uv[i * 2 + 1] = v;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  _uvSig.set(geo, 'box');
}

// ═════════════════════════════════════════ SAHNEDE HEDEF ═════════════════════════════════════════
/* Sahne vuruşu yardımcıları (malzeme boyama + kulp takma aynı kuralla arar). */
const shownChain = (o: THREE.Object3D | null) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
export function solidHit(o: THREE.Object3D): boolean {
  const a = o as THREE.Object3D & { isMesh?: boolean; isLine2?: boolean; isLineSegments2?: boolean; material?: THREE.Material | THREE.Material[] };
  if (!a.isMesh || a.isLine2 || a.isLineSegments2 || !shownChain(o)) return false;
  const one = Array.isArray(a.material) ? a.material[0] : a.material;
  if (!one || !one.visible || one.colorWrite === false || one.type === 'ShadowMaterial') return false;
  return !(one.transparent && one.opacity < 0.08);
}
/** Arkasındakini gerçekten örten katı mı (opak ve derinlik yazan). */
export function occludes(o: THREE.Object3D): boolean {
  const m = (o as THREE.Mesh).material, one = (Array.isArray(m) ? m[0] : m) as THREE.Material | undefined;
  return !!one && one.depthWrite !== false && !(one.transparent && one.opacity < 0.6);
}
export interface MatTarget { chain: MatChain; label: string; module: string | null; layer: string | null }
/** Işının vurduğu nesnenin zinciri. Mekân nesneleri zincirini `userData.matChain` / `matLabel` / `matModule` ile taşır; paneller adından bulunur. */
export function targetOf(obj: THREE.Object3D): MatTarget | null {
  const st = useAppStore.getState(), lname = (k: string | null) => (k ? st.accessoryLayers.find(l => `layer:${l.id}` === k)?.name ?? null : null);
  let o: THREE.Object3D | null = obj;
  while (o) {
    const ud = o.userData as Record<string, unknown>;
    if (Array.isArray(ud?.matChain)) {
      const c = ud.matChain as MatChain;
      return { chain: c, label: String(ud.matLabel ?? 'Object'), module: c[1] ? String(ud.matModule ?? 'Room') : null, layer: lname(c[2]) };
    }
    if (o.name?.startsWith('shape-')) {
      const sh = st.shapes.find(s => s.id === o!.name.slice(6)), vfId = sh?.parameters?.virtualFaceId as string | undefined;
      if (!sh || !vfId) return null;
      const vf = st.virtualFaces.find(f => f.id === vfId), body = st.shapes.find(s => s.id === vf?.shapeId);
      const c = panelChain(vfId, st);
      CHAINS.set(c[0], c);
      return { chain: c, label: vf?.description || 'Panel', module: c[1] ? String(body?.parameters?.name ?? 'Cabinet') : null, layer: lname(c[2]) };
    }
    o = o.parent;
  }
  return null;
}
