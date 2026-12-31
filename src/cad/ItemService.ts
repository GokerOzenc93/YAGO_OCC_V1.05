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
   ÖLÇÜYE GÖRE KURULANLAR (`EXTRAS`, `gen:<ad>`) kaşıklık · priz · radyatör · tablo · ayna · saat · aplik …: ölçü değişince bölmesi / dilimi yeniden dizilir.
   HAZIR CİHAZLAR (`APPLIANCES`) bulaşık makinesi · buzdolabı · fırın · mikrodalga; ağları public/appliance-models.pack'ten (`ap:<ad>`), kendi malzemesiyle.
   SÜS + TEZGÂH ÜSTÜ (`DECOR`)  çaydanlık · kahve makinesi · tabak · meyve · vazo · bitki · lamba · halı …: ağları public/decor/<ad>.glb (`dc:<ad>`, yalnız kullanılan iner).
                                Tezgâh modu dolabın üstüne (kendi gövdesi) ya da açık rafına (dolabın hacmine, `SHELF_FITS`) koyar: `solveTopPose` · `pickShelfAt`.
   MOBİLYA + MEKÂN (`ROOM`)     koltuk · masa · sandalye · avize · halı · ayna · davlumbaz · ocak: `dc:` modelleri. Mobilya (`free`) iç içe konabilir; üstüne konan süs gerçek
                                yüzeye oturur (`standOnItem`). Tavan modu: `solveCeilingPose`. Perde / stor (`CURTAINS`, `gen:`) imlecin altındaki pencereye göre ölçülenir (`dress`).
   EVYE (`mode: 'sink'`)        Goker, 30 Ara 2026: "tezgâh üzerine mutfak evyesi: dolabı göstereyim, dolabın üzerindeki tezgâh yerini kert, evye oyulacak boşluğa girsin; evyeyi
                                eklerken de oyulacak yeri belirleyeyim; yerleştikten sonra yön sorsun, sağ mı sol mu". Tezgâhın kendisinde durur (Worktop.TopSink), kesimi `cuts`'tır.
   ONAYLI YÜZEY YERLEŞİMİ       LED · spot · ocak tek tıkla yüze konur, ölçüleri (`fitSpan` · `setFitSpan`) sahnede ayarlanır, `confirmItemPend` ile kurulur.
   İÇE AKTARMA: bu dosyayı motor (PanelEngine), sahne (Scene) ve sekme şeridi (Space) okur → yalnız motorun zaten okuduğu çekirdek modülleri içe
   aktarır (Draft / DraftView / Space / CatalogService DEĞER olarak alınmaz: yükleme sırası bozulur, "Cannot access before initialization").
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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
export type ItemMode = 'bar' | 'wall' | 'top' | 'module' | 'volume' | 'face' | 'drawer' | 'ceiling' | 'sink';
export const ITEM_MODES: ItemMode[] = ['volume', 'bar', 'face', 'drawer', 'module', 'top', 'sink', 'wall', 'ceiling'];
export const ITEM_MODE_LABEL: Record<ItemMode, string> = {
  volume: 'Inside a cabinet', bar: 'Between two sides', face: 'On a surface', drawer: 'Inside a drawer', module: 'On the floor', top: 'On a worktop', sink: 'Into a worktop', wall: 'On a wall', ceiling: 'On the ceiling',
};
export const ITEM_MODE_SUB: Record<ItemMode, string> = {
  volume: 'oven · waste bin', bar: 'hanging rail — the middle stretches', face: 'LED · spot light', drawer: 'cutlery tray', module: 'furniture · fridge · dishwasher', top: 'plates · coffee machine', sink: 'sink — cuts the worktop', wall: 'picture · clock · socket', ceiling: 'chandelier · pendant lamp',
};
/** Kendi gövdesiyle yerleşen modlar (sahnede modül gibi davranır). */
export const ownMode = (m: ItemMode): boolean => m === 'module' || m === 'top' || m === 'wall' || m === 'ceiling';
/** Eksen başına yerleşim: `grow` = yuvayı doldurur (iki yandan `gap` pay) · değilse ölçüsü sabit, `at` ucuna (−1 baş · 0 orta · +1 son) `off` kadar. */
export interface ItemFit { grow: boolean; at: -1 | 0 | 1; off: number; gap: number }
export type ItemFits = [ItemFit, ItemFit, ItemFit];
/** Delik: parçanın `side` yüzünden DIŞARI; yeri o yüzün ortasından (u, v — bkz. `sideAxes`). `depth` 0 = değdiği paneli boydan boya.
 *  `both` = karşı yüzde de (aynalı). */
export interface ItemHole { id: string; side: AxisDir; u: number; v: number; d: number; depth: number; both?: boolean }
/** Cep (çizilen şekil): dikdörtgen (w × h) ya da daire (w = çap), yüzün ortasından (u, v); `depth` kadar boşaltılır (0 = boydan boya). */
export interface ItemCut { id: string; side: AxisDir; shape: 'rect' | 'circle'; u: number; v: number; w: number; h: number; depth: number; both?: boolean; /** KANAL: parçanın boyunca (uzadıkça uzar), parçanın gömüldüğü kadar derin — gömme LED profili */ full?: boolean; /** köşe yarıçapı (evyenin tezgahta açtığı yer) */ r?: number }
export type ItemRep = 'box' | 'cylX' | 'cylY' | 'cylZ';
/** Perde / jaluzi: pencereye göre ölçülenir — iki yandan (x) ve üstten taşma; `floor` yere kadar iner. */
export interface ItemDress { x: number; top: number; floor: boolean }
/** Ankastre payı: önün gövdeden taşması — her yanda (x) · altta (b) · üstte (t) · dolabın ön kenarından dışarı çıkan kısım, kulp dahil (z). */
export interface ItemLip { x: number; b: number; t: number; z: number }
/** EVYE (`mode: 'sink'`): tezgahta açılacak yer `cuts`'taki alt yüz (`y-`) şekilleridir. `above` = tezgah yüzünün üstünde kalan kısım (kenar + batarya) · `hand` = damlalığı
 *  var: yerleşince sağ / sol sorulur (kayıt damlalık SAĞDA durur, solu aynasıdır) · `under` = tezgahın altından takılır · u, w = teknenin ortadan kayması ve eni
 *  (dolaba ortalanan ve dolabın üst panelinde / kayıtında yer açan kısım; hazır evyede ölçüsünden bulunur). */
export interface ItemSink { above: number; hand: boolean; under?: boolean; u: number; w: number }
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
  /** evye */ sink?: ItemSink; /** ankastre payı */ lip?: ItemLip; /** perde: pencereye göre ölçü */ dress?: ItemDress;
  /** yüzey modu: yerleştirme bu yüzle başlar (yoksa son seçilen) */ side?: FaceSide;
  /** mobilya: dolaplara / öteki eşyalara yapışmaz, iç içe konabilir (sandalye masanın altına girer); duvara yine dayanır */ free?: boolean;
  /** modelin kaynağı / lisansı (önizlemenin altında yazar) */ credit?: string;
}
export interface ItemCat { id: string; name: string; order: number; /** üst başlık (kullanıcının açtığı başlıkta; hazır başlıklarınki CAT_GROUP'ta) */ group?: ItemGroup }
/** Katalogun üst başlıkları. */
export type ItemGroup = 'cabinet' | 'kitchen' | 'furniture' | 'decor' | 'room';
export const ITEM_GROUPS: Array<[ItemGroup, string]> = [['cabinet', 'Cabinet'], ['kitchen', 'Kitchen'], ['furniture', 'Furniture'], ['decor', 'Decor'], ['room', 'Room']];
/** Yüzey modunda hangi yüze: dolabın altı · hacmin tavanı / tabanı / solu / sağı / arkası · imlecin altındaki panel yüzü. */
export type FaceSide = 'pick' | 'under' | 'top' | 'bottom' | 'left' | 'right' | 'back';
export const FACE_SIDES: FaceSide[] = ['pick', 'under', 'top', 'bottom', 'left', 'right', 'back'];
export const FACE_SIDE_LABEL: Record<FaceSide, string> = { pick: 'Where I click', under: 'Under the cabinet', top: 'Inside · top', bottom: 'Inside · bottom', left: 'Inside · left', right: 'Inside · right', back: 'Inside · back' };
export type ItemFrame = [AxisDir, AxisDir, AxisDir];
/** Yerleşmiş parçanın YUVASI. `own` = gövdenin tamamı · `slot` = gövde-yerel kutu + eksenler (`frac` = hacmin gövde kutusundaki çıpası: gövde
 *  ölçüsü değişince hacim bu noktadan yeniden bulunur; `side` yüzey modunun seçimi) · `drawer` = o çekmece kasasının içi. */
export type ItemHost =
  | { kind: 'own' }
  | { kind: 'slot'; box: CavityBox; f: ItemFrame; frac?: Vec3; side?: FaceSide; /** tıklanan panel yüzü (sanal yüz + yüzün ekseni · yönü): panel büyüyünce yuva da büyür */ face?: { vf: string; a: 0 | 1 | 2; s: 1 | -1 } }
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
/** Evyenin ilk ayarları: her yandan 10 mm kenar tezgahın üstünde kalır, altı kesilir. */
export function sinkStart(size: Vec3): Pick<SceneItem, 'cuts' | 'sink'> {
  const w = Math.max(20, size[0] - 20), h = Math.max(20, size[2] - 20);
  return { cuts: [{ id: genId('ic'), side: 'y-', shape: 'rect', u: 0, v: 0, w, h, depth: 0, r: 15 }], sink: { above: 5, hand: false, u: 0, w } };
}
export function newItem(mode: ItemMode, cat: string, name = 'Accessory'): SceneItem {
  return { id: genId('item'), name, cat, mode, createdAt: Date.now(), modelId: null, turn: [0, 0, 0], rep: mode === 'bar' ? 'cylX' : 'box',
    size: mode === 'bar' ? [800, 25, 25] : mode === 'face' ? [300, 8, 12] : mode === 'drawer' ? [400, 50, 400] : mode === 'wall' ? [400, 500, 20] : mode === 'ceiling' ? [500, 800, 500] : mode === 'sink' ? [860, 220, 500] : [400, 400, 400],
    fit: defaultFits(mode), elev: mode === 'wall' ? 1200 : 0, holes: [], cuts: [], ...(mode === 'sink' ? sinkStart([860, 220, 500]) : {}) };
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
    ...(mode === 'sink' ? { sink: { above: num(raw.sink?.above, 5, 0, 2000), hand: !!raw.sink?.hand, ...(raw.sink?.under ? { under: true } : {}), u: num(raw.sink?.u, 0, -5000, 5000), w: num(raw.sink?.w, num(sz[0], 400, 1, 20000), 1, 20000) } } : {}),
    ...(mode === 'volume' && raw.lip && Object.values(raw.lip).some(v => v > 0) ? { lip: { x: num(raw.lip.x, 0, 0, 300), b: num(raw.lip.b, 0, 0, 300), t: num(raw.lip.t, 0, 0, 300), z: num(raw.lip.z, 0, 0, 300) } } : {}),
    ...(mode === 'wall' && raw.dress ? { dress: { x: num(raw.dress.x, 0, -500, 2000), top: num(raw.dress.top, 0, -500, 2000), floor: !!raw.dress.floor } } : {}),
    ...(mode === 'face' && raw.side && FACE_SIDES.includes(raw.side) ? { side: raw.side } : {}), ...(raw.free ? { free: true } : {}),
    holes: (Array.isArray(raw.holes) ? raw.holes : []).slice(0, 40).map(h => ({ id: h?.id || genId('ih'), side: sideOk(h?.side), u: num(h?.u, 0), v: num(h?.v, 0), d: num(h?.d, 5, 0.5, 200), depth: num(h?.depth, 0, 0, 200), ...(h?.both ? { both: true } : {}) })),
    cuts: (Array.isArray(raw.cuts) ? raw.cuts : []).slice(0, 20).map(c => ({ id: c?.id || genId('ic'), side: sideOk(c?.side, 'z-'), shape: c?.shape === 'circle' ? 'circle' as const : 'rect' as const, u: num(c?.u, 0), v: num(c?.v, 0),
      w: num(c?.w, 60, 1, 5000), h: num(c?.h, 60, 1, 5000), depth: num(c?.depth, 0, 0, 200), ...(c?.both ? { both: true } : {}), ...(c?.full ? { full: true } : {}), ...(c?.r ? { r: num(c.r, 0, 0, 500) } : {}) })),
  };
}
/** ONAY BEKLEYEN yüzey parçası (LED · spot · ocak …): tek tıkla yüze konur, ölçüleri sahnede / kartta ayarlanır, "Place" ile kurulur ve paneli keser. */
export interface ItemPend { shapeId: string; host: Extract<ItemHost, { kind: 'slot' }>; fit: ItemFits; size: Vec3; spin: number }
/** EVYE YÖN BEKLİYOR (Goker: "eviye yerleştikten sonra yön sorsun, sağ mı sol mu"): dolap gösterildi, damlalığın yanı sorulur. Sığmayan yan null (nedeni `why`). */
export interface SinkPose { topId: string; p: { x: number; y: number }; dir: number; flip: boolean }
export interface SinkAsk { l: SinkPose | null; r: SinkPose | null; why: string | null; /** üstüne gelinen düğme: önizleme o yana döner */ show: 'l' | 'r' }
export interface ItemPlacing { item: SceneItem; busy: boolean; pend?: ItemPend | null; ask?: SinkAsk | null }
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
const READY_REV = 5;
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
/** ÇEKMECE İÇİ + DUVAR (sürüm 2; ağları `gen:`): [ad, katalog adı, ölçü W·H·D, yerden yükseklik (duvar) ya da yerleşim kuralı (çekmece)?]. */
const WALL_CATS: Array<[string, string]> = [['ic-socket', 'Sockets & switches'], ['ic-heat', 'Radiators & climate'], ['ic-decor', 'Pictures, mirrors & clocks'], ['ic-wall', 'On the wall']];
const EXTRAS = (): Array<{ cat: string; mode: ItemMode; list: Array<[string, string, Vec3, (number | ItemFits)?]> }> => [
  { cat: 'ic-drawer', mode: 'drawer', list: [
    ['tray-grey', 'Cutlery tray grey', [500, 48, 480]], ['tray-white', 'Cutlery tray white', [500, 48, 480]], ['tray-anth', 'Cutlery tray anthracite', [500, 48, 480]], ['tray-oak', 'Cutlery tray oak', [500, 52, 480]], ['tray-walnut', 'Cutlery tray walnut', [500, 52, 480]], ['tray-beech', 'Cutlery tray beech', [500, 52, 480]],
    ['tray-oak-full', 'Oak tray with cutlery', [500, 52, 480]], ['tray-anth-full', 'Anthracite tray with cutlery', [500, 48, 480]],
    ['knives', 'Knife holder', [160, 70, 460], [fitOf(false, -1, 4), fitOf(false, -1), fitOf(true, 0, 0, 2)]], ['spices', 'Spice insert', [400, 68, 480]], ['plates', 'Plate holder', [560, 120, 480]],
    ['div-oak', 'Dividers oak', [560, 100, 480]], ['div-anth', 'Dividers anthracite', [560, 100, 480]], ['boxes', 'Storage boxes', [560, 90, 480]], ['slip-mat', 'Non-slip mat', [500, 2, 480]],
  ] },
  { cat: 'ic-socket', mode: 'wall', list: [
    ['s1-white', 'Socket white', [82, 82, 12], 300], ['s2-white', 'Double socket white', [153, 82, 12], 300], ['s3-white', 'Triple socket white', [224, 82, 12], 1100], ['s4-white', 'Four sockets white', [295, 82, 12], 1100], ['su-white', 'Socket + USB white', [153, 82, 12], 1100], ['sc-white', 'Socket with lid white', [82, 82, 12], 1100],
    ['w1-white', 'Switch white', [82, 82, 12], 1050], ['w2-white', 'Double switch white', [82, 82, 12], 1050], ['ws-white', 'Switch + socket white', [153, 82, 12], 1050], ['wm-white', 'Dimmer white', [82, 82, 12], 1050], ['tn-white', 'TV + data + socket white', [224, 82, 12], 300],
    ['s1-anth', 'Socket anthracite', [82, 82, 12], 300], ['s2-anth', 'Double socket anthracite', [153, 82, 12], 300], ['s3-anth', 'Triple socket anthracite', [224, 82, 12], 1100], ['su-anth', 'Socket + USB anthracite', [153, 82, 12], 1100], ['w1-anth', 'Switch anthracite', [82, 82, 12], 1050], ['w2-anth', 'Double switch anthracite', [82, 82, 12], 1050],
  ] },
  { cat: 'ic-heat', mode: 'wall', list: [
    ['rad-panel', 'Panel radiator 600 × 600', [658, 600, 100], 120], ['rad-panel', 'Panel radiator 600 × 1000', [1058, 600, 100], 120], ['rad-panel', 'Panel radiator 600 × 1600', [1658, 600, 100], 120], ['rad-panel', 'Panel radiator 900 × 500', [558, 900, 100], 120], ['rad-flat', 'Flat radiator 600 × 1000', [1058, 600, 100], 120], ['rad-panel-anth', 'Panel radiator anthracite', [1058, 600, 100], 120],
    ['rad-col-white', 'Column radiator white', [920, 600, 100], 120], ['rad-col-anth', 'Column radiator anthracite', [920, 600, 100], 120], ['rad-design-anth', 'Vertical radiator anthracite', [500, 1800, 85], 150], ['rad-design-white', 'Vertical radiator white', [500, 1800, 85], 150],
    ['towel-white', 'Towel radiator white', [500, 1200, 90], 600], ['towel-anth', 'Towel radiator anthracite', [500, 1200, 90], 600], ['towel-chrome', 'Towel radiator chrome', [500, 800, 90], 800], ['ac', 'Air conditioner', [900, 295, 215], 2150], ['boiler', 'Combi boiler', [420, 860, 310], 1350], ['thermostat', 'Room thermostat', [90, 90, 22], 1400],
  ] },
  { cat: 'ic-decor', mode: 'wall', list: [
    ['pic-arches', 'Picture arches 50 × 70', [500, 700, 25], 1200], ['pic-leaf', 'Picture leaves 50 × 70', [500, 700, 25], 1200], ['pic-hills', 'Picture hills 100 × 70', [1000, 700, 25], 1200], ['pic-blocks', 'Picture blocks 60 × 60', [600, 600, 25], 1250], ['pic-ink', 'Picture ink 40 × 50', [400, 500, 25], 1300], ['pic-sea', 'Canvas sea 140 × 60', [1400, 600, 35], 1300], ['pic-hills-canvas', 'Canvas hills 120 × 80', [1200, 800, 35], 1200],
    ['pic-three', 'Three pictures oak', [1320, 560, 25], 1250], ['pic-three-black', 'Three pictures black', [1320, 560, 25], 1250], ['mir-round', 'Round mirror brass Ø80', [800, 800, 28], 1100], ['mir-round-black', 'Round mirror black Ø60', [600, 600, 28], 1250], ['mir-rect', 'Mirror black 60 × 120', [600, 1200, 28], 700], ['mir-arch', 'Arched mirror brass', [700, 1500, 28], 350], ['mir-led', 'LED mirror 80 × 60', [800, 600, 40], 1200],
    ['clock-white', 'Wall clock white Ø35', [350, 350, 42], 1750], ['clock-black', 'Wall clock black Ø45', [450, 450, 42], 1700], ['clock-oak', 'Wall clock oak Ø30', [300, 300, 38], 1750],
  ] },
  { cat: 'ic-wall', mode: 'wall', list: [
    ['lamp-black', 'Wall lamp black', [90, 180, 120], 1700], ['lamp-white', 'Wall lamp white', [90, 180, 120], 1700], ['lamp-globe', 'Globe wall lamp brass', [150, 260, 190], 1650], ['shelf-oak', 'Floating shelf oak', [900, 40, 220], 1450], ['shelf-walnut', 'Floating shelf walnut', [900, 40, 220], 1450], ['shelf-bracket', 'Shelf with brackets', [900, 180, 240], 1350],
    ['hooks-oak', 'Coat hooks oak', [700, 130, 90], 1600], ['hooks-walnut', 'Coat hooks walnut', [700, 130, 90], 1600], ['kitchen-rail', 'Kitchen rail with tools', [600, 330, 110], 1150], ['tv', 'TV 55"', [1230, 708, 62], 900], ['tv', 'TV 65"', [1450, 832, 62], 850], ['fuse-box', 'Fuse box', [380, 300, 90], 1600], ['intercom', 'Video intercom', [130, 200, 24], 1400],
  ] },
];
/** SÜS + TEZGÂH ÜSTÜ (sürüm 3; ağları public/decor/<ad>.glb): [ad, katalog adı, ölçü W·H·D]. Tezgâh modundakiler dolabın üstüne ya da açık rafına oturur. */
const DECOR_CATS: Array<[string, string]> = [['ic-tea', 'Tea & coffee'], ['ic-small', 'Small appliances'], ['ic-cook', 'Kitchen & serving'], ['ic-food', 'Fruit & bread'], ['ic-vase', 'Vases & flowers'], ['ic-plant', 'Plants'],
  ['ic-deco', 'Ornaments & books'], ['ic-lamp', 'Lamps & candles'], ['ic-floor', 'On the floor']];
const DECOR: Array<{ cat: string; mode: ItemMode; elev?: number; list: Array<[string, string, Vec3]> }> = [
  { cat: 'ic-tea', mode: 'top', list: [
    ['teapot-steel', 'Double teapot steel', [323, 258, 199]], ['teapot-black', 'Double teapot black', [323, 258, 199]], ['teapot-cream', 'Double teapot cream', [323, 258, 199]], ['teapot-red', 'Double teapot red', [323, 258, 199]],
    ['tea-maker', 'Electric tea maker', [275, 275, 200]], ['tea-glasses', 'Tea tray, six glasses', [386, 92, 385]], ['tea-glass-pair', 'Two tea glasses', [204, 87, 112]], ['tea-set', 'Porcelain tea set', [476, 164, 292]],
    ['kettle-steel', 'Kettle steel', [239, 242, 169]], ['kettle-black', 'Kettle black', [239, 242, 169]], ['kettle-cream', 'Kettle cream', [239, 242, 169]], ['kettle-mint', 'Kettle mint', [239, 242, 169]],
    ['kettle-goose', 'Gooseneck kettle', [314, 163, 190]], ['kettle-antique', 'Antique kettle', [321, 305, 249]], ['turk-coffee', 'Turkish coffee machine', [238, 278, 200]], ['cezve-set', 'Cezve and cups', [344, 117, 338]],
    ['espresso', 'Espresso machine', [290, 437, 360]], ['bean-machine', 'Bean to cup machine', [252, 404, 400]], ['capsule-red', 'Capsule machine red', [118, 262, 346]], ['capsule-white', 'Capsule machine white', [118, 262, 346]],
    ['filter-coffee', 'Filter coffee machine', [202, 340, 273]], ['moka', 'Moka pot', [173, 203, 104]], ['french-press', 'French press', [157, 249, 106]], ['mug-tree', 'Mug tree', [252, 364, 252]],
    ['mugs-three', 'Three mugs', [304, 92, 116]], ['tray-coffee', 'Coffee tray with vase', [460, 264, 262]],
  ] },
  { cat: 'ic-small', mode: 'top', list: [
    ['toaster-steel', 'Toaster steel', [314, 200, 172]], ['toaster-black', 'Toaster black', [314, 200, 172]], ['toaster-cream', 'Toaster cream', [314, 200, 172]], ['toaster-mint', 'Toaster mint', [314, 200, 172]],
    ['toast-press', 'Toast press', [320, 138, 351]], ['airfryer-black', 'Air fryer black', [292, 322, 388]], ['airfryer-white', 'Air fryer white', [292, 322, 388]], ['blender', 'Blender', [218, 380, 184]],
    ['food-processor', 'Food processor', [252, 358, 236]], ['juicer', 'Citrus juicer', [351, 193, 237]], ['mixer-red', 'Stand mixer red', [268, 326, 354]], ['mixer-cream', 'Stand mixer cream', [268, 326, 354]],
    ['mixer-mint', 'Stand mixer mint', [268, 326, 354]], ['mixer-black', 'Stand mixer black', [268, 326, 354]], ['microwave-solo', 'Microwave', [460, 272, 382]], ['mini-oven', 'Mini oven', [480, 304, 402]],
    ['scale', 'Kitchen scale', [200, 83, 240]],
  ] },
  { cat: 'ic-cook', mode: 'top', list: [
    ['bread-box-oak', 'Bread box oak', [404, 176, 272]], ['bread-box-white', 'Bread box white', [392, 218, 252]], ['canisters-white', 'Canisters white', [366, 218, 122]], ['canisters-black', 'Canisters black', [366, 218, 122]],
    ['canisters-sage', 'Canisters sage', [366, 218, 122]], ['pasta-jars', 'Glass jars', [332, 278, 100]], ['spice-rack', 'Spice rack', [292, 210, 74]], ['oil-bottles', 'Oil and vinegar', [236, 282, 236]],
    ['mills', 'Salt and pepper mills', [134, 214, 62]], ['knife-block', 'Knife block', [112, 248, 195]], ['utensil-crock', 'Utensil crock', [126, 334, 124]], ['boards-trio', 'Cutting boards', [365, 388, 135]],
    ['towel-holder', 'Paper towel holder', [156, 343, 156]], ['dish-rack', 'Dish rack', [420, 272, 300]], ['soap-set', 'Soap set', [250, 209, 110]], ['cookbook-stand', 'Cookbook on a stand', [300, 259, 129]],
    ['pot-set', 'Steel pots', [519, 192, 262]], ['pot-red', 'Casserole red', [360, 172, 268]], ['pot-sage', 'Casserole sage', [360, 172, 268]], ['pot-navy', 'Casserole navy', [360, 172, 268]],
    ['pot-enamel', 'Enamel pot', [263, 178, 180]], ['pot-brass', 'Brass pot', [302, 291, 302]], ['pot-brass-low', 'Low brass pot', [367, 109, 302]], ['pan-black', 'Frying pan', [473, 88, 282]],
    ['pan-brass', 'Brass pan', [450, 52, 191]], ['plates-bowls', 'Plates and bowls', [429, 112, 274]], ['dinner-set', 'Table setting', [420, 208, 306]], ['plate-carved', 'Carved plate', [272, 38, 269]],
    ['spoon-bowl', 'Wooden bowl and spoon', [275, 99, 274]], ['jug-tulip', 'Jug with tulips', [275, 211, 168]], ['carafe', 'Carafe and glasses', [280, 284, 280]], ['wine-glasses', 'Two wine glasses', [177, 205, 91]],
    ['goblets', 'Brass goblets', [453, 273, 298]], ['bottles-wine', 'Wine bottles', [348, 331, 106]], ['milk-can', 'Milk can', [197, 288, 196]],
  ] },
  { cat: 'ic-food', mode: 'top', list: [
    ['fruit-bowl', 'Fruit bowl', [313, 240, 309]], ['bowl-apples', 'Bowl of apples', [295, 169, 296]], ['bowl-limes', 'Bowl of limes', [226, 137, 226]], ['pomegranates', 'Pomegranates on a stand', [296, 280, 296]],
    ['pears', 'Plate of pears', [272, 81, 269]], ['bananas', 'Bananas', [134, 179, 223]], ['bread-basket', 'Bread basket', [394, 158, 295]], ['bread-board', 'Bread on a board', [450, 116, 247]],
    ['board-avocado', 'Avocados on a board', [450, 140, 292]], ['cake-stand', 'Cake on a stand', [328, 219, 328]], ['cake-dome', 'Cake under glass', [336, 224, 336]],
  ] },
  { cat: 'ic-vase', mode: 'top', list: [
    ['flowers-tulips', 'Tulips', [277, 434, 228]], ['flowers-olive', 'Olive branches', [348, 525, 260]], ['flowers-euca', 'Eucalyptus', [316, 508, 277]], ['flowers-pampas', 'Pampas grass', [405, 722, 344]],
    ['flowers-blossom', 'Bare branches', [363, 679, 307]], ['vase-donut', 'Ring vase', [224, 525, 170]], ['vases-trio', 'Three vases', [353, 280, 212]], ['vases-black-white', 'Black and white vases', [303, 300, 193]],
    ['vase-china', 'Porcelain vase', [255, 440, 255]], ['vase-white-wave', 'White vase wave', [204, 400, 204]], ['vase-white-wide', 'White vase wide', [218, 309, 218]], ['vase-white-square', 'White vase square', [112, 414, 112]],
    ['vase-white-jug', 'White jug vase', [181, 342, 181]], ['vase-brass-tall', 'Brass vase tall', [227, 692, 227]], ['vase-brass-ewer', 'Brass ewer', [210, 529, 210]], ['vase-brass-urn', 'Brass urn', [82, 200, 82]],
    ['vase-brass-pitcher', 'Brass pitcher', [82, 170, 61]],
  ] },
  { cat: 'ic-plant', mode: 'top', list: [
    ['orchid', 'Orchid', [407, 480, 226]], ['snake', 'Snake plant', [190, 590, 190]], ['cactus', 'Three cacti', [242, 209, 76]], ['herbs-trio', 'Herbs on a board', [403, 252, 144]],
    ['plant-succulent', 'Succulent', [168, 268, 185]], ['plant-calathea', 'Calathea', [601, 592, 526]], ['plant-anthurium', 'Bird nest plant', [757, 624, 572]], ['plant-arrow', 'Arrowhead plant', [701, 841, 657]],
  ] },
  { cat: 'ic-plant', mode: 'module', list: [
    ['plant-money-tree', 'Money tree 184', [865, 1840, 818]], ['plant-money-small', 'Money tree 125', [595, 1245, 517]], ['plant-tall', 'Plant in a clay urn', [587, 1335, 634]], ['planter-calathea', 'Wooden planter', [1011, 754, 536]],
    ['floor-pampas', 'Floor vase with pampas', [666, 1476, 652]],
  ] },
  { cat: 'ic-deco', mode: 'top', list: [
    ['books-stack', 'Books with a vase', [260, 303, 195]], ['books-row', 'Row of books', [551, 237, 163]], ['books-horse', 'Books and a horse', [459, 237, 163]], ['sculpt-knot', 'Knot brass', [215, 258, 110]],
    ['sculpt-rings', 'Rings', [233, 253, 90]], ['sculpt-arches', 'Arches', [236, 201, 54]], ['bowl-spheres', 'Bowl of spheres', [315, 171, 315]], ['deco-boxes', 'Decorative boxes', [222, 160, 152]],
    ['bust', 'Marble bust', [272, 515, 300]], ['horse', 'Horse', [163, 220, 108]], ['cat', 'Cat', [153, 283, 250]], ['whale', 'Whale', [298, 343, 437]],
    ['globe', 'Globe', [245, 329, 228]], ['hourglass', 'Hourglass', [104, 210, 104]], ['alarm-clock', 'Alarm clock', [132, 174, 67]], ['mantel-clock', 'Mantel clock', [342, 160, 126]],
    ['chess-set', 'Chess set', [553, 112, 552]], ['camera', 'Camera', [214, 78, 263]], ['ukulele', 'Ukulele', [178, 527, 51]], ['frame-black', 'Photo frame black', [201, 250, 100]],
    ['frame-white', 'Photo frame white', [217, 266, 102]], ['basket-lid', 'Basket with a lid', [347, 200, 254]], ['tissue-box', 'Tissue box', [250, 171, 130]], ['diffuser', 'Reed diffuser', [111, 300, 111]],
  ] },
  { cat: 'ic-lamp', mode: 'top', list: [
    ['lamp-table-white', 'Table lamp white', [300, 467, 300]], ['lamp-table-terra', 'Table lamp terracotta', [300, 459, 300]], ['lamp-table-navy', 'Table lamp navy', [300, 467, 300]], ['lamp-table-brass', 'Table lamp brass', [300, 450, 300]],
    ['lamp-mushroom', 'Mushroom lamp', [299, 305, 299]], ['lamp-globe-table', 'Globe lamp', [207, 254, 207]], ['desk-lamp', 'Desk lamp', [202, 893, 614]], ['oil-lamp', 'Oil lamp', [220, 802, 220]],
    ['lantern-wood', 'Wooden lantern', [221, 530, 235]], ['lantern-brass', 'Brass lantern', [122, 294, 97]], ['candles-tray', 'Candles on a tray', [260, 190, 260]], ['candlesticks-black', 'Black candlesticks', [248, 431, 122]],
    ['candle-single', 'Brass candlestick', [97, 348, 97]], ['candelabra-small', 'Candelabra, three', [261, 379, 97]], ['candelabra-large', 'Candelabra, five', [408, 810, 365]], ['candle-wood', 'Wooden candlestick', [97, 220, 99]],
  ] },
  { cat: 'ic-floor', mode: 'module', list: [
    ['rug-kilim', 'Kilim rug', [2090, 8, 1400]], ['rug-runner', 'Kilim runner', [2490, 8, 700]], ['rug-modern', 'Modern rug', [2300, 8, 1600]], ['floor-lamp-tripod', 'Tripod floor lamp', [489, 1492, 521]],
    ['floor-lamp-arc', 'Arc floor lamp', [1630, 1972, 360]], ['side-table', 'Side table', [465, 951, 448]], ['pouffe', 'Knitted pouffe', [568, 374, 568]], ['basket-blanket', 'Basket with blankets', [422, 441, 422]],
    ['umbrella-stand', 'Umbrella stand', [283, 880, 230]], ['grandfather-clock', 'Grandfather clock', [626, 2191, 426]],
  ] },
  { cat: 'ic-decor', mode: 'wall', elev: 1300, list: [
    ['wall-art-landscape', 'Landscape in gold', [603, 464, 20]], ['wall-art-town', 'Old town in gold', [660, 771, 89]], ['wall-art-oval', 'Oval picture', [385, 502, 32]], ['wall-art-white', 'Picture in white', [752, 500, 33]],
    ['wall-mirror-gold', 'Arched mirror gold', [486, 744, 26]],
  ] },
  { cat: 'ic-wall', mode: 'wall', elev: 1450, list: [
    ['wall-phone-clock', 'Telephone clock', [343, 501, 193]], ['wall-lamp-industrial', 'Industrial lamp', [273, 430, 140]],
  ] },
];
function decorItems(): SceneItem[] {
  let k = 400;
  return DECOR.flatMap(g => g.list.map(([m, name, size]) => normalizeItem({ ...newItem(g.mode, g.cat, name), id: `item-dc-${m}`, modelId: `dc:${m}`, size, createdAt: Date.now() + k++, ...(g.elev ? { elev: g.elev } : {}) })));
}
/** PERDE · STOR · JALUZİ (sürüm 4; ağları `gen:`): [ad, katalog adı]. Yere inen perde pencerenin iki yanından ve üstünden taşar, storlar pencere boyudur. */
const CURTAINS: Array<{ size: Vec3; elev: number; dress: ItemDress; list: Array<[string, string]> }> = [
  { size: [2200, 2500, 150], elev: 10, dress: { x: 260, top: 180, floor: true }, list: [
    ['cur-linen', 'Linen + sheer'], ['cur-white', 'White + sheer'], ['cur-grey', 'Grey + sheer'], ['cur-sage', 'Sage + sheer'], ['cur-navy', 'Navy + sheer'], ['cur-terra', 'Terracotta + sheer'], ['cur-mustard', 'Mustard + sheer'], ['cur-green', 'Green velvet + sheer'], ['cur-rose', 'Rose velvet + sheer'], ['cur-hotel', 'Hotel style, rail'],
    ['cur-tied', 'Tied back linen'], ['cur-tied-red', 'Tied back burgundy'], ['cur-swag', 'Classic with swags'], ['cur-swag-gold', 'Classic gold with swags'], ['cur-closed-grey', 'Blackout grey, closed'], ['cur-closed-beige', 'Blackout beige, closed'], ['cur-sheer', 'Sheer only white'], ['cur-sheer-linen', 'Sheer only linen'],
  ] },
  { size: [1200, 1400, 60], elev: 900, dress: { x: 30, top: 60, floor: false }, list: [
    ['bl-roller-white', 'Roller blind white'], ['bl-roller-grey', 'Roller blind grey'], ['bl-roller-black', 'Blackout roller black'], ['bl-zebra-beige', 'Zebra blind beige'], ['bl-zebra-grey', 'Zebra blind grey'], ['bl-roman-linen', 'Roman blind linen'], ['bl-roman-sage', 'Roman blind sage'], ['bl-roman-blue', 'Roman blind blue'],
    ['bl-alu-silver', 'Venetian 25 silver'], ['bl-alu-white', 'Venetian 25 white'], ['bl-alu-black', 'Venetian 25 black'], ['bl-wood-oak', 'Venetian 50 oak'], ['bl-wood-walnut', 'Venetian 50 walnut'], ['bl-wood-white', 'Venetian 50 white'], ['bl-vert-beige', 'Vertical blind beige'], ['bl-vert-grey', 'Vertical blind grey'], ['bl-pleat-white', 'Pleated blind white'], ['bl-pleat-terra', 'Pleated blind terracotta'], ['bl-bamboo', 'Bamboo blind'], ['bl-shut-white', 'Shutters white'], ['bl-shut-oak', 'Shutters oak'],
  ] },
];
/** MEKÂN · MOBİLYA (sürüm 4; ağları public/decor/<ad>.glb): [ad, katalog adı, ölçü W·H·D, ocakta tezgâh kesimi?]. */
const ROOM_CATS: Array<[string, string]> = [['ic-hood', 'Cooker hoods'], ['ic-hob', 'Hobs & cookers'], ['ic-sofa', 'Sofas'], ['ic-armchair', 'Armchairs & poufs'], ['ic-coffee', 'Coffee tables & consoles'], ['ic-dining', 'Dining tables'], ['ic-ktable', 'Kitchen tables'], ['ic-chair', 'Chairs'], ['ic-bar', 'Bar tables & stools'], ['ic-rug', 'Rugs'], ['ic-mirror', 'Mirrors'], ['ic-ceiling', 'Ceiling lights'], ['ic-curtain', 'Curtains & blinds']];
const ROOM = (): Array<{ cat: string; mode: ItemMode; elev?: number; free?: boolean; fit?: ItemFits; list: Array<[string, string, Vec3, [number, number]?]> }> => [
  { cat: 'ic-sofa', mode: 'module', free: true, list: [
    ['sofa3-grey', '3 seats grey', [2320, 846, 933]], ['sofa3-beige', '3 seats beige', [2320, 846, 933]], ['sofa3-green', '3 seats green velvet', [2310, 850, 938]], ['sofa3-navy', '3 seats navy velvet', [2310, 850, 938]],
    ['sofa3-cognac', '3 seats cognac leather', [2290, 850, 938]], ['sofa3-low', '3 seats low bouclé', [2631, 770, 941]], ['sofa2-grey', '2 seats grey', [1670, 847, 934]], ['sofa2-beige', '2 seats beige', [1670, 847, 933]],
    ['sofa2-green', '2 seats green velvet', [1611, 850, 938]], ['sofa2-navy', '2 seats navy velvet', [1611, 850, 938]], ['sofa2-rust', '2 seats rust', [1611, 850, 938]], ['sofa2-low', '2 seats low bouclé', [1931, 770, 940]],
    ['corner-grey-l', 'Corner sofa grey, left', [2914, 833, 2314]], ['corner-grey-r', 'Corner sofa grey, right', [2913, 833, 2314]], ['corner-beige-l', 'Corner sofa beige 270', [2713, 833, 2714]], ['corner-chaise-l', 'Chaise corner, left', [2714, 833, 1714]],
    ['corner-chaise-r', 'Chaise corner, right', [2714, 833, 1714]], ['corner-low-l', 'Low corner bouclé, left', [3018, 778, 1814]], ['corner-low-r', 'Low corner bouclé, right', [3018, 778, 1814]], ['sofa-curved', 'Curved sofa bouclé', [2257, 766, 907]],
    ['chester3-brown', 'Chesterfield 3 brown', [2264, 749, 904]], ['chester3-green', 'Chesterfield 3 green', [2264, 749, 904]], ['chester2-brown', 'Chesterfield 2 brown', [1666, 749, 904]], ['chester1-cognac', 'Chesterfield armchair', [1096, 749, 904]],
    ['sofa-classic', 'Classic sofa carved', [1572, 797, 658]], ['sofa-tufted-black', 'Tufted sofa black', [1807, 710, 818]], ['sofa-carved', 'Carved sofa', [2731, 1118, 925]], ['sofa-painted', 'Painted sofa blue', [2452, 1281, 787]],
    ['daybed-wood', 'Wooden daybed', [2285, 860, 969]],
  ] },
  { cat: 'ic-armchair', mode: 'module', free: true, list: [
    ['wing-green', 'Wing chair green', [744, 1118, 841]], ['wing-beige', 'Wing chair beige', [744, 1118, 841]], ['wing-mustard', 'Wing chair mustard', [744, 1118, 841]], ['wing-cognac', 'Wing chair leather', [744, 1118, 841]],
    ['tub-boucle', 'Tub chair bouclé', [790, 708, 743]], ['tub-navy', 'Tub chair navy', [790, 711, 743]], ['tub-rose', 'Shell armchair rose', [761, 716, 728]], ['tub-teal', 'Shell armchair teal', [761, 713, 728]],
    ['frame-cognac', 'Metal frame chair cognac', [734, 858, 854]], ['frame-boucle', 'Metal frame chair bouclé', [734, 858, 854]], ['recliner-brown', 'Recliner brown', [903, 1068, 980]], ['recliner-grey', 'Recliner grey', [903, 1068, 980]],
    ['lounge-brown', 'Lounge chair leather', [1009, 1169, 1190]], ['armchair-black', 'Armchair black leather', [820, 1023, 987]], ['bergere-green', 'Classic armchair green', [673, 1058, 664]], ['bergere-white', 'Classic armchair white', [848, 1065, 766]],
    ['rocking-chair', 'Rocking chair', [708, 995, 834]], ['armchair-wood', 'Wooden armchair', [611, 1143, 568]], ['pouf-velvet', 'Pouf rose velvet', [430, 416, 430]], ['pouf-boucle', 'Pouf bouclé', [610, 362, 610]],
    ['ottoman-brown', 'Leather ottoman', [885, 624, 621]], ['bench-velvet', 'Velvet bench', [1185, 506, 417]],
  ] },
  { cat: 'ic-coffee', mode: 'module', free: true, list: [
    ['coffee-round-marble', 'Round marble', [1301, 491, 1301]], ['coffee-nest-marble', 'Nest of two, marble', [1010, 433, 780]], ['coffee-nest-oak', 'Nest of two, oak', [1010, 433, 780]], ['coffee-travertine', 'Travertine round', [900, 340, 900]],
    ['coffee-glass', 'Glass and brass', [1200, 414, 650]], ['coffee-concrete', 'Concrete and wood', [1202, 390, 600]], ['coffee-square-wood', 'Square wood', [841, 499, 836]], ['coffee-industrial', 'Industrial cube', [580, 478, 565]],
    ['coffee-black-flower', 'Black block', [1199, 369, 1200]], ['coffee-gothic', 'Carved square', [1154, 446, 1154]], ['coffee-classic-turquoise', 'Antique turquoise', [1540, 523, 973]], ['console-marble', 'Console marble', [1300, 807, 360]],
    ['console-walnut', 'Console walnut', [1300, 807, 360]], ['console-carved', 'Console carved black', [1543, 949, 589]], ['console-altar', 'Long console wood', [1462, 561, 288]], ['side-oak', 'Side table oak', [468, 468, 382]],
    ['side-tall', 'Tall plant stand', [384, 761, 384]], ['side-round-dark', 'Round dark table', [796, 746, 796]], ['side-stool-dark', 'Dark stool table', [301, 418, 301]], ['side-chest', 'Carved chest', [830, 488, 518]],
    ['bench-wood', 'Wooden bench', [1476, 450, 539]], ['bench-tray', 'Low bench table', [916, 533, 440]], ['sideboard-cane', 'Sideboard with cane door', [1327, 830, 575]],
  ] },
  { cat: 'ic-dining', mode: 'module', free: true, list: [
    ['dining-oak', 'Oak 200', [2000, 750, 950]], ['dining-walnut-x', 'Walnut 220, X legs', [2200, 750, 1000]], ['dining-marble', 'Marble 220', [2200, 750, 1050]], ['dining-oval-ash', 'Oval ash 210', [2100, 750, 1080]],
    ['dining-stone-black', 'Black stone 200', [2000, 750, 950]], ['dining-glass', 'Glass 180', [1800, 764, 900]], ['dining-farmhouse', 'Farmhouse 200', [2000, 762, 950]], ['dining-black', 'Black 180', [1800, 752, 900]],
    ['dining-live-edge', 'Live edge walnut', [2211, 750, 1157]], ['dining-round-walnut', 'Round walnut 140', [1400, 750, 1400]], ['dining-round-marble', 'Round marble 130', [1300, 741, 1300]], ['dining-round-travertine', 'Round travertine 140', [1400, 750, 1400]],
    ['dining-round-red', 'Round mahogany 110', [1092, 784, 1092]], ['diningset-oak-6', 'Oak set, 6 chairs', [2000, 1038, 1846]], ['diningset-walnut-8', 'Walnut set, 8 chairs', [3041, 770, 1841]], ['diningset-marble-6', 'Marble set, 6 chairs', [2200, 872, 1901]],
    ['diningset-oval-6', 'Oval set, 6 chairs', [2100, 832, 1892]], ['diningset-black-6', 'Black set, 6 chairs', [1800, 920, 1733]], ['diningset-round-4', 'Round set, 4 chairs', [1722, 770, 1722]],
  ] },
  { cat: 'ic-ktable', mode: 'module', free: true, list: [
    ['ktable-white', 'White 120', [1200, 752, 750]], ['ktable-oak-80', 'Oak 80 × 80', [800, 750, 800]], ['ktable-round-white', 'Round white 90', [900, 741, 900]], ['ktable-round-beech', 'Round beech 100', [1000, 750, 1000]],
    ['ktable-concrete', 'Concrete 110', [1100, 750, 700]], ['ktable-bistro-marble', 'Bistro marble 80', [800, 745, 800]], ['ktable-pine', 'Pine 113', [1134, 800, 706]], ['ktable-farm-blue', 'Farm table blue', [1924, 767, 910]],
    ['ktable-bistro-set', 'Folding bistro set', [1580, 790, 682]], ['kset-white-4', 'White set, 4 chairs', [1200, 827, 1570]], ['kset-tulip-4', 'Round set, 4 chairs', [1506, 827, 1506]], ['kset-oak-2', 'Oak set, 2 chairs', [800, 939, 1664]],
    ['kset-round-2', 'Bistro set, 2 chairs', [1694, 920, 800]],
  ] },
  { cat: 'ic-chair', mode: 'module', free: true, list: [
    ['chair-velvet-green', 'Velvet green', [621, 770, 544]], ['chair-velvet-navy', 'Velvet navy', [621, 770, 544]], ['chair-velvet-rose', 'Velvet rose', [621, 770, 544]], ['chair-channel-beige', 'Shell back beige', [494, 871, 553]],
    ['chair-channel-teal', 'Shell back teal', [494, 871, 553]], ['chair-arm-boucle', 'Armchair bouclé', [697, 850, 595]], ['chair-arm-rust', 'Armchair rust', [697, 850, 595]], ['chair-tufted-linen', 'Tufted linen', [467, 1038, 576]],
    ['chair-tufted-grey', 'Tufted grey', [467, 1038, 576]], ['chair-rolled-brown', 'Tufted brown leather', [434, 973, 576]], ['chair-shell-white', 'Moulded white', [492, 827, 495]], ['chair-shell-black', 'Moulded black', [492, 827, 495]],
    ['chair-shell-sage', 'Moulded sage', [492, 827, 495]], ['chair-shell-mustard', 'Moulded mustard', [492, 827, 495]], ['chair-cane-oak', 'Cane oak', [475, 878, 523]], ['chair-cane-black', 'Cane black', [475, 878, 523]],
    ['chair-spindle-oak', 'Spindle oak', [468, 939, 534]], ['chair-spindle-black', 'Spindle black', [468, 939, 534]], ['chair-spindle-white', 'Spindle white', [468, 939, 534]], ['chair-xback-oak', 'Cross back oak', [460, 920, 520]],
    ['chair-xback-black', 'Cross back black', [460, 920, 520]], ['chair-cord-oak', 'Cord seat oak', [467, 832, 500]], ['chair-cord-walnut', 'Cord seat walnut', [467, 832, 500]], ['chair-metal-black', 'Metal black', [449, 864, 462]],
    ['chair-metal-white', 'Metal white', [449, 864, 462]], ['chair-metal-red', 'Metal red', [449, 864, 462]], ['chair-slat-white', 'Country white', [432, 956, 540]], ['chair-ladder-blue', 'Country blue', [512, 1011, 530]],
    ['chair-carved', 'Carved armchair', [581, 1034, 604]], ['chair-gothic', 'Gothic chair', [550, 1819, 527]], ['chair-school-blue', 'School chair', [487, 865, 581]], ['chair-office-black', 'Office chair black', [679, 1120, 679]],
    ['chair-office-grey', 'Office chair grey', [679, 1120, 679]],
  ] },
  { cat: 'ic-bar', mode: 'module', free: true, list: [
    ['bar-oak', 'Bar table oak 140', [1400, 1050, 600]], ['bar-white', 'Bar table white 120', [1200, 1051, 600]], ['bar-pipe', 'Bar table pipe legs', [1500, 1080, 450]], ['bar-round-walnut', 'Round bar table walnut', [700, 1070, 700]],
    ['bar-round-marble', 'Round bar table marble', [650, 1070, 650]], ['barset-oak-4', 'Bar set, 4 stools', [1400, 1051, 1272]], ['barset-round-2', 'Bar set, 2 stools', [1518, 1071, 650]], ['stool-velvet-green', 'Stool velvet green', [458, 941, 434]],
    ['stool-velvet-navy', 'Stool velvet navy', [458, 941, 434]], ['stool-velvet-beige', 'Stool velvet beige', [458, 941, 434]], ['stool-round-boucle', 'Stool round bouclé', [365, 762, 365]], ['stool-round-cognac', 'Stool round leather', [365, 762, 365]],
    ['stool-saddle-oak', 'Saddle stool oak', [443, 766, 344]], ['stool-saddle-walnut', 'Saddle stool walnut', [443, 766, 344]], ['stool-gas-black', 'Swivel stool black', [454, 988, 478]], ['stool-gas-white', 'Swivel stool white', [454, 988, 478]],
    ['stool-screw', 'Screw stool', [408, 754, 408]], ['stool-cane', 'Cane stool oak', [445, 1020, 448]], ['stool-cane-black', 'Cane stool black', [445, 1020, 448]], ['stool-slat', 'Stool with back', [431, 1012, 432]],
    ['stool-pub', 'Pub stool', [483, 750, 486]], ['stool-leather-brass', 'Leather stool brass', [352, 883, 355]], ['stool-metal-back', 'Metal stool', [461, 1023, 471]], ['stool-low-round', 'Low round stool', [448, 458, 473]],
    ['stool-milking', 'Milking stool', [425, 437, 442]], ['stool-painted', 'Painted stool', [385, 579, 406]],
  ] },
  { cat: 'ic-ceiling', mode: 'ceiling', list: [
    ['avize-classic', 'Classic, six shades', [746, 798, 816]], ['avize-shades', 'Brass, six shades', [679, 848, 619]], ['avize-shade-white', 'Arms, white shades', [813, 781, 724]], ['avize-shade-black', 'Arms, black shades', [696, 731, 724]],
    ['avize-candle-black', 'Candle chandelier', [780, 1041, 785]], ['avize-lantern', 'Lantern chandelier', [579, 878, 575]], ['avize-crystal-arms', 'Crystal gold, 8 arms', [760, 831, 760]], ['avize-crystal-silver', 'Crystal silver, 6 arms', [700, 781, 616]],
    ['avize-crystal-tiers', 'Crystal three tiers', [623, 779, 623]], ['avize-crystal-drum', 'Crystal drum', [543, 689, 543]], ['avize-crystal-bar', 'Crystal bar silver', [1100, 680, 240]], ['avize-crystal-bar-gold', 'Crystal bar gold', [1100, 680, 240]],
    ['avize-crystal-spiral', 'Crystal spiral', [542, 1361, 540]], ['avize-rings-gold', 'LED rings gold', [824, 866, 824]], ['avize-rings-black', 'LED rings black', [824, 866, 824]], ['avize-ring-one', 'LED ring black', [824, 726, 824]],
    ['avize-ring-gold', 'LED ring gold', [624, 666, 624]], ['avize-sputnik-brass', 'Sputnik brass', [857, 995, 840]], ['avize-sputnik-black', 'Sputnik black', [857, 995, 840]], ['avize-branch', 'Branch brass', [1394, 640, 860]],
    ['avize-branch-black', 'Branch black', [1394, 640, 860]], ['avize-leaves', 'Golden leaves', [883, 490, 896]], ['avize-wheel', 'Wagon wheel', [852, 676, 852]], ['avize-cage', 'Cube cage', [394, 648, 394]],
    ['avize-beads', 'Wooden beads', [540, 667, 537]], ['avize-ottoman-1', 'Mosaic lamp', [270, 681, 270]], ['avize-ottoman-3', 'Mosaic, three globes', [409, 779, 444]], ['avize-ottoman-5', 'Mosaic, five globes', [455, 1019, 469]],
    ['avize-stained', 'Stained glass', [468, 685, 468]], ['pendant-dome-black', 'Pendant dome black', [442, 852, 442]], ['pendant-dome-sage', 'Pendant dome sage', [402, 852, 402]], ['pendant-dome-copper', 'Pendant dome copper', [362, 852, 362]],
    ['pendant-dome-3', 'Three domes white', [964, 852, 262]], ['pendant-cone-black', 'Pendant cone black', [312, 811, 312]], ['pendant-cone-white', 'Pendant cone white', [312, 811, 312]], ['pendant-cone-3', 'Three cones black', [711, 857, 198]],
    ['pendant-bell-terra', 'Pendant bell terracotta', [300, 852, 300]], ['pendant-bell-brass-3', 'Three brass bells', [666, 852, 180]], ['pendant-flat-white', 'Pendant flat white', [511, 807, 511]], ['pendant-drum-linen', 'Linen drum', [440, 702, 440]],
    ['pendant-globe', 'Glass globe', [432, 952, 432]], ['pendant-smoke-3', 'Smoked glass, three', [395, 974, 380]], ['pendant-glass-5', 'Smoked glass bar, five', [1130, 884, 170]], ['pendant-opal-4', 'Opal globe bar, four', [940, 814, 160]],
    ['pendant-opal-cluster', 'Opal globe cluster', [375, 1064, 370]], ['pendant-rattan-bell', 'Rattan bell', [466, 904, 466]], ['pendant-rattan-ball', 'Rattan ball', [416, 954, 413]], ['pendant-paper', 'Paper lantern', [465, 901, 465]],
    ['pendant-linear-black', 'LED bar black', [1200, 903, 60]], ['pendant-linear-gold', 'LED bar gold', [1200, 903, 60]], ['pendant-beam', 'Wooden beam with bulbs', [1200, 830, 126]], ['pendant-industrial', 'Industrial pendant', [550, 1355, 550]],
    ['light-caged', 'Caged tube light', [1162, 750, 315]], ['ceiling-fan', 'Ceiling fan', [1463, 516, 1463]], ['plafond-round-white', 'Flush round white', [460, 84, 460]], ['plafond-round-black', 'Flush round black', [460, 84, 460]],
    ['plafond-round-brass', 'Flush round brass', [400, 94, 400]], ['plafond-square', 'Flush square white', [500, 72, 500]], ['plafond-crystal', 'Flush crystal', [460, 239, 460]], ['track-black-4', 'Track, four spots black', [1320, 202, 139]],
    ['track-white-3', 'Track, three spots white', [990, 202, 139]], ['spot-black', 'Surface spot black', [96, 133, 96]], ['spot-white', 'Surface spot white', [96, 133, 96]], ['spot-black-3', 'Three spots black', [390, 149, 110]],
  ] },
  { cat: 'ic-rug', mode: 'module', free: true, list: [
    ['rug-persian-red', 'Persian red', [3120, 10, 2000]], ['rug-persian-navy', 'Persian navy', [3120, 10, 2000]], ['rug-persian-green', 'Persian green', [3020, 10, 2000]], ['rug-persian-sand', 'Persian sand', [3120, 10, 2000]],
    ['rug-persian-round', 'Persian round red', [2000, 10, 2000]], ['rug-persian-round-sand', 'Persian round sand', [2000, 10, 2000]], ['rug-persian-runner', 'Persian runner red', [3120, 10, 800]], ['rug-persian-runner-navy', 'Persian runner navy', [3120, 10, 800]],
    ['rug-vintage-blue', 'Vintage blue', [2900, 10, 2000]], ['rug-vintage-rust', 'Vintage rust', [2900, 10, 2000]], ['rug-vintage-grey', 'Vintage grey', [2900, 10, 2000]], ['rug-kilim-earth', 'Kilim earth', [2420, 6, 1500]],
    ['rug-kilim-teal', 'Kilim teal', [2420, 6, 1500]], ['rug-berber-cream', 'Berber cream', [2420, 18, 1600]], ['rug-berber-grey', 'Berber grey', [2300, 18, 1600]], ['rug-shaggy-white', 'Shaggy white', [2018, 40, 1418]],
    ['rug-shaggy-grey', 'Shaggy grey', [2017, 40, 1418]], ['rug-shaggy-round', 'Shaggy round', [1508, 40, 1510]], ['rug-checks-beige', 'Checks beige', [2400, 14, 1700]], ['rug-checks-black', 'Checks black', [2400, 14, 1700]],
    ['rug-stripes-blue', 'Stripes blue', [2300, 8, 1600]], ['rug-stripes-jute', 'Stripes jute', [2420, 10, 1600]], ['rug-jute-round', 'Jute round', [1600, 12, 1600]], ['rug-jute-round-blue', 'Jute round blue', [1600, 12, 1600]],
    ['rug-abstract-warm', 'Abstract warm', [2600, 10, 1800]], ['rug-abstract-blue', 'Abstract blue', [2600, 10, 1800]], ['rug-deco-black', 'Art deco black', [2500, 10, 1700]], ['rug-deco-ivory', 'Art deco ivory', [2500, 10, 1700]],
    ['rug-cowhide', 'Cowhide', [2202, 6, 1283]], ['rug-kids-clouds', 'Kids clouds', [1700, 12, 1200]], ['door-mat', 'Door mat', [750, 14, 450]],
  ] },
  { cat: 'ic-mirror', mode: 'wall', elev: 1100, list: [
    ['mirror-round-brass', 'Round brass Ø80', [800, 800, 26]], ['mirror-round-oak', 'Round oak Ø70', [700, 700, 32]], ['mirror-oval-brass', 'Oval brass', [600, 900, 26]], ['mirror-oval-black', 'Oval black', [600, 900, 26]],
    ['mirror-arch-black', 'Arch black', [600, 1000, 26]], ['mirror-arch-brass', 'Arch brass', [600, 1000, 26]], ['mirror-arch-oak', 'Arch oak', [700, 1100, 34]], ['mirror-rect-walnut', 'Walnut 70 × 100', [700, 1000, 34]],
    ['mirror-rounded-brass', 'Soft corners brass', [600, 900, 26]], ['mirror-blob', 'Organic black', [738, 876, 26]], ['mirror-blob-brass', 'Organic brass', [665, 789, 26]], ['mirror-octagon', 'Octagon gold', [702, 702, 34]],
    ['mirror-sun-gold', 'Sun gold', [875, 875, 30]], ['mirror-sun-black', 'Sun black', [875, 875, 30]], ['mirror-window', 'Window mirror', [800, 1103, 30]], ['mirror-window-arch', 'Arched window mirror', [900, 1400, 30]],
    ['mirror-ornate-gold', 'Ornate gold', [700, 1034, 41]], ['mirror-ornate-silver', 'Ornate silver', [700, 1034, 41]], ['mirror-rattan', 'Rattan rings', [730, 730, 18]], ['mirror-strap', 'Round with strap', [600, 832, 57]],
    ['mirror-trio-brass', 'Three circles brass', [760, 660, 24]], ['mirror-hexagons', 'Seven hexagons', [795, 764, 18]], ['mirror-led-round', 'LED round', [700, 700, 32]], ['mirror-led-rect', 'LED 100 × 70', [1000, 700, 32]],
    ['mirror-led-tall', 'LED 60 × 100', [600, 1000, 32]], ['mirror-led-oval', 'LED oval', [600, 1000, 32]], ['mirror-vanity-bulbs', 'Make-up mirror with bulbs', [800, 600, 85]],
  ] },
  { cat: 'ic-mirror', mode: 'module', free: true, list: [
    ['mirror-floor-arch-black', 'Floor mirror arch black', [800, 1790, 254]], ['mirror-floor-arch-gold', 'Floor mirror arch gold', [800, 1790, 254]], ['mirror-floor-oak', 'Floor mirror oak', [750, 1796, 255]], ['mirror-cheval-walnut', 'Standing mirror walnut', [644, 1681, 472]],
    ['mirror-cheval-black', 'Standing mirror black', [644, 1681, 472]],
  ] },
  { cat: 'ic-hood', mode: 'wall', elev: 1550, list: [
    ['hood-box-60', 'Chimney 60 steel', [600, 900, 505]], ['hood-box-90', 'Chimney 90 steel', [900, 900, 505]], ['hood-box-90-black', 'Chimney 90 black', [900, 900, 505]], ['hood-slim-60', 'Slim 60 steel', [600, 810, 485]],
    ['hood-slim-90-black', 'Slim 90 black', [900, 810, 485]], ['hood-slim-90-white', 'Slim 90 white', [900, 810, 485]], ['hood-glass-60', 'Curved glass 60', [600, 792, 500]], ['hood-glass-90', 'Curved glass 90', [900, 792, 500]],
    ['hood-slant-60-black', 'Angled 60 black glass', [600, 806, 521]], ['hood-slant-90-black', 'Angled 90 black glass', [900, 806, 521]], ['hood-slant-60-white', 'Angled 60 white glass', [600, 806, 521]], ['hood-slant-90-white', 'Angled 90 white glass', [900, 806, 521]],
    ['hood-tube-black', 'Tube black', [390, 905, 392]], ['hood-tube-copper', 'Tube copper', [390, 905, 392]], ['hood-retro-cream', 'Retro 60 cream', [604, 880, 504]], ['hood-retro-black', 'Retro 60 black', [604, 880, 504]],
    ['hood-rustic-white', 'Rustic 90 white', [940, 953, 540]], ['hood-rustic-sage', 'Rustic 90 sage', [940, 953, 540]], ['hood-rustic-copper', 'Rustic 90 copper', [940, 953, 546]],
  ] },
  { cat: 'ic-hood', mode: 'ceiling', list: [
    ['hood-island-steel', 'Island 90 steel', [900, 825, 605]], ['hood-island-black', 'Island 90 black', [900, 825, 605]], ['hood-island-tube', 'Island tube steel', [420, 905, 422]], ['hood-island-frame', 'Island with shelf', [1000, 825, 416]],
  ] },
  { cat: 'ic-hood', mode: 'volume', fit: [fitOf(false, 0), fitOf(false, -1), fitOf(false, 1)], list: [
    ['hood-tele-60', 'Telescopic 60', [600, 176, 330]], ['hood-tele-90', 'Telescopic 90', [900, 176, 330]], ['hood-insert-52', 'Built-in 52', [520, 239, 300]], ['hood-insert-80', 'Built-in 80', [800, 239, 300]],
  ] },
  { cat: 'ic-hob', mode: 'face', list: [
    ['hob-gas-60-steel', 'Gas 60 steel', [590, 57, 510], [560, 490]], ['hob-gas-60-black', 'Gas 60 black glass', [592, 57, 512], [560, 490]], ['hob-gas-60-white', 'Gas 60 white glass', [592, 57, 512], [560, 490]], ['hob-gas-60-cream', 'Gas 60 cream', [592, 57, 512], [560, 490]],
    ['hob-gas-75-5', 'Gas 75, 5 burners', [752, 57, 512], [560, 490]], ['hob-gas-90-steel', 'Gas 90 steel', [860, 57, 510], [830, 490]], ['hob-gas-90-black', 'Gas 90 black glass', [862, 57, 512], [830, 490]], ['hob-gas-30', 'Gas 30, 2 burners', [290, 57, 510], [268, 490]],
    ['hob-wok-30', 'Wok 30', [292, 57, 512], [268, 490]], ['hob-ind-60', 'Induction 60', [590, 7, 520], [560, 490]], ['hob-ind-60-frame', 'Induction 60 framed', [596, 9, 526], [560, 490]], ['hob-ind-80', 'Induction 80', [780, 7, 520], [750, 490]],
    ['hob-ind-flex', 'Induction 80 flex', [780, 7, 520], [750, 490]], ['hob-ind-vent', 'Induction 83 with extractor', [830, 16, 520], [800, 490]], ['hob-ind-30', 'Induction 30', [290, 7, 520], [268, 490]], ['hob-ceramic-60', 'Ceramic 60', [596, 9, 526], [560, 490]],
    ['hob-ceramic-80', 'Ceramic 80', [780, 7, 520], [750, 490]],
  ] },
  { cat: 'ic-hob', mode: 'module', list: [
    ['cooker-60-steel', 'Cooker 60 steel', [604, 889, 671]], ['cooker-60-white', 'Cooker 60 white', [604, 889, 671]], ['cooker-60-black', 'Cooker 60 black', [604, 889, 671]], ['cooker-electric-white', 'Electric cooker 50', [503, 859, 648]],
    ['cooker-90-steel', 'Range 90 steel', [904, 889, 671]], ['cooker-90-cream', 'Range 90 cream', [904, 889, 671]], ['cooker-90-navy', 'Range 90 navy', [904, 889, 671]], ['cooker-90-red', 'Range 90 red', [904, 889, 671]],
    ['cooker-120-black', 'Range 120 black', [1204, 889, 671]],
  ] },
  { cat: 'ic-cook', mode: 'top', list: [
    ['service-gold', 'Dinner service gold rim', [478, 109, 360]], ['service-stone', 'Dinner service stone', [478, 109, 360]], ['service-terra', 'Dinner service terracotta', [478, 109, 360]], ['service-green', 'Dinner service green', [478, 109, 360]],
    ['service-blue', 'Dinner service blue', [478, 109, 360]], ['service-cini', 'Dinner service tile pattern', [478, 109, 360]], ['place-gold', 'Place setting gold', [440, 205, 320]], ['place-stone', 'Place setting dark', [440, 205, 320]],
    ['place-cini', 'Place setting tile pattern', [440, 205, 320]], ['bowls-cini-3', 'Three tile bowls', [366, 53, 284]], ['casserole-clay', 'Clay casserole', [328, 186, 251]], ['salad-bowl-wood', 'Salad bowl', [411, 218, 316]],
    ['cake-tiers', 'Three-tier cake stand', [283, 413, 283]], ['glasses-tray', 'Water glasses on a tray', [392, 266, 392]], ['glasses-tray-green', 'Green glasses on a tray', [392, 266, 392]], ['whisky-set', 'Whisky set', [340, 249, 220]],
    ['champagne-flutes', 'Champagne flutes', [141, 220, 95]], ['napkin-cutlery', 'Cutlery pot', [122, 263, 121]], ['spice-jars', 'Spice jars', [448, 106, 81]], ['jam-jars', 'Jam jars', [264, 106, 81]],
  ] },
  { cat: 'ic-tea', mode: 'top', list: [
    ['coffee-set-copper', 'Copper coffee set', [434, 200, 434]],
  ] },
  { cat: 'ic-food', mode: 'top', list: [
    ['food-breakfast', 'Breakfast tray', [460, 101, 319]], ['food-simit', 'Simit and tea', [330, 110, 220]], ['food-baklava', 'Baklava', [304, 40, 304]], ['food-lokum', 'Turkish delight', [273, 138, 273]],
    ['food-cheese', 'Cheese board', [400, 76, 240]], ['food-cookies', 'Cookie jar', [189, 225, 189]], ['food-eggs', 'Basket of eggs', [270, 258, 270]], ['food-lemons', 'Lemons in a vase', [167, 276, 168]],
    ['food-oranges', 'Bowl of oranges', [303, 196, 303]], ['food-grapes', 'Grapes', [324, 100, 324]], ['food-watermelon', 'Watermelon', [420, 120, 270]],
  ] },
  { cat: 'ic-vase', mode: 'top', list: [
    ['flowers-roses-red', 'Red roses', [272, 518, 256]], ['flowers-roses-blush', 'Blush roses', [267, 399, 282]], ['flowers-peony', 'Peonies', [318, 477, 311]], ['flowers-sunflower', 'Sunflowers', [421, 634, 342]],
    ['flowers-hydrangea', 'Hydrangeas blue', [293, 377, 291]], ['flowers-hydrangea-pink', 'Hydrangeas pink', [298, 453, 255]], ['flowers-calla', 'Calla lilies', [306, 671, 307]], ['flowers-lavender', 'Lavender bunch', [285, 538, 295]],
    ['flowers-cotton', 'Cotton branches', [340, 672, 330]], ['flowers-wheat', 'Wheat', [357, 639, 347]], ['vase-ginger-blue', 'Ginger jar blue', [244, 375, 244]], ['vase-ginger-cini', 'Ginger jar tile pattern', [244, 375, 244]],
    ['vase-amphora', 'Amphora', [290, 528, 285]], ['vase-fluted-white', 'Fluted vase white', [193, 316, 193]], ['vase-fluted-green', 'Fluted vase green', [193, 316, 193]], ['vase-fluted-amber', 'Fluted vase amber', [193, 316, 193]],
  ] },
  { cat: 'ic-plant', mode: 'module', free: true, list: [
    ['plant-monstera', 'Monstera', [1190, 1147, 1144]], ['plant-monstera-basket', 'Monstera in a basket', [1309, 1244, 1258]], ['plant-kentia', 'Kentia palm', [1814, 1780, 1766]], ['plant-areca', 'Areca palm', [1424, 1537, 1404]],
    ['plant-fiddle', 'Fiddle leaf fig', [625, 1731, 610]], ['plant-rubber', 'Rubber plant', [565, 1426, 500]], ['plant-olive', 'Olive tree', [710, 1442, 783]], ['plant-strelitzia', 'Bird of paradise', [1285, 1706, 1180]],
    ['plant-banana', 'Banana plant', [1726, 1570, 1672]], ['plant-yucca', 'Yucca', [1012, 1538, 968]], ['plant-dracaena', 'Dracaena', [800, 1431, 763]], ['plant-snake-tall', 'Snake plant on legs', [344, 1140, 366]],
    ['plant-cactus-tall', 'Tall cactus', [444, 1274, 320]], ['plant-fern-stand', 'Fern on a stand', [1149, 978, 1153]], ['plant-topiary-ball', 'Boxwood ball', [435, 654, 434]], ['plant-topiary-tree', 'Boxwood tree', [451, 1344, 451]],
    ['plant-topiary-three', 'Boxwood, three balls', [399, 1300, 396]],
  ] },
  { cat: 'ic-plant', mode: 'top', list: [
    ['plant-monstera-small', 'Small monstera', [595, 582, 572]], ['plant-zz', 'ZZ plant', [621, 677, 645]], ['plant-peace-lily', 'Peace lily', [615, 837, 628]], ['plant-snake-small', 'Small snake plant', [191, 573, 200]],
    ['plant-aloe', 'Aloe vera', [382, 374, 393]], ['plant-fern', 'Boston fern', [775, 447, 778]], ['plant-fern-real', 'Nest fern', [552, 457, 613]], ['plant-pothos', 'Pothos', [362, 257, 369]],
    ['plant-pearls', 'String of pearls', [194, 392, 192]], ['plant-begonia', 'Begonia', [477, 354, 469]], ['plant-bonsai', 'Bonsai', [369, 439, 204]], ['plant-lavender', 'Lavender', [222, 442, 219]],
  ] },
  { cat: 'ic-plant', mode: 'ceiling', list: [
    ['hanging-pothos', 'Hanging pothos', [430, 1367, 424]], ['hanging-ivy', 'Hanging ivy', [361, 1271, 356]], ['hanging-fern', 'Hanging fern', [962, 856, 965]], ['hanging-pearls', 'Hanging pearls', [241, 1071, 237]],
  ] },
  { cat: 'ic-deco', mode: 'top', list: [
    ['orn-books-ends', 'Books and bookends', [385, 240, 161]], ['orn-photo-trio', 'Three photo frames', [420, 240, 133]], ['orn-perfume-tray', 'Perfume tray', [374, 124, 254]], ['orn-dervish', 'Whirling dervish', [254, 327, 252]],
    ['orn-nazar', 'Evil eye stand', [184, 210, 60]], ['plate-stand-cini', 'Tile plate on a stand', [253, 261, 136]], ['plate-stand-cini-blue', 'Blue tile plate on a stand', [253, 261, 136]], ['orn-loops-black', 'Loop sculpture black', [190, 297, 90]],
    ['orn-loops-gold', 'Loop sculpture gold', [190, 297, 90]], ['orn-heart', 'Golden heart', [166, 200, 60]], ['orn-pineapple', 'Golden pineapple', [208, 283, 202]], ['orn-stones', 'Balanced stones', [220, 129, 120]],
    ['orn-houses', 'Three houses', [260, 238, 70]], ['orn-beads-bowl', 'Bowl with beads', [281, 72, 281]], ['orn-sailboat', 'Sailboat', [300, 424, 80]], ['cushions-zigzag', 'Two cushions', [940, 450, 452]],
  ] },
  { cat: 'ic-lamp', mode: 'top', list: [
    ['lamp-pipe', 'Pipe lamp', [183, 364, 262]], ['candle-hurricane', 'Hurricane candles', [270, 262, 154]], ['candle-tealights', 'Tealights', [380, 84, 100]],
  ] },
  { cat: 'ic-floor', mode: 'module', free: true, list: [
    ['floor-ladder-blanket', 'Blanket ladder', [517, 1722, 383]], ['floor-coat-stand', 'Coat stand black', [356, 1742, 356]], ['floor-coat-stand-oak', 'Coat stand oak', [356, 1742, 356]], ['floor-screen-cane', 'Room divider', [1252, 1730, 209]],
    ['floor-log-holder', 'Log holder', [619, 625, 348]],
  ] },
  { cat: 'ic-wall', mode: 'wall', elev: 1400, list: [
    ['wall-plates-cini', 'Tile plates on the wall', [714, 525, 25]], ['wall-plates-blue', 'Blue plates on the wall', [627, 463, 25]], ['wall-nazar', 'Evil eye hanging', [180, 706, 19]],
  ] },
];
function roomItems(): SceneItem[] {
  let k = 700;
  // LED: panel boyunca uzar, önden 40; gömmede profil kadar kanal açılır. Spot: gömme çapında delik.
  const along: ItemFits = [fitOf(true, 0, 0, 20), fitOf(false, -1), fitOf(false, 1, 40)], groove = (h: number): ItemCut[] => [{ id: genId('ic'), side: 'y-', shape: 'rect', u: 0, v: 0, w: 1, h, depth: 0, full: true }], bore = (d: number): ItemCut[] => [{ id: genId('ic'), side: 'y-', shape: 'circle', u: 0, v: 0, w: d, h: d, depth: 12 }];
  const LED: Array<[string, string, Vec3, Partial<SceneItem>]> = [
    ['led-strip', 'LED tape', [500, 3, 10], { fit: along }], ['led-prof', 'LED profile', [500, 8, 17], { fit: along }], ['led-prof-black', 'LED profile black', [500, 8, 17], { fit: along }], ['led-rec', 'Recessed LED profile (groove)', [500, 8, 18], { fit: [along[0], fitOf(false, -1, -8), along[2]], cuts: groove(18) }], ['led-rec-black', 'Recessed LED profile black (groove)', [500, 8, 18], { fit: [along[0], fitOf(false, -1, -8), along[2]], cuts: groove(18) }], ['led-corner', 'Corner LED profile', [500, 16, 16], { fit: along }],
    ['puck-steel', 'Recessed spot steel Ø65', [65, 6, 65], { cuts: bore(58) }], ['puck-black', 'Recessed spot black Ø65', [65, 6, 65], { cuts: bore(58) }], ['puck-white', 'Surface spot white Ø60', [60, 12, 60], {}],
  ];
  return [
    ...LED.map(([m, name, size, more]) => normalizeItem({ ...newItem('face', 'ic-light', name), id: `item-gen-${m}`, modelId: `${GEN}${m}`, size, createdAt: Date.now() + k++, ...more })),
    ...ROOM().flatMap(g => g.list.map(([m, name, size, cut]) => normalizeItem({ ...newItem(g.mode, g.cat, name), id: `item-dc-${m}`, modelId: `dc:${m}`, size, createdAt: Date.now() + k++, ...(g.elev ? { elev: g.elev } : {}), ...(g.free ? { free: true } : {}), ...(g.fit ? { fit: g.fit } : {}),
      ...(cut ? { side: 'pick' as FaceSide, cuts: [{ id: genId('ic'), side: 'y-' as AxisDir, shape: 'rect' as const, u: 0, v: 0, w: cut[0], h: cut[1], depth: 0 }] } : {}) }))),
    ...CURTAINS.flatMap(g => g.list.map(([m, name]) => normalizeItem({ ...newItem('wall', 'ic-curtain', name), id: `item-gen-${m}`, modelId: `${GEN}${m}`, size: g.size, elev: g.elev, dress: g.dress, createdAt: Date.now() + k++ }))),
  ];
}
/** EVYELER: piyasadaki ankastre evyelerin ölçü sınıfları — dış ölçü 860 × 500 ise tezgahta 840 × 480 (R15) açılır (her yandan 10 mm oturur); tezgah altı evyede tekne ağzı kadar. */
const SINKS: Array<[string, string, Vec3, [number, number, number]]> = [
  ['1d-inox', 'Steel 86, 1 bowl + drainer', [860, 572, 500], [840, 480, 15]], ['1d-inox', 'Steel 78, 1 bowl + drainer', [780, 572, 500], [760, 480, 15]], ['15d-inox', 'Steel 100, 1½ bowls + drainer', [1000, 572, 500], [980, 480, 15]],
  ['2d-inox', 'Steel 116, 2 bowls + drainer', [1160, 572, 500], [1140, 480, 15]], ['2-inox', 'Steel 86, 2 bowls', [860, 572, 500], [840, 480, 15]], ['1-inox', 'Steel 56, 1 bowl', [560, 572, 500], [540, 480, 15]], ['round-inox', 'Steel round Ø51', [510, 225, 510], [490, 490, -1]],
  ['1d-sblack', 'Granite black 86, 1 bowl + drainer', [860, 592, 500], [840, 480, 15]], ['1d-swhite', 'Granite white 86, 1 bowl + drainer', [860, 592, 500], [840, 480, 15]], ['1d-sgrey', 'Granite grey 86, 1 bowl + drainer', [860, 592, 500], [840, 480, 15]],
  ['15d-sblack', 'Granite black 100, 1½ bowls + drainer', [1000, 592, 500], [980, 480, 15]], ['2-swhite', 'Granite white 86, 2 bowls', [860, 592, 500], [840, 480, 15]], ['1-sblack', 'Granite black 56, 1 bowl', [560, 592, 500], [540, 480, 15]],
  ['u1-inox', 'Undermount steel 54', [540, 222, 440], [500, 400, 30]], ['u2-inox', 'Undermount steel 80, 2 bowls', [800, 222, 440], [760, 400, 30]], ['u1-sblack', 'Undermount black 54', [540, 222, 440], [500, 400, 30]],
];
function sinkItems(): SceneItem[] {
  let k = 1500;
  return [
    ...SINKS.map(([m, name, size, [w, h, r]]) => normalizeItem({ ...newItem('sink', 'ic-sink', name), id: `item-gen-sink-${m}-${size[0]}`, modelId: `${GEN}sink-${m}`, size, createdAt: Date.now() + k++,
      sink: { above: sinkUp(m.split('-')[0]), hand: /^\d+d-/.test(m), ...(m[0] === 'u' ? { under: true } : {}), u: 0, w }, cuts: [{ id: genId('ic'), side: 'y-', shape: r < 0 ? 'circle' : 'rect', u: 0, v: 0, w, h, depth: 0, ...(r > 0 ? { r } : {}) }] })),
    ...([['chrome', 'Tap chrome'], ['sblack', 'Tap black'], ['brass', 'Tap brass']] as const).map(([m, name]) => normalizeItem({ ...newItem('top', 'ic-sink', name), id: `item-gen-tap-${m}`, modelId: `${GEN}tap-${m}`, size: [86, 350, 224], createdAt: Date.now() + k++ })),
  ];
}
/** Hazır başlıkların üst başlığı. */
const CAT_GROUP: Record<string, ItemGroup> = { 'ic-inside': 'cabinet', 'ic-rails': 'cabinet', 'ic-light': 'cabinet', 'ic-drawer': 'cabinet', 'ic-appl': 'kitchen', 'ic-dish': 'kitchen', 'ic-fridge': 'kitchen', 'ic-oven': 'kitchen', 'ic-hood': 'kitchen', 'ic-hob': 'kitchen', 'ic-sink': 'kitchen', 'ic-tea': 'kitchen', 'ic-small': 'kitchen', 'ic-cook': 'kitchen', 'ic-food': 'kitchen', 'ic-top': 'kitchen',
  'ic-sofa': 'furniture', 'ic-armchair': 'furniture', 'ic-coffee': 'furniture', 'ic-dining': 'furniture', 'ic-ktable': 'furniture', 'ic-chair': 'furniture', 'ic-bar': 'furniture', 'ic-vase': 'decor', 'ic-plant': 'decor', 'ic-deco': 'decor', 'ic-lamp': 'decor', 'ic-rug': 'decor', 'ic-mirror': 'decor', 'ic-decor': 'decor', 'ic-floor': 'decor',
  'ic-ceiling': 'room', 'ic-curtain': 'room', 'ic-socket': 'room', 'ic-heat': 'room', 'ic-wall': 'room' };
export const groupOfCat = (c: ItemCat | null | undefined): ItemGroup => c?.group ?? CAT_GROUP[c?.id ?? ''] ?? 'cabinet';
/** Sürüm 2'nin kayıtları (aynı ağ birkaç ölçüyle gelebilir → kimlikte ölçü de var). */
function extraItems(): SceneItem[] {
  let k = 100;
  return EXTRAS().flatMap(g => g.list.map(([m, name, size, x]) => normalizeItem({ ...newItem(g.mode, g.cat, name), id: `item-gen-${m}-${size[0]}`, modelId: `${GEN}${m}`, size, createdAt: Date.now() + k++, ...(typeof x === 'number' ? { elev: x } : x ? { fit: x } : {}) })));
}
function applianceItems(): SceneItem[] {
  let k = 0;
  return APPLIANCES.flatMap(g => g.list.map(([m, name, size, credit]) => normalizeItem({ ...newItem(g.mode, g.cat, name), id: `item-ap-${m}`, modelId: `ap:${m}`, size, createdAt: Date.now() + k++, ...(g.lip ? { lip: g.lip } : {}), ...(credit ? { credit } : {}) })));
}
const SEED_KEY = 'yago.items.seeded';
let _saveJob: Promise<void> = Promise.resolve();
function persist(what: 'list' | 'cats'): void {
  const s = iget();
  _saveJob = _saveJob.then(() => libraryPut('settings', what === 'list' ? { id: SCENE_ITEMS_ID, list: s.list } : { id: SCENE_ITEM_CATS_ID, list: s.cats, pack: READY_REV })).catch(e => console.warn('[YAGO][AKSESUAR] katalog kaydedilemedi:', e));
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
  const had = catRec?.pack ?? 0, more = had < READY_REV;
  const drop = (ids: string[]) => { list = list.filter(x => !(ids.includes(x.id) && !x.modelId && !x.updatedAt)); }, put = (l: SceneItem[]) => { list = [...list, ...l.filter(a => !list.some(x => x.id === a.id))]; };
  if (had < 1) {
    drop(['item-seed-oven', 'item-seed-dish', 'item-seed-fridge']); put(applianceItems());
    const low = cats.reduce((m, c) => Math.min(m, c.order), 0);
    cats = [...APPL_CATS.filter(([id]) => !cats.some(c => c.id === id)).map(([id, name], i) => ({ id, name, order: low - APPL_CATS.length + i })), ...cats];
    if (!list.some(x => x.cat === 'ic-appl')) cats = cats.filter(c => c.id !== 'ic-appl');
  }
  if (had < 2) {
    drop(['item-seed-tray', 'item-seed-picture', 'item-seed-clock', 'item-seed-socket']); put(extraItems());
    // Duvar başlıkları yan yana, listenin sonunda; çekmece başlığı silinmişse geri gelir.
    let end = cats.reduce((m, c) => Math.max(m, c.order), 0);
    if (!cats.some(c => c.id === 'ic-drawer')) cats = [...cats, { id: 'ic-drawer', name: 'Drawer inserts', order: ++end }];
    for (const [id, name] of WALL_CATS) { const c = cats.find(x => x.id === id); cats = [...cats.filter(x => x.id !== id), { id, name: c?.name ?? name, order: ++end }]; }
  }
  if (had < 3) {
    drop(['item-seed-coffee']); put(decorItems());
    // Süs başlıkları duvar başlıklarından hemen önce; boş kalan eski "On the worktop" kalkar.
    const all = sortedItemCats(cats).filter(c => c.id !== 'ic-top' || list.some(x => x.cat === 'ic-top')), fresh = DECOR_CATS.filter(([id]) => !all.some(c => c.id === id)).map(([id, name]) => ({ id, name, order: 0 }));
    const w = all.findIndex(c => WALL_CATS.some(([id]) => id === c.id)), cut = w < 0 ? all.length : w;
    cats = [...all.slice(0, cut), ...fresh, ...all.slice(cut)].map((c, order) => ({ ...c, order }));
  }
  if (had < 4) {
    // Halı ve aynalar kendi başlığına geçer (kullanıcının taşıdıkları kalır); yenileri eklenir.
    list = list.map(x => (x.cat === 'ic-floor' && x.id.startsWith('item-dc-rug-') ? { ...x, cat: 'ic-rug', free: true } : (x.cat === 'ic-decor' && (x.id.startsWith('item-gen-mir-') || x.id === 'item-dc-wall-mirror-gold')) ? { ...x, cat: 'ic-mirror' }
      : x.mode === 'module' && !x.updatedAt && x.id.startsWith('item-dc-') ? { ...x, free: true } : x));
    put(roomItems());
    const end = cats.reduce((m, c) => Math.max(m, c.order), 0); cats = [...cats, ...ROOM_CATS.filter(([id]) => !cats.some(c => c.id === id)).map(([id, name], i) => ({ id, name, order: end + 1 + i }))].map(c => (c.id === 'ic-decor' && c.name === 'Pictures, mirrors & clocks' ? { ...c, name: 'Pictures & clocks' } : c));
  }
  if (had < 5) {
    put(sinkItems());
    if (!cats.some(c => c.id === 'ic-sink')) { const all = sortedItemCats(cats), at = all.findIndex(c => c.id === 'ic-hob'); all.splice(at < 0 ? all.length : at + 1, 0, { id: 'ic-sink', name: 'Sinks & taps', order: 0 }); cats = all.map((c, order) => ({ ...c, order })); }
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
  for (const d of _topSinks().defs) for (const id of of(d)) out.add(id);
  return [...out];
}
/** Hiçbir kayıtta / sahnede kalmayan model dosyasını siler (yalnız verilenleri: başka düzenleyicilerin taslaklarına dokunmaz). */
export async function dropItemModels(ids: Array<string | null | undefined>): Promise<void> {
  const st = useAppStore.getState(), used = new Set([...itemModelIds(), ...st.legModels.flatMap(l => l.parts.map(p => p.modelId)), ...st.connectors.flatMap(c => c.parts.map(p => p.modelId)), ...st.handles.flatMap(h => (h.modelId ? [h.modelId] : []))]);
  for (const id of new Set(ids)) if (id && !isReadyModel(id) && !used.has(id)) await deleteAccessoryModel(id);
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
  const s = iget(), c: ItemCat = { id: genId('icat'), name, order: s.cats.reduce((m, x) => Math.max(m, x.order), -1) + 1, group: groupOfCat(s.cats.find(x => x.id === s.openCat)) };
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

// ═════════════════════════════════════════ ÖLÇÜYE GÖRE KURULAN MODELLER (`gen:<ad>`) ═════════════════════════════════════════
/* Kaşıklık · priz · radyatör · tablo · ayna · saat …: ağ dosyadan gelmez, parçanın O ANKİ ölçüsüne göre kurulur. Çekmece genişleyince kaşıklığa
   bölme eklenir (duvarı kalınlaşmaz), radyatöre dilim eklenir, tablonun çerçevesi aynı kalır. Çizimde yalnız adı durur. Çerçeve: x ortalı, y tabandan
   yukarı, +z öne (duvarda: duvardan dışarı); biten ağ kutunun ortasına alınır ve tam ölçüye getirilir. Marka / gerçek eser kopyası yoktur. */
const GEN = 'gen:';
export const isGenModel = (id: string | null | undefined): boolean => !!id && id.startsWith(GEN);
/** Programla gelen model mi (paketten ya da ölçüye göre kurulan): dosyası yoktur, silinmez. */
export const isReadyModel = (id: string | null | undefined): boolean => isPackModel(id) || isGenModel(id);
type Ctx = CanvasRenderingContext2D;
const canvasTex = (w: number, h: number, draw: (x: Ctx, w: number, h: number) => void, wrap = false): THREE.Texture | null => {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); if (!x) return null;
  draw(x, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
};
/** Tekrarlanabilir rastgele sayı (her açılışta aynı desen). */
const seeded = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const woodTex = (base: string, dark: string, seed: number) => canvasTex(512, 256, (x, w, h) => {
  const r = seeded(seed); x.fillStyle = base; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 150; i++) { const y = r() * h, a = 1 + r() * 4, k = 1 + Math.floor(r() * 2); x.globalAlpha = 0.05 + r() * 0.16; x.strokeStyle = dark; x.lineWidth = 0.5 + r() * 1.6; x.beginPath(); for (let i2 = 0; i2 <= 32; i2++) { const px = i2 / 32 * w, py = y + Math.sin(i2 / 32 * Math.PI * 2 * k) * a; if (i2) x.lineTo(px, py); else x.moveTo(px, py); } x.stroke(); }
  x.globalAlpha = 1;
}, true);
/** Duvar resimleri: özgün, basit kompozisyonlar. */
const ART: Record<string, (x: Ctx, w: number, h: number) => void> = {
  arches: (x, w, h) => { x.fillStyle = '#efe6d8'; x.fillRect(0, 0, w, h); const s = Math.min(w, h); const arc = (cx: number, by: number, r: number, c: string) => { x.fillStyle = c; x.beginPath(); x.moveTo(cx - r, by); x.lineTo(cx - r, by - r); x.arc(cx, by - r, r, Math.PI, 0); x.lineTo(cx + r, by); x.fill(); };
    ['#c4704b', '#e0a77f', '#efe6d8', '#6f7f6a'].forEach((c, i) => arc(w * 0.42, h * 0.86, s * (0.34 - i * 0.075), c)); x.fillStyle = '#d9a441'; x.beginPath(); x.arc(w * 0.7, h * 0.26, s * 0.13, 0, 7); x.fill(); x.fillStyle = '#3e4a47'; x.fillRect(w * 0.1, h * 0.86, w * 0.8, s * 0.012); },
  hills: (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#dfe6e6'); g.addColorStop(0.55, '#f1ddc6'); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = '#f7ecd9'; x.beginPath(); x.arc(w * 0.66, h * 0.33, Math.min(w, h) * 0.1, 0, 7); x.fill();
    ['#b9c5c4', '#8fa3a4', '#64807f', '#3f5a5b', '#25393c'].forEach((c, i) => { x.fillStyle = c; x.beginPath(); x.moveTo(0, h); for (let k = 0; k <= 60; k++) { const t = k / 60; x.lineTo(t * w, h * (0.45 + i * 0.11) - Math.sin(t * (3 + i * 1.3) + i * 1.9) * h * 0.07 - Math.sin(t * 11 + i * 3) * h * 0.014); } x.lineTo(w, h); x.fill(); }); },
  leaf: (x, w, h) => { x.fillStyle = '#f5f1e9'; x.fillRect(0, 0, w, h); const s = Math.min(w, h); x.strokeStyle = '#3c4a3f'; x.lineCap = 'round'; const top = h * 0.14, bot = h * 0.9, X = (t: number) => w * 0.5 + Math.sin(t * 2.4) * s * 0.06;
    x.lineWidth = s * 0.008; x.beginPath(); for (let i = 0; i <= 30; i++) x.lineTo(X(i / 30), bot + (top - bot) * i / 30); x.stroke();
    for (let i = 0; i < 9; i++) for (const d of [-1, 1]) { const t = 0.16 + i * 0.092, y = bot + (top - bot) * t, l = s * 0.27 * (1.1 - t), cx = X(t) + d * l * 0.62, cy = y - l * 0.36; x.fillStyle = i % 2 ? '#7f927f' : '#5e7363'; x.save(); x.translate(cx, cy); x.rotate(d * -0.52); x.beginPath(); x.ellipse(0, 0, l * 0.62, l * 0.2, 0, 0, 7); x.fill(); x.restore(); } },
  blocks: (x, w, h) => { x.fillStyle = '#ece7de'; x.fillRect(0, 0, w, h); const c = ['#24323b', '#c65f3a', '#d8b36a', '#8da2a0', '#ece7de', '#5a3f36'], r = seeded(41), n = w > h ? 4 : 3, m = Math.max(1, Math.round(n * h / w)), a = w / n, b = h / m;
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { x.fillStyle = c[Math.floor(r() * 6)]; x.fillRect(i * a, j * b, a + 1, b + 1); x.fillStyle = c[Math.floor(r() * 6)]; x.beginPath(); const q = Math.floor(r() * 4), px = i * a + (q % 2 ? a : 0), py = j * b + (q > 1 ? b : 0); x.save(); x.beginPath(); x.rect(i * a, j * b, a, b); x.clip(); x.beginPath(); x.ellipse(px, py, a, b, 0, 0, 7); x.fill(); x.restore(); } },
  sea: (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#e9ddd0'); g.addColorStop(0.46, '#f3e9dc'); g.addColorStop(0.47, '#7f9aa3'); g.addColorStop(0.8, '#3f6470'); g.addColorStop(1, '#d9c9ae'); x.fillStyle = g; x.fillRect(0, 0, w, h); const r = seeded(9); x.strokeStyle = '#f7f3ea'; x.lineCap = 'round';
    for (let i = 0; i < 70; i++) { const t = r(), y = h * (0.49 + t * 0.36); x.globalAlpha = 0.15 + t * 0.4; x.lineWidth = 1 + t * 3; const px = r() * w, l = w * (0.02 + t * 0.12); x.beginPath(); x.moveTo(px, y); x.quadraticCurveTo(px + l / 2, y - 2 - t * 4, px + l, y); x.stroke(); } x.globalAlpha = 1; },
  ink: (x, w, h) => { x.fillStyle = '#f4f1ea'; x.fillRect(0, 0, w, h); const r = seeded(77), s = Math.min(w, h) * 0.31; x.strokeStyle = '#1f2224'; x.lineCap = 'round'; for (let k = 0; k < 26; k++) { x.globalAlpha = 0.25 + r() * 0.5; x.lineWidth = s * (0.01 + r() * 0.035); x.beginPath(); x.arc(w / 2 + (r() - 0.5) * s * 0.04, h / 2 + (r() - 0.5) * s * 0.04, s + (r() - 0.5) * s * 0.24, -1.2 + r() * 0.2, 4.4 + r() * 0.5); x.stroke(); } x.globalAlpha = 1; x.fillStyle = '#b5452c'; x.fillRect(w * 0.76, h * 0.82, s * 0.14, s * 0.14); },
};
let _weave: THREE.Texture | null = null;
/** Dokuma kabartması (perde kumaşı). */
const weaveTex = (): THREE.Texture | null => (_weave ??= (() => { const t = canvasTex(64, 64, x => { for (let j = 0; j < 64; j += 4) for (let i = 0; i < 64; i += 4) { const o = ((i + j) / 4) % 2; x.fillStyle = o ? 'rgb(112,128,250)' : 'rgb(144,128,250)'; x.fillRect(i, j, 2, 4); x.fillStyle = o ? 'rgb(128,112,250)' : 'rgb(128,144,250)'; x.fillRect(i + 2, j, 2, 4); } }, true); if (t) { t.colorSpace = THREE.NoColorSpace; t.repeat.set(24, 40); } return t; })());
const DIAL: Record<string, [string, string]> = { white: ['#fbfaf6', '#26282a'], black: ['#1d1f21', '#eceae4'], oak: ['#d9b98c', '#33291d'] };
const _genMats = new Map<string, THREE.Material>();
/** Malzeme (ad başına bir kez). `art:<resim>:<oran>` · `dial:<ton>` · `text:<yazı>` baskılı yüzeylerdir. */
function genMat(k: string): THREE.Material {
  const hit = _genMats.get(k); if (hit) return hit;
  const M = (color: string, metalness: number, roughness: number, more: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ name: k, color, metalness, roughness, side: THREE.DoubleSide, ...more });
  const print = (t: THREE.Texture | null, rough = 0.6, more: THREE.MeshStandardMaterialParameters = {}) => M('#ffffff', 0, rough, { map: t, ...more });
  const [kind, a, b] = k.split(':');
  const make = (): THREE.Material => {
    if (kind === 'art') { const r = Number(b) || 1, W = r >= 1 ? 1024 : Math.round(1024 * r), H = r >= 1 ? Math.round(1024 / r) : 1024; return print(canvasTex(W, H, ART[a] ?? ART.arches), 0.75); }
    if (kind === 'cloth') return M(a, 0, 0.92, { normalMap: weaveTex(), normalScale: new THREE.Vector2(0.5, 0.5) });
    if (kind === 'sheer') return M(a, 0, 0.95, { transparent: true, opacity: 0.42, depthWrite: false });
    if (kind === 'dial') return print(canvasTex(512, 512, (x, w) => { const [bg, ink] = DIAL[a] ?? DIAL.white, c = w / 2; x.fillStyle = bg; x.fillRect(0, 0, w, w); x.strokeStyle = x.fillStyle = ink; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '500 50px "Helvetica Neue", Arial, sans-serif';
      for (let i = 0; i < 60; i++) { const t = i * Math.PI / 30, big = i % 5 === 0, r0 = c * (big ? 0.87 : 0.9); x.lineWidth = big ? 6 : 2; x.beginPath(); x.moveTo(c + Math.cos(t) * r0, c + Math.sin(t) * r0); x.lineTo(c + Math.cos(t) * c * 0.94, c + Math.sin(t) * c * 0.94); x.stroke(); }
      if (a !== 'oak') for (let i = 1; i <= 12; i++) { const t = i * Math.PI / 6 - Math.PI / 2; x.fillText(String(i), c + Math.cos(t) * c * 0.72, c + Math.sin(t) * c * 0.72 + 3); } }), 0.55);
    if (kind === 'text') return print(canvasTex(256, 128, (x, w, h) => { x.fillStyle = '#0b0c0d'; x.fillRect(0, 0, w, h); x.fillStyle = '#f2f4f5'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '600 74px "Helvetica Neue", Arial, sans-serif'; x.fillText(a, w / 2, h / 2 + 4); }), 0.2);
    switch (k) {
      case 'oak': return M('#ffffff', 0, 0.55, { map: woodTex('#b98a55', '#6a421d', 11) });
      case 'walnut': return M('#ffffff', 0, 0.5, { map: woodTex('#63402a', '#26150c', 23) });
      case 'beech': return M('#ffffff', 0, 0.55, { map: woodTex('#cda678', '#94622f', 37) });
      case 'white': return M('#f2f2ef', 0, 0.36); case 'warm': return M('#e9e5dc', 0, 0.5); case 'grey': return M('#b4b7b9', 0, 0.5); case 'anth': return M('#3d4043', 0.1, 0.5); case 'black': return M('#1b1c1e', 0, 0.45);
      case 'steel': return M('#a5a8ab', 0.85, 0.3); case 'chrome': return M('#d4d7d9', 0.95, 0.1); case 'brass': return M('#b08a4a', 0.85, 0.28);
      case 'mirror': return M('#dbe3e5', 1, 0.03); case 'screen': return M('#08090b', 0.1, 0.08); case 'paper': return M('#f8f6f0', 0, 0.85); case 'china': return M('#fafaf7', 0, 0.18); case 'felt': return M('#6d7073', 0, 0.95);
      case 'inox': return M('#c3c6c8', 0.9, 0.27); case 'sblack': return M('#232426', 0, 0.55); case 'swhite': return M('#ecebe6', 0, 0.42); case 'sgrey': return M('#7b7a76', 0, 0.58);
      case 'glow': return M('#fff6e6', 0, 0.5, { emissive: new THREE.Color('#ffe2b0'), emissiveIntensity: 0.9 }); case 'jar': return M('#dfe9ea', 0, 0.08, { transparent: true, opacity: 0.34, depthWrite: false });
      case 'spice0': return M('#a63d1e', 0, 0.9); case 'spice1': return M('#c98d1f', 0, 0.9); case 'spice2': return M('#5f6b34', 0, 0.9); case 'spice3': return M('#4a3325', 0, 0.9); case 'spice4': return M('#d9c7a0', 0, 0.9);
      default: return M('#b8bcc2', 0.2, 0.5);
    }
  };
  const m = make(); _genMats.set(k, m); return m;
}
/** Dokulu malzemede ağaç deseni parçanın UZUN ekseni boyunca akar; 420 mm'de bir yineler. */
function grainUv(g: THREE.BufferGeometry): void {
  g.computeBoundingBox();
  const s = g.boundingBox!.getSize(new THREE.Vector3()).toArray(), long = s.indexOf(Math.max(...s)), p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const a = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))], k = a.indexOf(Math.max(...a)), rest = [0, 1, 2].filter(q => q !== k), u = rest.includes(long) ? long : rest[0], v = rest.find(q => q !== u)!;
    uv[i * 2] = p.getComponent(i, u) / 420; uv[i * 2 + 1] = p.getComponent(i, v) / 210;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
const WOOD = new Set(['oak', 'walnut', 'beech']);
/** Yuvarlatılmış dikdörtgen / daire kesit (XY). */
function rrect(w: number, h: number, r: number, cx = 0, cy = 0, path = false): THREE.Shape {
  const s = (path ? new THREE.Path() : new THREE.Shape()) as THREE.Shape, x0 = cx - w / 2, y0 = cy - h / 2, x1 = cx + w / 2, y1 = cy + h / 2, q = Math.max(0.01, Math.min(r, w / 2, h / 2));
  s.moveTo(x0 + q, y0); s.lineTo(x1 - q, y0); s.absarc(x1 - q, y0 + q, q, -Math.PI / 2, 0, false); s.lineTo(x1, y1 - q); s.absarc(x1 - q, y1 - q, q, 0, Math.PI / 2, false); s.lineTo(x0 + q, y1); s.absarc(x0 + q, y1 - q, q, Math.PI / 2, Math.PI, false); s.lineTo(x0, y0 + q); s.absarc(x0 + q, y0 + q, q, Math.PI, Math.PI * 1.5, false);
  return s;
}
const disc = (r: number, cx = 0, cy = 0, path = false): THREE.Shape => { const s = (path ? new THREE.Path() : new THREE.Shape()) as THREE.Shape; s.absarc(cx, cy, r, 0, Math.PI * 2, false); return s; };
const archShape = (w: number, h: number, cy: number, path = false): THREE.Shape => { const s = (path ? new THREE.Path() : new THREE.Shape()) as THREE.Shape, r = w / 2, y0 = cy - h / 2, y1 = cy + h / 2 - r; s.moveTo(-r, y0); s.lineTo(r, y0); s.lineTo(r, y1); s.absarc(0, y1, r, 0, Math.PI, false); s.lineTo(-r, y0); return s; };
class Maker {
  by = new Map<string, THREE.BufferGeometry[]>();
  add(k: string, g0: THREE.BufferGeometry, keepUv = false): this {
    const g = g0.index ? g0.toNonIndexed() : g0; if (g !== g0) g0.dispose();
    for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
    g.clearGroups(); if (!keepUv && WOOD.has(k)) grainUv(g);
    const l = this.by.get(k); if (l) l.push(g); else this.by.set(k, [g]);
    return this;
  }
  box(k: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): this { return x1 - x0 > 0.01 && y1 - y0 > 0.01 && z1 - z0 > 0.01 ? this.add(k, new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)) : this; }
  /** Kesit (XY) → z0'dan `t` kalınlığında levha, kenarı `b` pahlı (dış ölçü değişmez). */
  slab(k: string, s: THREE.Shape, z0: number, t: number, b = 0, seg = 18): this {
    const e = Math.min(b, t / 2.01);
    return this.add(k, new THREE.ExtrudeGeometry(s, { depth: t - 2 * e, bevelEnabled: e > 0, bevelThickness: e, bevelSize: e, bevelOffset: -e, bevelSegments: 2, curveSegments: seg }).translate(0, 0, z0 + e));
  }
  /** Kesit (x, z) → y boyunca `h` yüksekliğinde. */
  rise(k: string, s: THREE.Shape, y0: number, h: number, seg = 10): this { return this.add(k, new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: seg }).rotateX(Math.PI / 2).translate(0, y0 + h, 0)); }
  cyl(k: string, ax: 'x' | 'y' | 'z', x: number, y: number, z: number, r: number, len: number, r2 = r, seg = 24, open = false): this {
    const g = new THREE.CylinderGeometry(r2, r, len, seg, 1, open); if (ax === 'x') g.rotateZ(-Math.PI / 2); if (ax === 'z') g.rotateX(Math.PI / 2);
    return this.add(k, g.translate(x, y, z));
  }
  ball(k: string, x: number, y: number, z: number, r: number): this { return this.add(k, new THREE.SphereGeometry(r, 28, 20).translate(x, y, z)); }
  pipe(k: string, pts: Vec3[], r: number, seg = 24): this { return this.add(k, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'catmullrom', 0.12), seg, r, 10)); }
  /** Baskılı düz yüz (doku tam oturur), öne bakar. */
  face(k: string, w: number, h: number, cx: number, cy: number, z: number): this { return this.add(k, new THREE.PlaneGeometry(w, h).translate(cx, cy, z), true); }
  /** Tam ölçüye getirilmiş, kutunun ortasına alınmış tek ağ + malzemeleri. */
  done(size: Vec3): { geo: THREE.BufferGeometry; mats: THREE.Material[] } {
    const glassy = (k: string) => (k === 'jar' || k.startsWith('sheer:') ? 1 : 0), keys = [...this.by.keys()].sort((a, b) => glassy(a) - glassy(b)), all = keys.map(k => { const l = this.by.get(k)!; return l.length === 1 ? l[0] : mergeGeometries(l, false)!; }), geo = mergeGeometries(all, true)!;
    geo.computeBoundingBox();
    const b = geo.boundingBox!, s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    geo.translate(-c.x, -c.y, -c.z).scale(size[0] / Math.max(0.01, s.x), size[1] / Math.max(0.01, s.y), size[2] / Math.max(0.01, s.z)); geo.computeBoundingBox();
    return { geo, mats: keys.map(genMat) };
  }
}
type GenFn = (g: Maker, w: number, h: number, d: number) => void;
/* ── LED · spot (y yüzeyden dışarı) ── */
const ledProfile = (k: string): GenFn => (g, w, h, d) => { const t = Math.min(1.4, d * 0.1); g.box(k, -w / 2, 0, -d / 2, w / 2, h * 0.34, d / 2); for (const s of [-1, 1]) g.box(k, -w / 2, 0, s < 0 ? -d / 2 : d / 2 - t, w / 2, h * 0.94, s < 0 ? -d / 2 + t : d / 2); g.box('glow', -w / 2 + 1, h * 0.34, -d / 2 + t, w / 2 - 1, h, d / 2 - t); };
const ledStrip: GenFn = (g, w, h, d) => { g.box('white', -w / 2, 0, -d / 2, w / 2, h * 0.4, d / 2); const n = Math.min(260, Math.max(2, Math.round(w / 14))), p = w / n; for (let i = 0; i < n; i++) g.box('glow', -w / 2 + (i + 0.5) * p - 2.4, h * 0.4, -2.4, -w / 2 + (i + 0.5) * p + 2.4, h, 2.4); };
const ledCorner = (k: string): GenFn => (g, w, h, d) => { const s = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(d / 2, 1.5), new THREE.Vector2(-d / 2 + 1.5, h), new THREE.Vector2(-d / 2, h)]), q = new THREE.Shape([new THREE.Vector2(d / 2 - 0.4, 1.5), new THREE.Vector2(-d / 2 + 1.5, h - 0.4), new THREE.Vector2(-d / 2 + 1.5, h * 0.72), new THREE.Vector2(d / 2 - h * 0.3, 1.5)]), M = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)); for (const [kk, sh] of [[k, s], ['glow', q]] as const) g.add(kk, new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false }).applyMatrix4(M).translate(w / 2, 0, 0)); };
const puck = (k: string): GenFn => (g, w, h) => { const r = w / 2; g.cyl(k, 'y', 0, h / 2, 0, r, h, r * 0.96, 48); g.cyl('glow', 'y', 0, h + 0.2, 0, r * 0.72, 0.6, r * 0.72, 40); };
/* ── perde · stor · jaluzi (ölçü pencereden gelir) ── */
/** Pileli kumaş: x0…x1, y0…y1. `tie` = bağ yüksekliği (0…1): orada toplanır, dış kenar yerinde kalır. */
function drape(g: Maker, k: string, x0: number, x1: number, y0: number, y1: number, z: number, amp: number, seed: number, tie = 0): void {
  const w = x1 - x0, n = Math.max(3, Math.round(w / (amp > 14 ? 74 : 58))), nx = Math.min(220, n * 8), ny = 22, G = new THREE.PlaneGeometry(1, 1, nx, ny), P = G.attributes.position as THREE.BufferAttribute, r = seeded(seed + 7), ph = Array.from({ length: 6 }, () => r() * 6.28), out = x0 + x1 < 0 ? 0 : 1;
  for (let i = 0; i < P.count; i++) {
    const u = P.getX(i) + 0.5, v = P.getY(i) + 0.5, low = 1 - v, a = 2 * Math.PI * n * u + 0.5 * Math.sin(ph[0] + low * 2.2 + u * 5) * low, q = tie ? Math.exp(-(((v - tie) / (v > tie ? 0.3 : 0.14)) ** 2)) : 0;
    const uu = out + (u - out) * (1 - 0.62 * q - (tie && v < tie ? 0.16 : 0)) + Math.sin(ph[1] + u * 9 + low * 3) * 0.004 * low;
    P.setXYZ(i, x0 + uu * w, y0 + v * (y1 - y0), z + amp * (0.62 + 0.38 * low) * (1 - 0.35 * q) * (Math.sin(a) + 0.22 * Math.sin(a * 2 + ph[2]) + 0.16 * Math.sin(u * 13 + ph[3]) * low));
  }
  G.computeVertexNormals(); g.add(k, G);
}
function rodBar(g: Maker, k: string, w: number, h: number, d: number): number {
  if (k === 'rail') { g.box('white', -w / 2, h - 26, -d / 2, w / 2, h, d / 2 - 24); return h - 26; }
  const y = h - 26, z = d / 2 - 46; g.cyl(k, 'x', 0, y, z, 13, w - 60, 13, 20); for (const s of [-1, 1]) { g.ball(k, s * (w / 2 - 26), y, z, 26); g.box(k, s * (w / 2 - 110) - 6, y - 20, -d / 2, s * (w / 2 - 110) + 6, y + 20, -d / 2 + 6); g.cyl(k, 'z', s * (w / 2 - 110), y, (z - d / 2) / 2, 6, z + d / 2); }
  return y - 12;
}
const curtain = (cloth: string, rod: string, o: { sheer?: string; tie?: boolean; closed?: boolean; valance?: boolean } = {}): GenFn => (g, w, h, d) => {
  const top = rodBar(g, rod, w, h, d), z = d / 2 - 46, W = w - 130, one = o.closed ? W / 2 - 4 : Math.min(W * 0.3, Math.max(260, W * 0.25)), k = `cloth:${cloth}`;
  if (o.sheer) drape(g, `sheer:${o.sheer}`, -W / 2, W / 2, 6, top, z - 30, 9, 3);
  for (const s of [-1, 1]) {
    drape(g, k, s < 0 ? -W / 2 : W / 2 - one, s < 0 ? -W / 2 + one : W / 2, 0, top - (rod === 'rail' ? 0 : 8), z + 4, 25, 11 + s, o.tie ? 0.4 : 0);
    if (rod !== 'rail') { const n = Math.max(4, Math.round(one / 74)); for (let i = 0; i < n; i++) g.add(rod, new THREE.TorusGeometry(19, 2.6, 6, 18).rotateY(Math.PI / 2).translate(s < 0 ? -W / 2 + (i + 0.5) * one / n : W / 2 - (i + 0.5) * one / n, h - 28, z)); }
    if (o.tie) { const x = s * (W / 2 - one * 0.19); g.add(`cloth:${cloth}`, new THREE.TorusGeometry(one * 0.21, 13, 8, 30).rotateX(Math.PI / 2).scale(1, 1, 0.34).translate(x, h * 0.4, z + 2)); g.ball('brass', x - s * one * 0.16, h * 0.4, z + 24, 12); }
  }
  if (o.valance) { const n = Math.max(2, Math.round(w / 620)), p = (w - 40) / n; for (let i = 0; i < n; i++) { const G = new THREE.PlaneGeometry(1, 1, 30, 12), P = G.attributes.position as THREE.BufferAttribute; for (let q = 0; q < P.count; q++) { const u = P.getX(q) + 0.5, v = 1 - (P.getY(q) + 0.5), sag = Math.sin(u * Math.PI); P.setXYZ(q, -w / 2 + 20 + (i + u) * p, h - 4 - v * (120 + 190 * sag), d / 2 - 16 + 10 * Math.sin(v * 26) * sag); } G.computeVertexNormals(); g.add(k, G); } g.box(k, -w / 2, h - 40, -d / 2, w / 2, h, d / 2 - 4); }
};
const sheerOnly = (c: string, rod: string): GenFn => (g, w, h, d) => { const top = rodBar(g, rod, w, h, d), W = w - 130; for (const s of [-1, 1]) drape(g, `sheer:${c}`, s < 0 ? -W / 2 : -20, s < 0 ? 20 : W / 2, 0, top, d / 2 - 46 + s * 6, 15, 5 + s); };
/** Yan kesitten (y, z) enine kumaş. */
function sheet(g: Maker, k: string, w: number, pts: Array<[number, number]>): void {
  const G = new THREE.PlaneGeometry(w, 1, 1, pts.length - 1), P = G.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const [y, z] = pts[Math.floor(i / 2)]; P.setY(i, y); P.setZ(i, z); } G.computeVertexNormals(); g.add(k, G);
}
const roman = (c: string): GenFn => (g, w, h, d) => { const n = Math.max(3, Math.round(h / 230)), p = (h - 30) / n, pts: Array<[number, number]> = []; for (let i = 0; i < n; i++) for (let q = 0; q < 8; q++) { const t = q / 8; pts.push([h - 30 - (i + t) * p, -d / 2 + 8 + (d - 14) * Math.sin(t * Math.PI * 0.5) ** 2 * (0.35 + 0.65 * i / n)]); } pts.push([0, -d / 2 + 8]); sheet(g, `cloth:${c}`, w - 8, pts); g.box(`cloth:${c}`, -w / 2, h - 34, -d / 2, w / 2, h, d / 2 - 6); g.box('white', -w / 2 + 6, 0, -d / 2 + 4, w / 2 - 6, 18, -d / 2 + 14); };
const roller = (c: string, zebra = false): GenFn => (g, w, h, d) => {
  g.slab('white', rrect(w, 74, 8, 0, h - 37), -d / 2, d, 6, 8); const z = 0;
  if (!zebra) g.box(`cloth:${c}`, -w / 2 + 12, 14, z - 0.8, w / 2 - 12, h - 70, z + 0.8); else { const b = 76, n = Math.ceil((h - 84) / b); for (let i = 0; i < n; i++) g.box(i % 2 ? `sheer:${c}` : `cloth:${c}`, -w / 2 + 12, Math.max(14, h - 70 - (i + 1) * b), z - 0.8, w / 2 - 12, h - 70 - i * b, z + 0.8); }
  g.cyl('white', 'x', 0, 9, z, 9, w - 20, 9, 16); g.pipe('grey', [[w / 2 - 6, h - 60, d / 2 - 8], [w / 2 - 5, h * 0.4, d / 2 - 6], [w / 2 - 8, h * 0.36, d / 2 - 12], [w / 2 - 11, h * 0.4, d / 2 - 8], [w / 2 - 10, h - 60, d / 2 - 8]], 1.6, 30);
};
const venetian = (k: string, slat: number): GenFn => (g, w, h, d) => {
  g.box(k, -w / 2, h - 44, -d / 2, w / 2, h, d / 2); const n = Math.min(110, Math.max(4, Math.round((h - 70) / (slat * 0.84)))), p = (h - 70) / n, L = Math.min(slat, d * 0.96);
  for (let i = 0; i < n; i++) { const G = new THREE.BoxGeometry(w - 16, slat > 30 ? 2.8 : 0.7, L); g.add(k, G.rotateX(0.62).translate(0, 24 + (i + 0.5) * p, 0)); }
  g.box(k, -w / 2 + 6, 0, -L * 0.36, w / 2 - 6, 18, L * 0.36); const m = Math.max(2, Math.round(w / 520)); for (let i = 0; i < m; i++) { const x = -w / 2 + (i + 0.5) * w / m; for (const s of [-1, 1]) g.box(slat > 30 ? 'warm' : 'grey', x - (slat > 30 ? 9 : 1), 10, s * L * 0.42 - 0.5, x + (slat > 30 ? 9 : 1), h - 40, s * L * 0.42 + 0.5); } g.cyl('jar', 'y', -w / 2 + 40, h * 0.7, d / 2 - 3, 3, h * 0.52, 3, 6);
};
const vertBlind = (c: string): GenFn => (g, w, h, d) => { g.box('white', -w / 2, h - 36, -d / 2, w / 2, h, d / 2); const n = Math.max(3, Math.round(w / 80)), p = w / n, L = Math.min(89, d * 1.35); for (let i = 0; i < n; i++) g.add(`cloth:${c}`, new THREE.BoxGeometry(L, h - 50, 1.4).rotateY(0.72).translate(-w / 2 + (i + 0.5) * p, (h - 50) / 2, 0)); };
const pleated = (c: string): GenFn => (g, w, h, d) => { g.box('white', -w / 2, h - 26, -d / 2, w / 2, h, d / 2); g.box('white', -w / 2, 0, -d / 2, w / 2, 18, d / 2); const n = Math.min(140, Math.max(6, Math.round((h - 44) / 19))) * 2, pts: Array<[number, number]> = []; for (let i = 0; i <= n; i++) pts.push([h - 26 - i * (h - 44) / n, (i % 2 ? 1 : -1) * (d / 2 - 4)]); sheet(g, `cloth:${c}`, w - 6, pts); };
const bamboo: GenFn = (g, w, h, d) => { g.box('beech', -w / 2, h - 30, -d / 2, w / 2, h, d / 2); g.box('beech', -w / 2, h - 170, d / 2 - 9, w / 2, h - 20, d / 2 - 5); const n = Math.min(170, Math.round((h - 30) / 9)), p = (h - 30) / n; for (let i = 0; i < n; i++) g.box(i % 7 === 3 ? 'walnut' : 'beech', -w / 2 + 3, i * p + 0.7, -3, w / 2 - 3, (i + 1) * p - 0.7, 1); const m = Math.max(2, Math.round(w / 240)); for (let i = 0; i < m; i++) { const x = -w / 2 + (i + 0.5) * w / m; g.box('warm', x - 1.6, 0, 1, x + 1.6, h - 30, 2.4); } };
const shutters = (k: string): GenFn => (g, w, h, d) => {
  const n = Math.max(2, 2 * Math.round(w / 1000)), p = w / n, f = 52; for (let i = 0; i < n; i++) { const x0 = -w / 2 + i * p + 2, x1 = x0 + p - 4, z0 = -d / 2, z1 = -d / 2 + 27; g.box(k, x0, 0, z0, x0 + f, h, z1); g.box(k, x1 - f, 0, z0, x1, h, z1); for (const [a, b] of [[0, 80], [h - 80, h], [h * 0.46, h * 0.46 + 62]]) g.box(k, x0 + f, a, z0, x1 - f, b, z1);
    for (const [a, b] of [[80, h * 0.46], [h * 0.46 + 62, h - 80]]) { const m = Math.max(1, Math.round((b - a) / 68)), q = (b - a) / m; for (let j = 0; j < m; j++) g.add(k, new THREE.BoxGeometry(x1 - x0 - 2 * f - 2, 9, 70).rotateX(0.7).translate((x0 + x1) / 2, a + (j + 0.5) * q, (z0 + z1) / 2)); } g.ball('brass', i % 2 ? x0 + 26 : x1 - 26, h * 0.44, z1 + 9, 9); }
};

/* ── çekmece içi ── */
type CellBox = [number, number, number, number];
/** KAŞIKLIK: arkada uzunlamasına gözler (en başına ~95 mm'de bir), önde enine göz; genişse sağda kepçe / spatula için geniş bölüm. */
function cutleryTray(g: Maker, k: string, w: number, h: number, d: number, t: number, base: number): CellBox[] {
  const X = w / 2, Z = d / 2, rim = WOOD.has(k) ? 0 : 7, cells: CellBox[] = [];
  g.box(k, -X + rim, 0, -Z + rim, X - rim, base, Z - rim);
  for (const s of [-1, 1]) { g.box(k, s < 0 ? -X + rim : X - rim - t, base, -Z + rim, s < 0 ? -X + rim + t : X - rim, h, Z - rim); g.box(k, -X + rim + t, base, s < 0 ? -Z + rim : Z - rim - t, X - rim - t, h, s < 0 ? -Z + rim + t : Z - rim); }
  if (rim) { g.box(k, -X, h - 2, -Z, X, h, -Z + rim + t); g.box(k, -X, h - 2, Z - rim - t, X, h, Z); g.box(k, -X, h - 2, -Z + rim + t, -X + rim + t, h, Z - rim - t); g.box(k, X - rim - t, h - 2, -Z + rim + t, X, h, Z - rim - t); }
  const x0 = -X + rim + t, x1 = X - rim - t, z0 = -Z + rim + t, z1 = Z - rim - t, top = h - (rim ? 3 : 0), cross = d > 330 ? Math.min(105, (z1 - z0) * 0.26) : 0, wide = w > 640 ? Math.min(230, w * 0.27) : 0, zc = cross ? z1 - cross : z1;
  const xm = wide ? x1 - wide : x1, n = Math.max(2, Math.min(9, Math.round((xm - x0) / 92))), cw = (xm - x0 - t * (n - 1)) / n;
  if (cross) g.box(k, x0, base, zc - t, xm, top, zc);
  for (let i = 0; i < n; i++) { const a = x0 + i * (cw + t); cells.push([a, a + cw, z0, cross ? zc - t : z1]); if (i < n - 1) g.box(k, a + cw, base, z0, a + cw + t, top, cross ? zc - t : z1); }
  if (cross) cells.push([x0, xm, zc, z1]);
  if (wide) { g.box(k, xm, base, z0, xm + t, top, z1); const m = d > 420 ? 3 : 2, L = (z1 - z0 - t * (m - 1)) / m; for (let i = 0; i < m; i++) { const a = z0 + i * (L + t); cells.push([xm + t, x1, a, a + L]); if (i < m - 1) g.box(k, xm + t, base, a + L, x1, top, a + L + t); } }
  // Plastikte gözlerin ön ucu eğimli: çatal kaşık kolay alınır.
  if (rim) for (const [a, b, , e] of cells.slice(0, n)) { const s = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(26, 0), new THREE.Vector2(26, (top - base) * 0.62)]); g.add(k, new THREE.ExtrudeGeometry(s, { depth: b - a, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(b, base, e - 26)); }
  return cells;
}
const FORK = (): THREE.Shape => { const s = new THREE.Shape(); s.moveTo(-5, -98); s.quadraticCurveTo(0, -103, 5, -98); s.lineTo(3, 20); s.quadraticCurveTo(4, 36, 12, 44); s.lineTo(12, 98); for (const x of [9, 5, 1, -3, -7]) { if (x === -7) break; s.lineTo(x, 98); s.lineTo(x, 58); s.lineTo(x - 2.4, 58); s.lineTo(x - 2.4, 98); } s.lineTo(-12, 98); s.lineTo(-12, 44); s.quadraticCurveTo(-4, 36, -3, 20); s.lineTo(-5, -98); return s; };
const SPOON = (): THREE.Shape => { const s = new THREE.Shape(); s.moveTo(-5, -98); s.quadraticCurveTo(0, -103, 5, -98); s.lineTo(3, 30); s.bezierCurveTo(6, 40, 21, 46, 21, 68); s.bezierCurveTo(21, 90, 10, 101, 0, 101); s.bezierCurveTo(-10, 101, -21, 90, -21, 68); s.bezierCurveTo(-21, 46, -6, 40, -3, 30); s.lineTo(-5, -98); return s; };
const KNIFE = (): THREE.Shape => { const s = new THREE.Shape(); s.moveTo(-7, -108); s.quadraticCurveTo(0, -112, 7, -108); s.lineTo(6, 0); s.lineTo(9, 6); s.lineTo(9, 80); s.quadraticCurveTo(7, 104, -7, 112); s.lineTo(-6, 0); s.lineTo(-7, -108); return s; };
/** Çatal · kaşık · bıçak: gözün boyuna ölçeklenir, üst üste üçer tane. */
function cutlery(g: Maker, cells: CellBox[], y: number): void {
  const kinds = [KNIFE, FORK, SPOON];
  cells.forEach(([a, b, z0, z1], i) => {
    const long = z1 - z0 >= b - a, L = Math.max(b - a, z1 - z0), k = Math.min(1.05, (L - 14) / 226); if (k < 0.4 || Math.min(b - a, z1 - z0) < 38) return;
    for (let q = 0; q < 3; q++) {
      const e = new THREE.ExtrudeGeometry(kinds[i % 3](), { depth: 1.4, bevelEnabled: true, bevelThickness: 0.5, bevelSize: 0.5, bevelSegments: 1, curveSegments: 6 }).scale(k, k, 1).rotateX(-Math.PI / 2);
      if (!long) e.rotateY(Math.PI / 2);
      g.add('chrome', e.rotateY((q - 1) * 0.05).translate((a + b) / 2 + (q - 1) * 6, y + 1 + q * 3.2, (z0 + z1) / 2));
    }
  });
}
const tray = (k: string, filled = false): GenFn => (g, w, h, d) => { const wood = WOOD.has(k), base = wood ? 6 : 2.4, c = cutleryTray(g, k, w, h, d, wood ? 9 : 2.6, base); if (filled) cutlery(g, c, base); };
const knifeBlock: GenFn = (g, w, h, d) => {
  const n = Math.max(2, Math.floor(w / 27)), p = w / n, y = h - 26, X = -w / 2, z = d / 2;
  g.box('oak', X, 0, -z, -X, 10, z);
  for (const [a, b, top] of [[-z + d * 0.06, -z + d * 0.3, h * 0.72], [z - d * 0.5, z - d * 0.32, h]] as const) for (let i = 0; i <= n; i++) g.box('oak', Math.max(X, X + i * p - p / 2 + 2), 10, a, Math.min(-X, X + i * p + p / 2 - 2), top, b);
  for (let i = 0; i < n; i++) { const x = X + (i + 0.5) * p, L = d * (0.5 - (i % 3) * 0.06), s = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(L, 0), new THREE.Vector2(L, 24), new THREE.Vector2(L * 0.16, 20)]); g.add('steel', new THREE.ExtrudeGeometry(s, { depth: 1.6, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x + 0.8, y - 14, z - d * 0.3 - L)); g.box(i % 2 ? 'black' : 'walnut', x - 7.5, y - 14, z - d * 0.3, x + 7.5, y + 12, z - d * 0.04); }
};
const spiceTray: GenFn = (g, w, h, d) => {
  const rows = Math.max(1, Math.floor(d / 118)), L = d / rows, n = Math.max(1, Math.floor((w - 12) / 50)), p = (w - 12) / n, r = Math.min(21, h * 0.33), tilt = Math.atan2(h * 0.38, L);
  g.box('oak', -w / 2, 0, -d / 2, w / 2, 5, d / 2); for (const s of [-1, 1]) g.box('oak', s < 0 ? -w / 2 : w / 2 - 6, 5, -d / 2, s < 0 ? -w / 2 + 6 : w / 2, h * 0.5, d / 2);
  for (let j = 0; j < rows; j++) {
    const zf = d / 2 - j * L, s = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(L - 6, 0), new THREE.Vector2(0, h * 0.38)]);
    g.add('oak', new THREE.ExtrudeGeometry(s, { depth: w - 12, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(w / 2 - 6, 5, zf - L)); g.box('oak', -w / 2 + 6, 5, zf - 6, w / 2 - 6, 5 + h * 0.2, zf);
    const lay = (k: string, i: number, rr: number, len: number, at: number) => g.add(k, new THREE.CylinderGeometry(rr, rr, len, 16).rotateX(Math.PI / 2 + tilt).translate(-w / 2 + 6 + (i + 0.5) * p, 5 + r / Math.cos(tilt) + (L / 2 - at) / L * h * 0.38, zf - L / 2 + at));
    for (let i = 0; i < n; i++) { const jl = Math.min(92, L - 18); lay(`spice${(i * 2 + j * 3) % 5}`, i, r - 2, jl * 0.66, jl * 0.08); lay('jar', i, r, jl * 0.78, jl * 0.08); lay('black', i, r + 0.6, jl * 0.2, -jl * 0.42); }
  }
};
const plateHolder: GenFn = (g, w, h, d) => {
  g.box('beech', -w / 2, 0, -d / 2, w / 2, 14, d / 2);
  const nx = Math.max(1, Math.floor(w / 270)), nz = Math.max(1, Math.floor(d / 260)), px = w / nx, pz = d / nz, r = Math.min(px, pz) / 2 - 22;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const cx = -w / 2 + (i + 0.5) * px, cz = -d / 2 + (j + 0.5) * pz; for (let q = 0; q < 4; q++) { const t = Math.PI / 4 + q * Math.PI / 2; g.cyl('beech', 'y', cx + Math.cos(t) * (r + 10), h / 2 + 7, cz + Math.sin(t) * (r + 10), 8, h - 14, 7, 16); }
    const m = Math.max(1, Math.min(7, Math.floor((h - 34) / 13)) - ((i + j) % 2) * 2); for (let q = 0; q < m; q++) g.add('china', new THREE.LatheGeometry([[0, 0], [r * 0.6, 0], [r * 0.66, 3], [r * 0.96, 13], [r, 14], [r * 0.96, 15], [r * 0.64, 6], [0, 4]].map(([a, b]) => new THREE.Vector2(Math.max(0.001, a), b)), 36).translate(cx, 14.5 + q * 10, cz));
  }
};
const dividers = (k: string): GenFn => (g, w, h, d) => {
  const t = 12, nx = Math.max(1, Math.round(w / 260)), nz = d > 330 ? 2 : 1; for (const s of [-1, 1]) { g.box(k, -w / 2, 0, s < 0 ? -d / 2 : d / 2 - t, w / 2, h, s < 0 ? -d / 2 + t : d / 2); g.box(k, s < 0 ? -w / 2 : w / 2 - t, 0, -d / 2 + t, s < 0 ? -w / 2 + t : w / 2, h, d / 2 - t); }
  for (let i = 1; i < nx; i++) g.box(k, -w / 2 + i * w / nx - t / 2, 0, -d / 2 + t, -w / 2 + i * w / nx + t / 2, h, d / 2 - t); for (let i = 1; i < nz; i++) g.box(k, -w / 2 + t, 0, -t / 2, w / 2 - t, h * 0.86, t / 2);
};
const storageBoxes: GenFn = (g, w, h, d) => {
  const nx = Math.max(1, Math.round(w / 190)), nz = Math.max(1, Math.round(d / 230)), px = w / nx, pz = d / nz;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const cx = -w / 2 + (i + 0.5) * px, cz = -d / 2 + (j + 0.5) * pz, W = px - 5, D = pz - 5, s = rrect(W, D, 16, cx, cz); if ((i + j) % 3 !== 1) { g.rise('warm', s, 0, h - 9); g.rise('oak', rrect(W, D, 16, cx, cz), h - 9, 9); } else { const o = rrect(W, D, 16, cx, cz); o.holes.push(rrect(W - 5, D - 5, 14, cx, cz, true)); g.rise('warm', o, 0, h - 9); g.rise('warm', rrect(W - 2, D - 2, 15, cx, cz), 0, 3); } }
};
const slipMat: GenFn = (g, w, h, d) => { g.box('felt', -w / 2, 0, -d / 2, w / 2, h * 0.6, d / 2); const n = Math.min(90, Math.max(6, Math.round(w / 12))); for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * w / n; g.box('felt', x - 2, h * 0.6, -d / 2, x + 2, h, d / 2); } };
/* ── priz · anahtar ── */
/** `units`: S topraklı priz · C kapaklı priz · W anahtar · D ikili anahtar · U USB · N data · T TV · M dimmer. Çerçeve 82, göz aralığı 71 mm. */
const plug = (units: string, k = 'white'): GenFn => g => {
  const n = units.length, W = 82 + 71 * (n - 1), D = 12, z = -D / 2, dark = 'black', plate = rrect(W, 82, 7);
  const cx = (i: number) => (i - (n - 1) / 2) * 71;
  for (let i = 0; i < n; i++) plate.holes.push(rrect(55.6, 55.6, 2, cx(i), 0, true));
  g.slab(k, plate, z, 8.6, 1.6, 8);
  [...units].forEach((u, i) => {
    const x = cx(i);
    if (u === 'S') {
      const s = rrect(55, 55, 2, x, 0); s.holes.push(disc(19.6, x, 0, true)); g.slab(k, s, z, 10.4, 0.8, 28); g.cyl(k, 'z', x, 0, z + 5.6, 19.6, 9.4, 19.6, 40, true); g.cyl(k, 'z', x, 0, z + 0.8, 19.6, 0.8, 19.6, 40);
      for (const s2 of [-1, 1]) { g.cyl(dark, 'z', x + s2 * 9.5, 0, z + 1.35, 2.7, 0.4, 2.7, 16); g.box('steel', x - 2.6, s2 > 0 ? 16.4 : -18.8, z + 1.2, x + 2.6, s2 > 0 ? 18.8 : -16.4, z + 9.6); }
    } else if (u === 'C') { g.slab(k, rrect(55, 55, 3, x, 0), z, 11.2, 1.4, 8); g.box(dark, x - 27.4, 23.6, z + 9, x + 27.4, 24.4, z + 11.25); g.slab(k, rrect(22, 5, 2, x, -22), z + 10, 2, 0.6, 6); }
    else if (u === 'W' || u === 'D') { for (const [a, b] of u === 'W' ? [[-27.3, 27.3]] : [[-27.3, -0.4], [0.4, 27.3]]) { const s = new THREE.Shape([new THREE.Vector2(-27.3, 9.4), new THREE.Vector2(0, 10.4), new THREE.Vector2(27.3, 12), new THREE.Vector2(27.3, 0), new THREE.Vector2(-27.3, 0)]); g.add(k, new THREE.ExtrudeGeometry(s, { depth: b - a, bevelEnabled: false }).applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0))).translate(x + a, 0, z)); } }
    else { g.slab(k, rrect(55, 55, 2, x, 0), z, 10.4, 0.8, 8); const f = z + 10.45;
      if (u === 'U') for (const y of [-6.5, 6.5]) { g.box(dark, x - 7, y - 3, f - 0.3, x + 7, y + 3, f + 0.1); g.box(k, x - 5, y - 0.6, f, x + 5, y + 1.4, f + 0.3); }
      if (u === 'N') for (const s2 of [-1, 1]) { g.box(dark, x + s2 * 11 - 6.5, -7, f - 0.3, x + s2 * 11 + 6.5, 6, f + 0.1); g.box(dark, x + s2 * 11 - 3, 6, f - 0.3, x + s2 * 11 + 3, 8.6, f + 0.1); }
      if (u === 'T') { g.cyl('steel', 'z', x, 0, f + 0.2, 6.6, 1.2, 6.6, 24); g.cyl(dark, 'z', x, 0, f + 0.9, 4.6, 0.3, 4.6, 24); }
      if (u === 'M') { g.cyl('grey', 'z', x, 0, z + 10.5, 20, 0.5, 20, 40); g.cyl(k, 'z', x, 0, z + 11.1, 18.6, 1.6, 18, 40); g.box(dark, x - 0.7, 11, z + 11.7, x + 0.7, 16.5, z + 12); } }
  });
};
/* ── ısıtma · iklimlendirme ── */
/** PANEL RADYATÖR: önü ~40 mm'de bir dik kanallı, üstü ızgaralı, sağ altta termostatik vana (gövde en − 58). */
const panelRad = (k: string, flat = false): GenFn => (g, w, h, d) => {
  const B = w - 58, x0 = -w / 2, x1 = x0 + B, f = d / 2, t = 9, n = Math.max(3, Math.round((B - 16) / 40)), p = (B - 16) / n, skin = (z: number, out: number) => {
    const s = new THREE.Shape(); s.moveTo(x0 + 2, z); s.lineTo(x0 + 8, z + out); for (let i = 0; i < n; i++) { const a = x0 + 8 + i * p; s.lineTo(a + p * 0.12, z + out); s.lineTo(a + p * 0.3, z); s.lineTo(a + p * 0.5, z); s.lineTo(a + p * 0.68, z + out); s.lineTo(a + p, z + out); } s.lineTo(x1 - 2, z); s.lineTo(x1 - 2, z - 3); s.lineTo(x0 + 2, z - 3); s.closePath(); return s; };
  if (flat) g.slab(k, rrect(B, h, 4, (x0 + x1) / 2, h / 2), f - 5, 5, 1.5, 6); else { g.rise(k, skin(f - t, t), 26, h - 52); g.box(k, x0 + 1, 0, f - t, x1 - 1, 27, f - 1); g.box(k, x0 + 1, h - 27, f - t, x1 - 1, h - 1, f - 1); }
  g.box(k, x0 + 6, 4, -f, x1 - 6, h - 6, -f + 8); g.box('anth', x0 + 12, 12, -f + 10, x1 - 12, h - 14, f - t - 5);
  for (const x of [x0, x1 - 3]) g.box(k, x, 1, -f + 2, x + 3, h - 1, f - (flat ? 4 : t));
  const m = Math.max(4, Math.min(150, Math.round(B / 13))); for (let i = 0; i < m; i++) { const x = x0 + 5 + (i + 0.5) * (B - 10) / m; g.box(k, x - 2.4, h - 5, -f + 6, x + 2.4, h - 1.5, f - t); } for (const z of [-f + 3, 0, f - t - 1]) g.box(k, x0 + 2, h - 5, z - 2.5, x1 - 2, h - 1, z + 2.5);
  g.cyl('chrome', 'x', x1 + 8, 38, 0, 8, 18); g.cyl('chrome', 'y', x1 + 18, 24, 0, 9, 48, 9); g.cyl('chrome', 'z', x1 + 18, 8, -f / 2, 7, f); g.cyl('white', 'x', x1 + 40, 38, 0, 17, 36, 15, 28);
};
/** SÜTUNLU (döküm görünümlü) radyatör: 46 mm'de bir dilim, derinliğe göre 2–4 boru. */
const columnRad = (k: string): GenFn => (g, w, h, d) => {
  const n = Math.max(2, Math.round(w / 46)), p = w / n, m = Math.max(2, Math.min(4, Math.round(d / 36))), q = d / m, r = Math.min(12.5, q * 0.36, p * 0.3);
  for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * p; for (let j = 0; j < m; j++) g.cyl(k, 'y', x, h / 2, -d / 2 + (j + 0.5) * q, r, h - 40, r, 10); for (const y of [22, h - 22]) { g.add(k, new THREE.CapsuleGeometry(18, Math.max(1, d - 40), 3, 10).rotateX(Math.PI / 2).scale(0.78, 1.2, 1).translate(x, y, 0)); if (i < n - 1) g.cyl(k, 'x', x + p / 2, y, 0, 13, p, 13, 14); } }
};
const designRad = (k: string): GenFn => (g, w, h, d) => { const n = Math.max(3, Math.round(w / 72)), p = w / n; for (let i = 0; i < n; i++) g.slab(k, rrect(p - 13, h, 5, -w / 2 + (i + 0.5) * p, h / 2), d / 2 - 26, 26, 4, 6); for (const y of [h * 0.07, h * 0.93]) g.box(k, -w / 2 + 12, y - 17, d / 2 - 52, w / 2 - 12, y + 17, d / 2 - 24); for (const x of [-w * 0.36, w * 0.36]) for (const y of [h * 0.12, h * 0.88]) g.cyl(k, 'z', x, y, -d / 4 - 6, 9, d / 2 - 12); };
/** HAVLUPAN: iki dikme + öbek öbek yatay borular (45 mm aralık, beşte bir boşluk). */
const towelRad = (k: string): GenFn => (g, w, h, d) => { const z = d / 2 - 22; for (const s of [-1, 1]) { g.cyl(k, 'y', s * (w / 2 - 15), h / 2, z - 14, 15, h, 15, 20); for (const y of [h * 0.1, h * 0.9]) g.cyl('chrome', 'z', s * (w / 2 - 15), y, (-d / 2 + z - 20) / 2, 8, z - 20 + d / 2); } const n = Math.floor((h - 60) / 44); for (let i = 0; i <= n; i++) if (i % 6 !== 5) g.cyl(k, 'x', 0, 30 + i * 44, z + 10, 11, w - 14, 11, 14); };
const splitAc: GenFn = (g, w, h, d) => {
  const D = d, s = new THREE.Shape(); s.moveTo(0, 0.28 * h); s.lineTo(0, h); s.lineTo(D * 0.72, h); s.quadraticCurveTo(D, h * 0.99, D, h * 0.8); s.lineTo(D * 0.99, h * 0.34); s.quadraticCurveTo(D * 0.96, h * 0.12, D * 0.6, 0); s.lineTo(D * 0.2, 0); s.closePath();
  const M = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)); g.add('white', new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 14 }).applyMatrix4(M).translate(w / 2, 0, -D / 2));
  g.box('grey', -w / 2 - 0.2, h * 0.335, -D / 2 + 4, w / 2 + 0.2, h * 0.345, D / 2 + 0.2); g.add('anth', new THREE.BoxGeometry(w * 0.86, 3, D * 0.34).rotateX(-0.42).translate(0, h * 0.075, D * 0.27)); g.add('white', new THREE.BoxGeometry(w * 0.84, 3, D * 0.2).rotateX(-0.72).translate(0, h * 0.1, D * 0.37)); g.face('text:24', 44, 22, w * 0.36, h * 0.52, D / 2 + 0.3);
};
const boiler: GenFn = (g, w, h, d) => { const low = 70, up = 90, H = h - low - up; g.slab('white', rrect(w, H, 14, 0, low + H / 2), -d / 2, d, 9, 8); g.box('grey', -w / 2 + 6, low + H * 0.17, d / 2 - 0.4, w / 2 - 6, low + H * 0.172 + 1, d / 2 + 0.2); g.slab('screen', rrect(w * 0.36, 44, 5, 0, low + H * 0.085), d / 2 - 1, 1.6, 0.4, 6); g.face('text:55°', 60, 30, 0, low + H * 0.085, d / 2 + 0.8); for (const s of [-1, 1]) g.cyl('grey', 'z', s * w * 0.32, low + H * 0.085, d / 2 + 5, 17, 12, 15, 32);
  for (let i = 0; i < 5; i++) g.cyl(i === 2 ? 'brass' : 'chrome', 'y', (i - 2) * w * 0.17, low / 2, -d * 0.2, 8, low + 4); g.cyl('white', 'y', 0, low + H + up / 2 - 4, 0, 50, up, 50, 32); };
const thermostat: GenFn = (g, w, h, d) => { g.slab('white', rrect(w, h, 12, 0, h / 2), -d / 2, d - 1, 2.5, 8); g.slab('screen', rrect(w * 0.8, h * 0.62, 6, 0, h * 0.56), d / 2 - 1.4, 0.8, 0.2, 6); g.face('text:21°', w * 0.66, w * 0.33, 0, h * 0.56, d / 2 - 0.4); g.cyl('grey', 'z', 0, h * 0.13, d / 2 - 0.6, 4, 1.2, 4, 20); };
/* ── tablo · ayna · saat ── */
function frame(g: Maker, k: string, art: string, w: number, h: number, d: number, cx: number, cy: number, f = 18, mat = 0): void {
  const s = rrect(w, h, 0.5, cx, cy); s.holes.push(rrect(w - 2 * f, h - 2 * f, 0.2, cx, cy, true)); g.slab(k, s, -d / 2, d, 1.6, 2); const iw = w - 2 * f, ih = h - 2 * f, pw = iw - 2 * mat, ph = ih - 2 * mat;
  g.box(mat ? 'paper' : k, cx - iw / 2, cy - ih / 2, -d / 2, cx + iw / 2, cy + ih / 2, d / 2 - 7); g.face(`art:${art}:${(Math.round(pw / Math.max(1, ph) * 20) / 20).toFixed(2)}`, pw, ph, cx, cy, d / 2 - 6.6);
}
const picture = (k: string, art: string, f = 18, mat = 0): GenFn => (g, w, h, d) => frame(g, k, art, w, h, d, 0, h / 2, f, Math.min(mat, w * 0.2, h * 0.2));
const canvasArt = (art: string): GenFn => (g, w, h, d) => { g.box('paper', -w / 2, 0, -d / 2, w / 2, h, d / 2 - 0.4); g.face(`art:${art}:${(Math.round(w / h * 20) / 20).toFixed(2)}`, w, h, 0, h / 2, d / 2); };
const triple = (k: string, arts: string[]): GenFn => (g, w, h, d) => { const gap = Math.min(60, w * 0.05), a = (w - gap * 2) / 3; arts.forEach((t, i) => frame(g, k, t, a, h, d, (i - 1) * (a + gap), h / 2, 14, Math.min(40, a * 0.12))); };
const mirror = (kind: 'round' | 'rect' | 'arch' | 'led', k: string): GenFn => (g, w, h, d) => {
  const f = kind === 'led' ? 0 : 12, r = Math.min(w, h) / 2, cy = h / 2, of = (a: number, path = false) => (kind === 'round' ? disc(r - a, 0, cy, path) : kind === 'arch' ? archShape(w - 2 * a, h - 2 * a, cy, path) : rrect(w - 2 * a, h - 2 * a, kind === 'led' ? 22 : 3, 0, cy, path));
  if (f) { const s = of(0); s.holes.push(of(f, true)); g.slab(k, s, -d / 2, d, 1.5, 48); g.slab('mirror', of(f - 1), -d / 2, d - 6, 0, 48); }
  else { g.slab('glow', of(16), -d / 2, d - 6, 0, 16); g.slab('mirror', of(0), d / 2 - 6, 6, 0.6, 16); const s = of(34); s.holes.push(of(46, true)); g.slab('glow', s, d / 2 - 0.2, 0.5, 0, 16); }
};
const clock = (k: string, face: string, hand: string): GenFn => (g, w, h, d) => {
  const r = Math.min(w, h) / 2, cy = h / 2, s = disc(r, 0, cy); s.holes.push(disc(r * 0.94, 0, cy, true)); g.slab(k, s, -d / 2, d, 2, 56); g.cyl(k, 'z', 0, cy, -d / 2 + (d - 14) / 2, r * 0.95, d - 14, r * 0.95, 56); g.add(`dial:${face}`, new THREE.CircleGeometry(r * 0.94, 56).translate(0, cy, d / 2 - 13), true);
  const arm = (a: number, L: number, b: number, z: number, kk: string) => g.add(kk, new THREE.BoxGeometry(b, L * 1.16, 1.4).translate(0, L * 0.42, 0).rotateZ(-a).translate(0, cy, z)); arm(Math.PI * 2 * (10 + 10 / 60) / 12, r * 0.48, r * 0.045, d / 2 - 10, hand); arm(Math.PI / 3, r * 0.7, r * 0.032, d / 2 - 8, hand); arm(Math.PI * 1.17, r * 0.74, r * 0.01, d / 2 - 6, 'spice0'); g.cyl(hand, 'z', 0, cy, d / 2 - 6, r * 0.04, 4, r * 0.04, 20);
};
/* ── duvardaki ötekiler ── */
const lampUpDown = (k: string): GenFn => (g, w, h, d) => { const r = w / 2; g.slab(k, rrect(w * 0.62, h * 0.5, 4, 0, h / 2), -d / 2, 14, 2, 6); g.box(k, -10, h / 2 - 10, -d / 2 + 10, 10, h / 2 + 10, d / 2 - r); g.cyl(k, 'y', 0, h / 2, d / 2 - r, r, h, r, 36, true); g.cyl(k, 'y', 0, h / 2, d / 2 - r, r - 1, h * 0.5, r - 1, 36); for (const s of [-1, 1]) g.cyl('glow', 'y', 0, h / 2 + s * h * 0.3, d / 2 - r, r - 3, h * 0.12, r - 3, 32); };
const lampGlobe: GenFn = (g, w, h, d) => { const r = w / 2, y = r * 0.5; g.cyl('brass', 'z', 0, y, -d / 2 + 8, y, 16, y * 0.92, 36); g.pipe('brass', [[0, y, -d / 2 + 14], [0, y, d / 2 - r - 6], [0, y + 8, d / 2 - r], [0, h - 2 * r + 6, d / 2 - r]], 6); g.cyl('brass', 'y', 0, h - 2 * r + 2, d / 2 - r, r * 0.42, 16, r * 0.36, 28); g.ball('glow', 0, h - r, d / 2 - r, r); };
const shelfWood = (k: string, bracket: boolean): GenFn => (g, w, h, d) => { const t = bracket ? 25 : h; g.box(k, -w / 2, h - t, -d / 2, w / 2, h, d / 2); if (bracket) for (const s of [-1, 1]) { const x = s * (w / 2 - Math.min(120, w * 0.16)); g.box('black', x - 15, 0, -d / 2, x + 15, h - t, -d / 2 + 5); g.box('black', x - 15, h - t - 5, -d / 2, x + 15, h - t, d / 2 - 25); g.pipe('black', [[x, 12, -d / 2 + 5], [x, h * 0.36, 0], [x, h - t - 5, d / 2 - 50]], 5); } };
const hookRail = (k: string): GenFn => (g, w, h, d) => { const b = 18, n = Math.max(2, Math.round(w / 130)); g.box(k, -w / 2, h * 0.32, -d / 2, w / 2, h, -d / 2 + b); for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * w / n; g.cyl('black', 'z', x, h * 0.62, -d / 2 + b + 3, 13, 6); g.pipe('black', [[x, h * 0.62, -d / 2 + b], [x, h * 0.5, d / 2 - 26], [x, h * 0.62, d / 2 - 8], [x, h * 0.84, d / 2 - 6]], 5); g.pipe('black', [[x, h * 0.56, -d / 2 + b], [x, h * 0.16, -d / 2 + b + 6], [x, h * 0.05, -d / 2 + b + 20], [x, h * 0.2, -d / 2 + b + 34]], 4.5); } };
const kitchenRail: GenFn = (g, w, h, d) => {
  const y = h - 14, z = d / 2 - 30, n = Math.max(3, Math.round(w / 95)); g.cyl('steel', 'x', 0, y, z, 8, w, 8, 18); for (const s of [-1, 1]) { g.ball('steel', s * (w / 2 - 6), y, z, 10); g.cyl('steel', 'z', s * w * 0.42, y, (z - d / 2) / 2, 7, z + d / 2); g.cyl('steel', 'z', s * w * 0.42, y, -d / 2 + 3, 16, 6); }
  for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * w / n, q = i % 4, L = h - 50 - (q === 1 ? h * 0.12 : 0), b = y - 26; g.pipe('steel', [[x, y - 24, z + 2], [x, y - 4, z + 11], [x, y + 10, z], [x, y - 2, z - 10]], 2, 16); const zz = z + 3;
    g.box(q === 2 ? 'oak' : 'steel', x - 6, b - L * 0.62, zz - 2, x + 6, b, zz + 2); const e = b - L; if (q === 0) g.add('steel', new THREE.SphereGeometry(L * 0.19, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).rotateX(-0.5).translate(x, e + L * 0.33, zz + 10)); else if (q === 1) g.slab('steel', rrect(62, L * 0.4, 6, x, e + L * 0.2), zz - 1, 2, 0.4, 6); else if (q === 2) g.slab('oak', rrect(50, L * 0.4, 24, x, e + L * 0.2), zz - 3, 6, 2, 10); else for (let a = 0; a < 5; a++) { const o = (a - 2) * 9; g.pipe('steel', [[x + o * 0.2, e + L * 0.42, zz], [x + o * 1.4, e + L * 0.2, zz + (a % 2) * 8], [x, e + 4, zz]], 1.3, 14); } }
};
const tv: GenFn = (g, w, h, d) => { g.slab('black', rrect(w, h, 6, 0, h / 2), d / 2 - 22, 22, 2, 6); g.slab('screen', rrect(w - 10, h - 16, 3, 0, h / 2 + 3), d / 2 - 0.6, 0.8, 0.2, 4); g.box('black', -w * 0.32, h * 0.2, -d / 2 + 16, w * 0.32, h * 0.72, d / 2 - 20); g.box('anth', -220, h / 2 - 110, -d / 2, 220, h / 2 + 110, -d / 2 + 18); };
const fuseBox: GenFn = (g, w, h, d) => { g.slab('white', rrect(w, h, 8, 0, h / 2), -d / 2, d - 8, 3, 6); g.slab('white', rrect(w - 26, h - 26, 6, 0, h / 2), d / 2 - 9, 9, 2.5, 6); g.slab('anth', rrect(w - 80, 58, 4, 0, h * 0.56), d / 2 - 0.4, 0.8, 0.2, 6); const n = Math.max(3, Math.round((w - 96) / 19)); for (let i = 0; i < n; i++) { const x = -(w - 96) / 2 + (i + 0.5) * (w - 96) / n; g.box('warm', x - 7.5, h * 0.56 - 22, d / 2, x + 7.5, h * 0.56 + 22, d / 2 + 1.4); g.box(i ? 'anth' : 'spice0', x - 4, h * 0.56 - 2, d / 2 + 1.4, x + 4, h * 0.56 + 10, d / 2 + 4); } };
const intercom: GenFn = (g, w, h, d) => { g.slab('white', rrect(w, h, 10, 0, h / 2), -d / 2, d - 1, 3, 8); g.slab('screen', rrect(w - 28, h * 0.6, 4, 0, h * 0.6), d / 2 - 1.6, 1, 0.3, 6); for (let i = 0; i < 4; i++) g.cyl(i === 1 ? 'spice2' : 'grey', 'z', (i - 1.5) * w * 0.2, h * 0.14, d / 2 - 0.6, 7, 1.2, 7, 24); };
/* ── evye (z öne; tezgah yüzü tabandan h − `sinkUp`) ── */
const TAP_UP = 350, WASTE = 42;
/** Tezgah yüzünün üstünde kalan kısım: bataryalı 350 · yuvarlakta yalnız kenar 3 · tezgah altında 0. */
const sinkUp = (kind: string): number => (kind === 'round' ? 3 : kind[0] === 'u' ? 0 : TAP_UP);
type SinkRect = { x: number; z: number; w: number; d: number };
/** Teknelerin ve damlalığın plandaki yeri (damlalık sağda). */
function sinkPlan(kind: string, w: number, d: number): { bowls: SinkRect[]; drain: SinkRect | null; tap: [number, number] | null; r: number } {
  if (kind === 'round') return { bowls: [{ x: 0, z: 0, w: w - 80, d: d - 80 }], drain: null, tap: null, r: 1e4 };
  const under = kind[0] === 'u', side = under ? 20 : 26, back = under ? 20 : 84, front = under ? 20 : 34, D = Math.max(60, d - back - front), z = (back - front) / 2, x0 = -w / 2 + side, W = Math.max(60, w - 2 * side), gap = 28;
  const share = kind === '1d' ? [0.5] : kind === '15d' ? [0.4, 0.17] : kind === '2d' ? [0.31, 0.31] : kind === '2' || kind === 'u2' ? [0.5, 0.5] : [1], full = !kind.endsWith('d');
  let x = x0; const ws = share.map(s => 2 * Math.round((full ? (W - gap * (share.length - 1)) * s : W * s) / 2)), bowls = ws.map(b => { const r = { x: x + b / 2, z, w: b, d: D }; x += b + gap; return r; });
  const last = x - gap, dx = last + 30, dw = x0 + W - dx;
  return { bowls, drain: full || dw < 60 ? null : { x: dx + dw / 2, z, w: dw, d: D }, tap: under ? null : [bowls.length > 1 ? (bowls[0].x + bowls[0].w / 2 + bowls[1].x - bowls[1].w / 2) / 2 : bowls[0].x, -d / 2 + 44], r: 32 };
}
/** Yuvarlak köşeli dikdörtgen halkası (x, z): her ölçüde aynı sayıda nokta → halkalar birbirine bağlanır. */
function ringOf(b: SinkRect, inset: number, r0: number): Array<[number, number]> {
  const w = b.w / 2 - inset, d = b.d / 2 - inset, r = Math.max(0.5, Math.min(r0, w, d)), out: Array<[number, number]> = [];
  for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]] as const) {
    for (let i = 0; i <= 8; i++) { const a = (a0 + i / 8) * Math.PI / 2; out.push([b.x + sx * (w - r) + Math.cos(a) * r, b.z + sz * (d - r) + Math.sin(a) * r]); }
    const p = out[out.length - 1], q: [number, number] = a0 === 0 ? [b.x - w + r, b.z + d] : a0 === 1 ? [b.x - w, b.z - d + r] : a0 === 2 ? [b.x + w - r, b.z - d] : [b.x + w, b.z + d - r];
    for (let i = 1; i < 5; i++) out.push([p[0] + (q[0] - p[0]) * i / 5, p[1] + (q[1] - p[1]) * i / 5]);
  }
  return out;
}
/** Halkaları birbirine bağlayan yumuşak yüzey. */
function loft(g: Maker, k: string, rings: Array<{ y: number; p: Array<[number, number]> }>): void {
  const n = rings[0].p.length, G = new THREE.BufferGeometry(), ix: number[] = [];
  G.setAttribute('position', new THREE.Float32BufferAttribute(rings.flatMap(r => r.p.flatMap(([x, z]) => [x, r.y, z])), 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(rings.length * n * 2), 2));
  for (let j = 0; j + 1 < rings.length; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + (i + 1) % n; ix.push(a, b, a + n, b, b + n, a + n); }
  G.setIndex(ix); G.computeVertexNormals(); g.add(k, G);
}
function tapAt(g: Maker, k: string, x: number, y: number, z: number, top: number): void {
  const R = 88, r = 11, cy = top - r - R, pts: Vec3[] = [[x, y + 60, z], [x, (y + 60 + cy) / 2, z]]; for (let i = 0; i <= 14; i++) { const a = Math.PI * (1 - i / 14); pts.push([x, cy + Math.sin(a) * R, z + R + Math.cos(a) * R]); }
  pts.push([x, cy - 34, z + 2 * R]);
  g.cyl(k, 'y', x, y + 3, z, 27, 6, 26); g.cyl(k, 'y', x, y + 42, z, 21, 76, 20); g.add(k, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'centripetal'), 60, r, 18)); g.cyl(k, 'y', x, cy - 46, z + 2 * R, 13, 30, 13); g.cyl('black', 'y', x, cy - 61.4, z + 2 * R, 9, 1, 9);
  g.cyl(k, 'x', x + 26, y + 52, z, 13, 26, 13); g.add(k, new THREE.CapsuleGeometry(4.5, 62, 4, 10).rotateZ(-0.35).translate(x + 45, y + 84, z));
}
const sinkGen = (kind: string, k: string): GenFn => (g, w, h, d) => {
  const steel = k === 'inox', under = kind[0] === 'u', up = sinkUp(kind), T = under ? 2 : up > 0 && up < 9 ? up : steel ? 3 : 9, ys = under ? h - T : h - up, P = sinkPlan(kind, w, d), round = kind === 'round', tapK = steel ? 'chrome' : k === 'swhite' ? 'chrome' : k, R = steel ? P.r : Math.min(P.r, 24);
  // Kenar levhası: tekneler ve damlalık oyulmuş, kenarı yuvarlatılmış.
  const plate = round ? disc(w / 2) : rrect(w, d, steel ? 14 : 10), hole = (b: SinkRect, r: number) => plate.holes.push(rrect(b.w, b.d, r, b.x, b.z, true)), e = Math.min(T / 2.05, 3.2);
  for (const b of P.bowls) hole(b, R); if (P.drain) hole(P.drain, 16);
  g.add(k, new THREE.ExtrudeGeometry(plate, { depth: T - 2 * e, bevelEnabled: true, bevelThickness: e, bevelSize: e, bevelOffset: -e, bevelSegments: 3, curveSegments: round ? 40 : 10 }).rotateX(Math.PI / 2).translate(0, ys + T - e, 0));
  // Tekneler: hafif daralan yan duvar, yuvarlak dip, gidere eğimli taban.
  P.bowls.forEach((b, i) => {
    const y0 = ys + T / 2, small = b.w < 230, fl = WASTE + (small && P.bowls.length > 1 ? 45 : 0), f = Math.min(steel ? 34 : 22, b.w / 5), tp = 5, rings = [{ y: y0, p: ringOf(b, 0, R) }, { y: fl + 6 + f, p: ringOf(b, tp, R) }], wr = small ? 34 : 45;
    for (let q = 1; q <= 6; q++) { const a = q / 6 * Math.PI / 2; rings.push({ y: fl + 6 + f * (1 - Math.sin(a)), p: ringOf(b, tp + f * (1 - Math.cos(a)), R) }); }
    rings.push({ y: fl, p: ringOf(b, 0, R).map(([x, z]) => { const l = Math.hypot(x - b.x, z - b.z) || 1; return [b.x + (x - b.x) / l * wr, b.z + (z - b.z) / l * wr]; }) });
    loft(g, k, rings);
    g.cyl('chrome', 'y', b.x, fl - 1.5, b.z, wr + 1, 3, wr + 1, 36); g.cyl('anth', 'y', b.x, fl + 0.3, b.z, wr * 0.74, 0.8, wr * 0.74, 30); g.cyl('chrome', 'y', b.x, fl + 1.2, b.z, wr * 0.68, 1.6, wr * 0.62, 30); g.cyl('chrome', 'y', b.x, fl + 5, b.z, wr * 0.2, 7, wr * 0.17, 20);
    for (let q = 0; q < 8; q++) g.cyl('black', 'y', b.x + Math.cos(q * Math.PI / 4) * wr * 0.44, fl + 2.1, b.z + Math.sin(q * Math.PI / 4) * wr * 0.44, 2.6, 0.5, 2.6, 10);
    if (i) g.cyl('grey', 'y', b.x, (fl + 8) / 2, b.z, 24, fl - 8, 24); else { g.cyl('grey', 'y', b.x, fl - 12, b.z, wr, 18, wr); g.cyl('grey', 'y', b.x, (fl - 20) / 2, b.z, 24, fl - 20, 24); }
    if (!small && !round) { const oz = b.z - b.d / 2 + 1.2, oy = ys - 40; g.cyl('chrome', 'z', b.x, oy, oz + 1, 15, 2.6, 14, 28); g.cyl('anth', 'z', b.x, oy, oz + 2.6, 8, 0.6, 8, 20); }
  });
  if (P.drain) {
    const D = P.drain, yb = ys - (steel ? 3 : 1), n = Math.max(3, Math.round((D.d - 50) / (steel ? 32 : 40)));
    loft(g, k, [{ y: ys + T / 2, p: ringOf(D, 0, 16) }, { y: yb + 1, p: ringOf(D, 4, 14) }, { y: yb, p: ringOf(D, 7, 12) }]); g.rise(k, rrect(D.w - 13, D.d - 13, 12, D.x, D.z), yb - 0.8, 0.8);
    for (let i = 0; i < n; i++) g.add(k, new THREE.CapsuleGeometry(steel ? 5 : 7, Math.max(10, D.w - 64), 5, 12).rotateZ(Math.PI / 2).scale(1, steel ? 0.62 : 0.5, 1).translate(D.x, yb, D.z - D.d / 2 + 25 + (D.d - 50) * (i + 0.5) / n));
  }
  if (P.tap) tapAt(g, tapK, P.tap[0], ys + T - 0.4, P.tap[1], h);
};
const tapOnly = (k: string): GenFn => (g, _w, h, d) => tapAt(g, k, -14, 0, -d / 2 + 27, h);
const SINK_KINDS = ['1d', '15d', '2d', '2', '1', 'round', 'u1', 'u2'], SINK_MATS = ['inox', 'sblack', 'swhite', 'sgrey'];
/** Evyenin yerleşim bilgisi (parça çerçevesi, ortadan): tezgahın üstünde kalan · teknelerin planı · alttan mı. */
export function sinkInfo(def: SceneItem): { above: number; hand: boolean; under: boolean; bowls: Array<{ u: number; v: number; w: number; h: number }> } {
  const m = def.modelId?.match(/^gen:sink-([a-z0-9]+)-/), s = def.sink, c = def.cuts.find(x => x.side[0] === 'y');
  if (m) return { above: sinkUp(m[1]), hand: !!s?.hand, under: m[1][0] === 'u', bowls: sinkPlan(m[1], def.size[0], def.size[2]).bowls.map(b => ({ u: b.x, v: b.z, w: b.w, h: b.d })) };
  return { above: s?.under ? 0 : Math.min(s?.above ?? 0, def.size[1]), hand: !!s?.hand, under: !!s?.under, bowls: [{ u: s?.u ?? 0, v: c?.v ?? 0, w: Math.min(s?.w ?? def.size[0], def.size[0]), h: c ? (c.shape === 'circle' ? c.w : c.h) : def.size[2] }] };
}
/** Ad → kurucu. */
const genFns = (): Record<string, GenFn> => ({
  ...Object.fromEntries(SINK_KINDS.flatMap(k => SINK_MATS.map(m => [`sink-${k}-${m}`, sinkGen(k, m)]))), 'tap-chrome': tapOnly('chrome'), 'tap-sblack': tapOnly('sblack'), 'tap-brass': tapOnly('brass'),
  'led-strip': ledStrip, 'led-prof': ledProfile('steel'), 'led-prof-black': ledProfile('black'), 'led-rec': ledProfile('steel'), 'led-rec-black': ledProfile('black'), 'led-corner': ledCorner('steel'), 'puck-steel': puck('steel'), 'puck-black': puck('black'), 'puck-white': puck('white'),
  'cur-linen': curtain('#b8a98c', 'black', { sheer: '#d9d6cd' }), 'cur-white': curtain('#cfccc4', 'brass', { sheer: '#dcdad4' }), 'cur-grey': curtain('#85878a', 'black', { sheer: '#d5d5d2' }), 'cur-sage': curtain('#7f8c74', 'oak', { sheer: '#d9d6cd' }), 'cur-navy': curtain('#2c3b54', 'brass', { sheer: '#d9d8d4' }), 'cur-terra': curtain('#a05a3e', 'oak', { sheer: '#dcd3c4' }), 'cur-mustard': curtain('#b58a34', 'black', { sheer: '#dbd5c6' }), 'cur-green': curtain('#2b4a3b', 'brass', { sheer: '#d9d8d4' }), 'cur-rose': curtain('#a9756c', 'brass', { sheer: '#ddd5cf' }), 'cur-hotel': curtain('#9c9283', 'rail', { sheer: '#dad7cf' }),
  'cur-tied': curtain('#b4a486', 'brass', { sheer: '#d9d6cd', tie: true }), 'cur-tied-red': curtain('#6a1f2a', 'brass', { sheer: '#ddd8cc', tie: true }), 'cur-swag': curtain('#6a1f2a', 'rail', { sheer: '#ddd8cc', tie: true, valance: true }), 'cur-swag-gold': curtain('#a98a4a', 'rail', { sheer: '#ddd8cc', tie: true, valance: true }), 'cur-closed-grey': curtain('#6f7174', 'rail', { closed: true }), 'cur-closed-beige': curtain('#b0a28a', 'rail', { closed: true }), 'cur-sheer': sheerOnly('#dcdad4', 'black'), 'cur-sheer-linen': sheerOnly('#c9b998', 'brass'),
  'bl-roller-white': roller('#cfcdc6'), 'bl-roller-grey': roller('#83868a'), 'bl-roller-black': roller('#26282b'), 'bl-zebra-beige': roller('#b5a78d', true), 'bl-zebra-grey': roller('#7f8286', true), 'bl-roman-linen': roman('#bcae93'), 'bl-roman-sage': roman('#7f8c74'), 'bl-roman-blue': roman('#4b627c'), 'bl-alu-silver': venetian('steel', 25), 'bl-alu-white': venetian('white', 25), 'bl-alu-black': venetian('black', 25), 'bl-wood-oak': venetian('oak', 50), 'bl-wood-walnut': venetian('walnut', 50), 'bl-wood-white': venetian('white', 50),
  'bl-vert-beige': vertBlind('#c0b49c'), 'bl-vert-grey': vertBlind('#8c8f92'), 'bl-pleat-white': pleated('#cfcdc6'), 'bl-pleat-terra': pleated('#a86446'), 'bl-bamboo': bamboo, 'bl-shut-white': shutters('white'), 'bl-shut-oak': shutters('oak'),
  'tray-grey': tray('grey'), 'tray-white': tray('white'), 'tray-anth': tray('anth'), 'tray-oak': tray('oak'), 'tray-walnut': tray('walnut'), 'tray-beech': tray('beech'), 'tray-oak-full': tray('oak', true), 'tray-anth-full': tray('anth', true),
  knives: knifeBlock, spices: spiceTray, plates: plateHolder, 'div-oak': dividers('oak'), 'div-anth': dividers('anth'), boxes: storageBoxes, 'slip-mat': slipMat,
  's1-white': plug('S'), 's2-white': plug('SS'), 's3-white': plug('SSS'), 's4-white': plug('SSSS'), 'su-white': plug('SU'), 'sc-white': plug('C'), 'ws-white': plug('WS'), 'w1-white': plug('W'), 'w2-white': plug('D'), 'wm-white': plug('M'), 'tn-white': plug('TNS'),
  's1-anth': plug('S', 'anth'), 's2-anth': plug('SS', 'anth'), 's3-anth': plug('SSS', 'anth'), 'su-anth': plug('SU', 'anth'), 'w1-anth': plug('W', 'anth'), 'w2-anth': plug('D', 'anth'),
  'rad-panel': panelRad('white'), 'rad-flat': panelRad('white', true), 'rad-panel-anth': panelRad('anth'), 'rad-col-white': columnRad('white'), 'rad-col-anth': columnRad('anth'), 'rad-design-anth': designRad('anth'), 'rad-design-white': designRad('white'), 'towel-white': towelRad('white'), 'towel-anth': towelRad('anth'), 'towel-chrome': towelRad('chrome'), ac: splitAc, boiler, thermostat,
  'pic-arches': picture('oak', 'arches', 18, 60), 'pic-leaf': picture('black', 'leaf', 16, 70), 'pic-hills': picture('black', 'hills', 18), 'pic-blocks': picture('white', 'blocks', 20, 50), 'pic-ink': picture('walnut', 'ink', 20, 40), 'pic-sea': canvasArt('sea'), 'pic-hills-canvas': canvasArt('hills'), 'pic-three': triple('oak', ['leaf', 'arches', 'ink']), 'pic-three-black': triple('black', ['hills', 'blocks', 'sea']),
  'mir-round': mirror('round', 'brass'), 'mir-round-black': mirror('round', 'black'), 'mir-rect': mirror('rect', 'black'), 'mir-arch': mirror('arch', 'brass'), 'mir-led': mirror('led', 'white'), 'clock-white': clock('black', 'white', 'black'), 'clock-black': clock('brass', 'black', 'brass'), 'clock-oak': clock('walnut', 'oak', 'black'),
  'lamp-black': lampUpDown('black'), 'lamp-white': lampUpDown('white'), 'lamp-globe': lampGlobe, 'shelf-oak': shelfWood('oak', false), 'shelf-walnut': shelfWood('walnut', false), 'shelf-bracket': shelfWood('oak', true), 'hooks-oak': hookRail('oak'), 'hooks-walnut': hookRail('walnut'), 'kitchen-rail': kitchenRail, tv, 'fuse-box': fuseBox, intercom,
});
let _genFns: Record<string, GenFn> | null = null;
const _gen = new Map<string, { geo: THREE.BufferGeometry; mats: THREE.Material[] } | null>();
/** `gen:` modelinin verilen ölçüdeki ağı (ölçü başına bir kez; en çok 90 ağ saklanır). Bilinmeyen ad → null (temsili kutu). */
function genMesh(id: string, size: Vec3): { geo: THREE.BufferGeometry; mats: THREE.Material[] } | null {
  const s = size.map(v => Math.max(1, r1(v))) as Vec3, key = `${id}|${s.join('|')}`, hit = _gen.get(key);
  if (hit !== undefined) { _gen.delete(key); _gen.set(key, hit); return hit; }
  let out: { geo: THREE.BufferGeometry; mats: THREE.Material[] } | null = null;
  const fn = (_genFns ??= genFns())[id.slice(GEN.length)];
  if (fn) try { const g = new Maker(); fn(g, s[0], s[1], s[2]); out = g.done(s); } catch (e) { console.warn('[YAGO][AKSESUAR] model kurulamadı:', id, s, e); }
  if (_gen.size >= 90) { const [k0, v0] = _gen.entries().next().value!; v0?.geo.dispose(); _gen.delete(k0); }
  _gen.set(key, out);
  return out;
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
  if (isGenModel(def.modelId) && def.mode !== 'bar') { const g = genMesh(def.modelId!, size); if (g) return [{ key: 'g', geo: g.geo, m: new THREE.Matrix4(), mats: g.mats }]; }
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
/** BOYLA ALINAN parça: askı borusu ve LED (tek ekseni uzar) — stokta metreyle sayılır (ProjectFile.collectNeeds, Ui.StockLink). */
export const itemByMetre = (d: Pick<SceneItem, 'mode' | 'fit'>): boolean => d.mode === 'bar' || (d.mode === 'face' && d.fit[0].grow && !d.fit[2].grow);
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
    let c = ft.grow || ft.at === 0 ? (lo + hi) / 2 + ft.off : ft.at < 0 ? lo + w / 2 + ft.off : hi - w / 2 - ft.off;
    if (def.mode === 'top' && !own && w <= hi - lo) c = Math.min(hi - w / 2, Math.max(lo + w / 2, c));   // raftaki süs dolap daralınca dışarı taşmaz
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
    const ax = sideAxes(sd), sp = sidePoint(s.size, sd, c.u, c.v); if (c.full) sp.p.setComponent(ax.a, -ax.s * s.size[ax.a] / 2);   // kanal parçanın üst yüzünden başlar
    const W = c.full ? s.size[ax.u] : c.w, depth = c.full ? s.size[ax.a] : c.depth > 0 ? c.depth : THROUGH, o = at(sp.p), d = dir(sp.n), nOut = v3(d.clone().negate());
    const lifted = (p: V) => p.clone().addScaledVector(d, -MOUTH), deep = (p: V) => p.clone().addScaledVector(d, depth);
    const around = (pts: V[], pad: number): CavityBox => { const b = new THREE.Box3().setFromPoints(pts).expandByScalar(pad); return boxOf(v3(b.min), v3(b.max)); };
    if (c.shape === 'circle') {
      const r = c.w / 2;
      solids.push({ key: keyOf('ic', v3(o), r, depth, v3(d)), box: around([lifted(o), deep(o)], r), spec: { k: 'cyl', start: v3(lifted(o)), dir: v3(d), r, len: depth + MOUTH } });
    } else {
      const eu = dir(sp.eu), ev = dir(sp.ev), pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => o.clone().addScaledVector(eu, a * W / 2).addScaledVector(ev, b * c.h / 2));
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
  const body = parentOf(panel, st); if (!body) return NO_CUTS.solids;
  const a = bodyCuts(body, st).solids, b = wellCuts(body);
  return b.length ? [...a, ...b] : a;
}
/** TEZGAHTAKİ EVYELER (Space kaydeder): teknenin dolabın içinde kapladığı yer, dünyada — dolabın üst paneli / kayıtı teknenin altında kesilir (yoksa tekneyi örter). */
export interface SinkWell { /** plan (x, z), dünya */ pts: Array<[number, number]>; y0: number; y1: number }
let _topSinks: () => { defs: SceneItem[]; wells: SinkWell[] } = () => ({ defs: [], wells: [] });
export function setTopSinkSource(fn: () => { defs: SceneItem[]; wells: SinkWell[] }): void { _topSinks = fn; }
const _wells = new WeakMap<Shape, { wells: SinkWell[]; out: ConnSolidCut[] }>();
export function wellCuts(body: Shape): ConnSolidCut[] {
  const { wells } = _topSinks(); if (!wells.length || isItemBody(body) || body.parameters?.drawerUnitId || body.parameters?.drawerHost) return NO_CUTS.solids;
  const hit = _wells.get(body); if (hit?.wells === wells) return hit.out;
  const bb = localBboxOf(body.geometry), inv = getShapeMatrix(body).clone().invert(), out: ConnSolidCut[] = [];
  if (bb) for (const w of wells) {
    const at = (y: number) => w.pts.map(([x, z]) => new THREE.Vector3(x, y, z).applyMatrix4(inv)), hi = at(w.y1), lo = at(w.y0), d = lo[0].clone().sub(hi[0]), len = d.length(); d.normalize();
    const box = new THREE.Box3().setFromPoints([...hi, ...lo]); if (!box.intersectsBox(bb)) continue;
    const ccw = new THREE.Vector3().crossVectors(hi[1].clone().sub(hi[0]), hi[2].clone().sub(hi[1])).dot(d) < 0, loop = (ccw ? hi : [...hi].reverse()).map(v3);
    out.push({ key: keyOf('sw', ...loop, len), box: boxOf(v3(box.min), v3(box.max)), spec: { k: 'prism', pts: loop, nOut: v3(d.clone().negate()), lift: 0, len } });
  }
  _wells.set(body, { wells, out }); return out;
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
export function pickPanelFaceAt(ro: Vec3, rd: Vec3, long_ = true, st = useAppStore.getState()): FaceHit | null {
  let best: { body: Shape; box: CavityBox; t: number; axis: 0 | 1 | 2; sign: 1 | -1; ray: LocalRay; name: string; vf: string } | null = null;
  for (const body of hostBodies(st)) {
    const bb = bodyLocalBox(body); if (!bb) continue;
    const ray = bodyRay(body, ro, rd);
    if (!rayBox(ray.o, ray.d, boxOf(bb.min.map(v => v - 60) as Vec3, bb.max.map(v => v + 60) as Vec3))) continue;
    for (const p of childPanelsOf(body.id, st.shapes)) {
      if (p.parameters?.doorGroupId) continue;
      const box = panelLocalBox(p, body); if (!box) continue;
      const hit = rayBox(ray.o, ray.d, box);
      if (hit && hit.t > 1e-6 && (!best || hit.t < best.t)) best = { body, box, ray, vf: String(p.parameters?.virtualFaceId ?? ''), name: String(st.virtualFaces.find(f => f.id === p.parameters?.virtualFaceId)?.description ?? 'panel'), ...hit };
    }
  }
  if (!best) return null;
  const { box, axis: a, sign: s, ray } = best, at = [0, 1, 2].map(i => ray.o[i] + ray.d[i] * best!.t) as Vec3;
  const [p, q] = ([0, 1, 2] as const).filter(i => i !== a), long = box.max[p] - box.min[p] >= box.max[q] - box.min[q] ? p : q;
  // Uzayan parça (LED) yüzün uzun kenarı boyunca; ölçüsü sabit olan (ocak) yatay yüzde dolabın önüne bakar.
  const y = dirOf(a, s), { front, right } = bodyDirs(best.body), f: ItemFrame = long_ || a !== 1 ? [dirOf(long, 1), y, crossDir(dirOf(long, 1), y)] : [s > 0 ? right : neg(right), y, front];
  return { shapeId: best.body.id, host: { kind: 'slot', box: faceSlotBox(box, a, s), f, side: 'pick', ...(best.vf ? { face: { vf: best.vf, a, s } } : {}) }, at, label: best.name };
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
/** Raftaki (dolabın açık hacmindeki) süsün kuralı: tabana oturur, ölçüsü kendisinindir. */
export const SHELF_FITS: ItemFits = [fitOf(false), fitOf(false, -1), fitOf(false)];
/** TEZGÂH MODU, AÇIK RAF: imlecin altındaki dolabın önü açık hacmi + ışının tabana (değmiyorsa arkaya) düştüğü yer. Önünde kapak / panel varsa null
 *  (röntgen ve tel kafeste kapağın arkasına da konur). */
export function pickShelfAt(ro: Vec3, rd: Vec3, st = useAppStore.getState()): { shapeId: string; box: CavityBox; at: Vec3 } | null {
  const hit = pickCavityAt(ro, rd, st), body = hit ? shapeById(hit.shapeId, st.shapes) : null; if (!hit || !body) return null;
  const box = hit.cands[0].bbox, ray = bodyRay(body, ro, rd), into = rayBox(ray.o, ray.d, box); if (!into) return null;
  if (st.viewMode !== ViewMode.XRAY && st.viewMode !== ViewMode.WIREFRAME && childPanelsOf(body.id, st.shapes).some(p => { const b = panelLocalBox(p, body), h = b ? rayBox(ray.o, ray.d, b) : null; return !!h && h.t < into.t - 1; })) return null;
  let out = Infinity;
  for (const i of [0, 1, 2]) if (Math.abs(ray.d[i]) > 1e-9) out = Math.min(out, Math.max((box.min[i] - ray.o[i]) / ray.d[i], (box.max[i] - ray.o[i]) / ray.d[i]));
  return { shapeId: body.id, box, at: [0, 1, 2].map(i => ray.o[i] + ray.d[i] * out) as Vec3 };
}
/** Yerleşmiş parçanın yerine `def` gelebilir mi: kendi gövdesiyle duranın yerine öyle duranlar, dolabın içindekinin yerine içine konanlar; rafa süs de konur. */
export const canSwapItem = (it: PlacedItem, def: Pick<SceneItem, 'mode'>): boolean =>
  (it.host.kind === 'own' ? ownMode(def.mode) : !ownMode(def.mode) || (def.mode === 'top' && it.host.kind === 'slot' && !it.host.side));
/** TEZGÂH MODU (dolabın üstü): imlecin altındaki modülün üst yüzünde poz. Yan yana dolapların üstünde kesintisiz gezer; derinlikte
 *  parça üstten taşmaz. Modül yoksa null. */
export function solveTopPose(ro: Vec3, rd: Vec3, mods: ModBox[], size: Vec3, alpha: number): { o: Vec3; a: number; mod: string; /** ışın üst yüze değiyor (değilse dolabın önüne / yanına) */ direct: boolean } | null {
  let best: { N: ModBox; t: number; lx: number; lz: number; direct?: boolean } | null = null;
  const local = (N: ModBox, x: number, z: number) => rotXZ(-N.a, x - N.o[0], z - N.o[2]);
  for (const N of mods) {
    const top = N.o[1] + N.box[4], [x0, , z0, x1, , z1] = N.box;
    // üst düzleme değdiği nokta üst yüzün içindeyse
    if (rd[1] < -1e-6) {
      const t = (top - ro[1]) / rd[1], [lx, lz] = local(N, ro[0] + rd[0] * t, ro[2] + rd[2] * t);
      if (t > 0 && lx >= x0 - 2 && lx <= x1 + 2 && lz >= z0 - 2 && lz <= z1 + 2 && (!best || t < best.t)) { best = { N, t, lx, lz, direct: true }; continue; }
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
  return { o: [r1(N.o[0] + wx - rx), r1(N.o[1] + N.box[4]), r1(N.o[2] + wz - rz)], a, mod: N.id, direct: !!best.direct };
}

const _rc = new THREE.Raycaster(), _rm = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
/** Eşyanın (masa · sehpa · koltuk · duvar rafı) GERÇEK yüzeyi: ışının değdiği yer yukarı bakıyorsa orası, değilse o noktanın üstünden aşağı ilk yüzey. */
export function standOnItem(id: string, ro: Vec3, rd: Vec3): Vec3 | null {
  const body = shapeById(id); if (!body) return null;
  const M = getShapeMatrix(body), parts = bodyItemsOf(body).flatMap(it => { const s = solveItem(body, it), l = s ? itemParts(it.def, s.size) : null; return l?.map(p => ({ geo: p.geo, m: new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().multiplyMatrices(s!.m, p.m)) })) ?? []; });
  const cast = (o: THREE.Vector3, d: THREE.Vector3): { p: THREE.Vector3; up: number } | null => {
    _rc.set(o, d); const hits: THREE.Intersection[] = [];
    for (const p of parts) { _rm.geometry = p.geo; _rm.matrixWorld.copy(p.m); _rm.raycast(_rc, hits); }
    const h = hits.sort((a, b) => a.distance - b.distance)[0]; if (!h?.face) return null;
    const n = h.face.normal.clone().transformDirection((h.object as THREE.Mesh).matrixWorld); return { p: h.point.clone(), up: Math.abs(n.y) * (d.y < 0 ? 1 : -1) };
  };
  const a = cast(new THREE.Vector3(...ro), new THREE.Vector3(...rd)); if (!a) return null;
  if (a.up > 0.7) return v3(a.p);
  const b = cast(new THREE.Vector3(a.p.x + rd[0] * 12, a.p.y + 3000, a.p.z + rd[2] * 12), new THREE.Vector3(0, -1, 0));
  return b ? v3(b.p) : null;
}
/** TAVAN MODU: imlecin gösterdiği yerin (zemin · masa · dolap üstü; yukarı bakınca tavanın kendisi) tam üstünde, tepesi tavanda. Masanın / dolabın
 *  ortasına 220 mm'den yakınsa ortalanır ve onun yönüne döner. */
export function solveCeilingPose(ro: Vec3, rd: Vec3, mods: ModBox[], size: Vec3, alpha: number, H: number): { o: Vec3; a: number; mod: string | null } | null {
  const down = rd[1] < -1e-4, up = rd[1] > 1e-4; let t = down ? -ro[1] / rd[1] : up ? (H - ro[1]) / rd[1] : -1; if (!(t > 0)) return null;
  if (down) for (const N of mods) { const [ox, oz] = rotXZ(-N.a, ro[0] - N.o[0], ro[2] - N.o[2]), [dx, dz] = rotXZ(-N.a, rd[0], rd[2]), h = rayBox([ox, ro[1] - N.o[1], oz], [dx, rd[1], dz], boxOf([N.box[0], N.box[1], N.box[2]], [N.box[3], N.box[4], N.box[5]])); if (h && h.t < t) t = h.t; }
  let x = ro[0] + rd[0] * t, z = ro[2] + rd[2] * t, a = alpha, mod: string | null = null;
  for (const N of mods) {
    const [lx, lz] = rotXZ(-N.a, x - N.o[0], z - N.o[2]), cx = (N.box[0] + N.box[3]) / 2, cz = (N.box[2] + N.box[5]) / 2;
    if (N.o[1] + N.box[4] > H - 300 || lx < N.box[0] || lx > N.box[3] || lz < N.box[2] || lz > N.box[5] || Math.hypot(lx - cx, lz - cz) > 220) continue;
    const [wx, wz] = rotXZ(N.a, cx, cz); x = N.o[0] + wx; z = N.o[2] + wz; a = N.a + alpha; mod = N.id; break;
  }
  const [rx, rz] = rotXZ(a, size[0] / 2, size[2] / 2);
  return { o: [r1(x - rx), r1(H - size[1]), r1(z - rz)], a, mod };
}

// ═════════════════════════════════════════ YERLEŞTİRME · DÜZENLEME (yazımlar) ═════════════════════════════════════════
export function startItemPlacing(id: string): void {
  const s = iget(), it = s.list.find(x => x.id === id);
  if (!it || useAppStore.getState().drawerEdit) return;
  iset({ placing: { item: it, busy: false }, selId: id, picked: null, spin: 0, elev: it.elev, err: null, ...(it.mode === 'face' ? { side: it.side ?? savedSide() } : {}) });
}
export const setSinkAsk = (ask: SinkAsk | null): void => iset(s => (s.placing ? { placing: { ...s.placing, ask } } : {}));
export const setItemPend = (pend: ItemPend | null): void => iset(s => (s.placing ? { placing: { ...s.placing, pend } } : {}));
/** Eksen i'de: yuvanın başından parçaya (a) · parçanın boyu (len) · parçadan yuvanın sonuna (b). */
export function fitSpan(def: SceneItem, slot: ItemSlot, fit: ItemFits, spin: number, i: number): { a: number; len: number; b: number; room: number; lo: number } {
  const s = solveInSlot(def, slot, fit, spin), [lo, hi] = span(slot, s.f, i), c = signOf(s.f[i]) * s.center[axisOf(s.f[i])], len = s.size[i];
  return { a: r1(c - len / 2 - lo), len, b: r1(hi - c - len / 2), room: r1(hi - lo), lo };
}
/** O ölçülerden biri yazılınca: uzayan eksende iki uç payı değişir (parça panelle birlikte uzamayı sürdürür), sabit ölçülüde parça kayar / boyu değişir. */
export function setFitSpan(def: SceneItem, slot: ItemSlot, fit: ItemFits, spin: number, i: number, key: 'a' | 'len' | 'b', v: number): { fit: ItemFits; size: Vec3 } {
  const c = fitSpan(def, slot, fit, spin, i), f = fit[i], out = fit.map(x => ({ ...x })) as ItemFits, size = [...def.size] as Vec3, cl = (x: number, hi: number) => r1(Math.min(Math.max(0, hi), Math.max(0, x)));
  if (f.grow) {
    const a = key === 'a' ? cl(v, c.room - c.b - 1) : c.a, b = key === 'b' ? cl(v, c.room - a - 1) : key === 'len' ? cl(c.room - a - v, c.room - a - 1) : c.b;
    out[i] = { ...f, gap: (a + b) / 2, off: (a - b) / 2 };
  } else if (key === 'len') {
    size[i] = r1(Math.max(1, Math.min(v, c.room)));
    if (!(f.at === 0 && !f.off)) { const a = cl(c.a, c.room - size[i]); out[i] = f.at === 1 ? { ...f, off: cl(c.b, c.room - size[i]) } : { ...f, at: -1, off: a }; }
  } else out[i] = { ...f, at: key === 'a' ? -1 : 1, off: cl(v, c.room - c.len) };
  return { fit: out, size };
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
/** Onay bekleyen yüzey parçasını kurar (paneli keser). `more` = yerleştirme aynı parçayla sürer. */
export function confirmItemPend(more = false): void {
  const p = iget().placing, d = p?.pend; if (!p || !d || p.busy) return;
  const id = placeHostedItem(d.shapeId, { ...p.item, size: d.size }, d.host, d.fit, d.spin);
  if (!id) { iset({ placing: null, err: 'The accessory could not be placed — the cabinet is gone.' }); return; }
  if (more) iset({ placing: { ...p, pend: null } }); else { iset({ placing: null, picked: { shapeId: d.shapeId, id } }); useAppStore.getState().selectShape(null); }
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
export async function swapPlaced(shapeId: string, id: string, def0: SceneItem): Promise<void> {
  const body = shapeById(shapeId); if (!body) return;
  // Perde değişince pencereye göre aldığı ölçü kalır (yere inen ↔ pencere boyu değişiminde üstü yerinde kalır).
  const old = bodyItemsOf(body).find(p => p.id === id)?.def, was = isItemBody(body) ? (['width', 'height', 'depth'].map(k => Number(body.parameters?.[k])) as Vec3) : null;
  const def: SceneItem = was && old?.dress && def0.dress ? { ...def0, size: [was[0], old.dress.floor === def0.dress.floor ? was[1] : def0.size[1], def0.size[2]] } : def0;
  if (was && def.dress && def.size[1] !== was[1]) useAppStore.getState().updateShape(shapeId, { position: [body.position[0], Math.max(0, r1(body.position[1] + was[1] - def.size[1])), body.position[2]] });
  if (was && def.mode === 'ceiling' && def.size[1] !== was[1]) useAppStore.getState().updateShape(shapeId, { position: [body.position[0], r1(body.position[1] + was[1] - def.size[1]), body.position[2]] });
  const next = bodyItemsOf(body).map(p => (p.id === id ? { id: p.id, itemId: def.id, def: cloneJson(def), host: p.host, ...(def.mode === 'top' && p.host.kind !== 'own' ? { fit: p.def.mode === 'top' && p.fit ? p.fit : cloneJson(SHELF_FITS) } : {}), ...(p.spin ? { spin: p.spin } : {}) } as PlacedItem : p));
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
/** Panel yüzünün yuvası: yüzün dikdörtgeni, dışarı doğru 400 mm. */
function faceSlotBox(box: CavityBox, a: 0 | 1 | 2, s: 1 | -1): CavityBox {
  const min = [...box.min] as Vec3, max = [...box.max] as Vec3;
  if (s > 0) { min[a] = box.max[a]; max[a] = box.max[a] + 400; } else { max[a] = box.min[a]; min[a] = box.min[a] - 400; }
  return boxOf(min, max);
}
export function refitBodyItems(shapeId: string): boolean {
  const st = useAppStore.getState(), body = shapeById(shapeId, st.shapes), bb = body ? bodyLocalBox(body) : null;
  if (!body || !bb || isItemBody(body)) return false;
  const list = bodyItemsOf(body);
  if (!list.some(p => p.host.kind === 'slot' && (p.host.frac || p.host.face || p.host.side === 'under'))) return false;
  let grid: Grid | null | undefined, changed = false;
  const next = list.map(p => {
    const h = p.host; if (h.kind !== 'slot') return p;
    let box: CavityBox | null = null;
    if (h.side === 'under') box = underHost(body)?.box ?? null;
    else if (h.face) { const pn = childPanelsOf(shapeId, st.shapes).find(x => x.parameters?.virtualFaceId === h.face!.vf), pb = pn ? panelLocalBox(pn, body) : null; if (pb) box = faceSlotBox(pb, h.face.a, h.face.s); }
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
