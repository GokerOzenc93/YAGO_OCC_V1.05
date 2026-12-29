/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   SAHNE AKSESUARLARI — sahneye / dolabın içine yerleşen hazır parçalar (askı borusu, tablo, priz, kahve makinesi, bulaşık makinesi, fırın,
   çöp kovası, LED, spot, kaşıklık …). Katalog + yerleşim hesabı + deliklerin / ceplerin kesicileri. (Panel + sahne katmanı: Items.tsx)
   ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
   Goker, 29 Ara 2026: "soldaki menülere sahneye yerleşecek aksesuar menüsü de olsun; DWG / STL dosyasını alayım, kategorilerine göre katalog
   oluşturayım; yerleşim modları olsun: (1) askı borusu gibi dolabın içine — içinde uzayan parça + sağına / soluna gelen parçalar · (2) duvarın
   üzerine tablo, saat, priz; yerden kot vereyim · (3) tezgâh üzerine tabak, kahve makinesi (şimdilik dolabın üstüne; yan yana dolapların üstünde)
   · (4) modül gibi: bulaşık makinesi, buzdolabı · (5) hacim içine, raf / dikme gibi: çöp kovası, fırın — sonradan sahnede değiştireyim, hangi
   eksende büyüyeceğini, pozisyonunu ayarlayayım · (6) dolabın altına / içine soluna, sağına, üstüne, altına ya da panel yüzünü seçerek: LED, spot
   · (7) çekmece kasasının içine. Bütün aksesuarlara delik ekleyeyim — panele değiyorsa delsin; geometrik şekiller de çizeyim."

   KATALOG KAYDI (`SceneItem`)  ad · başlık · YERLEŞİM MODU · model dosyası (+ çeyrek tur duruşu; yoksa temsili kutu / silindir) · ölçü · eksen
                                başına yerleşim kuralı (`ItemFit`: alanı doldurur / sabit ölçü + hiza + mesafe) · delikler · cepler.
                                Kütüphanede durur (IndexedDB `yago-accessories` › settings › sceneItems; buluta kütüphaneyle birlikte gider).
   YERLEŞMİŞ PARÇA (`PlacedItem`) HER ZAMAN bir gövdenin parçasıdır ve gövdenin parametresinde durur (`parameters.items`): çizim dosyasına, modül
                                kataloğuna, kopyaya ve geri açılışa ayrıca iş istemeden gider; gövde taşınınca / silinince onunla gider.
                                · modül / duvar / tezgâh modu → parça KENDİ gövdesiyle gelir (`parameters.itemBody`): sahnede modül gibi seçilir,
                                  taşınır, döndürülür, kopyalanır, duvara ve komşu dolaba yapışır (ModuleTools aynen çalışır).
                                · hacim / askı borusu / yüzey / çekmece modu → dolabın gövdesine yazılır; yeri YUVADAN çözülür.
   YUVA (`ItemSlot`)            gövde-yerel kutu + parçanın X · Y · Z eksenlerinin baktığı yönler. Hacimde X = dolabın eni (soldan sağa), Y = yukarı,
                                Z = öne. Yüzeyde Y yüzeyden DIŞARI bakar (parçanın tabanı yüzeye oturur). Çözüm: `solveItem`.
   DELİK / CEP                  parçanın bir yüzünden DIŞARI delinir (`side`), yeri o yüzün ortasından (u, v). Motor yalnız değdiği paneli keser
                                (PanelEngine ← `itemHoleCuttersFor` · `itemSolidCutsFor`).
   ANKASTRE PAYI (`lip`)        fırın / mikrodalganın önü gövdesinden geniştir ve nişten dışarı taşar: yuvaya GÖVDESİ oturur (ölçü − pay), ön camı
                                dolabın panellerinin önüne biner, kulbu dışarıda kalır. Ölçü (`size`) her zaman parçanın tamamıdır.
   HAZIR CİHAZLAR (`APPLIANCES`) bulaşık makinesi · buzdolabı · fırın · mikrodalga; ağları public/appliance-models.pack'ten (`ap:<ad>`), kendi malzemesiyle.
   İÇE AKTARMA: bu dosyayı motor (PanelEngine), sahne (Scene) ve sekme şeridi (Space) okur → yalnız motorun zaten okuduğu çekirdek modülleri içe
   aktarır (Draft / DraftView / Space / CatalogService DEĞER olarak alınmaz: yükleme sırası bozulur, "Cannot access before initialization").
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
import * as THREE from 'three';
import { create } from 'zustand';
import { type CavityBox, type CavityPick, type Shape, ViewMode, childPanelsOf, requestRebuild, shapeById, useAppStore } from './store';
import { type AxisDir, type Vec3, applyBodyParams, cloneJson, genId, getShapeMatrix, localBboxOf, rebuildBodySolid } from './Geometry';
import { type HoleCutter, accessoryGeometryNow, deleteAccessoryModel, holeCutterOf, isPackModel, libraryPut, packModelMissing } from './AccessoryService';
import { bodyLocalBox, collectObstacles, gridForObstacles, panelLocalBox, rayCavityCandidates } from './PanelGroupService';
import { bodyFrontAxis } from './PlinthService';
import { backPickObstacle } from './BackService';
import type { ConnSolidCut } from './ConnectorService';
import { drawerFrontsOf, solveDrawerUnit } from './DrawerService';
import type { ModBox } from './CatalogService';

// ═════════════════════════════════════════ TİPLER ═════════════════════════════════════════
export type ItemMode = 'bar' | 'wall' | 'top' | 'module' | 'volume' | 'face' | 'drawer';
export const ITEM_MODES: ItemMode[] = ['volume', 'bar', 'face', 'drawer', 'module', 'top', 'wall'];
export const ITEM_MODE_LABEL: Record<ItemMode, string> = {
  volume: 'Inside a cabinet', bar: 'Between two sides', face: 'On a surface', drawer: 'Inside a drawer', module: 'Stands like a cabinet', top: 'On a worktop', wall: 'On a wall',
};
export const ITEM_MODE_SUB: Record<ItemMode, string> = {
  volume: 'oven · waste bin', bar: 'hanging rail — the middle stretches', face: 'LED · spot light', drawer: 'cutlery tray', module: 'dishwasher · fridge', top: 'plates · coffee machine', wall: 'picture · clock · socket',
};
/** Kendi gövdesiyle yerleşen modlar (sahnede modül gibi davranır). */
export const ownMode = (m: ItemMode): boolean => m === 'module' || m === 'top' || m === 'wall';
/** Eksen başına yerleşim: `grow` = yuvayı doldurur (iki yandan `gap` pay) · değilse ölçüsü sabit, `at` ucuna (−1 baş · 0 orta · +1 son) `off` kadar. */
export interface ItemFit { grow: boolean; at: -1 | 0 | 1; off: number; gap: number }
export type ItemFits = [ItemFit, ItemFit, ItemFit];
/** Delik: parçanın `side` yüzünden DIŞARI; yeri o yüzün ortasından (u, v — bkz. `sideAxes`). `depth` 0 = değdiği paneli boydan boya.
 *  `both` = karşı yüzde de (aynalı). */
export interface ItemHole { id: string; side: AxisDir; u: number; v: number; d: number; depth: number; both?: boolean }
/** Cep (çizilen şekil): dikdörtgen (w × h) ya da daire (w = çap), yüzün ortasından (u, v); `depth` kadar boşaltılır (0 = boydan boya). */
export interface ItemCut { id: string; side: AxisDir; shape: 'rect' | 'circle'; u: number; v: number; w: number; h: number; depth: number; both?: boolean }
export type ItemRep = 'box' | 'cylX' | 'cylY' | 'cylZ';
/** Ankastre payı: önün gövdeden taşması — her yanda (x) · altta (b) · üstte (t) · dolabın ön kenarından dışarı çıkan kısım, kulp dahil (z). */
export interface ItemLip { x: number; b: number; t: number; z: number }
export interface SceneItem {
  id: string; name: string; cat: string; mode: ItemMode; createdAt: number; updatedAt?: number;
  /** model dosyası (AccessoryService.importAccessoryFile; yoksa temsili biçim) · duruşu: X · Y · Z çevresinde çeyrek tur sayısı */
  modelId: string | null; turn: Vec3; rep: ItemRep;
  /** askı borusu modu: sol / sağ uç parçalarının modeli (orta parça = `modelId`, uzar). Yalnız sol verilirse sağ onun aynasıdır. */
  leftId?: string | null; rightId?: string | null;
  /** W · H · D (mm) — parçanın kendi ekseninde: X en · Y yükseklik (yüzeyde: yüzeyden çıkıntı) · Z derinlik */ size: Vec3;
  fit: ItemFits;
  /** duvar modu: altının yerden yüksekliği */ elev: number;
  layerId?: string | null; color?: string;
  holes: ItemHole[]; cuts: ItemCut[];
  /** ankastre payı */ lip?: ItemLip;
  /** modelin kaynağı / lisansı (önizlemenin altında yazar) */ credit?: string;
}
export interface ItemCat { id: string; name: string; order: number }
/** Yüzey modunda hangi yüze: dolabın altı · hacmin tavanı / tabanı / solu / sağı / arkası · imlecin altındaki panel yüzü. */
export type FaceSide = 'pick' | 'under' | 'top' | 'bottom' | 'left' | 'right' | 'back';
export const FACE_SIDES: FaceSide[] = ['pick', 'under', 'top', 'bottom', 'left', 'right', 'back'];
export const FACE_SIDE_LABEL: Record<FaceSide, string> = { pick: 'Where I click', under: 'Under the cabinet', top: 'Inside · top', bottom: 'Inside · bottom', left: 'Inside · left', right: 'Inside · right', back: 'Inside · back' };
export type ItemFrame = [AxisDir, AxisDir, AxisDir];
/** Yerleşmiş parçanın YUVASI. `own` = gövdenin tamamı · `slot` = gövde-yerel kutu + eksenler (`frac` = hacmin gövde kutusundaki çıpası: gövde
 *  ölçüsü değişince hacim bu noktadan yeniden bulunur; `side` yüzey modunun seçimi) · `drawer` = o çekmece kasasının içi. */
export type ItemHost =
  | { kind: 'own' }
  | { kind: 'slot'; box: CavityBox; f: ItemFrame; frac?: Vec3; side?: FaceSide }
  | { kind: 'drawer'; groupId: string; leafId: string };
export interface PlacedItem { id: string; itemId: string; def: SceneItem; host: ItemHost; /** yerleşimde / kartta değişen kural (yoksa kayıttaki) */ fit?: ItemFits; spin?: number }
export interface ItemSlot { box: CavityBox; f: ItemFrame }
export interface ItemPart { key: string; geo: THREE.BufferGeometry; m: THREE.Matrix4; mirror?: boolean; /** modelin kendi malzemeleri (ağın gruplarına göre) */ mats?: THREE.Material[] }
export interface ItemSolve {
  slot: ItemSlot; f: ItemFrame; size: Vec3; center: Vec3; /** yuvaya giren kısım (ankastre payı düşülmüş): sığma denetimi */ inner: Vec3;
  /** parça çerçevesi (orijin = kutunun ortası) → gövde-yerel */ m: THREE.Matrix4;
  /** gövde-yerel sınır kutusu */ box: CavityBox; fits: ItemFits;
}

// ═════════════════════════════════════════ EKSEN YARDIMCILARI ═════════════════════════════════════════
const AX: Record<AxisDir, Vec3> = { 'x+': [1, 0, 0], 'x-': [-1, 0, 0], 'y+': [0, 1, 0], 'y-': [0, -1, 0], 'z+': [0, 0, 1], 'z-': [0, 0, -1] };
const axisOf = (d: AxisDir): 0 | 1 | 2 => (d[0] === 'x' ? 0 : d[0] === 'y' ? 1 : 2);
const signOf = (d: AxisDir): 1 | -1 => (d[1] === '+' ? 1 : -1);
const neg = (d: AxisDir): AxisDir => `${d[0]}${d[1] === '+' ? '-' : '+'}` as AxisDir;
const dirOf = (a: number, s: number): AxisDir => `${'xyz'[a]}${s >= 0 ? '+' : '-'}` as AxisDir;
function crossDir(a: AxisDir, b: AxisDir): AxisDir {
  const u = AX[a], v = AX[b], c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], k = c.findIndex(x => Math.abs(x) > 0.5);
  return dirOf(k < 0 ? 0 : k, k < 0 ? 1 : c[k]);
}
/** Gövdenin ön / sağ yönü (gövde-yerel): ön = gövdenin ön ekseni (olağan +Z), sağ = öne bakınca sağ. */
export function bodyDirs(body: Shape | null | undefined): { front: AxisDir; right: AxisDir } {
  const f = bodyFrontAxis(body).facing, front: AxisDir = f === 'z-' || f === 'x+' || f === 'x-' ? f : 'z+';
  return { front, right: front === 'z+' ? 'x+' : front === 'z-' ? 'x-' : front === 'x+' ? 'z-' : 'z+' };
}
/** Y çevresinde çeyrek tur (k kez): parçanın X ekseni eski −Z'ye, Z ekseni eski X'e gelir. */
export function spinFrame(f: ItemFrame, k = 0): ItemFrame {
  let out: ItemFrame = [...f] as ItemFrame;
  for (let i = 0; i < (((k % 4) + 4) % 4); i++) out = [neg(out[2]), out[1], out[0]];
  return out;
}
/** Yüzün düzlem eksenleri (parça çerçevesinde): u, v ve yüzün ekseni. X yüzünde u = Z · v = Y · Y yüzünde u = X · v = Z · Z yüzünde u = X · v = Y. */
export function sideAxes(side: AxisDir): { a: 0 | 1 | 2; u: 0 | 1 | 2; v: 0 | 1 | 2; s: 1 | -1 } {
  const a = axisOf(side);
  return { a, u: a === 0 ? 2 : 0, v: a === 1 ? 2 : 1, s: signOf(side) };
}
/** Çerçeve ekseninin iki ucunun adı (kart: "soldan 40", "önden 40"): eksenin gövdede baktığı yöne göre [baş, son]. */
export function axisEnds(body: Shape | null | undefined, d: AxisDir): [string, string] {
  const { front, right } = bodyDirs(body);
  const pair: [string, string] = d[0] === 'y' ? ['Bottom', 'Top'] : d[0] === front[0] ? ['Back', 'Front'] : ['Left', 'Right'];
  const pos = d[0] === 'y' ? d === 'y+' : d[0] === front[0] ? d === front : d === right;
  return pos ? pair : [pair[1], pair[0]];
}
export const SIDE_LABEL: Record<AxisDir, string> = { 'x-': 'Left', 'x+': 'Right', 'y-': 'Bottom', 'y+': 'Top', 'z-': 'Back', 'z+': 'Front' };
// (modüller döngülü içe aktarılır: yükleme anında başka modülün sabitine dokunulmaz)
const r1 = (v: number): number => Math.round(v * 10) / 10;
const boxOf = (min: Vec3, max: Vec3): CavityBox => ({ min: [...min] as Vec3, max: [...max] as Vec3 });
/** Kanonik (x, z) → dünya, önü `a` açısına bakan çerçevede (CatalogService.rotXZ ile aynı; o modül buraya değer olarak alınmaz — yükleme sırası). */
const rotXZ = (a: number, x: number, z: number): [number, number] => { const c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; };

// ═════════════════════════════════════════ KATALOG (kütüphane) ═════════════════════════════════════════
export const SCENE_ITEMS_ID = 'sceneItems', SCENE_ITEM_CATS_ID = 'sceneItemCats';
const fitOf = (grow: boolean, at: -1 | 0 | 1 = 0, off = 0, gap = 0): ItemFit => ({ grow, at, off, gap });
/** Modun başlangıç kuralları (yeni kayıt): askı borusu enine uzar, üstten 60 aşağıda · hacimde tabana oturur, öne hizalı · yüzeyde yüzeye oturur
 *  · çekmecede eni ve derinliği doldurur. */
export function defaultFits(mode: ItemMode): ItemFits {
  if (mode === 'bar') return [fitOf(true), fitOf(false, 1, 60), fitOf(false, 0)];
  if (mode === 'volume') return [fitOf(false, 0), fitOf(false, -1), fitOf(false, 1)];
  if (mode === 'face') return [fitOf(false, 0), fitOf(false, -1), fitOf(false, 0)];
  if (mode === 'drawer') return [fitOf(true, 0, 0, 2), fitOf(false, -1), fitOf(true, 0, 0, 2)];
  return [fitOf(true), fitOf(true), fitOf(true)];
}
export function newItem(mode: ItemMode, cat: string, name = 'Accessory'): SceneItem {
  return { id: genId('item'), name, cat, mode, createdAt: Date.now(), modelId: null, turn: [0, 0, 0], rep: mode === 'bar' ? 'cylX' : 'box',
    size: mode === 'bar' ? [800, 25, 25] : mode === 'face' ? [300, 8, 12] : mode === 'drawer' ? [400, 50, 400] : mode === 'wall' ? [400, 500, 20] : [400, 400, 400],
    fit: defaultFits(mode), elev: mode === 'wall' ? 1200 : 0, holes: [], cuts: [] };
}
const num = (v: unknown, d: number, min = -1e5, max = 1e5): number => { const n = Number(v); return Number.isFinite(n) ? r1(Math.min(max, Math.max(min, n))) : d; };
const SIDES: AxisDir[] = ['x-', 'x+', 'y-', 'y+', 'z-', 'z+'];
const sideOk = (s: unknown, d: AxisDir = 'y-'): AxisDir => (SIDES.includes(s as AxisDir) ? s as AxisDir : d);
function normFits(raw: unknown, mode: ItemMode): ItemFits {
  const d = defaultFits(mode), a = Array.isArray(raw) ? raw as Array<Partial<ItemFit>> : [];
  return [0, 1, 2].map(i => ({ grow: a[i]?.grow ?? d[i].grow, at: a[i]?.at === -1 || a[i]?.at === 1 ? a[i]!.at! : a[i]?.at === 0 ? 0 : d[i].at, off: num(a[i]?.off, d[i].off), gap: num(a[i]?.gap, d[i].gap, 0, 2000) })) as ItemFits;
}
/** Kayıt bugünkü biçime (eksik alanlar modun başlangıç değeriyle). */
export function normalizeItem(raw: Partial<SceneItem> & { id: string }): SceneItem {
  const mode: ItemMode = ITEM_MODES.includes(raw.mode as ItemMode) ? raw.mode as ItemMode : 'volume', sz = Array.isArray(raw.size) ? raw.size : [400, 400, 400];
  return {
    id: raw.id, name: String(raw.name ?? '').trim() || 'Accessory', cat: String(raw.cat ?? ''), mode, createdAt: raw.createdAt ?? Date.now(), ...(raw.updatedAt ? { updatedAt: raw.updatedAt } : {}),
    modelId: raw.modelId || null, turn: [0, 1, 2].map(i => ((Math.round(Number(raw.turn?.[i]) || 0) % 4) + 4) % 4) as Vec3,
    rep: raw.rep === 'cylX' || raw.rep === 'cylY' || raw.rep === 'cylZ' ? raw.rep : 'box',
    ...(mode === 'bar' ? { leftId: raw.leftId || null, rightId: raw.rightId || null } : {}),
    size: [0, 1, 2].map(i => num(sz[i], 400, 1, 20000)) as Vec3, fit: normFits(raw.fit, mode), elev: num(raw.elev, 0, 0, 6000),
    ...(raw.layerId ? { layerId: raw.layerId } : {}), ...(raw.color ? { color: raw.color } : {}), ...(raw.credit ? { credit: String(raw.credit).slice(0, 200) } : {}),
    ...(mode === 'volume' && raw.lip && Object.values(raw.lip).some(v => v > 0) ? { lip: { x: num(raw.lip.x, 0, 0, 300), b: num(raw.lip.b, 0, 0, 300), t: num(raw.lip.t, 0, 0, 300), z: num(raw.lip.z, 0, 0, 300) } } : {}),
    holes: (Array.isArray(raw.holes) ? raw.holes : []).slice(0, 40).map(h => ({ id: h?.id || genId('ih'), side: sideOk(h?.side), u: num(h?.u, 0), v: num(h?.v, 0), d: num(h?.d, 5, 0.5, 200), depth: num(h?.depth, 0, 0, 200), ...(h?.both ? { both: true } : {}) })),
    cuts: (Array.isArray(raw.cuts) ? raw.cuts : []).slice(0, 20).map(c => ({ id: c?.id || genId('ic'), side: sideOk(c?.side, 'z-'), shape: c?.shape === 'circle' ? 'circle' as const : 'rect' as const, u: num(c?.u, 0), v: num(c?.v, 0),
      w: num(c?.w, 60, 1, 5000), h: num(c?.h, 60, 1, 5000), depth: num(c?.depth, 0, 0, 200), ...(c?.both ? { both: true } : {}) })),
  };
}
export interface ItemPlacing { item: SceneItem; busy: boolean }
interface ItemsState {
  loaded: boolean; cats: ItemCat[]; list: SceneItem[]; openCat: string | null; selId: string | null;
  placing: ItemPlacing | null;
  /** sahnede seçili yerleşmiş parça (dolabın içindeki; kendi gövdesiyle gelen parça modül olarak seçilir) */ picked: { shapeId: string; id: string } | null;
  /** serbest duran silüetin açısı (kendi gövdesiyle gelen modlar) · dolabın içindeki parçanın çeyrek turu · yüzey modunun yüzü */
  alpha: number; spin: number; side: FaceSide;
  /** yerleştirirken duvar parçasının yerden yüksekliği (kayıttakinden başlar) */ elev: number;
  err: string | null;
}
const SIDE_KEY = 'yago.items.side';
const savedSide = (): FaceSide => { try { const v = localStorage.getItem(SIDE_KEY) as FaceSide | null; return v && FACE_SIDES.includes(v) ? v : 'pick'; } catch { return 'pick'; } };
export const useItems = create<ItemsState>(() => ({ loaded: false, cats: [], list: [], openCat: null, selId: null, placing: null, picked: null, alpha: 0, spin: 0, side: savedSide(), elev: 0, err: null }));
const iset = useItems.setState, iget = useItems.getState;
export const sortedItemCats = (cs: ItemCat[]) => [...cs].sort((a, b) => a.order - b.order);
export const itemCatOf = (it: SceneItem, cats = iget().cats): string => (cats.some(c => c.id === it.cat) ? it.cat : (sortedItemCats(cats)[0]?.id ?? ''));
export function setItemSide(side: FaceSide): void { iset({ side }); try { localStorage.setItem(SIDE_KEY, side); } catch { /* özel kip */ } }

const CAT_SEED: Array<[string, string]> = [['ic-inside', 'Inside cabinets'], ['ic-rails', 'Hanging rails'], ['ic-light', 'Lighting'], ['ic-drawer', 'Drawer inserts'], ['ic-appl', 'Appliances'], ['ic-top', 'On the worktop'], ['ic-wall', 'On the wall']];
const hole = (side: AxisDir, u: number, v: number, d: number, depth: number, both = false): ItemHole => ({ id: genId('ih'), side, u, v, d, depth, ...(both ? { both } : {}) });
/** İlk açılışta gelen TEMSİLİ parçalar (her moddan: denemek için — modelini yükleyince gerçeğine döner). */
function seedItems(): SceneItem[] {
  const mk = (id: string, name: string, cat: string, mode: ItemMode, size: Vec3, more: Partial<SceneItem> = {}, k = 0): SceneItem =>
    normalizeItem({ ...newItem(mode, cat, name), id: `item-seed-${id}`, size, createdAt: Date.now() + k, ...more });
  return [
    mk('oven', 'Built-in oven 60', 'ic-inside', 'volume', [595, 595, 550], { fit: [fitOf(true), fitOf(false, -1), fitOf(false, 1)] }, 0),
    mk('bin', 'Waste bin', 'ic-inside', 'volume', [250, 400, 420], { fit: [fitOf(false, 0), fitOf(false, -1), fitOf(false, 1, 40)] }, 1),
    mk('rail', 'Hanging rail Ø25', 'ic-rails', 'bar', [800, 25, 25], { rep: 'cylX', holes: [hole('x-', 0, 0, 5, 12, true)] }, 2),
    mk('led', 'LED strip', 'ic-light', 'face', [500, 6, 12], { fit: [fitOf(true, 0, 0, 20), fitOf(false, -1), fitOf(false, 1, 40)] }, 3),
    mk('spot', 'Spot light Ø65', 'ic-light', 'face', [65, 10, 65], { rep: 'cylY', cuts: [{ id: genId('ic'), side: 'y-', shape: 'circle', u: 0, v: 0, w: 58, h: 58, depth: 12 }] }, 4),
    mk('tray', 'Cutlery tray', 'ic-drawer', 'drawer', [450, 50, 450], {}, 5),
    mk('dish', 'Dishwasher 60', 'ic-appl', 'module', [598, 820, 570], {}, 6),
    mk('fridge', 'Fridge 60', 'ic-appl', 'module', [600, 1850, 650], {}, 7),
    mk('coffee', 'Coffee machine', 'ic-top', 'top', [240, 340, 380], {}, 8),
    mk('picture', 'Picture 50 × 70', 'ic-wall', 'wall', [500, 700, 25], { elev: 1300 }, 9),
    mk('clock', 'Wall clock Ø30', 'ic-wall', 'wall', [300, 300, 40], { rep: 'cylZ', elev: 1800 }, 10),
    mk('socket', 'Socket', 'ic-wall', 'wall', [80, 80, 12], { elev: 1100 }, 11),
  ];
}
/** HAZIR CİHAZLAR: [ad (paketteki model), katalog adı, ölçü W·H·D (kulp dahil), kaynak?]. Bulaşık makineleri ve solo buzdolapları modül gibi, ankastre
 *  buzdolabı · fırın · mikrodalga hacmin içine yerleşir. Ölçüler Türkiye'de satılan cihazların ölçü sınıfları (tam ankastre 815 × 598 × 550, yarı
 *  ankastre 815 × 598 × 573, solo 845 × 600 × 600, fırın 595 × 594, mikrodalga 382 × 594, ankastre buzdolabı 1772'lik niş). */
const APPLIANCE_REV = 1;
const APPL_CATS: Array<[string, string]> = [['ic-dish', 'Dishwashers'], ['ic-fridge', 'Fridges'], ['ic-oven', 'Ovens & microwaves']];
const ccBy = (what: string, who: string) => `“${what}” by ${who} (Sketchfab), CC BY 4.0 — adapted`;
const APPLIANCES: Array<{ cat: string; mode: ItemMode; lip?: ItemLip; list: Array<[string, string, Vec3, string?]> }> = [
  { cat: 'ic-dish', mode: 'module', list: [
    ['dw-full-60', 'Fully integrated 60', [598, 815, 550]], ['dw-full-45', 'Fully integrated 45', [448, 815, 550]],
    ['dw-semi-60-inox', 'Semi-integrated 60 inox', [598, 815, 573]], ['dw-semi-60-black', 'Semi-integrated 60 black', [598, 815, 573]], ['dw-semi-60-white', 'Semi-integrated 60 white', [598, 815, 573]], ['dw-semi-45-inox', 'Semi-integrated 45 inox', [448, 815, 573]],
    ['dw-solo-60-white', 'Freestanding 60 white', [600, 845, 600]], ['dw-solo-60-inox', 'Freestanding 60 inox', [600, 845, 600]], ['dw-solo-60-dark', 'Freestanding 60 dark inox', [600, 845, 600]],
  ] },
  { cat: 'ic-fridge', mode: 'volume', list: [['fridge-in-combi', 'Built-in fridge-freezer 178', [541, 1772, 548]], ['fridge-in-single', 'Built-in fridge 178', [541, 1772, 548]]] },
  { cat: 'ic-fridge', mode: 'module', list: [
    ['fridge-combi-60-inox', 'Bottom freezer 60 inox', [600, 1860, 660]], ['fridge-combi-70-white', 'Bottom freezer 70 white', [700, 1930, 745]], ['fridge-combi-70-black', 'Bottom freezer 70 black glass', [700, 1930, 745]],
    ['fridge-top', 'Top freezer 84 inox', [840, 1840, 740], ccBy('Refrigerator - Grey Polished Metal', 'Glowbox 3D')], ['fridge-sbs', 'Side by side 91 inox', [908, 1790, 710], ccBy('Modern Fridge', 'dylanheyes')], ['fridge-four-91', 'Four doors 91 black glass', [910, 1830, 731]],
  ] },
  { cat: 'ic-oven', mode: 'volume', lip: { x: 17, b: 6, t: 14, z: 65 }, list: [
    ['oven-bosch-hbg636', 'Bosch HBG636 oven', [594, 595, 592], ccBy('Kitchen', 'SIMPL')], ['oven-60-inox', 'Oven 60 inox', [594, 595, 592]], ['oven-60-black', 'Oven 60 black glass', [594, 595, 592]], ['oven-60-white', 'Oven 60 white glass', [594, 595, 592]],
    ['oven-60-rustic', 'Oven 60 rustic cream', [594, 595, 592]], ['oven-45-compact', 'Compact oven 45', [594, 455, 592]],
  ] },
  { cat: 'ic-oven', mode: 'volume', lip: { x: 17, b: 10, t: 10, z: 15 }, list: [['micro-bosch-bfl634', 'Bosch BFL634 microwave', [594, 382, 318], ccBy('Kitchen', 'SIMPL')]] },
  { cat: 'ic-oven', mode: 'volume', lip: { x: 17, b: 10, t: 10, z: 20 }, list: [['micro-38-inox', 'Microwave 38 inox', [594, 382, 320]], ['micro-38-white', 'Microwave 38 white', [594, 382, 320]]] },
];
function applianceItems(): SceneItem[] {
  let k = 0;
  return APPLIANCES.flatMap(g => g.list.map(([m, name, size, credit]) => normalizeItem({ ...newItem(g.mode, g.cat, name), id: `item-ap-${m}`, modelId: `ap:${m}`, size, createdAt: Date.now() + k++, ...(g.lip ? { lip: g.lip } : {}), ...(credit ? { credit } : {}) })));
}
const SEED_KEY = 'yago.items.seeded';
let _saveJob: Promise<void> = Promise.resolve();
function persist(what: 'list' | 'cats'): void {
  const s = iget();
  _saveJob = _saveJob.then(() => libraryPut('settings', what === 'list' ? { id: SCENE_ITEMS_ID, list: s.list } : { id: SCENE_ITEM_CATS_ID, list: s.cats, pack: APPLIANCE_REV })).catch(e => console.warn('[YAGO][AKSESUAR] katalog kaydedilemedi:', e));
}
/** Kütüphane açılışı (AccessoryService.readAccessoryLibrary çağırır): kayıtlar bugünkü biçime; ilk açılışta başlıklar + temsili parçalar. */
export async function loadItemLibrary(rec: { list?: SceneItem[] } | undefined, catRec: { list?: ItemCat[]; /** eklenmiş hazır cihaz sürümü */ pack?: number } | undefined): Promise<void> {
  let cats = Array.isArray(catRec?.list) ? catRec!.list!.filter(c => c && c.id) : [], list = Array.isArray(rec?.list) ? rec!.list!.filter(x => x && x.id).map(normalizeItem) : [];
  let seeded = false;
  try { seeded = localStorage.getItem(SEED_KEY) === '1'; } catch { /* özel kip */ }
  const first = !rec && !catRec && !seeded;
  if (!cats.length) cats = CAT_SEED.map(([id, name], order) => ({ id, name, order }));
  if (first) list = seedItems();
  // Hazır cihazlar bir kez eklenir (sonradan silinen geri gelmez); yerlerini aldıkları, elle değiştirilmemiş temsili kutular kalkar.
  const more = (catRec?.pack ?? 0) < APPLIANCE_REV;
  if (more) {
    const old = new Set(['item-seed-oven', 'item-seed-dish', 'item-seed-fridge']);
    list = list.filter(x => !(old.has(x.id) && !x.modelId && !x.updatedAt));
    list = [...list, ...applianceItems().filter(a => !list.some(x => x.id === a.id))];
    const low = cats.reduce((m, c) => Math.min(m, c.order), 0);
    cats = [...APPL_CATS.filter(([id]) => !cats.some(c => c.id === id)).map(([id, name], i) => ({ id, name, order: low - APPL_CATS.length + i })), ...cats];
    if (!list.some(x => x.cat === 'ic-appl')) cats = cats.filter(c => c.id !== 'ic-appl');
  }
  iset({ loaded: true, cats, list, openCat: sortedItemCats(cats)[0]?.id ?? null, selId: null });
  if (first || !catRec || more) { persist('cats'); if (first || more) persist('list'); }
  try { localStorage.setItem(SEED_KEY, '1'); } catch { /* özel kip */ }
  await _saveJob;
}
export async function saveItem(it: SceneItem): Promise<SceneItem> {
  const next = normalizeItem({ ...it, updatedAt: Date.now() });
  iset(s => ({ list: s.list.some(x => x.id === next.id) ? s.list.map(x => (x.id === next.id ? next : x)) : [...s.list, next], selId: next.id, openCat: itemCatOf(next, s.cats) }));
  persist('list'); await _saveJob;
  return next;
}
/** Kullanılan model dosyaları: katalog kayıtları + sahnedeki yerleşmiş parçalar (AccessoryService.pruneUnusedAccessoryModels de sorar). */
export function itemModelIds(): string[] {
  const of = (d: SceneItem) => [d.modelId, d.leftId, d.rightId].filter((x): x is string => !!x), out = new Set<string>(iget().list.flatMap(of));
  for (const b of useAppStore.getState().shapes) if (b.type !== 'panel') for (const p of bodyItemsOf(b)) for (const id of of(p.def)) out.add(id);
  return [...out];
}
/** Hiçbir kayıtta / sahnede kalmayan model dosyasını siler (yalnız verilenleri: başka düzenleyicilerin taslaklarına dokunmaz). */
export async function dropItemModels(ids: Array<string | null | undefined>): Promise<void> {
  const st = useAppStore.getState(), used = new Set([...itemModelIds(), ...st.legModels.flatMap(l => l.parts.map(p => p.modelId)), ...st.connectors.flatMap(c => c.parts.map(p => p.modelId)), ...st.handles.flatMap(h => (h.modelId ? [h.modelId] : []))]);
  for (const id of new Set(ids)) if (id && !used.has(id)) await deleteAccessoryModel(id);
}
export async function deleteItem(id: string): Promise<void> {
  const cur = iget().list.find(x => x.id === id); if (!cur) return;
  iset(s => ({ list: s.list.filter(x => x.id !== id), selId: s.selId === id ? null : s.selId }));
  persist('list'); await _saveJob;
  await dropItemModels([cur.modelId, cur.leftId, cur.rightId]);
}
export async function duplicateItem(id: string): Promise<void> {
  const s = iget(), src = s.list.find(x => x.id === id); if (!src) return;
  const used = new Set(s.list.map(x => x.name));
  let name = `${src.name} copy`; for (let i = 2; used.has(name); i++) name = `${src.name} copy ${i}`;
  await saveItem({ ...cloneJson(src), id: genId('item'), name, createdAt: Date.now(), holes: src.holes.map(h => ({ ...h, id: genId('ih') })), cuts: src.cuts.map(c => ({ ...c, id: genId('ic') })) });
}
export function addItemCat(name = 'New heading'): ItemCat {
  const s = iget(), c: ItemCat = { id: genId('icat'), name, order: s.cats.reduce((m, x) => Math.max(m, x.order), -1) + 1 };
  iset({ cats: [...s.cats, c], openCat: c.id }); persist('cats');
  return c;
}
export function renameItemCat(id: string, name: string): void {
  const n = name.replace(/\s+/g, ' ').trim().slice(0, 40); if (!n) return;
  iset(s => ({ cats: s.cats.map(c => (c.id === id ? { ...c, name: n } : c)) })); persist('cats');
}
/** Yalnız boş başlık silinir. */
export function deleteItemCat(id: string): boolean {
  const s = iget();
  if (s.cats.length < 2 || s.list.some(x => itemCatOf(x, s.cats) === id)) return false;
  const cats = s.cats.filter(c => c.id !== id);
  iset({ cats, openCat: s.openCat === id ? sortedItemCats(cats)[0]?.id ?? null : s.openCat }); persist('cats');
  return true;
}

// ═════════════════════════════════════════ PARÇANIN AĞI (model + duruş · temsili biçim · askı borusunun üç parçası) ═════════════════════════════════════════
let _rep: Record<ItemRep, THREE.BufferGeometry> | null = null;
function repGeo(k: ItemRep): THREE.BufferGeometry {
  _rep ??= {
    box: new THREE.BoxGeometry(1, 1, 1), cylY: new THREE.CylinderGeometry(0.5, 0.5, 1, 40),
    cylX: new THREE.CylinderGeometry(0.5, 0.5, 1, 40).rotateZ(Math.PI / 2), cylZ: new THREE.CylinderGeometry(0.5, 0.5, 1, 40).rotateX(Math.PI / 2),
  };
  return _rep[k];
}
/** Model ağı (taban y = 0, XZ ortalı) → duruşu uygulanmış, ORTASI orijinde kutu: matris + duruştaki ölçü. */
export function orientModel(turn: Vec3, msize: Vec3): { m: THREE.Matrix4; size: Vec3 } {
  const q = Math.PI / 2, R = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(turn[0] * q, turn[1] * q, turn[2] * q, 'ZYX'));
  const s = new THREE.Vector3(...msize).applyMatrix4(R);
  return { m: R.multiply(new THREE.Matrix4().makeTranslation(0, -msize[1] / 2, 0)), size: [Math.abs(s.x), Math.abs(s.y), Math.abs(s.z)].map(r1) as Vec3 };
}
type Piece = { geo: THREE.BufferGeometry; m: THREE.Matrix4; size: Vec3; mats?: THREE.Material[] };
/** Model hazırsa parçası; kaydı silinmişse null ('missing'), yükleniyorsa 'wait'. */
function modelPiece(id: string | null | undefined, turn: Vec3): Piece | 'wait' | null {
  if (!id) return null;
  const g = accessoryGeometryNow(id);
  if (!g) return (isPackModel(id) ? !packModelMissing(id) : useAppStore.getState().accessoryModels.some(m => m.id === id)) ? 'wait' : null;
  const o = orientModel(turn, g.size);
  return { geo: g.look?.geo ?? g.geo, m: o.m, size: o.size, mats: g.look?.mats };
}
/** Modelin duruştaki ölçüsü (düzenleyici: "ölçüyü modelden al"); askı borusunda uç parçalarıyla birlikte toplam en. */
export function itemNaturalSize(def: Pick<SceneItem, 'modelId' | 'turn' | 'leftId' | 'rightId' | 'mode'>): Vec3 | null {
  const mid = modelPiece(def.modelId, def.turn); if (!mid || mid === 'wait') return null;
  if (def.mode !== 'bar') return mid.size;
  const L = modelPiece(def.leftId, def.turn), R = modelPiece(def.rightId, def.turn) ?? L;
  return [r1(mid.size[0] + (L && L !== 'wait' ? L.size[0] : 0) + (R && R !== 'wait' ? R.size[0] : 0)), mid.size[1], mid.size[2]];
}
/** Parçanın ağları, parça çerçevesinde (orijin = kutunun ortası, ölçü = `size`). Model yükleniyorsa null (hazır olunca onAccessoryGeometry haber verir). */
export function itemParts(def: SceneItem, size: Vec3): ItemPart[] | null {
  const mid = modelPiece(def.modelId, def.turn);
  if (mid === 'wait') return null;
  const fill = (p: Piece | null, sx: number, sy: number, sz: number, cx: number, key: string, mirror = false): ItemPart => {
    const S = new THREE.Matrix4().makeScale(mirror ? -sx : sx, sy, sz).setPosition(cx, 0, 0);
    return p ? { key, geo: p.geo, m: S.multiply(p.m), mirror, mats: p.mats } : { key, geo: repGeo(def.rep), m: S, mirror };
  };
  const ratio = (v: number, b: number) => (b > 1e-6 ? v / b : 1);
  if (def.mode !== 'bar') return [fill(mid, mid ? ratio(size[0], mid.size[0]) : size[0], mid ? ratio(size[1], mid.size[1]) : size[1], mid ? ratio(size[2], mid.size[2]) : size[2], 0, 'm')];
  const L = modelPiece(def.leftId, def.turn), Rr = modelPiece(def.rightId, def.turn);
  if (L === 'wait' || Rr === 'wait') return null;
  const R = Rr ?? L, mirrorR = !Rr && !!L;
  // Uç parçalar doğal ölçüsünde (orta parçanın Y ölçeğiyle birlikte büyür), orta parça aradaki boyu doldurur.
  const ky = mid ? ratio(size[1], mid.size[1]) : 1, kz = mid ? ratio(size[2], mid.size[2]) : 1;
  const wl = L ? L.size[0] * ky : 0, wr = R ? R.size[0] * ky : 0, len = Math.max(1, size[0] - wl - wr), out: ItemPart[] = [];
  out.push(fill(mid, mid ? ratio(len, mid.size[0]) : len, mid ? ky : size[1], mid ? kz : size[2], (wl - wr) / 2, 'm'));
  if (L) out.push(fill(L, ky, ky, kz, -size[0] / 2 + wl / 2, 'l'));
  if (R) out.push(fill(R, ky, ky, kz, size[0] / 2 - wr / 2, 'r', mirrorR));
  return out;
}

// ═════════════════════════════════════════ YUVA + ÇÖZÜM ═════════════════════════════════════════
const NONE: PlacedItem[] = [];
export function bodyItemsOf(body: { parameters?: Record<string, unknown> } | null | undefined): PlacedItem[] {
  const l = body?.parameters?.items;
  return Array.isArray(l) ? l as PlacedItem[] : NONE;
}
export const isItemBody = (s: { parameters?: Record<string, unknown> } | null | undefined): boolean => !!s?.parameters?.itemBody;
export const placedOf = (shapeId: string | null | undefined, id: string | null | undefined, st = useAppStore.getState()): PlacedItem | null =>
  (shapeId && id ? bodyItemsOf(shapeById(shapeId, st.shapes)).find(p => p.id === id) ?? null : null);
/** Çekmece kasasının İÇİ (dolabın gövde-yerelinde): kasanın kutusu − duvar kalınlıkları − taban. */
function drawerSlot(body: Shape, h: Extract<ItemHost, { kind: 'drawer' }>, st = useAppStore.getState()): ItemSlot | null {
  const unit = st.drawerUnits.find(u => u.shapeId === body.id && u.doorGroupId === h.groupId && u.leafId === h.leafId); if (!unit) return null;
  const s = solveDrawerUnit(unit, st), bx = s.box; if (!bx) return null;
  const cfg = st.drawerBoxes.find(b => b.id === unit.boxId)?.config, t = (k: 'left' | 'right' | 'front' | 'back') => (cfg?.parts[k]?.on ? cfg.parts[k].thickness : 0);
  const min = [...bx.min] as Vec3, max = [...bx.max] as Vec3, u = s.u, a = s.axis, side = Math.max(t('left'), t('right'));
  min[u] += side; max[u] -= side;
  if (s.side > 0) { max[a] -= t('front'); min[a] += t('back'); } else { min[a] += t('front'); max[a] -= t('back'); }
  min[1] += cfg?.bottom.on ? (cfg.bottom.start || 0) + cfg.bottom.thickness : 0;
  if ([0, 1, 2].some(i => max[i] - min[i] < 5)) return null;
  const front = dirOf(a, s.side), right: AxisDir = front === 'z+' ? 'x+' : front === 'z-' ? 'x-' : front === 'x+' ? 'z-' : 'z+';
  return { box: boxOf(min, max), f: [right, 'y+', front] };
}
export function slotOf(body: Shape, it: PlacedItem, st = useAppStore.getState()): ItemSlot | null {
  const h = it.host;
  if (h.kind === 'own') { const b = bodyLocalBox(body); return b ? { box: b, f: ['x+', 'y+', 'z+'] } : null; }
  if (h.kind === 'drawer') return drawerSlot(body, h, st);
  return { box: h.box, f: h.f };
}
/** Yuvanın, çerçeve eksenlerindeki aralığı: [alt, üst] (eksen ters bakıyorsa işaret değişir). */
function span(slot: ItemSlot, f: ItemFrame, i: number): [number, number] {
  const a = axisOf(f[i]), s = signOf(f[i]);
  return s > 0 ? [slot.box.min[a], slot.box.max[a]] : [-slot.box.max[a], -slot.box.min[a]];
}
/** Parçayı yuvaya oturtur: eksen başına kural → ölçü + merkez. Kendi gövdesinde parça gövdeyi doldurur. */
export function solveInSlot(def: SceneItem, slot: ItemSlot, fitsIn: ItemFits | undefined, spin = 0, own = false): ItemSolve {
  const f = spinFrame(slot.f, spin), fits = (own ? [fitOf(true), fitOf(true), fitOf(true)] : fitsIn ?? def.fit) as ItemFits;
  const size: Vec3 = [0, 0, 0], center: Vec3 = [0, 0, 0], inner: Vec3 = [0, 0, 0], lip = own ? undefined : def.lip, over: Vec3 = [2 * (lip?.x ?? 0), (lip?.b ?? 0) + (lip?.t ?? 0), lip?.z ?? 0], shift: Vec3 = [0, ((lip?.t ?? 0) - (lip?.b ?? 0)) / 2, over[2] / 2];
  for (let i = 0; i < 3; i++) {
    const [lo, hi] = span(slot, f, i), ft = fits[i], w = Math.max(1, ft.grow ? hi - lo - 2 * ft.gap : def.size[i] - over[i]);
    const c = ft.grow || ft.at === 0 ? (lo + hi) / 2 + ft.off : ft.at < 0 ? lo + w / 2 + ft.off : hi - w / 2 - ft.off;
    // Yuvaya gövdesi oturur; önün taşan kısmı ölçüye eklenir (yanlarda ortalı, altta / üstte kendi payı, derinlikte öne doğru).
    inner[i] = r1(w); size[i] = r1(w + over[i]); center[axisOf(f[i])] += signOf(f[i]) * (c + shift[i]);
  }
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...AX[f[0]]), new THREE.Vector3(...AX[f[1]]), new THREE.Vector3(...AX[f[2]])).setPosition(center[0], center[1], center[2]);
  const half: Vec3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) half[axisOf(f[i])] = size[i] / 2;
  return { slot, f, size, inner, center: center.map(r1) as Vec3, m, box: boxOf(center.map((c, i) => c - half[i]) as Vec3, center.map((c, i) => c + half[i]) as Vec3), fits };
}
export function solveItem(body: Shape, it: PlacedItem, st = useAppStore.getState()): ItemSolve | null {
  const slot = slotOf(body, it, st);
  return slot ? solveInSlot(it.def, slot, it.fit, it.spin, it.host.kind === 'own') : null;
}

// ═════════════════════════════════════════ DELİKLER · CEPLER (motorun kesicileri) ═════════════════════════════════════════
const THROUGH = 80, MOUTH = 1;
type V = THREE.Vector3;
const v3 = (p: V): Vec3 => [p.x, p.y, p.z];
const keyOf = (...v: Array<number | string | Vec3>) => v.map(x => (Array.isArray(x) ? x.map(r1).join(',') : typeof x === 'number' ? r1(x) : x)).join('|');
/** Yüzdeki nokta (parça çerçevesi): yüz ekseninde kutunun yüzü, düzlemde ortadan (u, v). */
function sidePoint(size: Vec3, side: AxisDir, u: number, v: number): { p: V; n: V; eu: V; ev: V } {
  const ax = sideAxes(side), p = new THREE.Vector3(), n = new THREE.Vector3(), eu = new THREE.Vector3(), ev = new THREE.Vector3();
  p.setComponent(ax.a, ax.s * size[ax.a] / 2); p.setComponent(ax.u, u); p.setComponent(ax.v, v);
  n.setComponent(ax.a, ax.s); eu.setComponent(ax.u, 1); ev.setComponent(ax.v, 1);
  return { p, n, eu, ev };
}
const sidesOf = (side: AxisDir, both?: boolean): AxisDir[] => (both ? [side, neg(side)] : [side]);
/** Yerleşmiş parçanın delikleri ve cepleri, GÖVDE-YEREL kesiciler olarak. */
export function placedCuts(shapeId: string, it: PlacedItem, s: ItemSolve): { holes: HoleCutter[]; solids: ConnSolidCut[] } {
  const holes: HoleCutter[] = [], solids: ConnSolidCut[] = [], R = new THREE.Matrix3().setFromMatrix4(s.m);
  const at = (q: V) => q.clone().applyMatrix4(s.m), dir = (q: V) => q.clone().applyMatrix3(R).normalize();
  for (const h of it.def.holes) for (const sd of sidesOf(h.side, h.both)) {
    if (!(h.d > 0)) continue;
    const sp = sidePoint(s.size, sd, h.u, h.v), c = at(sp.p), d = dir(sp.n);
    holes.push(holeCutterOf({ center: v3(c), dir: v3(d), radius: h.d / 2, depth: h.depth > 0 ? h.depth : THROUGH }, [0, 0, 0], `${it.id}:${h.id}:${sd}@${v3(c).map(r1).join(',')}`,
      { kind: 'item', shapeId, itemId: it.id, holeId: h.id }));
  }
  for (const c of it.def.cuts) for (const sd of sidesOf(c.side, c.both)) {
    const depth = c.depth > 0 ? c.depth : THROUGH, sp = sidePoint(s.size, sd, c.u, c.v), o = at(sp.p), d = dir(sp.n), nOut = v3(d.clone().negate());
    const lifted = (p: V) => p.clone().addScaledVector(d, -MOUTH), deep = (p: V) => p.clone().addScaledVector(d, depth);
    const around = (pts: V[], pad: number): CavityBox => { const b = new THREE.Box3().setFromPoints(pts).expandByScalar(pad); return boxOf(v3(b.min), v3(b.max)); };
    if (c.shape === 'circle') {
      const r = c.w / 2;
      solids.push({ key: keyOf('ic', v3(o), r, depth, v3(d)), box: around([lifted(o), deep(o)], r), spec: { k: 'cyl', start: v3(lifted(o)), dir: v3(d), r, len: depth + MOUTH } });
    } else {
      const eu = dir(sp.eu), ev = dir(sp.ev), pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => o.clone().addScaledVector(eu, a * c.w / 2).addScaledVector(ev, b * c.h / 2));
      // Köşe sırası kesicinin beklediği yönde (dışa bakan normale göre saat yönünün tersi).
      const ccw = new THREE.Vector3().crossVectors(pts[1].clone().sub(pts[0]), pts[2].clone().sub(pts[1])).dot(d) < 0;
      const loop = (ccw ? pts : [...pts].reverse()).map(v3);
      solids.push({ key: keyOf('ip', ...loop, depth, v3(d)), box: around([...pts.map(lifted), ...pts.map(deep)], 0.01), spec: { k: 'prism', pts: loop, nOut, lift: MOUTH, len: depth } });
    }
  }
  return { holes, solids };
}
const _cuts = new WeakMap<object, { geo: unknown; units: unknown; out: { holes: HoleCutter[]; solids: ConnSolidCut[] } }>();
const NO_CUTS = { holes: [] as HoleCutter[], solids: [] as ConnSolidCut[] };
/** Gövdenin bütün yerleşmiş parçalarının kesicileri (parça listesi + gövde ağı değişene dek saklanır). Çekmecenin içindeki parça dolabı delmez. */
function bodyCuts(body: Shape, st = useAppStore.getState()): { holes: HoleCutter[]; solids: ConnSolidCut[] } {
  const list = bodyItemsOf(body);
  if (!list.length || !list.some(p => p.host.kind !== 'drawer' && (p.def.holes.length || p.def.cuts.length))) return NO_CUTS;
  const hit = _cuts.get(list);
  if (hit && hit.geo === body.geometry && hit.units === st.drawerUnits) return hit.out;
  const out = { holes: [] as HoleCutter[], solids: [] as ConnSolidCut[] };
  for (const it of list) {
    if (it.host.kind === 'drawer' || (!it.def.holes.length && !it.def.cuts.length)) continue;
    const s = solveItem(body, it, st); if (!s) continue;
    const c = placedCuts(body.id, it, s); out.holes.push(...c.holes); out.solids.push(...c.solids);
  }
  _cuts.set(list, { geo: body.geometry, units: st.drawerUnits, out });
  return out;
}
const parentOf = (panel: { parameters?: Record<string, unknown> }, st: ReturnType<typeof useAppStore.getState>): Shape | undefined => shapeById(String(panel.parameters?.parentShapeId ?? ''), st.shapes);
/** MOTOR: panelin gövdesindeki aksesuar delikleri (motor yalnız panele değenleri keser). */
export function itemHoleCuttersFor(panel: { parameters?: Record<string, unknown> }, st = useAppStore.getState()): HoleCutter[] {
  const body = parentOf(panel, st);
  return body ? bodyCuts(body, st).holes : NO_CUTS.holes;
}
/** MOTOR: panelin gövdesindeki aksesuar cepleri (dikdörtgen prizma / silindir katıları). */
export function itemSolidCutsFor(panel: { parameters?: Record<string, unknown> }, st = useAppStore.getState()): ConnSolidCut[] {
  const body = parentOf(panel, st);
  return body ? bodyCuts(body, st).solids : NO_CUTS.solids;
}
/** MOTOR: panele DEĞEN ceplerin imzası (değişince yalnız o panel yeniden kesilir). */
export function itemCutSig(panel: { parameters?: Record<string, unknown>; geometry?: THREE.BufferGeometry }, st = useAppStore.getState()): string {
  const solids = itemSolidCutsFor(panel, st); if (!solids.length) return '';
  const pb = localBboxOf(panel.geometry); if (!pb) return '';
  const hit = solids.filter(c => [0, 1, 2].every(a => c.box.min[a] <= pb.max.getComponent(a) + 0.5 && c.box.max[a] >= pb.min.getComponent(a) - 0.5));
  return hit.length ? `|I${hit.map(c => c.key).sort().join(';')}` : '';
}

// ═════════════════════════════════════════ SAHNEDE SEÇME HESABI (ışın → hacim · panel yüzü · çekmece · yerleşmiş parça) ═════════════════════════════════════════
export interface LocalRay { o: Vec3; d: Vec3 }
export function bodyRay(body: Shape, ro: Vec3, rd: Vec3): LocalRay {
  const inv = getShapeMatrix(body).invert(), o = new THREE.Vector3(...ro).applyMatrix4(inv), d = new THREE.Vector3(...ro).add(new THREE.Vector3(...rd)).applyMatrix4(inv).sub(o).normalize();
  return { o: v3(o), d: v3(d) };
}
/** Işın–kutu (dilim sınaması): giriş t'si, giriş yüzünün ekseni ve dışa bakan yönü; ışın kutunun içinden başlıyorsa t = 0. */
export function rayBox(o: Vec3, d: Vec3, b: CavityBox): { t: number; axis: 0 | 1 | 2; sign: 1 | -1 } | null {
  let t0 = -Infinity, t1 = Infinity, axis: 0 | 1 | 2 = 0, sign: 1 | -1 = 1;
  for (const a of [0, 1, 2] as const) {
    if (Math.abs(d[a]) < 1e-9) { if (o[a] < b.min[a] || o[a] > b.max[a]) return null; continue; }
    const ta = (b.min[a] - o[a]) / d[a], tb = (b.max[a] - o[a]) / d[a], near = Math.min(ta, tb), far = Math.max(ta, tb);
    if (near > t0) { t0 = near; axis = a; sign = d[a] > 0 ? -1 : 1; }
    t1 = Math.min(t1, far);
  }
  return t1 >= Math.max(t0, 0) ? { t: Math.max(t0, 0), axis, sign } : null;
}
/** Aksesuar alabilen gövdeler: dolaplar (panel / çekmece kasası / aksesuarın kendi gövdesi değil). Düzenleme odağında yalnız odaktaki dolap. */
export function hostBodies(st = useAppStore.getState()): Shape[] {
  const focus = st.focusId ?? st.tempBodyId;
  return st.shapes.filter(s => s.type !== 'panel' && !s.parameters?.drawerUnitId && !s.parameters?.drawerHost && !isItemBody(s) && !s.isReferenceBox && s.isolated !== false && (!focus || s.id === focus));
}
/** Dolabın serbest hacim ızgarası (şekil listesi değişene dek saklanır). Arkalık da sınırdır (raf / dikme hacmi gibi). */
type Grid = NonNullable<ReturnType<typeof gridForObstacles>>;
let _grids: { shapes: Shape[]; map: Map<string, Grid | null> } | null = null;
function gridOf(body: Shape, st = useAppStore.getState()): Grid | null {
  if (!_grids || _grids.shapes !== st.shapes) _grids = { shapes: st.shapes, map: new Map() };
  let g = _grids.map.get(body.id);
  if (g === undefined) { try { g = gridForObstacles(body, collectObstacles(body, st.shapes, () => true, backPickObstacle)); } catch { g = null; } _grids.map.set(body.id, g ?? null); }
  return g ?? null;
}
/** Işının girdiği en yakın dolap + gövde-yerel ışın. */
function nearestBody(ro: Vec3, rd: Vec3, st = useAppStore.getState()): { body: Shape; ray: LocalRay; t: number; box: CavityBox } | null {
  let best: { body: Shape; ray: LocalRay; t: number; box: CavityBox } | null = null;
  for (const body of hostBodies(st)) {
    const box = bodyLocalBox(body); if (!box) continue;
    const ray = bodyRay(body, ro, rd), hit = rayBox(ray.o, ray.d, box);
    if (hit && (!best || hit.t < best.t)) best = { body, ray, t: hit.t, box };
  }
  return best;
}
export interface CavityHit { shapeId: string; cands: CavityPick[]; /** ışının hacme girdiği nokta (gövde-yerel) */ at: Vec3 }
/** İmlecin altındaki dolabın serbest hacimleri (ışın boyunca, kutu biçimli adaylar). */
export function pickCavityAt(ro: Vec3, rd: Vec3, st = useAppStore.getState()): CavityHit | null {
  const hit = nearestBody(ro, rd, st); if (!hit) return null;
  const grid = gridOf(hit.body, st); if (!grid) return null;
  const cands = rayCavityCandidates(hit.ray.o, hit.ray.d, grid, 20, 'shelf').filter(c => c.shape === 'box' && !c.fit);
  const seen = new Set<string>(), uniq = cands.filter(c => { const k = [...c.bbox.min, ...c.bbox.max].map(n => Math.round(n)).join(','); if (seen.has(k)) return false; seen.add(k); return true; });
  return uniq.length ? { shapeId: hit.body.id, cands: uniq, at: uniq[0].at ?? uniq[0].seed } : null;
}
const fracIn = (p: Vec3, b: CavityBox): Vec3 => [0, 1, 2].map(i => (b.max[i] - b.min[i] > 1e-6 ? (p[i] - b.min[i]) / (b.max[i] - b.min[i]) : 0.5)) as Vec3;
const mid = (b: CavityBox): Vec3 => [0, 1, 2].map(i => (b.min[i] + b.max[i]) / 2) as Vec3;
/** Hacim → yuva. `side` yoksa parça hacmin içine oturur (X en · Y yukarı · Z öne); varsa o yüze (Y yüzeyden dışarı). Tavanda ve dolabın altında
 *  parça öne-arkaya uzanan eksen çevresinde baş aşağı döner: Z yine ÖNE bakar ("önden 40 mm" her yüzde aynı anlama gelir). */
export function cavityHost(body: Shape, cavity: CavityBox, side?: FaceSide): Extract<ItemHost, { kind: 'slot' }> {
  const { front, right } = bodyDirs(body), back = neg(front), left = neg(right), bb = bodyLocalBox(body) ?? cavity;
  const f: ItemFrame = side === 'top' ? [left, 'y-', front] : side === 'left' ? [front, right, 'y+'] : side === 'right' ? [back, left, 'y+'] : side === 'back' ? [right, front, 'y-'] : [right, 'y+', front];
  return { kind: 'slot', box: boxOf(cavity.min, cavity.max), f, frac: fracIn(mid(cavity), bb), ...(side ? { side } : {}) };
}
/** Dolabın ALTI (dışarıdan): gövdenin alt yüzü, aşağı doğru 400 mm'lik yuva. */
export function underHost(body: Shape): Extract<ItemHost, { kind: 'slot' }> | null {
  const bb = bodyLocalBox(body); if (!bb) return null;
  const { front, right } = bodyDirs(body);
  return { kind: 'slot', box: boxOf([bb.min[0], bb.min[1] - 400, bb.min[2]], [bb.max[0], bb.min[1], bb.max[2]]), f: [neg(right), 'y-', front], side: 'under' };
}
export interface FaceHit { shapeId: string; host: Extract<ItemHost, { kind: 'slot' }>; /** tıklanan nokta (gövde-yerel) */ at: Vec3; label: string }
/** İmlecin altındaki PANEL YÜZÜ (kapaklar sayılmaz: kapalı kapağın arkasındaki yüze de tıklanır). Yuva = yüzün dikdörtgeni, dışarı doğru 400 mm. */
export function pickPanelFaceAt(ro: Vec3, rd: Vec3, st = useAppStore.getState()): FaceHit | null {
  let best: { body: Shape; box: CavityBox; t: number; axis: 0 | 1 | 2; sign: 1 | -1; ray: LocalRay; name: string } | null = null;
  for (const body of hostBodies(st)) {
    const bb = bodyLocalBox(body); if (!bb) continue;
    const ray = bodyRay(body, ro, rd);
    if (!rayBox(ray.o, ray.d, boxOf(bb.min.map(v => v - 60) as Vec3, bb.max.map(v => v + 60) as Vec3))) continue;
    for (const p of childPanelsOf(body.id, st.shapes)) {
      if (p.parameters?.doorGroupId) continue;
      const box = panelLocalBox(p, body); if (!box) continue;
      const hit = rayBox(ray.o, ray.d, box);
      if (hit && hit.t > 1e-6 && (!best || hit.t < best.t)) best = { body, box, ray, name: String(st.virtualFaces.find(f => f.id === p.parameters?.virtualFaceId)?.description ?? 'panel'), ...hit };
    }
  }
  if (!best) return null;
  const { box, axis: a, sign: s, ray } = best, at = [0, 1, 2].map(i => ray.o[i] + ray.d[i] * best!.t) as Vec3;
  const min = [...box.min] as Vec3, max = [...box.max] as Vec3, face = s > 0 ? box.max[a] : box.min[a];
  if (s > 0) { min[a] = face; max[a] = face + 400; } else { max[a] = face; min[a] = face - 400; }
  const [p, q] = ([0, 1, 2] as const).filter(i => i !== a), long = box.max[p] - box.min[p] >= box.max[q] - box.min[q] ? p : q;
  const y = dirOf(a, s), x = dirOf(long, 1);
  return { shapeId: best.body.id, host: { kind: 'slot', box: boxOf(min, max), f: [x, y, crossDir(x, y)], side: 'pick' }, at, label: best.name };
}
export interface DrawerHit { shapeId: string; groupId: string; leafId: string; label: string; ok: boolean }
/** İmlecin altındaki ÇEKMECE (önüne tıklanır). Kasası yerleşmemiş çekmecede `ok` kapalı. */
export function pickDrawerAt(ro: Vec3, rd: Vec3, st = useAppStore.getState()): DrawerHit | null {
  let best: (DrawerHit & { t: number }) | null = null;
  for (const body of hostBodies(st)) {
    if (!st.doorGroups.some(g => g.shapeId === body.id)) continue;
    const ray = bodyRay(body, ro, rd);
    for (const fr of drawerFrontsOf(body.id, st)) {
      if (fr.inner) continue;
      const hit = rayBox(ray.o, ray.d, fr.box);
      if (hit && (!best || hit.t < best.t)) best = { shapeId: body.id, groupId: fr.groupId, leafId: fr.leafId, label: fr.label, ok: !!fr.unit, t: hit.t };
    }
  }
  return best;
}
/** İmlecin altındaki YERLEŞMİŞ parça (dolabın içindeki). Önünde panel / kapak varsa seçilmez (kapak kapalıysa dolap seçilir). */
export function pickPlacedAt(ro: Vec3, rd: Vec3, st = useAppStore.getState()): { shapeId: string; id: string } | null {
  let best: { shapeId: string; id: string; t: number } | null = null;
  for (const body of st.shapes) {
    if (body.type === 'panel' || isItemBody(body) || !bodyItemsOf(body).length || body.isolated === false) continue;
    const ray = bodyRay(body, ro, rd);
    let mine: { id: string; t: number } | null = null;
    for (const it of bodyItemsOf(body)) {
      const s = solveItem(body, it, st), hit = s ? rayBox(ray.o, ray.d, s.box) : null;
      if (hit && (!mine || hit.t < mine.t)) mine = { id: it.id, t: hit.t };
    }
    if (!mine) continue;
    // önünde duran panel (kapak dahil) parçayı örtüyor mu
    const blocked = st.viewMode !== ViewMode.XRAY && st.viewMode !== ViewMode.WIREFRAME && childPanelsOf(body.id, st.shapes).some(p => { const b = panelLocalBox(p, body), h = b ? rayBox(ray.o, ray.d, b) : null; return !!h && h.t < mine!.t - 1; });
    if (!blocked && (!best || mine.t < best.t)) best = { shapeId: body.id, ...mine };
  }
  return best ? { shapeId: best.shapeId, id: best.id } : null;
}
/** TEZGÂH MODU (şimdilik dolabın üstü): imlecin altındaki modülün üst yüzünde poz. Yan yana dolapların üstünde kesintisiz gezer; derinlikte
 *  parça üstten taşmaz. Modül yoksa null. */
export function solveTopPose(ro: Vec3, rd: Vec3, mods: ModBox[], size: Vec3, alpha: number): { o: Vec3; a: number; mod: string } | null {
  let best: { N: ModBox; t: number; lx: number; lz: number } | null = null;
  const local = (N: ModBox, x: number, z: number) => rotXZ(-N.a, x - N.o[0], z - N.o[2]);
  for (const N of mods) {
    const top = N.o[1] + N.box[4], [x0, , z0, x1, , z1] = N.box;
    // üst düzleme değdiği nokta üst yüzün içindeyse
    if (rd[1] < -1e-6) {
      const t = (top - ro[1]) / rd[1], [lx, lz] = local(N, ro[0] + rd[0] * t, ro[2] + rd[2] * t);
      if (t > 0 && lx >= x0 - 2 && lx <= x1 + 2 && lz >= z0 - 2 && lz <= z1 + 2 && (!best || t < best.t)) { best = { N, t, lx, lz }; continue; }
    }
    // değilse ışın dolabın kutusuna (önüne / yanına) değiyorsa: o noktanın üst yüzdeki izdüşümü
    const [ox, oz] = local(N, ro[0], ro[2]), [ex, ez] = local(N, ro[0] + rd[0], ro[2] + rd[2]);
    const hit = rayBox([ox, ro[1] - N.o[1], oz], [ex - ox, rd[1], ez - oz], boxOf([x0, N.box[1], z0], [x1, N.box[4], z1]));
    if (hit && (!best || hit.t < best.t)) best = { N, t: hit.t, lx: Math.min(x1, Math.max(x0, ox + (ex - ox) * hit.t)), lz: Math.min(z1, Math.max(z0, oz + (ez - oz) * hit.t)) };
  }
  if (!best) return null;
  const { N } = best, a = N.a + alpha, c = Math.abs(Math.cos(alpha)), s = Math.abs(Math.sin(alpha)), hz = (c * size[2] + s * size[0]) / 2, depth = N.box[5] - N.box[2];
  const lz = depth > 2 * hz ? Math.min(N.box[5] - hz, Math.max(N.box[2] + hz, best.lz)) : (N.box[2] + N.box[5]) / 2;
  const [wx, wz] = rotXZ(N.a, best.lx, lz), [rx, rz] = rotXZ(a, size[0] / 2, size[2] / 2);
  return { o: [r1(N.o[0] + wx - rx), r1(N.o[1] + N.box[4]), r1(N.o[2] + wz - rz)], a, mod: N.id };
}

// ═════════════════════════════════════════ YERLEŞTİRME · DÜZENLEME (yazımlar) ═════════════════════════════════════════
export function startItemPlacing(id: string): void {
  const s = iget(), it = s.list.find(x => x.id === id);
  if (!it || useAppStore.getState().drawerEdit) return;
  iset({ placing: { item: it, busy: false }, selId: id, picked: null, spin: 0, elev: it.elev, err: null });
}
export function cancelItemPlacing(): void { if (iget().placing) iset({ placing: null }); }
export const rotateItemPlacing = (): void => iset(s => ({ alpha: ((Math.round(s.alpha / (Math.PI / 2)) + 1) % 4) * (Math.PI / 2), spin: (s.spin + 1) % 4 }));
const hasCuts = (d: SceneItem): boolean => d.holes.length > 0 || d.cuts.length > 0;
/** Gövdenin parça listesini yazar; deliği / cebi olan parça eklendi / değişti / kalktıysa yalnız kesicisi değişen paneller yenilenir. */
export function writeBodyItems(shapeId: string, next: PlacedItem[], recut = true): void {
  const st = useAppStore.getState(), body = shapeById(shapeId, st.shapes); if (!body) return;
  const was = bodyItemsOf(body), params = { ...body.parameters } as Record<string, unknown>;
  if (next.length) params.items = next; else delete params.items;
  st.updateShape(shapeId, { parameters: params });
  if (recut && !isItemBody(body) && (was.some(p => hasCuts(p.def)) || next.some(p => hasCuts(p.def)))) void requestRebuild(shapeId, { connectorsOnly: true }).catch(e => console.warn('[YAGO][AKSESUAR] delikler yenilenemedi:', e));
}
/** Parçayı KENDİ gövdesiyle sahneye koyar (modül / tezgâh / duvar modu). Dönen: gövdenin kimliği. */
export async function placeOwnItem(def: SceneItem, pose: { o: Vec3; a: number }): Promise<string | null> {
  const id = genId('acc'), it: PlacedItem = { id: genId('pi'), itemId: def.id, def: cloneJson(def), host: { kind: 'own' } };
  const params: Record<string, unknown> = { width: def.size[0], height: def.size[1], depth: def.size[2], itemBody: true, ...(def.mode === 'wall' ? { placement: 'wall' } : {}), items: [it] };
  const solid = await rebuildBodySolid({ parameters: params });
  useAppStore.getState().addShape({ id, type: 'box', geometry: solid.geometry, replicadShape: solid.replicadShape, position: pose.o.map(r1) as Vec3, rotation: [0, pose.a, 0], scale: [1, 1, 1], color: '#2563eb', parameters: params } as Shape);
  return id;
}
/** Parçayı dolabın içine (hacim / yüzey / çekmece yuvasına) koyar. Dönen: parçanın kimliği. */
export function placeHostedItem(shapeId: string, def: SceneItem, host: ItemHost, fit?: ItemFits, spin = 0): string | null {
  const body = shapeById(shapeId); if (!body) return null;
  const it: PlacedItem = { id: genId('pi'), itemId: def.id, def: cloneJson(def), host, ...(fit ? { fit } : {}), ...(spin ? { spin } : {}) };
  writeBodyItems(shapeId, [...bodyItemsOf(body), it]);
  return it.id;
}
export function patchPlaced(shapeId: string, id: string, patch: (p: PlacedItem) => PlacedItem): void {
  const body = shapeById(shapeId); if (!body) return;
  writeBodyItems(shapeId, bodyItemsOf(body).map(p => (p.id === id ? patch(p) : p)));
}
/** Yerleşmiş parçayı kaldırır; kendi gövdesiyle gelen parçada gövdeyi siler. */
export function removePlaced(shapeId: string, id: string): void {
  const st = useAppStore.getState(), body = shapeById(shapeId, st.shapes); if (!body) return;
  if (iget().picked?.id === id) iset({ picked: null });
  if (isItemBody(body)) { st.deleteShape(shapeId); if (st.selectedShapeId === shapeId) st.selectShape(null); return; }
  writeBodyItems(shapeId, bodyItemsOf(body).filter(p => p.id !== id));
}
/** SAHNEDE DEĞİŞTİR (Goker: "sonradan değiştireyim sahnede — bu çok kritik"): yerleşmiş parçanın yerine katalogdaki başka parça gelir; yuvası ve
 *  çeyrek turu kalır, kuralları yeni parçanınkidir. Kendi gövdesiyle gelen parçada gövde yeni ölçüye geçer (yeri aynı). */
export async function swapPlaced(shapeId: string, id: string, def: SceneItem): Promise<void> {
  const body = shapeById(shapeId); if (!body) return;
  const next = bodyItemsOf(body).map(p => (p.id === id ? { id: p.id, itemId: def.id, def: cloneJson(def), host: p.host, ...(p.spin ? { spin: p.spin } : {}) } as PlacedItem : p));
  writeBodyItems(shapeId, next);
  if (isItemBody(body)) await applyBodyParams(shapeId, { W: def.size[0], H: def.size[1], D: def.size[2] });
}
/** Kendi gövdesiyle gelen parçanın ölçüsü (W · H · D): gövdenin ölçüsüdür. */
export async function resizeOwnItem(shapeId: string, size: Vec3): Promise<void> {
  const body = shapeById(shapeId); if (!body || !isItemBody(body)) return;
  writeBodyItems(shapeId, bodyItemsOf(body).map(p => ({ ...p, def: { ...p.def, size: size.map(r1) as Vec3 } })), false);
  await applyBodyParams(shapeId, { W: size[0], H: size[1], D: size[2] });
}

// ═════════════════════════════════════════ GÖVDE DEĞİŞİNCE: hacmi yeniden bul ═════════════════════════════════════════
const boxDist = (a: CavityBox, b: CavityBox): number => [0, 1, 2].reduce((n, i) => n + Math.abs(a.min[i] - b.min[i]) + Math.abs(a.max[i] - b.max[i]), 0);
/** Dolabın ölçüsü / panelleri değişince hacme yerleşmiş parçaların yuvası çıpadan yeniden bulunur (raf / dikme hacmi gibi): parça dolapla
 *  birlikte uzar, kayar. Değişen varsa yazar ve true döner. */
export function refitBodyItems(shapeId: string): boolean {
  const st = useAppStore.getState(), body = shapeById(shapeId, st.shapes), bb = body ? bodyLocalBox(body) : null;
  if (!body || !bb || isItemBody(body)) return false;
  const list = bodyItemsOf(body);
  if (!list.some(p => p.host.kind === 'slot' && (p.host.frac || p.host.side === 'under'))) return false;
  let grid: Grid | null | undefined, changed = false;
  const next = list.map(p => {
    const h = p.host; if (h.kind !== 'slot') return p;
    let box: CavityBox | null = null;
    if (h.side === 'under') box = underHost(body)?.box ?? null;
    else if (h.frac) {
      if (grid === undefined) grid = gridOf(body, st);
      if (!grid) return p;
      const seed = h.frac.map((f, i) => bb.min[i] + f * (bb.max[i] - bb.min[i])) as Vec3, { front } = bodyDirs(body), a = axisOf(front), s = signOf(front);
      const o = [...seed] as Vec3, d: Vec3 = [0, 0, 0];
      o[a] = (s > 0 ? bb.max[a] : bb.min[a]) + s * 600; d[a] = -s;
      const holds = (b: CavityBox) => [0, 1, 2].every(i => seed[i] >= b.min[i] - 0.5 && seed[i] <= b.max[i] + 0.5);
      const c = rayCavityCandidates(o, d, grid, 2, 'shelf').filter(k => k.shape === 'box' && !k.fit && holds(k.bbox)).sort((x, y) => boxDist(x.bbox, h.box) - boxDist(y.bbox, h.box))[0];
      box = c?.bbox ?? null;
    }
    if (!box || boxDist(box, h.box) < 0.2) return p;
    changed = true;
    return { ...p, host: { ...h, box: boxOf(box.min, box.max), ...(h.frac ? { frac: fracIn(mid(box), bb) } : {}) } };
  });
  if (changed) writeBodyItems(shapeId, next);
  return changed;
}
