/* ═══════════════════════════════════════════════════════════════════════════════════════
   MODÜL KATALOĞU — veri, bulut kaydı, önizleme çizimi ve yerleştirme hesabı.  (Panel + sahne katmanı: Catalog.tsx)
   ───────────────────────────────────────────────────────────────────────────────────────
   Goker, 20 Ara 2026: "malzeme yöneticisi gibi kategorilerim, üst kategorilerim olsun; bir sırada 2 modül; kaydettiğim modül tüm
   değişiklikleriyle eksiksiz kataloğa yazılsın; önizleme çok kaliteli, ultra gerçekçi olsun; çift tıkla silüet imlece gelsin, tıkla yerleşsin;
   duvara yakınsa duvara yapışarak gezsin, biraz açınca kopsun; başka dolabın yanına gelirse değdiği yere göre yapışsın; modülün yerleşim tipi
   (alt / üst dolap) Parameters'ta olsun, kayıtla birlikte saklansın."

   BULUTTA (firma klasörü / katalog — Yago girişinde varsayılanlar klasörü):
     katalog/_agac.json            üst başlıklar (grup) + başlıklar (kategori)
     katalog/<kayıt>.json          modül kartı: ad, başlık, yerleşim tipi, ölçü, kutu, silüet parçaları   (küçük — liste yalnız bunları okur)
     katalog/paket/<kayıt>.json    gövdenin TAM dökümü (ProjectFile.BodyPack: paneller, kapaklar, arkalıklar, bazalar, çekmeceler, delikler,
                                   katman ve malzeme atamaları) — yalnız yerleştirirken okunur
     katalog/onizleme/<kayıt>.webp stüdyo ışığında çizilmiş önizleme
   Listede Yago'nun varsayılan kataloğu + firmanın kendi kayıtları birlikte görünür. Firma Yago'nun modülünü değiştirirse değişiklik kendi
   klasöründe aynı yola yazılır ve Yago'nunkini örter (Yago'nunki olduğu gibi kalır; firmanınki silinince geri gelir):
     yalnız kod / ad / başlık / parametre  → { v: 2, id, $yama: { değişen alanlar } } — gövdesi Yago'dan güncellenmeye devam eder
     gövdenin kendisi (Edit module · Save) → kart + döküm + önizleme bütün hâliyle — o modül artık firmanındır

   KOD + ÇİZGİSEL GÖRSEL (Goker, 22 Ara 2026: "küçük görsellerin altında kodları yazsın, üzerine gelince açıklaması; küçük görseller atanmış
   malzemeye göre değil KAPAK ve GÖVDE katmanına göre, çizgileri çok net; altta dolabı büyük görüp çevirebileyim"): kartta kısa `code` +
   açıklama (`name`) ve her silüet parçasının katmanı (`kinds`) durur. Kutucuk görseli ve alttaki döndürülebilir önizleme bu parça kutularından
   ÇİZİLİR (bkz. ÇİZGİSEL MODEL) — buluttan görsel inmez, katman renkleri katman yöneticisinden gelir. Stüdyo fotoğrafı (onizleme) yine kaydedilir.

   KANONİK ÇERÇEVE: modülün kutusu ve silüeti, başlangıcı gövdenin konumunda olan ve ÖNÜ +Z'ye bakan çerçevede saklanır (`yaw` = kayıt anında
   önün dünyadaki açısı). Yerleştirirken poz = { o: çerçevenin dünyadaki başlangıcı, a: önün baktığı açı } → gövdenin dönüşü Ry(a − yaw) · R₀.
   ═══════════════════════════════════════════════════════════════════════════════════════ */
import * as THREE from 'three';
import { create } from 'zustand';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { type Placement, type Shape, PLACEMENTS, ViewMode, kickFrames, moduleIds, placementOf, setBodyPlacement, shapeById, useAppStore, vfOfPanel } from './store';
import { setCatOpen, useDraft } from './Draft';
import { type CustomParameter, type ModParam, type ParamRule, type Vec3, DIM_DESC, DIM_KEYS, FREE_RULE, bodyParamList, customParamsOf, genId, isDimKey, plainNum, ruleValue, solveCustomParams, cloneJson } from './Geometry';
import { isBodySnapshot } from './DrawerService';
import { bodyFrontAxis } from './PlinthService';
import { CABINET_LAYERS } from './AccessoryService';
import { panelLayerMap, useMats } from './MaterialService';
import { getSharedPreviewRenderer } from './PanelSchematics';
import { type BodyPack, packBody, packIds, placePack, quiesce } from './ProjectFile';
import { dimOutside, useDim } from './Dim';
import { whenBodySettled } from './PanelEngine';
import type { WallFace } from './Space';
import { FOLDERS, errText, fileUrl, files, isAdmin, useSession } from '../Cloud';

// ═════════════════════════════════════════ TİPLER ═════════════════════════════════════════
export { PLACEMENTS, placementOf, setBodyPlacement, type Placement };
export interface CatGroup { id: string; name: string; order: number }
export interface CatCategory { id: string; name: string; group: string; order: number }
interface Tree { v: 1; groups: CatGroup[]; cats: CatCategory[] }
/** Silüet parçasının katmanı: b gövde (Body) · d kapak / çekmece (Door) · g cam · h donanım (ayak, kulp — panel olmayan parça). */
export type PartKind = 'b' | 'd' | 'g' | 'h';
/** Firmanın Yago modülünde değiştirdiği kart alanları (null = alan silindi). */
type Yama = Partial<Record<'name' | 'code' | 'cat' | 'placement' | 'params' | 'updated_at', unknown>>;
export interface CatModule {
  v: 2; id: string; /** açıklama (üzerine gelince / önizlemenin altında) */ name: string; cat: string; placement: Placement;
  /** kısa kod (kutucuğun altında): "B60", "W80-2D" … — eski kayıtta yok, `codeOf` ölçüden türetir */ code?: string;
  /** gövdenin W × H × D'si (mm) */ size: Vec3;
  /** modülün parametreleri (W · H · D + özel): açıklama, kayıttaki değer ve TİP (serbest · max-min · liste · sabit). Eski kayıtta yok: üç ölçü serbest. */ params?: ModParam[];
  /** W, H, D'nin kanonik çerçevedeki ekseni ve yönü: ±1 = x, ±2 = y, ±3 = z (ölçü değişince silüet doğru yönde uzasın). Eski kayıtta yok: tahmin edilir. */ axes?: Vec3;
  /** kanonik çerçevede her şeyi (kapak, kulp, ayak) saran kutu: [x0, y0, z0, x1, y1, z1] */ box: number[];
  /** kayıt anında önün dünyadaki açısı (rad) */ yaw: number;
  /** silüet: parçaların kanonik kutuları */ parts: number[][];
  /** parçaların katmanı — `parts` ile aynı sırada, parça başına bir harf (PartKind). Eski kayıtta yok: `kindsOf` konumdan tahmin eder. */ kinds?: string;
  /** önizleme dosyalarının yolu (büyük · kutucuk) + sürümü (yenilenince tarayıcı önbelleği aşılır) */ preview: string | null; thumb?: string | null; pv: number;
  created_at: string; updated_at: string;
  /** dosyanın durduğu klasör: firmanın kendisi / Yago'nun varsayılan kataloğu */ scope?: 'company' | 'default';
  /** firmanın değiştirdiği Yago modülü */ over?: boolean; /** `over` iken yalnız bu alanlar firmanın (yoksa kaydın tamamı) */ yama?: Yama;
  /** eski biçim (v1) kayıt: döküm ve görsel kartın içinde */ legacy?: { pack?: BodyPack; img?: string };
}
/** Yerleştirme pozu. `wall` / `mod` = yapıştığı duvar yüzü / komşu modül (yoksa null). */
export interface Pose { o: Vec3; a: number; wall: string | null; mod: string | null; clash: boolean }
export interface ModBox { id: string; o: Vec3; a: number; box: number[] }
export interface Placing {
  /** silüeti gezen modül — girilen ölçüye göre boyutlanmış */ item: CatModule; busy: boolean; snap: 'wall' | 'module' | 'both' | null; clash: boolean;
  /** KOPYA: sahnedeki bu modülün kopyası yerleşiyor (katalog kaydı değil — bkz. startCopyPlacing) */ copyOf?: string;
  /** kopyada kutunun altının yerden yüksekliği (kaynağınki); katalogda yok: alt dolap zeminde, üst dolap `wallBase`te */ base?: number;
}

/** `shapeId`: sahnedeki geçici gövde (kurulurken null) · `sig`: açılıştaki dökümü (değişti mi diye). */
export interface ModuleEdit { id: string; shapeId: string | null; phase: 'open' | 'ready' | 'close'; sig: string }
interface CatalogState {
  loaded: boolean; loading: boolean; err: string | null;
  groups: CatGroup[]; cats: CatCategory[];
  /** varsayılan (Yago) ağacından gelen kimlikler — firma bunları silemez */ locked: string[];
  items: CatModule[]; openCat: string | null; selId: string | null;
  /** süren iş: "Rendering preview…" */ busy: string | null;
  placing: Placing | null;
  /** katalogdan sahnede düzenlenen modül ("Edit module") — bkz. SAHNEDE DÜZENLEME */ editing: ModuleEdit | null;
  /** seçili modüle yerleştirmeden önce (ya da yerleştirirken) girilen değerler: parametre anahtarı → yazılan. Kayıt değişmez. */ draft: { id: string; vals: Record<string, string> } | null;
  /** üst dolabın altının yerden yüksekliği (mm) */ wallBase: number;
  /** serbest (duvara / dolaba yapışmamış) silüetin baktığı açı */ alpha: number;
}
const WALL_BASE_KEY = 'yago.catalog.wallBase';
const savedWallBase = (): number => { try { const v = Number(localStorage.getItem(WALL_BASE_KEY)); return v >= 0 && v < 4000 && localStorage.getItem(WALL_BASE_KEY) != null ? v : 1450; } catch { return 1450; } };
export const useCatalog = create<CatalogState>(() => ({
  loaded: false, loading: false, err: null, groups: [], cats: [], locked: [], items: [], openCat: null, selId: null, busy: null, placing: null, editing: null, draft: null,
  wallBase: savedWallBase(), alpha: 0,
}));
const cset = useCatalog.setState, cget = useCatalog.getState;
// Yerleştirme sürerken diğer sahne araçları (duvar seçimi …) beklesin: bayrak ortak çizim deposunda (Space oradan okur).
useCatalog.subscribe((s, o) => {
  const on = !!s.placing; if (useDraft.getState().catPlacing !== on) useDraft.setState({ catPlacing: on });
  if (o.placing?.copyOf && s.placing?.item.id !== o.placing.item.id) packs.delete(o.placing.item.id);   // kopyanın dökümü yerleştirme bitince bırakılır
});
export function setWallBase(v: number): void {
  const n = Math.max(0, Math.min(3500, Math.round(v)));
  cset({ wallBase: n });
  try { localStorage.setItem(WALL_BASE_KEY, String(n)); } catch { /* özel kip */ }
}
export const setOpenCat = (id: string | null) => cset({ openCat: id });
export const selectModule = (id: string | null) => cset(s => ({ selId: id, draft: s.draft?.id === id ? s.draft : null }));
/** Yago'nun, firmanın dokunmadığı modülü mü (silinemez; değiştirilince firmaya özel hâli oluşur). */
export const isYagoModule = (m: CatModule): boolean => m.scope === 'default' && !isAdmin();
export const treeLocked = (id: string): boolean => !isAdmin() && cget().locked.includes(id);
export const sortedGroups = (gs: CatGroup[]) => [...gs].sort((a, b) => a.order - b.order);
export const sortedCats = (cs: CatCategory[]) => [...cs].sort((a, b) => a.order - b.order);
/** Modülün göründüğü başlık: kendi başlığı yoksa (silinmiş / eski kayıt) ilk başlık. */
export function catOf(m: CatModule, cats = cget().cats): string {
  return cats.some(c => c.id === m.cat) ? m.cat : (sortedCats(cats)[0]?.id ?? '');
}

/** Ölçüden türetilen kod: B = alt dolap · W = üst dolap · T = boy dolabı (alt, 1500 mm'den yüksek) + genişlik (cm) → "B60". */
export function autoCode(placement: Placement, size: ArrayLike<number>): string {
  const w = Math.round((Number(size[0]) || 0) / 10), h = Number(size[1]) || 0;
  return `${placement === 'wall' ? 'W' : h >= 1500 ? 'T' : 'B'}${w || ''}`;
}
const cleanCode = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 14);
/** Kutucuğun altında görünen kod (kayıtlı kod yoksa ölçüden). */
export const codeOf = (m: CatModule): string => (m.code && m.code.trim()) || autoCode(m.placement, m.size.some(v => v > 0) ? m.size : [m.box[3] - m.box[0], m.box[4] - m.box[1], m.box[5] - m.box[2]]);
/** Yeni kayıt için boş kod: aynı kod katalogda varsa sonuna -2, -3 … eklenir. */
export function freeCode(base: string, skipId?: string): string {
  const used = new Set(cget().items.filter(m => m.id !== skipId).map(m => codeOf(m).toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let i = 2; i < 500; i++) if (!used.has(`${base}-${i}`.toLowerCase())) return `${base}-${i}`;
  return base;
}

// ═════════════════════════════════════════ AĞAÇ (üst başlık + başlık) ═════════════════════════════════════════
const TREE_PATH = `${FOLDERS.catalog}/_agac.json`;
const SEED: Tree = {
  v: 1,
  groups: [{ id: 'g-kitchen', name: 'Kitchen', order: 0 }, { id: 'g-wardrobe', name: 'Wardrobe', order: 1 }, { id: 'g-bathroom', name: 'Bathroom', order: 2 }],
  cats: [
    { id: 'c-kitchen-base', name: 'Base cabinets', group: 'g-kitchen', order: 0 }, { id: 'c-kitchen-wall', name: 'Wall cabinets', group: 'g-kitchen', order: 1 },
    { id: 'c-kitchen-tall', name: 'Tall units', group: 'g-kitchen', order: 2 }, { id: 'c-wardrobe-mod', name: 'Wardrobe modules', group: 'g-wardrobe', order: 3 },
    { id: 'c-bathroom-vanity', name: 'Vanity units', group: 'g-bathroom', order: 4 },
  ],
};
const okTree = (t: unknown): t is Tree => !!t && Array.isArray((t as Tree).groups) && Array.isArray((t as Tree).cats);
/** Yago'nun ağacı (firma için kilitli taban). Yago girişinde null: kendi ağacı zaten odur. */
let baseTree: Tree | null = null;
const same = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);
function mergeTree(base: Tree, own: Tree | null): Tree {
  if (!own) return cloneJson(base);
  const by = <T extends { id: string }>(a: T[], b: T[]) => { const m = new Map(a.map(x => [x.id, x])); for (const x of b) m.set(x.id, x); return [...m.values()]; };
  return { v: 1, groups: by(base.groups, own.groups), cats: by(base.cats, own.cats) };
}
async function loadTree(): Promise<void> {
  if (isAdmin()) {
    const own = await files.getJson<Tree>(TREE_PATH, 'company').catch(() => null), t = okTree(own) ? own : cloneJson(SEED);
    baseTree = null; cset({ groups: t.groups, cats: t.cats, locked: [] });
    return;
  }
  const [def, own] = await Promise.all([files.getJson<Tree>(TREE_PATH, 'default').catch(() => null), files.getJson<Tree>(TREE_PATH, 'company').catch(() => null)]);
  baseTree = okTree(def) ? def : cloneJson(SEED);
  const t = mergeTree(baseTree, okTree(own) ? own : null);
  cset({ groups: t.groups, cats: t.cats, locked: [...baseTree.groups.map(g => g.id), ...baseTree.cats.map(c => c.id)] });
}
let treeTimer: ReturnType<typeof setTimeout> | 0 = 0, treeJob: Promise<void> = Promise.resolve();
/** Ağacı buluta yazar (kısa gecikmeyle: ad yazarken her tuşta gitmesin). Firma yalnız kendi eklediklerini / değiştirdiklerini yazar. */
function saveTree(): void {
  if (treeTimer) clearTimeout(treeTimer);
  treeTimer = setTimeout(() => { treeTimer = 0; treeJob = treeJob.then(writeTree); }, 500);
}
async function writeTree(): Promise<void> {
  const s = cget(), b = baseTree;
  const t: Tree = b
    ? { v: 1, groups: s.groups.filter(g => !b.groups.some(x => same(x, g))), cats: s.cats.filter(c => !b.cats.some(x => same(x, c))) }
    : { v: 1, groups: s.groups, cats: s.cats };
  try { await files.putJson(TREE_PATH, t); cset({ err: null }); }
  catch (e) { cset({ err: `The headings could not be saved — ${errText(e)}` }); }
}
/** Bekleyen ağaç yazımı bitene kadar bekler (modül kaydından önce: kart başlığından önce ağaç yazılmış olsun). */
export async function flushTree(): Promise<void> {
  if (treeTimer) { clearTimeout(treeTimer); treeTimer = 0; treeJob = treeJob.then(writeTree); }
  await treeJob;
}
const nextOrder = (a: Array<{ order: number }>) => a.reduce((m, x) => Math.max(m, x.order), -1) + 1;
const cleanName = (s: string, fallback: string, max = 60) => s.replace(/\s+/g, ' ').trim().slice(0, max) || fallback;
/** Modül açıklamasının en uzun boyu. */
export const DESC_MAX = 240;
export function addGroup(name: string): CatGroup {
  const g: CatGroup = { id: genId('cg'), name: cleanName(name, 'New group'), order: nextOrder(cget().groups) };
  cset(s => ({ groups: [...s.groups, g] })); saveTree();
  return g;
}
export function renameGroup(id: string, name: string): void {
  cset(s => ({ groups: s.groups.map(g => (g.id === id ? { ...g, name: cleanName(name, g.name) } : g)) })); saveTree();
}
/** Yalnız boş grup silinir (başlıkları varsa önce onlar taşınır / silinir). */
export function deleteGroup(id: string): boolean {
  const s = cget();
  if (treeLocked(id) || s.cats.some(c => c.group === id) || s.groups.length < 2) return false;
  cset({ groups: s.groups.filter(g => g.id !== id) }); saveTree();
  return true;
}
export function addCategory(name: string, group: string): CatCategory {
  const c: CatCategory = { id: genId('cc'), name: cleanName(name, 'New heading'), group, order: nextOrder(cget().cats) };
  cset(s => ({ cats: [...s.cats, c], openCat: c.id })); saveTree();
  return c;
}
export function renameCategory(id: string, name: string): void {
  cset(s => ({ cats: s.cats.map(c => (c.id === id ? { ...c, name: cleanName(name, c.name) } : c)) })); saveTree();
}
/** Yalnız boş başlık silinir (içinde modül varsa önce onlar taşınır / silinir). */
export function deleteCategory(id: string): boolean {
  const s = cget();
  if (treeLocked(id) || s.cats.length < 2 || s.items.some(m => catOf(m, s.cats) === id)) return false;
  cset({ cats: s.cats.filter(c => c.id !== id), openCat: s.openCat === id ? null : s.openCat }); saveTree();
  return true;
}
/** Başlığı başka gruba / başka bir başlığın önüne taşır (sürükle-bırak). */
export function moveCategory(id: string, group: string, before?: string): void {
  const s = cget(), list = sortedCats(s.cats), me = list.find(c => c.id === id);
  if (!me) return;
  const rest = list.filter(c => c.id !== id), at = before ? rest.findIndex(c => c.id === before) : -1;
  const moved = { ...me, group };
  if (at >= 0) rest.splice(at, 0, moved);
  else { let last = -1; rest.forEach((c, i) => { if (c.group === group) last = i; }); rest.splice(last + 1, 0, moved); }
  cset({ cats: rest.map((c, i) => (c.order === i ? c : { ...c, order: i })) }); saveTree();
}

// ═════════════════════════════════════════ KAYITLAR (bulut) ═════════════════════════════════════════
const metaPath = (id: string) => `${FOLDERS.catalog}/${encodeURIComponent(id)}.json`;
const packPath = (id: string) => `${FOLDERS.catalog}/paket/${encodeURIComponent(id)}.json`;
const prevPath = (id: string, ext: string, small = false) => `${FOLDERS.catalog}/onizleme/${encodeURIComponent(id)}${small ? '.k' : ''}.${ext}`;
const META_RE = new RegExp(`^${FOLDERS.catalog}/[^/]+\\.json$`);
type V1 = { id: string; code?: string; shape_parameters?: Record<string, number | string>; preview_image?: string; created_at?: string; updated_at?: string; pack?: BodyPack };
/** Eski (v1) kayıt → kart. Kutusu gövdenin kendi kutusudur (kapak / ayak payı bilinmez). */
function fromV1(x: V1): CatModule {
  const p = x.shape_parameters ?? {}, w = Number(p.width) || 600, h = Number(p.height) || 600, d = Number(p.depth) || 600, t = x.created_at ?? new Date().toISOString();
  const bp = x.pack?.snap?.body?.parameters as Record<string, unknown> | undefined;
  return {
    v: 2, id: x.id, name: x.code || 'Module', cat: '', placement: bp?.placement === 'wall' ? 'wall' : 'base', size: [w, h, d], box: [0, 0, 0, w, h, d], yaw: 0, parts: [],
    preview: null, pv: 0, created_at: t, updated_at: x.updated_at ?? t, legacy: { pack: x.pack, img: x.preview_image },
  };
}
const okMeta = (x: unknown): x is CatModule => !!x && (x as CatModule).v === 2 && typeof (x as CatModule).id === 'string' && Array.isArray((x as CatModule).box);
const metaCache = new Map<string, { tag: string; meta: CatModule }>();
let loadJob: Promise<void> | null = null, loadedFor: string | null = null;
/** Kataloğu buluttan okur (kartlar + ağaç). Değişmeyen kart yeniden indirilmez. */
export function loadCatalog(force = false): Promise<void> {
  const who = useSession.getState().company?.id ?? null;
  if (useSession.getState().phase !== 'in' || !who) return Promise.resolve();
  if (loadedFor !== who) { metaCache.clear(); packs.clear(); loadedFor = who; cset({ loaded: false, items: [], groups: [], cats: [], selId: null, openCat: null }); }
  else if (cget().loaded && !force) return Promise.resolve();
  if (loadJob) return loadJob;
  cset({ loading: true, err: null });
  loadJob = (async () => {
    try {
      const [list] = await Promise.all([files.list(`${FOLDERS.catalog}/`, 'all'), loadTree()]);
      const metas = list.filter(f => META_RE.test(f.path) && f.path !== TREE_PATH), out: CatModule[] = [], seen = new Set<string>();
      for (let i = 0; i < metas.length; i += 6) {
        await Promise.all(metas.slice(i, i + 6).map(async f => {
          const key = `${f.scope}|${f.path}`, tag = `${f.etag ?? ''}|${f.updated_at}|${f.size}|${f.over ?? ''}`, hit = metaCache.get(key);
          seen.add(key);
          if (hit && hit.tag === tag) { out.push(hit.meta); return; }
          let raw = await files.getJson<CatModule | V1>(f.path, f.scope).catch(() => null);
          const yama = (raw as { $yama?: Yama } | null)?.$yama;
          if (yama) raw = await files.getJson<CatModule | V1>(f.path, 'default').catch(() => null);
          if (!raw || !raw.id) return;
          const base = okMeta(raw) ? raw : fromV1(raw as V1), meta: CatModule = { ...(yama ? withYama(base, yama) : base), scope: f.scope, ...(f.over ? { over: true } : {}) };
          if (hit) packs.delete(meta.id);   // değişti: dökümü de yeniden iner
          metaCache.set(key, { tag, meta }); out.push(meta);
        }));
      }
      for (const k of [...metaCache.keys()]) if (!seen.has(k)) metaCache.delete(k);
      out.sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
      const s = cget(), cats = sortedCats(s.cats);
      const openCat = s.openCat && cats.some(c => c.id === s.openCat) ? s.openCat : (cats.find(c => out.some(m => catOf(m, cats) === c.id))?.id ?? cats[0]?.id ?? null);
      cset({ items: out, loaded: true, loading: false, openCat, selId: out.some(m => m.id === s.selId) ? s.selId : null });
    } catch (e) { cset({ loading: false, loaded: true, err: `The catalog could not be loaded — ${errText(e)}` }); }
    finally { loadJob = null; }
  })();
  return loadJob;
}
const withYama = (m: CatModule, y: Yama): CatModule => { const n = { ...m, yama: y } as unknown as Record<string, unknown>; for (const [k, v] of Object.entries(y)) if (v === null) delete n[k]; else n[k] = v; return n as unknown as CatModule; };
/** Kartı (döküm / görsel olmadan) buluta yazar ve listede günceller. */
async function writeMeta(m: CatModule): Promise<void> {
  const { legacy, ...rest } = m;
  delete rest.scope; delete rest.over; delete rest.yama;   // kapsam dosyanın durduğu klasörden okunur, karta yazılmaz
  if (m.yama) { await files.putJson(metaPath(m.id), { v: 2, id: m.id, $yama: m.yama }); return; }
  // Eski kayıt düzenlenince yeni biçime geçer: dökümü ayrı dosyaya yazılır.
  if (legacy?.pack) { await files.putJson(packPath(m.id), legacy.pack); packs.set(m.id, legacy.pack); }
  await files.putJson(metaPath(m.id), legacy?.img ? { ...rest, legacyImg: legacy.img } : rest);
}
const putItem = (m: CatModule) => cset(s => ({ items: s.items.some(x => x.id === m.id) ? s.items.map(x => (x.id === m.id ? m : x)) : [...s.items, m] }));
/** Kod · açıklama · başlık · yerleşim tipi · parametre (tip / açıklama) değişikliği. */
export async function patchModule(id: string, patch: Partial<Pick<CatModule, 'name' | 'code' | 'cat' | 'placement' | 'params'>>): Promise<boolean> {
  const cur = cget().items.find(m => m.id === id);
  if (!cur) return false;
  let next: CatModule = { ...cur, ...patch, name: patch.name != null ? cleanName(patch.name, cur.name, DESC_MAX) : cur.name, updated_at: new Date().toISOString() };
  if (patch.code != null) { const c = cleanCode(patch.code); if (c) next.code = c; else delete next.code; }
  if (isYagoModule(cur) || cur.yama) {
    const y: Yama = { ...cur.yama, updated_at: next.updated_at };
    for (const k of Object.keys(patch) as Array<keyof typeof patch>) y[k] = next[k] ?? null;
    next = { ...next, scope: 'company', over: true, yama: y };
  }
  putItem(next);
  try { await writeMeta(next); if (next.legacy && !next.yama) putItem({ ...next, legacy: { img: next.legacy.img } }); cset({ err: null }); return true; }
  catch (e) { putItem(cur); cset({ err: `The change could not be saved — ${errText(e)}` }); return false; }
}
/** Modülü siler. Firmanın değiştirdiği Yago modülünde: değişiklik kalkar, Yago'nun hâli geri gelir. */
export async function deleteModule(id: string): Promise<boolean> {
  const cur = cget().items.find(m => m.id === id);
  if (!cur || isYagoModule(cur)) return false;
  try {
    await files.remove(metaPath(id));
    await Promise.all([files.remove(packPath(id)).catch(() => undefined), ...[cur.preview, cur.thumb].map(p => (p ? files.remove(p).catch(() => undefined) : undefined))]);
    packs.delete(id);
    if (cur.over) { await loadCatalog(true); return true; }   // firmanın hâli kalktı: Yago'nunki geri gelir
    cset(s => ({ items: s.items.filter(m => m.id !== id), selId: s.selId === id ? null : s.selId, err: null }));
    return true;
  } catch (e) { cset({ err: `The module could not be deleted — ${errText(e)}` }); return false; }
}
/** Modülün tam dökümü (yerleştirirken; bir kez iner). */
const packs = new Map<string, BodyPack>();
export async function loadPack(m: CatModule): Promise<BodyPack | null> {
  const hit = packs.get(m.id) ?? m.legacy?.pack;
  if (hit) return hit;
  const p = await files.getJson<BodyPack>(packPath(m.id), 'all');
  if (!p || !isBodySnapshot(p.snap)) return null;
  packs.set(m.id, p);
  return p;
}
/** Önizlemenin <img> adresi (oturum başlığı gerektiğinden geçici adres). */
export function previewUrl(m: CatModule, small = false): Promise<string | null> {
  const path = (small && m.thumb) || m.preview;
  if (path) return fileUrl(path, m.pv);
  return Promise.resolve(m.legacy?.img ?? (m as CatModule & { legacyImg?: string }).legacyImg ?? null);
}

/** SEÇİLİ GÖVDEYİ KATALOĞA YAZAR — tam döküm + stüdyo önizlemesi + kart. `replace`: var olan kaydın üstüne (adı / başlığı korunur). */
export async function saveModule(shapeId: string, opts: { name: string; code?: string; cat: string; replace?: string }): Promise<CatModule | null> {
  const body = shapeById(shapeId);
  if (!body) { cset({ err: 'Select a module in the scene first.' }); return null; }
  const old = opts.replace ? cget().items.find(m => m.id === opts.replace) ?? null : null;
  cset({ busy: 'Rendering the preview…', err: null });
  try {
    await flushTree();
    const pack = packBody(shapeId);
    if (!pack) throw new Error('The module could not be read.');
    const cap = await captureForSave(shapeId);
    if (!cap) throw new Error('The module is not in the scene.');
    const img = await renderPreview(cap).catch(e => { console.warn('[YAGO][KATALOG] önizleme çizilemedi:', e); return null; });
    cset({ busy: 'Saving to the catalog…' });
    const id = old?.id ?? genId('mod'), t = new Date().toISOString(), p = body.parameters ?? {};
    let preview: string | null = old?.preview ?? null, thumb: string | null = old?.thumb ?? null;
    if (img) {
      const ext = (b: Blob) => (b.type === 'image/webp' ? 'webp' : 'jpg'), pf = prevPath(id, ext(img.full)), pt = prevPath(id, ext(img.thumb), true);
      await Promise.all([files.put(pf, img.full, img.full.type), files.put(pt, img.thumb, img.thumb.type)]);
      for (const [was, now] of [[preview, pf], [thumb, pt]]) if (was && was !== now) void files.remove(was).catch(() => undefined);
      preview = pf; thumb = pt;
    }
    await files.putJson(packPath(id), pack);
    const meta: CatModule = {
      v: 2, id, name: cleanName(opts.name, old?.name ?? 'Module', DESC_MAX), cat: opts.cat, placement: placementOf(body),
      ...(cleanCode(opts.code ?? old?.code ?? '') ? { code: cleanCode(opts.code ?? old?.code ?? '') } : {}),
      size: [Number(p.width) || 0, Number(p.height) || 0, Number(p.depth) || 0], params: bodyParamList(p), axes: canonAxes(body, cap.yaw),
      box: cap.box, yaw: cap.yaw, parts: cap.parts, kinds: cap.kinds,
      preview, thumb, pv: Date.now(), created_at: old?.created_at ?? t, updated_at: t,
    };
    await files.putJson(metaPath(id), meta);
    packs.set(id, pack);
    putItem({ ...meta, scope: isAdmin() ? 'default' : 'company', ...(!isAdmin() && old && (old.over || old.scope === 'default') ? { over: true } : {}) });
    cset({ busy: null, openCat: opts.cat, selId: id });
    return meta;
  } catch (e) {
    cset({ busy: null, err: `The module could not be saved — ${errText(e)}` });
    return null;
  }
}

// ═════════════════════════════════════════ SAHNEDEN OKUMA (kutu · silüet · ağlar) ═════════════════════════════════════════
/** Ana tuvalin sahnesi (Catalog.CatalogSceneLayer kurar). */
export const catScene: { scene: THREE.Scene | null; /** bakılan nokta ve kameranın yatay açısı */ view: (() => { at: Vec3; az: number } | null) | null } = { scene: null, view: null };
const AX: Record<string, Vec3> = { 'x+': [1, 0, 0], 'x-': [-1, 0, 0], 'y+': [0, 1, 0], 'y-': [0, -1, 0], 'z+': [0, 0, 1], 'z-': [0, 0, -1] };
/** Gövdenin önünün dünyadaki açısı (Y ekseni etrafında; +Z = 0). Önü yukarı / aşağı bakan gövdede 0. */
export function frontYaw(body: Shape): number {
  const f = new THREE.Vector3(...(AX[bodyFrontAxis(body).facing] ?? AX['z+'])).applyEuler(new THREE.Euler(...body.rotation));
  return Math.hypot(f.x, f.z) < 1e-3 ? 0 : Math.atan2(f.x, f.z);
}
/** Gövdenin W / H / D eksenlerinin kanonik çerçevedeki karşılığı (±1 x · ±2 y · ±3 z). */
function canonAxes(body: Shape, yaw: number): Vec3 {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...body.rotation)));
  return [0, 1, 2].map(i => {
    const v = new THREE.Vector3().setComponent(i, 1).applyQuaternion(q).toArray(), k = v.reduce((m, x, j) => (Math.abs(x) > Math.abs(v[m]) ? j : m), 0);
    return (v[k] < 0 ? -1 : 1) * (k + 1);
  }) as Vec3;
}
type Piece = { geo: THREE.BufferGeometry; mat: THREE.Material | THREE.Material[]; m: THREE.Matrix4; /** panel ağı (malzemesi atanmamışsa önizlemede nötr yüzey alır) */ panel: boolean };
interface Capture { yaw: number; box: number[]; parts: number[][]; /** parçaların katmanı (parts ile aynı sırada) */ kinds: string; pieces: Piece[] }
const r1 = (v: number) => Math.round(v * 10) / 10;
const boxArr = (b: THREE.Box3) => [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map(r1);
const FALLBACK_MAT = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.7, metalness: 0 });
const HIDDEN = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0, depthWrite: false });
/** Gerçek (fiziksel) yüzey mi — RenderMode.rtMaterial'in kuralı: yardımcı çizimler (Basic / Shader / Shadow malzeme, derinlik sınamasız
 *  kaplama, neredeyse saydam gövde kutusu) modülün parçası sayılmaz. */
function realMat(src: THREE.Material): boolean {
  const base = src.userData?.rtBase as THREE.Material | undefined;
  if (base) return realMat(base);
  const m = src as THREE.Material & { isMeshStandardMaterial?: boolean; isMeshLambertMaterial?: boolean; isMeshPhongMaterial?: boolean; isMeshToonMaterial?: boolean };
  if (!m.visible || m.colorWrite === false || m.depthTest === false || (m.transparent && m.opacity < 0.3)) return false;
  return !!(m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial);
}
/** Modülü kanonik çerçevede okur: kutu, silüet parçaları ve (önizleme için) gerçek ağlar. Yardımcı çizimler (çizgi, kaplama, saydam gövde
 *  kutusu) `realMat` ile ayıklanır — render kipiyle aynı kural. */
export function captureModule(shapeId: string, withPieces = false): Capture | null {
  const st = useAppStore.getState(), body = shapeById(shapeId, st.shapes), scene = catScene.scene;
  if (!body) return null;
  const yaw = frontYaw(body), inv = new THREE.Matrix4().makeRotationY(yaw).setPosition(...body.position).invert();
  const box = new THREE.Box3(), parts: Array<{ b: number[]; v: number; k: PartKind }> = [], pieces: Piece[] = [], tmp = new THREE.Box3(), im = new THREE.Matrix4();
  let panel = false, kind: PartKind = 'b';
  // Parçanın katmanı: panelin kendi ağı (köşe rengi taşır) katman yöneticisindeki katmanına göre — Door → kapak, Glass → cam, diğerleri gövde;
  // panel olmayan her şey (ayak, kulp, askı …) donanım.
  const layers = panelLayerMap(st), layerId = (n: string) => st.accessoryLayers.find(l => l.name.trim().toLowerCase() === n)?.id ?? null;
  const doorL = layerId('door'), glassL = layerId('glass');
  const kindOfPanel = (s: Shape | undefined): PartKind => {
    const vf = vfOfPanel(s, st.virtualFaces), L = vf ? layers.get(vf.id) ?? null : null;
    return L && L === doorL ? 'd' : L && L === glassL ? 'g' : 'b';
  };
  const take = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], world: THREE.Matrix4, part: boolean) => {
    if (!geo.boundingBox) geo.computeBoundingBox();
    if (!geo.boundingBox || geo.boundingBox.isEmpty()) return;
    const m = new THREE.Matrix4().multiplyMatrices(inv, world);
    tmp.copy(geo.boundingBox).applyMatrix4(m);
    box.union(tmp);
    const sz = tmp.getSize(new THREE.Vector3());
    if (part && Math.max(sz.x, sz.y, sz.z) >= 40) parts.push({ b: boxArr(tmp), v: Math.max(sz.x, 1) * Math.max(sz.y, 1) * Math.max(sz.z, 1), k: panel && geo.getAttribute('color') ? kind : mat === FALLBACK_MAT ? 'b' : 'h' });
    if (withPieces) pieces.push({ geo, mat, m, panel });
  };
  if (scene) {
    scene.updateMatrixWorld(true);
    const visit = (o: THREE.Object3D) => {
      if (!o.visible) return;
      const mesh = o as THREE.Mesh & { isLine2?: boolean; isLineSegments2?: boolean };
      if (mesh.isMesh && !mesh.isLine2 && !mesh.isLineSegments2) {
        const geo = mesh.geometry as THREE.BufferGeometry & { isInstancedBufferGeometry?: boolean }, pos = geo?.getAttribute?.('position');
        if (pos && pos.count >= 3 && !geo.isInstancedBufferGeometry) {
          const src = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          if (src.some(realMat)) {
            const mat = mesh.material;
            const inst = mesh as unknown as THREE.InstancedMesh;
            if (inst.isInstancedMesh) for (let i = 0; i < Math.min(inst.count, 600); i++) { inst.getMatrixAt(i, im); take(geo, mat, new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, im), false); }
            else take(geo, mat, mesh.matrixWorld, true);
          }
        }
      }
      for (const c of o.children) visit(c);
    };
    for (const id of moduleIds(shapeId, st.shapes)) {
      const root = scene.getObjectByName(`shape-${id}`), sh = shapeById(id, st.shapes);
      panel = sh?.type === 'panel'; kind = panel ? kindOfPanel(sh) : 'h';
      if (root) visit(root);
    }
    panel = false;
  }
  // Sahnede gerçek ağ yok (panelsiz gövde: kutusu yalnız çerçeve olarak çizilir) → gövdenin kendi katısı.
  if (box.isEmpty()) {
    const world = new THREE.Matrix4().compose(new THREE.Vector3(...body.position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...body.rotation)), new THREE.Vector3(...body.scale));
    take(body.geometry, FALLBACK_MAT, world, true);
  }
  if (box.isEmpty()) return null;
  parts.sort((a, b) => b.v - a.v);
  const kept = parts.slice(0, 96);
  return { yaw: Math.round(yaw * 1e5) / 1e5, box: boxArr(box), parts: kept.map(p => p.b), kinds: kept.map(p => p.k).join(''), pieces };
}
const nextFrames = (n: number) => new Promise<void>(res => { let k = n; const step = () => (--k <= 0 ? res() : requestAnimationFrame(step)); kickFrames(400); requestAnimationFrame(step); });
/** Kayıt için okuma: tel kafes / röntgen görünüşünde paneller ağ olarak çizilmez → okuma süresince dolu görünüşe geçilir. */
async function captureForSave(shapeId: string): Promise<Capture | null> {
  const st = useAppStore.getState(), was = st.viewMode;
  if (was === ViewMode.SOLID || was === ViewMode.RENDER) return captureModule(shapeId, true);
  st.setViewMode(ViewMode.SOLID);
  try { await nextFrames(3); return captureModule(shapeId, true); }
  finally { useAppStore.getState().setViewMode(was); }
}
/** Sahnedeki modüllerin kanonik kutuları. 'snap' = yerleştirirken yapışılacak komşular (mobilya · süs · halı · avize sayılmaz) · 'stand' = üstüne bir
 *  şey konabilecekler (masa, sehpa, koltuk dahil). */
export function sceneModBoxes(kind: 'snap' | 'stand' = 'snap'): ModBox[] {
  const st = useAppStore.getState(), out: ModBox[] = [];
  for (const s of st.shapes) {
    if (s.type === 'panel' || s.parameters?.drawerUnitId || s.parameters?.drawerHost) continue;
    if (s.parameters?.itemBody) {
      const d = (s.parameters.items as Array<{ def?: { mode?: string; free?: boolean; dress?: unknown } }> | undefined)?.[0]?.def;
      if (Number(s.parameters.height) <= 20 || d?.mode === 'top' || d?.mode === 'ceiling' || d?.dress || (kind === 'snap' && d?.free)) continue;
      // Kendi gövdesiyle gelen parçanın kutusu ölçüsüdür (ağı on binlerce üçgen olabilir, okunmaz).
      const w = Number(s.parameters.width) || 0, h = Number(s.parameters.height) || 0, dp = Number(s.parameters.depth) || 0;
      if (w > 0 && h > 0 && dp > 0) { out.push({ id: s.id, o: [...s.position] as Vec3, a: s.rotation[1], box: [0, 0, 0, w, h, dp] }); continue; }
    }
    const c = captureModule(s.id);
    if (c) out.push({ id: s.id, o: [...s.position] as Vec3, a: c.yaw, box: c.box });
  }
  return out;
}

// ═════════════════════════════════════════ ÖNİZLEME (stüdyo çekimi) ═════════════════════════════════════════
/* Modül sahneden ayrı, kendi stüdyosunda çizilir: yumuşak ışık kutularından oluşan ortam ışığı (yansımalar gerçek: kulp, ayak, lake),
   yumuşak gölgeli ana ışık, zeminde gölge, temas gölgesi (GTAO) ve 2× üst örnekleme. Kendi çizicisi vardır (ana tuvale dokunmaz) ve
   bir kez kurulur — kapatılmaz (bkz. RenderMode › TEK MOTOR: çizici silmek bazı sürücülerde GPU sürecini kilitliyor). */
const STAGE_BG = '#efebe4';   // katalog kutucuğunun zemini (Materials ile aynı) — görsel kutucuğa kenarsız oturur
/** Büyük önizleme (ayar kartı) ve kutucuk görseli (panelde ~147 px; 1× – 2× ekranlarda en az 1,5 kat küçültülerek gösterilir). */
export const PREVIEW_PX = 1024, THUMB_PX = 448;
type PostLibs = {
  EffectComposer: typeof import('three/examples/jsm/postprocessing/EffectComposer.js').EffectComposer;
  RenderPass: typeof import('three/examples/jsm/postprocessing/RenderPass.js').RenderPass;
  GTAOPass: typeof import('three/examples/jsm/postprocessing/GTAOPass.js').GTAOPass;
  OutputPass: typeof import('three/examples/jsm/postprocessing/OutputPass.js').OutputPass;
};
/* Işık ayarı. Ton eşleme YOK (doğrusal → sRGB): arka plan kutucuğun rengiyle birebir çıkar, beyaz yüzeyler kırpılmadan ton farkıyla okunur
   (üst yüz en açık, ön yüz orta, yan yüz gölgede). Değerler beyaz levhayı ~%90 parlaklığa getirecek biçimde dengelidir. */
const STUDIO = {
  /** oda (ortam) parlaklığı: zemin · ufuk · tavan */ room: [0.2, 0.3, 0.4] as [number, number, number],
  /** ışık kutuları: tavan · ana (sol ön üst) · dolgu (sağ) · arka kenar */ boxes: [0.42, 2.4, 1.2, 0.5] as [number, number, number, number],
  /** ana ışık (gölgeli) · dolgu ışığı */ key: 0.9, fill: 0.28,
  /** zemindeki gölgenin koyuluğu · yumuşaklığı (VSM yarıçapı, gölge haritası ölçüsünde) · gölge haritası */ shadow: 0.14, soft: 26, smap: 2048,
  /** panel kenar çizgisi: renk · büyük görselde / kutucuk görselinde saydamlık */ line: '#3b352e', lineFull: 0.5, lineThumb: 0.72,
  /** temas gölgesi (GTAO) şiddeti */ ao: 1.15,
  /** malzemesi atanmamış panelin nötr yüzeyi */ neutral: '#f6f4f0', rough: 0.5,
};
type Studio = typeof STUDIO;
let studio: Promise<{ gl: THREE.WebGLRenderer; L: PostLibs }> | null = null;
let envHit: { key: string; tex: THREE.DataTexture } | null = null;
/** Stüdyo ortamı (eş dikdörtgen, HDR): nötr oda + tavanda büyük ışık kutusu + sol önde ana kutu + sağda dolgu kutusu + arkada kenar ışığı. */
function studioEnv(T: Studio): THREE.DataTexture {
  const key = JSON.stringify([T.room, T.boxes]);
  if (envHit?.key === key) return envHit.tex;
  envHit?.tex.dispose();
  const W = 512, H = 256, data = new Float32Array(W * H * 4), dir = new THREE.Vector3(), [lo, hor, zen] = T.room, B = T.boxes;
  const boxes: Array<{ d: THREE.Vector3; cos0: number; cos1: number; c: [number, number, number] }> = [
    { d: new THREE.Vector3(0.05, 1, 0.2).normalize(), cos0: Math.cos(0.72), cos1: Math.cos(0.5), c: [B[0], B[0] * 0.985, B[0] * 0.955] },
    { d: new THREE.Vector3(-0.62, 0.5, 0.6).normalize(), cos0: Math.cos(0.5), cos1: Math.cos(0.34), c: [B[1], B[1] * 0.96, B[1] * 0.9] },
    { d: new THREE.Vector3(0.85, 0.22, 0.45).normalize(), cos0: Math.cos(0.52), cos1: Math.cos(0.36), c: [B[2] * 0.9, B[2] * 0.95, B[2]] },
    { d: new THREE.Vector3(0.1, 0.25, -1).normalize(), cos0: Math.cos(0.6), cos1: Math.cos(0.42), c: [B[3], B[3], B[3] * 1.04] },
  ];
  for (let y = 0; y < H; y++) {
    const lat = ((y + 0.5) / H - 0.5) * Math.PI, up = Math.sin(lat), cl = Math.cos(lat);   // satır 0 = alt (v = 0)
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W - 0.5) * Math.PI * 2;
      dir.set(cl * Math.cos(lon), up, cl * Math.sin(lon));   // three'nin eş dikdörtgen eşlemesi: u = atan2(z, x) / 2π + 0.5, v = asin(y) / π + 0.5
      const k = up >= 0 ? hor + (zen - hor) * up : hor + (lo - hor) * -up;
      let r = k, g = k * 0.985, b = k * 0.96;
      for (const s of boxes) {
        const c = dir.dot(s.d), t = THREE.MathUtils.smoothstep(c, s.cos0, s.cos1);
        if (t > 0) { r += s.c[0] * t; g += s.c[1] * t; b += s.c[2] * t; }
      }
      const i = (y * W + x) * 4;
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 1;
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping; tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.wrapS = THREE.RepeatWrapping; tex.needsUpdate = true;
  envHit = { key, tex };
  return tex;
}
function getStudio() {
  return (studio ??= Promise.all([
    import('three/examples/jsm/postprocessing/EffectComposer.js'), import('three/examples/jsm/postprocessing/RenderPass.js'),
    import('three/examples/jsm/postprocessing/GTAOPass.js'), import('three/examples/jsm/postprocessing/OutputPass.js'),
  ]).then(([a, b, c, d]) => {
    const gl = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    gl.setPixelRatio(1);
    gl.toneMapping = THREE.NoToneMapping; gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.VSMShadowMap;
    return { gl, L: { EffectComposer: a.EffectComposer, RenderPass: b.RenderPass, GTAOPass: c.GTAOPass, OutputPass: d.OutputPass } };
  }).catch(e => { studio = null; throw e; }));
}
/** Kamera: önün sağından, hafif yukarıdan; uzun odak (ürün fotoğrafı). Kutu kadraja `fill` oranında sığar ve ortalanır. */
function frameCamera(box: THREE.Box3, fill = 0.84): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(22, 1, 10, 100000), c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
  const az = 31 * Math.PI / 180, el = 15 * Math.PI / 180, dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
  let dist = r / Math.sin((cam.fov / 2) * Math.PI / 180);
  const target = c.clone();
  for (let pass = 0; pass < 4; pass++) {
    cam.position.copy(target).addScaledVector(dir, dist); cam.lookAt(target); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of corners) { const q = p.clone().project(cam); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
    // kadrajın ortasına kaydır (ekran düzleminde), sonra doldurma oranına göre yaklaş / uzaklaş
    const half = Math.tan((cam.fov / 2) * Math.PI / 180) * dist;
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    target.addScaledVector(right, ((x0 + x1) / 2) * half).addScaledVector(up, ((y0 + y1) / 2) * half);
    dist *= Math.max(x1 - x0, y1 - y0) / 2 / fill;
  }
  cam.position.copy(target).addScaledVector(dir, dist); cam.lookAt(target);
  cam.near = Math.max(10, dist - r * 2.2); cam.far = dist + r * 6;
  cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  return cam;
}
/** Modülün stüdyo önizlemesi — iki boy: kart için büyük, kutucuk için küçük (WebP; desteklenmiyorsa JPEG).
 *  NETLİK (Goker, 21 Ara 2026: "dolaplar daha net görünsün, arka planı düzgün olsun"): zemin DÜZ (kutucuğun rengi, kararma yok); panellerin
 *  kenarları ince koyu çizgiyle çizilir (beyaz levha açık zeminde kaybolmaz); her boy KENDİ çözünürlüğünde çizilir (çizgi 1 piksel kalır,
 *  küçültmeyle bulanmaz) — kenar yumuşatma çoklu örneklemeyle. */
export async function renderPreview(cap: Capture): Promise<{ full: Blob; thumb: Blob } | null> {
  if (!cap.pieces.length) return null;
  const { gl, L } = await getStudio(), T = STUDIO, env = studioEnv(T);
  if (gl.getContext().isContextLost()) { studio = null; return null; }
  const scene = new THREE.Scene(), box = new THREE.Box3();
  scene.background = new THREE.Color(STAGE_BG); scene.environment = env;
  const root = new THREE.Group(); scene.add(root);
  // Malzemeler render kipindeki fiziksel karşılıklarına çevrilir (Lambert → Standard, vurgu / seçim tonu yok).
  const { rtMaterial } = await import('./RenderMode');
  // Malzemesi atanmamış panel sahnede ROL rengiyle çizilir (kapak mavimsi …) → önizlemede nötr beyaz levha; ham kenar tonu (köşe rengi) kalır.
  // Levha yüzeyleri derinlikte azıcık geri itilir (polygonOffset): üstlerindeki kenar çizgileri titremeden görünür. Paylaşılan malzemeye
  // dokunulmaz — kopyası kullanılır.
  const neutral = new THREE.MeshStandardMaterial({ color: T.neutral, roughness: T.rough, metalness: 0, vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const pushed = new Map<THREE.Material, THREE.Material>(), edges = new Map<THREE.BufferGeometry, THREE.EdgesGeometry>();
  const push = (m: THREE.Material) => { let c = pushed.get(m); if (!c) { c = m.clone(); c.polygonOffset = true; c.polygonOffsetFactor = 1; c.polygonOffsetUnits = 1; pushed.set(m, c); } return c; };
  const line = new THREE.LineBasicMaterial({ color: T.line, transparent: true, opacity: 1, depthWrite: false });
  for (const p of cap.pieces) {
    const slab = (p.panel && !!p.geo.getAttribute('color')) || p.mat === FALLBACK_MAT;
    const pbr = (x: THREE.Material) => (slab && !x.userData?.rtBase ? neutral : slab ? push(rtMaterial(x) ?? HIDDEN) : rtMaterial(x) ?? HIDDEN);
    const mesh = new THREE.Mesh(p.geo, Array.isArray(p.mat) ? p.mat.map(pbr) : pbr(p.mat));
    mesh.matrixAutoUpdate = false; mesh.matrix.copy(p.m); mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    if (slab) {
      let eg = edges.get(p.geo); if (!eg) { eg = new THREE.EdgesGeometry(p.geo, 28); edges.set(p.geo, eg); }
      const ls = new THREE.LineSegments(eg, line); ls.matrixAutoUpdate = false; ls.matrix.copy(p.m); ls.renderOrder = 5;
      root.add(ls);
    }
    if (p.geo.boundingBox) box.union(new THREE.Box3().copy(p.geo.boundingBox).applyMatrix4(p.m));
  }
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()), R = Math.max(200, size.length() / 2);
  // Zemin: yalnız gölge tutar (zemin rengi = arka plan). Temas gölgesi için derinlikte de yer alır.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(R * 60, R * 60), new THREE.ShadowMaterial({ opacity: T.shadow, color: '#3a2f25' }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(c.x, box.min.y - 0.5, c.z); ground.receiveShadow = true;
  scene.add(ground);
  // Ana ışık kameranın tarafından (sağ ön, yüksek): üst yüz en açık, ön yüz orta, yan yüz koyu okunur; zemindeki gölge modülün ARKASINA düşer
  // (görünmez) — zemin düz kalır, modülü yere yalnız temas gölgesi bağlar.
  const key = new THREE.DirectionalLight('#fffaf2', T.key), kd = new THREE.Vector3(0.5, 1.7, 0.86).normalize();
  key.position.copy(c).addScaledVector(kd, R * 4); key.target.position.copy(c);
  key.castShadow = true;
  const ms = Math.min(T.smap, gl.capabilities.maxTextureSize);
  key.shadow.mapSize.set(ms, ms); key.shadow.bias = -0.0003; key.shadow.normalBias = 1.5; key.shadow.radius = T.soft; key.shadow.blurSamples = 25;
  const sc = key.shadow.camera; sc.left = -R * 1.5; sc.right = R * 1.5; sc.top = R * 1.5; sc.bottom = -R * 1.5; sc.near = R * 2; sc.far = R * 6.5; sc.updateProjectionMatrix();
  const fill = new THREE.DirectionalLight('#e9efff', T.fill);
  fill.position.copy(c).add(new THREE.Vector3(R * 3, R * 0.9, R * 1.6)); fill.target.position.copy(c);
  scene.add(key, key.target, fill, fill.target);
  scene.updateMatrixWorld(true);
  const cam = frameCamera(box), samples = Math.min(8, gl.capabilities.maxSamples || 4);
  const shoot = async (px: number, lineOpacity: number): Promise<Blob | null> => {
    line.opacity = lineOpacity;
    gl.setSize(px, px, false);
    const rt = new THREE.WebGLRenderTarget(px, px, { type: THREE.HalfFloatType, samples }), composer = new L.EffectComposer(gl, rt);
    composer.setPixelRatio(1); composer.setSize(px, px);
    const gtao = new L.GTAOPass(scene, cam, px, px);
    // ölçüler mm: yarıçap ≈ panel aralığı / raf derinliği ölçeğinde
    gtao.updateGtaoMaterial({ radius: Math.max(60, R * 0.16), distanceExponent: 1.4, thickness: Math.max(30, R * 0.08), distanceFallOff: 1, scale: 1.25, samples: 16 });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: Math.max(40, R * 0.12), normalPhi: 3, radius: 5, rings: 2, samples: 16 });
    gtao.blendIntensity = T.ao;
    composer.addPass(new L.RenderPass(scene, cam)); composer.addPass(gtao); composer.addPass(new L.OutputPass());
    try {
      composer.render();
      const out = document.createElement('canvas'); out.width = out.height = px;
      out.getContext('2d')!.drawImage(gl.domElement, 0, 0);
      const webp = await new Promise<Blob | null>(res => out.toBlob(res, 'image/webp', 0.95));
      if (webp && webp.type === 'image/webp') return webp;
      return await new Promise<Blob | null>(res => out.toBlob(res, 'image/jpeg', 0.95));
    } finally { composer.dispose(); rt.dispose(); gtao.dispose(); }
  };
  try {
    const full = await shoot(PREVIEW_PX, T.lineFull), thumb = await shoot(THUMB_PX, T.lineThumb);
    return full && thumb ? { full, thumb } : null;
  } finally {
    // Sahneye özel kaynaklar bırakılır; paylaşılan geometri / malzemelere (ana sahnenin) dokunulmaz.
    neutral.dispose(); line.dispose(); for (const m of pushed.values()) m.dispose(); for (const e of edges.values()) e.dispose();
    ground.geometry.dispose(); (ground.material as THREE.Material).dispose(); key.shadow.map?.dispose(); key.dispose(); fill.dispose();
  }
}

// ═════════════════════════════════════════ MODÜLÜN PARAMETRELERİ + ÖLÇÜYE GÖRE SİLÜET ═════════════════════════════════════════
/* Goker, 22 Ara 2026: "modül ölçüsünü sahneye yerleştirmeden büyüteyim; yerleştirirken de ölçüsünü gireyim; dolabın muhtemel alabileceği
   genişlikleri de girmiş olayım." Girilen değerler `draft`ta durur (kayıt değişmez); önizleme, imleçteki silüet ve kurulan gövde aynı değerleri
   kullanır. Kuralı KART belirler: katalogdan sonradan değiştirilen tip / seçenek de yerleşen gövdeye yazılır. */
export function moduleParams(m: CatModule): ModParam[] {
  return m.params?.length ? m.params : DIM_KEYS.map((k, i) => ({ key: k, name: k, desc: DIM_DESC[k], expr: String(m.size[i]), value: m.size[i], rule: FREE_RULE }));
}
/** Parametreler girilen değerlerle: ölçüler kurala uydurulur, özel parametreler onlarla yeniden hesaplanır. */
export function liveParams(m: CatModule, vals: Record<string, string> | undefined): ModParam[] {
  const list = moduleParams(m).map(p => {
    if (!isDimKey(p.key)) return vals?.[p.key] !== undefined ? { ...p, expr: vals[p.key] } : p;
    const v = vals?.[p.key] !== undefined ? Number(vals[p.key]) : p.value;
    return { ...p, value: p.rule.type === 'fixed' ? p.value : ruleValue(p.rule, v > 0 ? v : p.value) };
  });
  const [W, H, D] = DIM_KEYS.map(k => list.find(p => p.key === k)?.value ?? 0), solved = solveCustomParams(toCustom(list), { W, H, D });
  return list.map(p => (isDimKey(p.key) ? p : { ...p, value: solved.find(q => q.id === p.key)?.result ?? p.value }));
}
const toCustom = (list: ModParam[]): CustomParameter[] =>
  list.filter(p => !isDimKey(p.key)).map(p => ({ id: p.key, name: p.name, expression: p.expr, result: p.value, description: p.desc, rule: p.rule }));
const sizeOf = (list: ModParam[]): Vec3 => DIM_KEYS.map(k => list.find(p => p.key === k)?.value ?? 0) as Vec3;
/** Eski kayıtta eksenler: gövdenin [0, ölçü] aralığı kutunun hangi eksenine, hangi yönde oturuyor (önü çevrilmemiş duruş öncelikli). */
function guessAxes(m: CatModule): Vec3 {
  const [W, , D] = m.size, b = m.box;
  const fit = (lo: number, hi: number, v: number): [number, number] => { const p = Math.abs(lo) + Math.abs(hi - v), n = Math.abs(lo + v) + Math.abs(hi); return n < p ? [n, -1] : [p, 1]; };
  const xw = fit(b[0], b[3], W), zd = fit(b[2], b[5], D), xd = fit(b[0], b[3], D), zw = fit(b[2], b[5], W);
  return xd[0] + zw[0] + 100 < xw[0] + zd[0] ? [zw[1] * 3, 2, xd[1]] as Vec3 : [xw[1], 2, zd[1] * 3] as Vec3;
}
/** Silüeti yeni ölçüye taşır (motor çalışmadan): iki uçtaki kenarlar yerinde kalır, arası orantılı uzar; levha ve donanım kalınlığını korur. */
export function resizeModule(m: CatModule, size: Vec3): CatModule {
  if (size.every((v, i) => Math.abs(v - m.size[i]) < 1e-6) || !m.size.every(v => v > 0) || !size.every(v => v > 0)) return m;
  const axes = m.axes ?? guessAxes(m), kinds = kindsOf(m);
  const maps = [0, 1, 2].map(ax => {
    const i = axes.findIndex(a => Math.abs(a) === ax + 1), s0 = i < 0 ? 1 : m.size[i], s1 = i < 0 ? 1 : size[i], neg = i >= 0 && axes[i] < 0;
    const lo = neg ? -s0 : 0, hi = neg ? 0 : s0, dl = neg ? s0 - s1 : 0, dh = neg ? 0 : s1 - s0, M = Math.min(120, s0 * 0.2, s1 * 0.4);
    return (v: number) => (s0 === s1 ? v : v <= lo + M ? v + dl : v >= hi - M ? v + dh : lo + M + dl + ((v - lo - M) / (hi - lo - 2 * M)) * (hi - lo - 2 * M + dh - dl));
  });
  const box = (b: number[], rigid: boolean) => {
    const o = [...b];
    for (let a = 0; a < 3; a++) {
      const w = b[a + 3] - b[a], c = (b[a] + b[a + 3]) / 2;
      if (rigid || w <= 60) { const n = maps[a](c); o[a] = n - w / 2; o[a + 3] = n + w / 2; } else { o[a] = maps[a](b[a]); o[a + 3] = maps[a](b[a + 3]); }
    }
    return o.map(r1);
  };
  const long = (b: number[]) => Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) > 260;   // boy kulp / ray: uzar
  return { ...m, size, box: box(m.box, false), parts: m.parts.map((b, i) => box(b, kinds[i] === 'h' && !long(b))), kinds };
}
/** Modül + girilen değerler → silüeti / önizlemesi çizilecek hâli. */
export const liveModule = (m: CatModule, vals: Record<string, string> | undefined): CatModule => resizeModule(m, sizeOf(liveParams(m, vals)));
/** Bir parametreye değer girer (önizlemede ya da yerleştirirken). Kayıttaki değere dönen giriş silinir. */
export function setModuleValue(m: CatModule, key: string, text: string): void {
  const s = cget(), p = moduleParams(m).find(x => x.key === key);
  if (!p || p.rule.type === 'fixed' || s.placing?.busy) return;
  const vals = { ...(s.draft?.id === m.id ? s.draft.vals : {}) };
  if (isDimKey(key)) {
    const v = parseFloat(plainNum(text));
    if (!(v > 0)) return;
    vals[key] = String(ruleValue(p.rule, v));
  } else vals[key] = plainNum(text);
  if (vals[key] === p.expr) delete vals[key];
  setDraft(m, vals);
}
export const resetModuleValues = (m: CatModule) => setDraft(m, {});
function setDraft(m: CatModule, vals: Record<string, string>): void {
  cset(s => ({
    draft: Object.keys(vals).length ? { id: m.id, vals } : null,
    placing: s.placing && s.placing.item.id === m.id && !s.placing.busy ? { ...s.placing, item: liveModule(m, vals) } : s.placing,
  }));
}
/** Kartta parametrenin tipini / açıklamasını değiştirir (kaydedilen modülün kendisi; yerleşen gövdeye de geçer). */
export function patchModuleParam(m: CatModule, key: string, patch: { rule?: ParamRule; desc?: string }): Promise<boolean> {
  return patchModule(m.id, { params: moduleParams(m).map(p => (p.key !== key ? p : { ...p, ...patch, ...(patch.desc !== undefined ? { desc: patch.desc.trim() || (isDimKey(key) ? DIM_DESC[key] : '') } : {}) })) });
}

// ═════════════════════════════════════════ ÇİZGİSEL MODEL (kutucuk görseli · döndürülebilir önizleme) ═════════════════════════════════════════
/* Katalog kutucuğu küçüktür (~65 px): fotoğraf orada okunmaz. Profesyonel mobilya / CAD kataloglarındaki gibi ÇİZGİSEL görünüş kullanılır —
   modül, kayıttaki parça kutularından (silüet) kurulur: yüzeyler KATMAN rengiyle düz boyanır (gövde açık, kapak / çekmece belirgin koyu ton,
   donanım koyu gri; üst · ön · yan yüz üç ayrı tonda), kenarlar koyu ve piksel eninde kalın çizgiyle (Line2) çizilir; gizli kenarlar derinlik
   sınamasıyla düşer. Atanmış malzemeye bakılmaz. Aynı model alttaki büyük önizlemede fareyle döndürülür.
   Çizim ekran-dışı tek çizicide (PanelSchematics.getSharedPreviewRenderer) yapılır ve 2B tuvale / veri adresine aktarılır — yeni WebGL bağlamı yok. */
/** Eski kayıtta (katmanı yazılmamış) parçanın katmanı konumdan tahmin edilir: önde duran, önden bakınca geniş, ince levha = kapak / çekmece
 *  önü; küçük ve levha olmayan parça = donanım; kalanı gövde. Yeni kayıtta katman sahneden okunur (captureModule). */
function guessKinds(m: CatModule): string {
  const P = m.parts;
  if (!P.length) return 'b';
  const sz = (b: number[]) => [b[3] - b[0], b[4] - b[1], b[5] - b[2]];
  // gövdenin önü: yan / üst / alt levhaların (X ya da Y'de ince, derinliği olan) en öndeki yüzü
  let front = -Infinity;
  for (const b of P) { const [sx, sy, szz] = sz(b); if ((sx <= 45 || sy <= 45) && szz >= 100) front = Math.max(front, b[5]); }
  return P.map(b => {
    const [sx, sy, szz] = sz(b), thin = Math.min(sx, sy, szz), big = Math.max(sx, sy, szz);
    if (thin > 60 || big < 160) return big < 400 ? 'h' : 'b';
    if (szz <= 45 && sx >= 80 && sy >= 60 && Number.isFinite(front)) {
      if (b[2] >= front - 3) return 'd';                              // gövdenin önüne binen kapak
      if (Math.abs(b[5] - front) <= 5 && sy >= 160) return 'd';        // gövdenin içine gömme kapak
    }
    return 'b';
  }).join('');
}
export function kindsOf(m: CatModule): string {
  const n = m.parts.length || 1;
  return m.kinds && m.kinds.length === n ? m.kinds : guessKinds(m);
}
export interface LineColours { b: string; d: string; g: string; h: string; line: string }
const mixHex = (hex: string, k: number): string => { const c = new THREE.Color(hex), w = new THREE.Color('#ffffff'); return `#${c.lerp(w, k).getHexString()}`; };
/** Katman renkleri: katman yöneticisindeki Body / Door (/ Glass) katmanlarının rengi, çizgiler okunaklı kalsın diye beyaza doğru açılır
 *  (gövde çok açık, kapak belirgin). Katman yoksa hazır dolap katmanı renkleri. */
export function lineColours(): LineColours {
  const ls = useAppStore.getState().accessoryLayers, of = (n: string, d: string) => ls.find(l => l.name.trim().toLowerCase() === n)?.color ?? d;
  const body = of('body', CABINET_LAYERS[0].color), door = of('door', CABINET_LAYERS[1].color), glass = of('glass', '#7fa6bd');
  return { b: mixHex(body, 0.78), d: mixHex(door, 0.34), g: mixHex(glass, 0.5), h: '#6f675f', line: '#2b2622' };
}
/** Yüz tonları (üst en açık, ön orta, yan gölgede): +X · −X · +Y · −Y · +Z (ön) · −Z. */
const FACE_SHADE = [0.8, 0.86, 1, 0.62, 0.93, 0.74];
const FACE_V = [[1, 2, 6, 5], [0, 4, 7, 3], [3, 7, 6, 2], [0, 1, 5, 4], [4, 5, 6, 7], [0, 3, 2, 1]];
const BOX_E = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7];
interface LineModel { key: string; root: THREE.Group; box: THREE.Box3; edges: LineSegments2; lines: LineMaterial; dispose: () => void }
/** Kenar çizgileri kameraya doğru bu kadar (mm) öne alınır: kendi yüzeyleriyle titreşmez, ama en ince levhanın (arkalık, cam) kalınlığından
 *  küçük olduğu için levhanın ARKASINDAKİ kenarlar öne geçmez (küçük kutucukta eğime bağlı polygonOffset arkadaki çizgileri sızdırıyordu).
 *  Görünüş ortografik olduğundan bakış yönünde kaydırmak ekrandaki yeri değiştirmez. */
const LINE_LIFT = 2.5;
function buildLineModel(m: CatModule, col: LineColours, key: string): LineModel {
  const boxes = m.parts.length ? m.parts : [m.box], kinds = kindsOf(m), pos: number[] = [], rgb: number[] = [], idx: number[] = [], seg: number[] = [];
  const box = new THREE.Box3(), c = new THREE.Color();
  boxes.forEach((b, bi) => {
    // köşeler: alt yüz 0-3 (z0: 0,1 · z1: 3,2 …) — x0y0z0, x1y0z0, x1y1z0, x0y1z0, sonra aynı sırayla z1
    const V = [[b[0], b[1], b[2]], [b[3], b[1], b[2]], [b[3], b[4], b[2]], [b[0], b[4], b[2]], [b[0], b[1], b[5]], [b[3], b[1], b[5]], [b[3], b[4], b[5]], [b[0], b[4], b[5]]];
    const hex = col[(kinds[bi] as PartKind) in col ? (kinds[bi] as PartKind) : 'b'];
    FACE_V.forEach((f, fi) => {
      const base = pos.length / 3;
      c.set(hex).multiplyScalar(FACE_SHADE[fi]);
      for (const vi of f) { pos.push(V[vi][0], V[vi][1], V[vi][2]); rgb.push(c.r, c.g, c.b); }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
    for (const e of BOX_E) seg.push(V[e][0], V[e][1], V[e][2]);
    box.expandByPoint(new THREE.Vector3(b[0], b[1], b[2])); box.expandByPoint(new THREE.Vector3(b[3], b[4], b[5]));
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3)); geo.setIndex(idx);
  const fill = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
  const lg = new LineSegmentsGeometry().setPositions(seg);
  const lines = new LineMaterial({ color: new THREE.Color(col.line).getHex(), linewidth: 1, worldUnits: false, alphaToCoverage: true, toneMapped: false });
  const root = new THREE.Group(), edges = new LineSegments2(lg, lines);
  edges.renderOrder = 2;
  root.add(new THREE.Mesh(geo, fill), edges);
  return { key, root, box, edges, lines, dispose: () => { geo.dispose(); fill.dispose(); lg.dispose(); lines.dispose(); } };
}
/** Görünüş açısı (derece): önün sağından, hafif yukarıdan — katalog simgesinin alışılmış duruşu. */
export const LINE_VIEW = { az: 32, el: 22 };
const _cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 10), _scene = new THREE.Scene();
/** Modeli ekran-dışı çizicide çizer (w × h AYGIT pikseli). `tight`: görünüşe tam sığdır (kutucuk); değilse saran küreye göre — döndürürken
 *  ölçek oynamaz (büyük önizleme). Döner: çizicinin tuvali (hemen kopyalanmalı) ya da null (WebGL yok). */
function drawLine(model: LineModel, w: number, h: number, o: { az: number; el: number; linePx: number; tight: boolean; zoom?: number }): HTMLCanvasElement | null {
  const gl = getSharedPreviewRenderer();
  if (!gl || w < 2 || h < 2) return null;
  const pr = gl.getPixelRatio();   // çizici paylaşılır (panel şemaları, malzeme topları): piksel oranı çizimden sonra geri konur
  gl.setPixelRatio(1); gl.setSize(w, h, false);
  const az = o.az * Math.PI / 180, el = o.el * Math.PI / 180, c = model.box.getCenter(new THREE.Vector3()), R = Math.max(1, model.box.getSize(new THREE.Vector3()).length() / 2);
  const dx = Math.sin(az) * Math.cos(el), dy = Math.sin(el), dz = Math.cos(az) * Math.cos(el);   // hedeften kameraya
  _cam.position.set(c.x + dx * R * 4, c.y + dy * R * 4, c.z + dz * R * 4);
  _cam.up.set(0, 1, 0); _cam.lookAt(c); _cam.updateMatrixWorld();
  model.edges.position.set(dx * LINE_LIFT, dy * LINE_LIFT, dz * LINE_LIFT);
  let hx = R, hy = R, cx = 0, cy = 0;
  if (o.tight) {
    const inv = _cam.matrixWorldInverse, b = model.box, v = new THREE.Vector3();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < 8; i++) { v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(inv); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
    hx = (x1 - x0) / 2; hy = (y1 - y0) / 2; cx = (x0 + x1) / 2; cy = (y0 + y1) / 2;
  }
  // kenarda çizgi kalınlığı kadar pay; görünüş oranı tuvalinkine eşitlenir
  const pad = (o.tight ? 1.5 : 4) + o.linePx, kx = hx / Math.max(1, w / 2 - pad), ky = hy / Math.max(1, h / 2 - pad), k = Math.max(kx, ky) / (o.zoom ?? 1);
  _cam.left = cx - k * w / 2; _cam.right = cx + k * w / 2; _cam.top = cy + k * h / 2; _cam.bottom = cy - k * h / 2; _cam.near = R; _cam.far = R * 7;
  _cam.updateProjectionMatrix();
  model.lines.linewidth = o.linePx; model.lines.resolution.set(w, h);
  _scene.add(model.root);
  try { gl.setRenderTarget(null); gl.setClearColor(0x000000, 0); gl.clear(); gl.render(_scene, _cam); }
  finally { _scene.remove(model.root); gl.setPixelRatio(pr); }
  return gl.domElement;
}
const dprNow = () => Math.min(3, Math.max(1, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1));
const modelKey = (m: CatModule, col: LineColours) => `${m.id}|${m.size.join('x')}|${m.pv}|${m.updated_at}|${m.parts.length}|${m.kinds ?? ''}|${col.b}${col.d}${col.g}`;
/* Kutucuk görselleri: istenince sıraya girer, kare başına birkaçı çizilir (uzun başlıkta arayüz takılmaz), veri adresi olarak saklanır. */
const thumbs = new Map<string, string | null>(), thumbWait = new Map<string, { m: CatModule; px: number; col: LineColours; cbs: Array<(u: string | null) => void> }>();
let thumbRaf = 0;
function thumbStep(): void {
  thumbRaf = 0;
  const t0 = performance.now();
  for (const [key, job] of thumbWait) {
    thumbWait.delete(key);
    let url: string | null = null;
    try {
      const d = dprNow(), px = Math.round(job.px * d), model = buildLineModel(job.m, job.col, key);
      try {
        const src = drawLine(model, px, px, { ...LINE_VIEW, linePx: Math.max(1, 1.15 * d), tight: true });
        if (src) { const cv = document.createElement('canvas'); cv.width = cv.height = px; cv.getContext('2d')!.drawImage(src, 0, 0); url = cv.toDataURL('image/png'); }
      } finally { model.dispose(); }
    } catch (e) { console.warn('[YAGO][KATALOG] kutucuk görseli çizilemedi:', e); }
    thumbs.set(key, url);
    if (thumbs.size > 1500) thumbs.delete(thumbs.keys().next().value as string);
    for (const cb of job.cbs) cb(url);
    if (performance.now() - t0 > 9) break;
  }
  if (thumbWait.size) thumbRaf = requestAnimationFrame(thumbStep);
}
/** Kutucuğun çizgisel görseli (px = ekrandaki kenar, CSS pikseli). Hazırsa hemen `cb(url)`; değilse sıraya girer. Döner: vazgeçme işlevi. */
export function lineThumb(m: CatModule, px: number, cb: (url: string | null) => void): () => void {
  const col = lineColours(), key = `${modelKey(m, col)}|${px}|${dprNow()}`;
  if (thumbs.has(key)) { cb(thumbs.get(key) ?? null); return () => undefined; }
  const job = thumbWait.get(key) ?? { m, px, col, cbs: [] };
  job.cbs.push(cb); thumbWait.set(key, job);
  if (!thumbRaf) thumbRaf = requestAnimationFrame(thumbStep);
  return () => { const j = thumbWait.get(key); if (!j) return; j.cbs = j.cbs.filter(x => x !== cb); if (!j.cbs.length) thumbWait.delete(key); };
}
/** Alttaki büyük önizleme: modeli verilen açıda `canvas`a çizer (tuval ölçüsü = CSS ölçüsü × ekran oranı). Son model saklanır — döndürürken
 *  yalnız kamera değişir. Döner: çizildi mi. */
let stageModel: LineModel | null = null;
export function drawModuleView(canvas: HTMLCanvasElement, m: CatModule, view: { az: number; el: number; zoom?: number }): boolean {
  const d = dprNow(), w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d);
  if (w < 2 || h < 2) return false;
  const col = lineColours(), key = modelKey(m, col);
  if (stageModel?.key !== key) { stageModel?.dispose(); stageModel = buildLineModel(m, col, key); }
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d'), src = drawLine(stageModel, w, h, { az: view.az, el: view.el, zoom: view.zoom, linePx: Math.max(1, 1.35 * d), tight: false });
  if (!ctx || !src) return false;
  ctx.clearRect(0, 0, w, h); ctx.drawImage(src, 0, 0);
  return true;
}
/** Panel kapanınca büyük önizlemenin modeli bırakılır. */
export function releaseModuleView(): void { stageModel?.dispose(); stageModel = null; }

// ═════════════════════════════════════════ YERLEŞTİRME HESABI (duvara / dolaba yapışma) ═════════════════════════════════════════
/** Duvara yapışma: modülün arkası duvara bu kadar yaklaşınca yapışır, bu kadar açılınca kopar (mm). */
export const WALL_STICK = 220, WALL_RELEASE = 420;
/** Komşu dolaba yapışma: yan yüzler arası boşluk (mm) ve ön-arka hizada hoşgörü. */
export const MOD_SNAP = 160, MOD_REACH = 140;
/** Kanonik (x, z) → dünya, önü `a` açısına bakan çerçevede (three'nin Ry'siyle aynı). */
export const rotXZ = (a: number, x: number, z: number): [number, number] => { const c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; };
const angDiff = (a: number, b: number) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return Math.abs(d); };
export const faceKey = (f: WallFace) => `${f.id}:${Math.round(f.a[0])},${Math.round(f.a[1])}`;
export interface PoseInput {
  box: number[]; placement: Placement; wallBase: number; alpha: number;
  /** imleçten sahneye ışın */ ro: Vec3; rd: Vec3;
  faces: WallFace[]; mods: ModBox[];
  /** şu an yapışık olduğu duvar yüzü (kopma eşiği daha geniştir) */ stuck: string | null;
}
/** İmleç ışınından pozu çözer. Sıra: (1) imleç bir duvar yüzünün üstündeyse o yüz, (2) değilse zemindeki noktaya yakın duvar yüzü,
 *  (3) aynı yükseklikteki komşu modülün yanı. Zemine de duvara da değmeyen ışında null (son poz kalır). */
export function solvePose(inp: PoseInput): Pose | null {
  const [x0, y0, z0, x1, , z1] = inp.box, h = inp.box[4] - y0, w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const Y0 = inp.placement === 'wall' ? inp.wallBase : 0, [ox, oy, oz] = inp.ro, [dx, dy, dz] = inp.rd;
  const tG = dy < -1e-6 ? -oy / dy : Infinity, G: [number, number] | null = Number.isFinite(tG) && tG > 0 ? [ox + dx * tG, oz + dz * tG] : null;
  // (1) ışın duvar yüzüne zeminden önce değiyor mu
  let wall: { f: WallFace; along: number; L: number; u: [number, number] } | null = null, best = tG;
  const faces = inp.faces.map(f => { const L = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]); return { f, L, u: [(f.b[0] - f.a[0]) / (L || 1), (f.b[1] - f.a[1]) / (L || 1)] as [number, number] }; });
  for (const { f, L, u } of faces) {
    const den = dx * f.n[0] + dz * f.n[1];
    if (den > -1e-6) continue;   // yüzün arkasından bakılıyor
    const t = ((f.a[0] - ox) * f.n[0] + (f.a[1] - oz) * f.n[1]) / den;
    if (!(t > 0) || t >= best) continue;
    const px = ox + dx * t, py = oy + dy * t, pz = oz + dz * t, along = (px - f.a[0]) * u[0] + (pz - f.a[1]) * u[1];
    if (py < 0 || py > f.h || along < 0 || along > L) continue;
    best = t; wall = { f, along, L, u };
  }
  // (2) zemindeki nokta bir duvar yüzüne yakın mı (arka yüz duvara `WALL_STICK` kadar yaklaşınca; yapışıksa `WALL_RELEASE`'e kadar)
  if (!wall && G) {
    let bs = Infinity;
    for (const { f, L, u } of faces) {
      const s = (G[0] - f.a[0]) * f.n[0] + (G[1] - f.a[1]) * f.n[1], along = (G[0] - f.a[0]) * u[0] + (G[1] - f.a[1]) * u[1];
      const lim = (inp.stuck === faceKey(f) ? WALL_RELEASE : WALL_STICK) + d / 2;
      if (s < -40 || s > lim || along < -w / 2 || along > L + w / 2 || s >= bs) continue;
      bs = s; wall = { f, along, L, u };
    }
  }
  if (!wall && !G) return null;
  let a = inp.alpha, C: [number, number] = G ?? [0, 0];
  if (wall) {
    const { f, L, u } = wall, t = L >= w ? Math.min(L - w / 2, Math.max(w / 2, wall.along)) : L / 2;
    a = Math.atan2(f.n[0], f.n[1]);
    C = [f.a[0] + u[0] * t + f.n[0] * d / 2, f.a[1] + u[1] * t + f.n[1] * d / 2];
  }
  // (3) komşu modül: aynı yükseklik aralığında, aynı yöne bakan (serbestken ±45° içinde: onun yönü alınır) modülün sağına / soluna
  let mod: string | null = null, bestShift = Infinity, snapC = C, snapA = a;
  for (const N of inp.mods) {
    const [nx0, ny0, nz0, nx1, ny1, nz1] = N.box;
    if (Math.min(Y0 + h, N.o[1] + ny1) - Math.max(Y0, N.o[1] + ny0) < 1) continue;
    if (angDiff(a, N.a) > (wall ? 0.035 : Math.PI / 4)) continue;
    const [gx, gz] = rotXZ(-N.a, C[0] - N.o[0], C[1] - N.o[2]);
    if (Math.max(nz0 - (gz + d / 2), gz - d / 2 - nz1) > MOD_REACH) continue;
    const right = gx >= (nx0 + nx1) / 2, gap = right ? gx - w / 2 - nx1 : nx0 - (gx + w / 2);
    if (gap > MOD_SNAP) continue;
    const tx = right ? nx1 + w / 2 : nx0 - w / 2, tz = wall ? gz : nz0 + d / 2, shift = Math.abs(tx - gx);
    if (shift >= bestShift) continue;
    const [sx, sz] = rotXZ(N.a, tx, tz), c2: [number, number] = [N.o[0] + sx, N.o[2] + sz];
    if (wall && wall.L >= w) {   // duvarın ucundan taşıyorsa bu komşuya yapışılmaz
      const al = (c2[0] - wall.f.a[0]) * wall.u[0] + (c2[1] - wall.f.a[1]) * wall.u[1];
      if (al < w / 2 - 1 || al > wall.L - w / 2 + 1) continue;
    }
    bestShift = shift; mod = N.id; snapC = c2; snapA = wall ? a : N.a;
  }
  C = snapC; a = snapA;
  const [rx, rz] = rotXZ(a, cx, cz), o: Vec3 = [C[0] - rx, Y0 - y0, C[1] - rz];
  // çakışma: silüetin tabanı bir komşunun tabanıyla (onun çerçevesinde eksenlere hizalı kutu olarak) 2 mm'den çok örtüşüyor mu
  let clash = false;
  for (const N of inp.mods) {
    const [nx0, ny0, nz0, nx1, ny1, nz1] = N.box;
    if (Math.min(Y0 + h, N.o[1] + ny1) - Math.max(Y0, N.o[1] + ny0) < 2) continue;
    let gx0 = Infinity, gx1 = -Infinity, gz0 = Infinity, gz1 = -Infinity;
    for (const [px, pz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) {
      const [wx, wz] = rotXZ(a, px, pz), [lx, lz] = rotXZ(-N.a, C[0] + wx - N.o[0], C[1] + wz - N.o[2]);
      gx0 = Math.min(gx0, lx); gx1 = Math.max(gx1, lx); gz0 = Math.min(gz0, lz); gz1 = Math.max(gz1, lz);
    }
    if (Math.min(gx1, nx1) - Math.max(gx0, nx0) > 2 && Math.min(gz1, nz1) - Math.max(gz0, nz0) > 2) { clash = true; break; }
  }
  return { o: o.map(r1) as Vec3, a, wall: wall ? faceKey(wall.f) : null, mod, clash };
}
/** Açıyı (−π, π] aralığına sarar. */
export function wrapPi(a: number): number { let x = a % (Math.PI * 2); if (x > Math.PI) x -= Math.PI * 2; if (x <= -Math.PI) x += Math.PI * 2; return Math.abs(x) < 1e-9 ? 0 : x; }
/** Poz → gövdenin konumu ve dönüşü. Kayıtlı dönüş yalnız Y etrafındaysa değer yalın kalır (Parameters › Rotation okunaklı olsun). */
export function bodyTransform(pose: Pose, m: Pick<CatModule, 'yaw'>, at: Pick<BodyPack['at'], 'rotation'> | undefined): { position: Vec3; rotation: Vec3 } {
  const r0 = at?.rotation ?? [0, 0, 0], turn = pose.a - m.yaw;
  if (Math.abs(r0[0]) < 1e-9 && Math.abs(r0[2]) < 1e-9) return { position: [...pose.o] as Vec3, rotation: [0, wrapPi(r0[1] + turn), 0] };
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...r0)));
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  return { position: [...pose.o] as Vec3, rotation: [e.x, e.y, e.z] };
}

// ═════════════════════════════════════════ YERLEŞTİRME (akış) ═════════════════════════════════════════
/** Çift tık: modülün silüeti imlece gelir (Catalog.CatalogSceneLayer çizer ve tıklamayı bekler). Döküm arka planda iner. */
export function startPlacing(id: string): void {
  const m = cget().items.find(x => x.id === id);
  if (!m || useAppStore.getState().drawerEdit || cget().editing) return;
  cset(s => {
    const draft = s.draft?.id === id ? s.draft : null;
    return { placing: { item: liveModule(m, draft?.vals), busy: false, snap: null, clash: false }, selId: id, draft, err: null };
  });
  void loadPack(m).catch(() => null);
}
export function cancelPlacing(): void { if (cget().placing) cset({ placing: null }); }
/** KOPYALA (Goker, 22 Ara 2026: "copy … sağ tık menüsüne"): sahnedeki modülün kopyasının silüeti imlece gelir — katalogdan yerleştirmeyle aynı akış
 *  (duvara / dolaba yapışır, tık yerleştirir, Shift = birkaç tane, R = çevir). Döküm o anki gövdeden alınır (paneller, kapaklar, arkalık, baza,
 *  çekmeceler, katman / malzeme atamaları); kimlikler yerleşirken yenilenir, kaynak değişmez. Kopya kaynağın yerden yüksekliğinde gezer. */
const COPY_ID = 'copy:';
export function startCopyPlacing(shapeId: string): boolean {
  const st = useAppStore.getState(), body = shapeById(shapeId, st.shapes);
  if (!body || body.type === 'panel' || st.drawerEdit || st.tempBodyId || cget().editing) return false;
  const cap = captureModule(shapeId), pack = packBody(shapeId);
  if (!cap || !pack) return false;
  const bp = body.parameters ?? {}, id = `${COPY_ID}${shapeId}`, now = new Date().toISOString();
  packs.set(id, pack);
  const item: CatModule = {
    v: 2, id, name: 'Copy', code: 'Copy', cat: '', placement: placementOf(body), size: [Number(bp.width) || 0, Number(bp.height) || 0, Number(bp.depth) || 0],
    box: cap.box, yaw: cap.yaw, parts: cap.parts, kinds: cap.kinds, preview: null, pv: 0, created_at: now, updated_at: now,
  };
  cset({ placing: { item, busy: false, snap: null, clash: false, copyOf: shapeId, base: r1(body.position[1] + cap.box[1]) }, alpha: cap.yaw, err: null });
  return true;
}
export const rotatePlacing = () => cset(s => ({ alpha: wrapPi(s.alpha + Math.PI / 2) }));
/** Modülü pozda sahneye kurar: kimlikler yenilenir (aynı modül birden çok kez yerleşebilsin). Dönen: yeni gövdenin kimliği. */
/** `onId`: gövde kurulmadan önce kimliğini alır (düzenleme oturumu sahneyi ona göre hazırlar). */
export async function insertModule(live: CatModule, pose: Pose, onId?: (id: string) => void): Promise<string | null> {
  const m = cget().items.find(x => x.id === live.id) ?? live, d = cget().draft, params = liveParams(m, d?.id === m.id ? d.vals : undefined), [W, H, D] = sizeOf(params);
  const src = await loadPack(m);
  if (!src || !isBodySnapshot(src.snap)) throw new Error('The saved module could not be read from the cloud.');
  const tag = (Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 7)).padEnd(9, '0');
  // Kimlikler dökümün her yerinde (alanlar, `vf:<id>` / `mod:<gövde>:…` atama anahtarları) BÜTÜN SÖZCÜK olarak değişir: kısa bir kimlik
  // (ör. "box-a") başka bir metnin parçasıyla karışmaz, gövdenin kimliği de mutlaka yenilenir.
  const ids = [...new Set(packIds(src.snap, 1))].sort((a, b) => b.length - a.length).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(?<![A-Za-z0-9_-])(?:${ids.join('|')})(?![A-Za-z0-9_-])`, 'g');
  const pack = (ids.length ? JSON.parse(JSON.stringify(src).replace(re, x => `${x}_${tag}`)) : cloneJson(src)) as BodyPack;
  pack.units = (pack.units ?? []).map(u => ({ ...u, id: genId('dunit'), bodyId: null }));
  pack.at = { ...bodyTransform(pose, m, src.at), scale: [1, 1, 1] };
  // Parametreler KARTTAN gelir (tip, seçenek, açıklama); girilen ölçü kayıttakinden farklıysa gövde o ölçüyle üretilir.
  const bp = pack.snap.body.parameters, custom = m.params ? toCustom(params) : customParamsOf(bp);
  const rules = Object.fromEntries(params.filter(p => isDimKey(p.key)).map(p => [p.key, { ...p.rule, ...(p.desc && p.desc !== DIM_DESC[p.key as 'W'] ? { desc: p.desc } : {}) }]));
  const same = Math.abs(Number(bp.width) - W) < 1e-6 && Math.abs(Number(bp.height) - H) < 1e-6 && Math.abs(Number(bp.depth) - D) < 1e-6
    && JSON.stringify(custom.map(q => [q.name, q.result])) === JSON.stringify(customParamsOf(bp).map(q => [q.name, q.result]));
  // Kurallar ölçü uygulandıktan sonra da geçerli kalsın diye gövdeye baştan yazılır; sabit ölçü kayıttaki değerdir, kurala takılmaz.
  pack.snap.body.parameters = { ...bp, placement: m.placement, ...(m.params ? { paramRules: rules, customParameters: custom } : {}) };
  onId?.(pack.snap.body.id);
  return placePack(pack, `${onId ? 'Opening' : 'Placing'} ${codeOf(m)}`, same ? undefined : { W, H, D, custom });
}

// ═════════════════════════════════════════ SAHNEDE DÜZENLEME ("Edit module") ═════════════════════════════════════════
/* Goker, 22 Ara 2026: "modül önizlemesinde dolabı yerleştirmeden de edit modül dediğimde sanki sahnede düzenleme yapıyormuşum gibi görünsün".
   Kayıtlı modül, bakılan yere GEÇİCİ bir gövde olarak kurulur ve odak görünüşünde (sahnenin gerisi flu — Scene.MainPass) panel kipiyle açılır:
   sahnedeki dolapla aynı araçlar, aynı Edit şeridi. Şeridin başındaki çubuk: Details (kod · başlık · açıklama) · Cancel · Save.
     Save    modülün kaydını (paneller, parametreler, önizleme) günceller · Cancel  hiçbir şey yazmadan kapatır.
   Gövde çizimin parçası DEĞİLDİR: `store.tempBodyId` → çizim dosyasına yazılmaz (ProjectFile), silinmez / taşınmaz (Scene), çıkışta bütün izleriyle
   (yüzler, gruplar, katman / malzeme atamaları, ölçüler) kalkar. */
const sigOf = (id: string): string => { const p = packBody(id); return p ? JSON.stringify(p) : ''; };
/** Oturumda kaydedilmemiş değişiklik var mı. */
export const moduleEditDirty = (): boolean => { const e = cget().editing; return !!e?.shapeId && e.phase === 'ready' && sigOf(e.shapeId) !== e.sig; };
const waitMs = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
/** Modülü sahnede düzenlemeye açar. Kaydı okunamazsa / kurulamazsa false (hata çubukta yazar). */
export async function openModuleEdit(id: string): Promise<boolean> {
  const m = cget().items.find(x => x.id === id), app = useAppStore.getState();
  if (!m || app.drawerEdit || cget().editing || cget().busy) return false;
  cancelPlacing();
  cset({ editing: { id, shapeId: null, phase: 'open', sig: '' }, err: null, draft: null, selId: id });
  try {
    const src = await loadPack(m);
    if (!src || !isBodySnapshot(src.snap)) throw new Error('its saved panels could not be read from the cloud.');
    await quiesce();
    const v = catScene.view?.() ?? { at: [0, 0, 0] as Vec3, az: 0 }, quarter = Math.PI / 2;
    const pose: Pose = { o: [Math.round(v.at[0]), m.placement === 'wall' ? cget().wallBase : 0, Math.round(v.at[2])], a: Math.round(v.az / quarter) * quarter, wall: null, mod: null, clash: false };
    const shapeId = await insertModule(m, pose, bid => {
      useAppStore.setState({ tempBodyId: bid, focusId: bid });   // sahne flulaşmaya başlar; dolap kurulunca belirir
      useAppStore.getState().requestSidebarOpen(); setCatOpen(false);
    });
    if (!shapeId) throw new Error('it could not be built.');
    useAppStore.setState({ selectedShapeId: shapeId, panelSelectMode: true, selectedPanelRow: null });
    cset({ editing: { id, shapeId, phase: 'open', sig: '' } });
    await whenBodySettled(shapeId);
    if (cget().editing?.shapeId !== shapeId) return false;   // bu arada başka çizim açıldı
    cset({ editing: { id, shapeId, phase: 'ready', sig: sigOf(shapeId) } });
    return true;
  } catch (e) {
    console.warn('[YAGO][KATALOG] modül düzenlemeye açılamadı:', e);
    await dropTempBody();
    cset({ editing: null, err: `The module could not be opened — ${errText(e)}` });
    setCatOpen(true);
    return false;
  }
}
/** Geçici gövdeyi bütün izleriyle sahneden kaldırır (önce odak geçişi: dolap eriyerek gider). */
async function dropTempBody(): Promise<void> {
  const id = useAppStore.getState().tempBodyId; if (!id) return;
  await quiesce();
  const pack = packBody(id), own = moduleIds(id), keys = new Set([...Object.keys(pack?.layers ?? {}), ...Object.keys(pack?.mats ?? {})]);
  useAppStore.getState().setFocus(null); kickFrames(900);
  await waitMs(620);
  const st = useAppStore.getState(), rest = (map: Record<string, string>) => Object.fromEntries(Object.entries(map).filter(([k]) => !keys.has(k)));
  st.deleteShape(id);
  useAppStore.setState(s => ({
    tempBodyId: null, panelSelectMode: false, selectedPanelRow: null, virtualFaces: s.virtualFaces.filter(f => !own.has(f.shapeId)), objectLayers: rest(s.objectLayers),
  }));
  useMats.setState(s => ({ assign: rest(s.assign) }));
  useDim.setState(s => ({ dims: s.dims.filter(d => dimOutside(d, own)) }));
}
/** Oturumu kapatır: `save` → önce modülün kaydı güncellenir (yazılamazsa oturum açık kalır, hata çubukta). Sonra kataloğa dönülür. */
export async function closeModuleEdit(save: boolean): Promise<boolean> {
  const e = cget().editing; if (!e?.shapeId || e.phase !== 'ready') return false;
  cset({ editing: { ...e, phase: 'close' }, err: null });
  if (save) {
    await whenBodySettled(e.shapeId);
    const m = cget().items.find(x => x.id === e.id);
    if (!m || !(await saveModule(e.shapeId, { name: m.name, code: m.code, cat: catOf(m), replace: m.id }))) {
      cset(s => ({ editing: s.editing ? { ...s.editing, phase: 'ready' } : null, err: s.err ?? 'The module could not be saved.' }));
      return false;
    }
  }
  await dropTempBody();
  cset({ editing: null });
  useAppStore.getState().requestSidebarClose(); setCatOpen(true);
  return true;
}
// Oturum sürerken başka çizim açılırsa sahne boşalır → oturum da düşer.
useAppStore.subscribe((s, p) => { if (p.tempBodyId && !s.tempBodyId && cget().editing?.phase !== 'close') cset({ editing: null }); });
