/* PANEL TİPLERİ + BAĞLAYICILAR — çekirdek (arayüz Accessories.tsx'te).
   1) Panel tipi kataloğu (İngilizce ad, düzlem, bölge) · yüzey → izinli tipler + varsayılan · panelin konumundan otomatik tip.
   2) Panelin kenar rolleri (ön / arka / üst / alt / sol / sağ) gövdenin yüz rollerinden okunur; bağlayıcı kuralı ve ileride kenar bandı
      aynı rolleri kullanır. 3) Kenar kuralı → kenar boyunca bağlayıcı noktaları.
   4) Bağlayıcı = delikler + çizilmiş operasyonlar (pocket / line) + modeller; hepsi TEMSİLİ BİRLEŞİM çerçevesinde (B paneli ucuyla A'nın
      yüzüne dayanır). 5) Birleşimler: kurallar gerçek panellere işlenir. Kayıt AccessoryService veritabanında (IndexedDB).
   KİM NEYİ SÖYLER: panel tipinin kenarı → bağlayıcı GRUBU (sabit · hareketli) + DELİK YÜZÜ (yüz deliklerinin panelin hangi geniş yüzüne
   delineceği) · panel → o grubun hangi SETİ (seçilmezse varsayılan) + istenirse delik yüzünü kendisi için değiştirir · set → hangi
   bağlayıcı, hangi ölçüyle.
   8) KENAR BANDI: bant tipi (panel tipi + kapak) × kenar rolü → bant kalınlığı; panelin her kalınlık yüzü baktığı role göre bant alır, iki
      panelin birleştiği kenara bant atılmaz, panel kendi kenarını elle değiştirebilir (dosyanın sonu).
   ÇENTİK KENARI: panelin kutusundan içeride kalan kenar (kolonu / kirişi dönen çentik). Kenar rolü başına AYRI kural alabilir (bağlayıcı + bant);
      kayıt yoksa o roldeki ana kenarı izler (`PanelTypeRule.notch`, `EdgeBandConfig.notch`).
   TİP KOPYASI: yerleşik tip çoğaltılır ("Fixed shelf 2"), kendi adı + kendi kenar kuralları (bağlayıcı + bant) olur; tabanının sunulduğu her
      yüzeyde seçenek olarak çıkar (yerleştirme şeridi, panel satırı). Kimlik `<taban>~<kimlik>`; tanım `PanelTypeConfig.copies`. */
import * as THREE from 'three';
import {
  type CavityBox, type ConnFlange, type ConnHole, type ConnOp, type ConnOpType, type ConnPart, type ConnShape, type ConnSurface, type Connector, type ConnectorGroup, type ConnectorLayoutSet,
  type EdgeConnectorRule, type NotchEdgeRule, type LayoutKind, type LayoutLine, type LayoutPoint, type LegacyEdgeRule, type LegacyLayout, type PanelEdgeDir, type PanelGroup, type PanelSurface,
  type PanelSurfaceRule, type PanelTypeConfig, type PanelTypeId, type PanelTypeRule, type Shape, type VirtualFace, panelOfVf, requestRebuild, sceneCaches, shapeById, useAppStore,
  type BasePanelTypeId, type PanelTypeCopy, type PinRow,
  vfOfPanel, type BandTypeId, type EdgeBandConfig, type EdgeBandRule, DEFAULT_EDGE_BANDS, DEFAULT_PIN_ROW, type ShelfClearance, DEFAULT_SHELF_CLEARANCE,
} from './store';
import { type Vec3, genId, getFacesAndGroups, largestFaceNormal, localBboxOf, outlineGeometry, panelHasRotation, round1, isFaceKind, roleOfNormal, vdot } from './Geometry';
import { type ToolSpec } from './CutWorker';
import { bendFrameOf, bendPath, bendPolyline, bentVfOf, flatFitGeometry, panelStepMatrix } from './PanelEngine';
import { hazirFetch } from '../Cloud';
import { type HoleCutter, CONNECTOR_LAYOUTS_ID, EDGE_BAND_CONFIG_ID, PANEL_TYPE_CONFIG_ID, holeCutterBox, holeCutterOf, importAccessoryFile, libraryDelete, libraryPut } from './AccessoryService';
import { isDoorPanel } from './DoorService';
// BackService ↔ PanelGroupService ↔ ConnectorService döngüsel: yalnız fonksiyon içinde kullanılır (üst düzeyde okuma yok).
import { backGrooveCuttersFor } from './BackService';
import { bodyCurvedFaces, bodyFaceRolesOf, bodyFaces, bodyFrontAxis } from './PlinthService';
import { geoAxes, panelFrameOf } from './PanelSchematics';
import { QUICK_PANEL_NAME, QUICK_RAIL_NAME, groupName, groupPanelType, makeInsideMeshTest, renameMemberVfs } from './PanelGroupService';

type St = ReturnType<typeof useAppStore.getState>;

// ═════════════════════════════════════════════════ 1. PANEL TİPİ KATALOĞU ═════════════════════════════════════════════════
/** Panelin düzlemi: yan (kalınlık sol–sağ) · yatay (kalınlık üst–alt) · önsel (kalınlık ön–arka) · serbest. Kenar rolleri bundan çıkar. */
export type PanelPlane = 'side' | 'horizontal' | 'frontal' | 'any';
/** Yüzeydeki yeri: otomatik tip seçimi bununla ayırır (üst yüzde öndeki dar şerit = ön kayıt gibi). */
type PanelZone = 'full' | 'front' | 'rear' | 'top' | 'bottom' | /** otomatik seçilmez: yalnız elle (ya da hızlı gövdenin kendi parçası) */ 'pick';
type PanelTypeGroup = 'carcass' | 'interior' | 'traverse' | 'plinth' | 'boxing' | 'corner' | 'drawer' | 'bay' | 'free';
export interface PanelTypeDef { id: PanelTypeId; label: string; short: string; code: string; group: PanelTypeGroup; plane: PanelPlane; zone?: PanelZone; /** kopyada: çoğaltıldığı yerleşik tip */ base?: BasePanelTypeId }

/** Yerleşik tipler (kopyalar hariç — hepsi için `allPanelTypes`). */
export const PANEL_TYPES: PanelTypeDef[] = [
  { id: 'leftSide', label: 'Left side', short: 'Left side', code: 'LS', group: 'carcass', plane: 'side' },
  { id: 'rightSide', label: 'Right side', short: 'Right side', code: 'RS', group: 'carcass', plane: 'side' },
  { id: 'top', label: 'Top panel', short: 'Top', code: 'TP', group: 'carcass', plane: 'horizontal' },
  { id: 'bottom', label: 'Bottom panel', short: 'Bottom', code: 'BP', group: 'carcass', plane: 'horizontal' },
  { id: 'rearPanel', label: 'Rear panel', short: 'Rear panel', code: 'RP', group: 'carcass', plane: 'frontal' },
  { id: 'back', label: 'Back panel', short: 'Back', code: 'BK', group: 'carcass', plane: 'frontal' },
  { id: 'divider', label: 'Divider', short: 'Divider', code: 'DV', group: 'interior', plane: 'side' },
  { id: 'fixedShelf', label: 'Fixed shelf', short: 'Fixed shelf', code: 'FS', group: 'interior', plane: 'horizontal' },
  { id: 'adjustableShelf', label: 'Adjustable shelf', short: 'Adj. shelf', code: 'AS', group: 'interior', plane: 'horizontal' },
  { id: 'topFrontRailH', label: 'Top front traverse · horizontal', short: 'Top front H', code: 'TFH', group: 'traverse', plane: 'horizontal', zone: 'front' },
  { id: 'topFrontRailV', label: 'Top front traverse · vertical', short: 'Top front V', code: 'TFV', group: 'traverse', plane: 'frontal', zone: 'top' },
  { id: 'topRearRailH', label: 'Top rear traverse · horizontal', short: 'Top rear H', code: 'TRH', group: 'traverse', plane: 'horizontal', zone: 'rear' },
  { id: 'topRearRailV', label: 'Top rear traverse · vertical', short: 'Top rear V', code: 'TRV', group: 'traverse', plane: 'frontal', zone: 'top' },
  { id: 'bottomFrontRailH', label: 'Bottom front traverse · horizontal', short: 'Bottom front H', code: 'BFH', group: 'traverse', plane: 'horizontal', zone: 'front' },
  { id: 'bottomFrontRailV', label: 'Bottom front traverse · vertical', short: 'Bottom front V', code: 'BFV', group: 'traverse', plane: 'frontal', zone: 'bottom' },
  { id: 'bottomRearRailH', label: 'Bottom rear traverse · horizontal', short: 'Bottom rear H', code: 'BRH', group: 'traverse', plane: 'horizontal', zone: 'rear' },
  { id: 'bottomRearRailV', label: 'Bottom rear traverse · vertical', short: 'Bottom rear V', code: 'BRV', group: 'traverse', plane: 'frontal', zone: 'bottom' },
  { id: 'frontPlinth', label: 'Front plinth', short: 'Front plinth', code: 'FPL', group: 'plinth', plane: 'frontal', zone: 'bottom' },
  { id: 'rearPlinth', label: 'Rear plinth', short: 'Rear plinth', code: 'RPL', group: 'plinth', plane: 'frontal', zone: 'bottom' },
  // Duvardaki kolonu / kirişi dönen paneller: gövde yüzüne "Column … / Beam …" görevi verilince o yüzün paneli bu tipi alır.
  { id: 'columnSide', label: 'Column side panel', short: 'Column side', code: 'CS', group: 'boxing', plane: 'side' },
  { id: 'columnFront', label: 'Column front panel', short: 'Column front', code: 'CF', group: 'boxing', plane: 'frontal' },
  { id: 'beamFront', label: 'Beam front panel', short: 'Beam front', code: 'BF', group: 'boxing', plane: 'frontal' },
  { id: 'beamHoriz', label: 'Beam horizontal panel', short: 'Beam horizontal', code: 'BH', group: 'boxing', plane: 'horizontal' },
  // Köşe dolapları: kör köşede öndeki sabit "kör kapak" + yanındaki ekstra parça (dolgu) ve onun arkasındaki iç parça; köşe dolabında iki
  // arkalığın birleştiği arka köşe dikmesi. Konumdan otomatik seçilmezler (zone 'pick'): yerleştirirken rol olarak seçilir / hızlı gövde verir.
  { id: 'blindDoor', label: 'Blind door', short: 'Blind door', code: 'BD', group: 'corner', plane: 'frontal', zone: 'pick' },
  { id: 'filler', label: 'Extra piece', short: 'Extra piece', code: 'EX', group: 'corner', plane: 'frontal', zone: 'pick' },
  { id: 'fillerInner', label: 'Inner extra piece', short: 'Inner extra', code: 'EXI', group: 'corner', plane: 'frontal', zone: 'pick' },
  { id: 'cornerPost', label: 'Corner post', short: 'Corner post', code: 'CP', group: 'corner', plane: 'frontal', zone: 'pick' },
  // Çekmece kasası (Accessories › Drawer box): kasanın parçaları. Dolap yüzeylerinde sunulmazlar; kasayı kuran servis verir (DrawerService).
  { id: 'drawerLeft', label: 'Drawer left side', short: 'Drawer left', code: 'DL', group: 'drawer', plane: 'side', zone: 'pick' },
  { id: 'drawerRight', label: 'Drawer right side', short: 'Drawer right', code: 'DR', group: 'drawer', plane: 'side', zone: 'pick' },
  { id: 'drawerFront', label: 'Drawer front', short: 'Drawer front', code: 'DF', group: 'drawer', plane: 'frontal', zone: 'pick' },
  { id: 'drawerBack', label: 'Drawer back', short: 'Drawer back', code: 'DB', group: 'drawer', plane: 'frontal', zone: 'pick' },
  { id: 'drawerBottom', label: 'Drawer bottom', short: 'Drawer bottom', code: 'DBT', group: 'drawer', plane: 'horizontal', zone: 'pick' },
  // Temsili kapak (kasanın önünde; dolaba yerleşince yerini dolabın kapağı alacak).
  { id: 'drawerDoor', label: 'Drawer door', short: 'Drawer door', code: 'DDR', group: 'drawer', plane: 'frontal', zone: 'pick' },
  // İç çekmece bölmesi (Assembly › Inner drawers): menteşeli kapağın arkasındaki çekmecelerin dikmesi, kapaması ve ilave kabini. Dolap
  // yüzeylerinde sunulmazlar; bölmeyi kuran servis verir (DrawerService.placeDrawerBay).
  { id: 'bayUpright', label: 'Inner upright', short: 'Inner upright', code: 'IU', group: 'bay', plane: 'side', zone: 'pick' },
  { id: 'bayFiller', label: 'Filler', short: 'Filler', code: 'FL', group: 'bay', plane: 'frontal', zone: 'pick' },
  { id: 'bayFillerReturn', label: 'Filler return', short: 'Filler return', code: 'FLR', group: 'bay', plane: 'side', zone: 'pick' },
  { id: 'bayCabSide', label: 'Inner cabinet side', short: 'Inner cab. side', code: 'ICS', group: 'bay', plane: 'side', zone: 'pick' },
  { id: 'bayCabTop', label: 'Inner cabinet top', short: 'Inner cab. top', code: 'ICT', group: 'bay', plane: 'horizontal', zone: 'pick' },
  { id: 'bayCabBottom', label: 'Inner cabinet bottom', short: 'Inner cab. bottom', code: 'ICB', group: 'bay', plane: 'horizontal', zone: 'pick' },
  { id: 'bayCabRailH', label: 'Inner cabinet traverse · horizontal', short: 'Inner cab. traverse H', code: 'ICH', group: 'bay', plane: 'horizontal', zone: 'pick' },
  { id: 'bayCabRailV', label: 'Inner cabinet traverse · vertical', short: 'Inner cab. traverse V', code: 'ICV', group: 'bay', plane: 'frontal', zone: 'pick' },
  { id: 'free', label: 'Free panel', short: 'Free', code: 'FR', group: 'free', plane: 'any' },
];
const TYPE_BY_ID = new Map<string, PanelTypeDef>(PANEL_TYPES.map(t => [t.id, t]));
/** Kopyanın (ya da yerleşik tipin kendisinin) yerleşik tipi. */
export const baseTypeOf = (id: PanelTypeId): BasePanelTypeId => id.split('~')[0] as BasePanelTypeId;
export const isTypeCopy = (id: PanelTypeId | 'door' | null | undefined): boolean => !!id && id.includes('~');
export const panelTypeCopies = (cfg: PanelTypeConfig = useAppStore.getState().panelTypeConfig): PanelTypeCopy[] => cfg.copies ?? [];
/** Yerleşik tipin kopyaları (oluşturulma sırasıyla). */
export const copiesOf = (base: BasePanelTypeId, cfg?: PanelTypeConfig): PanelTypeCopy[] => panelTypeCopies(cfg).filter(c => c.base === base);
/** Tip tanımı. Kopya: tabanının tanımı + kendi adı (kod = taban kodu + sıra: FS2). Silinmiş kopya → undefined. */
export function panelTypeDef(id: PanelTypeId | null | undefined, cfg?: PanelTypeConfig): PanelTypeDef | undefined {
  if (!id) return undefined;
  const own = TYPE_BY_ID.get(id); if (own) return own;
  const list = panelTypeCopies(cfg), copy = list.find(c => c.id === id), base = copy ? TYPE_BY_ID.get(copy.base) : undefined;
  if (!copy || !base) return undefined;
  return { ...base, id, base: copy.base, label: copy.name, short: copy.name, code: `${base.code}${list.filter(c => c.base === copy.base).indexOf(copy) + 2}` };
}
/** Kayıtlı tip hâlâ var mı (silinmiş kopya → undefined: panel tabanına / konumuna döner). */
export const liveType = (id: PanelTypeId | null | undefined, cfg?: PanelTypeConfig): PanelTypeId | undefined => (id && panelTypeDef(id, cfg) ? id : undefined);
/** Bütün tipler: her yerleşik tipin hemen ardından kopyaları. */
export const allPanelTypes = (cfg?: PanelTypeConfig): PanelTypeDef[] =>
  PANEL_TYPES.flatMap(t => [t, ...copiesOf(t.id as BasePanelTypeId, cfg).map(c => panelTypeDef(c.id, cfg)!)]);
export const panelTypeLabel = (id: PanelTypeId | null | undefined): string => panelTypeDef(id)?.label ?? 'Panel';
export const panelTypeShort = (id: PanelTypeId | null | undefined): string => panelTypeDef(id)?.short ?? 'Panel';
export const panelTypeCode = (id: PanelTypeId | null | undefined): string => panelTypeDef(id)?.code ?? '';

export const EDGE_LABEL: Record<PanelEdgeDir, string> = { front: 'Front', rear: 'Rear', top: 'Top', bottom: 'Bottom', left: 'Left', right: 'Right' };
/** KENAR ANAHTARI (arayüz: kenar tablosu, temsili dolap): ana kenar = rolün kendisi · çentik kenarı = `<rol>@n`. */
export const edgeKeyOf = (r: { role: PanelEdgeDir; notch?: boolean }): string => (r.notch ? `${r.role}@n` : r.role);
export const edgeKeyRole = (k: string): PanelEdgeDir => k.split('@')[0] as PanelEdgeDir;
export const isNotchKey = (k: string): boolean => k.endsWith('@n');
export const edgeKeyLabel = (k: string): string => `${EDGE_LABEL[edgeKeyRole(k)]}${isNotchKey(k) ? ' · notch' : ''}`;
/** Bağlayıcı işaretlerinin rengi (kural ekranı + panel önizlemesi): sakin çelik mavisi. */
export const CONN_INK = '#4a6679';
/** Düzlem → kenar rolleri, şema sırasıyla: [üst kenar, alt kenar, sol kenar, sağ kenar] (tipin doğal bakışında). */
export const PLANE_EDGES: Record<Exclude<PanelPlane, 'any'>, [PanelEdgeDir, PanelEdgeDir, PanelEdgeDir, PanelEdgeDir]> = {
  side: ['top', 'bottom', 'rear', 'front'],          // yandan bakış: ön sağda
  horizontal: ['rear', 'front', 'left', 'right'],    // üstten bakış: ön aşağıda
  frontal: ['top', 'bottom', 'left', 'right'],       // önden bakış
};
/** Kenarın uçları [başlangıç, bitiş]: dizilim mesafeleri bu uçlardan ölçülür (derinlikte önden, genişlikte soldan, yükseklikte alttan). */
export const EDGE_ENDS: Record<Exclude<PanelPlane, 'any'>, Partial<Record<PanelEdgeDir, [PanelEdgeDir, PanelEdgeDir]>>> = {
  side: { top: ['front', 'rear'], bottom: ['front', 'rear'], front: ['bottom', 'top'], rear: ['bottom', 'top'] },
  horizontal: { front: ['left', 'right'], rear: ['left', 'right'], left: ['front', 'rear'], right: ['front', 'rear'] },
  frontal: { top: ['left', 'right'], bottom: ['left', 'right'], left: ['bottom', 'top'], right: ['bottom', 'top'] },
};

// ───────── Yüzeyler: izinli tipler + varsayılan ─────────
export const PANEL_SURFACES: Array<{ key: PanelSurface; label: string; plane: Exclude<PanelPlane, 'any'>; tool?: boolean }> = [
  { key: 'left', label: 'Left face', plane: 'side' }, { key: 'right', label: 'Right face', plane: 'side' },
  { key: 'top', label: 'Top face', plane: 'horizontal' }, { key: 'bottom', label: 'Bottom face', plane: 'horizontal' },
  { key: 'front', label: 'Front face', plane: 'frontal' }, { key: 'rear', label: 'Rear face', plane: 'frontal' },
  { key: 'columnSide', label: 'Column side', plane: 'side' }, { key: 'columnFront', label: 'Column front', plane: 'frontal' },
  { key: 'beamFront', label: 'Beam front', plane: 'frontal' }, { key: 'beamHoriz', label: 'Beam horizontal', plane: 'horizontal' },
  { key: 'shelf', label: 'Shelf tool', plane: 'horizontal', tool: true }, { key: 'divider', label: 'Divider tool', plane: 'side', tool: true },
  { key: 'back', label: 'Back tool', plane: 'frontal', tool: true },
];
const SURFACE_PLANE = Object.fromEntries(PANEL_SURFACES.map(s => [s.key, s.plane])) as Record<PanelSurface, Exclude<PanelPlane, 'any'>>;
export const surfaceLabel = (s: PanelSurface): string => PANEL_SURFACES.find(x => x.key === s)?.label ?? s;
const DEFAULT_SURFACES: Record<PanelSurface, PanelSurfaceRule> = {
  left: { allowed: ['leftSide', 'free'], def: 'leftSide' },
  right: { allowed: ['rightSide', 'free'], def: 'rightSide' },
  top: { allowed: ['top', 'topFrontRailH', 'topRearRailH', 'free'], def: 'top' },
  bottom: { allowed: ['bottom', 'bottomFrontRailH', 'bottomRearRailH', 'free'], def: 'bottom' },
  front: { allowed: ['frontPlinth', 'topFrontRailV', 'bottomFrontRailV', 'blindDoor', 'filler', 'fillerInner', 'free'], def: 'frontPlinth' },
  rear: { allowed: ['rearPanel', 'rearPlinth', 'topRearRailV', 'bottomRearRailV', 'cornerPost', 'free'], def: 'rearPanel' },
  columnSide: { allowed: ['columnSide', 'free'], def: 'columnSide' },
  columnFront: { allowed: ['columnFront', 'free'], def: 'columnFront' },
  beamFront: { allowed: ['beamFront', 'free'], def: 'beamFront' },
  beamHoriz: { allowed: ['beamHoriz', 'free'], def: 'beamHoriz' },
  shelf: { allowed: ['fixedShelf', 'adjustableShelf'], def: 'fixedShelf' },
  divider: { allowed: ['divider'], def: 'divider' },
  back: { allowed: ['back'], def: 'back' },
};
/** Yüzeye KONABİLECEK tipler (arayüzde açılıp kapatılan çipler): düzlemi uyanlar + serbest. */
export const candidateTypesFor = (surface: PanelSurface): PanelTypeId[] =>
  PANEL_TYPES.filter(t => (t.plane === SURFACE_PLANE[surface] && t.group !== 'drawer' && t.group !== 'bay') || t.id === 'free').map(t => t.id);
/** Yüzey kuralı: kayıt yoksa / bozuksa varsayılan; varsayılan tip her zaman izinli listede. Kayıt YERLEŞİK tipleri tutar; KOPYALAR tabanlarını
 *  izler — tabanı sunulan her yüzeyde, tabanının hemen ardından sunulur (yerleştirme şeridi + panel satırı listeleri buradan). Varsayılan kopya olabilir. */
export function surfaceRuleOf(surface: PanelSurface, cfg: PanelTypeConfig = useAppStore.getState().panelTypeConfig): PanelSurfaceRule {
  const stored = cfg.surfaces?.[surface];
  const cand = new Set(candidateTypesFor(surface));
  const bases = (stored?.allowed ?? []).filter(t => cand.has(t)), rule = bases.length ? { allowed: bases, def: stored!.def } : DEFAULT_SURFACES[surface];
  const allowed = rule.allowed.flatMap(t => [t, ...copiesOf(t as BasePanelTypeId, cfg).map(c => c.id)]);
  return { allowed, def: allowed.includes(rule.def) ? rule.def : allowed[0] };
}

// ═════════════════════════════════════════════════ 2. OTOMATİK TİP ═════════════════════════════════════════════════
const bodyBoxOf = (body: Shape): THREE.Box3 | null => localBboxOf(body.geometry);
/** Gövde-yerel yön → rol: o yöne bakan gövde yüzünün rolü (elle verilmiş roller dahil); yüz yoksa ön yöne göre normalden.
 *  `at` (gövde-yerel nokta: kenarın ortası, panelin merkezi) verilirse o yöne bakan yüzlerden noktanın ÖNÜNDEKİ yüz seçilir — düzlemi
 *  noktanın ilerisinde (ya da üstünde) ve sınırları noktanın izdüşümünü kapsayan, en yakın olan. L / çentikli gövdede aynı yöne bakan iki yüzün
 *  rolü farklı olabilir (köşe dolabında büyük +Z yüzü "left", çentik yüzü "front"): EN BÜYÜK yüzü almak çentiğe bakan kenara yanlış rol
 *  veriyordu (sağ panelin ön kenarı "left" → bant gelmedi). `at` yoksa eski davranış: en büyük yüz. */
function roleOfDir(body: Shape, d: Vec3, st: St = useAppStore.getState(), at?: Vec3 | null): PanelEdgeDir {
  let best: { role: PanelEdgeDir; score: number } | null = null;
  const bent = bodyCurvedFaces(body, st).filter(f => f.overridden);   // eğri yüz yalnız rolü elle verilmişse sayılır
  for (const f of bent.length ? [...bodyFaces(body, st), ...bent] : bodyFaces(body, st)) {
    if (vdot(f.normal, d) <= 0.9) continue;
    let score = -f.area;
    if (at) {
      const along = vdot([f.center[0] - at[0], f.center[1] - at[1], f.center[2] - at[2]], d);
      let outside = 0;
      for (let a = 0; a < 3; a++) if (Math.abs(d[a]) < 0.5) outside += Math.max(0, f.bounds.min[a] - at[a] - 1, at[a] - f.bounds.max[a] - 1);
      // Noktanın gerisinde kalan yüz (düzlemi 2 mm'den fazla arkada) en sona; sonra izdüşümün yüze uzaklığı, sonra düzleme uzaklık.
      score = (along < -2 ? 1e6 : 0) + outside * 4 + Math.max(0, along) - f.area * 1e-9;
    }
    if (!best || score < best.score) best = { role: f.role, score };
  }
  return best?.role ?? roleOfNormal({ x: d[0], y: d[1], z: d[2] }, bodyFrontAxis(body, st).facing);
}
const boxCenterV = (b: THREE.Box3): Vec3 => [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2];
/** Panelin yüzeyi: iç panelde araç (raf / dikme / arkalık), gövde panelinde üstünde durduğu gövde yüzünün özel görevi (kolon / kiriş),
 *  yoksa yön rolü. Kapak / baza seti → null. */
function surfaceOfVf(vf: VirtualFace, st: St = useAppStore.getState()): PanelSurface | null {
  if (vf.doorGroupId || vf.plinthId) return null;
  if (vf.backGroupId) return 'back';
  if (vf.groupId) return st.panelGroups.find(g => g.id === vf.groupId)?.kind === 'divider' ? 'divider' : 'shelf';
  const body = shapeById(vf.shapeId, st.shapes); if (!body) return null;
  // Eğri (bombe) panel: üstünde durduğu eğri yüze elle rol verilmişse o.
  if (vf.curved) {
    const on = bodyCurvedFaces(body, st).find(f => f.overridden && vdot(f.normal, vf.normal) > 0.8 && [0, 1, 2].every(a => vf.center[a] >= f.bounds.min[a] - 20 && vf.center[a] <= f.bounds.max[a] + 20));
    if (on) return on.kind ?? on.role;
  }
  // VF'nin düzlemindeki gövde yüzü (üst üste panelde `stackDepth` kadar içeride); yoksa normalden.
  let best: { role: PanelSurface; d: number } | null = null;
  for (const f of bodyFaces(body, st)) {
    if (vdot(f.normal, vf.normal) < 0.95) continue;
    const d = Math.abs(vdot([vf.center[0] - f.center[0], vf.center[1] - f.center[1], vf.center[2] - f.center[2]], f.normal) + (vf.stackDepth ?? 0));
    // Aynı düzlemde birden çok yüz (kolonun önü + asıl arka yüz hizalıysa): panelin merkezini kapsayan kazanır.
    const inside = [0, 1, 2].every(a => Math.abs(f.normal[a]) > 0.5 || (vf.center[a] >= f.bounds.min[a] - 2 && vf.center[a] <= f.bounds.max[a] + 2));
    const score = d + (inside ? 0 : 1);
    if (!best || score < best.d - 0.5) best = { role: f.kind ?? f.role, d: score };
  }
  return best && best.d < 3 ? best.role : roleOfDir(body, vf.normal, st, vf.center);
}
const boxOfPoints = (pts: Vec3[]): THREE.Box3 | null => (pts.length ? new THREE.Box3().setFromPoints(pts.map(p => new THREE.Vector3(...p))) : null);
/** Yüzeydeki yer: yüzeyin yarısından fazlasını kaplıyorsa 'full'; değilse hangi yarıda olduğu. Sol / sağ yüzde hep 'full'. */
function zoneOfVf(vf: VirtualFace, surface: PanelSurface, st: St = useAppStore.getState()): PanelZone {
  const body = shapeById(vf.shapeId, st.shapes); if (!body) return 'full';
  const bb = bodyBoxOf(body), panel = vf.hasPanel ? panelOfVf(vf.id, st.shapes) : undefined;
  const pb = (panel?.geometry ? localBboxOf(panel.geometry) : null) ?? boxOfPoints(vf.vertices);
  if (!bb || !pb) return 'full';
  const along = (axis: number, sign: number, hi: PanelZone, lo: PanelZone): PanelZone => {
    const b0 = bb.min.getComponent(axis), b1 = bb.max.getComponent(axis), p0 = pb.min.getComponent(axis), p1 = pb.max.getComponent(axis);
    if (b1 - b0 < 1e-6 || (p1 - p0) / (b1 - b0) >= 0.5) return 'full';
    return sign * ((p0 + p1) / 2 - (b0 + b1) / 2) >= 0 ? hi : lo;
  };
  if (surface === 'top' || surface === 'bottom') {
    const f = bodyFrontAxis(body, st).facing as string;
    return along(f[0] === 'x' ? 0 : 2, f[1] === '-' ? -1 : 1, 'front', 'rear');
  }
  if (surface === 'front' || surface === 'rear') return along(1, 1, 'top', 'bottom');
  return 'full';
}
const fitsZone = (t: PanelTypeDef, zone: PanelZone) => (t.zone ? t.zone === zone : (t.base ?? t.id) !== 'free' && zone === 'full');
/** İzinli tipler arasında (varsayılan önce) bölgeye uyan ilk tip; hiçbiri uymuyorsa serbest (izinliyse) ya da varsayılan. */
function pickTypeForZone(rule: PanelSurfaceRule, zone: PanelZone): PanelTypeId {
  for (const id of [rule.def, ...rule.allowed.filter(t => t !== rule.def)]) { const t = panelTypeDef(id); if (t && fitsZone(t, zone)) return id; }
  return rule.allowed.includes('free') ? 'free' : rule.def;
}
/** Hızlı gövde parçası → tip (kayıt yatay mı dikey mi: VF normalinden). */
function quickBodyType(vf: VirtualFace): PanelTypeId | null {
  const key = String(vf.quickBody).split('#')[0], flat = Math.abs(vf.normal[1]) > 0.7;
  switch (key) {
    case 'top': return 'top'; case 'bottom': return 'bottom'; case 'left': return 'leftSide'; case 'right': return 'rightSide';
    case 'plinth': return 'frontPlinth'; case 'rearPlinth': return 'rearPlinth'; case 'cornerPost': return 'cornerPost';
    case 'topFront': return flat ? 'topFrontRailH' : 'topFrontRailV'; case 'topRear': return flat ? 'topRearRailH' : 'topRearRailV';
    case 'bottomFront': return flat ? 'bottomFrontRailH' : 'bottomFrontRailV'; case 'bottomRear': return flat ? 'bottomRearRailH' : 'bottomRearRailV';
    default: return null;
  }
}
/** ÇEKMECE KASASI parçası → rol: yan / ön / arka VF'deki işaretten, taban kasanın arkalık grubundan (BackGroup.drawerBottom). */
// Sink kasanın parçaları da aynı rolleri taşır: arka iki parça = arka · kertik yanları = yan · kertik önü = arka · U taban = taban.
const DRAWER_PART_TYPE = {
  left: 'drawerLeft', right: 'drawerRight', front: 'drawerFront', back: 'drawerBack', door: 'drawerDoor',
  backL: 'drawerBack', backR: 'drawerBack', notchL: 'drawerLeft', notchR: 'drawerRight', notchF: 'drawerBack', bottom: 'drawerBottom',
} as const;
function drawerTypeOf(vf: VirtualFace, st: St): PanelTypeId | null {
  if (vf.drawerPart) return DRAWER_PART_TYPE[vf.drawerPart];
  return vf.backGroupId && st.backGroups.some(g => g.id === vf.backGroupId && g.drawerBottom) ? 'drawerBottom' : null;
}
/** KERTİK PANELİ → rol: yatay yüz = kiriş yatayı · cepheye paralel düşey yüz = kolon / kiriş önü · öteki düşey yüz = kolon yanı. */
function notchTypeOf(vf: VirtualFace, st: St): PanelTypeId | null {
  if (!vf.notch) return null;
  if (Math.abs(vf.normal[1]) > 0.7) return 'beamHoriz';
  const body = st.shapes.find(s => s.id === vf.shapeId), front = (body?.parameters?.faceRoles as { frontAxis?: string } | undefined)?.frontAxis ?? 'z+';
  if (Math.abs(vf.normal[front[0] === 'x' ? 0 : 2]) < 0.7) return 'columnSide';
  return notchVoidKind(body?.parameters, vf.notch.id) === 'beam' ? 'beamFront' : 'columnFront';
}
const notchVoidKind = (p: Record<string, unknown> | undefined, id: string): string | undefined =>
  (p?.notch as { voids?: Array<{ id: string; kind: string }> } | undefined)?.voids?.find(v => v.id === id)?.kind;
/** KONUMDAN otomatik tip (elle seçim yok sayılır). Yerleşmemiş (önizleme) VF'de de çalışır. */
function autoPanelType(vf: VirtualFace, st: St = useAppStore.getState()): PanelTypeId | null {
  const drawer = drawerTypeOf(vf, st); if (drawer) return drawer;
  const notch = notchTypeOf(vf, st); if (notch) return notch;
  const surface = surfaceOfVf(vf, st); if (!surface) return null;
  // Yüze elle kolon / kiriş görevi verilmişse o kazanır (hızlı gövde parçasında da).
  if (vf.quickBody && !isFaceKind(surface)) { const q = quickBodyType(vf); if (q) return q; }
  const rule = surfaceRuleOf(surface, st.panelTypeConfig);
  if (vf.groupId || vf.backGroupId) return rule.def;
  return pickTypeForZone(rule, zoneOfVf(vf, surface, st));
}
const groupOfVf = (vf: VirtualFace, st: St): PanelGroup | undefined => (vf.groupId ? st.panelGroups.find(g => g.id === vf.groupId) : undefined);
/** Panelin tipi: elle seçim → grubun tipi → otomatik. Bağlayıcıların gerçek panellere işlenmesi (sonraki adım) bunu okur. */
export function panelTypeOf(vf: VirtualFace | undefined | null, st: St = useAppStore.getState()): PanelTypeId | null {
  if (!vf) return null;
  return liveType(vf.panelType, st.panelTypeConfig) ?? liveType(groupOfVf(vf, st)?.panelType, st.panelTypeConfig) ?? autoPanelType(vf, st);
}
export interface PanelTypeChoice { surface: PanelSurface; current: PanelTypeId; auto: PanelTypeId; manual: boolean; options: PanelTypeId[] }
/** Satırdaki tip seçimi: yalnız o yüzeyin izinli tipleri (geçerli tip listede yoksa başa eklenir). */
export function panelTypeChoice(vf: VirtualFace, st: St = useAppStore.getState()): PanelTypeChoice | null {
  const surface = surfaceOfVf(vf, st); if (!surface) return null;
  const auto = liveType(groupOfVf(vf, st)?.panelType, st.panelTypeConfig) ?? autoPanelType(vf, st); if (!auto) return null;
  const current = liveType(vf.panelType, st.panelTypeConfig) ?? auto;
  // Çekmece kasası parçası: yalnız kendi rolü + kopyaları + serbest (dolap rolleri sunulmaz).
  if (drawerTypeOf(vf, st)) {
    const own = [auto, ...copiesOf(baseTypeOf(auto), st.panelTypeConfig).map(c => c.id)], free: PanelTypeId[] = ['free', ...copiesOf('free', st.panelTypeConfig).map(c => c.id)];
    return { surface, current, auto, manual: current !== auto, options: [...new Set([current, ...own, ...free])] };
  }
  const allowed = surfaceRuleOf(surface, st.panelTypeConfig).allowed;
  // Hızlı gövde parçasında (yüzey varsayılanından farklı tip: kayıt, baza …) o tipin kopyaları da sunulur.
  const kin = [current, auto].flatMap(t => copiesOf(baseTypeOf(t), st.panelTypeConfig).map(c => c.id));
  const options = [...new Set([...(allowed.includes(current) ? [] : [current]), ...(allowed.includes(auto) ? [] : [auto]), ...allowed, ...kin])];
  return { surface, current, auto, manual: current !== auto, options };
}
/* PANEL ADI = ROL. Elle ad yazılmamışsa panel, tipinin (rolünün) adını taşır ve tip değişince ad da değişir. Boş ad ile eski otomatik adlar
   ("Panel", hızlı gövdenin "Top" · "Left 2" · "Plinth" …) elle yazılmış SAYILMAZ. */
let _genericNames: Set<string> | null = null;
const genericNames = (): Set<string> =>
  (_genericNames ??= new Set([...Object.values(QUICK_PANEL_NAME), ...Object.values(QUICK_RAIL_NAME), 'Plinth', 'Rear plinth', 'Corner post'].map(n => n.toLowerCase())));
/** Panele ELLE yazılmış ad (yoksa boş). */
export function customPanelName(vf: Pick<VirtualFace, 'description' | 'quickBody'>): string {
  const d = (vf.description ?? '').trim();
  if (!d || d.toLowerCase() === 'panel') return '';
  return vf.quickBody && genericNames().has(d.replace(/ \d+$/, '').toLowerCase()) ? '' : d;
}
/** Panelin görünen adı: elle ad → raf / dikme üyesinde grubun adı → rolün adı. Tipsiz satırda (kapak, arkalık parçası, baza seti) kayıtlı ad. */
export function panelNameOf(vf: VirtualFace | undefined | null, st: St = useAppStore.getState()): string {
  if (!vf) return 'Panel';
  const group = groupOfVf(vf, st);
  if (group) return groupName(group);
  if (vf.doorGroupId || vf.backGroupId || vf.plinthId) return vf.description?.trim() || 'Panel';
  return customPanelName(vf) || panelTypeLabel(panelTypeOf(vf, st));
}
/** Yerleştirme şeridinde seçilen tip → VF'ye yazılacak değer: o yüzeyde sunulmuyorsa ya da otomatiğe eşitse yazılmaz (panel konumunu izler). */
export function placementTypeFor(vf: VirtualFace, picked: PanelTypeId | null, st: St = useAppStore.getState()): PanelTypeId | undefined {
  const c = picked ? panelTypeChoice({ ...vf, panelType: undefined }, st) : null;
  return c && picked && c.options.includes(picked) && picked !== c.auto ? picked : undefined;
}
/** Elle tip: otomatiğe eşitse kayıt silinir (panel konumunu izlemeye devam eder). */
export function setVfPanelType(vfId: string, type: PanelTypeId | null): void {
  const st = useAppStore.getState(), vf = st.virtualFaces.find(f => f.id === vfId); if (!vf) return;
  const auto = liveType(groupOfVf(vf, st)?.panelType, st.panelTypeConfig) ?? autoPanelType({ ...vf, panelType: undefined }, st);
  st.updateVirtualFace(vfId, { panelType: type && type !== auto ? type : undefined });
  refreshConnectorBodies(vf.shapeId);
}
/** Raf / dikme grubunun tipi: tüm üyeler (üyede elle seçim varsa o kalır). */
export function setGroupPanelType(groupId: string, type: PanelTypeId | null): void {
  useAppStore.setState(s => ({ panelGroups: s.panelGroups.map(g => (g.id === groupId ? { ...g, panelType: type ?? undefined } : g)) }));
  const g = useAppStore.getState().panelGroups.find(x => x.id === groupId);
  // Adı role bağlı grupta üyelerin kayıtlı adı da yeni rolün adına döner.
  if (g) renameMemberVfs(g.memberVfIds, groupName(g));
  refreshConnectorBodies(g?.shapeId);
}

// ═════════════════════════════════════════════════ 3. KENAR ROLLERİ ═════════════════════════════════════════════════
export interface PanelEdgeInfo { role: PanelEdgeDir; dir: Vec3; length: number }
export interface PanelOrientation {
  plane: Exclude<PanelPlane, 'any'>; thickness: number;
  /** Geniş yüzlerin baktığı roller (kalınlık ekseninin + ve − ucu). */
  faces: [PanelEdgeDir, PanelEdgeDir];
  /** Dört kenar (panelin kendi çerçevesindeki kutunun kenarları); `dir` kenarın gövde-yerel dış yönü, `length` kenarın boyu. */
  edges: PanelEdgeInfo[];
}
const PLANE_OF_ROLE: Record<PanelEdgeDir, Exclude<PanelPlane, 'any'>> = { left: 'side', right: 'side', top: 'horizontal', bottom: 'horizontal', front: 'frontal', rear: 'frontal' };
/** PANELİN YÖNÜ: kalınlık ekseni ve her kenarın rolü — panelin kendi çerçevesinde (dönmüş / eğik panelde de) gövde yüz rollerinden. */
export function panelOrientation(panel: Shape | undefined | null, st: St = useAppStore.getState()): PanelOrientation | null {
  panel = flatPanelOf(panel, st);   // bükülmüş düz panel: yönü ve kenar rolleri düz halindeki gibi
  if (!panel?.geometry || panel.parameters?.curved) return null;
  const body = shapeById(panel.parameters?.parentShapeId, st.shapes); if (!body) return null;
  const fr = panelFrameOf(panel), ax = fr ? geoAxes(fr.geo) : null; if (!fr || !ax) return null;
  const toBody = fr.inv.clone().invert();
  const dirOf = (i: number, sign: number): Vec3 => { const v = new THREE.Vector3().setComponent(i, sign).applyQuaternion(toBody); return [v.x, v.y, v.z]; };
  const thin = ax.axes[0].i, inPlane = [0, 1, 2].filter(i => i !== thin);
  // Rol konuma bağlı (roleOfDir): panelin merkezi ve kenarlarının ortası gövde-yerel.
  const bb = localBboxOf(panel.geometry), c = bb ? boxCenterV(bb) : null;
  const at = (dir: Vec3, half: number): Vec3 | null => (c ? [c[0] + dir[0] * half, c[1] + dir[1] * half, c[2] + dir[2] * half] : null);
  const faces: [PanelEdgeDir, PanelEdgeDir] = [roleOfDir(body, dirOf(thin, 1), st, c), roleOfDir(body, dirOf(thin, -1), st, c)];
  const edges: PanelEdgeInfo[] = [];
  for (const i of inPlane) for (const sign of [1, -1]) {
    const dir = dirOf(i, sign), other = inPlane.find(k => k !== i)!;
    edges.push({ role: roleOfDir(body, dir, st, at(dir, ax.size.getComponent(i) / 2)), dir, length: round1(ax.size.getComponent(other)) });
  }
  return { plane: PLANE_OF_ROLE[faces[0]], thickness: round1(ax.size.getComponent(thin)), faces, edges };
}

// ═════════════════════════════════════════════════ 4. TİP KURALLARI (kenar → bağlayıcı grubu) ═════════════════════════════════════════════════
const typeRuleOf = (type: PanelTypeId, cfg: PanelTypeConfig = useAppStore.getState().panelTypeConfig): PanelTypeRule => cfg.rules?.[type] ?? { edges: {} };
/** Kenarın kuralları (grubu seçilmiş olanlar; kenar başına tek kural — depolama liste). */
const rulesIn = (edges: PanelTypeRule['edges'] | undefined, edge: PanelEdgeDir): EdgeConnectorRule[] => {
  const v = edges?.[edge] as EdgeConnectorRule[] | EdgeConnectorRule | undefined;
  return (Array.isArray(v) ? v : v ? [v] : []).filter(r => !!r?.group);
};
export const edgeRulesOf = (type: PanelTypeId, edge: PanelEdgeDir, cfg?: PanelTypeConfig): EdgeConnectorRule[] => rulesIn(typeRuleOf(type, cfg).edges, edge);
/** ÇENTİK kenarının KENDİ kaydı (yoksa undefined = ana kenarı izler; grupsuz kayıt = çentikte bağlayıcı yok). */
export const notchRuleOwn = (type: PanelTypeId, edge: PanelEdgeDir, cfg?: PanelTypeConfig): NotchEdgeRule | undefined => typeRuleOf(type, cfg).notch?.[edge];
/** Çentik kaydı → kural listesi (grupsuz = boş). */
const notchList = (n: NotchEdgeRule): EdgeConnectorRule[] => (n.group ? [{ group: n.group, ...(n.flipFace ? { flipFace: true } : {}) }] : []);
/** ÇENTİK kenarının geçerli kuralları: kendi kaydı, yoksa o roldeki ana kenarın kuralı. */
export const notchRulesOf = (type: PanelTypeId, edge: PanelEdgeDir, cfg?: PanelTypeConfig): EdgeConnectorRule[] => {
  const own = notchRuleOwn(type, edge, cfg);
  return own ? notchList(own) : edgeRulesOf(type, edge, cfg);
};
/** Tipin bağlayıcılı bütün kuralları (ana kenarlar + kendi kaydı olan çentikler). */
const groupedRules = (rule: PanelTypeRule | undefined): EdgeConnectorRule[] => (!rule ? [] : [
  ...(Object.keys(rule.edges ?? {}) as PanelEdgeDir[]).flatMap(e => rulesIn(rule.edges, e)), ...Object.values(rule.notch ?? {}).flatMap(n => (n ? notchList(n) : [])),
]);
const ruleHasGroup = (rule: PanelTypeRule | undefined): boolean => groupedRules(rule).length > 0;
/** Tipin kenarlarında geçen gruplar (panel satırında hangi set seçimlerinin sunulacağı). */
export const typeGroupsOf = (type: PanelTypeId | null | undefined, cfg?: PanelTypeConfig): ConnectorGroup[] => {
  const used = new Set(groupedRules(type ? typeRuleOf(type, cfg) : undefined).map(r => r.group!));
  return CONNECTOR_GROUPS.map(g => g.key).filter(g => used.has(g));
};

/* ───────── GRUPLAR + PANELİN SETİ ───────── */
export const CONNECTOR_GROUPS: Array<{ key: ConnectorGroup; label: string; sub: string }> = [
  { key: 'fixed', label: 'Fixed', sub: 'fixed joints — cam and bolt, dowel, screw' },
  { key: 'movable', label: 'Movable', sub: 'movable parts — adjustable-shelf supports' },
];
export const groupLabel = (g: ConnectorGroup): string => CONNECTOR_GROUPS.find(x => x.key === g)?.label ?? g;
export const setGroupOf = (s: Pick<ConnectorLayoutSet, 'group'>): ConnectorGroup => s.group ?? 'fixed';
export const setsOfGroup = (group: ConnectorGroup, sets: ConnectorLayoutSet[] = useAppStore.getState().connectorLayouts): ConnectorLayoutSet[] =>
  sets.filter(s => setGroupOf(s) === group);
/** Grubun varsayılan seti: işaretli olan, yoksa gruptaki ilk set. */
export const defaultSetOf = (group: ConnectorGroup, sets: ConnectorLayoutSet[] = useAppStore.getState().connectorLayouts): ConnectorLayoutSet | undefined => {
  const list = setsOfGroup(group, sets);
  return list.find(s => s.isDefault) ?? list[0];
};
/** GÖVDENİN bağlayıcısı (hızlı gövdede seçilen; gövdedeki bütün paneller için — sonradan atılan raf / dikme dahil): set kimliği · null = yok ·
 *  undefined = seçim yok (grubun varsayılanı). */
export const bodySetPick = (shapeId: string | null | undefined, group: ConnectorGroup, st: St = useAppStore.getState()): string | null | undefined =>
  (shapeById(shapeId, st.shapes)?.parameters?.quickBody as { connectorSets?: Partial<Record<ConnectorGroup, string | null>> } | undefined)?.connectorSets?.[group];
/** Panelin ELLE seçimi: panelin kendi kaydı → raf / dikme grubunun kaydı → gövdenin seçimi. undefined = seçim yok (varsayılan) · null = yok. */
export const panelSetPick = (vf: VirtualFace, group: ConnectorGroup, st: St = useAppStore.getState()): string | null | undefined => {
  if (vf.connectorSets?.[group] !== undefined) return vf.connectorSets[group];
  const g = groupOfVf(vf, st)?.connectorSets?.[group];
  return g !== undefined ? g : bodySetPick(vf.shapeId, group, st);
};
/** Panelin kendi seçimi OLMASAYDI alacağı set + nereden geldiği (seçicide "Body · …" / "Default · …"). */
export function inheritedSetOf(vf: VirtualFace, group: ConnectorGroup, st: St = useAppStore.getState()): { set: ConnectorLayoutSet | undefined; from: 'group' | 'body' | 'default'; none: boolean } {
  const g = groupOfVf(vf, st)?.connectorSets?.[group], b = bodySetPick(vf.shapeId, group, st);
  const pick = g !== undefined ? g : b, from = g !== undefined ? 'group' : b !== undefined ? 'body' : 'default';
  if (pick === null) return { set: undefined, from, none: true };
  return { set: (pick ? setsOfGroup(group, st.connectorLayouts).find(s => s.id === pick) : undefined) ?? defaultSetOf(group, st.connectorLayouts), from, none: false };
}
/** Gövdenin bağlayıcısı (yerleşmiş hızlı gövdenin kaydına yazılır, panel yeniden kurulmaz — yalnız bağlayıcılar yeniden kesilir). */
export function setBodyConnectorSet(shapeId: string, group: ConnectorGroup, id: string | null | undefined): void {
  const st = useAppStore.getState(), body = shapeById(shapeId, st.shapes), qb = body?.parameters?.quickBody as { connectorSets?: Partial<Record<ConnectorGroup, string | null>> } | undefined;
  if (!body || !qb) return;
  st.updateShape(shapeId, { parameters: { ...body.parameters, quickBody: { ...qb, connectorSets: withSet(qb.connectorSets, group, id) } } } as Partial<Shape>);
  refreshConnectorBodies(shapeId);
}
/* ───────── BAĞLAYICI SEÇİCİSİ (resimli liste) ───────── */
/** Setin bağlayıcıları (satır sırasıyla, tekrarsız). */
export function setConnectors(set: ConnectorLayoutSet, st: St = useAppStore.getState()): Connector[] {
  const out: Connector[] = [];
  for (const l of set.lines) { const c = l.connectorId ? st.connectors.find(x => x.id === l.connectorId) : undefined; if (c && !out.includes(c)) out.push(c); }
  return out;
}
/** Setin markası (listede başlık): bağlayıcılarının markası; karışıksa ilkinin · markasız = kullanıcının kendi seti. */
export const setBrandOf = (set: ConnectorLayoutSet, st: St = useAppStore.getState()): string | null => setConnectors(set, st).find(c => c.brand)?.brand ?? null;
/** Panelin o gruptaki seti: elle seçim → grubun varsayılanı. Elle "yok" seçilmişse undefined; seçilen set silinmişse / grubu değişmişse varsayılan. */
export function panelSetOf(vf: VirtualFace, group: ConnectorGroup, st: St = useAppStore.getState()): ConnectorLayoutSet | undefined {
  const pick = panelSetPick(vf, group, st);
  if (pick === null) return undefined;
  return (pick ? setsOfGroup(group, st.connectorLayouts).find(s => s.id === pick) : undefined) ?? defaultSetOf(group, st.connectorLayouts);
}
const withSet = (cur: Partial<Record<ConnectorGroup, string | null>> | undefined, group: ConnectorGroup, id: string | null | undefined) => {
  const next = { ...cur };
  if (id === undefined) delete next[group]; else next[group] = id;
  return Object.keys(next).length ? next : undefined;
};
/** Kenar kayıtlarından bir alanı siler (`keep` false dönen kenarlarda); boşalan kenar / kayıt tümden kalkar. */
const dropEdgeField = (cur: VirtualFace['connectorEdges'], field: 'set' | 'flip', drop: (edge: PanelEdgeDir) => boolean = () => true): VirtualFace['connectorEdges'] => {
  const next: NonNullable<VirtualFace['connectorEdges']> = {};
  for (const [edge, v] of Object.entries(cur ?? {}) as Array<[PanelEdgeDir, { set?: string | null; flip?: boolean }]>) {
    const o = { ...v }; if (drop(edge)) delete o[field];
    if (o.set !== undefined || o.flip !== undefined) next[edge] = o;
  }
  return Object.keys(next).length ? next : undefined;
};
/** Panelin seti (BÜTÜN kenarları): kimlik · null = bu panelde o grubun bağlayıcısı yok · undefined = seçim kalkar (grubun varsayılanı).
 *  O grubun kenarlarındaki kenar-özel set seçimleri silinir (panel genelindeki seçim hepsine uygulanır). */
export function setVfConnectorSet(vfId: string, group: ConnectorGroup, id: string | null | undefined): void {
  const st = useAppStore.getState(), vf = st.virtualFaces.find(f => f.id === vfId); if (!vf) return;
  const type = panelTypeOf(vf, st);
  st.updateVirtualFace(vfId, { connectorSets: withSet(vf.connectorSets, group, id),
    connectorEdges: dropEdgeField(vf.connectorEdges, 'set', e => !type || edgeRulesOf(type, e, st.panelTypeConfig)[0]?.group !== (group === 'fixed' ? 'movable' : 'fixed')) });
  refreshConnectorBodies(vf.shapeId);
}
/** Panelin TEK KENARI: set (kimlik · null = o kenarda yok) ve / veya delik yüzü; alan `undefined` verilirse o kenarın kaydı silinir (panelin
 *  genel seçimine döner). Verilmeyen alana dokunulmaz. */
export function setVfEdgeConnector(vfId: string, edge: PanelEdgeDir, patch: { set?: string | null; flip?: boolean }): void {
  const st = useAppStore.getState(), vf = st.virtualFaces.find(f => f.id === vfId); if (!vf) return;
  const cur = { ...vf.connectorEdges?.[edge] };
  for (const k of ['set', 'flip'] as const) if (k in patch) { if (patch[k] === undefined) delete cur[k]; else (cur as Record<string, unknown>)[k] = patch[k]; }
  const next = { ...vf.connectorEdges }; if (cur.set !== undefined || cur.flip !== undefined) next[edge] = cur; else delete next[edge];
  st.updateVirtualFace(vfId, { connectorEdges: Object.keys(next).length ? next : undefined });
  refreshConnectorBodies(vf.shapeId);
}
/** Panelin o KENARINDAKİ set: kenarın kendi seçimi → panelin seti (panelSetOf). Kenarda "yok" (null) → undefined; seçilen set silinmişse panelinki. */
export function panelEdgeSetOf(vf: VirtualFace, edge: PanelEdgeDir, group: ConnectorGroup, st: St = useAppStore.getState()): ConnectorLayoutSet | undefined {
  const pick = vf.connectorEdges?.[edge]?.set;
  if (pick === null) return undefined;
  return (pick ? setsOfGroup(group, st.connectorLayouts).find(s => s.id === pick) : undefined) ?? panelSetOf(vf, group, st);
}
/** Panelin o KENARINDAKİ delik yüzü: kenarın kendi seçimi → panelin / grubunun seçimi → tipin kenar ayarı. */
export const panelEdgeFlip = (vf: VirtualFace, edge: PanelEdgeDir, ruleFlip: boolean, st: St = useAppStore.getState()): boolean =>
  vf.connectorEdges?.[edge]?.flip ?? panelFlipPick(vf, st) ?? ruleFlip;
/* ───────── DELİK YÜZÜ (bağlayıcının yönü) ─────────
   Yüz delikleri (bağlayıcının "B face" işlemleri — ör. kam yuvası) dayanan panelin iki geniş yüzünden birine delinir. Tipin kenarı yüzü söyler
   (`flipFace`: false = varsayılan / görünmeyen yüz, bkz. hiddenFaceRole); panel kendi kaydıyla (`connectorFlip`) bütün kenarları için değiştirir. */
export interface HoleFaceOption { flip: boolean; label: string }
/** Tipin iki geniş yüzü, doğal sırayla (üst / alt · dış / iç · ön / arka) + her birinin `flipFace` karşılığı. */
export function holeFaceOptions(type: PanelTypeId, plane: Exclude<PanelPlane, 'any'>): [HoleFaceOption, HoleFaceOption] {
  if (TYPE_BY_ID.get(baseTypeOf(type))?.group === 'boxing') return [{ flip: true, label: 'Visible face' }, { flip: false, label: 'Hidden face' }];
  if (plane === 'horizontal') { const top = type === 'top' || type.startsWith('top'); return [{ flip: !top, label: 'Top face' }, { flip: top, label: 'Underside' }]; }
  if (plane === 'frontal') return [{ flip: true, label: 'Front face' }, { flip: false, label: 'Rear face' }];
  return [{ flip: false, label: 'Outer face' }, { flip: true, label: 'Inner face' }];
}
/** Yüz adının açıklaması (ipucu) — yalnız adın açıklama istediği yerde (dış / iç · görünmeyen / görünen); üst / alt ve ön / arka kendini anlatır. */
export function holeFaceHint(type: PanelTypeId, plane: Exclude<PanelPlane, 'any'>): string {
  if (TYPE_BY_ID.get(baseTypeOf(type))?.group === 'boxing') return 'Hidden face = the face that looks at the column / beam.';
  return plane === 'side' ? 'Outer face = the face that looks away from the middle of the cabinet (on a divider standing exactly in the middle: its left face).' : '';
}
/** Tipin bağlayıcılı kenarlarındaki yüz ayarı: hepsi aynıysa o değer · karışıksa null · bağlayıcılı kenar yoksa undefined. */
export function typeFlipOf(type: PanelTypeId | null | undefined, cfg?: PanelTypeConfig): boolean | null | undefined {
  const flips = groupedRules(type ? typeRuleOf(type, cfg) : undefined).map(r => !!r.flipFace);
  return !flips.length ? undefined : flips.every(f => f === flips[0]) ? flips[0] : null;
}
/** Panelin ELLE seçtiği delik yüzü: panelin kendi kaydı → raf / dikme grubunun kaydı; yoksa undefined (tipin kenar ayarı geçerli). */
export const panelFlipPick = (vf: VirtualFace, st: St = useAppStore.getState()): boolean | undefined =>
  (vf.connectorFlip !== undefined ? vf.connectorFlip : groupOfVf(vf, st)?.connectorFlip);
/** Panelin delik yüzü (BÜTÜN kenarları): true / false = bu panelin bütün bağlayıcılı kenarlarında o yüz · undefined = kayıt silinir (tipin
 *  ayarı). Kenar-özel yüz seçimleri silinir (panel genelindeki seçim hepsine uygulanır). */
export function setVfConnectorFlip(vfId: string, flip: boolean | undefined): void {
  const st = useAppStore.getState(), vf = st.virtualFaces.find(f => f.id === vfId); if (!vf) return;
  st.updateVirtualFace(vfId, { connectorFlip: flip, connectorEdges: dropEdgeField(vf.connectorEdges, 'flip') });
  refreshConnectorBodies(vf.shapeId);
}
/** Raf / dikme grubunun delik yüzü: tüm üyeler (üyede elle seçim varsa o kalır). */
export function setGroupConnectorFlip(groupId: string, flip: boolean | undefined): void {
  useAppStore.setState(s => ({ panelGroups: s.panelGroups.map(g => (g.id === groupId ? { ...g, connectorFlip: flip } : g)) }));
  refreshConnectorBodies(useAppStore.getState().panelGroups.find(x => x.id === groupId)?.shapeId);
}
/** Raf / dikme grubunun seti: tüm üyeler (üyede elle seçim varsa o kalır). */
export function setGroupConnectorSet(groupId: string, group: ConnectorGroup, id: string | null | undefined): void {
  useAppStore.setState(s => ({ panelGroups: s.panelGroups.map(g => (g.id === groupId ? { ...g, connectorSets: withSet(g.connectorSets, group, id) } : g)) }));
  refreshConnectorBodies(useAppStore.getState().panelGroups.find(x => x.id === groupId)?.shapeId);
}

/* ───────── SET (Accessories › Layout): satır = tek bağlayıcı + kendi ölçüleri (dört kuraldan biri) + boy aralığı ───────── */
export const LAYOUT_PITCH = 32, MAX_LAYOUT_STEPS = 12, MAX_LAYOUT_POINTS = 24;
export const LAYOUT_KINDS: Array<{ key: LayoutKind; label: string; sub: string }> = [
  { key: 'ends', label: 'Ends + middle', sub: 'fixed from both ends, one in the middle on long joints' },
  { key: 'grid', label: '32 grid', sub: 'fixed front, rear on the grid, middle on long joints' },
  { key: 'steps', label: 'Steps', sub: 'walk from the front: step 1, step 2, step 3 …' },
  { key: 'list', label: 'List', sub: 'every connector typed in, from the front or the rear' },
];
export const layoutKindLabel = (k: LayoutKind): string => LAYOUT_KINDS.find(x => x.key === k)?.label ?? k;
/** Yeni satır: baştan + sondan 50, 600 mm'den sonra ortaya; her boyda geçerli. Öteki kuralların değerleri de hazır gelir (kural değişince
 *  boş kalmasın): adımlar 256 · 224, liste = baştan 50 + sondan 50. */
export const newLayoutLine = (connectorId: string | null, init: Partial<LayoutLine> = {}): LayoutLine => ({
  id: genId('ll'), connectorId, kind: 'ends', rule: genId('lr'), min: 0, max: 0, start: 50, end: 50, midFrom: 600, pitch: LAYOUT_PITCH,
  steps: [{ d: 256, n: 1 }, { d: 224, n: 1 }], points: [{ from: 'start', d: 50 }, { from: 'end', d: 50 }], ...init,
});
export const newLayoutSet = (name = 'Layout', connectorId: string | null = null, group: ConnectorGroup = 'fixed'): ConnectorLayoutSet =>
  ({ id: genId('lay'), name, group, lines: [newLayoutLine(connectorId)], createdAt: Date.now() });
/** Satırın kuralı (aynı kuralın satırları boy aralığını paylaşır); kimliksiz eski satır tek başına bir kuraldır. */
export const ruleIdOf = (l: Pick<LayoutLine, 'id' | 'rule'>): string => l.rule ?? l.id;
/** Kurala eklenen yeni bağlayıcı satırı: aynı boy aralığı, aynı kural türü; ölçüler öncekinin 32 mm içinde (üst üste gelmesin), orta bağlayıcı yok. */
export function newRuleLine(last: LayoutLine, connectorId: string | null): LayoutLine {
  return newLayoutLine(connectorId, {
    rule: ruleIdOf(last), min: last.min, max: last.max, kind: last.kind, pitch: last.pitch, midFrom: 0, start: last.start + LAYOUT_PITCH, end: last.end + LAYOUT_PITCH,
    steps: last.steps.map(st => ({ d: st.d, n: st.n })), points: last.points.map(p => ({ from: p.from, d: p.d + LAYOUT_PITCH, ...(p.frac ? { frac: p.frac } : {}) })),
  });
}
export const cloneLayoutSet = (l: ConnectorLayoutSet): ConnectorLayoutSet => JSON.parse(JSON.stringify(l)) as ConnectorLayoutSet;
/** Satır bu birleşim boyunda geçerli mi (boy tam mm'ye yuvarlanır: "40 – 99" ile "100 – 500" arasında boşluk kalmaz). */
export const lineApplies = (l: Pick<LayoutLine, 'min' | 'max'>, length: number): boolean => {
  const L = Math.round(length);
  return L >= (l.min || 0) && (!(l.max > 0) || L <= l.max);
};
/** Liste noktasının birleşimin başından mm'si · tersi: o yere düşen noktanın `d`'si (ortadan ölçülen eksi olabilir). */
type ListPoint = LayoutLine['points'][number];
/** Noktanın ucu: ön / arka uç ya da (frac) boyun kesri — orta noktada kesir yok. */
const fracOf = (p: Pick<ListPoint, 'from' | 'frac'>): number => (p.from === 'mid' ? 0 : Math.max(0, Math.min(1, p.frac ?? 0)));
export const pointPos = (p: Pick<ListPoint, 'from' | 'd' | 'frac'>, length: number): number => {
  const base = fracOf(p) * length;
  return p.from === 'end' ? length - (base + p.d) : p.from === 'mid' ? length / 2 + p.d : base + p.d;
};
export const pointD = (from: ListPoint['from'], pos: number, length: number, frac = 0): number => {
  const base = (from === 'mid' ? 0 : frac) * length;
  return from === 'end' ? length - pos - base : from === 'mid' ? pos - length / 2 : pos - base;
};
/** Kesrin adı: 1/2 · 1/3 · 1/4 … (yazılımlardaki "L/4"); kesir yoksa boş. */
export const fracLabel = (frac: number | undefined): string => {
  if (!frac) return '';
  for (let n = 2; n <= 8; n++) if (Math.abs(frac - 1 / n) < 1e-6) return `L/${n}`;
  for (let n = 3; n <= 8; n++) for (let k = 2; k < n; k++) if (Math.abs(frac - k / n) < 1e-6) return `${k}L/${n}`;
  return `${round1(frac * 100)}% L`;
};
/** Satırın bağlayıcı noktaları (birleşimin başından mm) — boy aralığına BAKMADAN. Baş + son mesafesine sığmayan birleşimde tek bağlayıcı ortada.
 *  'grid' / 'steps': son delik sondan EN AZ `end` uzakta kalır; 'steps'te sığmayan adım atlanır, sıra sonrakine geçer. */
/** 'steps' uç kipi (eski `endFixed` → 'both'). */
export const stepEndsOf = (l: Pick<LayoutLine, 'stepEnds' | 'endFixed'>): NonNullable<LayoutLine['stepEnds']> => l.stepEnds ?? (l.endFixed ? 'both' : 'front');
/** Arka / ön değer EN AZ mesafe mi (yaklaşık: gerçek mesafe bu ya da biraz fazlası). Arka: 'grid' her zaman, 'steps' iki uç sabit değilse · ön: yalnız ortalanan 'steps'. */
export const rearIsMin = (l: Pick<LayoutLine, 'kind' | 'stepEnds' | 'endFixed'>): boolean => l.kind === 'grid' || (l.kind === 'steps' && stepEndsOf(l) !== 'both');
export const frontIsMin = (l: Pick<LayoutLine, 'kind' | 'stepEnds' | 'endFixed'>): boolean => l.kind === 'steps' && stepEndsOf(l) === 'centre';
/** Elle girilen liste mi ('list' + eşit aralık kipi değil). */
export const isHandList = (l: Pick<LayoutLine, 'kind' | 'listMode'>): boolean => l.kind === 'list' && (l.listMode ?? 'hand') === 'hand';
export const LIST_EQUAL_COUNT = 3, LIST_EQUAL_GAP = 300;
export function linePositions(l: LayoutLine, length: number): number[] {
  if (!(length > 0)) return [];
  const uniq = (list: number[]) => [...new Set(list.map(round1))].sort((x, y) => x - y);
  if (l.kind === 'list' && (l.listMode === 'equal' || l.listMode === 'gap')) {
    // Uçlar SABİT, aradakiler eşit aralık: `count` bağlayıcı (uçlar dahil) — 'gap'te adet, aralık `gap`'e en yakın çıkacak şekilde hesaplanır.
    // 1 bağlayıcı ya da uçlar sığmıyorsa tek bağlayıcı ortada.
    const a = Math.max(0, l.start), b = length - Math.max(0, l.end);
    const n = l.listMode === 'gap' ? Math.max(1, Math.round((b - a) / Math.max(1, l.gap ?? LIST_EQUAL_GAP))) + 1 : Math.max(1, Math.round(l.count ?? LIST_EQUAL_COUNT));
    if (n === 1 || b - a < 1) return [round1(length / 2)];
    return uniq(Array.from({ length: Math.min(n, 80) }, (_, i) => a + ((b - a) * i) / (n - 1)));
  }
  if (l.kind === 'list') return uniq(l.points.map(p => pointPos(p, length)).filter(d => d >= 0 && d <= length));
  const a = Math.max(0, l.start), b = length - Math.max(0, l.end), mid = l.midFrom > 0 && length >= l.midFrom - 1e-6;
  if (l.kind === 'ends') {
    if (b - a < 1) return [round1(length / 2)];
    return mid && length / 2 - a > 1 && b - length / 2 > 1 ? uniq([a, length / 2, b]) : uniq([a, b]);
  }
  const ends = l.kind === 'steps' ? stepEndsOf(l) : 'front';
  // Ortalanmış adımlar: önce adımlar (iki uçta en az `start` kalacak kadar) sığdırılır, sonra desen ortaya kaydırılır → ön = arka.
  if (ends === 'centre') {
    const room = length - 2 * a, rel = [0];
    if (room < -1e-6) return [round1(length / 2)];
    let p = 0;
    for (const st of l.steps) {
      const d = Math.max(1, st.d);
      for (let i = 0; (st.n <= 0 || i < st.n) && p + d <= room + 1e-6 && rel.length < 80; i++) { p += d; rel.push(p); }
    }
    const off = (length - p) / 2;
    return uniq(rel.map(r => off + r));
  }
  if (b - a < -1e-6) return [round1(length / 2)];
  if (l.kind === 'grid') {
    const pitch = l.pitch > 0 ? l.pitch : LAYOUT_PITCH, m = Math.floor((b - a) / pitch + 1e-6);
    return uniq([a, ...(m >= 2 && mid ? [a + Math.round(m / 2) * pitch] : []), ...(m >= 1 ? [a + m * pitch] : [])]);
  }
  const out = [a], gaps = [0];
  let pos = a;
  for (const st of l.steps) {
    const d = Math.max(1, st.d);
    for (let i = 0; (st.n <= 0 || i < st.n) && pos + d <= b + 1e-6 && out.length < 80; i++) { pos += d; out.push(pos); gaps.push(d); }
  }
  // Arka SABİT: son bağlayıcı tam arka mesafede; ona kendi adımının yarısından fazla yaklaşan adım deliği düşer (yerini sabit delik alır).
  if (ends === 'both' && b - a >= 1) {
    while (out.length > 1 && b - out[out.length - 1] < gaps[gaps.length - 1] / 2) { out.pop(); gaps.pop(); }
    out.push(b);
  }
  return uniq(out);
}
/** Satırın tek satırlık özeti. */
export function lineSummary(l: LayoutLine): string {
  const f = (v: number) => String(round1(v));
  if (l.kind === 'ends') return `${f(l.start)} / ${f(l.end)}${l.midFrom > 0 ? ` · middle from ${f(l.midFrom)}` : ''}`;
  if (l.kind === 'grid') return `${f(l.start)} / min ${f(l.end)} on ${f(l.pitch)}${l.midFrom > 0 ? ` · middle from ${f(l.midFrom)}` : ''}`;
  if (l.kind === 'steps') {
    const st = l.steps.map(s => `${f(s.d)}${s.n === 1 ? '' : s.n > 1 ? `×${s.n}` : '×fit'}`).join(' + '), ends = stepEndsOf(l);
    return ends === 'centre' ? `${st} · centred, min ${f(l.start)}` : `${f(l.start)} + ${st} · ${ends === 'both' ? 'rear' : 'min'} ${f(l.end)}`;
  }
  if (l.listMode === 'equal') return `${f(l.start)} / ${f(l.end)} · ${Math.max(1, Math.round(l.count ?? LIST_EQUAL_COUNT))} equal`;
  if (l.listMode === 'gap') return `${f(l.start)} / ${f(l.end)} · equal ≈ ${f(l.gap ?? LIST_EQUAL_GAP)}`;
  const sd = (base: string, d: number) => (!d ? base : `${base}${d > 0 ? '+' : '−'}${f(Math.abs(d))}`);
  return l.points.map(p => (p.from === 'mid' ? sd('mid', p.d) : p.frac ? `${p.from === 'end' ? 'L−(' : ''}${sd(fracLabel(p.frac), p.d)}${p.from === 'end' ? ')' : ''}`
    : `${p.from === 'end' ? '←' : ''}${f(p.d)}${p.from === 'end' ? '' : '→'}`)).join(' · ') || 'empty';
}
async function saveLayoutSets(sets: ConnectorLayoutSet[]): Promise<void> {
  useAppStore.getState().setConnectorLayouts(sets);
  refreshConnectorBodies();
  await libraryPut('settings', { id: CONNECTOR_LAYOUTS_ID, sets });
}
/** Seti kaydeder; varsayılan işaretliyse grubundaki öteki setlerin işareti kalkar (grup başına tek varsayılan). */
export function saveLayoutSet(set: ConnectorLayoutSet): Promise<void> {
  const list = useAppStore.getState().connectorLayouts, g = setGroupOf(set);
  const next = list.some(x => x.id === set.id) ? list.map(x => (x.id === set.id ? set : x)) : [...list, set];
  return saveLayoutSets(set.isDefault ? next.map(x => (x.id !== set.id && setGroupOf(x) === g && x.isDefault ? { ...x, isDefault: undefined } : x)) : next);
}
/** Seti grubunun varsayılanı yapar: panelde elle seçim yapılmamış her yerde bu set kullanılır. */
export function setDefaultLayout(id: string): Promise<void> {
  const set = useAppStore.getState().connectorLayouts.find(x => x.id === id);
  return set ? saveLayoutSet({ ...set, isDefault: true }) : Promise.resolve();
}
/** Seti siler; onu elle seçmiş paneller grubun varsayılan setine döner (bkz. panelSetOf). */
export const deleteLayoutSet = (id: string): Promise<void> => saveLayoutSets(useAppStore.getState().connectorLayouts.filter(x => x.id !== id));
/** Seti ELLE seçmiş panel + raf / dikme grubu sayısı (liste rozeti). */
export const layoutUseCount = (id: string, st: St = useAppStore.getState()): number => {
  const has = (c: VirtualFace['connectorSets']) => !!c && Object.values(c).includes(id);
  return st.virtualFaces.filter(f => has(f.connectorSets)).length + st.panelGroups.filter(g => has(g.connectorSets)).length
    + st.shapes.filter(b => has((b.parameters?.quickBody as { connectorSets?: VirtualFace['connectorSets'] } | undefined)?.connectorSets)).length;
};
/** Bütün kenar listelerini dönüştürür; hiçbiri değişmediyse null. */
function mapEdgeRules(cfg: PanelTypeConfig, fn: (list: EdgeConnectorRule[], type: PanelTypeId, edge: PanelEdgeDir) => EdgeConnectorRule[]): PanelTypeConfig | null {
  const rules: PanelTypeConfig['rules'] = {};
  let touched = false;
  for (const [type, rule] of Object.entries(cfg.rules ?? {}) as Array<[PanelTypeId, PanelTypeRule]>) {
    const edges: PanelTypeRule['edges'] = {};
    for (const e of Object.keys(rule.edges ?? {}) as PanelEdgeDir[]) {
      const all = (rule.edges[e] ?? []) as EdgeConnectorRule[], kept = fn(all, type, e);
      if (kept !== all && JSON.stringify(kept) !== JSON.stringify(all)) touched = true;
      if (kept.length) edges[e] = kept;
    }
    rules[type] = { ...rule, edges };
  }
  return touched ? { ...cfg, rules } : null;
}
async function savePanelTypeConfig(cfg: PanelTypeConfig): Promise<void> {
  useAppStore.getState().setPanelTypeConfig(cfg);
  refreshConnectorBodies();
  await libraryPut('settings', { id: PANEL_TYPE_CONFIG_ID, ...cfg });
}
/** Kenarın (ya da birkaç kenarın birden) bağlayıcı grubu (`group` null → kenardan bağlayıcılar kalkar) + delik yüzü. `flipFace` verilmezse kenarın kendi ayarı korunur;
 *  ilk kez bağlayıcı alan kenar tipin öteki kenarlarının yüzünü alır (hepsi öteki yüzdeyse o da öyle başlar). */
export function setEdgeGroup(type: PanelTypeId, edge: PanelEdgeDir | PanelEdgeDir[], group: ConnectorGroup | null, flipFace?: boolean): Promise<void> {
  const cfg = useAppStore.getState().panelTypeConfig, edges = { ...typeRuleOf(type, cfg).edges }, typeFlip = typeFlipOf(type, cfg) === true;
  for (const e of Array.isArray(edge) ? edge : [edge]) {
    const cur = rulesIn(edges, e)[0], flip = flipFace ?? (cur ? !!cur.flipFace : typeFlip);
    if (group) edges[e] = [{ group, ...(flip ? { flipFace: true } : {}) }]; else delete edges[e];
  }
  return savePanelTypeConfig({ ...cfg, rules: { ...cfg.rules, [type]: { ...typeRuleOf(type, cfg), edges } } });
}
/** ÇENTİK kenarının bağlayıcısı: grup · null = çentikte bağlayıcı YOK · undefined = kayıt silinir (ana kenarı izler). `flipFace` verilmezse
 *  çentiğin kendi ayarı, o da yoksa ana kenarınki / tipinki korunur. */
export function setNotchGroup(type: PanelTypeId, edge: PanelEdgeDir, group: ConnectorGroup | null | undefined, flipFace?: boolean): Promise<void> {
  const cfg = useAppStore.getState().panelTypeConfig, rule = typeRuleOf(type, cfg), notch = { ...rule.notch }, cur = notch[edge];
  const flip = flipFace ?? (cur?.group ? !!cur.flipFace : rulesIn(rule.edges, edge)[0] ? !!rulesIn(rule.edges, edge)[0].flipFace : typeFlipOf(type, cfg) === true);
  if (group === undefined) delete notch[edge]; else notch[edge] = group ? { group, ...(flip ? { flipFace: true } : {}) } : {};
  const { notch: _drop, ...rest } = rule; void _drop;
  const next: PanelTypeRule = { ...rest, edges: rule.edges ?? {}, ...(Object.keys(notch).length ? { notch } : {}) };
  return savePanelTypeConfig({ ...cfg, rules: { ...cfg.rules, [type]: next } });
}
/** HAREKETLİ RAF rolünün varsayılan boşlukları: rolün kaydı, kopyada tabanınki, o da yoksa yerleşik varsayılan. */
export function typeClearanceOf(type: PanelTypeId, cfg: PanelTypeConfig = useAppStore.getState().panelTypeConfig): ShelfClearance {
  return cfg.rules?.[type]?.clearance ?? cfg.rules?.[baseTypeOf(type)]?.clearance ?? DEFAULT_SHELF_CLEARANCE;
}
export function setTypeClearance(type: PanelTypeId, patch: Partial<ShelfClearance>): Promise<void> {
  const cfg = useAppStore.getState().panelTypeConfig, rule = typeRuleOf(type, cfg);
  const clearance = { ...typeClearanceOf(type, cfg), ...patch };
  return savePanelTypeConfig({ ...cfg, rules: { ...cfg.rules, [type]: { ...rule, edges: rule.edges ?? {}, clearance } } });
}
/** Raf grubunun boşlukları: yalnız hareketli raf grubunda — grubun kaydı, yoksa rolünün varsayılanı. */
export function groupClearanceOf(g: PanelGroup | undefined, st: St = useAppStore.getState()): ShelfClearance | null {
  if (!g || g.kind !== 'shelf') return null;
  const type = groupPanelType(g);
  if (!isAdjustableShelfType(type)) return null;
  return g.clearance ?? typeClearanceOf(type!, st.panelTypeConfig);
}
/** Yüzey kuralı: izinli listede yalnız YERLEŞİK tipler saklanır (kopyalar tabanlarını izler); varsayılan kopya olabilir. */
export function setSurfaceRule(surface: PanelSurface, rule: PanelSurfaceRule): Promise<void> {
  const cfg = useAppStore.getState().panelTypeConfig;
  return savePanelTypeConfig({ ...cfg, surfaces: { ...cfg.surfaces, [surface]: { allowed: rule.allowed.filter(t => !isTypeCopy(t)), def: rule.def } } });
}
/** SERBEST PANELE AD: o adla "Free panel"in bir kopyası (kendi kenar kuralları olan yeni rol). Aynı adlı serbest rol varsa o döner — yeniden
 *  oluşturulmaz. Rol, serbest panelin sunulduğu her yüzeyde seçenek olur. */
export async function namedFreeRole(name: string): Promise<PanelTypeId | null> {
  const nm = name.trim(); if (!nm) return null;
  const hit = copiesOf('free').find(c => c.name.toLowerCase() === nm.toLowerCase());
  return hit ? hit.id : duplicatePanelType('free', nm);
}
/** Panelin o kenarındaki bağlayıcıların adları (kenarın grubu → panelin o gruptaki seti → satırları; tekrarsız). */
export function edgeConnectorNames(vf: VirtualFace, type: PanelTypeId, edge: PanelEdgeDir, st: St = useAppStore.getState()): string[] {
  const ids = edgeRulesOf(type, edge, st.panelTypeConfig).flatMap(r => panelEdgeSetOf(vf, edge, r.group!, st)?.lines ?? []).map(l => l.connectorId);
  return [...new Set(ids)].map(id => st.connectors.find(c => c.id === id)?.name).filter((x): x is string => !!x);
}

/* ───────── TİP KOPYALARI + KURALLARIN TOPLU İŞLERİ (Accessories › Panel rules) ───────── */
/** Tipi ELLE taşıyan panel + raf / dikme grubu sayısı (silmeden önce gösterilir). */
export const panelTypeUseCount = (id: PanelTypeId, st: St = useAppStore.getState()): number =>
  st.virtualFaces.filter(f => f.panelType === id).length + st.panelGroups.filter(g => g.panelType === id).length;
/** Adı role bağlı raf / dikme gruplarının üyelerindeki kayıtlı ad yeni rol adına döner (kopya yeniden adlandırılınca / silinince). */
function syncGroupNames(match: (g: PanelGroup) => boolean): void {
  for (const g of useAppStore.getState().panelGroups) if (match(g)) renameMemberVfs(g.memberVfIds, groupName(g));
}
/** Tipi ÇOĞALTIR: yeni kopya kaynağın (yerleşik tip ya da başka bir kopya) bağlayıcı + bant kurallarıyla başlar. Ad verilmezse "<taban adı> 2",
 *  "… 3" (boş ilk sayı). Kopya tabanının sunulduğu her yüzeyde seçenek olur. Dönen değer yeni tipin kimliği. */
export async function duplicatePanelType(src: PanelTypeId, name?: string): Promise<PanelTypeId> {
  const st = useAppStore.getState(), cfg = st.panelTypeConfig, base = baseTypeOf(src), id = `${base}~${genId('pt')}` as PanelTypeId;
  const taken = new Set([panelTypeLabel(base), ...copiesOf(base, cfg).map(c => c.name)].map(n => n.toLowerCase()));
  let n = 2; while (taken.has(`${panelTypeLabel(base)} ${n}`.toLowerCase())) n++;
  const rule = cfg.rules?.[src], band = st.edgeBandConfig.rules[src], bandN = st.edgeBandConfig.notch?.[src];
  if (band || bandN) await saveEdgeBandConfig({ ...st.edgeBandConfig, ...(band ? { rules: { ...st.edgeBandConfig.rules, [id]: { ...band } } } : {}),
    ...(bandN ? { notch: { ...st.edgeBandConfig.notch, [id]: { ...bandN } } } : {}) });
  await savePanelTypeConfig({ ...cfg, copies: [...panelTypeCopies(cfg), { id, base, name: name?.trim() || `${panelTypeLabel(base)} ${n}` }],
    rules: rule ? { ...cfg.rules, [id]: JSON.parse(JSON.stringify(rule)) as PanelTypeRule } : cfg.rules });
  return id;
}
/** Kopyanın adı (boş ad yazılmaz). Bu rolü taşıyan panellerin adı rolü izlediği için kendiliğinden değişir. */
export async function renamePanelType(id: PanelTypeId, name: string): Promise<void> {
  const cfg = useAppStore.getState().panelTypeConfig, nm = name.trim();
  if (!nm || !panelTypeCopies(cfg).some(c => c.id === id)) return;
  await savePanelTypeConfig({ ...cfg, copies: panelTypeCopies(cfg).map(c => (c.id === id ? { ...c, name: nm } : c)) });
  syncGroupNames(g => g.panelType === id);
}
/** Kopyayı siler (kaç panele verilmiş olursa olsun): kuralları (bağlayıcı + bant) kalkar; onu taşıyan paneller / gruplar TABAN tipe döner; yüzey varsayılanıysa taban varsayılan olur. */
export async function deletePanelType(id: PanelTypeId): Promise<void> {
  const st = useAppStore.getState(), cfg = st.panelTypeConfig; if (!panelTypeCopies(cfg).some(c => c.id === id)) return;
  const base = baseTypeOf(id), groups = st.panelGroups.filter(g => g.panelType === id).map(g => g.id);
  const rules = { ...cfg.rules }; delete rules[id];
  const surfaces = Object.fromEntries(Object.entries(cfg.surfaces ?? {}).map(([k, r]) => [k, r && r.def === id ? { ...r, def: base } : r])) as PanelTypeConfig['surfaces'];
  useAppStore.setState(s => ({
    // Panel tabana döner; taban o panelin kendiliğinden alacağı rolse elle kayıt silinir (panel yine konumunu izler).
    virtualFaces: s.virtualFaces.some(f => f.panelType === id)
      ? s.virtualFaces.map(f => (f.panelType === id ? { ...f, panelType: autoPanelType({ ...f, panelType: undefined }, st) === base ? undefined : base } : f)) : s.virtualFaces,
    panelGroups: groups.length ? s.panelGroups.map(g => (g.panelType === id ? { ...g, panelType: base } : g)) : s.panelGroups,
  }));
  const bands = { ...st.edgeBandConfig.rules }, bandsN = { ...st.edgeBandConfig.notch }; delete bands[id]; delete bandsN[id];
  await saveEdgeBandConfig({ ...st.edgeBandConfig, rules: bands, notch: bandsN });
  await savePanelTypeConfig({ ...cfg, copies: panelTypeCopies(cfg).filter(c => c.id !== id), rules, surfaces });
  syncGroupNames(g => groups.includes(g.id));
}
/** Tipin kenar ayarlarını (bağlayıcı grubu + delik yüzü + bant) başka tiplere KOPYALAR — hedefin o kenar rollerindeki ayarı tümüyle değişir.
 *  `roles`: kaynağın düzlemindeki kenar rolleri (hedef aynı düzlemde olmalı; arayüz yalnız onları sunar). Kapak hedefse yalnız bant kopyalanır. */
export async function copyPanelRules(src: BandTypeId, targets: BandTypeId[], roles: PanelEdgeDir[]): Promise<void> {
  const st = useAppStore.getState(), cfg = st.panelTypeConfig, bandCfg = st.edgeBandConfig;
  const list = targets.filter(t => t !== src); if (!list.length) return;
  const rules = { ...cfg.rules }, bands = { ...bandCfg.rules }, bandsN = { ...bandCfg.notch };
  for (const t of list) {
    const b: EdgeBandRule = { ...(bands[t] ?? {}) }, bn: EdgeBandRule = { ...(bandsN[t] ?? {}) };
    for (const r of roles) {
      const mm = bandCfg.rules[src]?.[r] ?? 0, n = bandCfg.notch?.[src]?.[r];
      if (mm > 0) b[r] = mm; else delete b[r];
      if (n !== undefined) bn[r] = n; else delete bn[r];
    }
    bands[t] = b;
    if (Object.keys(bn).length) bandsN[t] = bn; else delete bandsN[t];
    if (t === 'door' || src === 'door') continue;
    const from = typeRuleOf(src, cfg), edges = { ...typeRuleOf(t, cfg).edges }, notch = { ...typeRuleOf(t, cfg).notch };
    for (const r of roles) {
      const fr = rulesIn(from.edges, r); if (fr.length) edges[r] = fr.map(x => ({ ...x })); else delete edges[r];
      if (from.notch?.[r]) notch[r] = { ...from.notch[r] }; else delete notch[r];
    }
    rules[t] = { edges, ...(Object.keys(notch).length ? { notch } : {}) };
  }
  await saveEdgeBandConfig({ ...bandCfg, rules: bands, notch: bandsN });
  await savePanelTypeConfig({ ...cfg, rules });
}
/** Tipin kenar ayarlarının tek satır özeti (yerleştirme şeridindeki rol çiplerinin ipucu, kural ekranındaki özet). */
export function panelRuleSummary(type: BandTypeId, st: St = useAppStore.getState()): string {
  const roles = Object.keys(EDGE_LABEL) as PanelEdgeDir[], low = (r: PanelEdgeDir) => EDGE_LABEL[r].toLowerCase();
  const bands = roles.filter(r => (st.edgeBandConfig.rules[type]?.[r] ?? 0) > 0).map(r => `${low(r)} ${fmtBand(st.edgeBandConfig.rules[type]![r]!)}`);
  const conns = type === 'door' ? [] : roles.flatMap(r => { const g = edgeRulesOf(type, r, st.panelTypeConfig)[0]?.group; return g ? [`${low(r)} ${groupLabel(g).toLowerCase()}`] : []; });
  const notch = type === 'door' ? 0 : new Set([...Object.keys(st.panelTypeConfig.rules?.[type]?.notch ?? {}), ...Object.keys(st.edgeBandConfig.notch?.[type] ?? {})]).size;
  return `${bands.length ? `band: ${bands.join(', ')} mm` : 'no edge band'} · ${conns.length ? `connectors: ${conns.join(', ')}` : 'no connectors'}${notch ? ` · ${notch} notch edge${notch === 1 ? '' : 's'} set apart` : ''}`;
}
/** Tipin bütün kenar ayarlarını siler (bağlayıcı yok, bant yok). */
export async function clearPanelRules(type: BandTypeId): Promise<void> {
  const st = useAppStore.getState(), bandsN = { ...st.edgeBandConfig.notch }; delete bandsN[type];
  await saveEdgeBandConfig({ ...st.edgeBandConfig, rules: { ...st.edgeBandConfig.rules, [type]: {} }, notch: bandsN });
  if (type !== 'door') await savePanelTypeConfig({ ...st.panelTypeConfig, rules: { ...st.panelTypeConfig.rules, [type]: { edges: {} } } });
}
/** Tipin ÇENTİK kayıtlarını siler (bağlayıcı + bant): çentik kenarları yeniden o roldeki ana kenarı izler. */
export async function clearNotchRules(type: BandTypeId): Promise<void> {
  const st = useAppStore.getState(), bandsN = { ...st.edgeBandConfig.notch }; delete bandsN[type];
  await saveEdgeBandConfig({ ...st.edgeBandConfig, notch: bandsN });
  if (type !== 'door') await savePanelTypeConfig({ ...st.panelTypeConfig, rules: { ...st.panelTypeConfig.rules, [type]: { edges: typeRuleOf(type, st.panelTypeConfig).edges ?? {} } } });
}
/** Tipin bağlayıcılı BÜTÜN kenarlarının delik yüzü (tek tıkla hepsi; kenar kenar için `setEdgeGroup`). */
export async function setTypeFlip(type: PanelTypeId, flipFace: boolean): Promise<void> {
  const cfg = useAppStore.getState().panelTypeConfig, rule = typeRuleOf(type, cfg), cur = rule.edges, edges: PanelTypeRule['edges'] = {};
  for (const e of Object.keys(cur) as PanelEdgeDir[]) edges[e] = rulesIn(cur, e).map(r => ({ group: r.group, ...(flipFace ? { flipFace: true } : {}) }));
  const notch: NonNullable<PanelTypeRule['notch']> = {};
  for (const [e, n] of Object.entries(rule.notch ?? {}) as Array<[PanelEdgeDir, NotchEdgeRule]>) notch[e] = n.group ? { group: n.group, ...(flipFace ? { flipFace: true } : {}) } : {};
  await savePanelTypeConfig({ ...cfg, rules: { ...cfg.rules, [type]: { edges, ...(Object.keys(notch).length ? { notch } : {}) } } });
}

// ═════════════════════════════════════════════════ 5. BAĞLAYICI ═════════════════════════════════════════════════
/* TEMSİLİ BİRLEŞİM çerçevesi (mm): x = A'nın yüzünden B'nin içine · y = B'nin kalınlığı boyunca (0 = ortası) · z = birleşim çizgisi
   (0 = bağlayıcı noktası). A paneli x ∈ [−tA, 0], B paneli x ∈ [0, bLen], y ∈ [−tB/2, tB/2]. `along` = −z: B tarafından bakınca (varsayılan
   kamera) along + sağa gider, düz çizim alanıyla aynı yön. */
export const CONN_REP = { width: 160, bLen: 150, aHeight: 190 } as const;
const CONN_DEFAULT_T = 18;
export const CONN_SURFACES: Array<{ v: ConnSurface; label: string; short: string; across: string; hint: string }> = [
  { v: 'bFace', label: 'Butting panel · face', short: 'B face', across: 'From joint', hint: 'Wide face of the panel that butts with its end' },
  { v: 'bEdge', label: 'Butting panel · edge', short: 'B edge', across: 'From centre', hint: 'End (thickness) of the butting panel — the face that touches the other panel' },
  { v: 'aFace', label: 'Passing panel · face', short: 'A face', across: 'From centre', hint: 'Face of the panel that runs through, where the other panel lands' },
];
export const connThickness = (c: Pick<Connector, 'tA' | 'tB'>): { tA: number; tB: number } =>
  ({ tA: c.tA && c.tA > 0 ? c.tA : CONN_DEFAULT_T, tB: c.tB && c.tB > 0 ? c.tB : CONN_DEFAULT_T });
/** Yüzey noktası → temsili sahne: konum + DIŞ normal. `gap` = patlatılmış görünüşte B'nin A'dan uzaklığı. */
export function connSurfacePoint(surface: ConnSurface, along: number, across: number, tB: number, gap = 0, fromFace = false): { pos: Vec3; normal: Vec3 } {
  if (surface === 'bFace') return { pos: [gap + across, tB / 2, -along], normal: [0, 1, 0] };
  const y = fromFace ? tB / 2 - across : across;   // yüzden ölçülen: işlenen yüzden kalınlığın içine
  if (surface === 'bEdge') return { pos: [gap, y, -along], normal: [-1, 0, 0] };
  return { pos: [0, y, -along], normal: [1, 0, 0] };
}
/* ───────── FLANŞ ─────────
   Gövdeli bağlayıcının (Linco 24, Cabineo, Ofix, Fixt, Unifixt …) üstünde ince bir FLANŞ vardır. Yuva iki türlü açılır (üretici katalogları):
   flanşlı = flanş için sığ bir basamak daha frezelenir, bağlayıcı yüzeyle sıfır oturur · flanşsız = basamak yok, flanş yüzeyin üstünde kalır
   (freze kırıklarını örter). Kayıttaki ölçüler FLANŞLI (sıfır) durumdur; flanş operasyonu kapatılınca bağlayıcı flanş kalınlığı kadar
   YUKARI kayar: modeller, gövde yuvasının derinliği ve karşı paneldeki vida / mil delikleri birlikte — kimse elle düzeltmez. */
export const flangeOf = (c: Pick<Connector, 'flange'>): ConnFlange | null => (c.flange && c.flange.depth > 0 ? c.flange : null);
const _eff = new WeakMap<Connector, Connector>();
/** Bağlayıcının GEÇERLİ hali: flanş operasyonu açıksa (ya da flanşı yoksa) kaydın kendisi; kapalıysa flanş yuvası düşer, her şey `depth` kadar
 *  yüzeye doğru kayar. Kesim, sahne modelleri ve editör önizlemesi bunu okur. */
export function connEff(c: Connector): Connector {
  const f = flangeOf(c);
  if (!f || f.on) return c;
  let e = _eff.get(c);
  if (!e) {
    const d = f.depth, tB = connThickness(c).tB;
    const up = (x: { surface: ConnSurface; across: number; fromFace?: boolean }): number => x.across + (x.fromFace ? -d : d);
    const upShape = (sh: ConnShape): ConnShape => (sh.t === 'line' ? { ...sh, a: { x: sh.a.x, y: sh.a.y + d }, b: { x: sh.b.x, y: sh.b.y + d } }
      : sh.t === 'circle' ? { ...sh, c: { x: sh.c.x, y: sh.c.y + d } } : { ...sh, v: sh.v.map(q => ({ x: q.x, y: q.y + d })) });
    e = {
      ...c,
      // B yüzü: boydan boya olmayan delik / yuva flanş kadar sığlaşır (dibi bağlayıcıyla birlikte yükselir); öteki yüzeylerde eksen kayar.
      holes: c.holes.map(h => (h.surface === 'bFace' ? (h.depth < tB - 1e-6 ? { ...h, depth: Math.max(0.1, h.depth - d) } : h) : { ...h, across: up(h) })),
      ops: c.ops.filter(o => !o.flange).map(o => (o.surface === 'bFace' ? (o.depth < tB - 1e-6 ? { ...o, depth: Math.max(0.1, o.depth - d) } : o) : { ...o, shapes: o.shapes.map(upShape) })),
      parts: c.parts.map(q => (q.surface === 'bFace' ? { ...q, inset: q.inset - d } : { ...q, across: up(q) })),
    };
    _eff.set(c, e);
  }
  return e;
}
/** Sahne noktası → yüzey koordinatı (0,5 mm'ye yuvarlanır). */
export function connSurfaceCoords(surface: ConnSurface, p: Vec3, gap = 0): { along: number; across: number } {
  const r = (v: number) => Math.round(v * 2) / 2;
  return surface === 'bFace' ? { along: r(-p[2]), across: r(p[0] - gap) } : { along: r(-p[2]), across: r(p[1]) };
}
/** Yüzeyin 2B sınırı (x = along, y = across) — çizim alanı ve tıklanabilir bölge. */
export function connSurfaceExtent(surface: ConnSurface, tB: number): { x0: number; x1: number; y0: number; y1: number } {
  const w = CONN_REP.width / 2;
  if (surface === 'bFace') return { x0: -w, x1: w, y0: 0, y1: CONN_REP.bLen };
  if (surface === 'bEdge') return { x0: -w, x1: w, y0: -tB / 2, y1: tB / 2 };
  return { x0: -w, x1: w, y0: -CONN_REP.aHeight / 2, y1: CONN_REP.aHeight / 2 };
}
/** Yüzeyin altındaki malzeme kalınlığı (delik / operasyon en çok bu kadar derin; ≥ ise boydan boya). */
export const connSurfaceDepth = (surface: ConnSurface, tA: number, tB: number): number => (surface === 'bFace' ? tB : surface === 'bEdge' ? CONN_REP.bLen : tA);

export const newConnector = (name = 'Connector'): Connector =>
  ({ id: genId('conn'), name, holes: [], ops: [], parts: [], tA: CONN_DEFAULT_T, tB: CONN_DEFAULT_T, createdAt: Date.now() });
export const newConnHole = (init: Partial<ConnHole> = {}): ConnHole => ({ id: genId('ch'), surface: 'bFace', along: 0, across: 0, diameter: 8, depth: 12, ...init });
export const newConnOp = (surface: ConnSurface, type: ConnOpType = 'pocket', init: Partial<ConnOp> = {}): ConnOp =>
  ({ id: genId('cop'), surface, type, depth: 5, width: 6, shapes: [], ...init });
export const newConnPart = (modelId: string, init: Partial<ConnPart> = {}): ConnPart =>
  ({ id: genId('cp'), modelId, surface: 'bFace', along: 0, across: 0, inset: 0, spin: 0, ...init });
export const cloneConnector = (c: Connector): Connector => JSON.parse(JSON.stringify(c)) as Connector;
/** Kapalı çevre mi (pocket bunlarla çalışır). */
export const connShapeClosed = (s: ConnShape): boolean =>
  s.t === 'circle' || (s.t === 'pline' && (!!s.closed || (s.v.length > 2 && Math.hypot(s.v[0].x - s.v[s.v.length - 1].x, s.v[0].y - s.v[s.v.length - 1].y) < 1e-6)));
/** Nesnenin çizgi noktaları (daire dilimlenir; kapalıysa ilk nokta sona eklenir). */
export function connShapePoints(s: ConnShape, seg = 48): Array<{ x: number; y: number }> {
  if (s.t === 'line') return [s.a, s.b];
  if (s.t === 'circle') return Array.from({ length: seg + 1 }, (_, i) => { const a = (i / seg) * Math.PI * 2; return { x: s.c.x + Math.cos(a) * s.r, y: s.c.y + Math.sin(a) * s.r }; });
  return s.closed && s.v.length > 1 ? [...s.v, s.v[0]] : s.v;
}
export const connOpSummary = (op: ConnOp): string => {
  const n = op.shapes.length, open = op.type === 'pocket' ? op.shapes.filter(s => !connShapeClosed(s)).length : 0;
  return `${n} shape${n === 1 ? '' : 's'}${open ? ` · ${open} open` : ''}`;
};
export async function saveConnector(c: Connector): Promise<void> {
  useAppStore.getState().upsertConnector(c);
  refreshConnectorBodies();
  await libraryPut('connectors', c);
}
/** Bağlayıcıyı siler; dizilimlerde onu kullanan satırlar bağlayıcısız kalır (satır durur, yeni bağlayıcı seçilir). */
export async function deleteConnector(id: string): Promise<void> {
  const st = useAppStore.getState();
  st.removeConnector(id);
  refreshConnectorBodies();
  await libraryDelete('connectors', id);
  if (st.connectorLayouts.some(x => x.lines.some(l => l.connectorId === id)))
    await saveLayoutSets(st.connectorLayouts.map(x => ({ ...x, lines: x.lines.map(l => (l.connectorId === id ? { ...l, connectorId: null } : l)) })));
}
/** Bağlayıcıyı kullanan dizilim sayısı (liste rozeti). */
export const connectorUseCount = (id: string, sets: ConnectorLayoutSet[] = useAppStore.getState().connectorLayouts): number =>
  sets.filter(x => x.lines.some(l => l.connectorId === id)).length;

// ═════════════════════════════════════════════════ 6. BİRLEŞİMLER: bağlayıcının gerçek panellere atılması ═════════════════════════════════════════════════
/* BİRLEŞİM = B panelinin UCU (kalınlık yüzü) A panelinin geniş yüzüne dayanıyor. B'nin tipinde o kenar için bağlayıcı tanımlıysa temas
   boyunca bağlayıcı noktaları dizilir; her noktada bağlayıcının delikleri / operasyonları B'ye (yüz + uç) ve A'ya (temas yüzü) kesilir, modeli
   sahneye konur. Yalnız eksene hizalı (dönmemiş, düz) paneller; kapaklar birleşime girmez. Okunan geometri panelin BİÇİM ağıdır
   (Geometry.outlineGeometry: çizim uygulanmış, kanal / delik kesilmemiş). */
export interface PanelJoint {
  key: string; bId: string; aId: string; connector: Connector;
  /** Temas düzleminde, B kalınlığının ortasında, temasın BAŞLANGIÇ ucundaki nokta (gövde-yerel). */
  o: Vec3;
  /** Birleşim çizgisi yönü (başlangıç → bitiş) · A'nın yüzünden B'nin içine · B'nin işlenen geniş yüzünün dış yönü. */
  along: Vec3; nIn: Vec3; t: Vec3;
  /** Temas boyu · B ve A kalınlığı · bağlayıcı noktaları (başlangıçtan mm). */
  length: number; tB: number; tA: number; positions: number[];
  /** B'nin ÇENTİK kenarı (kutusundan içerideki uç yüzü) — çentiğin kendi kuralıyla atıldı. */
  notch?: boolean;
  /** SONRADAN BÜKÜLMÜŞ panel(ler) bu birleşimde: birleşim düz halde bulunur, noktaları bükülmüş yüzeyle birlikte kayar (bkz. bentShift). */
  bend?: BendWarp[];
  /** B'nin (kenarı birleşen panelin) KENDİ bükümü — `bend`'in içinde de vardır; B'nin yüzündeki işlem onunla kendi yerinde kayar */
  bendB?: BendWarp;
}
/** Bükülmüş panelin (VF.bend) kayması: düz haldeki bir nokta, panelin dış normali `N` yönünde, o yerdeki ve o derinlikteki kesit çizgisinin
 *  kalkması kadar ötelenir. İki panelin delikleri AYNI ötelemeyi alır (karşılıklı hizalı kalır); yönleri değişmez. */
export interface BendWarp { N: Vec3; L: Vec3; X0: number; h1: number; t: number; /** derinlik (mm, 1'e yuvarlı) → kesit çizgisi örnekleri */ at: (depth: number) => Array<{ x: number; y: number }> }
const _warps = new WeakMap<THREE.BufferGeometry, { key: string; w: BendWarp | null }>();
function bendWarpOf(panel: Shape, vf0: VirtualFace, flat: THREE.BufferGeometry): BendWarp | null {
  const vf = bentVfOf(vf0);   // kendi bükümü ya da üstüne yaslandığı bükülmüş panelinki
  if (!vf?.bend) return null;
  const M = panelStepMatrix(panel), key = `${JSON.stringify(vf.bend)}|${M ? M.elements.map(v => v.toFixed(3)).join(',') : ''}|${vf.split ? JSON.stringify(vf.splitRegen?.whole ?? '') : ''}`;
  const hit = _warps.get(flat);
  if (hit && hit.key === key) return hit.w;
  let w: BendWarp | null = null;
  try {
    const fr = bendFrameOf(vf, vf.bend.dir, flat, M), t = fr ? fr.h1 - fr.h0 : 0, path = fr ? bendPath(vf.bend, fr.X1 - fr.X0, t, fr.off) : null;
    if (fr && path && typeof path !== 'string') {
      const cache = new Map<number, Array<{ x: number; y: number }>>();
      w = { N: [fr.N.x, fr.N.y, fr.N.z], L: [fr.L.x, fr.L.y, fr.L.z], X0: fr.X0, h1: fr.h1, t,
        at: d => { const k = Math.round(d); let pts = cache.get(k); if (!pts) { pts = bendPolyline(path, k, 4); cache.set(k, pts); } return pts; } };
    }
  } catch { w = null; }
  _warps.set(flat, { key, w });
  return w;
}
/** Noktayı bükülmüş panelin yüzeyiyle birlikte kaydırır (yerinde değiştirir). */
function bentShift(pos: Vec3, w: BendWarp): void {
  const u = vdot(pos, w.L) - w.X0, d = Math.min(w.t, Math.max(0, w.h1 - vdot(pos, w.N))), pts = w.at(d), n = pts.length;
  if (n < 2) return;
  let i = 1; while (i < n - 1 && pts[i].x < u) i++;
  const dx = pts[i].x - pts[i - 1].x, y = Math.abs(dx) < 1e-9 ? pts[i].y : pts[i - 1].y + ((pts[i].y - pts[i - 1].y) * (u - pts[i - 1].x)) / dx;   // uçların ötesinde teğet sürer
  const k = y + d;   // düz halde o derinlikteki çizgi y = −d'dedir
  pos[0] += w.N[0] * k; pos[1] += w.N[1] * k; pos[2] += w.N[2] * k;
}
/** Bükülmüş panelin büküm yönündeki AÇINIM boyu: düz haldeki [a, b] aralığının (gövde-yerel, büküm yönü boyunca) dış yüzdeki yay uzunluğu
 *  (parça listesindeki ölçüyle aynı yüz). Uçların ötesi teğet doğrultusunda düz sayılır. */
function bentLength(w: BendWarp, a: number, b: number): number {
  const pts = w.at(0), n = pts.length, u0 = Math.min(a, b) - w.X0, u1 = Math.max(a, b) - w.X0;
  if (n < 2) return u1 - u0;
  const slope = (i: number) => { const dx = pts[i].x - pts[i - 1].x; return Math.abs(dx) < 1e-9 ? 1 : Math.hypot(dx, pts[i].y - pts[i - 1].y) / Math.abs(dx); };
  let len = Math.max(0, Math.min(u1, pts[0].x) - u0) * slope(1) + Math.max(0, u1 - Math.max(u0, pts[n - 1].x)) * slope(n - 1);
  for (let i = 1; i < n; i++) { const lo = Math.max(u0, pts[i - 1].x), hi = Math.min(u1, pts[i].x); if (hi > lo) len += (hi - lo) * slope(i); }
  return len;
}
/** Birleşimin temas düzlemindeki (`s` boyunca, `off` enine) noktasının bükümle kayması. Aynı (s, off)'taki işlemler — iki paneldeki karşılıklı
 *  delikler, cep, donanım — tek parça olarak aynı kadar kayar; birleşimden UZAKTAKİ delik (hareketli rafın pim sırası: rafın üstünde / altında
 *  32 mm aralıklı delikler) kendi yerindeki bombeyle kayar. (Hepsi rafın hizasındaki bombeyle kayınca sıranın uçları panelin arkasından
 *  deliniyordu — Goker, 1 Oca 2027.) */
function bentDelta(j: PanelJoint, s: number, off = 0, /** B'nin yüzündeki işlem: birleşimden B'nin içine mm */ into = 0): Vec3 {
  const base = [0, 1, 2].map(x => j.o[x] + j.along[x] * s + j.t[x] * off) as Vec3, p = [...base] as Vec3, own: Vec3 = [0, 0, 0];
  for (const w of j.bend ?? []) {
    // B'nin KENDİ bükümü (üst panel yanların arasında, boyu yönünde bükülmüş; bükülmüş panelin üstüne yaslanan panel): yüzündeki kam yuvası
    // birleşimden `into` kadar içeridedir ve orada bombe başkadır → kendi yerinde, delindiği yüzün derinliğinde kayar. (Birleşimin
    // hizasındaki bombeyle kayınca yuva panelin yüzeyinden açıkta / içeride kalıyordu.)
    if (into > 0.01 && w === j.bendB) {
      const q0 = [0, 1, 2].map(x => j.o[x] + j.along[x] * s + j.t[x] * j.tB + j.nIn[x] * into) as Vec3, q = [...q0] as Vec3;
      bentShift(q, w);
      for (let x = 0; x < 3; x++) own[x] += q[x] - q0[x];
    } else bentShift(p, w);
  }
  return [p[0] - base[0] + own[0], p[1] - base[1] + own[1], p[2] - base[2] + own[2]];
}
/** Bükülmüş panelin birleşim / rol / bant hesaplarındaki DÜZ görünüşü: düz ayak izi geometri olarak, `curved` işareti olmadan. Öteki paneller
 *  aynen döner. (Bükme panelin katısını değiştirir; kenarları, rolleri ve komşuları düz paneldeki gibidir.) */
export function flatPanelOf<T extends Shape | undefined | null>(panel: T, st: St = useAppStore.getState()): T {
  if (panel && !panel.parameters?.curved) {
    // Bükülmüş komşuya oturtulmuş panel: birleşim oturtulmadan önceki (düz) halinden okunur — iki panel düz halde yüz yüzedir.
    const fit = flatFitGeometry(panel);
    return fit ? ({ ...panel, geometry: fit, ungroovedGeometry: undefined, shapedGeometry: undefined } as T) : panel;
  }
  if (!panel?.parameters?.curved || !bentVfOf(vfOfPanel(panel, st.virtualFaces), st.virtualFaces, st.shapes)?.bend) return panel;
  return { ...panel, geometry: panel.ungroovedGeometry ?? panel.geometry, shapedGeometry: undefined, parameters: { ...panel.parameters, curved: undefined, _bendBase: undefined } } as T;
}
/** BÜKÜLMÜŞ PANELİN ÖLÇÜSÜ (liste satırı, önizleme): büküm yönünde açınım (`arc`), en yönünde düz ölçü (`length`), `axis` = en yönü.
 *  Kesit çizgisinden hesaplanır — ağdan değil: köşeli (çoklu çizgi) bükümde ağın yan yüzü tek eğri yüz olmadığından ağ ölçüsü çıkmıyordu. */
export function bentPanelDims(panel: Shape | undefined | null, st: St = useAppStore.getState()): { arc: number; length: number; axis: THREE.Vector3 } | null {
  if (!panel?.parameters?.curved) return null;
  const vf = bentVfOf(vfOfPanel(panel, st.virtualFaces), st.virtualFaces, st.shapes); if (!vf?.bend) return null;
  const flat = flatPanelOf(panel, st), geo = flat.geometry as THREE.BufferGeometry | undefined, pos = geo?.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (flat === panel || !geo || !pos) return null;
  const w = bendWarpOf(flat, vf, geo); if (!w) return null;
  const L = new THREE.Vector3(...w.L), Wd = new THREE.Vector3(...w.N).cross(L).normalize();
  let l0 = Infinity, l1 = -Infinity, w0 = Infinity, w1 = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), l = x * L.x + y * L.y + z * L.z, ww = x * Wd.x + y * Wd.y + z * Wd.z;
    if (l < l0) l0 = l; if (l > l1) l1 = l; if (ww < w0) w0 = ww; if (ww > w1) w1 = ww;
  }
  return l1 > l0 ? { arc: bentLength(w, l0, l1), length: w1 - w0, axis: Wd } : null;
}
type Range3 = { min: Vec3; max: Vec3; n: number };
interface SlabInfo { box: THREE.Box3; size: Vec3; planes: Array<[Range3, Range3]> }
const _slabCache = new WeakMap<THREE.BufferGeometry, SlabInfo | null>();
/** Levhanın kutusu + kutunun altı düzleminin her birindeki köşelerin kapsamı (gerçek uç yüzü / geniş yüz; çentikli panelde kutudan küçük). */
function slabInfo(geo: THREE.BufferGeometry | undefined): SlabInfo | null {
  if (!geo) return null;
  if (_slabCache.has(geo)) return _slabCache.get(geo)!;
  const box = localBboxOf(geo), pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  let info: SlabInfo | null = null;
  if (box && pos) {
    const mk = (): Range3 => ({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], n: 0 });
    const planes: Array<[Range3, Range3]> = [[mk(), mk()], [mk(), mk()], [mk(), mk()]];
    const lo = box.min.toArray() as Vec3, hi = box.max.toArray() as Vec3, v: Vec3 = [0, 0, 0];
    for (let i = 0; i < pos.count; i++) {
      v[0] = pos.getX(i); v[1] = pos.getY(i); v[2] = pos.getZ(i);
      for (let a = 0; a < 3; a++) for (const side of [0, 1] as const) {
        if (Math.abs(v[a] - (side ? hi[a] : lo[a])) > 0.3) continue;
        const r = planes[a][side]; r.n++;
        for (let k = 0; k < 3; k++) { if (v[k] < r.min[k]) r.min[k] = v[k]; if (v[k] > r.max[k]) r.max[k] = v[k]; }
      }
    }
    info = { box, size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], planes };
  }
  _slabCache.set(geo, info);
  return info;
}
/* GERÇEK TEMAS — B'nin uç yüzü ile A'nın geniş yüzünün AYNI DÜZLEMDEKİ kesişimi (iki panelin de biçim ağından: çizimle verilen radüs, pah,
   çentik dahil). Kapsam aralığı (köşelerin en küçük / en büyük değeri) yüzün İÇİNDEKİ boşluğu görmez: yan panelin köşesine radüs verilince
   ona dayanan üst panelin ucu önde artık boşa bakar, ama yan panelin yüzü hâlâ "boydan boya" görünürdü → bağlayıcı yerinde kalıyordu.
   Temas, birleşim çizgisi boyunca TAM olduğu aralıklara bölünür; her aralık kendi boyuyla ayrı dizilir. */
const _planeTris = new WeakMap<THREE.BufferGeometry, Map<string, Float64Array>>();
/** Ağın `ax = c` düzlemindeki üçgenleri (üç köşesi de düzlemde), birleşim düzleminin 2B çerçevesinde: [boy, kalınlık] × 3 köşe. */
function planeTris(geo: THREE.BufferGeometry, ax: number, c: number, a: number, t: number): Float64Array {
  let m = _planeTris.get(geo);
  if (!m) { m = new Map(); _planeTris.set(geo, m); }
  const key = `${ax}:${c.toFixed(2)}:${a}:${t}`, hit = m.get(key);
  if (hit) return hit;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute, idx = geo.getIndex(), n = idx ? idx.count : pos.count, out: number[] = [];
  const P = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let k = 0; k + 2 < n; k += 3) {
    let on = true;
    for (let v = 0; v < 3 && on; v++) {
      const vi = idx ? idx.getX(k + v) : k + v;
      P[v * 3] = pos.getX(vi); P[v * 3 + 1] = pos.getY(vi); P[v * 3 + 2] = pos.getZ(vi);
      // Pay dar: yayın teğetten çıkan ilk şeridi (köşeleri düzleme 0,2 mm) düzlemde sayılırsa temas teğetin ötesine taşar.
      if (Math.abs(P[v * 3 + ax] - c) > 0.05) on = false;
    }
    if (on) for (let v = 0; v < 3; v++) out.push(P[v * 3 + a], P[v * 3 + t]);
  }
  const arr = new Float64Array(out);
  m.set(key, arr);
  return arr;
}
/** Üçgenlerin `boy = x` doğrusundaki kesiti: kalınlık ekseninde birleştirilmiş aralıklar. */
function sectionAt(tris: Float64Array, x: number): Array<[number, number]> {
  const iv: Array<[number, number]> = [];
  for (let k = 0; k + 5 < tris.length; k += 6) {
    let lo = Infinity, hi = -Infinity;
    for (let e = 0; e < 3; e++) {
      const x0 = tris[k + e * 2], y0 = tris[k + e * 2 + 1], x1 = tris[k + ((e + 1) % 3) * 2], y1 = tris[k + ((e + 1) % 3) * 2 + 1];
      if ((x0 - x) * (x1 - x) > 0 || x0 === x1) continue;
      const y = y0 + (y1 - y0) * (x - x0) / (x1 - x0);
      if (y < lo) lo = y; if (y > hi) hi = y;
    }
    if (hi > lo) iv.push([lo, hi]);
  }
  iv.sort((p, q) => p[0] - q[0]);
  const out: Array<[number, number]> = [];
  for (const r of iv) { const last = out[out.length - 1]; if (last && r[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], r[1]); else out.push([r[0], r[1]]); }
  return out;
}
const commonLen = (p: Array<[number, number]>, q: Array<[number, number]>): number => {
  let s = 0;
  for (const u of p) for (const w of q) s += Math.max(0, Math.min(u[1], w[1]) - Math.max(u[0], w[0]));
  return s;
};
/** Temasın TAM olduğu aralıklar ([a0, a1] içinde, boy ekseninde). İki yüzün köşe hizaları arasındaki her dilimde temas kalınlığı iki uçta
 *  ölçülür; kalınlık en büyük temas kalınlığına (0,01 mm payla) eşitse tamdır. Yalnız bir ucu tam olan dilimde (pahın / yayın kalınlık
 *  bandını kestiği yer köşe değildir) sınır ikiye bölmeyle bulunur. En büyük temas B kalınlığının %60'ından azsa birleşim yok; 10 mm'den
 *  kısa aralık atılır. */
function contactIntervals(bTris: Float64Array, aTris: Float64Array, a0: number, a1: number, tB: number): Array<[number, number]> {
  const cuts = [a0, a1];
  for (const tr of [bTris, aTris]) for (let k = 0; k < tr.length; k += 2) if (tr[k] > a0 + 0.01 && tr[k] < a1 - 0.01) cuts.push(tr[k]);
  cuts.sort((p, q) => p - q);
  const xs: number[] = [];
  for (const x of cuts) if (!xs.length || x - xs[xs.length - 1] > 0.01) xs.push(x);
  if (xs.length < 2) return [];
  const E = 1e-4, covAt = (x: number) => commonLen(sectionAt(bTris, x), sectionAt(aTris, x));
  const ends: Array<[number, number]> = [];
  let best = 0;
  for (let k = 0; k + 1 < xs.length; k++) {
    const c: [number, number] = [covAt(xs[k] + E), covAt(xs[k + 1] - E)];
    ends.push(c);
    best = Math.max(best, c[0], c[1]);
  }
  if (best < tB * 0.6) return [];
  const thr = best - 0.01, out: Array<[number, number]> = [];
  const add = (lo: number, hi: number) => {
    if (hi - lo < 0.011) return;
    const last = out[out.length - 1];
    if (last && Math.abs(last[1] - lo) < 0.011) last[1] = hi; else out.push([lo, hi]);
  };
  for (let k = 0; k < ends.length; k++) {
    const f0 = ends[k][0] >= thr, f1 = ends[k][1] >= thr;
    if (f0 && f1) { add(xs[k], xs[k + 1]); continue; }
    if (!f0 && !f1) continue;
    // Tam uçtan öbür uca: temasın tam kaldığı son nokta (köşe hizasına 0,5 mm'den yakınsa o hizaya oturur — teğet yayın başlangıcı).
    let full = f0 ? xs[k] + E : xs[k + 1] - E, part = f0 ? xs[k + 1] - E : xs[k] + E;
    for (let it = 0; it < 40 && Math.abs(part - full) > 1e-3; it++) { const m = (full + part) / 2; if (covAt(m) >= thr) full = m; else part = m; }
    if (f0) add(xs[k], full - xs[k] < 0.5 ? xs[k] : full); else add(xs[k + 1] - full < 0.5 ? xs[k + 1] : full, xs[k + 1]);
  }
  return out.filter(r => r[1] - r[0] >= 10);
}
/* KUTUNUN İÇİNDEKİ UÇ YÜZÜ: basamaklı uç — "yüzeyin şeklini al" ile komşunun çizim boşluğuna uzamış panelde (dil) asıl dayanma yüzü kutu
   düzleminde değil dilin dibindedir. `ax = c` düzleminde, dış yönü `s` olan üçgenlerin köşe kapsamı (slabInfo'nun kutu düzlemi kaydıyla eş). */
const _endAt = new WeakMap<THREE.BufferGeometry, Map<string, Range3>>();
function endRangeAt(geo: THREE.BufferGeometry, ax: number, c: number, s: number): Range3 {
  let m = _endAt.get(geo);
  if (!m) { m = new Map(); _endAt.set(geo, m); }
  const key = `${ax}:${c.toFixed(2)}:${s}`, hit = m.get(key);
  if (hit) return hit;
  const r: Range3 = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], n: 0 };
  const pos = geo.getAttribute('position') as THREE.BufferAttribute, idx = geo.getIndex(), n = idx ? idx.count : pos.count;
  const P = [0, 0, 0, 0, 0, 0, 0, 0, 0], u = (ax + 1) % 3, w = (ax + 2) % 3;
  for (let k = 0; k + 2 < n; k += 3) {
    let on = true;
    for (let v = 0; v < 3 && on; v++) {
      const vi = idx ? idx.getX(k + v) : k + v;
      P[v * 3] = pos.getX(vi); P[v * 3 + 1] = pos.getY(vi); P[v * 3 + 2] = pos.getZ(vi);
      if (Math.abs(P[v * 3 + ax] - c) > 0.05) on = false;
    }
    if (!on) continue;
    // Üçgenin dış yönü (sarım): yalnız `s` yönüne bakan yüz uçtur (aynı düzlemdeki ters yüz — çentik tavanı — sayılmaz).
    const nrm = (P[3 + u] - P[u]) * (P[6 + w] - P[w]) - (P[3 + w] - P[w]) * (P[6 + u] - P[u]);
    if (nrm * s <= 0) continue;
    for (let v = 0; v < 3; v++) { r.n++; for (let q = 0; q < 3; q++) { const x = P[v * 3 + q]; if (x < r.min[q]) r.min[q] = x; if (x > r.max[q]) r.max[q] = x; } }
  }
  m.set(key, r);
  return r;
}
const unit = (axis: number, sign: number): Vec3 => { const v: Vec3 = [0, 0, 0]; v[axis] = sign; return v; };
const overlap = (a0: number, a1: number, b0: number, b1: number): [number, number] => [Math.max(a0, b0), Math.min(a1, b1)];
/** B yüzü işlemlerinin varsayılan tarafı = GÖRÜNMEYEN yüz: üst panel / üst kayıtta üst · öteki yataylarda alt · önsel panellerde arka;
 *  yan panellerde gövdenin dışına bakan yüz (tam ortadaki dikme: sol). Kenar kuralındaki `flipFace` — ya da panelin kendi `connectorFlip`
 *  kaydı — öteki yüze çevirir. Arayüzdeki yüz adları buna göre verilir (holeFaceOptions). */
function hiddenFaceRole(type: PanelTypeId, plane: Exclude<PanelPlane, 'any'>, body: Shape, box: THREE.Box3, thin: number, st: St): PanelEdgeDir {
  if (plane === 'horizontal') return type === 'top' || type.startsWith('top') ? 'top' : 'bottom';
  if (plane === 'frontal') return 'rear';
  const bb = bodyBoxOf(body), c = (box.min.getComponent(thin) + box.max.getComponent(thin)) / 2, bc = bb ? (bb.min.getComponent(thin) + bb.max.getComponent(thin)) / 2 : c;
  return Math.abs(c - bc) < 1 ? 'left' : roleOfDir(body, unit(thin, c > bc ? 1 : -1), st, boxCenterV(box));
}
const _jointCache = new Map<string, { sig: string; joints: PanelJoint[] }>();
/** Arkalıkla birleşimde bağlayıcı yalnız KALIN arkalıkta (mm; 18'lik levha — ölçü yuvarlaması payıyla). İnce arkalık çakılır / kanala girer. */
export const BACK_CONNECTOR_MIN_T = 17.5;
/** İki kutu gerçekten kesişiyor mu (her eksende `tol`'dan fazla). */
const boxesCut = (a: CavityBox, b: CavityBox, tol = 0.05): boolean => [0, 1, 2].every(k => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]) > tol);
/** Gövdenin tüm birleşimleri (kural + temas). Sonuç panel geometrileri / tipler / kütüphane değişene kadar saklanır. */
export function bodyJoints(bodyId: string, st: St = useAppStore.getState()): PanelJoint[] {
  const cfg = st.panelTypeConfig;
  if (!st.connectors.length || !st.connectorLayouts.length || !Object.values(cfg.rules ?? {}).some(ruleHasGroup)) return [];
  const body = shapeById(bodyId, st.shapes); if (!body) return [];
  const slabs = st.shapes.filter(s => s.type === 'panel' && s.parameters?.parentShapeId === bodyId && !isDoorPanel(s)).map(s => flatPanelOf(s, st)).filter(s => !s.parameters?.curved && !panelHasRotation(s))
    .map(p => {
      // Biçim ağı: çizimle biçimlenmiş panelde birleşim panelin GERÇEK kenarından okunur (çizim öncesi ayak izinden değil).
      const vf = vfOfPanel(p, st.virtualFaces), geo = outlineGeometry(p), info = slabInfo(geo); if (!vf || !info) return null;
      // Kalınlık ekseni: VF normali (dar şeritte en küçük ölçü kalınlık olmayabilir); belirsizse en küçük ölçü.
      const na = vf.normal.map(Math.abs), byN = na.indexOf(Math.max(...na));
      const thin = na[byN] > 0.9 ? byN : info.size.indexOf(Math.min(...info.size));
      // Hareketli rafın yan boşluğu: rafın ucu yan panele bu kadar uzaktan da birleşir (bkz. A döngüsü).
      const gap = groupClearanceOf(groupOfVf(vf, st), st)?.side ?? 0;
      return { p, vf, info, thin, geo: geo!, uuid: geo!.uuid, type: panelTypeOf(vf, st), back: !!vf.backGroupId, gap, warp: bendWarpOf(p, vf, geo!) };
    }).filter((x): x is NonNullable<typeof x> => !!x);
  // Arkalık kanalları (panel başına bir kez): kanal açılan birleşime bağlayıcı atılmaz.
  const grooves = new Map<string, CavityBox[]>();
  const groovesOf = (p: Shape): CavityBox[] => grooves.get(p.id) ?? grooves.set(p.id, backGrooveCuttersFor(p)).get(p.id)!;
  // İmzada panelin elle set seçimi de var (setlerin içeriği ve varsayılanı `connectorLayouts` ile zaten imzada).
  const picks = (vf: VirtualFace) => `${CONNECTOR_GROUPS.map(g => panelSetPick(vf, g.key, st) ?? (panelSetPick(vf, g.key, st) === null ? '-' : '')).join('/')}/${panelFlipPick(vf, st) ?? ''}/${vf.connectorEdges ? JSON.stringify(vf.connectorEdges) : ''}`;
  const sig = `${slabs.map(s => `${s.p.id}:${s.uuid}:${s.type}:${picks(s.vf)}:${s.gap}${s.warp ? `:${JSON.stringify(bentVfOf(s.vf)?.bend)}` : ''}`).join('|')}#${JSON.stringify(cfg.rules ?? {})}#${st.connectors.map(c => c.id).join(',')}#${JSON.stringify(st.connectorLayouts)}#${bodyFrontAxis(body, st).facing}#${JSON.stringify(bodyFaceRolesOf(body))}#${JSON.stringify(st.backGroups.filter(g => g.shapeId === bodyId))}`;
  const hit = _jointCache.get(bodyId);
  if (hit && hit.sig === sig) {
    // Bağlayıcının içeriği (delik / model) değişmiş olabilir: nesne güncel listeden yeniden bağlanır.
    return hit.joints.map(j => ({ ...j, connector: st.connectors.find(c => c.id === j.connector.id) ?? j.connector }));
  }
  const joints: PanelJoint[] = [];
  for (const B of slabs) {
    const typeRule = B.type ? cfg.rules?.[B.type] : undefined, edges = typeRule?.edges;
    if (!B.type || !typeRule || !ruleHasGroup(typeRule)) continue;
    const bc = boxCenterV(B.info.box);
    const plane = PLANE_OF_ROLE[roleOfDir(body, unit(B.thin, 1), st, bc)];
    const faceRoles: [PanelEdgeDir, PanelEdgeDir] = [roleOfDir(body, unit(B.thin, 1), st, bc), roleOfDir(body, unit(B.thin, -1), st, bc)];
    for (const i of [0, 1, 2]) if (i !== B.thin) for (const s of [1, -1]) {
      // Kenarın ortası (rol konuma bağlı — L gövdede aynı yöne bakan yüzlerin rolü farklı olabilir).
      const ec: Vec3 = [...bc]; ec[i] = s > 0 ? B.info.box.max.getComponent(i) : B.info.box.min.getComponent(i);
      const role = roleOfDir(body, unit(i, s), st, ec);
      // Kenarın grubu → PANELİN o kenardaki seti (kenar-özel seçim → panelin seti → varsayılan) → satırları (bağlayıcısı olanlar); satır kimliği birleşim anahtarına girer. Boy aralığı temas
      // boyu belli olunca elenir.
      const listOf = (rs: EdgeConnectorRule[]) => rs.flatMap(rule => (panelEdgeSetOf(B.vf, role, rule.group!, st)?.lines ?? [])
        .map(line => ({ rule, line, conn: st.connectors.find(c => c.id === line.connectorId) }))).filter(x => !!x.conn);
      // ÇENTİK ucu (A'nın yüzü B'nin kutusunun içinde) kendi kuralını okur; kaydı yoksa ana kenarınkini.
      const list = listOf(rulesIn(edges, role)), notchOwn = typeRule.notch?.[role], listN = notchOwn ? listOf(notchList(notchOwn)) : list;
      if (!list.length && !listN.length) continue;
      const end0 = B.info.planes[i][s > 0 ? 1 : 0];
      const c0 = s > 0 ? B.info.box.max.getComponent(i) : B.info.box.min.getComponent(i), a = [0, 1, 2].find(k => k !== i && k !== B.thin)!;
      // Dizilim yönü: kenarın bitiş ucunun rolüne bakan eksen yönü (derinlikte önden arkaya …).
      const endRole = EDGE_ENDS[plane][role]?.[1];
      const aSign = roleOfDir(body, unit(a, 1), st, ec) === endRole ? 1 : roleOfDir(body, unit(a, -1), st, ec) === endRole ? -1 : 1;
      // Kolon / kiriş panelinde görünmeyen yüz = kolona / kirişe bakan yüz (panelin oturduğu gövde yüzünün dış yönü).
      const want = hiddenFaceRole(B.type, plane, body, B.info.box, B.thin, st);
      const hidden = TYPE_BY_ID.get(baseTypeOf(B.type))?.group === 'boxing' ? (B.vf.normal[B.thin] >= 0 ? 1 : -1) : faceRoles[0] === want ? 1 : faceRoles[1] === want ? -1 : 1;
      for (const A of slabs) {
        if (A === B || A.thin !== i) continue;
        const faceAt = s > 0 ? A.info.box.min.getComponent(i) : A.info.box.max.getComponent(i);
        // B'nin ucu kutu düzlemindedir; A'nın yüzü B'nin kutusunun İÇİNDEYSE (basamaklı uç: dil komşunun boşluğuna uzamış) o düzlemdeki uç yüzü.
        let end = end0, c = c0, inner = false, at = c0;
        // YAN BOŞLUKLU hareketli raf: ucu A'nın yüzünden `gap` kadar geride — birleşir, çerçeve A'nın yüzüne alınır (delik / pim yüzde).
        const gapped = B.gap > 0 && (faceAt - c0) * s > 0.6 && (faceAt - c0) * s <= B.gap + 0.6;
        if (gapped) at = faceAt;
        else if (Math.abs(faceAt - c0) > 0.6) {
          if (!(faceAt > B.info.box.min.getComponent(i) + 0.6 && faceAt < B.info.box.max.getComponent(i) - 0.6)) continue;
          end = endRangeAt(B.geo, i, faceAt, s); c = faceAt; at = faceAt; inner = true;
        }
        const use = inner ? listN : list;
        if (end.n < 3 || !use.length) continue;
        const tB = end.max[B.thin] - end.min[B.thin];
        const face = A.info.planes[i][s > 0 ? 0 : 1]; if (face.n < 3) continue;
        const tOv = overlap(end.min[B.thin], end.max[B.thin], face.min[B.thin], face.max[B.thin]), aOv = overlap(end.min[a], end.max[a], face.min[a], face.max[a]);
        if (tOv[1] - tOv[0] < tB * 0.6 || aOv[1] - aOv[0] < 10) continue;
        // ARKALIK: bağlayıcı yalnız kalın (18) arkalıkla DÜZ birleşimde — birleşimde kanal açılıyorsa (kanallı kenar / derz) atılmaz.
        if (B.back || A.back) {
          const bk = B.back ? B : A, other = B.back ? A : B;
          if (bk.info.size[bk.thin] < BACK_CONNECTOR_MIN_T) continue;
          const zone: CavityBox = { min: [0, 0, 0], max: [0, 0, 0] };
          zone.min[i] = c - 1; zone.max[i] = c + 1;
          zone.min[B.thin] = tOv[0] - 1; zone.max[B.thin] = tOv[1] + 1;
          zone.min[a] = aOv[0]; zone.max[a] = aOv[1];
          const solid: CavityBox = { min: other.info.box.min.toArray() as Vec3, max: other.info.box.max.toArray() as Vec3 };
          if (!other.back && groovesOf(other.p).some(g => boxesCut(g, zone) && boxesCut(g, solid))) continue;
        }
        // Gerçek temas aralıkları (iki panelin biçiminden); her aralık kendi başlangıcından, kendi boyuyla dizilir. Dizilim yönünde sıralı.
        const ivs = contactIntervals(planeTris(B.geo, i, c, a, B.thin), planeTris(A.geo, i, faceAt, a, B.thin), aOv[0], aOv[1], tB);
        if (aSign < 0) ivs.reverse();
        ivs.forEach((iv, n) => {
          const o: Vec3 = [0, 0, 0];
          o[i] = at; o[B.thin] = (end.min[B.thin] + end.max[B.thin]) / 2; o[a] = aSign > 0 ? iv[0] : iv[1];
          const length = round1(iv[1] - iv[0]);
          for (const { rule, line, conn } of use) {
            if (!lineApplies(line, length)) continue;
            const positions = linePositions(line, length); if (!positions.length) continue;
            joints.push({
              key: `${B.p.id}|${role}|${A.p.id}|${line.id}${n ? `~${n}` : ''}`, bId: B.p.id, aId: A.p.id, connector: conn!, o, along: unit(a, aSign), nIn: unit(i, -s),
              t: unit(B.thin, hidden * (panelEdgeFlip(B.vf, role, !!rule.flipFace, st) ? -1 : 1)), length, tB: round1(tB), tA: round1(A.info.size[i]), positions, ...(inner ? { notch: true } : {}),
              ...(A.warp || B.warp ? { bend: [A.warp, B.warp].filter((w): w is BendWarp => !!w) } : {}), ...(B.warp ? { bendB: B.warp } : {}),
            });
          }
        });
      }
    }
  }
  if (_jointCache.size > 40) _jointCache.clear();
  _jointCache.set(bodyId, { sig, joints });
  return joints;
}
/** Bağlayıcı yüzey noktası → gövde-yerel konum + yüzeyin DIŞ normali (`s` = birleşim başlangıcından bağlayıcı noktasına mm). */
export function jointSurfacePoint(j: PanelJoint, s: number, surface: ConnSurface, along: number, across: number, fromFace = false): { pos: Vec3; normal: Vec3 } {
  const k = s + along, off = surface === 'bFace' ? j.tB / 2 : fromFace ? j.tB / 2 - across : across, into = surface === 'bFace' ? across : 0;
  const pos = [0, 1, 2].map(x => j.o[x] + j.along[x] * k + j.t[x] * off + j.nIn[x] * into) as Vec3;
  // B'nin yüzündeki işlem (kam yuvası) birleşimin ekseniyle, ötekiler kendi yerleriyle kayar (karşılıklı delikler aynı `off`'tadır).
  if (j.bend) { const d = bentDelta(j, k, surface === 'bFace' ? 0 : off, surface === 'bFace' ? into : 0); pos[0] += d[0]; pos[1] += d[1]; pos[2] += d[2]; }
  return { pos, normal: surface === 'bFace' ? j.t : surface === 'bEdge' ? (j.nIn.map(v => -v) as Vec3) : j.nIn };
}
/** Kesici katı (pocket / line): anahtar (önbellek imzası), kaba kutu (eleme) ve tembel kurucu. */
/** Pocket / line katısı: kesici TARİFİ (düz veri — kesim işçisine de gider, bkz. CutWorker.ToolSpec). */
export interface ConnSolidCut { key: string; box: CavityBox; spec: ToolSpec }
const CONN_MOUTH = 1;
const keyOf = (...v: Array<number | string | Vec3>) => v.map(x => (Array.isArray(x) ? x.map(round1).join(',') : typeof x === 'number' ? round1(x) : x)).join('|');
function boxAround(pts: Vec3[], pad: number): CavityBox {
  const b = new THREE.Box3().setFromPoints(pts.map(p => new THREE.Vector3(...p))).expandByScalar(pad);
  return { min: b.min.toArray() as Vec3, max: b.max.toArray() as Vec3 };
}
/** Tek bağlayıcı noktasının (`s` = birleşim başından mm, `k` = sıra) kesicileri — panelin o birleşimdeki görevine göre (B: yüz + uç, A: temas
 *  yüzü). `j` gerçek birleşim ya da KANONİK birleşim (`canonJoint`) olabilir: geometri yalnız birleşimin çerçevesinden okunur. */
function pointCuts(j: PanelJoint, s: number, k: number, isB: boolean, isA: boolean, out: { holes: HoleCutter[]; solids: ConnSolidCut[] }): void {
  const mine = (sf: ConnSurface) => (sf === 'aFace' ? isA : isB);
  const limitOf = (sf: ConnSurface) => (sf === 'bFace' ? j.tB : sf === 'aFace' ? j.tA : Infinity);
  const depthOf = (sf: ConnSurface, d: number) => (d >= limitOf(sf) - 1e-6 ? limitOf(sf) + CONN_MOUTH : d);
  const conn = connEff(j.connector);
  for (const h of conn.holes) {
    if (!mine(h.surface) || !(h.diameter > 0) || !(h.depth > 0)) continue;
    const sp = jointSurfacePoint(j, s, h.surface, h.along, h.across, h.fromFace), dir = sp.normal.map(v => -v) as Vec3;
    out.holes.push(holeCutterOf({ center: sp.pos, dir, radius: h.diameter / 2, depth: depthOf(h.surface, h.depth) }, [0, 0, 0], `${j.key}#${k}:${h.id}`,
      { kind: 'connector', connectorId: j.connector.id, holeId: h.id, joint: j.key, index: k }));
  }
  for (const op of conn.ops) {
    if (!mine(op.surface) || !(op.depth > 0)) continue;
    const depth = depthOf(op.surface, op.depth), at = (x: number, y: number) => jointSurfacePoint(j, s, op.surface, x, y);
    const nOut = at(0, 0).normal, dir = nOut.map(v => -v) as Vec3;
    const lifted = (p: Vec3): Vec3 => [p[0] + nOut[0] * CONN_MOUTH, p[1] + nOut[1] * CONN_MOUTH, p[2] + nOut[2] * CONN_MOUTH];
    const cyl = (c: { x: number; y: number }, r: number) => {
      const p = at(c.x, c.y).pos;
      out.solids.push({ key: keyOf('c', p, r, depth, dir), box: boxAround([lifted(p), [p[0] + dir[0] * depth, p[1] + dir[1] * depth, p[2] + dir[2] * depth]], r),
        spec: { k: 'cyl', start: lifted(p), dir, r, len: depth + CONN_MOUTH } });
    };
    const prism = (poly: Array<{ x: number; y: number }>) => {
      const pts = poly.map(q => at(q.x, q.y).pos);
      out.solids.push({ key: keyOf('p', ...pts, depth, dir), box: boxAround([...pts.map(lifted), ...pts.map(p => [p[0] + dir[0] * depth, p[1] + dir[1] * depth, p[2] + dir[2] * depth] as Vec3)], 0.01),
        spec: { k: 'prism', pts, nOut, lift: CONN_MOUTH, len: depth } });
    };
    op.shapes.forEach(sh => {
      if (op.type === 'pocket') {
        if (sh.t === 'circle') cyl(sh.c, sh.r);
        else if (sh.t === 'pline' && connShapeClosed(sh) && sh.v.length >= 3) prism(sh.v);
        return;
      }
      // LINE: takım yolu — her doğru parçası `width` eninde dikdörtgen, köşe / uçlarda takım çapında silindir; dairede halka.
      const w = op.width; if (!(w > 0)) return;
      if (sh.t === 'circle') {
        const p = at(sh.c.x, sh.c.y).pos, rOut = sh.r + w / 2, rIn = sh.r - w / 2;
        out.solids.push({ key: keyOf('r', p, rOut, rIn, depth, dir), box: boxAround([lifted(p), [p[0] + dir[0] * depth, p[1] + dir[1] * depth, p[2] + dir[2] * depth]], rOut),
          spec: { k: 'ring', start: lifted(p), dir, rOut, rIn, len: depth + CONN_MOUTH } });
        return;
      }
      const pts = connShapePoints(sh);
      for (let q = 0; q + 1 < pts.length; q++) {
        const a = pts[q], b = pts[q + 1], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy); if (l < 1e-6) continue;
        const ox = (-dy / l) * (w / 2), oy = (dx / l) * (w / 2);
        prism([{ x: a.x + ox, y: a.y + oy }, { x: b.x + ox, y: b.y + oy }, { x: b.x - ox, y: b.y - oy }, { x: a.x - ox, y: a.y - oy }]);
      }
      (connShapeClosed(sh) ? pts.slice(0, -1) : pts).forEach(c => cyl(c, w / 2));
    });
  }
}
/* BİRİM ARAÇ — hız: bir bağlayıcı noktasının araçları çoğu zaman birbirini keser (kam yuvası Ø15 ↔ mil kanalı Ø8, line operasyonunun
   dikdörtgeni ↔ uç silindirleri). OCC boolean'ı araç–araç kesişimini HER noktada, HER üretimde yeniden çözüyordu: silindir × silindir çifti
   başına ~110 ms (ölçüldü; 12 araçlı alt panel 680 ms, aynı delikler birbirini kesmeyince 55 ms). Çözüm: noktanın araçları KANONİK
   çerçevede bir kez birleştirilir (fuse) ve saklanır; her noktaya katı dönüşümle (taşı + döndür) kopyalanır → panel kesimi yalnız
   düzlem × silindir çözer. Kanonik çerçeve: e1 = birleşim yönü (el yönü ters birleşimde −e1) · e2 = B'nin işlenen yüzü · e3 = A'dan B'nin içine. */
export interface ConnUnitCut {
  /** İçerik anahtarı (kanonik geometri): aynı anahtar = aynı birleşik araç (motor önbelleği). */
  key: string;
  /** Kanonik → gövde-yerel katı dönüşüm, satır satır 3 × 4 (gp_Trsf.SetValues sırası). */
  m: number[];
  box: CavityBox;
  /** Kanonik çerçevedeki parçalar (araç ilk kez kurulurken). */
  canon: { holes: HoleCutter[]; solids: ConnSolidCut[] };
  /** Aynı noktanın gövde-yerel kesicileri: birim kurulamazsa tek tek kesilir. */
  real: { holes: HoleCutter[]; solids: ConnSolidCut[] };
}
type CanonUnit = { key: string; holes: HoleCutter[]; solids: ConnSolidCut[] };
const _canonCache = new WeakMap<Connector, Map<string, CanonUnit>>();
/** Bağlayıcının kanonik birimi (görev + el yönü + kalınlıklar başına bir kez; bağlayıcı kaydedilince nesnesi değişir → kendiliğinden yenilenir). */
function canonUnit(j: PanelJoint, isB: boolean, hand: 1 | -1): CanonUnit {
  let byConn = _canonCache.get(j.connector);
  if (!byConn) { byConn = new Map(); _canonCache.set(j.connector, byConn); }
  const id = `${isB ? 'B' : 'A'}|${hand}|${j.tB}|${j.tA}`;
  let u = byConn.get(id);
  if (!u) {
    const jc: PanelJoint = { ...j, key: 'u', o: [0, 0, 0], along: [hand, 0, 0], t: [0, 1, 0], nIn: [0, 0, 1], bend: undefined, bendB: undefined };
    const parts = { holes: [] as HoleCutter[], solids: [] as ConnSolidCut[] };
    pointCuts(jc, 0, 0, isB, !isB, parts);
    u = { key: `${parts.holes.map(h => h.key).join(';')}~${parts.solids.map(c => c.key).join(';')}`, ...parts };
    byConn.set(id, u);
  }
  return u;
}
/** Kesicinin taşınabilir tarifi (delik silindiri · pocket / line katısı · birim araç). */
export const holeSpec = (c: HoleCutter): ToolSpec => ({ k: 'cyl', start: c.start, dir: c.dir, r: c.radius, len: c.length });
export const unitSpec = (u: ConnUnitCut): ToolSpec => ({
  k: 'unit', key: u.key, m: u.m,
  parts: [...u.canon.holes.map(holeSpec), ...u.canon.solids.map(c => c.spec)], fallback: [...u.real.holes.map(holeSpec), ...u.real.solids.map(c => c.spec)],
});
export interface PanelConnectorCuts {
  /** Tüm delikler (delik kaydı + imza) ve tüm pocket / line katıları (imza). */
  holes: HoleCutter[]; solids: ConnSolidCut[];
  /** KESİM ARAÇLARI: çok parçalı noktalar birim olarak, tek parçalı noktalar `loose` içinde tek tek. */
  units: ConnUnitCut[]; loose: { holes: HoleCutter[]; solids: ConnSolidCut[] };
}
const boxUnion = (boxes: CavityBox[]): CavityBox => ({
  min: [0, 1, 2].map(a => Math.min(...boxes.map(b => b.min[a]))) as Vec3, max: [0, 1, 2].map(a => Math.max(...boxes.map(b => b.max[a]))) as Vec3,
});
/** Panelin bağlayıcı kesicileri: B olduğu birleşimlerde yüz + uç işlemleri, A olduğu birleşimlerde temas yüzü işlemleri.
 *  Delikler `HoleCutter` (panelin delik kaydına girer); pocket / line katıları ayrı. Derinlik malzemeyi aşarsa boydan boya. */
export function connectorCutsFor(panel: Shape, st: St = useAppStore.getState()): PanelConnectorCuts {
  const out: PanelConnectorCuts = { holes: [], solids: [], units: [], loose: { holes: [], solids: [] } };
  const bodyId = panel.parameters?.parentShapeId as string | undefined; if (!bodyId) return out;
  const rowJoints: PanelJoint[] = [];
  for (const j of bodyJoints(bodyId, st)) {
    const isB = j.bId === panel.id, isA = j.aId === panel.id; if (!isB && !isA) continue;
    if (isA) rowJoints.push(j);
    // El yönü: (birleşim yönü, işlenen yüz, içe yön) üçlüsü sol-elliyse kanonik birim ayna kurulur (dönüşüm katı kalır).
    const [A, T, N] = [j.along, j.t, j.nIn];
    const det = A[0] * (T[1] * N[2] - T[2] * N[1]) - A[1] * (T[0] * N[2] - T[2] * N[0]) + A[2] * (T[0] * N[1] - T[1] * N[0]);
    const hand: 1 | -1 = det < 0 ? -1 : 1;
    j.positions.forEach((s, k) => {
      const real = { holes: [] as HoleCutter[], solids: [] as ConnSolidCut[] };
      pointCuts(j, s, k, isB, isA, real);
      out.holes.push(...real.holes); out.solids.push(...real.solids);
      if (real.holes.length + real.solids.length < 2) { out.loose.holes.push(...real.holes); out.loose.solids.push(...real.solids); return; }
      const canon = canonUnit(j, isB, hand), dl = j.bend ? bentDelta(j, s) : [0, 0, 0], p = [0, 1, 2].map(x => j.o[x] + A[x] * s + dl[x]);
      out.units.push({
        key: canon.key, canon, real,
        m: [0, 1, 2].flatMap(r => [hand * A[r], T[r], N[r], p[r]]),
        box: boxUnion([...real.holes.map(holeCutterBox), ...real.solids.map(c => c.box)]),
      });
    });
  }
  if (rowJoints.length) addPinRowHoles(rowJoints, out, st);
  return out;
}

/* ───────── HAREKETLİ RAF: PİM DELİĞİ SIRASI ─────────
   Hareketli rafın (tipi hareketli raf olan raf grubu) yan paneldeki pim delikleri yukarı / aşağı çoğaltılır: bağlayıcının A yüzü delikleri,
   aynı birleşim noktasında dikey kaydırılarak. 'count' = her rafın deliğinden `up` / `down` delik · 'span' = grubun hacminde alttan / üstten pay
   bırakılıp `pitch` aralıklı tam sıra (raflar bu deliklere oturur — PanelGroupService.solveGroup). Aynı yere düşen delik bir kez kesilir
   (iki raf aynı sırayı paylaşır, rafın kendi deliği sıradadır). Kanonik birim önbelleğine girmez (rafa göre değişir): tek tek kesilir. */
export const isAdjustableShelfType = (t: PanelTypeId | null | undefined): boolean => !!t && (panelTypeDef(t)?.base ?? t) === 'adjustableShelf';
/** Grubun pim sırası: yalnız tipi hareketli raf olan RAF grubunda (kaydı yoksa varsayılan sıra). */
export function pinRowOf(g: PanelGroup | undefined): PinRow | null {
  if (!g || g.kind !== 'shelf' || !isAdjustableShelfType(groupPanelType(g))) return null;
  return g.pinRow ?? DEFAULT_PIN_ROW;
}
/** 'span' kipinde sıranın delik merkezleri (gövde-yerel dikey, alttan yukarı). */
export function pinRowLevels(row: PinRow, cav: CavityBox): number[] {
  const pitch = Math.max(5, row.pitch), lo = cav.min[1] + Math.max(0, row.bottom), hi = cav.max[1] - Math.max(0, row.top), out: number[] = [];
  for (let y = lo; y <= hi + 1e-6 && out.length < 500; y += pitch) out.push(round1(y));
  return out;
}
/** Hareketli raf grubunun pim deliği merkezinin rafın ALT yüzünden aşağı düşüşü (mm): grubun Movable setinin ilk bağlayıcısının ilk A yüzü
 *  deliğinden (işlenen yüz = alt). Raflar sıraya oturtulurken kullanılır; bağlayıcı yoksa 0. */
export function groupPinDrop(g: PanelGroup, st: St = useAppStore.getState()): number {
  const own = g.connectorSets?.movable, pick = own !== undefined ? own : bodySetPick(g.shapeId, 'movable', st);
  if (pick === null) return 0;
  const set = (pick ? setsOfGroup('movable', st.connectorLayouts).find(x => x.id === pick) : undefined) ?? defaultSetOf('movable', st.connectorLayouts);
  const conn = set ? setConnectors(set, st)[0] : undefined, h = conn ? connEff(conn).holes.find(x => x.surface === 'aFace') : undefined;
  if (!h) return 0;
  return h.fromFace ? -h.across : h.across - g.thickness / 2;
}
function addPinRowHoles(joints: PanelJoint[], out: PanelConnectorCuts, st: St): void {
  const have = new Set(out.holes.map(h => h.key));
  for (const j of joints) {
    const tY = Math.round(j.t[1]); if (!tY) continue;   // yalnız yatay raf (t dikey)
    const vf = vfOfPanel(shapeById(j.bId, st.shapes)!, st.virtualFaces), g = vf ? groupOfVf(vf, st) : undefined, row = pinRowOf(g);
    if (!row || !g) continue;
    const pitch = Math.max(5, row.pitch), levels = row.mode === 'span' ? pinRowLevels(row, g.cavity) : [];
    const conn = connEff(j.connector);
    j.positions.forEach((s, k) => {
      for (const h of conn.holes) {
        if (h.surface !== 'aFace' || !(h.diameter > 0) || !(h.depth > 0)) continue;
        const base = jointSurfacePoint(j, s, 'aFace', h.along, h.across, h.fromFace), dir = base.normal.map(v => -v) as Vec3;
        // Yukarı = +Y: across t yönünde (işlenen yüzden ölçülüyse ters) — u mm yukarı için kayma.
        const shift = (u: number) => h.across + (h.fromFace ? -1 : 1) * u * tY;
        const ups = row.mode === 'span' ? levels.map(y => round1(y - base.pos[1])).filter(u => Math.abs(u) > 0.5)
          : [...Array.from({ length: Math.max(0, Math.round(row.up)) }, (_, n) => (n + 1) * pitch), ...Array.from({ length: Math.max(0, Math.round(row.down)) }, (_, n) => -(n + 1) * pitch)];
        ups.forEach(u => {
          const sp = jointSurfacePoint(j, s, 'aFace', h.along, shift(u), h.fromFace);
          const c = holeCutterOf({ center: sp.pos, dir, radius: h.diameter / 2, depth: h.depth >= j.tA - 1e-6 ? j.tA + CONN_MOUTH : h.depth }, [0, 0, 0],
            `${j.key}#${k}:${h.id}@${round1(u)}`, { kind: 'connector', connectorId: j.connector.id, holeId: h.id, joint: j.key, index: k, pinRow: round1(u) });
          if (have.has(c.key)) return;
          have.add(c.key); out.holes.push(c); out.loose.holes.push(c);
        });
      }
    });
  }
}
/** Panelin bağlayıcı kesicilerinin imzası: motor, son üretimde kullandığıyla karşılaştırıp bayat paneli yeniden üretir. */
export function connectorCutSig(panel: Shape, st: St = useAppStore.getState()): string {
  const c = connectorCutsFor(panel, st);
  return c.holes.length || c.solids.length ? `${c.holes.map(h => h.key).join(';')}~${c.solids.map(s => s.key).join(';')}` : '';
}
export interface ConnPartInstance {
  key: string; modelId: string; layerId?: string | null; pos: Vec3; quat: [number, number, number, number]; /** aynalı (ConnPart.toStart) */ scale?: Vec3;
  /** Parçanın takıldığı panel ve birleşimin öteki paneli: model, yeni yerleşen panelin giriş animasyonuyla birlikte gelir (Scene.ConnInstances). */
  owner: string; mate: string;
}
/** Gövdedeki bağlayıcı modelleri (sahne çizimi): her birleşim noktasında bağlayıcının modelleri, editördeki duruşuyla. */
export function connectorPartInstances(bodyId: string, st: St = useAppStore.getState()): ConnPartInstance[] {
  const out: ConnPartInstance[] = [], up = new THREE.Vector3(0, 1, 0);
  for (const j of bodyJoints(bodyId, st)) {
    if (!j.connector.parts.length) continue;
    // Temsili çerçeve (x = nIn, y = t, z = −along) → gövde-yerel dönüş; sol-elli üçlüde z = x × y alınır (ayna yerine dönüş).
    const X = new THREE.Vector3(...j.nIn), Y = new THREE.Vector3(...j.t), frame = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, new THREE.Vector3().crossVectors(X, Y)));
    const parts = connEff(j.connector).parts;
    j.positions.forEach((s, k) => parts.forEach(part => {
      const sp = jointSurfacePoint(j, s, part.surface, part.along, part.across, part.fromFace), n = new THREE.Vector3(...sp.normal);
      const rep = connSurfacePoint(part.surface, 0, 0, j.tB).normal;
      const q = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(...rep).multiplyScalar(part.flip ? -1 : 1))
        .multiply(new THREE.Quaternion().setFromAxisAngle(up, (part.spin * Math.PI) / 180)).premultiply(frame);
      const p = new THREE.Vector3(...sp.pos).addScaledVector(n, -part.inset);
      // Önden kavrayan parça: yerel +Z birleşimin SONUNA bakmalı (−Z ucu öne); ters dönen çerçevede Z aynalanır.
      const mirror = !!part.toStart && new THREE.Vector3(0, 0, 1).applyQuaternion(q).dot(new THREE.Vector3(...j.along)) < 0;
      const onA = part.surface === 'aFace';
      out.push({ key: `${j.key}#${k}:${part.id}`, modelId: part.modelId, layerId: part.layerId, pos: [p.x, p.y, p.z], quat: [q.x, q.y, q.z, q.w], ...(mirror ? { scale: [1, 1, -1] as Vec3 } : {}),
        owner: onA ? j.aId : j.bId, mate: onA ? j.bId : j.aId });
    }));
  }
  return out;
}
let _refreshTimer: ReturnType<typeof setTimeout> | null = null;
/** Kural / bağlayıcı / tip değişti: gövdelerin bağlayıcı kesimleri tazelenir (delikler ve modeller güncellenir). Art arda değişiklikler tek seferde. */
export function refreshConnectorBodies(onlyBodyId?: string): void {
  if (_refreshTimer) clearTimeout(_refreshTimer);
  _refreshTimer = setTimeout(() => {
    _refreshTimer = null;
    const st = useAppStore.getState();
    const ids = new Set(st.shapes.filter(s => s.type === 'panel' && s.parameters?.parentShapeId).map(s => s.parameters.parentShapeId as string));
    // Yalnız kesicisi değişen paneller yeniden üretilir (tam rebuild değil; değişmeyen gövdede hiç iş yok).
    for (const id of ids) if (!onlyBodyId || id === onlyBodyId) void requestRebuild(id, { connectorsOnly: true });
  }, 120);
}

// ═════════════════════════════════════════════════ 7. ÖRNEK BAĞLAYICI ═════════════════════════════════════════════════
/** Silindir STL (z yukarı, taban z = 0) — örnek bağlayıcının modelleri dosyasız üretilir. */
function cylinderStl(name: string, r: number, h: number, seg = 36): string {
  const f = (a: number[], b: number[], c: number[]) => `facet normal 0 0 0\nouter loop\nvertex ${a.join(' ')}\nvertex ${b.join(' ')}\nvertex ${c.join(' ')}\nendloop\nendfacet\n`;
  let out = `solid ${name}\n`;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const p0 = [r * Math.cos(a0), r * Math.sin(a0)], p1 = [r * Math.cos(a1), r * Math.sin(a1)];
    out += f([0, 0, 0], [p1[0], p1[1], 0], [p0[0], p0[1], 0]) + f([0, 0, h], [p0[0], p0[1], h], [p1[0], p1[1], h])
      + f([p0[0], p0[1], 0], [p1[0], p1[1], 0], [p1[0], p1[1], h]) + f([p0[0], p0[1], 0], [p1[0], p1[1], h], [p0[0], p0[1], h]);
  }
  return `${out}endsolid ${name}\n`;
}
/** ÖRNEK kam bağlayıcı (minifix düzeni): B yüzünde Ø15 × 12,5 kam yuvası (birleşimden 34) · B ucunda Ø8 × 34 mil kanalı · A yüzünde Ø5 × 11 mil deliği;
 *  modeller: kam (yuvasında) + mil. Model üretilemezse yalnız deliklerle kaydedilir. */
export async function addSampleConnector(name = 'Connector 1', id?: string): Promise<Connector> {
  const c = newConnector(name); if (id) c.id = id;
  c.holes = [
    newConnHole({ surface: 'bFace', along: 0, across: 34, diameter: 15, depth: 12.5 }),
    newConnHole({ surface: 'bEdge', along: 0, across: 0, diameter: 8, depth: 34 }),
    newConnHole({ surface: 'aFace', along: 0, across: 0, diameter: 5, depth: 11 }),
  ];
  try {
    const metal = useAppStore.getState().accessoryLayers.find(l => l.name.toLowerCase() === 'metal')?.id ?? null;
    const stl = (file: string, r: number, h: number) => importAccessoryFile(new File([cylinderStl(file, r, h)], `${file}.stl`, { type: 'model/stl' }), 'mm', 'z');
    const cam = await stl('cam-15', 7.5, 12), bolt = await stl('bolt-5x45', 2.5, 45);
    c.parts = [
      newConnPart(cam.id, { surface: 'bFace', along: 0, across: 34, inset: 12.5, layerId: metal }),
      newConnPart(bolt.id, { surface: 'aFace', along: 0, across: 0, inset: 11, layerId: metal }),
    ];
  } catch (err) { console.warn('[YAGO][BAĞLAYICI] örnek model üretilemedi, yalnız delikler:', err); }
  await saveConnector(c);
  return c;
}
/** ÖRNEK dizilim: verilen bağlayıcı baştan + sondan 50 mm, 600 mm'den sonra ortaya. */
export async function addSampleLayout(connectorId: string | null, name = 'Layout 1'): Promise<ConnectorLayoutSet> {
  const set = newLayoutSet(name, connectorId);
  await saveLayoutSet(set);
  return set;
}
/** ESKİ dizilim (bağlayıcıya / kenar kuralına gömülü, "≤ upTo" aralıklı) → yeni satırlar. Eşit dağıtım (spacing / count) kipi kalktı:
 *  o satırlar baştan + sondan + ortaya çevrilir. */
function legacyLines(lay: LegacyLayout | undefined, connectorId: string): LayoutLine[] {
  const ranges = [...(lay?.ranges ?? [])].filter(r => r.upTo > 0).sort((x, y) => x.upTo - y.upTo);
  const rows: Array<{ p: LegacyLayout; min: number; max: number }> = [
    ...ranges.map((r, i) => ({ p: r as LegacyLayout, min: i ? ranges[i - 1].upTo + 1 : 0, max: r.upTo })),
    { p: lay ?? {}, min: ranges.length ? ranges[ranges.length - 1].upTo + 1 : 0, max: 0 },
  ];
  return rows.map(({ p, min, max }) => {
    const pitch = p.pitch && p.pitch > 0 ? p.pitch : LAYOUT_PITCH, step = p.mode === 'step';
    return newLayoutLine(connectorId, {
      min, max, start: p.start ?? 50, end: p.end ?? 50, midFrom: p.midFrom ?? 600, pitch,
      kind: step ? (p.fill === 'middle' ? 'grid' : 'steps') : 'ends',
      ...(step && p.fill !== 'middle' && p.steps?.length ? { steps: p.steps.map(x => ({ d: Math.max(1, x.k) * pitch, n: Math.max(0, x.n) })) } : {}),
    });
  });
}
/** Açılışta bir kez: eski kenar kuralları (bağlayıcı + gömülü dizilim) dizilim kayıtlarına çevrilir; aynı içerik tek dizilim olur. */
export async function migrateLegacyLayouts(): Promise<void> {
  const st = useAppStore.getState(), sets = [...st.connectorLayouts], byBody = new Map<string, string>();
  const next = mapEdgeRules(st.panelTypeConfig, list => {
    const old = (list as unknown as LegacyEdgeRule[]).filter(r => !(r as unknown as EdgeConnectorRule).layoutId && !!r.connectorId);
    if (!old.length) return list;
    const lines = old.flatMap(r => legacyLines(r.custom ? r : st.connectors.find(c => c.id === r.connectorId)?.layout, r.connectorId!));
    const body = JSON.stringify(lines.map(l => ({ ...l, id: '' })));
    let id = byBody.get(body);
    if (!id) { const set: ConnectorLayoutSet = { id: genId('lay'), name: `Layout ${sets.length + 1}`, lines, createdAt: Date.now() + sets.length }; sets.push(set); id = set.id; byBody.set(body, id); }
    return [...list.filter(r => !!r.layoutId || !!r.group), { layoutId: id, ...(old.some(r => r.flipFace) ? { flipFace: true } : {}) }];
  });
  if (!next) return;
  await saveLayoutSets(sets);
  await savePanelTypeConfig(next);
}
/** ESKİ iki bağlayıcılı satır (8. tur: `connector2Id` + nokta başına 1 / 2 / 1+2 seçimi) → her bağlayıcıya kendi satırı, aynı kuralda.
 *  Listede her bağlayıcı kendi noktalarını alır (birebir); öteki kurallarda iki satır da aynı ölçülerle gelir (nokta seçimi yeni düzende yok). */
function splitTwoConnectorLine(l: LayoutLine): LayoutLine[] {
  const { connector2Id, use, ...rest } = l, two = connector2Id !== undefined && connector2Id !== l.connectorId, rule = ruleIdOf(l);
  const uses = l.kind === 'list' ? l.points.map(p => p.c ?? 1) : l.kind === 'steps' ? [use?.start ?? 1, ...l.steps.map(s => s.c ?? 1)] : [use?.start ?? 1, use?.mid ?? 1, use?.end ?? 1];
  const part = (slot: 1 | 2): LayoutLine => ({
    ...rest, rule, steps: l.steps.map(({ d, n }) => ({ d, n })),
    points: l.points.filter(p => !two || l.kind !== 'list' || ((p.c ?? 1) & slot) !== 0).map(({ from, d }) => ({ from, d })),
  });
  if (!two) return [part(1)];
  const out = [
    ...(uses.some(u => u & 1) ? [part(1)] : []),
    ...(connector2Id && uses.some(u => u & 2) ? [{ ...part(2), id: genId('ll'), connectorId: connector2Id }] : []),
  ];
  return out.length ? out : [part(1)];
}
const isLegacyLine = (l: LayoutLine): boolean => l.connector2Id !== undefined || l.use !== undefined || l.steps.some(s => s.c !== undefined) || l.points.some(p => p.c !== undefined);
/** Açılışta bir kez: (a) iki bağlayıcılı eski satırlar ayrılır · (b) kenara ATANMIŞ dizilim (7. – 8. tur) → kenarın GRUBU; en çok kenarda
 *  kullanılan dizilim grubunun varsayılanı olur (panellerde elle seçim yokken önceki sonuca en yakın). */
export async function migrateConnectorGroups(): Promise<void> {
  const st = useAppStore.getState();
  let sets = st.connectorLayouts, setsTouched = false;
  if (sets.some(s => s.lines.some(isLegacyLine))) { sets = sets.map(s => (s.lines.some(isLegacyLine) ? { ...s, lines: s.lines.flatMap(splitTwoConnectorLine) } : s)); setsTouched = true; }
  const uses = new Map<string, number>();
  const next = mapEdgeRules(st.panelTypeConfig, list => {
    if (!list.some(r => !r.group && !!r.layoutId)) return list;
    const out: EdgeConnectorRule[] = [];
    for (const r of list) {
      const set = r.layoutId ? sets.find(x => x.id === r.layoutId) : undefined, group = r.group ?? (r.layoutId ? (set ? setGroupOf(set) : 'fixed') : undefined);
      if (!group || out.some(x => x.group === group)) continue;
      if (!r.group && r.layoutId) uses.set(r.layoutId, (uses.get(r.layoutId) ?? 0) + 1);
      out.push({ group, ...(r.flipFace ? { flipFace: true } : {}) });
    }
    return out;
  });
  for (const g of CONNECTOR_GROUPS) {
    const list = setsOfGroup(g.key, sets); if (list.some(s => s.isDefault)) continue;
    const best = [...list].sort((x, y) => (uses.get(y.id) ?? 0) - (uses.get(x.id) ?? 0))[0];
    if (best && (uses.get(best.id) ?? 0) > 0 && best !== list[0]) { sets = sets.map(s => (s.id === best.id ? { ...s, isDefault: true } : s)); setsTouched = true; }
  }
  if (setsTouched) await saveLayoutSets(sets);
  if (next) await savePanelTypeConfig(next);
}
const SAMPLE_SEEDED_KEY = 'yago.accessories.connectorSampleSeeded', LAYOUT_SEEDED_KEY = 'yago.accessories.layoutSampleSeeded';
/** Açılışta: eski dizilimler çevrilir; ilk açılışta bir kez "Connector 1" yoksa örnek bağlayıcı, hiç dizilim yoksa onunla örnek dizilim
 *  eklenir (silinirse geri gelmez). */
export async function seedConnectorSample(): Promise<void> {
  try { await migrateLegacyLayouts(); await migrateConnectorGroups(); } catch (err) { console.warn('[YAGO][BAĞLAYICI] eski dizilimler çevrilemedi:', err); }
  try {
    if (!localStorage.getItem(SAMPLE_SEEDED_KEY)) {
      localStorage.setItem(SAMPLE_SEEDED_KEY, '1');
      if (!useAppStore.getState().connectors.some(c => c.name.trim().toLowerCase() === 'connector 1')) await addSampleConnector('Connector 1', 'conn-std-sample');   // sabit kimlik: stok bağlantısı her cihazda aynı kayda gider
    }
    if (!localStorage.getItem(LAYOUT_SEEDED_KEY)) {
      // İşaret ancak karar verilebildiğinde konur: dizilim zaten varsa ya da örnek eklendiyse (bağlayıcı henüz yoksa sonraki açılışta denenir).
      const st = useAppStore.getState(), conn = st.connectors.find(c => c.name.trim().toLowerCase() === 'connector 1') ?? st.connectors[0];
      if (!st.connectorLayouts.length && conn) await addSampleLayout(conn.id);
      if (useAppStore.getState().connectorLayouts.length) localStorage.setItem(LAYOUT_SEEDED_KEY, '1');
    }
  } catch (err) { console.warn('[YAGO][BAĞLAYICI] örnek bağlayıcı / dizilim eklenemedi:', err); }
  // Önerilen panel kuralları ÖNCE: kural yalnız bağlayıcı GRUBUNU söyler, kataloğa ihtiyacı yok — ilk açılışta katalog (28 bağlayıcı + modeller)
  // dakikalar sürebiliyordu, o arada yerleştirilen paneller kuralsız / bağlayıcısız geliyordu. Sonra hazır bağlayıcılar + setleri.
  await seedRecommendedRules();
  try { await seedCatalogConnectors(); } catch (err) { console.warn('[YAGO][BAĞLAYICI] hazır bağlayıcılar eklenemedi:', err); }
}

// ═════════════════════════════════════════════════ 7b. HAZIR BAĞLAYICILAR (katalog) ═════════════════════════════════════════════════
/* Piyasadaki bağlayıcılar hazır gelir: kam + mil (Minifix), kavela, kuyruklu rafix, toplama vidası; yüzden frezelenen gövdeli bağlayıcılar
   (Mesan Linco 34 / 24 · Lamello Cabineo 8 / 12 / 8 M6 / X · Ofix · Infix) ve Moparsa'nın Fixt · Fixt vidalı · Unifixt · Unifixt Plus'ı.
   ÖLÇÜLERİN KAYNAĞI: üretici föyleri (Häfele Minifix 15 + Rafix 20, Lamello Cabineo teknik bilgi, Moparsa Fixt uygulama) + Goker'in verdiği
   DWG modelleri (gövde eni / boyu / derinliği, flanş kalınlığı, mil ekseni modelden ölçüldü); föyü bulunamayan ölçü `note`'ta yazılı.
   MODELLER: public/connector-models.pack (DWG → STL, tek dosya: [u32 başlık boyu][JSON {ad: [başlangıç, boy]}][STL'ler]). Gövdeli bağlayıcıların
   bütün parçaları B YÜZÜ çerçevesinde durur (flanş kapanınca hep birlikte yükselirler); Minifix mili ve vida A yüzünden, kalınlığın ortasından.
   Her bağlayıcının bir DİZİLİM SETİ de gelir. Kimlikler sabit (`conn-cat-…`, `lay-cat-…`, `acc-cat-…`): silinen geri gelmez, elle değiştirilen
   (`updatedAt`) ezilmez, dokunulmamış kayıt katalog sürümüyle tazelenir (menteşe / ray kataloglarıyla aynı düzen). */
type CatModel = { kind: 'metal' | 'plastic'; surface: ConnSurface; along: number; across: number; inset: number; fromFace?: boolean; toStart?: boolean };
const CAT_MODELS: Record<string, CatModel> = {
  'minifix-cam': { kind: 'metal', surface: 'bFace', along: 0, across: 34, inset: 12 },
  'minifix-bolt': { kind: 'metal', surface: 'aFace', along: 0, across: 0, inset: 10 },
  'linco34-body': { kind: 'plastic', surface: 'bFace', along: 0, across: 21.5, inset: 14 },
  'linco34-cam': { kind: 'metal', surface: 'bFace', along: 0, across: 34, inset: 13 },
  'linco34-bolt': { kind: 'metal', surface: 'bFace', along: 0, across: 12, inset: 13 },
  'linco24-body': { kind: 'plastic', surface: 'bFace', along: 0, across: 16.62, inset: 14.5 },
  'cabineo-body': { kind: 'plastic', surface: 'bFace', along: 0, across: 17.35, inset: 10.8 },
  'cabineo-screw': { kind: 'metal', surface: 'bFace', along: 0, across: -4.5, inset: 8.3 },
  'cabineox-body': { kind: 'plastic', surface: 'bFace', along: 0, across: 17.35, inset: 10.8 },
  'cabineox-screw': { kind: 'metal', surface: 'bFace', along: 0, across: -4.5, inset: 8.3 },
  'ofix-body': { kind: 'plastic', surface: 'bFace', along: 0, across: 18, inset: 13.3 },
  'ofix-bolt': { kind: 'metal', surface: 'bFace', along: 0, across: -5, inset: 8.8 },
  'infix-body': { kind: 'plastic', surface: 'bFace', along: 0, across: 17.05, inset: 15.5 },
  'fixt-body': { kind: 'plastic', surface: 'bFace', along: 0, across: 3.45, inset: 13.8 },
  'fixt-screw-body': { kind: 'plastic', surface: 'bFace', along: 0, across: 3.45, inset: 13.8 },
  'unifixt-body': { kind: 'plastic', surface: 'bFace', along: 0, across: 22.91, inset: 14.5 },
  'unifixt-cam': { kind: 'metal', surface: 'bFace', along: 0, across: 33.99, inset: 13 },
  'unifixt-bolt': { kind: 'metal', surface: 'bFace', along: 0, across: 12, inset: 13 },
  'unifixtplus-body': { kind: 'plastic', surface: 'bFace', along: 0, across: 19.15, inset: 12.19 },
  'unifixtplus-cam': { kind: 'metal', surface: 'bFace', along: 0, across: 23.89, inset: 12.19 },
  'unifixtplus-bolt': { kind: 'metal', surface: 'bFace', along: 0, across: 1.57, inset: 9.69 },
  confirmat: { kind: 'metal', surface: 'aFace', along: 0, across: 0, inset: 18 },
  // Butterfly: B yüzü çerçevesi (model x = 4 → A'nın yüzü, z = 4 → B'nin yüzü; kutu ortası x 12.98 → across 8.98) · Montefix: gövde A'da
  // 12 mm gömülü, mil B'nin ucunda; kutu ortası milin 7.4 mm üstünde (içe aktarma modeli kutusunun ortasına taşır).
  'butterfly-body': { kind: 'plastic', surface: 'bFace', along: 0, across: 8.98, inset: 4 },
  montefix: { kind: 'metal', surface: 'aFace', along: 0, across: 7.4, inset: 12 },
  // RAF PİMLERİ (A yüzü, işlenen yüzden ölçülü): rafın ALT yüzü pimin oturma yüzünde; across = −(pim ekseninin raf altından düşüşü + modelin
  // kutu ortasından eksene uzaklığı) · inset = A yüzünden içerideki sap boyu (içe aktarma modeli kutusunun ortasına taşır).
  pin: { kind: 'metal', surface: 'aFace', along: 0, across: -3, inset: 9, fromFace: true },
  'pin-glass': { kind: 'plastic', surface: 'aFace', along: 0, across: -4, inset: 9, fromFace: true },
  // Önden kavrayan kanca: model ters çevrilerek paketlendi (ayak YUKARI, rafın önünü sarar, üst dili rafın üstüne biner — 18 mm raf); mil ekseni
  // modelin kutu ortasından 1.49 geride (along), kutu ortası milin 5.49 altında. Sol / sağ yanda aynalanır (toStart).
  'pin-cuff-front': { kind: 'metal', surface: 'aFace', along: -1.49, across: 5.49, inset: 9, fromFace: true, toStart: true },
  'pin-nail': { kind: 'plastic', surface: 'aFace', along: 0, across: -4, inset: 12, fromFace: true },
  'pin-peg': { kind: 'plastic', surface: 'aFace', along: 0, across: -2.75, inset: 9, fromFace: true },
  'pin-seat': { kind: 'plastic', surface: 'aFace', along: 0, across: -4.25, inset: 9, fromFace: true },
};
type CatHole = [surface: ConnSurface, across: number, diameter: number, depth: number, fromFace?: boolean];
type CatPartRef = string | [model: string, patch: Partial<CatModel>];
interface CatConnector {
  key: string; brand: string; name: string; code?: string; note: string; flange?: number;
  holes: CatHole[]; ops?: Array<Omit<ConnOp, 'id'>>; parts: CatPartRef[];
  /** dizilim: bağlayıcının kendi seti (ad = bağlayıcının adı) — Goker'in verdiği dizilim dosyalarından: 'minifix' = MINIFIX bölümü (kam, vida,
   *  kavela — yan delikli tek bağlayıcılar) · 'cabineo' = CABINEO bölümü (yüzden yuvalı, yan deliği olmayanlar: Linco, Cabineo, Ofix, Fixt, Rafix …) */
  arr: 'minifix' | 'cabineo';
  /** Set grubu (varsayılan sabit) · `def` = grubunun varsayılan seti olarak gelir (grupta başka yıldızlı set yoksa). */
  group?: ConnectorGroup; def?: boolean;
  /** Kendi seti dizilim dosyasından değil buradan (ör. önden kavrayan kanca: önde kanca, arkada düz pim). */
  lines?: (connectorId: string) => LayoutLine[];
}
const THRU = 99;
/** Kenardan içeri yürüyen kanal (line: takım çapı = kanal eni, ucu yuvarlak): `to` = yuvarlak ucun merkezi. Kenarı 1 mm aşar (ağzı açık kalır). */
const catSlot = (w: number, to: number, depth: number, flange = false): Omit<ConnOp, 'id'> =>
  ({ surface: 'bFace', type: 'line', depth, width: w, shapes: [{ t: 'line', a: { x: 0, y: -1 }, b: { x: 0, y: to } }], ...(flange ? { flange: true } : {}) });
/** Simetrik çevreli yuva (pocket): yarım çevre [birleşimden, yarı en] noktaları; öbür yarı aynalanır. A yüzünde ilk sayı = B'nin ortasından
 *  kalınlık yönünde (B'nin işlenen yüzüne doğru +). */
const catPoly = (half: Array<[number, number]>, depth: number, flange = false, surface: ConnSurface = 'bFace'): Omit<ConnOp, 'id'> => ({
  surface, type: 'pocket', depth, width: 6, ...(flange ? { flange: true } : {}),
  shapes: [{ t: 'pline', closed: true, v: [...half.map(([y, x]) => ({ x: -x, y })), ...[...half].reverse().filter(([, x]) => x > 1e-6).map(([y, x]) => ({ x, y }))] }],
});
/** Daire yuva (dalma freze / matkap): merkezi birleşimden `at` içeride. */
const catCircle = (r: number, at: number, depth: number, flange = false): Omit<ConnOp, 'id'> =>
  ({ surface: 'bFace', type: 'pocket', depth, width: 6, shapes: [{ t: 'circle', c: { x: 0, y: at }, r }], ...(flange ? { flange: true } : {}) });
const FIXT_BODY = catPoly([[-1, 5.3], [0, 5.3], [8, 8.2], [11.5, 9.1], [14.2, 7.7], [15.1, 4.4]], 14);
const FIXT_FLANGE = catPoly([[-1, 6.2], [0, 6.2], [8, 9.25], [11.5, 10.2], [14.85, 8.55], [16.2, 5.1]], 0.8, true);
/** Butterfly kanadının yarım çevresi [köşeden uzaklık, yarı en] — DWG modelinin kesitinden (köşe ekseni u = 0, kanat ucu u ≈ 26). */
const BUTTERFLY_WING: Array<[number, number]> = [[-1, 9.2], [4, 9.2], [8.85, 13.36], [13.7, 17.51], [15.43, 18.03], [17.16, 18.54], [20.15, 17.79], [23.13, 17.04],
  [24.11, 15.95], [25.08, 14.86], [25.52, 13.22], [25.96, 11.59], [25.55, 9.87], [25.13, 8.14], [23.78, 4.48], [22.43, 0.81], [22.36, 0]];
const CABINEO_HOLES: CatHole[] = [['bFace', 3.6, 15, 11.8], ['bFace', 14.8, 15, 11.8], ['bFace', 26, 15, 11.8]];
const CABINEO_FLANGE = catPoly([[-1, 8.45], [26, 8.45], [31.95, 6.05], [34.45, 0]], 0.8, true);
const CABINEO_NOTE = 'Lamello technical sheet: 3 × Ø15 at 3.6 / 14.8 / 26 mm from the edge (open to the edge, no edge drilling); collar on the surface = 11 mm deep, screw axis 5 mm below the face (D − 5) · collar flush = 0.8 mm recess, axis 5.8 mm (D − 5.8). Connector spacing 20 – 300 mm.';
const CONN_CATALOG: CatConnector[] = [
  { key: 'minifix-34', arr: 'minifix', brand: 'Generic', name: 'Minifix 15 · B34 · Ø8 dowel bolt',
    note: 'Häfele Minifix 15 pattern: housing Ø15, centre 34 mm from the edge, 13.5 mm deep for 18 mm panels (A = 9; 12.5 mm for 16 mm panels), bolt bore Ø8 in the edge; Ø8 × 11 in the other panel for a bolt with a dowel sleeve.',
    holes: [['bFace', 34, 15, 13.5], ['bEdge', 0, 8, 34], ['aFace', 0, 8, 11]], parts: ['minifix-cam', 'minifix-bolt'] },
  { key: 'minifix-34-s', arr: 'minifix', brand: 'Generic', name: 'Minifix 15 · B34 · Ø5 screw-in bolt',
    note: 'As Minifix 15 · B34, with a bolt that screws straight into a Ø5 × 11.5 hole (Häfele S200-type).',
    holes: [['bFace', 34, 15, 13.5], ['bEdge', 0, 8, 34], ['aFace', 0, 5, 11.5]], parts: ['minifix-cam', 'minifix-bolt'] },
  { key: 'dowel-8x30', arr: 'minifix', brand: 'Generic', name: 'Dowel 8 × 30', note: 'Wooden dowel: Ø8 × 11 in the face, Ø8 × 21 in the edge (2 mm glue room).',
    holes: [['aFace', 0, 8, 11], ['bEdge', 0, 8, 21]], parts: [['cyl:8x30', { kind: 'plastic', surface: 'aFace', along: 0, across: 0, inset: 10 }]] },
  { key: 'rafix-20', arr: 'cabineo', brand: 'Generic', name: 'Rafix 20 with tail', code: 'Mesan 103-04-11 · Häfele Rafix 20',
    note: 'Häfele Rafix 20: housing Ø20, centre 9.5 mm from the edge (open to the edge), 12.7 mm deep, bolt Ø5 × 11.5 with its centre 8 mm above the face the housing is drilled into (dim. A = 8, panels from 16 mm; 19 mm panels: A = 9.5, depth 14.2). The hole for the tail is not entered — no published dimension was found; add it in the editor if your housing needs one.',
    holes: [['bFace', 9.5, 20, 12.7], ['aFace', 8, 5, 11.5, true]],
    parts: [['cyl:20x12.7', { kind: 'plastic', surface: 'bFace', along: 0, across: 9.5, inset: 12.7 }], ['cyl:7x19', { kind: 'metal', surface: 'aFace', along: 0, across: 8, inset: 11, fromFace: true }]] },
  { key: 'confirmat-7x50', arr: 'minifix', brand: 'Generic', name: 'Confirmat screw 7 × 50', note: 'One-piece screw: Ø7 through the passing panel, Ø5 × 35 pilot in the edge of the butting panel.',
    holes: [['aFace', 0, 7, THRU], ['bEdge', 0, 5, 35]], parts: ['confirmat'] },
  { key: 'screw-4x50', arr: 'minifix', brand: 'Generic', name: 'Screw 4 × 50', note: 'Chipboard screw 4 × 50: Ø4.5 clearance through the passing panel, Ø3 × 33 pilot in the edge of the butting panel (the model is the confirmat drawing — about Ø5 × 50).',
    holes: [['aFace', 0, 4.5, THRU], ['bEdge', 0, 3, 33]], parts: ['confirmat'] },
  { key: 'confirmat-5x50', arr: 'minifix', brand: 'Generic', name: 'Confirmat screw 5 × 50', note: 'One-piece screw: Ø5 through the passing panel, Ø3.5 × 35 pilot in the edge of the butting panel.',
    holes: [['aFace', 0, 5, THRU], ['bEdge', 0, 3.5, 35]], parts: ['confirmat'] },
  { key: 'linco-34', arr: 'cabineo', brand: 'Mesan', name: 'Linco 34 · 18 mm', code: '102-01-71',
    note: 'Body + cam + cap; bolt and dowel are separate. Pocket measured on the model: 18 mm wide channel from the edge, round end centred 34 mm in (43 mm long), 14 mm deep — no edge drilling. Bolt axis 9 mm below the face; Ø8 × 11 in the other panel for a bolt with a dowel sleeve (use Ø5 × 11.5 for a screw-in bolt). No flange on this body.',
    ops: [catSlot(18, 34, 14)], holes: [['aFace', 9, 8, 11, true]], parts: ['linco34-body', 'linco34-cam', 'linco34-bolt'] },
  { key: 'linco-24', arr: 'cabineo', brand: 'Mesan', name: 'Linco 24 · 18 mm', code: '102-01-83 / 102-01-84', flange: 1,
    note: 'Pocket measured on the model: 17 mm wide channel, round end centred 24 mm in, 14.5 mm deep; flange 18.5 mm wide, 1 mm thick. Bolt axis assumed 9 mm below the face with the flange flush (the model has no bolt). The 16 mm version (102-01-85 / -86) is not entered: its body depth is not published.',
    ops: [catSlot(17, 23.9, 14.5), catSlot(18.5, 24, 1, true)], holes: [['aFace', 9, 8, 11, true]], parts: ['linco24-body', ['linco34-cam', { across: 24 }]] },
  { key: 'cabineo-8', arr: 'cabineo', brand: 'Lamello', name: 'Cabineo 8', code: '186310', flange: 0.8, note: `${CABINEO_NOTE} Screw X = 8 mm: Ø5 × 9.`,
    holes: [...CABINEO_HOLES, ['aFace', 5.8, 5, 9, true]], ops: [CABINEO_FLANGE], parts: ['cabineo-body', 'cabineo-screw'] },
  { key: 'cabineo-12', arr: 'cabineo', brand: 'Lamello', name: 'Cabineo 12', code: '186320', flange: 0.8, note: `${CABINEO_NOTE} Screw X = 12 mm: Ø5 × 13.`,
    holes: [...CABINEO_HOLES, ['aFace', 5.8, 5, 13, true]], ops: [CABINEO_FLANGE], parts: ['cabineo-body', 'cabineo-screw'] },
  { key: 'cabineo-8-m6', arr: 'cabineo', brand: 'Lamello', name: 'Cabineo 8 M6', code: '186330', flange: 0.8, note: `${CABINEO_NOTE} Metric screw into an M6 × 12.3 insert: Ø8 × 14.5 (X = 13.5).`,
    holes: [...CABINEO_HOLES, ['aFace', 5.8, 8, 14.5, true]], ops: [CABINEO_FLANGE], parts: ['cabineo-body', 'cabineo-screw'] },
  { key: 'cabineo-x', arr: 'cabineo', brand: 'Lamello', name: 'Cabineo X', code: '186360', flange: 0.8, note: `${CABINEO_NOTE} Cabineo X takes the Cabineo 12 screw (Ø5 × 13) or a shelf support.`,
    holes: [...CABINEO_HOLES, ['aFace', 5.8, 5, 13, true]], ops: [CABINEO_FLANGE], parts: ['cabineox-body', 'cabineox-screw'] },
  { key: 'ofix', arr: 'cabineo', brand: 'Generic', name: 'Ofix', flange: 1.3,
    note: 'Measured on the model (no data sheet found): 20 mm wide channel, round end centred 24 mm in, body 12 mm deep; flange 24.2 × 36 mm, 1.3 mm thick; bolt Ø5 with its axis 5 mm below the flange face.',
    ops: [catSlot(20, 24, 13.6), catPoly([[-1, 12.3], [23.9, 12.3], [32.6, 8.75], [36.2, 0]], 1.3, true)], holes: [['aFace', 6.3, 5, 11, true]], parts: ['ofix-body', 'ofix-bolt'] },
  { key: 'infix', arr: 'cabineo', brand: 'Generic', name: 'Infix', flange: 1,
    note: 'Measured on the model (no data sheet found): keyhole pocket — neck 14.8 mm wide from the edge, round part Ø18.4 centred 24.6 mm in, body 14.5 mm deep; flange Ø20 around the round part, 1 mm thick. Bolt hole assumed Ø8 × 11 on the centre of the panel (the model has no bolt).',
    ops: [catSlot(14.8, 24.6, 15.8), catCircle(9.2, 24.6, 15.8), catCircle(10, 24.7, 1, true)], holes: [['aFace', 0, 8, 11]], parts: ['infix-body'] },
  { key: 'fixt', arr: 'cabineo', brand: 'Moparsa', name: 'Fixt', flange: 0.8,
    note: 'One-piece dowel connector for CNC routers (cutter Ø6 or Ø8). Measured on the model: shield-shaped pocket about 18 × 15 mm at the edge, 13 mm deep; flange 20 × 16 mm, 0.8 mm thick. Moparsa: flanged pocket = flush with the surface · flangeless = the flange stays on the surface; the dowel tip Ø8 sits 9 mm below the face (flangeless), Ø8 × 10 in the other panel.',
    ops: [FIXT_BODY, FIXT_FLANGE], holes: [['aFace', 9.8, 8, 10, true]], parts: ['fixt-body'] },
  { key: 'fixt-screw', arr: 'cabineo', brand: 'Moparsa', name: 'Fixt with screw tab', flange: 0.8,
    note: 'Fixt with the screw tab: same pocket as Fixt; the tab lies on the other panel above the face — Ø3 pilot for the cabinet screw, about 9 mm above the face.',
    ops: [FIXT_BODY, FIXT_FLANGE],
    holes: [['aFace', 9.8, 8, 10, true], ['aFace', -9.2, 3, 10, true]], parts: ['fixt-screw-body'] },
  { key: 'unifixt', arr: 'cabineo', brand: 'Moparsa', name: 'Unifixt 12-34/18', code: '12-34/18', flange: 1,
    note: 'Cam connector for CNC routers (Moparsa Ø20 flanged plunge cutter). Measured on the model: keyhole pocket — neck 14 mm wide from the edge, Ø20 plunge centred 34 mm in, 14.5 mm deep; flange Ø23 around the plunge, 1 mm; bolt axis 9 mm below the face, Ø8 × 11 in the other panel.',
    ops: [catSlot(14, 34, 14.5), catCircle(10, 34, 14.5), catCircle(11.5, 34, 1, true)], holes: [['aFace', 9, 8, 11, true]], parts: ['unifixt-body', 'unifixt-cam', 'unifixt-bolt'] },
  { key: 'unifixt-plus', arr: 'cabineo', brand: 'Moparsa', name: 'Unifixt Plus',
    note: 'Measured on the model (no data sheet found): keyhole pocket — neck 15.4 mm wide from the edge, Ø20 plunge centred 27.7 mm in, 12.5 mm deep; bolt Ø7.5 × 7 with its axis 6 mm below the face. On the model the body is wider at the bottom than at the top; if it needs an undercut (T) cutter, enter that in your CAM — the pocket here is the top outline.',
    ops: [catSlot(15.4, 27.7, 12.5), catCircle(10, 27.7, 12.5)], holes: [['aFace', 6, 7.5, 7, true]], parts: ['unifixtplus-body', 'unifixtplus-cam', 'unifixtplus-bolt'] },
  // Butterfly: 4 mm kalınlığında iki kelebek kanadı (dik açılı, köşede 45° payandalı) — biri B'nin yüzüne, biri A'nın yüzüne gömülür. Kanat çevresi
  // DWG modelinden (12 Ara 2026); yuvalar 4 mm (kanatla sıfır). A yüzündeki yuva B'nin yüzünden 4 mm aşağı iner (köşe bloğu A'da kalır).
  { key: 'butterfly', arr: 'cabineo', brand: 'Generic', name: 'Butterfly',
    note: 'Corner connector with two butterfly-shaped wings, 4 mm thick, at a right angle with a 45° web in the corner: one wing is recessed into the face of this panel, the other into the face of the panel it meets (both pockets 4 mm, flush with the wing). Outline and thickness measured on the DWG model; no catalogue sheet was found. The A-face pocket assumes 18 mm panels (it starts 4 mm below this panel’s face). The small hole in the corner web is not machined.',
    holes: [], ops: [catPoly(BUTTERFLY_WING.map(([u, w]) => [u - 4, w] as [number, number]), 4), catPoly(BUTTERFLY_WING.map(([u, w]) => [u + 5, w] as [number, number]), 4, false, 'aFace')],
    parts: ['butterfly-body'] },
  // Montefix: Ø25 × 12 gövde A'nın yüzünde (merkezi milin 7.4 mm yukarısında — tornavida yarığı B'nin yüzünün üstünde kalır), Ø8 mil B'nin ucunda.
  { key: 'montefix', arr: 'minifix', brand: 'Generic', name: 'Montefix',
    note: 'Housing Ø25 × 12 recessed into the face of the panel this one meets, its centre 7.4 mm above this panel’s mid-thickness (toward the connector face) so the slot stays reachable above the panel; Ø8 bolt bore 26 mm deep in this panel’s edge. All sizes measured on the DWG model; no catalogue sheet was found.',
    holes: [['aFace', 7.4, 25, 12], ['bEdge', 0, 8, 26]], parts: ['montefix'] },
  // RAF PİMLERİ (hareketli raf · Movable): pim deliği yan panelde (A yüzü), rafın ALTINDA — ölçüler rafın alt yüzünden (işlenen yüz), kalınlıktan
  // bağımsız. Goker'in DWG modellerinden (12 Ara 2026); föy bulunamadı. Delik sırası (yukarı / aşağı ek delikler) raf grubunun ayarıdır.
  { key: 'pin-5', arr: 'cabineo', group: 'movable', def: true, brand: 'Generic', name: 'Shelf pin Ø5',
    note: 'Plain shelf pin: Ø5 × 9 shank in a Ø5 × 10 hole in the side panel, Ø6 head 10 mm long under the shelf; the hole centre is 3 mm below the shelf (measured on the DWG model).',
    holes: [['aFace', -3, 5, 10, true]], parts: ['pin'] },
  { key: 'pin-glass', arr: 'cabineo', group: 'movable', brand: 'Generic', name: 'Glass shelf clip',
    note: 'Clip for glass shelves: Ø5 × 9 shank, an 8 mm jaw holds the glass; the hole centre is 4 mm below the shelf (measured on the DWG model). Made for glass up to 8 mm — use it with a thin shelf.',
    holes: [['aFace', -4, 5, 10, true]], parts: ['pin-glass'] },
  { key: 'pin-cuff', arr: 'cabineo', group: 'movable', brand: 'Generic', name: 'Shelf pin with front hook',
    note: 'Hook that grips the shelf FROM THE FRONT: the plate carries the shelf, the leg runs up the shelf front and the lip lies on the shelf top (made for 18 mm). Its hole is 12.5 mm behind the shelf front, so it follows the shelf front gap; the rear of the shelf rests on a plain Ø5 pin. Ø5 × 9 shank, hole centre 5 mm below the shelf. Measured on the DWG model (drawn with the leg down — read as gripping the front).',
    holes: [['aFace', -5, 5, 10, true]], parts: ['pin-cuff-front'],
    // Önde kanca (rafın ön yüzünden 12.5 — ön boşlukla birlikte kayar), arkada düz Ø5 pim (kısa rafta 35, sonra 60 arkadan).
    lines: conn => {
      const pin = catConnId('pin-5'), r1 = genId('lr'), r2 = genId('lr');
      const list = (connectorId: string, rule: string, min: number, max: number, points: LayoutPoint[]) => newLayoutLine(connectorId, { kind: 'list', listMode: 'hand', rule, min, max, points });
      return [list(conn, r1, 50, 199, [{ from: 'start', d: 12.5 }]), list(pin, r1, 50, 199, [{ from: 'end', d: 35 }]),
        list(conn, r2, 200, 0, [{ from: 'start', d: 12.5 }]), list(pin, r2, 200, 0, [{ from: 'end', d: 60 }])];
    } },
  { key: 'pin-nail', arr: 'cabineo', group: 'movable', brand: 'Generic', name: 'Shelf pin with nail',
    note: 'Plastic shelf support nailed into the side panel (Ø1 nail, 12 mm in): a Ø1.5 × 12 pilot hole is drilled; the nail is 4 mm below the shelf (measured on the DWG model).',
    holes: [['aFace', -4, 1.5, 12, true]], parts: ['pin-nail'] },
  { key: 'pin-peg', arr: 'cabineo', group: 'movable', brand: 'Generic', name: 'Shelf pin with locating peg',
    note: 'Locking shelf support: Ø5 × 9 shank (hole centre 2.5 mm below the shelf), a Ø5 peg 6.5 mm up into a Ø5 × 7 hole in the shelf underside, 11 mm from the side panel, and a tab down the side panel. Measured on the DWG model, which was drawn upside down — read as peg up into the shelf.',
    holes: [['aFace', -2.5, 5, 10, true], ['bFace', 11, 5, 7]], parts: ['pin-peg'] },
  { key: 'pin-seat', arr: 'cabineo', group: 'movable', brand: 'Generic', name: 'Shelf pin with seat',
    note: 'Shelf support with a flat 13 × 11 × 1.5 plate on top: the plate sits in a 1.5 mm pocket milled into the shelf underside (the shelf lies flush on it); Ø5 × 9 shank, hole centre 4 mm below the shelf. Measured on the DWG model.',
    holes: [['aFace', -4, 5, 10, true]], ops: [catPoly([[-1, 6.75], [11.5, 6.75], [11.5, 0]], 1.5)], parts: ['pin-seat'] },
];
/** Hazır markalar (liste süzgeci); markasız kayıt = kullanıcının kendi bağlayıcısı. */
export const CONNECTOR_BRANDS: string[] = [...new Set(CONN_CATALOG.map(c => c.brand))];
const catConnId = (key: string) => `conn-cat-${key}`, catSetId = (key: string) => `lay-cat-${key}`, catModelId = (m: string) => `acc-cat-${m.replace(/[^a-z0-9]+/gi, '-')}`;
/** Katalog setleri: bağlayıcı başına bir set + kam ile kavelanın birlikte atıldığı set. */
/* ───────── DİZİLİM DOSYASI (başka yazılımların .arr biçimi) ─────────
   [BÖLÜM] başlığı = bir bağlayıcı; altında "eşik=konum;konum;…" satırları: birleşim boyu (L) eşikten itibaren (bir sonraki eşiğe kadar) o konumlar.
   Konum L'li basit ifade: 100 · L/2 · L/4+64 · L-(L/3) · L-((L/4)+64) · L-100-64 … ("L-" = arkadan). Bizde her eşik aralığı bir BOY ARALIĞI,
   her bölüm o aralıkta bir LİSTE satırı olur (ön / arka / orta + kesir: L/4 → ön, kesir 1/4). Bölümlerin eşikleri farklıysa aralıklar
   birleşik kesimlerine bölünür (aynı aralıkta iki bağlayıcı = iki satır). */
export interface ArrSection { name: string; rows: Array<{ min: number; exprs: string[] }> }
export function parseArr(text: string): ArrSection[] {
  const out: ArrSection[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim(); if (!line) continue;
    const head = /^\[(.+)\]$/.exec(line);
    if (head) { out.push({ name: head[1].trim(), rows: [] }); continue; }
    const eq = line.indexOf('='); if (eq < 1 || !out.length) continue;
    const min = Number(line.slice(0, eq).trim()); if (!Number.isFinite(min)) continue;
    const exprs = line.slice(eq + 1).split(';').map(x => x.trim()).filter(Boolean);
    if (exprs.length) out[out.length - 1].rows.push({ min, exprs });
  }
  for (const s of out) s.rows.sort((a, b) => a.min - b.min);
  return out.filter(s => s.rows.length);
}
/** L'li ifade → a·L + b (yalnız + − × / ve parantez; L ile çarpılan / bölünen sayı). Okunamazsa null. */
export function arrLinear(expr: string): { a: number; b: number } | null {
  const s = expr.replace(/\s+/g, '').toUpperCase(); let i = 0;
  type Lin = { a: number; b: number };
  const num = (): Lin | null => {
    if (s[i] === '(') { i++; const v = sum(); if (s[i] !== ')') return null; i++; return v; }
    if (s[i] === 'L') { i++; return { a: 1, b: 0 }; }
    if (s[i] === '-') { i++; const v = num(); return v && { a: -v.a, b: -v.b }; }
    const m = /^\d+(?:[.,]\d+)?/.exec(s.slice(i)); if (!m) return null;
    i += m[0].length; return { a: 0, b: Number(m[0].replace(',', '.')) };
  };
  const prod = (): Lin | null => {
    let v = num();
    while (v && (s[i] === '*' || s[i] === '/')) {
      const op = s[i++], w = num(); if (!w) return null;
      if (op === '*') { if (v.a && w.a) return null; v = v.a ? { a: v.a * w.b, b: v.b * w.b } : { a: w.a * v.b, b: w.b * v.b }; }
      else { if (w.a || !w.b) return null; v = { a: v.a / w.b, b: v.b / w.b }; }
    }
    return v;
  };
  const sum = (): Lin | null => {
    let v = prod();
    while (v && (s[i] === '+' || s[i] === '-')) { const op = s[i++], w = prod(); if (!w) return null; v = op === '+' ? { a: v.a + w.a, b: v.b + w.b } : { a: v.a - w.a, b: v.b - w.b }; }
    return v;
  };
  const v = sum();
  return v && i === s.length ? v : null;
}
/** a·L + b → liste noktası: a = 0 önden · 1 arkadan · ½ ortadan · arası önden / arkadan kesir (L/4 → ön ¼ · L−(L/4) → arka ¼). */
export function arrPoint(expr: string): LayoutPoint | null {
  const v = arrLinear(expr); if (!v || v.a < -1e-9 || v.a > 1 + 1e-9) return null;
  const r = (x: number) => Math.round(x * 10) / 10, a = v.a;
  if (Math.abs(a) < 1e-9) return { from: 'start', d: r(v.b) };
  if (Math.abs(a - 1) < 1e-9) return { from: 'end', d: r(-v.b) };
  if (Math.abs(a - 0.5) < 1e-9) return { from: 'mid', d: r(v.b) };
  return a < 0.5 ? { from: 'start', frac: a, d: r(v.b) } : { from: 'end', frac: 1 - a, d: r(-v.b) };
}
/** Bölümler → set satırları (bölüm başına bir bağlayıcı). Eşikler birleşik kesimlere bölünür; kesim başına bir kural (boy aralığı). */
export function arrLines(sections: Array<{ connectorId: string | null; section: ArrSection }>): LayoutLine[] {
  const cuts = [...new Set(sections.flatMap(x => x.section.rows.map(r => r.min)))].sort((a, b) => a - b), out: LayoutLine[] = [];
  cuts.forEach((a, k) => {
    const b = k + 1 < cuts.length ? cuts[k + 1] - 1 : 0, rule = genId('lr');
    for (const { connectorId, section } of sections) {
      const row = [...section.rows].reverse().find(r => r.min <= a); if (!row) continue;
      const points = row.exprs.map(arrPoint).filter((p): p is LayoutPoint => !!p); if (!points.length) continue;
      out.push(newLayoutLine(connectorId, { kind: 'list', listMode: 'hand', rule, min: Math.max(0, Math.round(a)), max: b > 0 ? Math.round(b) : 0, points }));
    }
  });
  return out;
}
/* Goker'in dizilim dosyaları (12 Ara 2026): minifix.arr (MINIFIX + DOWEL — kavela kamın / vidanın hemen yanında) · cabineo.arr. */
const ARR_MINIFIX = `[MINIFIX]
1950=100;L/4;L/2;L-(L/4);L-100
1200=60;L/3;L-(L/3);L-60
670=60;L/2;L-60
240=60;L-60
130=35;L-35
50=L/2
[DOWEL]
1900=100+64;L/4+64;L/2+64;L/2-64;L-((L/4)+64);L-100-64
1200=60+64;L/3+64;L-((L/3)+64);L-60-64
670=60+32;L/2-32;L/2+32;L-60-32
240=60+32;L/2;L-60-32
170=35+32;L-35-32
130=L/2
85=25;L-25
70=20;L-20`;
const ARR_CABINEO = `[CABINEO]
1950=100;L/4;L/2;L-(L/4);L-100
1200=60;L/3;L-(L/3);L-60
610=60;L/2;L-60
200=60;L-60
130=35;L-35
85=25;L-25
70=20;L-20
50=L/2`;
const ARR = { minifix: parseArr(ARR_MINIFIX), cabineo: parseArr(ARR_CABINEO) };
const arrSection = (file: keyof typeof ARR, name: string) => ARR[file].find(s => s.name === name)!;
/** Katalog setleri: bağlayıcı başına bir set + kavelalı iki set (Minifix + kavela · vida + kavela). */
function catalogSets(): ConnectorLayoutSet[] {
  const own = CONN_CATALOG.map((c, i): ConnectorLayoutSet => ({ id: catSetId(c.key), name: c.name, group: c.group ?? 'fixed', createdAt: Date.now() + i, ...(c.def ? { isDefault: true } : {}),
    lines: c.lines ? c.lines(catConnId(c.key)) : arrLines([{ connectorId: catConnId(c.key), section: c.arr === 'minifix' ? arrSection('minifix', 'MINIFIX') : arrSection('cabineo', 'CABINEO') }]) }));
  const dowel = { connectorId: catConnId('dowel-8x30'), section: arrSection('minifix', 'DOWEL') };
  const combo = (key: string, name: string, conn: string, k: number): ConnectorLayoutSet => ({ id: catSetId(key), name, group: 'fixed', createdAt: Date.now() + own.length + k,
    lines: arrLines([{ connectorId: catConnId(conn), section: arrSection('minifix', 'MINIFIX') }, dowel]) });
  return [...own, combo('minifix-dowel', 'Minifix 15 + dowel 8 × 30', 'minifix-34', 0), combo('screw-dowel', 'Screw 4 × 50 + dowel 8 × 30', 'screw-4x50', 1)];
}
/** v2'de katalogdan çıkan kayıtlar (kavelalardan yalnız 8 × 30 kaldı — Goker): elle değiştirilmemiş ve başka sette kullanılmıyorsa silinir. */
const CAT_RETIRED = ['dowel-8x35', 'dowel-6x30', 'dowel-10x40'];
let _pack: Promise<{ index: Record<string, [number, number]>; bytes: ArrayBuffer; base: number } | null> | null = null;
/** Model paketi (bir kez indirilir); okunamazsa null — bağlayıcılar modelsiz eklenir, sonraki açılışta yeniden denenir. */
function modelPack(): NonNullable<typeof _pack> {
  return (_pack ??= (async () => {
    try {
      const res = await hazirFetch('connector-models.pack'); if (!res.ok) return null;
      const bytes = await res.arrayBuffer(), n = new DataView(bytes).getUint32(0, true);
      return { index: JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, n))) as Record<string, [number, number]>, bytes, base: 4 + n };
    } catch (err) { console.warn('[YAGO][BAĞLAYICI] model paketi okunamadı:', err); return null; }
  })());
}
/** Katalog modelini kütüphaneye alır (varsa dokunmaz): paketteki STL ya da `cyl:<çap>x<boy>` silindiri. Dönen: model kimliği ya da null. */
async function ensureCatModel(m: string): Promise<string | null> {
  const id = catModelId(m);
  if (useAppStore.getState().accessoryModels.some(x => x.id === id)) return id;
  try {
    let file: File;
    if (m.startsWith('cyl:')) { const [d, h] = m.slice(4).split('x').map(Number); file = new File([cylinderStl(id, d / 2, h)], `${id}.stl`, { type: 'model/stl' }); }
    else {
      const pack = await modelPack(), at = pack?.index[m]; if (!pack || !at) return null;
      file = new File([pack.bytes.slice(pack.base + at[0], pack.base + at[0] + at[1])], `${m}.stl`, { type: 'model/stl' });
    }
    return (await importAccessoryFile(file, 'mm', 'z', m.startsWith('cyl:') ? m.slice(4).replace('x', ' × ') : m, id)).id;
  } catch (err) { console.warn('[YAGO][BAĞLAYICI] katalog modeli eklenemedi:', m, err); return null; }
}
const CONN_CATALOG_KEY = 'yago.connectors.catalog', CONN_CATALOG_V = 5;
/** Hazır bağlayıcılar + setleri. Sürüm değişmedikçe bir şey yapmaz. Bütün modeller eklenebildiyse sürüm yazılır (paket okunamadıysa yeniden denenir). */
export async function seedCatalogConnectors(): Promise<void> {
  let mark: { v?: number; ids?: string[] } = {};
  try { mark = JSON.parse(localStorage.getItem(CONN_CATALOG_KEY) ?? '{}') as typeof mark; } catch { /* bozuk kayıt: baştan */ }
  if ((mark.v ?? 0) >= CONN_CATALOG_V) return;
  const seen = new Set(mark.ids ?? []), layerOf = (kind: CatModel['kind']) => useAppStore.getState().accessoryLayers.find(l => l.name.trim().toLowerCase() === kind)?.id ?? null;
  let complete = true;
  for (const [i, def] of CONN_CATALOG.entries()) {
    const id = catConnId(def.key), cur = useAppStore.getState().connectors.find(c => c.id === id);
    if ((seen.has(id) && !cur) || cur?.updatedAt) continue;   // silinmiş · elle değiştirilmiş
    const parts: ConnPart[] = [];
    for (const ref of def.parts) {
      const [m, patch] = typeof ref === 'string' ? [ref, {}] : ref, base = { ...(CAT_MODELS[m] ?? { kind: 'plastic', surface: 'bFace', along: 0, across: 0, inset: 0 }), ...patch } as CatModel;
      const modelId = await ensureCatModel(m); if (!modelId) { complete = false; continue; }
      parts.push({ id: `${id}-p${parts.length}`, modelId, surface: base.surface, along: base.along, across: base.across, inset: base.inset, spin: 0, layerId: layerOf(base.kind), ...(base.fromFace ? { fromFace: true } : {}), ...(base.toStart ? { toStart: true } : {}) });
    }
    const c: Connector = {
      id, name: def.name, brand: def.brand, ...(def.code ? { code: def.code } : {}), note: def.note, tA: CONN_DEFAULT_T, tB: CONN_DEFAULT_T, createdAt: cur?.createdAt ?? Date.now() + i,
      holes: def.holes.map(([surface, across, diameter, depth, fromFace], k) => ({ id: `${id}-h${k}`, surface, along: 0, across, diameter, depth, ...(fromFace ? { fromFace: true } : {}) })),
      ops: (def.ops ?? []).map((o, k) => ({ ...o, id: `${id}-o${k}` })), parts,
      ...(def.flange ? { flange: { on: cur?.flange?.on ?? true, depth: def.flange } } : {}),
    };
    useAppStore.getState().upsertConnector(c);
    await libraryPut('connectors', c);
    seen.add(id);
  }
  // Setler: yeni olan eklenir; elle kaydedilmemiş (updatedAt yok) katalog seti katalogdakiyle tazelenir (varsayılan işareti kalır).
  let sets = [...useAppStore.getState().connectorLayouts], changed = false;
  for (const set of catalogSets()) {
    const at = sets.findIndex(x => x.id === set.id);
    if (at >= 0) { if (!sets[at].updatedAt) { sets[at] = { ...set, createdAt: sets[at].createdAt, isDefault: sets[at].isDefault ? true : undefined }; changed = true; } continue; }
    if (seen.has(set.id)) continue;
    // Varsayılan işaretli katalog seti: grupta başka yıldızlı set varsa işaretsiz gelir (kullanıcının seçimi ezilmez).
    const taken = set.isDefault && sets.some(x => x.isDefault && setGroupOf(x) === setGroupOf(set));
    sets.push(taken ? { ...set, isDefault: undefined } : set); seen.add(set.id); changed = true;
  }
  // Katalogdan çıkan kavelalar: dokunulmamış + başka sette kullanılmayan bağlayıcı ve kendi seti (panelde elle seçilmemişse) silinir.
  for (const key of CAT_RETIRED) {
    const cid = catConnId(key), sid = catSetId(key), conn = useAppStore.getState().connectors.find(c => c.id === cid);
    seen.add(cid); seen.add(sid);
    if (!conn || conn.updatedAt || sets.some(s => s.id !== sid && s.lines.some(l => l.connectorId === cid))) continue;
    const own = sets.find(s => s.id === sid);
    if (own && (own.updatedAt || layoutUseCount(sid) > 0)) continue;
    if (own) { sets = sets.filter(s => s.id !== sid); changed = true; }
    useAppStore.getState().removeConnector(cid); await libraryDelete('connectors', cid);
  }
  if (changed) await saveLayoutSets(sets); else refreshConnectorBodies();
  try { localStorage.setItem(CONN_CATALOG_KEY, JSON.stringify({ v: complete ? CONN_CATALOG_V : 0, ids: [...seen] })); } catch { /* depo kapalı: her açılışta yeniden bakılır */ }
}

/* ───────── ÖNERİLEN PANEL KURALLARI ─────────
   BAĞLAYICI HEP DOLABIN İÇİNE BAKAR (Goker): gövdeli bağlayıcının yuvası / kam deliği panelin dolabın içine bakan yüzüne açılır — üst panelde
   alt yüz, alt panelde üst yüz, yanlarda iç yüz, arka panelde ön yüz, ön parçalarda arka yüz; raf ve dikmede iki yüz de içeridedir (raf: alt yüz).
   Hangi kenara bağlayıcı: panelin başka panele UCUYLA dayanabileceği kenarlar (gerçekten dayanmıyorsa birleşim oluşmaz, bağlayıcı da atılmaz).
   KENAR BANDI buna göre: görünen ön kenar 1 mm; öbür panele dayanabilen kenarlara ince bant (0,4) yazılır ama birleşim olan kenarda bant
   zaten atılmaz ("skip joints") — yan panel üstten geçiyorsa üst kenarı bantlı, üst panelin altında kalıyorsa bantsız çıkar.
   UYGULAMA: bir kez, açılışta. Kenarında bağlayıcı kuralı OLAN tipte yalnız delik yüzü içe çevrilir (grup seçimine dokunulmaz); hiç kuralı
   olmayan tipe tablodaki kenarlar eklenir. Bantta yalnız BOŞ kenarlar doldurulur (girilmiş değer değişmez). */
type RecRule = { edges: PanelEdgeDir[]; group?: ConnectorGroup; /** içe bakan yüz için flipFace */ flip: boolean; /** iki yüzü de dolabın içinde (raf, dikme): kullanıcının yüz seçimine dokunulmaz */ both?: boolean; band?: EdgeBandRule };
const lr: PanelEdgeDir[] = ['left', 'right'], tb: PanelEdgeDir[] = ['top', 'bottom'];
const RECOMMENDED: Partial<Record<BasePanelTypeId, RecRule>> = {
  leftSide: { edges: tb, flip: true, band: { front: 1, top: 0.4, bottom: 0.4 } }, rightSide: { edges: tb, flip: true, band: { front: 1, top: 0.4, bottom: 0.4 } },
  top: { edges: lr, flip: true, band: { front: 1, left: 0.4, right: 0.4 } }, bottom: { edges: lr, flip: true, band: { front: 1, left: 0.4, right: 0.4 } },
  rearPanel: { edges: [...lr, ...tb], flip: true }, back: { edges: [...lr, ...tb], flip: true },
  divider: { edges: tb, flip: false, both: true, band: { front: 1 } }, fixedShelf: { edges: lr, flip: false, both: true, band: { front: 1 } },
  adjustableShelf: { edges: lr, group: 'movable', flip: false, both: true, band: { front: 1, left: 0.4, right: 0.4, rear: 0.4 } },
  topFrontRailH: { edges: lr, flip: true, band: { front: 1 } }, topRearRailH: { edges: lr, flip: true }, bottomFrontRailH: { edges: lr, flip: true, band: { front: 1 } }, bottomRearRailH: { edges: lr, flip: true },
  topFrontRailV: { edges: lr, flip: false, band: { bottom: 1 } }, bottomFrontRailV: { edges: lr, flip: false, band: { top: 1 } }, topRearRailV: { edges: lr, flip: true }, bottomRearRailV: { edges: lr, flip: true },
  frontPlinth: { edges: lr, flip: false }, rearPlinth: { edges: lr, flip: true },
  columnSide: { edges: tb, flip: true, band: { front: 1 } }, columnFront: { edges: tb, flip: true }, beamFront: { edges: lr, flip: true }, beamHoriz: { edges: lr, flip: true, band: { front: 1 } },
  // iç çekmece bölmesi: dikme / ilave kabin yanı dikme gibi (üst + alt), ilave kabinin üstü / altı raf gibi (sol + sağ); kapama bağlayıcısız
  bayUpright: { edges: tb, flip: false, both: true, band: { front: 1 } }, bayCabSide: { edges: tb, flip: false, both: true, band: { front: 1 } },
  bayCabTop: { edges: lr, flip: false, both: true, band: { front: 1 } }, bayCabBottom: { edges: lr, flip: false, both: true, band: { front: 1 } },
  // ilave kabinin kayıtları: hızlı gövdenin kayıtları gibi (sol + sağ)
  bayCabRailH: { edges: lr, flip: true, band: { front: 1 } }, bayCabRailV: { edges: lr, flip: false },
  // köşe dolapları (Goker, 17 Aralık 2026 — "kenarbandı ve bağlayıcı kuralları panellere default ayarlı gelsin"): ön parçalar (kör kapak, ekstra
  // parça) görünen dört kenarından bantlı; iç ekstra parça ve köşe dikmesinin dolabın içinden görünen ön kenarı. Bağlayıcı, parçanın başka
  // panele UCUYLA dayanabileceği bütün kenarlarında — gerçekten dayanmayan kenarda birleşim oluşmaz, bağlayıcı da atılmaz. Delik yüzü içe.
  blindDoor: { edges: [...lr, ...tb], flip: false, band: { top: 1, bottom: 1, left: 1, right: 1 } },
  filler: { edges: [...lr, ...tb], flip: false, band: { top: 1, bottom: 1, left: 1, right: 1 } },
  fillerInner: { edges: [...lr, ...tb], flip: false, band: { front: 1 } },
  cornerPost: { edges: tb, flip: true, band: { front: 1 } },
  // çekmece kasası: ön / arka yanların ARASINDA ya da yan uçlarının ÜSTÜNDE olabilir — iki kurguda da birleşimi taşıyan kenarlar kurallı
  // (yanların ön / arka kenarı, ön ve arkanın sol / sağ kenarı); delik kasanın içine bakar. Taban kanalda / altta: bağlayıcısız.
  drawerLeft: { edges: ['front', 'rear'], flip: true, band: { top: 1 } }, drawerRight: { edges: ['front', 'rear'], flip: true, band: { top: 1 } },
  drawerFront: { edges: lr, flip: false, band: { top: 1 } }, drawerBack: { edges: lr, flip: true, band: { top: 1 } },
};
const REC_RULES_KEY = 'yago.panelRules.recommended', REC_RULES_V = 2, REC_BAY_KEY = 'yago.panelRules.recommended.bay', REC_BAY_RAIL_KEY = 'yago.panelRules.recommended.bayRails';
/** Önerilen kuralları uygular. `force` = arayüzdeki düğme: kuralı olan tiplerde de tablo yazılır (bant yine yalnız boş kenarlara).
 *  `emptyOnly` (sürüm yükseltmesi): yalnız HİÇ bağlayıcı kuralı olmayan tiplere tablo, yalnız HİÇ bandı olmayan tiplere bant yazılır —
 *  kullanıcının girdiği hiçbir ayar (yüz seçimi dahil) değişmez. */
export async function applyRecommendedPanelRules(force = false, only?: (id: PanelTypeId) => boolean, emptyOnly = false): Promise<void> {
  const st = useAppStore.getState(), cfg = st.panelTypeConfig, rules = { ...cfg.rules };
  for (const t of allPanelTypes(cfg)) {
    if (only && !only(t.id)) continue;
    const rec = RECOMMENDED[baseTypeOf(t.id)]; if (!rec) continue;
    const cur = typeRuleOf(t.id, cfg), edges: PanelTypeRule['edges'] = {};
    if (emptyOnly && ruleHasGroup(cur)) continue;
    if (ruleHasGroup(cur) && !force) {
      if (rec.both) continue;
      // Kullanıcının kenar / grup seçimi kalır; yalnız delik yüzü içe döner (çentik kayıtlarında da).
      for (const e of Object.keys(cur.edges ?? {}) as PanelEdgeDir[]) edges[e] = rulesIn(cur.edges, e).map(r => ({ group: r.group, ...(rec.flip ? { flipFace: true } : {}) }));
      const notch: NonNullable<PanelTypeRule['notch']> = {};
      for (const [e, n] of Object.entries(cur.notch ?? {}) as Array<[PanelEdgeDir, NotchEdgeRule]>) notch[e] = n.group ? { group: n.group, ...(rec.flip ? { flipFace: true } : {}) } : {};
      rules[t.id] = { edges, ...(Object.keys(notch).length ? { notch } : {}) };
    } else {
      for (const e of rec.edges) edges[e] = [{ group: rec.group ?? 'fixed', ...(rec.flip ? { flipFace: true } : {}) }];
      rules[t.id] = { edges, ...(cur.notch ? { notch: cur.notch } : {}) };
    }
  }
  const bandCfg = st.edgeBandConfig, bands = { ...bandCfg.rules };
  for (const t of allPanelTypes(cfg)) {
    if (only && !only(t.id)) continue;
    const rec = RECOMMENDED[baseTypeOf(t.id)]?.band; if (!rec) continue;
    const cur: EdgeBandRule = { ...(bands[t.id] ?? (isTypeCopy(t.id) ? {} : DEFAULT_EDGE_BANDS.rules[t.id as BasePanelTypeId] ?? {})) };
    if (emptyOnly && Object.values(cur).some(v => (v ?? 0) > 0)) continue;
    for (const [e, mm] of Object.entries(rec) as Array<[PanelEdgeDir, number]>) if (!(cur[e]! > 0)) cur[e] = mm;
    bands[t.id] = cur;
  }
  await saveEdgeBandConfig({ ...bandCfg, rules: bands });
  await savePanelTypeConfig({ ...cfg, rules });
}
async function seedRecommendedRules(): Promise<void> {
  try {
    // Sürüm 2 (17 Aralık 2026): köşe + çekmece kasası rolleri eklendi; önceden kurulmuş kütüphanede HİÇ kuralı olmayan bütün roller (bağlayıcı
    // ve bant ayrı ayrı) bir kez doldurulur — girilmiş ayarlara dokunulmaz.
    const was = Number(localStorage.getItem(REC_RULES_KEY) ?? 0);
    if (was >= 1 && was < REC_RULES_V) {
      await applyRecommendedPanelRules(false, undefined, true);
      localStorage.setItem(REC_RULES_KEY, String(REC_RULES_V)); localStorage.setItem(REC_BAY_KEY, '1'); localStorage.setItem(REC_BAY_RAIL_KEY, '1');
      return;
    }
    // Sonradan eklenen roller (iç çekmece bölmesi): yalnız onlara, bir kez — öteki rollerin kullanıcı ayarına dokunulmaz.
    const done = was >= REC_RULES_V, hadBay = !!localStorage.getItem(REC_BAY_KEY);
    if (done && !localStorage.getItem(REC_BAY_KEY)) await applyRecommendedPanelRules(false, id => TYPE_BY_ID.get(baseTypeOf(id))?.group === 'bay');
    localStorage.setItem(REC_BAY_KEY, '1');
    // ilave kabinin kayıt rolleri sonradan eklendi: bölme rolleri daha önce işlendiyse yalnız onlara, bir kez
    if (done && hadBay && !localStorage.getItem(REC_BAY_RAIL_KEY)) await applyRecommendedPanelRules(false, id => baseTypeOf(id) === 'bayCabRailH' || baseTypeOf(id) === 'bayCabRailV');
    localStorage.setItem(REC_BAY_RAIL_KEY, '1');
    if (done) return;
    await applyRecommendedPanelRules();
    localStorage.setItem(REC_RULES_KEY, String(REC_RULES_V));
  } catch (err) { console.warn('[YAGO][BAĞLAYICI] önerilen panel kuralları uygulanamadı:', err); }
}

// ═════════════════════════════════════════════════ 8. KENAR BANDI ═════════════════════════════════════════════════
/* KİM NEYİ SÖYLER: bant tipi (panel tipi · kapak) × KENAR ROLÜ → bant kalınlığı (Accessories › Panel rules) · panel → kendi kenarını elle
   değiştirir (VirtualFace.edgeBands; kuralı da birleşim kuralını da ezer) · BİRLEŞİM → o kenarın boyu başka bir panele dayanıyorsa bant atılmaz
   (kural bant dese de).
   KENAR = panelin biçim ağındaki (Geometry.outlineGeometry: çizim uygulanmış, kanal / delik kesilmemiş) her KALINLIK YÜZÜ. Rolü, yüzün
   baktığı yöndeki gövde yüzünün rolüdür (roleOfDir) — panele sonradan çıkarma / çentik / çizim uygulanınca oluşan yeni yüzler de baktıkları
   role göre kendiliğinden bant alır; kenar sayısı dört değildir. Dönmüş / eğik / gönyeli panelde de aynı hesap (hepsi gövde-yerel 3B).
   BİRLEŞİM ALGISI: kenar yüzü boyunca örnek noktalar yüzün dışına `BAND_REACH` mm itilir; nokta başka bir panelin (kapak hariç) hacmine
   düşüyorsa orası örtülüdür (yüzüne dayanma · uç uca dayanma · kanala girme hepsi). Örtülü boy oranı `BAND_JOINT_COVER`'ı aşarsa birleşimdir.
   GÖRÜNÜM: bantsız kenar ham levha renginde (kahverengi), bantlı kenar yüzey renginde — paintPanelBands panel ağına köşe rengi yazar. */
/** `raw` = arayüzde ham levha rengi · `rawPaint` = 3B sahnede köşe rengi (sahne ışığı parlak; aynı ton için daha koyu yazılır) ·
 *  `band` = panel önizlemesinde BANTLI kenarın rengi (kenarın tam üstünde ince çizgi; etiket ve göstergedeki işaret de bu renk). */
export const BAND_COLORS = { raw: '#b0855a', rawEdge: '#7f5b36', rawSoft: '#d9bf9f', rawPaint: '#6f4f31', band: '#2563eb' } as const;
/** Kenar boyunun bu oranı başka panele dayanıyorsa kenar BİRLEŞİMDİR (bant atılmaz). */
export const BAND_JOINT_COVER = 0.9;
/** Temas payı (mm): kenarla komşu panel arasındaki bu kadar boşluk dayanma sayılır (arkalık boşluğu 0,5 dahil). */
const BAND_REACH = 0.75;
export interface BandTypeDef { id: BandTypeId; label: string; short: string; group: PanelTypeGroup | 'door'; plane: PanelPlane }
export const BAND_TYPES: BandTypeDef[] = [...PANEL_TYPES.map(({ id, label, short, group, plane }) => ({ id, label, short, group, plane })),
  { id: 'door', label: 'Door', short: 'Door', group: 'door', plane: 'frontal' }];
export const bandTypeDef = (id: BandTypeId | null | undefined, cfg?: PanelTypeConfig): BandTypeDef | undefined => {
  const own = BAND_TYPES.find(t => t.id === id); if (own || !id || id === 'door') return own;
  const d = panelTypeDef(id, cfg);
  return d && { id: d.id, label: d.label, short: d.short, group: d.group, plane: d.plane };
};
/** Panelin bant tipi: kapak → 'door' · baza seti → yok · ötekiler panel tipi. */
export function bandTypeOf(vf: VirtualFace | undefined | null, st: St = useAppStore.getState()): BandTypeId | null {
  if (!vf || vf.plinthId) return null;
  return vf.doorGroupId ? 'door' : panelTypeOf(vf, st);
}
/** Kuralın o kenar rolündeki bant kalınlığı (0 = bantsız). Yan yüze konmuş kapakta ön / arka kenar, kapağın sağ / sol kuralını okur. */
export function bandRuleOf(type: BandTypeId | null | undefined, role: PanelEdgeDir, cfg: EdgeBandConfig = useAppStore.getState().edgeBandConfig, notch = false): number {
  // ÇENTİK kenarı: kendi kaydı varsa o (0 = bantsız), yoksa ana kenarın kuralı.
  if (notch && type) { const n = cfg.notch?.[type]?.[role]; if (n !== undefined) return n; }
  const r = type ? cfg.rules[type] : undefined; if (!r) return 0;
  if (r[role]) return r[role]!;
  return type === 'door' && (role === 'front' || role === 'rear') ? r[role === 'front' ? 'right' : 'left'] ?? 0 : 0;
}
export const bandMm = (v: number): number => (Number.isFinite(v) && v > 0 ? Math.min(10, Math.round(v * 100) / 100) : 0);
/** Bant kalınlığı yazısı (iki ondalığa kadar: 0.45 · 1 · 2). */
export const fmtBand = (mm: number): string => String(Math.round(mm * 100) / 100);
export function saveEdgeBandConfig(cfg: EdgeBandConfig): Promise<void> {
  useAppStore.getState().setEdgeBandConfig(cfg);
  return libraryPut('settings', { id: EDGE_BAND_CONFIG_ID, ...cfg });
}
/** Tipin kenar(lar)ına bant kalınlığı (0 → bantsız). */
export function setBandRule(type: BandTypeId, roles: PanelEdgeDir | PanelEdgeDir[], mm: number): Promise<void> {
  const cfg = useAppStore.getState().edgeBandConfig, edges: EdgeBandRule = { ...(cfg.rules[type] ?? {}) }, t = bandMm(mm);
  for (const role of Array.isArray(roles) ? roles : [roles]) { if (t > 0) edges[role] = t; else delete edges[role]; }
  return saveEdgeBandConfig({ ...cfg, rules: { ...cfg.rules, [type]: edges } });
}
/** ÇENTİK kenarının bandı: mm · 0 = çentikte bant YOK · undefined = kayıt silinir (ana kenarı izler). */
export function setNotchBand(type: BandTypeId, roles: PanelEdgeDir | PanelEdgeDir[], mm: number | undefined): Promise<void> {
  const cfg = useAppStore.getState().edgeBandConfig, edges: EdgeBandRule = { ...(cfg.notch?.[type] ?? {}) };
  for (const role of Array.isArray(roles) ? roles : [roles]) { if (mm === undefined) delete edges[role]; else edges[role] = bandMm(mm); }
  const notch = { ...cfg.notch }; if (Object.keys(edges).length) notch[type] = edges; else delete notch[type];
  return saveEdgeBandConfig({ ...cfg, notch });
}
/** Çentik kenarının bant KAYDI (yoksa undefined = ana kenarı izler). */
export const notchBandOwn = (type: BandTypeId | null | undefined, role: PanelEdgeDir, cfg: EdgeBandConfig = useAppStore.getState().edgeBandConfig): number | undefined =>
  (type ? cfg.notch?.[type]?.[role] : undefined);
export const patchEdgeBandConfig = (p: Partial<EdgeBandConfig>): Promise<void> => saveEdgeBandConfig({ ...useAppStore.getState().edgeBandConfig, ...p });
/** PANELİN kenarı (elle): mm · 0 = bu kenarda bant yok · undefined = kayıt silinir (kural + birleşim izlenir). */
export function setVfEdgeBand(vfId: string, role: PanelEdgeDir, mm: number | undefined): void {
  const st = useAppStore.getState(), vf = st.virtualFaces.find(f => f.id === vfId); if (!vf) return;
  const next = { ...(vf.edgeBands ?? {}) };
  if (mm === undefined) delete next[role]; else next[role] = bandMm(mm);
  st.updateVirtualFace(vfId, { edgeBands: Object.keys(next).length ? next : undefined });
}
export const clearVfEdgeBands = (vfId: string): void => useAppStore.getState().updateVirtualFace(vfId, { edgeBands: undefined });

/** Panelin bir kenarı (kalınlık yüzü). Konumlar gövde-yerel. */
export interface BandEdge {
  /** `rol#sıra` (aynı role bakan yüzler dıştan içe sıralı). */
  key: string; role: PanelEdgeDir; curved: boolean;
  /** ÇENTİK kenarı: yüz, panelin o yöndeki en dış hizasından içeride (kolon / kiriş çentiği, L panelin iç köşesi). */
  notch: boolean;
  /** Yüzün dış normali (panel düzlemindeki bileşeni) · orta çizgisinin uçları · boyu · eni (panel kalınlığı). */
  out: Vec3; a: Vec3; b: Vec3; length: number; width: number;
  /** Kuralın değeri · panelin elle kaydı (varsa) · başka panele dayanan boy oranı · birleşim mi · dayandığı panellerin adları. */
  rule: number; own?: number; cover: number; joint: boolean; jointWith: string[];
  /** SONUÇ bant kalınlığı (0 = bantsız) ve nereden geldiği. */
  band: number; source: 'manual' | 'joint' | 'rule' | 'none';
}
interface BandPaintEdge { n: THREE.Vector3; d: number; L: THREE.Vector3; l0: number; l1: number; on: boolean; cents: Array<{ c: THREE.Vector3; n: THREE.Vector3; r: number }> | null }
export interface PanelBanding {
  /** İçerik imzası: değişince görünüm (3B renkler, önizleme) yenilenir. */
  key: string; panelId: string; vfId: string; type: BandTypeId | null; edges: BandEdge[];
  /** Bitmiş ölçü ve KESİM ölçüsü (bant düşülmüş) — panelin kendi çerçevesinde [küçük eksen, büyük eksen] sırasıyla (önizlemenin en / boy sırası). */
  size: [number, number] | null; cut: [number, number] | null;
  /** Boyama verisi (paintPanelBands). */
  thin: THREE.Vector3 | null; tRange: [number, number]; paint: BandPaintEdge[];
}
/** Örten panel: kalınlık yönü + kalınlık aralığı + geniş yüz üçgenleri (kalınlık yönüne dik düzlemde). */
interface BandSlab { id: string; name: string; uuid: string; thin: THREE.Vector3; t0: number; t1: number; u: THREE.Vector3; v: THREE.Vector3; box: THREE.Box3; tris: number[] }
const v3 = (a: THREE.Vector3): Vec3 => [round1(a.x), round1(a.y), round1(a.z)];
/** Panelin kalınlık yönü (gövde-yerel): VF normalinin ekseni panelin kendi çerçevesinde (dönmüş panelde geri döndürülür); eğri panelde ve
 *  bükümlü kapakta yok (tek bir kalınlık yönü olmaz — geniş yüzü eğridir). */
function bandThinDir(panel: Shape, vf: VirtualFace | undefined, geo: THREE.BufferGeometry): THREE.Vector3 | null {
  if (panel.parameters?.curved || panel.parameters?.bent) return null;
  const fr = panelFrameOf(panel);
  if (fr && vf) {
    const na = vf.normal.map(Math.abs), i = na.indexOf(Math.max(...na));
    if (na[i] > 0.9) return new THREE.Vector3().setComponent(i, 1).applyQuaternion(fr.inv.clone().invert()).normalize();
  }
  return largestFaceNormal(geo)?.normalize() ?? null;
}
const perpTo = (n: THREE.Vector3): THREE.Vector3 => {
  const a = Math.abs(n.x) < 0.8 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  return a.addScaledVector(n, -a.dot(n)).normalize();
};
/** Nokta (x, y) üçgen listesinin (6'şar sayı) içinde mi. */
function inTris(tris: number[], x: number, y: number, eps = 0.02): boolean {
  for (let i = 0; i < tris.length; i += 6) {
    const ax = tris[i], ay = tris[i + 1], bx = tris[i + 2], by = tris[i + 3], cx = tris[i + 4], cy = tris[i + 5];
    const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by), d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy), d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
    if (!((d1 < -eps || d2 < -eps || d3 < -eps) && (d1 > eps || d2 > eps || d3 > eps))) return true;
  }
  return false;
}
/** Bant kaynağının imzası: düz ağ + oturtulmuş komşuda gerçek ağ + bükülmüş panelde bükümün kendisi. Düz ağ bellekten aynı nesne olarak
 *  dönebilir (kanalsız raf / kapak bükülünce ayak izi AYNI ağdır) → büküm imzada yoksa düz haldeki bant (ve boya) geri geliyordu. */
const bandSrcSig = (s: BandSource): string => `${s.geo.uuid}${s.real ? `~${s.real.uuid}` : ''}${s.warp ? `^${JSON.stringify(bentVfOf(s.vf)?.bend)}` : ''}`;
interface BandSource {
  panel: Shape; vf: VirtualFace; geo: THREE.BufferGeometry; type: BandTypeId | null; thin: THREE.Vector3 | null; door: boolean;
  /** SONRADAN BÜKÜLMÜŞ panel: bant düz halinden hesaplanır (`geo` düz ayak izi); büküm yönündeki boylar açınımdır, boyama eğri panel gibi. */
  warp?: BendWarp | null;
  /** Bükülmüş komşuya OTURTULMUŞ panel: kenarlar / birleşimler oturtulmadan önceki halinden (`geo`), ölçü ve boya aralığı gerçek ağdan (`real`). */
  real?: THREE.BufferGeometry;
}
function bandSlabOf(s: BandSource, st: St): BandSlab | null {
  if (!s.thin || s.door) return null;
  const { faces } = getFacesAndGroups(s.geo), u = perpTo(s.thin), v = new THREE.Vector3().crossVectors(s.thin, u), tris: number[] = [];
  let t0 = Infinity, t1 = -Infinity;
  const box = new THREE.Box3();
  for (const f of faces) {
    for (const p of f.vertices) { const t = p.dot(s.thin); if (t < t0) t0 = t; if (t > t1) t1 = t; box.expandByPoint(p); }
    if (Math.abs(f.normal.dot(s.thin)) > 0.95) for (const p of f.vertices) tris.push(p.dot(u), p.dot(v));
  }
  return tris.length ? { id: s.panel.id, name: panelNameOf(s.vf, st), uuid: s.geo.uuid, thin: s.thin, t0, t1, u, v, box: box.expandByScalar(1), tris } : null;
}
/** BÖLÜNMÜŞ EĞRİ PANELİN ÖTEKİ PARÇASI: eğri panelin tek bir kalınlık yönü olmadığından levha (BandSlab) olamaz → parçalar birbirine kapalı ağ
 *  sınamasıyla bakar. Goker, 31 Ara 2026: "bölünen yerine kenarbandı atamasın birbirine değiyorsa; sonradan kısaldıysa otomatik yerleştirsin." */
interface BandTwin { id: string; name: string; uuid: string; box: THREE.Box3; inside: (p: Vec3) => boolean }
const _bandTwin = new WeakMap<THREE.BufferGeometry, BandTwin>();
function bandTwinOf(s: BandSource, st: St): BandTwin {
  let t = _bandTwin.get(s.geo);
  if (!t || t.id !== s.panel.id) {
    if (!s.geo.boundingBox) s.geo.computeBoundingBox();
    t = { id: s.panel.id, name: '', uuid: s.geo.uuid, box: s.geo.boundingBox!.clone().expandByScalar(1), inside: makeInsideMeshTest(s.geo) };
    _bandTwin.set(s.geo, t);
  }
  t.name = panelNameOf(s.vf, st);
  return t;
}
/** Kenar yüzünün başka panellere dayanan boy oranı + dayandığı paneller. `cols` = boy boyunca örnek sütunları (her biri yüz üstünde noktalar). */
function bandCoverOf(cols: THREE.Vector3[][], weights: number[] | null, slabs: BandSlab[], selfId: string, twins: BandTwin[] = []): { cover: number; by: string[] } {
  const hits = new Map<string, number>();
  let total = 0, covered = 0;
  cols.forEach((col, ci) => {
    const w = weights?.[ci] ?? 1; total += w;
    for (const p of col) {
      let hit: { name: string } | null = null;
      for (const s of slabs) {
        if (s.id === selfId || !s.box.containsPoint(p)) continue;
        const t = p.dot(s.thin); if (t < s.t0 - 0.05 || t > s.t1 + 0.05) continue;
        if (inTris(s.tris, p.dot(s.u), p.dot(s.v))) { hit = s; break; }
      }
      if (!hit) for (const t of twins) if (t.box.containsPoint(p) && t.inside([p.x, p.y, p.z])) { hit = t; break; }
      if (hit) { covered += w; hits.set(hit.name, (hits.get(hit.name) ?? 0) + w); return; }
    }
  });
  return { cover: total > 0 ? covered / total : 0, by: [...hits].filter(([, w]) => w >= total * 0.15).sort((x, y) => y[1] - x[1]).map(([n]) => n) };
}
/** Düz yüz, kalınlık şeridinden (kenar yüzü) geniş mi: alan ÷ yarı çevre > kalınlık + 1. Çevre = yüzün tek üçgene ait kenarları. */
function wideFlatFace(tris: Array<{ vertices: THREE.Vector3[] }>, area: number, thick: number): boolean {
  const once = new Map<string, number>(), k = (p: THREE.Vector3) => `${Math.round(p.x * 20)},${Math.round(p.y * 20)},${Math.round(p.z * 20)}`;
  for (const f of tris) for (let i = 0; i < 3; i++) {
    const a = f.vertices[i], b = f.vertices[(i + 1) % 3], ka = k(a), kb = k(b), key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`, had = once.get(key);
    once.set(key, had === undefined ? a.distanceTo(b) : -1);
  }
  let per = 0;
  for (const l of once.values()) if (l > 0) per += l;
  return per > 0 && area / (per / 2) > thick + 1;
}
function panelBandingOf(s: BandSource, body: Shape, slabs: BandSlab[], cfg: EdgeBandConfig, st: St, twins: BandTwin[] = []): PanelBanding {
  const { faces, groups } = getFacesAndGroups(s.geo), T = s.thin;
  let t0 = Infinity, t1 = -Infinity;
  if (T) for (const f of faces) for (const p of f.vertices) { const t = p.dot(T); if (t < t0) t0 = t; if (t > t1) t1 = t; }
  const thick = T ? t1 - t0 : Number(s.panel.parameters?.panelThickness) || 18;
  // Ağın `U` yönündeki kapsamı; `n`, `d` verilirse yalnız o düzlemdeki (kenar yüzündeki) köşeler.
  const extOf = (geo: THREE.BufferGeometry) => { const pos = geo.getAttribute('position') as THREE.BufferAttribute; return (U: THREE.Vector3, n?: THREE.Vector3, d = 0): [number, number] => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); if (n && Math.abs(x * n.x + y * n.y + z * n.z - d) > 0.4) continue; const c = x * U.x + y * U.y + z * U.z; if (c < lo) lo = c; if (c > hi) hi = c; } return [lo, hi]; }; };
  const realExt = s.real?.getAttribute('position') ? extOf(s.real) : null, flatExt = realExt ? extOf(s.geo) : null;
  const raws: Array<{ e: Omit<BandEdge, 'key'>; paint: BandPaintEdge }> = [];
  for (const g of groups) {
    const n = g.normal.clone().normalize();
    // Geniş yüz: düz panelde kalınlık yönüne bakan düz yüzler; eğri panelde eğri yüzler ve eğrinin düz devamı (düz + yay kapak) — kenar yüzü
    // kalınlık eninde bir şerittir (alan ÷ yarı çevre ≤ kalınlık), geniş düz yüz ondan çok büyüktür.
    if (T ? !g.isCurved && Math.abs(n.dot(T)) > 0.95 : !!g.isCurved || wideFlatFace(g.faceIndices.map(fi => faces[fi]), g.totalArea, thick)) continue;
    const nIn = T ? n.clone().addScaledVector(T, -n.dot(T)) : n.clone();
    if (nIn.lengthSq() < 1e-6) continue;
    nIn.normalize();
    // Rol, kenarın ÖNÜNDEKİ gövde yüzünden (konuma bağlı): L gövdede çentiğe bakan kenar çentik yüzünün rolünü alır.
    const role = roleOfDir(body, [nIn.x, nIn.y, nIn.z], st, [g.center.x, g.center.y, g.center.z]), tris = g.faceIndices.map(fi => faces[fi]);
    // Çentik: düz kenar yüzü panelin o yöndeki en dış noktasından içerideyse (0,6 mm pay).
    let notch = false;
    if (T && !g.isCurved) { let ext = -Infinity; for (const f of faces) for (const p of f.vertices) { const d = p.dot(nIn); if (d > ext) ext = d; } notch = ext - g.center.dot(nIn) > 0.6; }
    const own = s.vf.edgeBands?.[role], rule = bandRuleOf(s.type, role, cfg, notch);
    let cols: THREE.Vector3[][] = [], weights: number[] | null = null, length = 0, a = g.center.clone(), b = g.center.clone();
    const paint: BandPaintEdge = { n, d: 0, L: new THREE.Vector3(), l0: 0, l1: 0, on: false, cents: null };
    const byCentroid = () => { cols = tris.map(f => [f.center.clone().addScaledVector(f.normal, BAND_REACH)]); weights = tris.map(f => f.area); };
    if (g.isCurved) {
      // Eğri kenar (radüslü köşe): boy = alan ÷ kalınlık; örnekler üçgen merkezleri.
      length = thick > 0 ? g.totalArea / thick : 0;
      byCentroid();
      paint.cents = tris.map(f => ({ c: f.center, n: f.normal, r: Math.max(...f.vertices.map(p => p.distanceTo(f.center))) }));
    } else {
      // Düz kenar: yüz düzleminde (L = boy yönü, W = en yönü) kutusu; orta çizgi boyunca üç sıra örnek, yüzün dışına düşen örnek sayılmaz.
      const L = (T ? new THREE.Vector3().crossVectors(T, nIn) : perpTo(n)).normalize(), W = new THREE.Vector3().crossVectors(n, L).normalize();
      let l0 = Infinity, l1 = -Infinity, w0 = Infinity, w1 = -Infinity;
      const d = n.dot(tris[0].vertices[0]), flat: number[] = [];
      for (const f of tris) for (const p of f.vertices) {
        const l = p.dot(L), w = p.dot(W); flat.push(l, w);
        if (l < l0) l0 = l; if (l > l1) l1 = l; if (w < w0) w0 = w; if (w > w1) w1 = w;
      }
      // Eğri panelin uç yüzü yay biçimli şerittir: kutusu dolu değil → boy = alan ÷ kalınlık, örnekler üçgen merkezleri.
      const boxy = g.totalArea > (l1 - l0) * (w1 - w0) * 0.7;
      length = boxy ? l1 - l0 : thick > 0 ? g.totalArea / thick : l1 - l0;
      const at = (l: number, w: number) => new THREE.Vector3().addScaledVector(L, l).addScaledVector(W, w).addScaledVector(n, d);
      a = at(l0, (w0 + w1) / 2); b = at(l1, (w0 + w1) / 2);
      if (boxy) {
        const nCol = Math.max(6, Math.min(120, Math.ceil((l1 - l0) / 6)));
        for (let i = 0; i < nCol; i++) {
          const l = l0 + ((i + 0.5) / nCol) * (l1 - l0), col: THREE.Vector3[] = [];
          for (const k of [0.5, 0.25, 0.75]) { const w = w0 + k * (w1 - w0); if (inTris(flat, l, w)) col.push(at(l, w).addScaledVector(n, BAND_REACH)); }
          if (col.length) cols.push(col);
        }
      }
      if (cols.length < 3) byCentroid();
      // Bükülmüş komşuya oturtulmuş panel: kenar bombeyle birlikte uzamış / kısalmış olabilir → boya aralığı ve boy gerçek ağın ucuna kadar.
      if (realExt) {
        // (yalnız kenarın çoğu gerçek ağda da o düzlemdeyse: bükülmüş komşuya DAYANAN uç eğridir, düzleminde birkaç köşesi kalır — o kenar düz halindeki boyuyla kalır)
        const [r0, r1] = realExt(L, n, d), [f0, f1] = flatExt!(L), ok = r1 - r0 > (l1 - l0) * 0.5;
        if (ok && Math.abs(l0 - f0) < 0.6 && Math.abs(r0 - l0) > 0.05) { length += l0 - r0; l0 = r0; }
        if (ok && Math.abs(l1 - f1) < 0.6 && Math.abs(r1 - l1) > 0.05) { length += r1 - l1; l1 = r1; }
      }
      // Bükülmüş panelin büküm yönündeki kenarı: boy açınımdır.
      if (s.warp && Math.abs(L.x * s.warp.L[0] + L.y * s.warp.L[1] + L.z * s.warp.L[2]) > 0.9) length = bentLength(s.warp, l0 * Math.sign(L.x * s.warp.L[0] + L.y * s.warp.L[1] + L.z * s.warp.L[2]), l1 * Math.sign(L.x * s.warp.L[0] + L.y * s.warp.L[1] + L.z * s.warp.L[2]));
      Object.assign(paint, { d, L, l0, l1 });
    }
    // Kapak hiçbir panele dayanmaz (boşlukla çalışır): birleşim aranmaz.
    const cv = s.door ? { cover: 0, by: [] as string[] } : bandCoverOf(cols, weights, slabs, s.panel.id, twins);
    const joint = cfg.skipJoints && cv.cover >= BAND_JOINT_COVER;
    const band = own !== undefined ? own : joint ? 0 : rule;
    paint.on = band > 0;
    raws.push({ paint, e: {
      role, curved: !!g.isCurved, notch, out: [nIn.x, nIn.y, nIn.z], a: v3(a), b: v3(b), length: round1(length), width: round1(thick), rule, ...(own !== undefined ? { own } : {}),
      cover: Math.round(cv.cover * 100) / 100, joint, jointWith: cv.by, band, source: own !== undefined ? 'manual' : joint ? 'joint' : rule > 0 ? 'rule' : 'none',
    } });
  }
  // Sıra: rol, sonra dıştan içe (aynı role bakan çentik yüzleri panelin dış kenarından sonra gelir), sonra konum.
  raws.sort(({ e: x, paint: px }, { e: y, paint: py }) => x.role.localeCompare(y.role) || py.d - px.d || x.a[0] - y.a[0] || x.a[1] - y.a[1] || x.a[2] - y.a[2]);
  const count: Partial<Record<PanelEdgeDir, number>> = {};
  const edges: BandEdge[] = raws.map(({ e }) => ({ ...e, key: `${e.role}#${(count[e.role] = (count[e.role] ?? 0) + 1)}` }));
  // Bitmiş / kesim ölçüsü: panelin kendi çerçevesinde düzlem eksenleri; en dıştaki düz kenarların bantları düşülür.
  let size: PanelBanding['size'] = null, cut: PanelBanding['cut'] = null;
  const fr = T ? panelFrameOf(s.panel) : null;
  if (T && fr) {
    const toBody = fr.inv.clone().invert(), ax = [0, 1, 2].map(i => new THREE.Vector3().setComponent(i, 1).applyQuaternion(toBody));
    const thinI = ax.map(v => Math.abs(v.dot(T))), ti = thinI.indexOf(Math.max(...thinI)), planar = [0, 1, 2].filter(i => i !== ti);
    const dims = planar.map(i => {
      const U = ax[i]; let lo = Infinity, hi = -Infinity;
      for (const f of faces) for (const p of f.vertices) { const c = p.dot(U); if (c < lo) lo = c; if (c > hi) hi = c; }
      // Ölçü: bükülmüş panelde büküm yönünde açınım; bükülmüş komşuya oturtulmuş panelde gerçek ağın ölçüsü (kesilecek levha bombeyi de kapsar).
      const along = s.warp ? U.x * s.warp.L[0] + U.y * s.warp.L[1] + U.z * s.warp.L[2] : 0;
      const full = Math.abs(along) > 0.9 ? bentLength(s.warp!, lo * Math.sign(along), hi * Math.sign(along)) : realExt ? ((r: [number, number]) => r[1] - r[0])(realExt(U)) : hi - lo;
      let dLo = 0, dHi = 0;
      for (const { e: r } of raws) {
        if (r.curved || !(r.band > 0)) continue;
        const o = r.out[0] * U.x + r.out[1] * U.y + r.out[2] * U.z, c = ((r.a[0] + r.b[0]) * U.x + (r.a[1] + r.b[1]) * U.y + (r.a[2] + r.b[2]) * U.z) / 2;
        if (o > 0.95 && Math.abs(c - hi) < 0.6) dHi = Math.max(dHi, r.band); else if (o < -0.95 && Math.abs(c - lo) < 0.6) dLo = Math.max(dLo, r.band);
      }
      return [full, full - dLo - dHi];
    });
    size = [round1(dims[0][0]), round1(dims[1][0])];
    cut = cfg.deduct ? [Math.round(dims[0][1] * 100) / 100, Math.round(dims[1][1] * 100) / 100] : size;
  }
  const key = `${bandSrcSig(s)}|${edges.map(e => `${e.key}:${e.band}:${e.source[0]}:${e.cover}:${e.length}`).join(',')}|${cut?.join('x') ?? ''}`;
  // Bükülmüş panel eğri panel gibi boyanır (geniş yüzü tek düzlemde değil): kalınlık yönü verilmez.
  return { key, panelId: s.panel.id, vfId: s.vf.id, type: s.type, edges, size, cut, thin: s.warp ? null : T, tRange: [t0, t1], paint: raws.map(r => r.paint) };
}
const _bandBody = new Map<string, { sig: string; list: PanelBanding[] }>();
/** Panel başına bellek: panelin kendi girdileri + gövde ayarları + yalnız ona DEĞEBİLECEK komşu levhalar aynıysa sonuç aynıdır
 *  (başka bir panel değişince bütün gövde yeniden örneklenmez). Levha ağı da geometri başına saklanır. */
const _bandPanel = new Map<string, { k: string; b: PanelBanding }>();
for (const c of [_jointCache, _bandBody, _bandPanel]) sceneCaches.add(c);
const _bandSlab = new WeakMap<THREE.BufferGeometry, { k: string; slab: BandSlab | null }>();
const bandVecKey = (v: THREE.Vector3 | null): string => (v ? `${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)}` : '-');
/** Gövdenin bütün panellerinin kenar bandı durumu. Sonuç panel geometrileri / tipler / kurallar / elle kayıtlar değişene kadar saklanır. */
export function bodyBanding(bodyId: string, st: St = useAppStore.getState()): PanelBanding[] {
  const body = shapeById(bodyId, st.shapes); if (!body) return [];
  const cfg = st.edgeBandConfig;
  const srcs: BandSource[] = [];
  for (const p0 of st.shapes) {
    if (p0.type !== 'panel' || p0.parameters?.parentShapeId !== bodyId) continue;
    // Bükülmüş panel ve ona oturtulmuş komşu DÜZ halinden okunur: kenarları, rolleri ve birleşimleri düz paneldeki gibidir.
    const p = flatPanelOf(p0, st);
    const vf = vfOfPanel(p, st.virtualFaces), geo = outlineGeometry(p); if (!vf || !geo?.getAttribute('position')) continue;
    const src: BandSource = { panel: p, vf, geo, type: bandTypeOf(vf, st), thin: bandThinDir(p, vf, geo), door: isDoorPanel(p) };
    if (p !== p0 && src.thin) { if (p0.parameters?.curved) src.warp = bendWarpOf(p, vf, geo); else src.real = p0.geometry; }
    srcs.push(src);
  }
  const tail = `#${JSON.stringify(cfg.rules)}#${JSON.stringify(cfg.notch ?? {})}#${cfg.skipJoints}${cfg.deduct}#${bodyFrontAxis(body, st).facing}#${body.geometry.uuid}#${JSON.stringify(bodyFaceRolesOf(body))}`;
  const sig = `${srcs.map(s => `${s.panel.id}:${bandSrcSig(s)}:${s.type}:${s.vf.edgeBands ? JSON.stringify(s.vf.edgeBands) : ''}`).join('|')}${tail}`;
  const hit = _bandBody.get(bodyId);
  if (hit && hit.sig === sig) return hit.list;
  // Panel başına korumalı: beklenmedik bir ağ yalnız o paneli bantsız (boyasız) bırakır, gövdenin kalanı etkilenmez.
  const guard = <T,>(s: BandSource, fn: () => T): T | null => { try { return fn(); } catch (err) { console.warn(`[YAGO][KENAR BANDI] ${s.vf.description || s.panel.id} hesaplanamadı:`, err); return null; } };
  const slabs = srcs.map(s => guard(s, () => {
    const k = `${s.panel.id}|${bandVecKey(s.thin)}|${s.door}`, name = panelNameOf(s.vf, st), hit = _bandSlab.get(s.geo);
    if (hit && hit.k === k) return hit.slab && hit.slab.name !== name ? { ...hit.slab, name } : hit.slab;
    const slab = bandSlabOf(s, st);
    _bandSlab.set(s.geo, { k, slab });
    return slab;
  })).filter((x): x is BandSlab => !!x);
  if (_bandPanel.size > 600) _bandPanel.clear();
  const list = srcs.map(s => guard(s, () => {
    // Örnek noktaları panel kutusunun BAND_REACH dışına çıkmaz: kutusu buna değmeyen levha hiçbir örneği örtemez (sıra korunur).
    if (!s.geo.boundingBox) s.geo.computeBoundingBox();
    const reach = s.geo.boundingBox!.clone().expandByScalar(BAND_REACH + 0.05);
    const near = s.door ? [] : slabs.filter(sl => sl.id !== s.panel.id && sl.box.intersectsBox(reach));
    // Bölünmüş panelin levha olamayan (eğri) öteki parçaları.
    const root = s.vf.split?.root;
    const twins = root ? srcs.filter(o => o !== s && !o.thin && !o.door && o.vf.split?.root === root).map(o => bandTwinOf(o, st)).filter(t => t.box.intersectsBox(reach)) : [];
    const fr = panelFrameOf(s.panel);
    const k = `${bandSrcSig(s)}:${s.vf.id}:${s.type}:${s.vf.edgeBands ? JSON.stringify(s.vf.edgeBands) : ''}:${bandVecKey(s.thin)}:${s.door}:${fr ? fr.inv.toArray().map(x => x.toFixed(5)).join(',') : '-'}:${s.panel.parameters?.panelThickness ?? ''}`
      + `|${near.map(n => `${n.id}:${n.uuid}:${n.name}:${bandVecKey(n.thin)}`).join(';')}|${twins.map(t => `${t.id}:${t.uuid}:${t.name}`).join(';')}${tail}`;
    const hit = _bandPanel.get(s.panel.id);
    if (hit && hit.k === k) return hit.b;
    const b = panelBandingOf(s, body, near, cfg, st, twins);
    _bandPanel.set(s.panel.id, { k, b });
    return b;
  })).filter((x): x is PanelBanding => !!x);
  if (_bandBody.size > 40) _bandBody.clear();
  _bandBody.set(bodyId, { sig, list });
  return list;
}
let _bandAll: { shapes: unknown; vfs: unknown; cfg: unknown; ptc: unknown; groups: unknown; map: Map<string, PanelBanding> } | null = null;
/** Bütün paneller (panel kimliği → durum): depo dilimleri değişmedikçe aynı nesne (seçici olarak her depo değişiminde çağrılır). */
function allBanding(st: St): Map<string, PanelBanding> {
  const m = _bandAll;
  if (m && m.shapes === st.shapes && m.vfs === st.virtualFaces && m.cfg === st.edgeBandConfig && m.ptc === st.panelTypeConfig && m.groups === st.panelGroups) return m.map;
  const map = new Map<string, PanelBanding>(), bodies = new Set<string>();
  for (const p of st.shapes) if (p.type === 'panel' && p.parameters?.parentShapeId) bodies.add(p.parameters.parentShapeId as string);
  for (const id of bodies) for (const b of bodyBanding(id, st)) map.set(b.panelId, b);
  _bandAll = { shapes: st.shapes, vfs: st.virtualFaces, cfg: st.edgeBandConfig, ptc: st.panelTypeConfig, groups: st.panelGroups, map };
  return map;
}
export const panelBanding = (panelId: string | undefined, st: St = useAppStore.getState()): PanelBanding | null => (panelId ? allBanding(st).get(panelId) ?? null : null);
/** Panelin bant imzası (zustand seçicisi: komşu panel değişip birleşim oluşunca da değişir). */
export const panelBandKey = (panelId: string | undefined, st: St = useAppStore.getState()): string => panelBanding(panelId, st)?.key ?? '';

/** Kenar rolü başına özet (önizleme etiketi, satır çipi): o role bakan bütün yüzler. `band` = ortak kalınlık, karışıksa null. */
export interface BandRoleSummary { role: PanelEdgeDir; edges: BandEdge[]; band: number | null; rule: number; own?: number; joint: 'all' | 'some' | 'none'; jointWith: string[]; length: number; banded: number }
export function bandRoles(b: PanelBanding | null): BandRoleSummary[] {
  const out: BandRoleSummary[] = [];
  for (const e of b?.edges ?? []) {
    let r = out.find(x => x.role === e.role);
    if (!r) { r = { role: e.role, edges: [], band: e.band, rule: e.rule, ...(e.own !== undefined ? { own: e.own } : {}), joint: 'none', jointWith: [], length: 0, banded: 0 }; out.push(r); }
    r.edges.push(e); r.length = round1(r.length + e.length);
    if (e.band > 0) r.banded = round1(r.banded + e.length);
    if (r.band !== e.band) r.band = null;
    for (const n of e.jointWith) if (e.joint && !r.jointWith.includes(n)) r.jointWith.push(n);
  }
  for (const r of out) { const j = r.edges.filter(e => e.joint).length; r.joint = !j ? 'none' : j === r.edges.length ? 'all' : 'some'; }
  return out;
}
/** Gövdenin bant toplamı: bant kalınlığı × kenar eni (panel kalınlığı) başına toplam boy (mm) ve kenar sayısı — kalın bant önce. */
export interface BandTotal { band: number; width: number; length: number; edges: number }
export function bodyBandTotals(bodyId: string, st: St = useAppStore.getState()): { rows: BandTotal[]; joints: number; manual: number } {
  const rows: BandTotal[] = [];
  let joints = 0, manual = 0;
  for (const b of bodyBanding(bodyId, st)) for (const e of b.edges) {
    if (e.source === 'joint' && e.rule > 0) joints++;
    if (e.source === 'manual') manual++;
    if (!(e.band > 0)) continue;
    let r = rows.find(x => x.band === e.band && x.width === e.width);
    if (!r) { r = { band: e.band, width: e.width, length: 0, edges: 0 }; rows.push(r); }
    r.length = round1(r.length + e.length); r.edges++;
  }
  return { rows: rows.sort((x, y) => y.band - x.band || y.width - x.width), joints, manual };
}

/* ───────── 3B görünüm: köşe renkleri ───────── */
const _bandPainted = new WeakMap<THREE.BufferGeometry, string>();
/** Panel ağına köşe rengi yazar (malzeme rengiyle ÇARPILIR): geniş yüzler ve BANTLI kenarlar 1 (yüzey rengi) · bantsız kenarlar, kanal / delik /
 *  cep yüzleri ham levha rengi. Köşeler B-Rep yüzü başınadır (yüzler köşe paylaşmaz) → renk yüzden yüze taşmaz. Aynı imzayla yeniden boyanmaz. */
export function paintPanelBands(geo: THREE.BufferGeometry | undefined | null, b: PanelBanding | null, base = '#ffffff'): void {
  const pos = geo?.getAttribute('position') as THREE.BufferAttribute | undefined; if (!geo || !pos) return;
  const sig = `${b?.key ?? '-'}|${base}|${pos.count}`;
  if (_bandPainted.get(geo) === sig && geo.getAttribute('color')) return;
  _bandPainted.set(geo, sig);
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute, col = new Float32Array(pos.count * 3).fill(1);
  if (b) {
    // Ham renk, panel rengine ORANLA (malzeme rengi çarpınca ham renk çıksın); doğrusal renk uzayında.
    const raw = new THREE.Color(BAND_COLORS.rawPaint), bc = new THREE.Color(base);
    const rr = Math.min(1, raw.r / Math.max(bc.r, 1e-3)), rg = Math.min(1, raw.g / Math.max(bc.g, 1e-3)), rb = Math.min(1, raw.b / Math.max(bc.b, 1e-3));
    const p = new THREE.Vector3(), n = new THREE.Vector3(), T = b.thin, [t0, t1] = b.tRange;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i); n.fromBufferAttribute(nrm, i);
      let on: boolean;
      if (T && Math.abs(n.dot(T)) > 0.95) { const t = p.dot(T); on = Math.abs(t - t0) < 0.3 || Math.abs(t - t1) < 0.3; }   // geniş yüz; cep tabanı ham
      else {
        let hit: BandPaintEdge | null = null;
        for (const e of b.paint) {
          if (e.cents) { if (e.cents.some(c => Math.abs((p.x - c.c.x) * c.n.x + (p.y - c.c.y) * c.n.y + (p.z - c.c.z) * c.n.z) < 0.8 && p.distanceTo(c.c) < c.r + 1)) { hit = e; break; } continue; }
          if (n.dot(e.n) < 0.985 || Math.abs(p.dot(e.n) - e.d) > 0.4) continue;
          const l = p.dot(e.L); if (l < e.l0 - 0.6 || l > e.l1 + 0.6) continue;
          hit = e; break;
        }
        on = hit ? hit.on : !T;   // eşleşmeyen kalınlık yüzü = kanal / delik duvarı → ham (eğri panelde geniş yüz)
      }
      if (!on) { col[i * 3] = rr; col[i * 3 + 1] = rg; col[i * 3 + 2] = rb; }
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}
