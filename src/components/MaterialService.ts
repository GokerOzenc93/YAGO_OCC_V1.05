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
   köşe rengi ham olan yerlerde doku örneklenmez (RAW_EDGE_OBC). */
import * as THREE from 'three';
import { create } from 'zustand';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { kickFrames, useAppStore, type Shape } from '../store';
import { geoAxes, getSharedPreviewRenderer, panelFrameOf } from './PanelSchematics';

// ═════════════════════════════════════════ TÜRLER ═════════════════════════════════════════
export type Grain = 'matters' | 'free';
export type Rot = 0 | 90 | 180 | 270;
export type ProcKind = 'wood' | 'planks' | 'marble' | 'concrete' | 'brushed' | 'tile';
/** Kodla üretilen doku: tür + iki ton + tohum. */
export interface ProcSpec { k: ProcKind; a: string; b: string; seed: number }
export interface MatCategory { id: string; name: string; order: number }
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
}
export const FINISHES: Array<{ key: string; label: string; v: number }> = [
  { key: 'matt', label: 'Matt', v: 0.85 }, { key: 'satin', label: 'Satin', v: 0.5 }, { key: 'gloss', label: 'Gloss', v: 0.2 }, { key: 'mirror', label: 'Mirror', v: 0.04 },
];
export const finishKey = (v: number) => FINISHES.reduce((b, f) => (Math.abs(f.v - v) < Math.abs(b.v - v) ? f : b), FINISHES[0]).key;
export const DEFAULT_TYPES = ['Board', 'Edge band', 'Veneer', 'Lacquer', 'Paint', 'Flooring', 'Stone', 'Metal', 'Glass', 'Fabric', 'Leather'];

// ═════════════════════════════════════════ DEPO ═════════════════════════════════════════
/** UYGULAMA KİPİ (Goker, 19 Ara 2026): Nesneye ata (tıklanan tek nesne) · Modülün katmanına ata (o dolabın / kapı-pencerenin o katmandaki bütün
 *  parçaları) · Katmana ata (sahnede o katmandaki her şey — tek seferde). */
export type MatMode = 'object' | 'module' | 'layer';
interface MatState {
  loaded: boolean;
  cats: MatCategory[]; mats: YMat[]; types: string[];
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
  loaded: false, cats: [], mats: [], types: [...DEFAULT_TYPES], assign: {}, brush: null, tool: null, mode: savedMode(), preview: null, openCat: null, selId: null, texVer: 0, thumbVer: 0,
}));
const get = useMats.getState, set = useMats.setState;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
export function setMatMode(m: MatMode): void { set({ mode: m, preview: null }); try { localStorage.setItem(MODE_KEY, m); } catch { /* özel kip */ } }

/** ZİNCİR: bir nesnenin anahtarları, öncelik sırasıyla [nesne, modül katmanı, katman] (katmanı yoksa null). İlk atanmış olan geçerli.
 *  Önizlemede yazılacak anahtar zincirde varsa fırçanın malzemesi görünür (silgide düz). */
export type MatChain = [string, string | null, string | null];
/** Çizilen nesnelerin zincirleri (katmana / modüle atarken o kapsamdaki nesne atamaları temizlenir → sonuç önizlemeyle aynı). */
const CHAINS = new Map<string, MatChain>();
function resolveChain(s: MatState, c: MatChain): YMat | null {
  const pv = s.preview;
  if (pv && (pv.keys.includes(c[0]) || (c[1] && pv.keys.includes(c[1])) || (c[2] && pv.keys.includes(c[2])))) return pv.id ? s.mats.find(m => m.id === pv.id) ?? null : null;
  for (const k of c) { const id = k ? s.assign[k] : undefined; const m = id ? s.mats.find(x => x.id === id) : undefined; if (m) return m; }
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
export const useMatFor = (key: string | null | undefined): YMat | null => useMatChain(key);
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
  for (const k of c) { const id = k ? s.assign[k] : undefined; const m = id ? s.mats.find(x => x.id === id) : undefined; if (m) return grainOfMat(m); }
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
export function setBrush(id: string | null): void { set({ brush: id, tool: id ? 'paint' : null, preview: null }); }
export function setMatTool(t: MatState['tool']): void { set({ tool: t, preview: null, ...(t === 'paint' && !get().brush ? { tool: null } : {}) }); }
export function selectMat(id: string | null): void {
  const m = id ? get().mats.find(x => x.id === id) : null;
  set({ selId: id, ...(m ? { openCat: m.cat, brush: id, tool: 'paint' } : {}), preview: null });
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
  const m: YMat = {
    id: uid('mat'), name: 'New material', cat, type: 'Board', surface: 'color', color: '#d9d2c7', rot: 0, along: 1000, across: 1000, grain: 'free',
    finish: 0.85, metal: false, opacity: 1, createdAt: Date.now(), ...base,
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
  if (m?.img && !get().mats.some(x => x.img === m.img)) void idbDel('imgs', m.img);
  for (const k of Object.values(m?.maps ?? {})) if (k && !get().mats.some(x => Object.values(x.maps ?? {}).includes(k))) void idbDel('imgs', k);
  kickFrames(400);
  saveSoon();
}
export function addCategory(name: string): MatCategory {
  const c: MatCategory = { id: uid('cat'), name: name.trim() || 'New category', order: Math.max(0, ...get().cats.map(x => x.order)) + 1 };
  set({ cats: [...get().cats, c], openCat: c.id });
  saveSoon();
  return c;
}
export function renameCategory(id: string, name: string): void {
  const n = name.trim(); if (!n) return;
  set({ cats: get().cats.map(c => (c.id === id ? { ...c, name: n } : c)) }); saveSoon();
}
/** Boş kategori silinir; doluysa malzemeleri ilk kalan kategoriye taşınır. */
export function deleteCategory(id: string): void {
  const s = get(), rest = s.cats.filter(c => c.id !== id);
  if (!rest.length) return;
  set({ cats: rest, mats: s.mats.map(m => (m.cat === id ? { ...m, cat: rest[0].id } : m)), openCat: s.openCat === id ? null : s.openCat });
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
/* Goker (19–20 Ara 2026): "Poly Haven kütüphanesini kur" → "Poly Haven gibi başka ne kullanabiliyorsam API yöntemiyle ekleyelim". Anahtarsız,
   herkese açık API'si olan iki CC0 kaynak: Poly Haven (api.polyhaven.com) ve ambientCG (ambientcg.com/api/v3). Katalog ve dosyalar YAGO'nun
   kendi tarayıcısından indirilir. Dokuya tık → 1K renk + normal + pürüzlülük + AO haritaları indirilir, gerçek ölçüsüyle seçilen kategoriye
   malzeme olur; desen yönü kendiliğinden X'e yatırılır. ambientCG haritaları tek ZIP'te gelir (tarayıcının DecompressionStream'i ile açılır —
   ek kütüphane yok). Ağ ya da CORS engelinde hata mesajı + kaynağın sayfası. */
export type NetSrc = 'ph' | 'acg';
export interface NetAsset { src: NetSrc; id: string; name: string; dims: [number, number] | null; thumb: string; cats: string[]; tags: string[]; downloads: number; zip?: string }
export const NET_SRC: Record<NetSrc, { label: string; page: (id: string) => string; home: string; cats: Array<{ k: string; label: string }> }> = {
  ph: {
    label: 'Poly Haven', page: id => `https://polyhaven.com/a/${id}`, home: 'https://polyhaven.com/textures',
    cats: [{ k: 'wood', label: 'Wood' }, { k: 'floor', label: 'Floor' }, { k: 'fabric', label: 'Fabric' }, { k: 'leather', label: 'Leather' }, { k: 'metal', label: 'Metal' },
      { k: 'tiles', label: 'Tiles' }, { k: 'plaster', label: 'Plaster' }, { k: 'concrete', label: 'Concrete' }, { k: 'brick', label: 'Brick' }],
  },
  acg: {
    label: 'ambientCG', page: id => `https://ambientcg.com/view?id=${id}`, home: 'https://ambientcg.com/list?type=material',
    cats: [{ k: 'wood', label: 'Wood' }, { k: 'floor', label: 'Floor' }, { k: 'fabric', label: 'Fabric' }, { k: 'leather', label: 'Leather' },
      { k: 'metal', label: 'Metal' }, { k: 'tiles', label: 'Tiles' }, { k: 'marble', label: 'Marble' }, { k: 'plaster', label: 'Plaster' }, { k: 'concrete', label: 'Concrete' }],
  },
};
const PH_API = 'https://api.polyhaven.com';
/* ambientCG: ambientcg.com (API ve /get indirme adresi) tarayıcıya CORS izni VERMİYOR ("MissingAllowOriginHeader" — Goker'in Chrome'unda
   20 Ara 2026'da denendi). StackBlitz'te Vite proxy de işe yaramaz: WebContainer'ın sunucu istekleri de tarayıcının fetch'inden geçer.
   İzin veren yalnız CDN'ler: küçük resimler acg-media…, ZIP'ler acg-download… (/get bunlara yönlendirir; klasör adı = <id>_<anahtar>).
   Bu yüzden katalog uygulamayla gelir: public/ambientcg.json (popüler sırada 311 doku, Chrome'da ambientCG sayfasından derlendi) — ızgara ve
   indirme ambientcg.com'a hiç gitmeden CDN'den çalışır. Satır: id | indirme anahtarı | YAGO çipleri | etiketler | gerçek genişlik (cm, 0 = yok). */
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
const netLists = new Map<string, Promise<NetAsset[]>>();
/** Kategorinin dokuları (en çok indirilen önce). Oturumda bir kez indirilir. */
export function netAssets(src: NetSrc, cat: string): Promise<NetAsset[]> {
  const key = `${src}:${cat}`;
  let p = netLists.get(key);
  if (!p) {
    p = src === 'ph' ? (async () => {
      const j = await getJson<Record<string, { name: string; dimensions?: number[]; thumbnail_url?: string; categories?: string[]; tags?: string[]; download_count?: number }>>(
        `${PH_API}/assets?t=textures&categories=${encodeURIComponent(cat)}`);
      return Object.entries(j).map(([id, a]): NetAsset => ({
        src, id, name: a.name, dims: a.dimensions?.[0] ? [a.dimensions[0], a.dimensions[1] || a.dimensions[0]] : null,
        thumb: a.thumbnail_url || `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=256&height=256`, cats: a.categories ?? [], tags: a.tags ?? [], downloads: a.download_count ?? 0,
      })).sort((a, b) => b.downloads - a.downloads);
    })() : (async () => (await acgCatalog()).flatMap((row, i): NetAsset[] => {
      const [id, key, chips, tags, w] = row.split('|');
      if (!id || !key || !chips.split(',').includes(cat)) return [];
      const cm = Number(w) || 0;
      return [{
        src, id, name: acgTitle(id), dims: cm > 0 ? [cm * 10, cm * 10] : null, cats: chips.split(','), tags: tags ? tags.split(',') : [], downloads: 10000 - i,
        thumb: `${ACG_MEDIA}${id}.png`, zip: `${ACG_DL}${id}_${key}/${id}_1K-JPG.zip`,
      }];
    }))();
    p.catch(() => netLists.delete(key));
    netLists.set(key, p);
  }
  return p;
}
/** Kaynak kategorisine göre YAGO kategorisi / tipi / bitişi / deseni. */
function netDefaults(a: NetAsset, cat: string): { catName: string; type: string; finish: number; metal: boolean; grain: Grain; along: number } {
  const has = (x: string) => a.cats.includes(x) || a.tags.includes(x);
  if ((cat === 'wood' && has('floor')) || (cat === 'floor' && has('wood')) || (cat === 'floor' && a.src === 'acg')) return { catName: 'Floor', type: 'Flooring', finish: 0.6, metal: false, grain: 'matters', along: 2000 };
  if (cat === 'wood') return has('veneer') || has('raw wood') ? { catName: 'Veneer', type: 'Veneer', finish: 0.55, metal: false, grain: 'matters', along: 1000 }
    : { catName: 'Wood', type: 'Board', finish: 0.6, metal: false, grain: 'matters', along: 1000 };
  if (cat === 'fabric') return { catName: 'Fabric', type: 'Fabric', finish: 0.95, metal: false, grain: 'free', along: 500 };
  if (cat === 'leather') return { catName: 'Fabric', type: 'Leather', finish: 0.6, metal: false, grain: 'free', along: 600 };
  if (cat === 'metal') return { catName: 'Metal', type: 'Metal', finish: 0.35, metal: true, grain: has('brushed') ? 'matters' : 'free', along: 1000 };
  if (cat === 'marble') return { catName: 'Stone', type: 'Stone', finish: 0.15, metal: false, grain: 'free', along: 1500 };
  if (cat === 'floor' || cat === 'tiles') return { catName: 'Floor', type: 'Flooring', finish: 0.55, metal: false, grain: 'free', along: 1500 };
  return { catName: 'Wall', type: 'Paint', finish: 0.9, metal: false, grain: 'free', along: 1500 };
}
/** İndirilmiş mi (kütüphanede bu kaynaktan malzeme var mı). */
export const netAdded = (a: Pick<NetAsset, 'src' | 'id'>, mats: YMat[] = get().mats): YMat | null =>
  mats.find(m => m.srcId === a.id && m.src === NET_SRC[a.src].label) ?? null;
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
/** Dokuyu indirip malzeme yapar. `catId` null = türüne göre otomatik (adıyla bulunur, yoksa oluşturulur). */
export async function netImport(a: NetAsset, cat: string, catId: string | null): Promise<YMat> {
  await loadMaterials();
  const hit = netAdded(a); if (hit) return hit;
  const f = await netFiles(a);
  const d = netDefaults(a, cat), dims: [number, number] = a.dims ?? [d.along, d.along];
  const target = catId && get().cats.some(c => c.id === catId) ? catId
    : get().cats.find(c => c.name.trim().toLowerCase() === d.catName.toLowerCase())?.id ?? addCategory(d.catName).id;
  if (!get().types.includes(d.type)) addType(d.type);
  const m = addMat(target, { name: a.name, type: d.type, finish: d.finish, metal: d.metal, grain: d.grain, src: NET_SRC[a.src].label, srcId: a.id, color: '#ffffff' });
  try {
    const [normal, rough, ao] = await Promise.all([f.normal && storeBlob(f.normal), f.rough && storeBlob(f.rough), f.ao && storeBlob(f.ao)]);
    const maps = { ...(normal ? { normal } : {}), ...(rough ? { rough } : {}), ...(ao ? { ao } : {}) };
    if (Object.keys(maps).length) patchMat(m.id, { maps, relief: normal ? 1 : undefined });
    await importImage(m.id, new File([f.color], `${a.id}.jpg`, { type: f.color.type || 'image/jpeg' }), { dims, grain: d.grain });
  } catch (e) { deleteMat(m.id); throw e; }
  return get().mats.find(x => x.id === m.id) ?? m;
}

// ═════════════════════════════════════════ LAKE RENK KARTELALARI (RAL) ═════════════════════════════════════════
/* Goker (20 Ara 2026): "piyasadaki renk kartelalarının lake renklerini — RAL ve RAL gibi kartelaları — Lacquer başlığı altına topla".
   public/colour-cards.json (ilk açılışta yüklenir):
   • RAL CLASSIC — 215 renk: kod | İngilizce ad | yaklaşık sRGB (Wikipedia "List of RAL colours"; 6031 / 6039 kamuflaj tonlarının değeri yok).
   • RAL DESIGN SYSTEM plus — 1825 renk: kod = ton (CIELab açısı) · açıklık (L*) · kroma → sRGB koddan HESAPLANIR (D65), ad yoktur.
   Ekran rengi yaklaşıktır; bağlayıcı renk RAL kartelasıdır. NCS / Pantone lisanslı veri ister — eklenmedi.
   Karteladan renge tık → Lacquer başlığına malzeme olur (ad "RAL 9010 Pure white · Matt", tip Lacquer, düz renk, seçilen bitiş) ve fırça olur;
   aynı kod + bitiş zaten varsa yalnız fırça olur. */
export type CardId = 'ral' | 'rald';
export interface CardColour { card: CardId; code: string; name: string; hex: string; group: string }
export const COLOUR_CARDS: Record<CardId, { label: string; short: string }> = { ral: { label: 'RAL Classic', short: 'Classic' }, rald: { label: 'RAL Design', short: 'Design' } };
const RAL_GROUPS = ['', 'Yellow & beige', 'Orange', 'Red', 'Violet', 'Blue', 'Green', 'Grey', 'Brown', 'White & black'];
/** RAL Design ton açısına göre aileler (kartelanın renk çemberi sırası). */
const ralDesignGroup = (h: number) => (h === 0 ? 'Neutral greys' : h <= 30 ? 'Reds' : h <= 60 ? 'Oranges' : h <= 95 ? 'Yellows' : h <= 140 ? 'Yellow greens'
  : h <= 190 ? 'Greens' : h <= 250 ? 'Blues' : h <= 300 ? 'Violets' : 'Pinks & purples');
let cardsP: Promise<Record<CardId, CardColour[]>> | null = null;
export function colourCards(): Promise<Record<CardId, CardColour[]>> {
  if (!cardsP) {
    cardsP = fetch(`${import.meta.env.BASE_URL}colour-cards.json`).then(async r => {
      if (!r.ok) throw new Error(`the colour card file is missing (${r.status})`);
      const j = (await r.json()) as { ral?: string[]; rald?: string[] };
      return {
        ral: (j.ral ?? []).map(row => { const [code, name, hex] = row.split('|'); return { card: 'ral' as const, code, name, hex: `#${hex}`, group: RAL_GROUPS[+code[0]] ?? 'Other' }; }),
        rald: (j.rald ?? []).map(row => { const [code, hex] = row.split('|'); return { card: 'rald' as const, code, name: '', hex: `#${hex}`, group: ralDesignGroup(+code.slice(0, 3)) }; }),
      };
    });
    cardsP.catch(() => { cardsP = null; });
  }
  return cardsP;
}
/** Lake başlığı: kimliği c-lacquer ya da adı "Lacquer" olan kategori. */
export const lacquerCat = (cats: MatCategory[] = get().cats): MatCategory | null =>
  cats.find(c => c.id === 'c-lacquer') ?? cats.find(c => c.name.trim().toLowerCase() === 'lacquer') ?? null;
const cardName = (c: CardColour, finish: number) =>
  `RAL ${c.code}${c.name ? ` ${c.name}` : ''} · ${FINISHES.find(f => f.key === finishKey(finish))?.label ?? ''}`.trim();
/** Bu kartela rengi + bitiş kütüphanede var mı. */
export const cardMat = (c: CardColour, finish: number, mats: YMat[] = get().mats): YMat | null =>
  mats.find(m => m.src === COLOUR_CARDS[c.card].label && m.srcId === c.code && finishKey(m.finish) === finishKey(finish)) ?? null;
/** Kartela rengini lake malzemesi yapar (yoksa) ve fırça yapar. */
export function applyCardColour(c: CardColour, finish: number): YMat {
  const have = cardMat(c, finish), prevSel = get().selId;
  if (have) { setBrush(have.id); return have; }
  const cat = lacquerCat() ?? addCategory('Lacquer');
  if (!get().types.includes('Lacquer')) addType('Lacquer');
  const m = addMat(cat.id, { name: cardName(c, finish), type: 'Lacquer', surface: 'color', color: c.hex.toLowerCase(), finish, metal: false, grain: 'free', src: COLOUR_CARDS[c.card].label, srcId: c.code });
  set({ selId: prevSel });   // ayar kartı açılmaz — tık = fırça (kutucuklarla aynı); ayarlar Edit ile
  setBrush(m.id);
  return m;
}

// ═════════════════════════════════════════ KALICILIK (IndexedDB) ═════════════════════════════════════════
const DB = 'yago-materials', DB_V = 1, SEED_V = 1;
let dbp: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  return (dbp ??= new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const r = indexedDB.open(DB, DB_V);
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
}
async function idbDel(store: 'lib' | 'imgs', id: string): Promise<void> {
  const d = await db(); if (!d) return;
  await new Promise<void>(r => { const t = d.transaction(store, 'readwrite'); t.objectStore(store).delete(id); t.oncomplete = () => r(); t.onerror = () => r(); });
}
let saveT: ReturnType<typeof setTimeout> | null = null;
function saveSoon(): void {
  if (!get().loaded) return;
  if (saveT) clearTimeout(saveT);
  saveT = setTimeout(() => { saveT = null; const s = get(); void idbPut('lib', { id: 'library', v: SEED_V, cats: s.cats, mats: s.mats, types: s.types }); }, 400);
}
let loading: Promise<void> | null = null;
/** Kütüphaneyi yükler (ilk kez: hazır kütüphane). Panel ilk açıldığında ya da ilk atamada çağrılır. */
export function loadMaterials(): Promise<void> {
  return (loading ??= (async () => {
    const rec = await idbGet<{ cats: MatCategory[]; mats: YMat[]; types?: string[] }>('lib', 'library');
    if (rec && Array.isArray(rec.mats) && Array.isArray(rec.cats)) {
      set({ cats: rec.cats, mats: rec.mats.map(normalize), types: rec.types?.length ? rec.types : [...DEFAULT_TYPES], loaded: true });
    } else {
      const { cats, mats } = seedLibrary();
      set({ cats, mats, types: [...DEFAULT_TYPES], loaded: true });
      saveSoon();
    }
  })());
}
const normalize = (m: YMat): YMat => ({
  ...m, type: m.type || 'Board', surface: m.surface === 'image' ? 'image' : 'color', color: m.color || '#ffffff', rot: ([0, 90, 180, 270].includes(m.rot) ? m.rot : 0) as Rot,
  along: m.along > 0 ? m.along : 1000, across: m.across > 0 ? m.across : 1000, grain: m.grain === 'matters' ? 'matters' : 'free',
  finish: Number.isFinite(m.finish) ? Math.min(1, Math.max(0, m.finish)) : 0.85, metal: !!m.metal, opacity: Number.isFinite(m.opacity) ? Math.min(1, Math.max(0.05, m.opacity)) : 1,
});

// ═════════════════════════════════════════ HAZIR KÜTÜPHANE ═════════════════════════════════════════
function seedLibrary(): { cats: MatCategory[]; mats: YMat[] } {
  const cat = (id: string, name: string, order: number): MatCategory => ({ id, name, order });
  const cats = [cat('c-melamine', 'Melamine', 1), cat('c-lacquer', 'Lacquer', 2), cat('c-veneer', 'Veneer', 3), cat('c-wall', 'Wall', 4), cat('c-floor', 'Floor', 5),
    cat('c-stone', 'Stone', 6), cat('c-metal', 'Metal', 7), cat('c-glass', 'Glass', 8)];
  let t = 0;
  const M = (id: string, name: string, c: string, type: string, p: Partial<YMat>): YMat => ({
    id: `seed-${id}`, name, cat: c, type, surface: 'color', color: '#ffffff', rot: 0, along: 1000, across: 1000, grain: 'free', finish: 0.85, metal: false, opacity: 1,
    createdAt: ++t, ...p,
  });
  const wood = (a: string, b: string, seed: number, along = 1400, across = 700): Partial<YMat> => ({ surface: 'image', proc: { k: 'wood', a, b, seed }, along, across, grain: 'matters' });
  const mats: YMat[] = [
    M('white', 'Pure White', 'c-melamine', 'Board', { color: '#f4f3ef', finish: 0.7 }),
    M('cashmere', 'Cashmere', 'c-melamine', 'Board', { color: '#d8cdbf', finish: 0.75 }),
    M('anthracite', 'Anthracite', 'c-melamine', 'Board', { color: '#3d4044', finish: 0.7 }),
    M('oak', 'Natural Oak', 'c-melamine', 'Board', { ...wood('#d2b38c', '#a8885f', 11), finish: 0.7 }),
    M('elm', 'Elm', 'c-melamine', 'Board', { ...wood('#bfa080', '#8c6b4e', 23), finish: 0.7 }),
    M('walnut', 'Walnut', 'c-melamine', 'Board', { ...wood('#80563a', '#4b2f1e', 37), finish: 0.65 }),
    M('gloss-white', 'Gloss White', 'c-lacquer', 'Lacquer', { color: '#f7f6f2', finish: 0.12 }),
    M('sage', 'Sage Matt', 'c-lacquer', 'Lacquer', { color: '#9aa48d', finish: 0.85 }),
    M('navy', 'Midnight Blue', 'c-lacquer', 'Lacquer', { color: '#2c3a4f', finish: 0.4 }),
    M('black', 'Matt Black', 'c-lacquer', 'Lacquer', { color: '#262626', finish: 0.85 }),
    M('oak-veneer', 'Oak Veneer', 'c-veneer', 'Veneer', { ...wood('#d6b48c', '#ab855c', 51, 1800, 600), finish: 0.55 }),
    M('walnut-veneer', 'American Walnut', 'c-veneer', 'Veneer', { ...wood('#6e472f', '#3d2618', 67, 1800, 600), finish: 0.5 }),
    M('plaster', 'White Plaster', 'c-wall', 'Paint', { color: '#ece7de', finish: 0.95 }),
    M('warm-grey', 'Warm Grey', 'c-wall', 'Paint', { color: '#c8c0b5', finish: 0.95 }),
    M('concrete', 'Concrete', 'c-wall', 'Paint', { surface: 'image', proc: { k: 'concrete', a: '#bdb8b1', b: '#8f8a84', seed: 5 }, along: 1600, across: 1600, finish: 0.9 }),
    M('planks', 'Light Oak Planks', 'c-floor', 'Flooring', { surface: 'image', proc: { k: 'planks', a: '#d4b48b', b: '#a9845b', seed: 77 }, along: 2400, across: 1200, grain: 'matters', finish: 0.6 }),
    M('stone-tile', 'Grey Stone Tile', 'c-floor', 'Flooring', { surface: 'image', proc: { k: 'tile', a: '#b9b5ae', b: '#8d8881', seed: 9 }, along: 1800, across: 1800, finish: 0.55 }),
    M('carrara', 'Carrara Marble', 'c-stone', 'Stone', { surface: 'image', proc: { k: 'marble', a: '#efedea', b: '#8e8f93', seed: 3 }, along: 1600, across: 1600, finish: 0.15 }),
    M('marquina', 'Nero Marquina', 'c-stone', 'Stone', { surface: 'image', proc: { k: 'marble', a: '#1f1f21', b: '#d9d7d2', seed: 8 }, along: 1600, across: 1600, finish: 0.12 }),
    M('steel', 'Brushed Steel', 'c-metal', 'Metal', { surface: 'image', proc: { k: 'brushed', a: '#c9ccd0', b: '#9ea3a9', seed: 4 }, along: 600, across: 600, grain: 'matters', finish: 0.35, metal: true }),
    M('black-steel', 'Black Steel', 'c-metal', 'Metal', { color: '#2b2c2e', finish: 0.45, metal: true }),
    M('brass', 'Brass', 'c-metal', 'Metal', { color: '#b8924a', finish: 0.3, metal: true }),
    M('clear-glass', 'Clear Glass', 'c-glass', 'Glass', { color: '#dbe7ec', finish: 0.03, opacity: 0.3 }),
    M('smoked-glass', 'Smoked Glass', 'c-glass', 'Glass', { color: '#59606a', finish: 0.03, opacity: 0.55 }),
  ];
  return { cats, mats };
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
  const rec = await idbGet<{ blob: Blob }>('imgs', id); if (!rec?.blob) return null;
  const bmp = await createImageBitmap(rec.blob);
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
const PROC_RELIEF: Record<string, number> = { wood: 0.45, planks: 0.7, tile: 0.9, concrete: 0.6, brushed: 0.35, marble: 0.15 };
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
  if (!thumbQ.includes(m.id)) thumbQ.push(m.id);
  if (!thumbBusy) { thumbBusy = true; requestAnimationFrame(() => void runThumbs()); }
  return hit?.url ?? null;
}
let thumbEnv: { r: THREE.WebGLRenderer; env: THREE.Texture } | null = null;
async function runThumbs(): Promise<void> {
  try {
    while (thumbQ.length) {
      const id = thumbQ.shift()!, m = get().mats.find(x => x.id === id);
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
