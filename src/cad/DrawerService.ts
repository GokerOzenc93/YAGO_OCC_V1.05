import * as THREE from 'three';
import { create } from 'zustand';
import {
  type BackGroup, type BackPick, type CavityBox, type DoorGroup, type DrawerBackdrop, type DrawerBox, type DrawerBoxConfig, type DrawerBoxKind, type DrawerBoxType, type DrawerBottomRel,
  type DoorType, type DrawerCornerKey, type DrawerFit, type DrawerFrontFix, type DrawerPlan, type DrawerNotch, type DrawerPartKey, type DrawerRail, type DrawerRailType, type DrawerSlot, type DrawerUnit,
  type DrawerWallKey, canvasSnapshot, type PanelGroup, type RailHole, type RailHook, type RailSize, type Shape, type VirtualFace, DRAWER_BOX_DEFAULTS, DRAWER_FRONT_FIX_DEFAULT, DRAWER_RAIL_DEFAULTS, RAIL_LENGTHS,
  DRAWER_NOTCH_DEFAULT, childPanelsOf, panelOfVf, railBoxType,
  requestRebuild, sceneCaches, sceneSwap, shapeById, useAppStore,
  type BayDraft, type BayDrawerPlan, type CavityPick, type CornerKey, type DoorPick, type DrawerBayConfig, type GapSpec, type JoinPass, type PanelTypeId, type QuickBodyConfig, type QuickBodyRails,
  type RailSpec, type BayFillerShape, BAY_DEFAULTS, DEFAULT_QUICK_BODY, rememberBay,
} from './store';
import { type ExtrudeStep, type Vec3, applyShapeChanges, dominantAxisLabel, genId, getFacesAndGroups, getShapeMatrix, localBboxOf, rebuildBodySolid, cloneJson as clone } from './Geometry';
import {
  type FaceCtx, bodyLocalBox, panelLocalBox, panelShape, planeAxes, slabOf, vfOnFace,
  collectObstacles, createPanelGroupFromCavity, deletePanelGroupWithMembers, effectiveJoins, gridForObstacles, groupBoundsPanelPredicate, rayCavityCandidates, retargetPanelGroup,
} from './PanelGroupService';
import { backCandidatesAt, backPickObstacle, backPreviewStamp, createBackGroupFromPick, deleteBackGroupWithMembers, isBackPanel, setBackDefaults } from './BackService';
import {
  DOOR_TYPE_LABEL, doorLeafMembers, doorLeaves, doorMemberRects, isDoorPanel, solveDoorTree,
  createDoorGroupFromPick, deleteDoorGroupWithMembers, doorCandidatesAt, setDoorLeafTypes, setDoorNodeSplit, setVfDoorBound,
} from './DoorService';
import type { PlinthSet } from './PlinthService';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DRAWER_BOXES_ID, DRAWER_RAILS_ID, type HoleCutter, holeCutterOf, libraryPut } from './AccessoryService';
import { whenBodySettled, whenDecorIdle, whenRebuildIdle, withEngineSession } from './PanelEngine';
import { GROUND_PLANE, cancelCommand, setPanelOpen, useDraft } from './Draft';
import { cancelDim, useDim } from './Dim';

/* ÇEKMECE KASASI SERVİSİ (Accessories › Drawer box)
   1) KASA KURULUMU — küçük bir referans küpe GERÇEK paneller: sol / sağ yan · ön · arka gövde paneli (VF sırası = köşede kim geçer), en önde
      TEMSİLİ KAPAK (küp derinliği = kasa + kapak; kapak kasayı yanlardan / üstten / alttan taşar — ok adımları), taban ise küpün ALT yüzünde
      bir arkalık grubu (BackService eksenden bağımsızdır: axis 1, side −1). Taban KENAR BAŞINA bağlanır: kanallı (duvara girer), çakma (duvar
      tabanın üstüne oturur) ya da — yalnız kapakta — düz (kapağın iç yüzünde biter); ön duvar yoksa taban kapağa kanalla girebilir.
      Parçalar sıradan paneldir: oklar (extrude / dimensions edit / move), çizimle şekil, rol, bant ve bağlayıcı aynen çalışır.
   2) DÖKÜM (snapshot) — gövdenin VF'leri + panel adımları + grupları saf veri olarak yazılır; geri yüklemede paneller VF'den kurulur, gerisini
      motor üretir. Kasa kütüphanede bu dökümle saklanır.
   3) ATÖLYE — kasanın kendi sade sahnesi: asıl sahne (gövdeler, paneller, gruplar, çizimler, ölçüler) kenara alınır, sahnede yalnız kasanın
      geçici gövdesi durur; kapanınca asıl sahne OLDUĞU GİBİ geri konur (yeniden üretim yok, giriş animasyonu yok).
   4) RAYLAR — ray ailesi (tip: gizli / metal yanaklı / TELESKOPİK, boylar, rayın ölçüleri + vida delikleri, kasanın raya oturuşu, kasa panel
      kalınlıkları, gizli rayın arka KANCA deliği, teleskopik rayın kasa yanı delikleri) kütüphanede; 6. bölüm.
   5) DOLABA YERLEŞTİRME — çekmece kapağının arkasına ray çifti + kasa: yer / ölçü dolaptan ÇÖZÜLÜR (solveDrawer), kasa dökümünden AYRI BİR
      GÖVDE olarak kurulur (dolabın motoruna dokunmaz), ray delikleri dolabın yan panellerine kesici olarak verilir; 7. bölüm.
   6) DELİKLER — hepsi `drawerHoleCuttersFor`: dolabın yanlarına ray vidaları · kasanın ön paneline + kapağa KAPAK VİDALARI (`frontFix`, kasanın
      ayarı) · kasanın arka paneline kanca · kasa yanlarına teleskopik iç ray vidaları. */

// ═════════════════════════════════════════════════ 1. SABİTLER · KÜÇÜK YARDIMCILAR ═════════════════════════════════════════════════
/** Dört duvar (köşe birleşimi bunların arasında). */
/** Metal rayın taşıyıcısının (kızağın) üstü, rayın sıfırından — modül başında: yanağın oturma yüksekliği bundan türer. */
const RAIL_CARRIER_H_ = 12.6;
export const DRAWER_PARTS: DrawerWallKey[] = ['left', 'right', 'front', 'back'];
export const DRAWER_SLOTS: DrawerSlot[] = ['left', 'right', 'front', 'back', 'notch', 'bottom', 'door'];
export const DRAWER_SLOT_LABEL: Record<DrawerSlot, string> = { left: 'Left side', right: 'Right side', front: 'Front', back: 'Back', notch: 'Notch walls', bottom: 'Bottom', door: 'Door' };
export const DRAWER_TYPE_LABEL: Record<DrawerBoxType, string> = { wood: 'Wood box', metal: 'Metal box' };
export const DRAWER_TYPE_SUB: Record<DrawerBoxType, string> = {
  wood: 'Four wooden walls and a bottom',
  metal: 'Wooden back and bottom only — the sides are metal rails',
};
export const DRAWER_KINDS: DrawerBoxKind[] = ['standard', 'pantry', 'sink'];
export const DRAWER_KIND_LABEL: Record<DrawerBoxKind, string> = { standard: 'Standard', pantry: 'Pantry', sink: 'Sink' };
export const DRAWER_KIND_SUB: Record<DrawerBoxKind, string> = {
  standard: 'a plain box behind the door',
  pantry: 'inner drawer with its own hidden door',
  sink: 'a notch at the back for the sink trap',
};
/** Köşe → [yan, ön / arka] parçası. */
export const DRAWER_CORNERS: Record<DrawerCornerKey, [DrawerWallKey, DrawerWallKey]> = { fl: ['left', 'front'], fr: ['right', 'front'], bl: ['left', 'back'], br: ['right', 'back'] };
/** Gövde yüzüne oturan parçalar (yüz normali). Sink kasanın öteki parçaları yüze oturmaz — köşeleri burada hesaplanır. */
type DrawerFaceKey = DrawerWallKey | 'door';
const FACE_N: Record<DrawerFaceKey, Vec3> = { left: [-1, 0, 0], right: [1, 0, 0], front: [0, 0, 1], back: [0, 0, -1], door: [0, 0, 1] };
/** VF işareti → arayüzdeki yuva. */
const PIECE_SLOT: Record<DrawerPartKey, DrawerSlot> = {
  left: 'left', right: 'right', front: 'front', back: 'back', door: 'door', backL: 'back', backR: 'back', notchL: 'notch', notchR: 'notch', notchF: 'notch', bottom: 'bottom',
};
const MIN_T = 1, MAX_T = 60;
/** Kapağın taşma adımları (`outer` ok adımı) bu önekle tanınır: her kurulumda ayardan yeniden yazılır, elle verilen adımlar korunur. */
const OVERLAY_STEP = 'dov-';
export const isDrawerOverlayStep = (s: { id?: string }): boolean => String(s.id ?? '').startsWith(OVERLAY_STEP);
const num = (v: unknown, d: number, lo = 0, hi = 9999): number => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
/** Duvarla taban: kanal · panel tabanın üstünde · panel yere iner, taban ona DAYANIR ('butt'). */
const WALL_REL = (v: unknown, d: DrawerBottomRel): DrawerBottomRel => (v === 'groove' || v === 'nail' || v === 'butt' ? v : d);
const r1 = (n: number): number => Math.round(n * 10) / 10;

/** Kasa tipinde / türünde bu yuva var mı: metal kutuda yanlar metal profil (panel değil), tahta ön yok; kertik panelleri yalnız sink kasada. */
export const drawerSlotAllowed = (type: DrawerBoxType, slot: DrawerSlot, kind: DrawerBoxKind = 'standard'): boolean =>
  (slot === 'notch' ? kind === 'sink' : type !== 'metal' || slot === 'back' || slot === 'bottom' || slot === 'door');
/** Bu kasanın yuvaları (arayüz sırası). */
export const drawerSlotsOf = (cfg: Pick<DrawerBoxConfig, 'type' | 'kind'>): DrawerSlot[] => DRAWER_SLOTS.filter(s => drawerSlotAllowed(cfg.type, s, cfg.kind));
/** Yuvanın adı: kiler kasada kapak kasanın kendi GİZLİ KAPAĞIDIR. */
export const drawerSlotLabel = (cfg: Pick<DrawerBoxConfig, 'kind'>, slot: DrawerSlot): string => (slot === 'door' && cfg.kind === 'pantry' ? 'Hidden door' : DRAWER_SLOT_LABEL[slot]);
/** Kapak dolabın kapağının TEMSİLİ mi (standart / sink) — yoksa kasanın kendi parçası mı (kiler: gizli kapak). */
export const drawerDoorStandIn = (cfg: Pick<DrawerBoxConfig, 'kind'>): boolean => cfg.kind !== 'pantry';
/** Kayıttan / elden gelen ayarı tamamlar (eksik alan → tipin varsayılanı; 1. aşamanın tek `mount` değeri kenarlara yayılır). */
export function normalizeDrawerConfig(raw: Partial<DrawerBoxConfig> | null | undefined): DrawerBoxConfig {
  const type: DrawerBoxType = raw?.type === 'metal' ? 'metal' : 'wood', d = DRAWER_BOX_DEFAULTS[type].config;
  const kind: DrawerBoxKind = raw?.kind === 'pantry' || raw?.kind === 'sink' ? raw.kind : 'standard';
  const parts = {} as DrawerBoxConfig['parts'];
  for (const k of DRAWER_PARTS) {
    parts[k] = { on: drawerSlotAllowed(type, k) && (raw?.parts?.[k]?.on ?? d.parts[k].on), thickness: num(raw?.parts?.[k]?.thickness, d.parts[k].thickness, MIN_T, MAX_T) };
  }
  const joins = {} as DrawerBoxConfig['joins'];
  for (const c of Object.keys(DRAWER_CORNERS) as DrawerCornerKey[]) joins[c] = raw?.joins?.[c] === 'cross' ? 'cross' : 'side';
  const rd = raw?.door, dd = d.door, ro = rd?.overlay as (Partial<DrawerBoxConfig['door']['overlay']> & { side?: number }) | undefined;
  const door: DrawerBoxConfig['door'] = {
    on: rd?.on ?? dd.on, thickness: num(rd?.thickness, dd.thickness, MIN_T, MAX_T),
    // önceki kayıtlarda iki yan tek değerdi (`side`)
    overlay: {
      left: num(ro?.left ?? ro?.side, dd.overlay.left, 0, 500), right: num(ro?.right ?? ro?.side, dd.overlay.right, 0, 500),
      top: num(ro?.top, dd.overlay.top, 0, 500), bottom: num(ro?.bottom, dd.overlay.bottom, 0, 500),
    },
  };
  const rn = raw?.notch, dn = DRAWER_NOTCH_DEFAULT;
  const notch: DrawerNotch = {
    wMode: rn?.wMode === 'rest' ? 'rest' : 'size', width: num(rn?.width, dn.width, 20, 5000), side: num(rn?.side, dn.side, 20, 5000),
    dMode: rn?.dMode === 'rest' ? 'rest' : 'size', depth: num(rn?.depth, dn.depth, 20, 5000), front: num(rn?.front, dn.front, 20, 5000),
    walls: {
      on: rn?.walls?.on ?? dn.walls.on, thickness: num(rn?.walls?.thickness, dn.walls.thickness, MIN_T, MAX_T),
      pieces: { left: rn?.walls?.pieces?.left ?? true, right: rn?.walls?.pieces?.right ?? true, front: rn?.walls?.pieces?.front ?? true },
    },
    // Önceki kayıtta köşeler ikişer ikişer tek değerdi (`back` / `front`).
    joins: (() => {
      const j = (rn?.joins ?? {}) as Partial<DrawerNotch['joins']> & { back?: string; front?: string };
      const bk = (v?: string) => (v === 'notch' ? 'notch' as const : 'back' as const), fr = (v?: string) => (v === 'side' ? 'side' as const : 'cross' as const);
      return { backL: bk(j.backL ?? j.back), backR: bk(j.backR ?? j.back), frontL: fr(j.frontL ?? j.front), frontR: fr(j.frontR ?? j.front) };
    })(),
  };
  const b = raw?.bottom, db = d.bottom;
  const legacy = !b?.rel && (b?.mount === 'nailed' || b?.mount === 'grooved') ? b.mount : null;
  const legacyRel: DrawerBottomRel | null = legacy === 'nailed' ? 'nail' : legacy === 'grooved' ? 'groove' : null;
  const rel = {} as DrawerBoxConfig['bottom']['rel'];
  for (const k of DRAWER_PARTS) rel[k] = WALL_REL(b?.rel?.[k] ?? legacyRel, db.rel[k]);
  rel.notch = WALL_REL(b?.rel?.notch, db.rel.notch);
  const rdoor = b?.rel?.door ?? (legacy === 'nailed' ? 'butt' : legacy === 'grooved' ? 'groove' : undefined);
  rel.door = rdoor === 'groove' || rdoor === 'butt' ? rdoor : db.rel.door;
  const rf = raw?.frontFix, df = DRAWER_FRONT_FIX_DEFAULT;
  const frontFix: DrawerFrontFix = {
    on: !!rf?.on, frontD: num(rf?.frontD, df.frontD, 0.5, 40), frontDepth: num(rf?.frontDepth, df.frontDepth, 0.5, 80), doorD: num(rf?.doorD, df.doorD, 0.5, 40),
    doorDepth: num(rf?.doorDepth, df.doorDepth, 0.5, 80), side: num(rf?.side, df.side, 5, 2000), midFrom: num(rf?.midFrom, df.midFrom, 0, 5000), rows: rf?.rows === 1 ? 1 : 2,
    bottom: num(rf?.bottom, df.bottom, 5, 2000), top: num(rf?.top, df.top, 5, 2000),
  };
  return {
    type, kind, parts, joins, door, notch, frontFix,
    bottom: {
      on: b?.on ?? db.on, rel, thickness: num(b?.thickness, db.thickness, MIN_T, MAX_T), start: num(b?.start, db.start), inset: num(b?.inset, db.inset),
      clear: { above: num(b?.clear?.above, db.clear.above, 0, 20), below: num(b?.clear?.below, db.clear.below, 0, 20), depth: num(b?.clear?.depth, db.clear.depth, 0, 20) },
    },
  };
}
/* ───────── KAPAK VİDALARI: ön panel ↔ kapak ─────────
   Yerler KASANIN ön yüzünde (kasa-yerel: x enine 0 … w, y yukarı 0 … h); kasa dolaba yerleşince aynı kural dolaptan gelen ölçüye uygulanır.
   Sütunlar: iki yandan `side` içeride (kasa dar kalırsa tek sütun, ortada) + kasa `midFrom`'dan genişse ortada bir sütun daha.
   Satırlar: alttan `bottom`, üstten `top` (`rows` 1 ya da araları 16 mm'den azsa tek satır, yüksekliğin ortasında). */
export const drawerFrontFixOn = (cfg: DrawerBoxConfig): boolean => cfg.frontFix.on && cfg.type === 'wood' && cfg.parts.front.on;
export function drawerFrontFixPoints(cfg: DrawerBoxConfig, size: { w: number; h: number }): Array<{ x: number; y: number }> {
  if (!drawerFrontFixOn(cfg)) return [];
  const f = cfg.frontFix, { w, h } = size;
  const xs = w - 2 * f.side < 16 ? [w / 2] : [f.side, ...(f.midFrom > 0 && w >= f.midFrom - 0.01 ? [w / 2] : []), w - f.side];
  const ys = f.rows === 1 || h - f.top - f.bottom < 16 ? [h / 2] : [f.bottom, h - f.top];
  return ys.flatMap(y => xs.map(x => ({ x: r1(x), y: r1(y) })));
}
/** Uyarı (kart altında): delik ön panelin / kapağın dışına düşüyor ya da kapağı deliyor. */
export function drawerFrontFixNote(cfg: DrawerBoxConfig): string | null {
  if (!cfg.frontFix.on) return null;
  if (cfg.type !== 'wood' || !cfg.parts.front.on) return 'Needs a front panel — add the front in step 2';
  if (cfg.door.on && cfg.frontFix.doorDepth > cfg.door.thickness - 1.5) return `The door hole (${cfg.frontFix.doorDepth}) goes through the ${cfg.door.thickness} mm door`;
  return null;
}
export const defaultDrawerConfig = (type: DrawerBoxType): DrawerBoxConfig => clone(DRAWER_BOX_DEFAULTS[type].config);
/** Gövdede saklı kasa ayarı (yoksa null). */
export const drawerConfigOf = (body: Shape | undefined | null): DrawerBoxConfig | null =>
  (body?.parameters?.drawerBox ? normalizeDrawerConfig(body.parameters.drawerBox as DrawerBoxConfig) : null);
const drawerBottomsOf = (bodyId: string, st = useAppStore.getState()): BackGroup[] => st.backGroups.filter(g => g.shapeId === bodyId && g.drawerBottom);
/** VF hangi yuvanın: parça işaretinden (sink kasada arka iki parça = arka, kertik panelleri = kertik), taban kasanın arkalık grubundan. */
export function drawerSlotOfVf(vf: VirtualFace | undefined | null, st = useAppStore.getState()): DrawerSlot | null {
  if (!vf) return null;
  if (vf.drawerPart) return PIECE_SLOT[vf.drawerPart];
  return vf.backGroupId && st.backGroups.some(g => g.id === vf.backGroupId && g.drawerBottom) ? 'bottom' : null;
}
/** Yuvanın VF'leri (çoğunda tek; sink kasada arka 2, kertik 3 parça; taban: grubun parçaları ya da U taban). */
export function drawerSlotVfs(bodyId: string, slot: DrawerSlot, st = useAppStore.getState()): VirtualFace[] {
  const own = st.virtualFaces.filter(f => f.shapeId === bodyId && !!f.drawerPart && PIECE_SLOT[f.drawerPart] === slot);
  if (own.length || slot !== 'bottom') return own;
  const g = drawerBottomsOf(bodyId, st)[0];
  return g ? st.virtualFaces.filter(f => g.memberVfIds.includes(f.id)) : [];
}
/** Yuvanın (ilk) VF'si — yoksa undefined. */
export const drawerSlotVf = (bodyId: string, slot: DrawerSlot, st = useAppStore.getState()): VirtualFace | undefined => drawerSlotVfs(bodyId, slot, st)[0];
export const drawerSlotOn = (cfg: DrawerBoxConfig, slot: DrawerSlot): boolean =>
  (slot === 'bottom' ? cfg.bottom.on : slot === 'door' ? cfg.door.on : slot === 'notch' ? drawerNotchPieces(cfg).length > 0 : cfg.parts[slot].on);
/** Sink kasada açık kertik parçaları (kertik panelleri kapalıysa boş). */
export const drawerNotchPieces = (cfg: DrawerBoxConfig): Array<'left' | 'right' | 'front'> => {
  const n = cfg.notch;
  return cfg.kind === 'sink' && n.walls.on ? (['left', 'front', 'right'] as const).filter(k => n.walls.pieces[k]) : [];
};
export const drawerSlotThickness = (cfg: DrawerBoxConfig, slot: DrawerSlot): number =>
  (slot === 'bottom' ? cfg.bottom.thickness : slot === 'door' ? cfg.door.thickness : slot === 'notch' ? cfg.notch.walls.thickness : cfg.parts[slot].thickness);
/** Kapağın küpte kapladığı derinlik (kapak yoksa 0). Küp derinliği = kasa derinliği + bu. */
export const drawerDoorDepth = (cfg: DrawerBoxConfig): number => (cfg.door.on ? cfg.door.thickness : 0);
/** Tabanın ön kenarı neye bakar: ön duvar, yoksa kapak, o da yoksa hiçbir şey (taban küpün önünde biter). */
export const drawerFrontBound = (cfg: DrawerBoxConfig): 'front' | 'door' | null => (cfg.parts.front.on ? 'front' : cfg.door.on ? 'door' : null);
export type DrawerEdgeKey = DrawerWallKey | 'door' | 'notch';
/** Tabanın sınırladığı kenarlar (var olan duvarlar + ön sınır + sink kasada kertik panelleri) ve her birinin birleşimi. */
export function drawerBottomEdges(cfg: DrawerBoxConfig): Array<{ key: DrawerEdgeKey; rel: DrawerBottomRel }> {
  const fb = drawerFrontBound(cfg);
  const keys: DrawerEdgeKey[] = [
    ...(['left', 'right', 'back'] as const).filter(k => cfg.parts[k].on), ...(drawerSlotOn(cfg, 'notch') ? ['notch' as const] : []), ...(fb ? [fb] : []),
  ];
  return keys.map(key => ({ key, rel: cfg.bottom.rel[key] }));
}
/** Herhangi bir kenarda kanal var mı (yoksa taban kasanın altında durur, `start` okunmaz). */
export const drawerBottomGrooved = (cfg: DrawerBoxConfig): boolean => drawerBottomEdges(cfg).some(e => e.rel === 'groove');

/** HAZIR KURULUŞLAR (özet satırı): bilinen birleşim takımlarının adı. Elle karışık seçimde hiçbiri değildir. */
export type DrawerBottomPreset = 'groove' | 'frontBackOn' | 'under';
export const DRAWER_BOTTOM_PRESETS: Array<{ key: DrawerBottomPreset; label: string; sub: string; rel: DrawerBoxConfig['bottom']['rel'] }> = [
  { key: 'groove', label: 'All in a groove', sub: 'every wall has a groove', rel: { left: 'groove', right: 'groove', front: 'groove', back: 'groove', door: 'groove', notch: 'groove' } },
  { key: 'frontBackOn', label: 'Front & back on top', sub: 'sides grooved', rel: { left: 'groove', right: 'groove', front: 'nail', back: 'nail', door: 'groove', notch: 'groove' } },
  { key: 'under', label: 'Under the walls', sub: 'walls stand on it', rel: { left: 'nail', right: 'nail', front: 'nail', back: 'nail', door: 'butt', notch: 'nail' } },
];
export function drawerBottomPresetOf(cfg: DrawerBoxConfig): DrawerBottomPreset | null {
  const keys = drawerBottomEdges(cfg).map(e => e.key);
  return DRAWER_BOTTOM_PRESETS.find(p => keys.every(k => p.rel[k] === cfg.bottom.rel[k]))?.key ?? null;
}

/** Gövdenin ölçüsü değişirken (`applyShapeChanges` OCC ile beklerken) kullanıcı kasa ayarını değiştirmiş olabilir: gövde, beklemeden ÖNCE
 *  alınmış parametrelerle yazılır → yazma anındaki GÜNCEL kasa ayarı (ve sink kanalları) korunur. */
function keepLiveDrawerConfig(id: string, patch: Partial<Shape>): void {
  const live = useAppStore.getState().shapes.find(x => x.id === id)?.parameters;
  const keep = live && patch.parameters ? { drawerBox: live.drawerBox, drawerGrooves: live.drawerGrooves, drawerApplied: live.drawerApplied } : null;
  useAppStore.getState().updateShape(id, keep ? { ...patch, parameters: { ...patch.parameters, ...keep } } : patch);
}
/** Köşe birleşimlerinden VF sırası (önce gelen geçer); kapak her zaman en önde. Fırıldak dizilişte (döngü) yanlar önce. */
export function drawerOrderFor(cfg: DrawerBoxConfig): { order: DrawerFaceKey[]; cyclic: boolean } {
  const door: DrawerFaceKey[] = cfg.door.on ? ['door'] : [];
  // Sink kasada yüze oturan tek parça kapaktır; öteki parçaların köşeleri hesaplanır (döngü de kurulabilir).
  if (cfg.kind === 'sink') return { order: door, cyclic: false };
  const on = DRAWER_PARTS.filter(k => cfg.parts[k].on);
  const after = new Map<DrawerWallKey, Set<DrawerWallKey>>(on.map(k => [k, new Set<DrawerWallKey>()]));   // k → k'den ÖNCE gelmesi gerekenler
  for (const c of Object.keys(DRAWER_CORNERS) as DrawerCornerKey[]) {
    const [side, cross] = DRAWER_CORNERS[c];
    if (!cfg.parts[side].on || !cfg.parts[cross].on) continue;
    const [first, second] = cfg.joins[c] === 'side' ? [side, cross] : [cross, side];
    after.get(second)!.add(first);
  }
  const order: DrawerWallKey[] = [], left = new Set(on);
  while (left.size) {
    const next = on.find(k => left.has(k) && [...after.get(k)!].every(p => !left.has(p)));
    if (!next) return { order: [...door, ...on], cyclic: true };   // döngü: tanım sırası (sol · sağ · ön · arka) — yanlar geçer
    order.push(next); left.delete(next);
  }
  return { order: [...door, ...order], cyclic: false };
}
/** Köşede GERÇEKTE geçen parça (döngüde yanlar). */
export function drawerJoinsEffective(cfg: DrawerBoxConfig): DrawerBoxConfig['joins'] {
  return drawerOrderFor(cfg).cyclic ? { fl: 'side', fr: 'side', bl: 'side', br: 'side' } : cfg.joins;
}

// ───────── SİNK KASA: kertik + parçaların yeri (saf hesap; kurulum, hayaletler ve küçük resimler aynı sonucu okur) ─────────
type Box3 = { min: Vec3; max: Vec3 };
/** Kertik boşluğu (kasa-yerel): x a..b (enine ortalı), z 0..nd (arkadan). Ölçü ya kertiğin kendisinden ya kalandan gelir; kasaya sığdırılır. */
export function drawerNotchRect(cfg: DrawerBoxConfig, w: number, d: number): { a: number; b: number; nd: number; nw: number } {
  const n = cfg.notch, t = (k: DrawerWallKey) => (cfg.parts[k].on ? cfg.parts[k].thickness : 0), tn = n.walls.on ? n.walls.thickness : 0;
  const maxW = Math.max(40, w - 2 * (Math.max(t('left'), t('right')) + tn + 30)), maxD = Math.max(40, d - t('front') - tn - 30);
  const nw = r1(Math.min(maxW, Math.max(40, n.wMode === 'rest' ? w - 2 * n.side : n.width)));
  const nd = r1(Math.min(maxD, Math.max(40, n.dMode === 'rest' ? d - n.front : n.depth)));
  const a = r1((w - nw) / 2);
  return { a, b: r1(a + nw), nd, nw };
}
export interface DrawerSinkLayout {
  notch: { a: number; b: number; nd: number; nw: number };
  /** parça → kutusu (kasa-yerel) */
  walls: Partial<Record<DrawerPartKey, Box3>>;
  /** U taban: (x, z) köşeleri + alt / üst yüz */
  bottom: { poly: Array<[number, number]>; y0: number; y1: number } | null;
  /** kanallar: hangi parçadan hangi kutu çıkarılır */
  grooves: Array<{ part: DrawerPartKey; box: Box3 }>;
}
const GROOVE_MOUTH = 1;
/** Sink kasanın tüm parçaları. `size.d` = kasanın kendi derinliği (kapak hariç). Köşede kim geçer: `joins` (dış köşeler) + `notch.joins`. */
export function drawerSinkLayout(cfg: DrawerBoxConfig, size: { w: number; h: number; d: number }): DrawerSinkLayout {
  const { w, h, d } = size, p = cfg.parts, n = cfg.notch, b = cfg.bottom, j = cfg.joins;
  const t = (k: DrawerWallKey) => (p[k].on ? p[k].thickness : 0), tl = t('left'), tr = t('right'), tf = t('front'), tb = t('back');
  const notchOn = n.walls.on, tn = notchOn ? n.walls.thickness : 0, nr = drawerNotchRect(cfg, w, d), { a, b: bx, nd } = nr;
  // Kertik parçaları ayrı ayrı kapanabilir; kapalı parçanın köşesinde öteki parça kertiğin kenarında biter.
  const pc = { L: notchOn && n.walls.pieces.left, R: notchOn && n.walls.pieces.right, F: notchOn && n.walls.pieces.front }, nj = n.joins;
  const base = b.on && drawerBottomGrooved(cfg) ? b.start : 0, bt = b.thickness;
  const y0 = (k: DrawerEdgeKey) => (b.on && b.rel[k] === 'nail' ? base + bt : 0);
  const walls: DrawerSinkLayout['walls'] = {};
  if (p.left.on) walls.left = { min: [0, y0('left'), j.bl === 'side' || !p.back.on ? 0 : tb], max: [tl, h, j.fl === 'side' || !p.front.on ? d : d - tf] };
  if (p.right.on) walls.right = { min: [w - tr, y0('right'), j.br === 'side' || !p.back.on ? 0 : tb], max: [w, h, j.fr === 'side' || !p.front.on ? d : d - tf] };
  if (p.front.on) walls.front = { min: [j.fl === 'side' ? tl : 0, y0('front'), d - tf], max: [j.fr === 'side' ? w - tr : w, h, d] };
  if (p.back.on) {
    walls.backL = { min: [j.bl === 'side' ? tl : 0, y0('back'), 0], max: [pc.L && nj.backL === 'notch' ? a - tn : a, h, tb] };
    walls.backR = { min: [pc.R && nj.backR === 'notch' ? bx + tn : bx, y0('back'), 0], max: [j.br === 'side' ? w - tr : w, h, tb] };
  }
  const yn = y0('notch');
  if (pc.L) walls.notchL = { min: [a - tn, yn, p.back.on && nj.backL === 'back' ? tb : 0], max: [a, h, pc.F && nj.frontL === 'side' ? nd + tn : nd] };
  if (pc.R) walls.notchR = { min: [bx, yn, p.back.on && nj.backR === 'back' ? tb : 0], max: [bx + tn, h, pc.F && nj.frontR === 'side' ? nd + tn : nd] };
  if (pc.F) walls.notchF = { min: [pc.L && nj.frontL === 'cross' ? a - tn : a, yn, nd], max: [pc.R && nj.frontR === 'cross' ? bx + tn : bx, h, nd + tn] };
  if (!b.on) return { notch: nr, walls, bottom: null, grooves: [] };
  // Taban kenarı: kanal → panele `inset` girer · panel tabanın üstünde → panelin dış yüzüne kadar · panel yok → kasanın kenarı.
  const into = (k: DrawerEdgeKey, tt: number) => (b.rel[k] === 'nail' ? tt : b.rel[k] === 'groove' ? Math.min(b.inset, tt) : 0);
  const fb = drawerFrontBound(cfg);
  const xL = p.left.on ? tl - into('left', tl) : 0, xR = p.right.on ? w - tr + into('right', tr) : w, zB = p.back.on ? tb - into('back', tb) : 0;
  const zF = fb === 'front' ? d - tf + into('front', tf) : fb === 'door' ? d + into('door', cfg.door.thickness) : d;
  const nIn = tn - into('notch', tn), nxL = pc.L ? a - nIn : a, nxR = pc.R ? bx + nIn : bx, nz = pc.F ? nd + nIn : nd;
  const bottom = { poly: [[xL, zB], [nxL, zB], [nxL, nz], [nxR, nz], [nxR, zB], [xR, zB], [xR, zF], [xL, zF]] as Array<[number, number]>, y0: base, y1: base + bt };
  // Kanallar: tabanın kalınlığı + üst / alt pay, panelin iç yüzünden `inset + pay` derin; panel boyunca (ağzı 1 mm taşar → temiz kesim).
  const gy0 = base - b.clear.below, gy1 = base + bt + b.clear.above, deep = (tt: number) => Math.min(tt - 0.5, Math.min(b.inset, tt) + b.clear.depth);
  const grooves: DrawerSinkLayout['grooves'] = [], M = GROOVE_MOUTH;
  const gx = (part: DrawerPartKey, x0: number, x1: number) => { const wb = walls[part]; if (wb) grooves.push({ part, box: { min: [x0, gy0, wb.min[2] - M], max: [x1, gy1, wb.max[2] + M] } }); };
  const gz = (part: DrawerPartKey, z0: number, z1: number) => { const wb = walls[part]; if (wb) grooves.push({ part, box: { min: [wb.min[0] - M, gy0, z0], max: [wb.max[0] + M, gy1, z1] } }); };
  if (b.rel.left === 'groove') gx('left', tl - deep(tl), tl + M);
  if (b.rel.right === 'groove') gx('right', w - tr - M, w - tr + deep(tr));
  if (b.rel.front === 'groove') gz('front', d - tf - M, d - tf + deep(tf));
  if (b.rel.back === 'groove') { gz('backL', tb - deep(tb), tb + M); gz('backR', tb - deep(tb), tb + M); }
  if (b.rel.notch === 'groove') {
    gx('notchL', a - tn - M, a - tn + deep(tn)); gx('notchR', bx + tn - deep(tn), bx + tn + M); gz('notchF', nd + tn - deep(tn), nd + tn + M);
  }
  if (fb === 'door' && b.rel.door === 'groove') grooves.push({ part: 'door', box: { min: [xL, gy0, d - M], max: [xR, gy1, d + deep(cfg.door.thickness)] } });
  return { notch: nr, walls, bottom, grooves };
}
/** Kapağın kutusu (kasa-yerel): kasanın önünde, dört yana `overlay` kadar taşar. */
const doorBox = (cfg: DrawerBoxConfig, w: number, h: number, d: number): Box3 => {
  const o = cfg.door.overlay;
  return { min: [-o.left, -o.bottom, d], max: [w + o.right, h + o.top, d + cfg.door.thickness] };
};
/** Yuvanın TEMSİLİ kutuları (gövde-yerel; sahnedeki hayalet + vurgu + küçük resimler). `size` = küp (kapak dahil). Sink kasada arka iki,
 *  kertik üç kutudur; U taban tek kutu (çevresi) olarak döner. */
export function drawerSlotBoxes(cfg: DrawerBoxConfig, size: { w: number; h: number; d: number }, slot: DrawerSlot): Box3[] {
  if (cfg.kind !== 'sink') return slot === 'notch' ? [] : [drawerSlotBox(cfg, size, slot)];
  const d = size.d - drawerDoorDepth(cfg), L = drawerSinkLayout({ ...cfg, bottom: { ...cfg.bottom, on: true }, parts: { ...cfg.parts, ...(slot !== 'bottom' && slot !== 'door' && slot !== 'notch' ? { [slot]: { ...cfg.parts[slot], on: true } } : {}) }, notch: { ...cfg.notch, walls: slot === 'notch' && !drawerSlotOn(cfg, 'notch') ? { ...cfg.notch.walls, on: true, pieces: { left: true, right: true, front: true } } : cfg.notch.walls } }, { ...size, d });
  const pick = (...keys: DrawerPartKey[]) => keys.map(k => L.walls[k]).filter((x): x is Box3 => !!x);
  if (slot === 'door') return [doorBox(cfg, size.w, size.h, d)];
  if (slot === 'bottom') {
    const xs = L.bottom!.poly.map(q => q[0]), zs = L.bottom!.poly.map(q => q[1]);
    return [{ min: [Math.min(...xs), L.bottom!.y0, Math.min(...zs)], max: [Math.max(...xs), L.bottom!.y1, Math.max(...zs)] }];
  }
  return slot === 'back' ? pick('backL', 'backR') : slot === 'notch' ? pick('notchL', 'notchR', 'notchF') : pick(slot);
}
// ───────── KÖŞELER: sahnede köşenin üstündeki ⇄ işareti o köşede kimin geçtiğini değiştirir (yalnız o köşe). ─────────
/** Dış köşeler (yan ↔ ön / arka) + sink kertiğinin köşeleri: `nbl/nbr` = arka parça ↔ kertik yanı · `nfl/nfr` = kertik önü ↔ kertik yanı. */
export type DrawerCornerId = DrawerCornerKey | 'nbl' | 'nbr' | 'nfl' | 'nfr';
export interface DrawerCornerMark { key: DrawerCornerId; at: Vec3; runs: string; other: string; blocked: boolean }
const CORNER_SLOTS: Record<DrawerCornerId, DrawerSlot[]> = {
  fl: ['left', 'front'], fr: ['right', 'front'], bl: ['left', 'back'], br: ['right', 'back'], nbl: ['back', 'notch'], nbr: ['back', 'notch'], nfl: ['notch'], nfr: ['notch'],
};
/** Köşeyi öteki parçaya bırakılmış ayar (yalnız o köşe değişir). */
function flipCorner(cfg: DrawerBoxConfig, key: DrawerCornerId): DrawerBoxConfig {
  const nj = cfg.notch.joins;
  if (key === 'nbl' || key === 'nbr') {
    const k = key === 'nbl' ? 'backL' : 'backR';
    return { ...cfg, notch: { ...cfg.notch, joins: { ...nj, [k]: nj[k] === 'back' ? 'notch' : 'back' } } };
  }
  if (key === 'nfl' || key === 'nfr') {
    const k = key === 'nfl' ? 'frontL' : 'frontR';
    return { ...cfg, notch: { ...cfg.notch, joins: { ...nj, [k]: nj[k] === 'cross' ? 'side' : 'cross' } } };
  }
  const now = drawerJoinsEffective(cfg)[key];
  return { ...cfg, joins: { ...drawerJoinsEffective(cfg), [key]: now === 'side' ? 'cross' : 'side' } };
}
/** Seçili parçanın köşeleri (kasa-yerel; kapak önde olduğundan gövde-yerel ile aynı). `size` = küp (kapak dahil). */
export function drawerCornersFor(cfg: DrawerBoxConfig, size: { w: number; h: number; d: number }, slot: DrawerSlot | null): DrawerCornerMark[] {
  if (!slot) return [];
  // Düğme köşe çizgisinin ORTASINDA (birleşimin üstünde) durur — üst kenardaki parça çubuğuyla çakışmaz.
  const { w } = size, h = size.h / 2, d = size.d - drawerDoorDepth(cfg), p = cfg.parts, t = (k: DrawerWallKey) => (p[k].on ? p[k].thickness : 0);
  const j = drawerJoinsEffective(cfg), out: DrawerCornerMark[] = [], sink = cfg.kind === 'sink';
  const add = (key: DrawerCornerId, at: Vec3, runs: string, other: string) => {
    if (!CORNER_SLOTS[key].includes(slot)) return;
    out.push({ key, at, runs, other, blocked: !sink && key.length === 2 && drawerOrderFor(flipCorner(cfg, key)).cyclic });
  };
  for (const c of Object.keys(DRAWER_CORNERS) as DrawerCornerKey[]) {
    const [side, cross] = DRAWER_CORNERS[c];
    if (!p[side].on || !p[cross].on) continue;
    const at: Vec3 = [side === 'left' ? t('left') / 2 : w - t('right') / 2, h, cross === 'front' ? d - t('front') / 2 : t('back') / 2];
    const [a, b] = j[c] === 'side' ? [side, cross] : [cross, side];
    add(c, at, DRAWER_SLOT_LABEL[a], DRAWER_SLOT_LABEL[b]);
  }
  if (sink) {
    const n = cfg.notch, tn = n.walls.thickness, r = drawerNotchRect(cfg, w, d), on = new Set(drawerNotchPieces(cfg)), nj = n.joins;
    const sides: Array<['l' | 'r', number]> = [['l', r.a - tn / 2], ['r', r.b + tn / 2]];
    for (const [s, x] of sides) {
      if (!on.has(s === 'l' ? 'left' : 'right')) continue;
      const side = s === 'l' ? 'Notch left' : 'Notch right';
      if (p.back.on) { const back = (s === 'l' ? nj.backL : nj.backR) === 'back'; add(s === 'l' ? 'nbl' : 'nbr', [x, h, t('back') / 2], back ? 'Back' : side, back ? side : 'Back'); }
      if (on.has('front')) { const fr = (s === 'l' ? nj.frontL : nj.frontR) === 'cross'; add(s === 'l' ? 'nfl' : 'nfr', [x, h, r.nd + tn / 2], fr ? 'Notch front' : side, fr ? side : 'Notch front'); }
    }
  }
  return out;
}

/** Yuvanın TEMSİLİ kutusu — standart / kiler kasa (gövde-yerel). `size` = küp (kapak dahil). */
export function drawerSlotBox(cfg: DrawerBoxConfig, size: { w: number; h: number; d: number }, slot: Exclude<DrawerSlot, 'notch'>): Box3 {
  const { w, h } = size, dz = drawerDoorDepth(cfg), d = size.d - dz, j = drawerJoinsEffective(cfg), t = (k: DrawerWallKey) => (cfg.parts[k].on ? cfg.parts[k].thickness : 0);
  const b = cfg.bottom, grooved = drawerBottomGrooved(cfg), bt = b.thickness, base = grooved ? b.start : 0;
  const relOf = (k: DrawerWallKey | 'door') => b.rel[k];
  /** duvar tabanın üstüne oturuyorsa altı tabanın üst yüzünde biter */
  const y0 = (k: DrawerWallKey) => (b.on && relOf(k) === 'nail' ? base + bt : 0);
  if (slot === 'door') return doorBox(cfg, w, h, d);
  if (slot === 'bottom') {
    const fb = drawerFrontBound(cfg);
    // kenar başına: kanal → duvara `inset` girer · üstte duvar → duvarın dış yüzüne kadar · düz → iç yüzde biter · duvar yok → küp kenarı
    const reach = (k: DrawerWallKey | 'door', tt: number) => { const r = relOf(k); return r === 'nail' ? tt : r === 'groove' ? Math.min(b.inset, tt) : 0; };
    const x0 = cfg.parts.left.on ? t('left') - reach('left', t('left')) : 0, x1 = cfg.parts.right.on ? w - t('right') + reach('right', t('right')) : w;
    const z0 = cfg.parts.back.on ? t('back') - reach('back', t('back')) : 0;
    const ft = fb === 'front' ? t('front') : 0, z1 = fb === 'front' ? d - ft + reach('front', ft) : fb === 'door' ? d + reach('door', cfg.door.thickness) : d;
    return { min: [x0, base, z0], max: [x1, base + bt, z1] };
  }
  const tt = cfg.parts[slot].thickness;
  if (slot === 'left' || slot === 'right') {
    const f = slot === 'left' ? j.fl : j.fr, r = slot === 'left' ? j.bl : j.br;
    const z0 = r === 'side' ? 0 : t('back'), z1 = f === 'side' ? d : d - t('front');
    return slot === 'left' ? { min: [0, y0(slot), z0], max: [tt, h, z1] } : { min: [w - tt, y0(slot), z0], max: [w, h, z1] };
  }
  const l = slot === 'front' ? j.fl : j.bl, r = slot === 'front' ? j.fr : j.br;
  const x0 = l === 'side' ? t('left') : 0, x1 = r === 'side' ? w - t('right') : w;
  return slot === 'front' ? { min: [x0, y0(slot), d - tt], max: [x1, h, d] } : { min: [x0, y0(slot), 0], max: [x1, h, tt] };
}
export function drawerSummary(cfg: DrawerBoxConfig): string {
  const walls = DRAWER_PARTS.filter(k => cfg.parts[k].on).length, preset = drawerBottomPresetOf(cfg);
  const bottom = !cfg.bottom.on ? 'no bottom' : `bottom ${cfg.bottom.thickness} mm ${preset ? DRAWER_BOTTOM_PRESETS.find(p => p.key === preset)!.label.toLowerCase() : 'mixed joints'}`;
  const kind = cfg.kind === 'standard' ? '' : `${DRAWER_KIND_LABEL[cfg.kind].toLowerCase()} · `;
  return `${kind}${walls} wall${walls === 1 ? '' : 's'}${cfg.door.on ? (cfg.kind === 'pantry' ? ' + hidden door' : ' + door') : ''} · ${bottom}`;
}

/** Sink kasanın parçası → köşeleri verilmiş iç panel: köşeler parçanın küçük-koordinat yüzünde, normal o yüzün dışına (levha içeri kalınlaşır). */
interface SinkPiece { key: DrawerPartKey; verts: Vec3[]; normal: Vec3; center: Vec3; t: number }
const PIECE_LABEL: Record<DrawerPartKey, string> = {
  left: 'Left side', right: 'Right side', front: 'Front', back: 'Back', door: 'Door', backL: 'Back left', backR: 'Back right',
  notchL: 'Notch left', notchR: 'Notch right', notchF: 'Notch front', bottom: 'Bottom',
};
function sinkPieces(L: DrawerSinkLayout): SinkPiece[] {
  const out: SinkPiece[] = [];
  for (const [key, bx] of Object.entries(L.walls) as Array<[DrawerPartKey, Box3]>) {
    const [x0, y0, z0] = bx.min, [x1, y1, z1] = bx.max, alongZ = key === 'left' || key === 'right' || key === 'notchL' || key === 'notchR';
    if (x1 - x0 < 0.5 || y1 - y0 < 0.5 || z1 - z0 < 0.5) continue;
    out.push(alongZ
      ? { key, t: x1 - x0, normal: [-1, 0, 0], center: [x0, (y0 + y1) / 2, (z0 + z1) / 2], verts: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]] }
      : { key, t: z1 - z0, normal: [0, 0, -1], center: [(x0 + x1) / 2, (y0 + y1) / 2, z0], verts: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]] });
  }
  if (L.bottom) {
    const { poly, y0, y1 } = L.bottom, cx = (poly[0][0] + poly[5][0]) / 2, cz = (poly[2][1] + poly[6][1]) / 2;
    out.push({ key: 'bottom', t: y1 - y0, normal: [0, -1, 0], center: [cx, y0, cz], verts: poly.map(([x, z]) => [x, y0, z] as Vec3) });
  }
  return out;
}

// ═════════════════════════════════════════════════ 2. KASA KURULUMU ═════════════════════════════════════════════════
export interface DrawerApplyResult { panelCount: number; bottom: boolean; cyclic: boolean; warnings: string[] }
type EdgeKey = 'uMin' | 'uMax' | 'vMin' | 'vMax';
const EDGE_KEYS: EdgeKey[] = ['uMin', 'uMax', 'vMin', 'vMax'];
/** Taban → arkalık grubu alanları. Her zaman İÇ parça; derinlik gövdenin altından (`depthRef: body` — kapağın alttan taşması tabanı aşağı
 *  çekmesin). Kenar başına: kanal ('groove', giriş `inset`) · çakma ('nail': duvar tabanın üst yüzüne kadar kısalır, taban altını örter) ·
 *  düz ('butt': giriş 0 — kapağın iç yüzünde biter, kanal açılmaz). Hiçbir kenar kanallı değilse taban kasanın altında (setback 0). */
function bottomInit(cfg: DrawerBoxConfig, bounds: BackGroup['bounds'], st = useAppStore.getState()) {
  const b = cfg.bottom, edgeRel: NonNullable<BackGroup['edgeRel']> = {}, leafInset: Partial<Record<EdgeKey, number>> = {};
  for (const k of EDGE_KEYS) {
    const vfId = bounds[k]?.vfId, piece = vfId ? st.virtualFaces.find(f => f.id === vfId)?.drawerPart : undefined, part = piece ? PIECE_SLOT[piece] : undefined;
    if (!part || part === 'bottom') continue;
    const rel = b.rel[part];
    if (rel === 'nail') edgeRel[k] = 'nail';
    else if (rel === 'butt') leafInset[k] = 0;
  }
  return {
    placement: 'inner' as BackGroup['placement'], thickness: Math.max(MIN_T, b.thickness), setback: drawerBottomGrooved(cfg) ? Math.max(0, b.start) : 0,
    inset: Math.max(0, b.inset), grooveClear: { front: Math.max(0, b.clear.above), back: Math.max(0, b.clear.below), depth: Math.max(0, b.clear.depth) },
    edgeRel, leafInset, depthRef: { body: true as const },
  };
}
/** Kapağın taşma adımları (gövde-yerel yönler): yanlar, üst, alt — `outer` ok adımı, o yöndeki en dış yüz büyür. */
function overlaySteps(cfg: DrawerBoxConfig, size: { w: number; h: number; d: number }): ExtrudeStep[] {
  const o = cfg.door.overlay, zc = size.d - cfg.door.thickness / 2, now = Date.now();
  const mk = (key: string, n: Vec3, c: Vec3, value: number, i: number): ExtrudeStep | null => (value > 0.05 ? {
    id: `${OVERLAY_STEP}${key}`, faceNormal: n, faceCenter: c, axisLabel: dominantAxisLabel({ x: n[0], y: n[1], z: n[2] }), value, isFixed: false, timestamp: now + i, outer: true,
  } : null);
  return [
    mk('l', [-1, 0, 0], [0, size.h / 2, zc], o.left, 0), mk('r', [1, 0, 0], [size.w, size.h / 2, zc], o.right, 1),
    mk('t', [0, 1, 0], [size.w / 2, size.h, zc], o.top, 2), mk('b', [0, -1, 0], [size.w / 2, 0, zc], o.bottom, 3),
  ].filter((s): s is ExtrudeStep => !!s);
}
/** Son kurulumda küpe eklenmiş kapak derinliği (küp derinliği = kasa + bu). */
const appliedDoorDepth = (body: Shape | undefined): number => Number((body?.parameters?.drawerApplied as { doorD?: number } | undefined)?.doorD) || 0;
/** Kasanın kendi derinliği (küp − kapak). */
export const drawerBoxDepthOf = (body: Shape | undefined): number => (Number(body?.parameters?.depth) || 0) - appliedDoorDepth(body);
/** Küp derinliğini kapağa göre ayarlar (kapak açılınca / kalınlığı değişince kasa kısalmaz, küp uzar). */
async function fitCubeToDoor(shapeId: string, cfg: DrawerBoxConfig): Promise<void> {
  const body = shapeById(shapeId), want = drawerDoorDepth(cfg), have = appliedDoorDepth(body);
  if (!body || Math.abs(want - have) < 0.01) return;
  const p = body.parameters as Record<string, number>;
  await applyShapeChanges({
    selectedShape: { ...body, position: [...body.position] as Vec3 }, width: p.width, height: p.height, depth: Math.max(60, p.depth + want - have), rotX: 0, rotY: 0, rotZ: 0,
    customParameters: (body.parameters?.customParameters as unknown[]) ?? [], updateShape: keepLiveDrawerConfig,
  } as Parameters<typeof applyShapeChanges>[0]);
  useAppStore.setState(s => ({ shapes: s.shapes.map(x => (x.id === shapeId ? { ...x, parameters: { ...x.parameters, drawerApplied: { ...(x.parameters?.drawerApplied ?? {}), doorD: want } } } : x)) }));
}
/** Kasayı ayarlardan kurar / yeniden kurar. Aynı parça yerinde güncellenir (VF + panel kimliği, elle rol / bant / bağlayıcı seçimi, oklarla ve
 *  çizimle verilen adımlar korunur); kapatılan parça kalkar; taban yerinde güncellenir, sınırları değiştiyse yeniden kurulur. */
export function applyDrawerBox(shapeId: string, cfgIn: DrawerBoxConfig): Promise<DrawerApplyResult | null> {
  const cfg = normalizeDrawerConfig(cfgIn);
  return withEngineSession('Building drawer box', async () => {
    await fitCubeToDoor(shapeId, cfg);
    const res = await applyDrawerInner(shapeId, cfg);
    await whenBodySettled(shapeId);
    return res;
  });
}
async function applyDrawerInner(shapeId: string, cfg: DrawerBoxConfig): Promise<DrawerApplyResult | null> {
  const st = useAppStore.getState();
  const body = shapeById(shapeId, st.shapes); if (!body?.geometry) return null;
  const eff = body.geometry, box = localBboxOf(eff); if (!box) return null;
  const { faces, groups } = getFacesAndGroups(eff);
  const ctx: FaceCtx = { body, eff, faces, groups, W2L: getShapeMatrix(body).clone().invert(), box };
  const size = { w: box.max.x - box.min.x, h: box.max.y - box.min.y, d: box.max.z - box.min.z };
  const warnings: string[] = [];
  const prevVfs = st.virtualFaces.filter(f => f.shapeId === shapeId && !!f.drawerPart);
  const prev = new Map<DrawerPartKey, { vf: VirtualFace; panel: Shape | undefined }>(prevVfs.map(v => [v.drawerPart!, { vf: v, panel: panelOfVf(v.id, st.shapes) }]));
  const prevPanelIds = new Set([...prev.values()].map(p => p.panel?.id).filter((id): id is string => !!id));
  const bottomVfIds = new Set(drawerBottomsOf(shapeId, st).flatMap(g => g.memberVfIds));
  // Kardeşler: kasaya sonradan elle eklenen paneller (kasanın kendi parçaları ve tabanı hariç; öteki arkalık parçaları damga olarak).
  const existing = childPanelsOf(shapeId, st.shapes).filter(p => !prevPanelIds.has(p.id) && !bottomVfIds.has(p.parameters?.virtualFaceId));
  const siblings: Shape[] = [
    ...existing.filter(p => !isDoorPanel(p) && !isBackPanel(p)),
    ...existing.filter(isBackPanel).map(backPreviewStamp).filter((p): p is Shape => !!p),
  ];
  const { order, cyclic } = drawerOrderFor(cfg);
  if (cyclic) warnings.push('Corner joints form a cycle — the sides pass.');
  const c = box.getCenter(new THREE.Vector3());
  const seedOf = (n: Vec3) => new THREE.Vector3(n[0] > 0 ? box.max.x : n[0] < 0 ? box.min.x : c.x, c.y, n[2] > 0 ? box.max.z : n[2] < 0 ? box.min.z : c.z);
  // Son kurulumun imzası gövdede durur: duvar ayarı aynıysa (yalnız taban değiştiyse) duvarlar yeniden kurulmaz; taban ayarı aynıysa taban
  // grubuna dokunulmaz (duvarlar değişince grup zaten her üretimde yeniden çözülür) — her değişiklik tek üretimle biter.
  // SİNK kasa: kapak dışındaki parçalar (yanlar, ön, arka iki parça, kertik panelleri, U taban) yüze oturmaz — yerleri burada hesaplanır
  // (drawerSinkLayout) ve köşeleri verilmiş iç panel olarak yazılır; tabanın kanalları gövdeye yazılan kutularla açılır (drawerGrooves).
  const sink = cfg.kind === 'sink';
  const layout = sink ? drawerSinkLayout(cfg, { w: size.w, h: size.h, d: size.d - drawerDoorDepth(cfg) }) : null;
  const pieces: SinkPiece[] = layout ? sinkPieces(layout) : [];
  const keys: DrawerPartKey[] = [...order, ...pieces.map(p => p.key)];
  const sig = { walls: JSON.stringify([cfg.type, cfg.kind, cfg.parts, cfg.joins, cfg.door, size, ...(sink ? [cfg.notch, cfg.bottom] : [])]), bottom: JSON.stringify(cfg.bottom) };
  const applied = body.parameters?.drawerApplied as { walls?: string; bottom?: string; fix?: string; doorD?: number } | undefined;
  const fixSig = JSON.stringify(drawerFrontFixOn(cfg) ? cfg.frontFix : null);
  const wallsSame = applied?.walls === sig.walls && prevVfs.length === keys.length && keys.every(k => !!prev.get(k)?.panel);
  const newVfs: VirtualFace[] = wallsSame ? order.map(k => prev.get(k)!.vf) : [], newShapes: Shape[] = [];
  let doorVf: VirtualFace | null = null;
  for (const key of wallsSame ? [] : order) {
    const n = FACE_N[key], t = Math.max(MIN_T, drawerSlotThickness(cfg, key)), old = prev.get(key);
    // Kapak varken ön duvar kapağın ARKASINA (iç yüzüne) yığılır: VF düzlemi küpün ön yüzünden kapak kalınlığı kadar içeride.
    const stack = key === 'front' && doorVf ? { depth: cfg.door.thickness, baseVfId: doorVf.id } : undefined;
    const fresh = vfOnFace(ctx, n, seedOf(n), siblings, old?.vf.description || 'Panel', stack);
    if (!fresh) { warnings.push(`${DRAWER_SLOT_LABEL[key]}: no free region on that face`); continue; }
    const o = old?.vf;
    const vf: VirtualFace = {
      ...fresh, id: o?.id ?? fresh.id, drawerPart: key, doorBound: false, backBound: true,
      ...(o?.fitFaceShape ? { fitFaceShape: true } : {}), ...(o?.panelType ? { panelType: o.panelType } : {}),
      ...(o?.connectorSets ? { connectorSets: o.connectorSets } : {}), ...(o?.connectorFlip !== undefined ? { connectorFlip: o.connectorFlip } : {}),
      ...(o?.connectorEdges ? { connectorEdges: o.connectorEdges } : {}), ...(o?.edgeBands ? { edgeBands: o.edgeBands } : {}),
    };
    const slab = await slabOf(vf.vertices, vf.normal, t);
    if (!slab) { warnings.push(`${DRAWER_SLOT_LABEL[key]}: panel solid failed`); continue; }
    // Elle verilen adımlar (oklar: extrude / dimensions edit · taşıma · döndürme) parçada kalır; çizim adımlarını panelShape taşır.
    // Kapağın taşma adımları ayardan yeniden yazılır (en başta — elle verilen ok adımları onların üstüne uygulanır).
    const keep = (old?.panel?.parameters ?? {}) as Record<string, unknown>, extra: Record<string, unknown> = {};
    for (const k of ['extrudeSteps', 'transformSteps'] as const) if (Array.isArray(keep[k]) && (keep[k] as unknown[]).length) extra[k] = keep[k];
    if (key === 'door') {
      const own = ((extra.extrudeSteps as ExtrudeStep[] | undefined) ?? []).filter(s => !String(s.id).startsWith(OVERLAY_STEP));
      const steps = [...overlaySteps(cfg, size), ...own];
      if (steps.length) extra.extrudeSteps = steps; else delete extra.extrudeSteps;
    }
    const shape = panelShape(body, vf, newVfs.length, slab.geo, slab.rp, t, extra, old?.panel);
    newVfs.push(vf); newShapes.push(shape);
    if (key === 'door') doorVf = vf;
    siblings.push(shape);
  }
  for (const pc of wallsSame ? [] : pieces) {
    const old = prev.get(pc.key), o = old?.vf;
    const vf: VirtualFace = {
      id: o?.id ?? genId('vf-drw'), shapeId, normal: pc.normal, center: pc.center, vertices: pc.verts, description: o?.interior ? o.description : PIECE_LABEL[pc.key],
      hasPanel: true, interior: true, drawerPart: pc.key, doorBound: false, backBound: false,
      ...(o?.panelType ? { panelType: o.panelType } : {}), ...(o?.connectorSets ? { connectorSets: o.connectorSets } : {}),
      ...(o?.connectorFlip !== undefined ? { connectorFlip: o.connectorFlip } : {}), ...(o?.connectorEdges ? { connectorEdges: o.connectorEdges } : {}),
      ...(o?.edgeBands ? { edgeBands: o.edgeBands } : {}),
    };
    const slab = await slabOf(vf.vertices, vf.normal, pc.t);
    if (!slab) { warnings.push(`${PIECE_LABEL[pc.key]}: panel solid failed`); continue; }
    // Elle verilen adımlar yalnız parça zaten böyle bir iç parçaysa korunur (türden türe geçişte yüz paneli adımları taşınmaz).
    const keep = (o?.interior ? old?.panel?.parameters ?? {} : {}) as Record<string, unknown>, extra: Record<string, unknown> = {};
    for (const k of ['extrudeSteps', 'transformSteps'] as const) if (Array.isArray(keep[k]) && (keep[k] as unknown[]).length) extra[k] = keep[k];
    newVfs.push(vf); newShapes.push(panelShape(body, vf, newVfs.length - 1, slab.geo, slab.rp, pc.t, extra, o?.interior ? old?.panel : old?.panel ? ({ id: old.panel.id } as Shape) : undefined));
  }
  // Kanal kutuları (yalnız sink): parçanın VF'sine bağlanır; motor son geçişte o panelden çıkarır (BackService.backGrooveCuttersFor).
  const grooves = layout ? layout.grooves.map(g => ({ vfId: (wallsSame ? prev.get(g.part)?.vf : newVfs.find(v => v.drawerPart === g.part))?.id, box: g.box })).filter(g => !!g.vfId) : null;
  // Gövdedeki ayar (`drawerBox`) ÇAĞIRANINDIR: kurulum sürerken kullanıcı yeni bir ayar yazmış olabilir — burada ezilirse o değişiklik kaybolur
  // (sıradaki kurulum eski ayarı okur). Yalnız gövdede hiç ayar yoksa yazılır; her kurulum kendi imzasını (`drawerApplied`) bırakır.
  const bodyParams = (x: Shape, extra: Record<string, unknown>) => ({
    ...x.parameters, ...(x.parameters?.drawerBox ? {} : { drawerBox: clone(cfg) }), drawerGrooves: grooves?.length ? grooves : undefined, ...extra,
  });
  const writeBody = (extra: Record<string, unknown>) => useAppStore.setState(s => ({
    shapes: s.shapes.map(x => (x.id === body.id ? { ...x, parameters: bodyParams(x, extra) } : x)),
  }));
  // Tek seferde yaz: kasanın parçaları gövdenin öteki VF'lerinin önüne (sıra = kapak + köşe birleşimi); ayarlar gövdeye.
  const dropVf = new Set(prevVfs.map(v => v.id)), keepPanel = new Map(newShapes.map(p => [p.id, p]));
  const dropPanel = new Set([...prevPanelIds].filter(id => !keepPanel.has(id)));
  if (!wallsSame) useAppStore.setState(s => {
    const rest = s.virtualFaces.filter(f => !dropVf.has(f.id));
    const at = rest.findIndex(f => f.shapeId === body.id);
    const virtualFaces = at < 0 ? [...rest, ...newVfs] : [...rest.slice(0, at), ...newVfs, ...rest.slice(at)];
    const shapes = s.shapes.filter(x => !dropPanel.has(x.id)).map(x => keepPanel.get(x.id) ?? (x.id === body.id ? { ...x, parameters: bodyParams(x, {}) } : x));
    const added = newShapes.filter(p => !s.shapes.some(x => x.id === p.id));
    const selGone = typeof s.selectedPanelRow === 'string' && dropVf.has(s.selectedPanelRow.replace(/^vf-/, '')) && !newVfs.some(v => `vf-${v.id}` === s.selectedPanelRow);
    return { virtualFaces, shapes: [...shapes, ...added], ...(selGone ? { selectedPanelRow: null } : {}) };
  });
  if (!wallsSame) { await requestRebuild(body.id); await whenRebuildIdle(body.id); }

  // TABAN: alt yüzde arkalık grubu. Sınırları beklenen parçalar değilse (duvar / kapak kümesi değişti) silinip yeniden kurulur; yoksa yerinde.
  const fb = drawerFrontBound(cfg);
  const expected = new Set(newVfs.filter(v => v.drawerPart && v.drawerPart !== 'front' && v.drawerPart !== 'door' || v.drawerPart === fb).map(v => v.id));
  const sameBounds = (g: BackGroup) => {
    const have = new Set([g.bounds.uMin, g.bounds.uMax, g.bounds.vMin, g.bounds.vMax].map(r => r?.vfId).filter((id): id is string => !!id));
    return have.size === expected.size && [...have].every(id => expected.has(id));
  };
  let live = drawerBottomsOf(body.id);
  if (live.length && (sink || !cfg.bottom.on || !live.every(sameBounds))) { for (const g of live) deleteBackGroupWithMembers(g.id); live = []; }
  let bottom = false;
  if (sink) bottom = !!layout?.bottom;   // U taban yukarıda, parçalarla birlikte kuruldu
  else if (cfg.bottom.on && live.length) {
    if (applied?.bottom !== sig.bottom) for (const g of live) await setBackDefaults(g.id, bottomInit(cfg, g.bounds));
    bottom = true;
  } else if (cfg.bottom.on) {
    const fresh = shapeById(body.id);
    if (fresh) {
      const click: Vec3 = [c.x, box.min.y, Math.min(c.z, box.max.z - drawerDoorDepth(cfg) - 1)];
      const picks = backCandidatesAt(fresh, 1, -1, click);
      const score = (p: BackPick) => [p.bounds.uMin, p.bounds.uMax, p.bounds.vMin, p.bounds.vMax].filter(r => !!r.vfId && expected.has(r.vfId)).length;
      const pick = [...picks].sort((a, b) => score(b) - score(a) || b.area - a.area)[0];
      if (!pick) warnings.push('Bottom: no room between the walls.');
      else {
        const init = bottomInit(cfg, pick.bounds);
        const g = createBackGroupFromPick(fresh.id, pick, init.placement, 'Drawer bottom', {
          thickness: init.thickness, setback: init.setback, inset: init.inset, grooveClear: init.grooveClear, edgeRel: init.edgeRel, depthRef: init.depthRef,
          drawerBottom: true,
        });
        // Kenar başına giriş (kapakta düz birleşim) ağaçta durur — kurulumdan sonra tek yazımla.
        if (g && Object.keys(init.leafInset).length) await setBackDefaults(g.id, init);
        bottom = !!g;
        useAppStore.getState().setSelectedBackGroupId(null);
      }
    }
  }
  writeBody({ drawerApplied: { ...sig, fix: fixSig, doorD: drawerDoorDepth(cfg) } });
  // Yalnız kapak vidaları değiştiyse paneller yeniden kurulmadı: delikleri değişen paneller (ön panel, gizli kapak) son geçişle yenilenir.
  if (wallsSame && (applied?.fix ?? 'null') !== fixSig) { await requestRebuild(body.id, { connectorsOnly: true }); await whenRebuildIdle(body.id); }
  return { panelCount: newVfs.length, bottom, cyclic, warnings };
}

// ═════════════════════════════════════════════════ 3. GÖVDE DÖKÜMÜ (snapshot) ═════════════════════════════════════════════════
/** Gövdenin tam dökümü — saf veri (JSON). Geometri yazılmaz: geri yüklemede paneller VF'den kurulur, adımları / kesimleri motor uygular. */
export interface BodySnapshot {
  v: 1;
  body: { id: string; type: string; color?: string; parameters: Record<string, unknown> };
  vfs: VirtualFace[];
  panels: Array<{ id: string; color?: string; parameters: Record<string, unknown> }>;
  panelGroups: PanelGroup[]; doorGroups: DoorGroup[]; backGroups: BackGroup[]; plinthSets: PlinthSet[];
}
export function snapshotBody(shapeId: string): BodySnapshot | null {
  const st = useAppStore.getState(), body = shapeById(shapeId, st.shapes); if (!body) return null;
  const mine = <T extends { shapeId: string }>(list: T[]) => list.filter(x => x.shapeId === shapeId);
  const raw: BodySnapshot = {
    v: 1,
    body: { id: body.id, type: body.type, color: body.color, parameters: body.parameters },
    vfs: st.virtualFaces.filter(f => f.shapeId === shapeId),
    panels: childPanelsOf(shapeId, st.shapes).map(p => ({ id: p.id, color: p.color, parameters: p.parameters })),
    panelGroups: mine(st.panelGroups), doorGroups: mine(st.doorGroups), backGroups: mine(st.backGroups), plinthSets: mine(st.plinthSets),
  };
  try { return clone(raw); } catch (e) { console.warn('[YAGO][ÇEKMECE] döküm yazılamadı:', e); return null; }
}
export const isBodySnapshot = (x: unknown): x is BodySnapshot => !!x && typeof x === 'object' && (x as BodySnapshot).v === 1 && !!(x as BodySnapshot).body?.id;
/** Dökümü sahneye kurar (aynı kimliklerle) ve panelleri ürettirir (`build`). Dönen: gövdenin kimliği. */
export async function restoreBody(snapIn: BodySnapshot, at?: { position: Vec3; rotation: Vec3 }, title = 'Opening drawer box', build = true): Promise<string | null> {
  const snap = clone(snapIn), bp = snap.body.parameters as Record<string, number>;
  const size = { width: bp.width || 500, height: bp.height || 150, depth: bp.depth || 450 };
  const r = await rebuildBodySolid({ parameters: snap.body.parameters }, size);
  const pos: Vec3 = at ? [...at.position] : [0, 0, 0], rot: Vec3 = at ? [...at.rotation] : [0, 0, 0];
  const body: Shape = {
    id: snap.body.id, type: snap.body.type || 'box', geometry: r.geometry, replicadShape: r.replicadShape, position: pos, rotation: rot,
    scale: [1, 1, 1], color: snap.body.color ?? '#2563eb', parameters: snap.body.parameters,
  };
  const vfById = new Map(snap.vfs.map(v => [v.id, v]));
  const panels: Shape[] = [];
  for (const p of snap.panels) {
    const vf = vfById.get(String(p.parameters.virtualFaceId)); if (!vf || vf.curved) continue;
    const t = Math.max(MIN_T, Number(p.parameters.panelThickness ?? p.parameters.depth) || 16);
    const slab = await slabOf(vf.vertices, vf.normal, t); if (!slab) continue;
    panels.push({
      id: p.id, type: 'panel', position: [...pos], rotation: [...rot], scale: [1, 1, 1], color: p.color ?? '#ffffff', geometry: slab.geo,
      replicadShape: slab.rp, parameters: p.parameters,
    } as Shape);
  }
  // Paneli kurulamayan VF panelsiz işaretlenir (Assembly yeniden üretir).
  const built = new Set(panels.map(p => String(p.parameters.virtualFaceId)));
  const vfs = snap.vfs.map(v => (v.plinthId || built.has(v.id) ? v : { ...v, hasPanel: false }));
  // Dolaba yerleşen kasa (`at`): paneller giriş animasyonu oynamadan yerinde belirir ve panel kümesi izleyicisi (main.tsx) ikinci bir üretim
  // başlatmaz — üretim aşağıda bir kez istenir. Atölyede (at yok) eski davranış.
  if (at) for (const p of panels) sceneSwap.still.add(p.id);
  const mute = !!at && !sceneSwap.muted;
  if (mute) sceneSwap.muted = true;
  try {
    useAppStore.setState(s => ({
      shapes: [...s.shapes, body, ...panels], virtualFaces: [...s.virtualFaces, ...vfs],
      panelGroups: [...s.panelGroups, ...snap.panelGroups], doorGroups: [...s.doorGroups, ...snap.doorGroups],
      backGroups: [...s.backGroups, ...snap.backGroups], plinthSets: [...s.plinthSets, ...snap.plinthSets],
    }));
  } finally { if (mute) sceneSwap.muted = false; }
  // `build` kapalı: paneller ham levha kalır — çağıran hemen ardından ölçü / ayar değiştirecek, üretim orada BİR KEZ yapılır.
  if (build) await withEngineSession(title, async () => {
    await requestRebuild(body.id);
    await whenBodySettled(body.id);
  });
  return body.id;
}

// ═════════════════════════════════════════════════ 4. KÜTÜPHANE ═════════════════════════════════════════════════
export function saveDrawerBoxes(list: DrawerBox[]): Promise<void> {
  useAppStore.getState().setDrawerBoxes(list);
  return libraryPut('settings', { id: DRAWER_BOXES_ID, list });
}
export const deleteDrawerBox = (id: string): Promise<void> => saveDrawerBoxes(useAppStore.getState().drawerBoxes.filter(b => b.id !== id));
export function duplicateDrawerBox(id: string): Promise<void> {
  const list = useAppStore.getState().drawerBoxes, src = list.find(b => b.id === id); if (!src) return Promise.resolve();
  const names = new Set(list.map(b => b.name));
  let n = 2; while (names.has(`${src.name} ${n}`)) n++;
  return saveDrawerBoxes([...list, { ...clone(src), id: genId('dbox'), name: `${src.name} ${n}`, createdAt: Date.now(), updatedAt: Date.now() }]);
}
export function nextDrawerBoxName(type: DrawerBoxType): string {
  const names = new Set(useAppStore.getState().drawerBoxes.map(b => b.name)), base = DRAWER_TYPE_LABEL[type];
  if (!names.has(base)) return base;
  let n = 2; while (names.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

// ═════════════════════════════════════════════════ 5. ATÖLYE (kasanın kendi sahnesi) ═════════════════════════════════════════════════
type World = Pick<ReturnType<typeof useAppStore.getState>, 'shapes' | 'virtualFaces' | 'panelGroups' | 'doorGroups' | 'backGroups' | 'plinthSets'
  | 'selectedShapeId' | 'panelSelectMode'>;
type DraftKeep = Pick<ReturnType<typeof useDraft.getState>, 'planes' | 'activePlane' | 'entities' | 'undoStack' | 'redoStack'>;
let stash: { world: World; draft: DraftKeep; dims: Record<string, unknown> } | null = null;
let busy = false;
const toolsOff = (): Partial<ReturnType<typeof useAppStore.getState>> => ({
  selectedPanelRow: null, selectedPanelRowParentId: null, selectedPanelGroupId: null, selectedDoorGroupId: null, selectedBackGroupId: null,
  secondarySelectedShapeId: null, backFocusVfIds: [], sceneExtrudePanelId: null, sceneExStatus: null, refIsolateId: null,
  faceExtrudeMode: false, faceExtrudeTargetPanelId: null, faceExtrudeSelectedFace: null, faceExtrudeRefCandidate: null, faceExtrudeCavityGroupId: null,
  faceExtrudePlinthId: null, panelMoveMode: false, panelMoveTargetPanelId: null, panelMoveAxis: null, panelRotateMode: false, panelRotateTargetPanelId: null,
  panelRotateAxis: null, raycastMode: false, raycastPendingVf: null, quickBodyMode: false, volumePickMode: null, volumePickGroupId: null,
  doorPickMode: false, backPickMode: false, plinthPickMode: false, doorRefPickGroupId: null, backRefPickGroupId: null, showFaceRoles: false,
});
/** Açık araçları kapatır (çizim yüzü, komut, ölçü, seçme kipleri, sahne okları) ve motorun durmasını bekler. */
async function quiesce(): Promise<void> {
  cancelCommand(); cancelDim();
  const d = useDraft.getState();
  if (d.isolate || d.session || d.planePick || d.activePlane !== GROUND_PLANE.id) { const { exitFace } = await import('./DraftView'); await exitFace(); }
  useAppStore.setState(toolsOff());
  for (const b of useAppStore.getState().shapes) if (b.type !== 'panel') await whenRebuildIdle(b.id, 20000);
}
async function enterWorld(): Promise<void> {
  await quiesce();
  const st = useAppStore.getState(), d = useDraft.getState(), dm = useDim.getState() as unknown as Record<string, unknown>;
  stash = {
    world: {
      shapes: st.shapes, virtualFaces: st.virtualFaces, panelGroups: st.panelGroups, doorGroups: st.doorGroups, backGroups: st.backGroups,
      plinthSets: st.plinthSets, selectedShapeId: st.selectedShapeId, panelSelectMode: st.panelSelectMode,
    },
    draft: { planes: d.planes, activePlane: d.activePlane, entities: d.entities, undoStack: d.undoStack, redoStack: d.redoStack },
    dims: { dims: dm.dims, selection: dm.selection, undo: dm.undo },
  };
  sceneSwap.muted = true;
  try { useAppStore.setState({ shapes: [], virtualFaces: [], panelGroups: [], doorGroups: [], backGroups: [], plinthSets: [], selectedShapeId: null }); }
  finally { sceneSwap.muted = false; }
  useDraft.setState({ planes: [GROUND_PLANE], activePlane: GROUND_PLANE.id, entities: [], selection: [], undoStack: [], redoStack: [] });
  useDim.setState({ dims: [], selection: [], ...('undo' in dm ? { undo: [] } : {}) } as never);
}
async function leaveWorld(): Promise<void> {
  await quiesce();
  const s = stash; if (!s) return;
  stash = null;
  sceneSwap.still = new Set(s.world.shapes.filter(x => x.type === 'panel').map(x => x.id));
  sceneSwap.muted = true;
  try { useAppStore.setState({ ...s.world, drawerEdit: null, drawerHover: null }); }
  finally { sceneSwap.muted = false; }
  useDraft.setState({ ...s.draft, selection: [] });
  useDim.setState(s.dims as never);
}
const editBody = (): Shape | undefined => { const st = useAppStore.getState(); return st.drawerEdit ? shapeById(st.drawerEdit.shapeId, st.shapes) : undefined; };

/** Atölyeyi aç: kütüphanedeki kasa (`boxId`) ya da verilen tipte yeni kasa. Asıl sahne kenara alınır. */
/** Ana tuvalin o anki görüntüsü + çalışma alanındaki yeri (atölye boyunca ana ekranda bu resim durur). */
function captureBackdrop(): DrawerBackdrop | null {
  try {
    const cv = document.querySelector('[data-yago-viewport] canvas') as HTMLCanvasElement | null, par = cv?.closest('[data-yago-viewport]')?.parentElement;
    if (!cv || !par) return null;
    const r = cv.getBoundingClientRect(), p = par.getBoundingClientRect();
    // Çizim tamponu korunmuyor: görüntü, hemen önce bir kez çizdirilerek alınır (store.canvasSnapshot).
    const url = canvasSnapshot.fn?.('image/jpeg', 0.92) ?? cv.toDataURL('image/jpeg', 0.92);
    return { url, x: r.left - p.left, y: r.top - p.top, w: r.width, h: r.height };
  } catch { return null; }
}
/** Resim, tuval ana ekrana dönüp kullanıcının sahnesini yeniden çizdikten sonra kalkar (arada kasa ana ekranda görünmesin). */
function dropBackdrop(): void {
  const drop = () => useAppStore.setState({ drawerBackdrop: null, drawerStage: null });
  if (typeof requestAnimationFrame !== 'function') { drop(); return; }
  let n = 0; const tick = () => { if (++n >= 8) drop(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
export async function openDrawerWorkshop(target: { boxId: string } | { type: DrawerBoxType }): Promise<boolean> {
  if (busy || useAppStore.getState().drawerEdit) return false;
  busy = true;
  try {
    useAppStore.setState({ drawerDoorShown: false, drawerEdgeMark: null });   // temsili kapak "Show" denene dek gizli (kilerin gizli kapağı aşağıda açılır)
    const lib = useAppStore.getState().drawerBoxes;
    const box = 'boxId' in target ? lib.find(b => b.id === target.boxId) : undefined;
    if ('boxId' in target && !box) return false;
    // Ana ekranda kullanıcının sahnesinin donmuş resmi kalır: kasa ana ekrana ÇİZİLMEZ, yalnız çekmece arayüzünün içindeki sahnede durur.
    useAppStore.setState({ drawerBackdrop: captureBackdrop(), drawerStage: null });
    await enterWorld();
    let shapeId: string | null = null;
    if (box && isBodySnapshot(box.snapshot)) {
      try { shapeId = await restoreBody(box.snapshot); } catch (e) { console.warn('[YAGO][ÇEKMECE] döküm açılamadı, ayarlardan kuruluyor:', e); shapeId = null; }
      // Önceki sürümün kaydı (kapak / kenar başına birleşim yok): ayar tamamlanmış haliyle bir kez kurulur; güncel kayıtta imza aynı → iş yok.
      const restored = shapeId ? shapeById(shapeId) : undefined, cfg = drawerConfigOf(restored);
      if (restored && cfg) {
        useAppStore.getState().updateShape(restored.id, { parameters: { ...restored.parameters, drawerBox: cfg } });
        await applyDrawerBox(restored.id, cfg);
      }
    }
    if (!shapeId) {
      // Yeni kasa (ya da dökümü okunamayan kayıt): örnek küp + ayarlardan kurulum.
      const type: DrawerBoxType = box ? box.config.type : 'type' in target ? target.type : 'wood';
      const cfg = box ? normalizeDrawerConfig(box.config) : defaultDrawerConfig(type), sz = box ? box.size : DRAWER_BOX_DEFAULTS[type].size;
      const size = { width: sz.w, height: sz.h, depth: sz.d };
      const r = await rebuildBodySolid({ parameters: size }, size);
      shapeId = genId('drawer-body');
      useAppStore.getState().addShape({
        id: shapeId, type: 'box', geometry: r.geometry, replicadShape: r.replicadShape, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
        color: '#2563eb', parameters: { ...size, drawerBox: clone(cfg) },
      });
      useAppStore.setState({ selectedShapeId: shapeId, panelSelectMode: true });
      await applyDrawerBox(shapeId, cfg);
    }
    useAppStore.setState({ selectedShapeId: shapeId, panelSelectMode: true });
    useAppStore.getState().setDrawerEdit({
      boxId: box?.id ?? genId('dbox'), shapeId, fresh: !box, name: box?.name ?? nextDrawerBoxName('type' in target ? target.type : 'wood'),
    });
    if (drawerConfigOf(shapeById(shapeId))?.kind === 'pantry') useAppStore.setState({ drawerDoorShown: true });
    return true;
  } catch (e) {
    console.error('[YAGO][ÇEKMECE] atölye açılamadı:', e);
    if (stash) await leaveWorld();
    return false;
  } finally { busy = false; if (!useAppStore.getState().drawerEdit) dropBackdrop(); }
}
/** Atölyedeki kasayı kütüphaneye yazar (atölye açık kalır). */
export async function saveDrawerWorkshop(): Promise<DrawerBox | null> {
  const st = useAppStore.getState(), e = st.drawerEdit, body = editBody(); if (!e || !body) return null;
  await flushDrawerApply();
  await whenBodySettled(e.shapeId);
  const fresh = editBody(); if (!fresh) return null;
  const cfg = drawerConfigOf(fresh) ?? defaultDrawerConfig('wood'), p = fresh.parameters as Record<string, number>;
  const old = st.drawerBoxes.find(b => b.id === e.boxId);
  const box: DrawerBox = {
    id: e.boxId, name: useAppStore.getState().drawerEdit?.name.trim() || DRAWER_TYPE_LABEL[cfg.type], config: cfg,
    size: { w: p.width || 500, h: p.height || 150, d: p.depth || 450 }, snapshot: snapshotBody(e.shapeId) ?? undefined,
    createdAt: old?.createdAt ?? Date.now(), updatedAt: Date.now(),
  };
  const list = useAppStore.getState().drawerBoxes;
  await saveDrawerBoxes(old ? list.map(b => (b.id === box.id ? box : b)) : [...list, box]);
  return box;
}
/** Atölyeyi kapat: `save` → önce kütüphaneye yaz. Asıl sahne geri gelir. */
export async function closeDrawerWorkshop(save: boolean): Promise<void> {
  if (busy || !useAppStore.getState().drawerEdit) return;
  busy = true;
  try {
    // Açık çizim (yüz seçimi / eskiz) kapanır: çizim paneli çekmece arayüzünde kalmasın, ana ekrana taşınmasın.
    if (useDraft.getState().panelOpen) { setPanelOpen(false); await new Promise(r => setTimeout(r, 0)); }
    const saved = save ? await saveDrawerWorkshop() : (await flushDrawerApply(), null);
    await leaveWorld();
    // Kaydedilen kasayı kullanan çekmecelerin dolapları yeniden üretilir: kasa gövdeleri yeni haliyle kurulur, kapak vidalarının kapaktaki
    // karşılığı (dolabın çekmece kapağında) da yenilenir.
    if (saved) refreshDrawerHosts(u => u.boxId === saved.id);
  } catch (e) {
    console.error('[YAGO][ÇEKMECE] atölye kapanırken hata:', e);
    if (stash) await leaveWorld().catch(() => undefined);
    useAppStore.getState().setDrawerEdit(null);
  } finally { busy = false; dropBackdrop(); }
}
// ───────── ÖRNEK KASA (+ ray kütüphanesi boşsa MARKA RAYLARI): ilk çekmece atamasında kendiliğinden eklenir ─────────
// "Sample rail" YOK: ray kütüphanesinde yalnız marka (katalog) rayları ve kullanıcının kendi eklediği raylar durur. Kütüphane boşaldıysa
// (hepsi silindi) çekmece atanırken marka rayları geri yüklenir.
/** Eklenecek var mı: hiç ray yok, ya da akıştaki (yoksa ilk) rayın tipinde hiç kasa yok (o tipte örnek daha önce denenip kurulamadıysa hayır). */
const _sampleTried = new Set<DrawerBoxType>();
function sampleNeeds(st: ReturnType<typeof useAppStore.getState>): { rail: boolean; box: boolean; type: DrawerBoxType } {
  const fit = st.drawerFit, a = fit ? fitAnchor(fit, fitFrontsOf(fit, st)) : null, railId = (a && fit ? fitPlanOf(fit, a)?.railId : null) ?? fit?.defaults.railId ?? null;
  const rail = !st.drawerRails.length, type: DrawerBoxType = rail ? 'wood' : railBoxType((st.drawerRails.find(r => r.id === railId) ?? st.drawerRails[0]).type);
  return { rail, type, box: !st.drawerBoxes.some(b => b.config.type === type) && !_sampleTried.has(type) };
}
export function drawerSamplesNeeded(st = useAppStore.getState()): boolean { const n = sampleNeeds(st); return n.rail || n.box; }
/** Örnek kasa: atölyedeki yeni kasanın aynısı (varsayılan ayar + ölçü), ama ARAYÜZ AÇILMADAN — kullanıcının sahnesi kenara alınır (ana ekranda
 *  donmuş resmi durur), kasa kurulur, dökümü kütüphaneye yazılır, sahne geri gelir. */
async function buildSampleBox(type: DrawerBoxType, rail?: DrawerRail): Promise<DrawerBox | null> {
  if (busy || useAppStore.getState().drawerEdit) return null;
  busy = true;
  let box: DrawerBox | null = null;
  try {
    useAppStore.setState({ drawerBackdrop: captureBackdrop(), drawerStage: null });
    await enterWorld();
    // Kasa, birlikte kullanılacağı rayın ayarıyla (panel / taban kalınlığı, kanal başlangıcı) kurulur: yerleşirken yeniden ayarlanması gerekmez.
    const cfg0 = defaultDrawerConfig(type), cfg = rail ? instanceConfig(cfg0, rail) : cfg0, sz = DRAWER_BOX_DEFAULTS[type].size, size = { width: sz.w, height: sz.h, depth: sz.d };
    const r = await rebuildBodySolid({ parameters: size }, size), shapeId = genId('drawer-body');
    useAppStore.getState().addShape({
      id: shapeId, type: 'box', geometry: r.geometry, replicadShape: r.replicadShape, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
      color: '#2563eb', parameters: { ...size, drawerBox: clone(cfg) },
    });
    useAppStore.setState({ selectedShapeId: shapeId, panelSelectMode: true });   // paneller seçili gövde için üretilir
    await applyDrawerBox(shapeId, cfg);
    await whenBodySettled(shapeId);
    const snap = snapshotBody(shapeId), names = new Set(useAppStore.getState().drawerBoxes.map(b => b.name));
    let name = type === 'metal' ? 'Sample metal box' : 'Sample box';
    for (let n = 2; names.has(name); n++) name = `${type === 'metal' ? 'Sample metal box' : 'Sample box'} ${n}`;
    if (snap) box = { id: genId('dbox'), name, config: drawerConfigOf(shapeById(shapeId)) ?? cfg, size: { w: sz.w, h: sz.h, d: sz.d }, snapshot: snap, createdAt: Date.now(), updatedAt: Date.now() };
  } catch (e) { console.warn('[YAGO][ÇEKMECE] örnek kasa kurulamadı:', e); }
  finally {
    if (stash) await leaveWorld().catch(e => console.warn('[YAGO][ÇEKMECE] sahne geri alınamadı:', e));
    busy = false; dropBackdrop();
  }
  if (box) await saveDrawerBoxes([...useAppStore.getState().drawerBoxes, box]);
  return box;
}
/** Eksikleri tamamlar: ray yoksa marka rayları (anında) + rayın tipinde örnek kasa (birkaç saniye). Açık çekmece paneli ve kapak kartı aynen
 *  geri gelir; rayı / kasası boş kalan ayarlara bunlar yazılır. Kasa kurulamazsa aynı tipte ikinci kez denenmez. */
export async function ensureDrawerSamples(): Promise<void> {
  const get = useAppStore.getState, st0 = get();
  if (st0.drawerSampleBusy || busy || st0.drawerEdit) return;
  const fit = st0.drawerFit, need = sampleNeeds(st0);
  if (!need.rail && !need.box) return;
  useAppStore.setState({ drawerSampleBusy: true });
  try {
    if (need.rail) await saveDrawerRails(CATALOG_RAILS.map(c => catalogRail(c)));
    if (need.box) {
      _sampleTried.add(need.type);
      const rail = get().drawerRails.find(r => railBoxType(r.type) === need.type);
      await withEngineSession('Adding a sample drawer box', () => buildSampleBox(need.type, rail));
    }
    if (!fit || !shapeById(fit.shapeId) || !get().doorGroups.some(g => g.id === fit.groupId)) return;
    // Kasa kurulurken sahne değişti (seçimler düştü): gövde, kapak kartı ve panel geri kurulur; boş ray / kasa alanları doldurulur.
    const rails = get().drawerRails, boxes = get().drawerBoxes, fronts = fitFrontsOf(fit, get());
    const fill = (p: DrawerPlan, leafId?: string): DrawerPlan => {
      const rail = rails.find(r => r.id === p.railId) ?? defaultDrawerRail(get()) ?? rails[0], box = rail ? boxes.find(b => b.id === p.boxId && b.config.type === railBoxType(rail.type)) ?? boxes.find(b => b.config.type === railBoxType(rail.type)) : undefined;
      const q = { ...p, railId: rail?.id ?? null, boxId: box?.id ?? null }, f = leafId ? fronts.find(x => x.leafId === leafId) : undefined;
      return f && !f.unit && !p.boxId ? newPlanFor(f, q, get()) : q;   // kasası yeni gelen yeni çekmece: yükseklik kapağa göre
    };
    if (get().selectedShapeId !== fit.shapeId) useAppStore.setState({ selectedShapeId: fit.shapeId });
    const plans = Object.fromEntries(Object.entries(fit.plans).map(([k, p]) => [k, fill(p, k)]));
    evenBoxHeights(fronts.filter(f => !f.unit && fit.plans[f.leafId] && !fit.plans[f.leafId].boxId), plans, get());
    get().setDrawerFit(null);
    get().setDrawerFit({ ...fit, defaults: fill(fit.defaults), plans });
  } finally { useAppStore.setState({ drawerSampleBusy: false }); }
}
export function renameDrawerWorkshop(name: string): void {
  const st = useAppStore.getState(); if (st.drawerEdit) st.setDrawerEdit({ ...st.drawerEdit, name });
}

// ───────── Atölyede ayar değişimi: gövdeye hemen yazılır, kurulum ardı ardına (bir öncekinin bitmesi beklenerek) uygulanır ─────────
let applyTimer: ReturnType<typeof setTimeout> | null = null, applying: Promise<unknown> | null = null, pending = false;
async function runApply(): Promise<void> {
  if (applying) { pending = true; return; }
  const body = editBody(), cfg = drawerConfigOf(body); if (!body || !cfg) return;
  // Seçili parça kurulumda kalkarsa (kertik parçası kapandı / köşe değişti) aynı yuvanın kalan parçası seçili kalır.
  const keep = selectedDrawerSlot();
  applying = applyDrawerBox(body.id, cfg).catch(e => console.warn('[YAGO][ÇEKMECE] kurulum hatası:', e));
  await applying;
  applying = null;
  if (keep && !selectedDrawerSlot() && useAppStore.getState().drawerEdit?.shapeId === body.id) selectDrawerSlot(keep);
  if (pending) { pending = false; await runApply(); }
}
/** Bekleyen / süren kurulumu bitirir (kaydetmeden, kapatmadan önce). */
export async function flushDrawerApply(): Promise<void> {
  if (applyTimer) { clearTimeout(applyTimer); applyTimer = null; await runApply(); }
  while (applying) await applying;
}
/** Kasa ayarını değiştir (atölye): arayüz hemen yeni değeri görür, paneller kısa bir beklemeden sonra yeniden kurulur. */
export function setDrawerConfig(patch: Partial<DrawerBoxConfig> | ((c: DrawerBoxConfig) => DrawerBoxConfig), delayMs = 220): void {
  const body = editBody(), cur = drawerConfigOf(body); if (!body || !cur) return;
  const next = normalizeDrawerConfig(typeof patch === 'function' ? patch(cur) : { ...cur, ...patch });
  useAppStore.getState().updateShape(body.id, { parameters: { ...body.parameters, drawerBox: next } });
  if (applyTimer) clearTimeout(applyTimer);
  applyTimer = setTimeout(() => { applyTimer = null; void runApply(); }, delayMs);
}
export const setDrawerPart = (key: DrawerWallKey, patch: Partial<DrawerBoxConfig['parts'][DrawerWallKey]>, delayMs?: number) =>
  setDrawerConfig(c => ({ ...c, parts: { ...c.parts, [key]: { ...c.parts[key], ...patch } } }), delayMs);
export const setDrawerBottom = (patch: Partial<DrawerBoxConfig['bottom']>, delayMs?: number) => setDrawerConfig(c => ({ ...c, bottom: { ...c.bottom, ...patch } }), delayMs);
export const setDrawerDoor = (patch: Partial<Omit<DrawerBoxConfig['door'], 'overlay'>> & { overlay?: Partial<DrawerBoxConfig['door']['overlay']> }, delayMs?: number) =>
  setDrawerConfig(c => ({ ...c, door: { ...c.door, ...patch, overlay: { ...c.door.overlay, ...(patch.overlay ?? {}) } } }), delayMs);
/** Sink kertiği: ölçü yolu / ölçü / panelleri / köşeleri. */
export const setDrawerFrontFix = (patch: Partial<DrawerFrontFix>, delayMs?: number) => setDrawerConfig(c => ({ ...c, frontFix: { ...c.frontFix, ...patch } }), delayMs);
export const setDrawerNotch = (patch: Partial<Omit<DrawerNotch, 'walls' | 'joins'>> & { walls?: Partial<DrawerNotch['walls']>; joins?: Partial<DrawerNotch['joins']> }, delayMs?: number) =>
  setDrawerConfig(c => ({ ...c, notch: { ...c.notch, ...patch, walls: { ...c.notch.walls, ...(patch.walls ?? {}) }, joins: { ...c.notch.joins, ...(patch.joins ?? {}) } } }), delayMs);
/** Bir kertik parçasını aç / kapat. Üçü de kapanırsa kertik panelleri kalkar; yeniden eklenince üçü birden gelir. */
export const setDrawerNotchPiece = (piece: 'left' | 'right' | 'front', on: boolean) => setDrawerConfig(c => {
  const pieces = { ...c.notch.walls.pieces, [piece]: on }, any = pieces.left || pieces.right || pieces.front;
  return { ...c, notch: { ...c.notch, walls: { ...c.notch.walls, on: any, pieces: any ? pieces : { left: true, right: true, front: true } } } };
}, 0);
export const setDrawerSlotOn = (slot: DrawerSlot, on: boolean) => {
  const cfg = drawerConfigOf(editBody());
  if (on && !drawerSlotAllowed(cfg?.type ?? 'wood', slot, cfg?.kind)) return;
  if (slot === 'bottom') setDrawerBottom({ on }, 0); else if (slot === 'door') setDrawerDoor({ on }, 0);
  else if (slot === 'notch') setDrawerNotch({ walls: { on, ...(on ? { pieces: { left: true, right: true, front: true } } : {}) } }, 0);
  else setDrawerPart(slot, { on }, 0);
};
export const setDrawerSlotThickness = (slot: DrawerSlot, thickness: number) =>
  (slot === 'bottom' ? setDrawerBottom({ thickness }) : slot === 'door' ? setDrawerDoor({ thickness }) : slot === 'notch' ? setDrawerNotch({ walls: { thickness } }) : setDrawerPart(slot, { thickness }));
/** Kasa türü (standart · kiler · sink): duvarlar ve taban ayarı kalır. Kiler kasada kapak kasanın kendi GİZLİ KAPAĞIDIR (taşma 0'dan başlar,
 *  hep görünür); öteki türlerde dolabın kapağının temsilidir (tipin varsayılan taşması, "Show" denene dek gizli). Sink kasa dar örnekte genişletilir. */
export const setDrawerKind = (kind: DrawerBoxKind) => {
  const body = editBody(), cur = drawerConfigOf(body); if (!body || !cur || cur.kind === kind) return;
  const dd = DRAWER_BOX_DEFAULTS[cur.type].config.door;
  const door = kind === 'pantry' ? { on: true, thickness: 16, overlay: { left: 0, right: 0, top: 0, bottom: 0 } } : cur.kind === 'pantry' ? clone(dd) : cur.door;
  useAppStore.setState({ drawerDoorShown: kind === 'pantry' });
  setDrawerConfig(c => ({ ...c, kind, door }), 0);
  const w = Number(body.parameters?.width) || 0;
  if (kind === 'sink' && w < 700) void setDrawerSize({ w: 900, d: Math.max(500, drawerBoxDepthOf(body)) });
};
/** Tabanın bir kenardaki (ya da birkaç kenardaki: iki yan birlikte) birleşimi — duvar: kanal / üstte · kapak: kanal / düz. */
export const setDrawerBottomRel = (key: DrawerEdgeKey | ReadonlyArray<DrawerEdgeKey>, rel: DrawerBottomRel) =>
  setDrawerConfig(c => ({ ...c, bottom: { ...c.bottom, rel: { ...c.bottom.rel, ...Object.fromEntries((typeof key === 'string' ? [key] : key).map(k => [k, rel])) } } }), 0);
/** Tek köşede geçen parçayı değiştirir (sahnedeki ⇄). Dört dış köşe döngü kuracaksa (fırıldak) yapılmaz. */
export const swapDrawerCorner = (key: DrawerCornerId) => setDrawerConfig(c => {
  const next = flipCorner(c, key);
  return c.kind !== 'sink' && key.length === 2 && drawerOrderFor(next).cyclic ? c : next;
}, 0);
/** Ön / arka panelin iki ucu birlikte: 'side' = yanların ARASINDA durur (yanlar boydan boya) · 'cross' = yan uçlarının ÜZERİNDEN geçer. */
export const setDrawerWallEnds = (wall: 'front' | 'back', join: DrawerBoxConfig['joins'][DrawerCornerKey]) =>
  setDrawerConfig(c => ({ ...c, joins: { ...c.joins, ...(wall === 'front' ? { fl: join, fr: join } : { bl: join, br: join }) } }), 0);
/** Kasa tipi: tipin varsayılan kuruluşuna geçer (kalınlıklar, hangi duvarlar var, tabanın bağlanışı). */
export const setDrawerType = (type: DrawerBoxType) => {
  // Ad hâlâ tipin kendiliğinden verilen adıysa ("Wood box", "Wood box 2") yeni tipe göre değişir; elle verilen ad korunur.
  const st = useAppStore.getState(), e = st.drawerEdit, old = drawerConfigOf(editBody())?.type;
  if (e && old && old !== type) {
    const m = new RegExp(`^${DRAWER_TYPE_LABEL[old]}( \\d+)?$`).exec(e.name.trim());
    if (m) renameDrawerWorkshop(nextDrawerBoxName(type));
  }
  // Tür (standart / kiler / sink) ve kertik ölçüsü tipten bağımsızdır: tip değişince kalır.
  setDrawerConfig(c => { const d = defaultDrawerConfig(type); return { ...d, kind: c.kind, notch: c.notch, door: c.kind === 'pantry' ? c.door : d.door }; }, 0);
};
/** Örnek küpün ölçüsü (kasa dolaba yerleşince ölçüyü dolap verir): paneller küpü izler. `d` = KASA derinliği (kapak küpe ayrıca eklenir). */
export async function setDrawerSize(patch: Partial<{ w: number; h: number; d: number }>): Promise<void> {
  const body = editBody(); if (!body) return;
  await flushDrawerApply();
  await resizeDrawerBody(body.id, patch);
}
/** Kasa gövdesini (atölyedeki ya da dolaba yerleşmiş) yeni ölçüye getirir; gövdenin yeri ve dönüşü korunur. Döner: ölçü değişti mi. */
export async function resizeDrawerBody(shapeId: string, patch: Partial<{ w: number; h: number; d: number }>): Promise<boolean> {
  const cur = shapeById(shapeId); if (!cur) return false;
  const p = cur.parameters as Record<string, number>, dz = appliedDoorDepth(cur);
  const width = num(patch.w, p.width, 60, 3000), height = num(patch.h, p.height, 30, 1500), depth = patch.d == null ? p.depth : num(patch.d, p.depth - dz, 60, 2000) + dz;
  if (width === p.width && height === p.height && depth === p.depth) return false;
  const deg = (r: number) => (r * 180) / Math.PI;
  await applyShapeChanges({
    selectedShape: { ...cur, position: [...cur.position] as Vec3 }, width, height, depth, rotX: deg(cur.rotation[0]), rotY: deg(cur.rotation[1]), rotZ: deg(cur.rotation[2]),
    customParameters: (cur.parameters?.customParameters as unknown[]) ?? [], updateShape: keepLiveDrawerConfig,
  } as Parameters<typeof applyShapeChanges>[0]);
  await requestRebuild(cur.id);
  // Sink kasanın parçaları yüze oturmaz (yerleri hesaplanır): ölçü değişince yeniden kurulur.
  const cfg = drawerConfigOf(shapeById(shapeId));
  if (cfg?.kind === 'sink') { if (editBody()?.id === shapeId) await runApply(); else await applyDrawerBox(shapeId, cfg); }
  return true;
}
/** Yuvanın ÜZERİNDE ÇALIŞILAN parçası: seçili panel o yuvadansa o (sink kasada arka iki, kertik üç parça), değilse ilki. */
export function drawerActiveVf(bodyId: string, slot: DrawerSlot, st = useAppStore.getState()): VirtualFace | undefined {
  const vfs = drawerSlotVfs(bodyId, slot, st);
  return vfs.find(v => `vf-${v.id}` === st.selectedPanelRow) ?? vfs[0];
}
/** Yuvayı seç (liste ↔ sahne ortak seçim = panel satırı). */
export function selectDrawerSlot(slot: DrawerSlot | null): void {
  const st = useAppStore.getState(), e = st.drawerEdit; if (!e) return;
  const vf = slot ? drawerSlotVf(e.shapeId, slot, st) : undefined;
  st.setSelectedPanelRow(vf ? `vf-${vf.id}` : null, vf ? e.shapeId : null);
}
/** Seçili yuva (panel satırından). */
export function selectedDrawerSlot(st = useAppStore.getState()): DrawerSlot | null {
  const e = st.drawerEdit, row = st.selectedPanelRow;
  if (!e || typeof row !== 'string' || !row.startsWith('vf-')) return null;
  return drawerSlotOfVf(st.virtualFaces.find(f => f.id === row.slice(3) && f.shapeId === e.shapeId), st);
}

// ───────── Parça araçları (kenar çubuğundaki kart ve sahnedeki düğmeler aynı işlevi çağırır) ─────────
/** extrude = kenar okları (Resize) · dims = aynı oklar, düzlem kayar (Size edit) · move = taşıma okları · sketch = yüzüne çizim (Shape). */
export type DrawerPartTool = 'extrude' | 'dims' | 'move' | 'sketch';
/** Panelde açık araç (yoksa null). `sketchTargetId` = çizim yüzünün paneli (Draft deposundaki izolasyon). */
export function activeDrawerTool(panelId: string | undefined, sketchTargetId: string | null | undefined, st = useAppStore.getState()): DrawerPartTool | null {
  if (!panelId) return null;
  if (sketchTargetId === panelId) return 'sketch';
  if (st.sceneExtrudePanelId === panelId) return st.sceneExtrudePlane ? 'dims' : 'extrude';
  return st.panelMoveMode && st.panelMoveTargetPanelId === panelId ? 'move' : null;
}
/** Aracı aç / kapat: aynı araca ikinci tık kapatır, başka araç açık olanı kapatıp kendini açar. Panelin satırı seçili kalır (araçlar ona bağlı). */
export async function toggleDrawerTool(panelId: string, k: DrawerPartTool): Promise<void> {
  const { beginFacePick, exitFace } = await import('./DraftView');
  const s = useAppStore.getState(), panel = shapeById(panelId, s.shapes); if (!panel) return;
  const vfId = panel.parameters?.virtualFaceId as string | undefined, parentId = panel.parameters?.parentShapeId as string | undefined;
  if (vfId && s.selectedPanelRow !== `vf-${vfId}`) s.setSelectedPanelRow(`vf-${vfId}`, parentId ?? null);
  const cur = activeDrawerTool(panelId, useDraft.getState().isolate?.targetId, s), sketching = cur === 'sketch';
  const closeModes = () => { if (s.faceExtrudeMode) s.setFaceExtrudeMode(false); if (s.panelMoveMode) s.setPanelMoveMode(false); if (s.panelRotateMode) s.setPanelRotateMode(false); };
  if (k === 'extrude' || k === 'dims') { if (sketching) await exitFace(); closeModes(); s.setSceneExtrudePanelId(k === cur ? null : panelId, k === 'dims'); return; }
  s.setSceneExtrudePanelId(null);
  if (k === 'sketch') { closeModes(); if (sketching) await exitFace(); else beginFacePick(panelId); return; }
  if (sketching) await exitFace();
  if (k === cur) { s.setPanelMoveMode(false); return; }
  closeModes(); s.setPanelMoveTargetPanelId(panelId); s.setPanelMoveMode(true);
}

// ═════════════════════════════════════════════════ 6. RAYLAR (kütüphane · model · delikler) ═════════════════════════════════════════════════
/* RAY ÇERÇEVESİ (sol ray, önden bakılan dolap): orijin = rayın SIFIRI — demirin EN ALTI, yan panelin iç yüzünde, rayın ön ucunda ·
   +x boşluğa · +y yukarı · +z öne (kapağa); ray −z yönünde arkaya uzanır. Ray hep temsili profille çizilir (model yüklenmez). */
export const RAIL_TYPE_LABEL: Record<DrawerRailType, string> = { wood: 'Wood box', metal: 'Metal sides', telescopic: 'Telescopic' };
export const RAIL_TYPE_SUB: Record<DrawerRailType, string> = {
  wood: 'wooden box on the rail',
  metal: 'metal sides · wood bottom + back',
  telescopic: 'ball-bearing rail on the box side',
};
export const RAIL_TYPES: DrawerRailType[] = ['wood', 'telescopic', 'metal'];
/* ───────── RAYIN DÜŞEYDEKİ YERİ — tek yer ─────────
   Çekmecenin ayarı (`frontBottom`) bir BAŞVURU yüksekliğidir (kapağın alt kenarından):
     gizli / metal yanaklı ray → başvuru = RAYIN ALTI; kasa `lift` kadar üstünde (ray sabit, kasa oynar);
     teleskopik ray            → başvuru = KASANIN ALTI; ray kasanın YANINDA, merkezi ya kasa yanının tam ortasında ya da kasanın altından
                                 `teleUp` yukarıda (kasa yüksekliği değişince kasanın altı yerinde kalır, ortalı ray yeni ortaya gelir).
   `railLift` = kasanın altı başvurudan ne kadar yukarıda · `railDrop` = rayın altı başvurudan ne kadar yukarıda (H = kasa yüksekliği). */
export const railLift = (rail: Pick<DrawerRail, 'type' | 'lift'> & Partial<Pick<DrawerRail, 'bottomT' | 'fitT'>>): number =>
  (rail.type === 'telescopic' ? 0 : rail.lift - railThin(rail));
/** METAL: tabanın inceltme payı — taban yanağın kabul ettiğinden kalınsa fark (yan kenarlar alt yüzden bu kadar frezelenir; tabanın ortası
 *  yanaktaki oturma düzleminin bu kadar ALTINA sarkar). Ahşap / teleskopikte 0. */
export function railThin(rail: Pick<DrawerRail, 'type'> & Partial<Pick<DrawerRail, 'bottomT' | 'fitT'>>): number {
  return rail.type === 'metal' && rail.bottomT != null && rail.fitT != null ? Math.max(0, r1(rail.bottomT - rail.fitT)) : 0;
}
export const railDrop = (rail: Pick<DrawerRail, 'type' | 'railH' | 'teleAt' | 'teleUp'>, boxH: number): number =>
  (rail.type === 'telescopic' ? r1((rail.teleAt === 'bottom' ? rail.teleUp : boxH / 2) - rail.railH / 2) : 0);
/** Vida hattı (rayın altından): teleskopikte hep rayın yükseklik MERKEZİ. */
export const railScrewY = (rail: Pick<DrawerRail, 'type' | 'railH' | 'screwY'>): number => (rail.type === 'telescopic' ? rail.railH / 2 : rail.screwY);
export const newRailHole = (init: Partial<RailHole> = {}): RailHole => ({ id: genId('rh'), z: 34, from: 0, to: 0, ...init });
/** Boy koşulu tutuyor mu: `from` ≤ boy ≤ `to` (0 = sınır yok). */
export const railRuleOn = (r: Pick<RailHole, 'from' | 'to'>, length: number): boolean => (r.from ?? 0) <= length + 0.01 && (!(r.to ?? 0) || length <= r.to! + 0.01);
/** DELİK BU BOYDA DELİNİR Mİ: boy koşulu tutuyor ve delik rayın boyu içinde (son 8 mm hariç). */
export const railHoleOn = (h: RailHole, length: number): boolean => railRuleOn(h, length) && h.z <= length - 8 + 0.01;
/** Delinecek delik (ray çerçevesinde): yer + rayın ortak yükseklik / çap / derinliği. */
export interface RailHoleAt { id: string; z: number; y: number; diameter: number; depth: number }
/** Bir boyun vida delikleri (çözüm, kesiciler, önizleme hep bunu okur): hepsi rayın vida hattında (`screwY`). */
export const railHolesFor = (rail: Pick<DrawerRail, 'type' | 'railH' | 'holes' | 'screwY' | 'holeD' | 'holeDepth'>, length: number): RailHoleAt[] =>
  rail.holes.filter(h => railHoleOn(h, length)).sort((a, b) => a.z - b.z).map(h => ({ id: h.id, z: h.z, y: railScrewY(rail), diameter: rail.holeD, depth: rail.holeDepth }));
/** TELESKOPİK: iç rayın KASA YANINA vida delikleri (o boyda delinenler) — rayın merkez hattında, kasa yanının dış yüzünden içeri. */
export const railBoxHolesFor = (rail: Pick<DrawerRail, 'type' | 'railH' | 'boxHoles' | 'boxHoleD' | 'boxHoleDepth'>, length: number): RailHoleAt[] =>
  (rail.type !== 'telescopic' ? [] : rail.boxHoles.filter(h => railHoleOn(h, length)).sort((a, b) => a.z - b.z)
    .map(h => ({ id: h.id, z: h.z, y: rail.railH / 2, diameter: rail.boxHoleD, depth: rail.boxHoleDepth })));
/** Yeni teleskopik ailenin kasa yanı delikleri: kasanın önünden 37 · +96 · sonra 32'nin katları, arkadakiler "şu boydan uzunsa". */
export function defaultBoxHoles(setback = 2): RailHole[] {
  const first = 37 - setback;
  return [[0, 0], [96, 0], [224, 300], [352, 450], [448, 550]].map(([dz, from]) => newRailHole({ z: first + dz, from }));
}
/** Yeni ailenin örnek delikleri: dolabın ön kenarından 37 mm çizgisi (rayın ön ucundan 37 − geri çekilme) + 32'nin katları. İlk ikisi her boyda,
 *  arkaya doğru her delik "şu boydan uzunsa" koşuluyla (350 / 450 / 550 ve üzeri). */
export function defaultRailHoles(setback = 3): RailHole[] {
  const first = 37 - setback;
  return [[0, 0], [128, 0], [256, 350], [352, 450], [448, 550]].map(([dz, from]) => newRailHole({ z: first + dz, from }));
}
/** "+" ile eklenen delik: en arkadaki deliğin 32 mm gerisinde (en uzun rayı aşıyorsa öne doğru ilk boş 32'lik adım); her boyda. */
export function nextRailHole(rail: { holes: RailHole[]; sizes: RailSize[] }): RailHole {
  const last = rail.holes.reduce<RailHole | null>((a, h) => (!a || h.z > a.z ? h : a), null);
  if (!last) return newRailHole();
  const limit = (Math.max(0, ...rail.sizes.map(z => z.length)) || 3000) - 8, taken = new Set(rail.holes.map(h => Math.round(h.z)));
  let z = last.z + 32;
  if (z > limit) { z = 34; while (taken.has(Math.round(z)) && z + 32 <= limit) z += 32; }
  // Yeni delik sığdığı en kısa boydan itibaren geçerli olur ("şu boydan uzun raylarda"); en kısa boya da sığıyorsa her boyda.
  const lens = rail.sizes.map(x => x.length).sort((x, y) => x - y), fit = lens.find(l => z <= l - 8);
  return newRailHole({ z, from: fit != null && fit !== lens[0] ? fit : 0 });
}
export const newRailSize = (length: number): RailSize => ({ id: genId('rs'), length });
type OldHole = Partial<RailHole> & { y?: number; diameter?: number; depth?: number };
const holeOf = (h: OldHole, range?: [number, number]): RailHole => ({
  id: (!range && h.id) || genId('rh'), z: num(h.z, 34, 0, 3000), from: num(range ? range[0] : h.from, 0, 0, 3000), to: num(range ? range[1] : h.to, 0, 0, 3000),
});
/** İlk sürümün kaydı (delikler BOY BAŞINA) → aile delikleri, her boyda aynı yerlere delinecek biçimde: aynı yerdeki delik tek satıra iner;
 *  sığdığı her boyda varsa "her boyda", yoksa bulunduğu ardışık boy aralığının koşuluyla (aralık bölünmüşse aralık başına bir satır). */
function holesFromSizes(sizes: Array<{ length: number; holes?: OldHole[] }>): RailHole[] {
  const lens = [...new Set(sizes.map(z => z.length))].sort((a, b) => a - b), map = new Map<number, { h: OldHole; on: Set<number> }>();
  for (const z of sizes) for (const h of z.holes ?? []) {
    const k = r1(Number(h.z) || 0), e = map.get(k) ?? { h, on: new Set<number>() };
    e.on.add(z.length); map.set(k, e);
  }
  const out: RailHole[] = [];
  for (const { h, on } of map.values()) {
    const fits = lens.filter(l => (Number(h.z) || 0) <= l - 8);
    if (fits.every(l => on.has(l))) { out.push(holeOf(h, [0, 0])); continue; }
    for (let i = 0; i < fits.length; i++) {
      if (!on.has(fits[i])) continue;
      let j = i; while (j + 1 < fits.length && on.has(fits[j + 1])) j++;
      out.push(holeOf(h, [i === 0 ? 0 : fits[i], j === fits.length - 1 ? 0 : fits[j]]));
      i = j;
    }
  }
  return out;
}
/** Kaydı bugünkü biçime getirir. Önceki sürümlerden: boy başına delikler → aile delikleri; deliğin kendi yüksekliği / çapı / derinliği → rayın
 *  ortak ölçüsü (ilk delikten); model, çevirme ve sıfır noktası bırakılır (ray hep temsili profille çizilir). */
const hookOf = (h: Partial<RailHook> | undefined, d: RailHook, type: DrawerRailType): RailHook => ({
  // Kaydında kanca alanı olmayan (önceki sürümün) ray deliksiz kalır; yeni ray ve hazır raylar varsayılanla gelir.
  on: type === 'wood' && !!h?.on, d: num(h?.d, d.d, 0.5, 40), depth: num(h?.depth, d.depth, 0.5, 80), side: num(h?.side, d.side, 0, 500), up: num(h?.up, d.up, 0, 500),
});
export function normalizeRail(raw: Partial<DrawerRail> & { id: string }): DrawerRail {
  return railSeated(normalizeRailRaw(raw));
}
function normalizeRailRaw(raw: Partial<DrawerRail> & { id: string }): DrawerRail {
  const type: DrawerRailType = raw.type === 'metal' ? 'metal' : raw.type === 'telescopic' ? 'telescopic' : 'wood', d = DRAWER_RAIL_DEFAULTS[type];
  const rawSizes = ((Array.isArray(raw.sizes) ? raw.sizes : []) as Array<RailSize & { holes?: OldHole[] }>).filter(x => x && Number(x.length) > 0);
  const sizes = rawSizes.map((x): RailSize => ({ id: x.id || genId('rs'), length: num(x.length, 500, 50, 3000) })).sort((a, b) => a.length - b.length);
  const oldHoles = (Array.isArray(raw.holes) ? raw.holes : rawSizes.flatMap(z => z.holes ?? [])) as OldHole[], h0 = oldHoles[0];
  const holes = (Array.isArray(raw.holes) ? (raw.holes as OldHole[]).map(h => holeOf(h)) : holesFromSizes(rawSizes)).sort((a, b) => a.z - b.z);
  const railH = num(raw.railH, d.railH, 4, 400);
  return {
    id: raw.id, name: (raw.name ?? '').trim() || RAIL_TYPE_LABEL[type], type, sizes, layerId: raw.layerId ?? null, createdAt: raw.createdAt ?? Date.now(), updatedAt: raw.updatedAt, holes,
    ...(raw.isDefault ? { isDefault: true } : {}),
    railH, screwY: num(raw.screwY ?? h0?.y, d.screwY, 0, 400), holeD: num(raw.holeD ?? h0?.diameter, d.holeD, 0.5, 60), holeDepth: num(raw.holeDepth ?? h0?.depth, d.holeDepth, 0.5, 60),
    panelT: num(raw.panelT, d.panelT, 3, 60), bottomT: num(raw.bottomT, d.bottomT, 2, 60),
    setback: num(raw.setback, d.setback, 0, 200), lift: num(raw.lift, d.lift, -200, 500), boxShorter: num(raw.boxShorter, d.boxShorter, -200, 500), safety: num(raw.safety, d.safety, 0, 500),
    sideGap: num(raw.sideGap, d.sideGap, 0, 200), grooveStart: num(raw.grooveStart, d.grooveStart, 0, 200),
    bottomGap: num(raw.bottomGap, d.bottomGap, 0, 200), backGap: num(raw.backGap, d.backGap, 0, 200), bottomShorter: num(raw.bottomShorter, d.bottomShorter, 0, 500),
    hook: hookOf(raw.hook, d.hook, type), teleAt: raw.teleAt === 'bottom' ? 'bottom' : 'center', teleUp: num(raw.teleUp, d.teleUp, 0, 2000),
    boxHoles: (type === 'telescopic' && Array.isArray(raw.boxHoles) ? (raw.boxHoles as OldHole[]).map(h => holeOf(h)) : []).sort((a, b) => a.z - b.z),
    boxHoleD: num(raw.boxHoleD, d.boxHoleD, 0.5, 60), boxHoleDepth: num(raw.boxHoleDepth, d.boxHoleDepth, 0.5, 60),
    // METAL YANAK: alanı olmayan eski metal ray kaydı eski kuruluşunda kalır (arka tabanın üstünde); yeni ray varsayılanla gelir.
    sideH: num(raw.sideH, d.sideH, 10, 600), sideDrop: num(raw.sideDrop, d.sideDrop, -50, 200), backH: num(raw.backH, d.backH, 10, 800),
    backJoin: raw.backJoin === 'behind' || raw.backJoin === 'on' ? raw.backJoin : type === 'metal' && raw.sideH == null && raw.id ? 'on' : d.backJoin,
    frontHoles: type === 'metal' ? (Array.isArray(raw.frontHoles) ? raw.frontHoles : raw.sideH == null && raw.id ? [] : d.frontHoles)
      .map(h => ({ id: h.id || genId('fh'), x: num(h.x, 15.5, 0, 300), y: num(h.y, 40, -100, 800) })).sort((a, b) => a.y - b.y) : [],
    frontD: num(raw.frontD, d.frontD, 0.5, 60), frontDepth: num(raw.frontDepth, d.frontDepth, 0.5, 60),
    galleries: type === 'metal' && Array.isArray(raw.galleries) ? raw.galleries.slice(0, 2).map(g => ({ id: g.id || genId('gl'), y: num(g.y, 140, 0, 900) })).sort((a, b) => a.y - b.y) : [],
    galleryX: num(raw.galleryX, d.galleryX, 0, 300), galleryD: num(raw.galleryD, d.galleryD, 0.5, 60), galleryDepth: num(raw.galleryDepth, d.galleryDepth, 0.5, 60),
    // İnceltme: alanı olmayan eski kayıtta taban olduğu gibi kalır (kabul edilen kalınlık = tabanın kalınlığı).
    fitT: type === 'metal' ? num(raw.fitT, raw.id && raw.fitT == null ? num(raw.bottomT, d.bottomT, 2, 60) : d.fitT, 2, 60) : num(raw.bottomT, d.bottomT, 2, 60),
    thinW: num(raw.thinW, d.thinW, 1, 100),
    inner: type === 'metal' && (raw.inner === 'front' || raw.inner === 'gallery') ? raw.inner : 'none',
    innerBack: num(raw.innerBack, d.innerBack, 0, 300), innerH: num(raw.innerH, raw.sideH ?? d.innerH, 10, 800), innerT: num(raw.innerT, d.innerT, 1, 60),
    ...(typeof raw.innerRailId === 'string' && raw.innerRailId ? { innerRailId: raw.innerRailId } : {}),
  };
}
/** METAL YANAKLI rayda çekmece yüksekliği SABİTTİR (ray takımı belirler): arka panelin yüksekliği + (arka tabanın üstündeyse) taban kalınlığı.
 *  Ahşap kasa raylarında null → yükseklik çekmecenin ayarından. */
export const railFixedBoxH = (rail: Pick<DrawerRail, 'type' | 'backH' | 'backJoin' | 'bottomT' | 'fitT'> | null | undefined): number | null =>
  (rail?.type === 'metal' ? r1(rail.backH + (rail.backJoin === 'on' ? rail.bottomT : railThin(rail))) : null);
/** Gizli (iç) çekmece mi: kapağa bağlanmaz, önünde metal ön parça durur. */
export const railIsInner = (rail: Pick<DrawerRail, 'type' | 'inner'> | null | undefined): boolean => rail?.type === 'metal' && rail.inner !== 'none';
/** Metal yanağın kesitteki yatay yeri: dış cidar `xo`, iç cidar `xi` (tabanın kenarının hemen dışı); dar profil mi (ince cidarlı sistemler). */
const metalSideX = (rail: { bottomGap: number }): { bG: number; xi: number; xo: number; slim: boolean } => {
  const bG = Math.max(10, rail.bottomGap), xi = bG - 0.7, slim = bG < 24;
  return { bG, xi, slim, xo: slim ? Math.max(2.2, xi - 12.5) : 4 };   // dar yanak rayın dik kanadına (0 … 1.6) girmez
};
/** BORDÜR borusunun yarı ölçüleri [en, yükseklik]: DİKDÖRTGEN kesit, dar × yüksek (örnek çizimlerde 14 × 23 mm) — ortası kapaktaki deliğin ekseni. */
export const railGalleryHalf = (rail: { galleryD?: number }): [number, number] => { const hw = Math.max(4.5, (rail.galleryD ?? 10) / 2 + 1.5); return [hw, r1(hw * 1.6)]; };
/** TEMSİLİ PARÇALAR (ray çerçevesinde kutular; `lw` = iki yan panelin iç yüzleri arası, verilirse enine parçalar ortaya kadar uzar). Örnek
 *  çizimlerden (tek bordürlü · kiler bordürlü / bordürsüz · frenli mandallı ray) sadeleştirildi — delik, vida başı çizilmez:
 *    holder  = ARKA DİK PARÇA — yanağın arka ucunu saran, tabandan EN ÜSTTEKİ BORDÜRE kadar çıkan tek dikme (bordürler içine girer; bordür
 *              sayısı / yüksekliği artınca dikme de uzar) + arka panelin ön yüzüne binen kanat;
 *    sleeve  = bordürün ÖN BAŞLIĞI (borudan az kalın kovan, kapağa dayanır) · peg = kapaktaki deliğe giren PİM (ön bağlantı ve bordür);
 *    inner   = gizli (kiler) çekmecenin ÖN PARÇASI: boydan boya sac + köşe bloğu; 'gallery' ise köşe DİKMESİ bordüre kadar çıkar;
 *    cross   = gizli çekmecenin iki köşe dikmesi arasındaki ENİNE bordür;
 *    clip    = gizli (ahşap kasa) rayın MANDALI: kasayı raya kilitleyen klips — tabanın altında, ön uçta. */
export interface RailExtra { key: string; kind: 'holder' | 'inner' | 'cross' | 'sleeve' | 'peg' | 'clip'; min: Vec3; max: Vec3 }
export function railExtras(rail: DrawerRail, length: number, lw?: number): RailExtra[] {
  const sb = rail.setback, d = Math.max(20, length - rail.boxShorter), zB = sb - d, T = rail.panelT;
  if (rail.type === 'wood') {
    const top = railCarrierTop(rail), x1 = railCarrierX(rail)[1], h = Math.min(14, top - 4), z1 = sb - T - 2;
    return h > 4 ? [{ key: 'clip', kind: 'clip', min: [x1 + 3, top - h, z1 - Math.min(84, d * 0.3)], max: [x1 + 46, top - 0.6, z1] }] : [];
  }
  if (rail.type !== 'metal') return [];
  const side0 = railSideY0(rail), sTop = side0 + rail.sideH, { bG, xi, xo } = metalSideX(rail), [hw, hh] = railGalleryHalf(rail), gx = rail.galleryX;
  const yb = rail.backJoin === 'on' ? rail.lift + rail.fitT : rail.lift, yt = yb + rail.backH, gys = rail.galleries.map(g => side0 + g.y);
  // ARKA DİKME: yanağın arka ucunu ve bordürleri içine alır (x), tabanın altından arkanın / en üstteki bordürün üstüne kadar (y), arka panel + 4 mm (z).
  const px0 = Math.max(0.4, Math.min(xo - 1.3, ...(gys.length ? [gx - hw - 1.5] : []))), px1 = Math.max(bG + 0.3, gys.length ? gx + hw + 1.5 : 0);
  const postTop = Math.max(yt, sTop + 1.3, ...gys.map(y => y + hh + 1.5));
  const out: RailExtra[] = [
    { key: 'holder-post', kind: 'holder', min: [px0, side0 - 1.3, zB], max: [px1, postTop, zB + T + 4] },
    // kanat: dikmenin içinden çıkar, arka panelin ön yüzüne 14 mm biner
    { key: 'holder-plate', kind: 'holder', min: [Math.min(px1, rail.backGap) - 2, yb + 3, zB + T], max: [rail.backGap + 14, yt - 3, zB + T + 2] },
  ];
  const inner = rail.inner !== 'none';
  if (!inner) {
    // BORDÜRÜN ÖN BAŞLIĞI + kapağa giren pimi · yanağın ön bağlantı pimleri (kapaktaki deliklerin içinde)
    const sl = Math.max(36, Math.min(72, d * 0.14)), pr = rail.galleryD / 2, fr = rail.frontD / 2;
    gys.forEach((cy, i) => {
      out.push({ key: `gal-sleeve-${i}`, kind: 'sleeve', min: [gx - hw - 1.3, cy - hh - 1.3, sb - sl], max: [gx + hw + 1.3, cy + hh + 1.3, sb] });
      out.push({ key: `gal-peg-${i}`, kind: 'peg', min: [gx - pr, cy - pr, sb], max: [gx + pr, cy + pr, sb + rail.galleryDepth] });
    });
    rail.frontHoles.forEach((h, i) => out.push({ key: `front-peg-${i}`, kind: 'peg', min: [h.x - fr, side0 + h.y - fr, sb], max: [h.x + fr, side0 + h.y + fr, sb + rail.frontDepth] }));
  } else {
    const x1 = lw != null ? lw / 2 + 0.5 : Math.max(rail.bottomGap, rail.backGap) + 120, cx1 = xi + 24, y0 = side0 - 1.3, yF = side0 + rail.innerH, zf = sb + rail.innerT;
    if (rail.inner === 'gallery') {
      // köşe DİKMESİ en üstteki bordüre kadar: yan bordürler arkadan, enine bordür yandan içine girer; sac iki dikme arasında
      const ys = gys.length ? gys : [yF + 60];
      out.push({ key: 'inner-post', kind: 'inner', min: [px0, y0, sb - 18], max: [cx1, Math.max(...ys) + hh + 1.5, zf] });
      out.push({ key: 'inner-front', kind: 'inner', min: [cx1 - 1, y0, sb], max: [x1, yF, zf] });
      ys.forEach((y, i) => out.push({ key: `inner-cross-${i}`, kind: 'cross', min: [cx1 - 1, y - hh, zf - 2 * hw - 1], max: [x1, y + hh, zf - 1] }));
    } else {
      out.push({ key: 'inner-front', kind: 'inner', min: [px0, y0, sb], max: [x1, yF, zf] });
      out.push({ key: 'inner-corner', kind: 'inner', min: [px0, y0, sb - 18], max: [cx1, Math.max(yF, sTop + 1.3), sb] });
    }
  }
  return out;
}
/* METAL YANAK RAYIN KIZAĞINA TAKILIR (10 Ara 2026, Goker: "metal yanak rayın sıfır noktasının, kızağın altında kalıyor; yanak kızağın
   üzerine takılıyor, bunun mümkünatı yok"): yanağın alt kenarı HER ZAMAN kızağın (taşıyıcının) üstündedir — `RAIL_METAL_SEAT`, rayın
   sıfırından. Serbest ölçü tabanın yanak içindeki yeridir (`sideDrop` ≥ 0); tabanın altı (`lift`) ondan türer: lift = oturma + sideDrop.
   Eski kayıtlarda `lift` ile `sideDrop` bağımsızdı: sideDrop > lift olan ailelerde (MERIVOBOX, LEGRABOX, SmartBox, AlphaBox, FlowBox,
   Vionaro, Nova Pro, Matrix Box) yanak kızağın altına, FlowBox'ta rayın sıfırının da altına iniyordu. */
/** Yanağın alt kenarının rayın sıfırından yüksekliği: kızağın üstü + kesitin alt kenardan aşağı taşan payı (uç kapağının çizgisi 1.55,
 *  alt etek 0.9) — en alt nokta kızağın tam üstüne gelir. */
export const RAIL_METAL_SEAT = RAIL_CARRIER_H_ + 1.6;
/** Metal rayda yanağı kızağa oturtur: `byLift` = kullanıcı tabanın yüksekliğini (B) girdi → taban yanağın içinde kayar; yoksa `sideDrop`
 *  esas alınır. Taban yanağın alt kenarından aşağı inemez (sideDrop ≥ 0). Öbür tiplere dokunmaz. */
export function railSeated<T extends Pick<DrawerRail, 'type' | 'lift' | 'sideDrop'>>(r: T, byLift = false): T {
  if (r.type !== 'metal') return r;
  const drop = Math.max(0, r1(byLift ? r.lift - RAIL_METAL_SEAT : r.sideDrop));
  return drop === r.sideDrop && r1(RAIL_METAL_SEAT + drop) === r.lift ? r : { ...r, sideDrop: drop, lift: r1(RAIL_METAL_SEAT + drop) };
}
/** Metal yanağın alt kenarı, ray çerçevesinde (rayın sıfırından yukarı): taban altı `lift`, yanak ondan `sideDrop` aşağıda başlar. */
export const railSideY0 = (rail: Pick<DrawerRail, 'lift' | 'sideDrop'>): number => rail.lift - rail.sideDrop;
/** Metal rayın KAPAKTAKİ delikleri (ray çerçevesinde x = yan panelin iç yüzünden, y = rayın sıfırından): ön bağlantı + bordür başlıkları. */
export function railDoorHoles(rail: DrawerRail): Array<{ id: string; x: number; y: number; d: number; depth: number; kind: 'front' | 'gallery' }> {
  if (rail.type !== 'metal' || rail.inner !== 'none') return [];   // gizli çekmece kapağa bağlanmaz: kapağa delik açılmaz
  const y0 = railSideY0(rail);
  return [
    ...rail.frontHoles.map(h => ({ id: h.id, x: h.x, y: r1(y0 + h.y), d: rail.frontD, depth: rail.frontDepth, kind: 'front' as const })),
    ...rail.galleries.map(g => ({ id: g.id, x: rail.galleryX, y: r1(y0 + g.y), d: rail.galleryD, depth: rail.galleryDepth, kind: 'gallery' as const })),
  ];
}
export function nextRailName(type: DrawerRailType): string {
  const names = new Set(useAppStore.getState().drawerRails.map(r => r.name)), base = `${RAIL_TYPE_LABEL[type]} rail`;
  if (!names.has(base)) return base;
  let n = 2; while (names.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}
export const newDrawerRail = (type: DrawerRailType): DrawerRail => {
  const d = DRAWER_RAIL_DEFAULTS[type];
  return normalizeRail({ id: genId('rail'), name: nextRailName(type), ...d, sizes: RAIL_LENGTHS.map(newRailSize), holes: defaultRailHoles(d.setback), boxHoles: defaultBoxHoles(d.setback), createdAt: Date.now() });
};
/** Tip değişince o tipin ölçü varsayılanları gelir; boylar ve delikler kalır. */
export function railWithType(r: DrawerRail, type: DrawerRailType): DrawerRail {
  if (r.type === type) return r;
  // Ad hâlâ eski tipin otomatik adıysa ("Wood box rail", "Wood box rail 2") yeni tipin adına döner; elle verilmiş ad kalır.
  const auto = new RegExp(`^${RAIL_TYPE_LABEL[r.type]} rail( \\d+)?$`).test(r.name.trim());
  const d = DRAWER_RAIL_DEFAULTS[type];
  return normalizeRail({ ...r, ...d, name: auto ? nextRailName(type) : r.name, boxHoles: r.boxHoles.length ? r.boxHoles : defaultBoxHoles(d.setback) });
}
export function saveDrawerRails(list: DrawerRail[]): Promise<void> {
  useAppStore.getState().setDrawerRails(list);
  return libraryPut('settings', { id: DRAWER_RAILS_ID, list });
}
/** Rayı kütüphaneye yazar; bu rayı kullanan yerleşmiş çekmeceler (delikler, kasa ölçüsü) yeniden çözülür. */
export async function saveDrawerRail(rail: DrawerRail): Promise<void> {
  const r = normalizeRail({ ...rail, updatedAt: Date.now() }), list = useAppStore.getState().drawerRails;
  await saveDrawerRails(list.some(x => x.id === r.id) ? list.map(x => (x.id === r.id ? r : x)) : [...list, r]);
  refreshDrawerHosts(u => u.railId === r.id);
}
/** Çekmeceyle GELEN ray: yıldızlı olan (yoksa null — yeni çekmece son kullanılan / ilk rayla başlar). */
export const defaultDrawerRail = (st: Pick<ReturnType<typeof useAppStore.getState>, 'drawerRails'> = useAppStore.getState()): DrawerRail | null => st.drawerRails.find(r => r.isDefault) ?? null;
/** Yıldız: bu ray çekmeceyle gelsin (ötekilerin işareti kalkar; tekrar tık = işaret kalkar). Rayın kendisi "düzenlenmiş" sayılmaz (katalog tazelemesi sürer). */
export async function setDefaultDrawerRail(id: string | null): Promise<void> {
  await saveDrawerRails(useAppStore.getState().drawerRails.map(r => {
    const next = { ...r };
    if (r.id === id) next.isDefault = true; else delete next.isDefault;
    return next;
  }));
}
export async function deleteDrawerRail(id: string): Promise<void> {
  await saveDrawerRails(useAppStore.getState().drawerRails.filter(r => r.id !== id));
  refreshDrawerHosts(u => u.railId === id);
}
export function duplicateDrawerRail(id: string): Promise<void> {
  const list = useAppStore.getState().drawerRails, src = list.find(r => r.id === id); if (!src) return Promise.resolve();
  const names = new Set(list.map(r => r.name));
  let n = 2; while (names.has(`${src.name} ${n}`)) n++;
  const copy = clone(src);
  return saveDrawerRails([...list, { ...copy, id: genId('rail'), name: `${src.name} ${n}`, sizes: copy.sizes.map(z => ({ ...z, id: genId('rs') })), holes: copy.holes.map(h => ({ ...h, id: genId('rh') })), boxHoles: (copy.boxHoles ?? []).map(h => ({ ...h, id: genId('rh') })), createdAt: Date.now() }]);
}
/* ───────── HAZIR RAYLAR (üretici kataloglarından) ─────────
   Kütüphane yüklenince eklenir (`seedCatalogRails`); kullanıcı silerse geri gelmez, düzenlerse düzenlemesi kalır (katalog sürümü artınca yalnız
   DOKUNULMAMIŞ hazır raylar yenilenir). Hepsi gizli (alttan) ahşap kasa rayı, kasa panelleri 18 mm. Delikler İZ DELİĞİ: Ø3 × 2 mm. Delik yerleri
   kataloglardaki gibi DOLABIN ÖN KENARINDAN verilir; raya çevrilirken rayın geri çekilmesi (setback) düşülür. Boy başına delik listesi
   `normalizeRail` içinde "şu boydan şu boya" aralıklarına iner.
   KASA ARALIKLARI: katalog bir ARALIK veriyorsa en küçüğü alınır — yan boşluk (iç genişlik toleransının kasayı en geniş yaptığı uç) ve taban
   girintisi (kanal başlangıcı = yan panelin alt kenarından tabanın altına).
   DÜŞEY ÖLÇÜLER (9 Ara 2026 yeniden okundu): alt boşluk (kasa yanının altı ↔ rayın altı) 14 ve vida hattı 9 Blum föylerinde açık yazılı;
   taban girintisi + 14 = kasa tabanının altı (Blum 560F 26, Samet 24, Hettich 26) — taşıyıcı çizimde tam buraya dayanır. Hettich Quadro'nun
   oluklu taban resminde 26.5 / 12–13 / 9.5 aynı düzeni verir. Dik kanadın (railH) boyu ise hiçbir föyde ETİKETLİ ölçü değil (Blum kesitindeki
   21 / 24.5 yan kalınlığıyla değişir — 16 mm yanda 21, 19 mm yanda 24.5 — yani YÜKSEKLİK DEĞİL, yan panelden kasa yanının içine olan mesafe).
   10 Ara 2026 (Goker: "rayın demirleri çok kısa, normalde bu demir büyük oluyor"): önceki 21 / 26 bu yanlış okumadan geliyordu. Gizli rayların
   dolap profili yan panele vidalanan YÜKSEK bir sac kanattır: vidalar alt kısımda (9 / 9.5), kanat kasa yanının alt kenarını (14) bolca geçer.
   Grass Dynapro kesitindeki "min. 38" ve profillerin görünüşü → `RAIL_CONCEALED_H` 38 (T — tahmin; ray düzenleyiciden değişir).
   KAYNAKLAR VE KESİNLİK
     Blum TANDEM 19 mm (17–19 mm yan; 16 mm'lik 550H/560H 18 mm yanı taşımaz): iç genişlik SKW = LW − 49 (+0 / −1.5) → 18 mm yanda yan boşluk
       6.5; kasa boyu NL − 10; taban girintisi 560F "12–15" → 12, 550F "max 13" (kancalı 551F "11–13") → 11. Delikler: ön 37, 32'lik ızgara
       (37 69 133 165 197 229 … 549) — TANDEM föyü; boy → delik eşleşmesi föyde yalnız resimde, Blum'un inç tablosundaki kurala göre (229: 133/229 ·
       305: 165/261 · 381: 165/357 · 457: 261/453 · 533: 261/517): orta delik 133 (<300) / 165 (<450) / 261, arka delik grubun en kısa boyunun
       5 mm önüne sığan en arka ızgara deliği. En az iç derinlik NL + 3 (ray 3 mm geride), alt boşluk 14, vida hattı rayın altından 9.
     Samet Smart Slide (Smart Full / Smart Single): ÇİG = KİG − 45 ± 0.5 (≤18 mm yan) → en küçük yan boşluk (KİG − 44.5) 4.25; ÇD = NB − 10;
       KD = NB + min.3; taban girintisi kataloğun mandal çizimindeki "10–12" → 10. Kılavuzdaki vida ölçüleri 9 · 32 · 37 · 96 (Blum ile aynı
       sistem); boy → delik eşleşmesi kılavuzda yalnız resimde: Blum kuralı uygulandı.
     Hettich Quadro V6 (EB 23, ≤19 mm yan): iç genişlik LW − 46 → 18 mm yanda yan boşluk 5; kasa boyu = NL; en az dolap derinliği NL + 13
       (ray 2 mm geride); delik aralığı b1 (37 + b1), 500–550'de ayrıca b2 = 224; taban girintisi "12–15" → 12. Kısmi açılım: Hettich Quadro kısmi
       açılım tablosundaki b1. Vida hattı (9.5) ve alt boşluk (14) föyün metninden kesin okunamadı: Blum ile aynı platform ölçüsü alındı. */
/** Sistem 32 delik yerleri (dolabın ön kenarından), Blum TANDEM föyünde geçenler. */
const SYS32_HOLES = [37, 69, 133, 165, 197, 229, 261, 325, 357, 389, 421, 453, 485, 517, 549];
/** TANDEM tipi (Blum, Samet): ön 37 · orta · arka. Kataloğun sütunları: 250–270 ve 300–320 birlikte, ötekiler tek tek. */
function tandemHoles(nl: number): number[] {
  const col = nl < 300 ? 250 : nl < 350 ? 300 : nl, mid = col < 300 ? 133 : col < 450 ? 165 : 261;
  const back = Math.max(...SYS32_HOLES.filter(p => p <= col - 5));
  return [...new Set([37, mid, back])].sort((a, b) => a - b);
}
/** Quadro: 37 · 37 + b1 · (37 + b2). */
const quadroHoles = (b: Record<number, number[]>) => (nl: number): number[] => [37, ...(b[nl] ?? []).map(x => 37 + x)];
const QUADRO_V6_B: Record<number, number[]> = {
  250: [142], 280: [160], 300: [192], 320: [192], 350: [192], 380: [224], 400: [224], 420: [224], 450: [256], 500: [288, 224], 520: [288, 224], 550: [288, 224], 600: [352],
};
const QUADRO_PART_B: Record<number, number[]> = { 250: [160], 300: [160], 320: [192], 350: [192], 380: [224], 400: [224], 450: [256], 500: [288], 520: [288], 550: [320] };
type CatalogPart = Pick<DrawerRail, 'railH' | 'screwY' | 'setback' | 'lift' | 'boxShorter' | 'safety' | 'sideGap' | 'grooveStart'>;
/** Hazır rayların kasa panel kalınlığı (yan / ön / arka). */
const CATALOG_PANEL_T = 18;
/** Gizli (alttan) rayın dolap profilinin yan paneldeki sac kanadının boyu (rayın altından). Eski katalog değerleri: 21 · Hettich 26. */
export const RAIL_CONCEALED_H = 38;
const RAIL_CONCEALED_H_OLD = [21, 26];
const BLUM: Omit<CatalogPart, 'grooveStart'> = { railH: RAIL_CONCEALED_H, screwY: 9, setback: 3, lift: 14, boxShorter: 10, safety: 0, sideGap: (49 / 2) - CATALOG_PANEL_T };
const SAMET: CatalogPart = { railH: RAIL_CONCEALED_H, screwY: 9, setback: 3, lift: 14, boxShorter: 10, safety: 0, sideGap: (44.5 / 2) - CATALOG_PANEL_T, grooveStart: 10 };
const HETTICH: CatalogPart = { railH: RAIL_CONCEALED_H, screwY: 9.5, setback: 2, lift: 14, boxShorter: 0, safety: 11, sideGap: 23 - CATALOG_PANEL_T, grooveStart: 12 };
/* SONRAKİ MARKALAR (mandallı, frenli gizli raylar) — kaynak ve kesinlik:
     Grass Dynapro 19 (16–19 mm yan): iç genişlik LWK − 50 (+0 / −1.5) → yan boşluk 7; SKL = NL − 10; MET = NL + 3; taban girintisi 10–12.7 → 10;
       delikler 37 + (0 32 128 160 192 224 256 288 352) — boy → delik eşleşmesi yalnız resimde: TANDEM kuralı (aynı ızgara).
     Häfele Matrix Runner UM A: boylar 270–550, kasa boyu = ray boyu, en az dolap derinliği ray + 18; ≤19 mm yanda iç genişlik LW − 49 → yan
       boşluk 6.5. Delik düzeni ve taban girintisi föy metninden okunamadı: TANDEM kuralı, girinti 12.
     Array MaxPlus (tam) / Plus-BM (kısmi): boylar 300–600, 18 mm'ye kadar yan, kasa–gövde boşluğu 4.5, 32'lik delik sistemi (satıcı sayfaları).
       Kasa boyu, derinlik ve girinti yazılı değil: Samet / Blum platformu (NL − 10, NL + 3, 12).
     DTC (kilit tertibatlı, frenli, tam açılım): boylar 300–600, iç derinlik NL + 3, en çok 16 mm yan (18 mm yan katalog dışı: iç genişlik
       LW − 42 korunur → yan boşluk 3). Kasa boyu ve girinti yazılı değil: NL − 10, 12.
     Yeniler gizli ray (çift açılım 350–600, tek açılım 350–550): teknik dokümanında yalnız boylar var; ölçüler Samet ile aynı alındı. */
const ASSUMED = { railH: RAIL_CONCEALED_H, screwY: 9, setback: 3, lift: 14, boxShorter: 10, safety: 0, grooveStart: 12 };
const GRASS: CatalogPart = { ...ASSUMED, sideGap: 25 - CATALOG_PANEL_T, grooveStart: 10 };
const HAFELE: CatalogPart = { ...ASSUMED, boxShorter: 0, safety: 15, sideGap: (49 / 2) - CATALOG_PANEL_T };
const ARRAY: CatalogPart = { ...ASSUMED, sideGap: 4.5 };
const DTC: CatalogPart = { ...ASSUMED, sideGap: 21 - CATALOG_PANEL_T };
const STEP50 = [250, 300, 350, 400, 450, 500, 550, 600];
/* ARKA KANCA DELİĞİ (gizli raylar; 9 Ara 2026): Blum TANDEM föyleri "Ø6 × 10 bore for hook", yanın iç yüzünden 7, düşeyde 11 (13'lük taban
     girintisinin yanında çizili: tabanın altından, yani arka paneldeki çentiğin üstünden); delik arka panelin ARKA yüzüne delinir. Hettich Quadro
     föyünde aynı delik "ø 6 × 10" ve 11 ile geçer (C kancası). Samet, Grass, Häfele, DTC, Array, Yeniler föylerinde ölçü metinden okunamadı:
     aynı platform ölçüsü (Ø6 × 10 · 7 · 11) alındı — `DRAWER_RAIL_DEFAULTS.wood.hook`. Ray düzenleyicide 6. adımdan değişir / kapatılır.
   TELESKOPİK (bilyalı, yandan) RAYLAR — kaynak ve kesinlik:
     Samet SO Class (35 / 43 / 45 / 46 mm kılavuzları): ÇG = KİG − 26 → her yanda 13; ÇD = RB (kasa boyu = ray boyu); KD = ÇD + min. 3; ray dolabın
       önünden 2 mm geride; vida Ø3.5 × 16. Boylar: 45 mm 250–700, 43 mm 300–600, 35 mm 300–500, 46 mm frenli 300–550 (satıcı sayfaları).
     Hettich KA 5632 (46 × 12.7): KT = NL + 4; dolap yanı delikleri ön 37 · 37 + 128 · 37 + C, C = NL − 58 (250: 192 … 700: 642, mağaza tablosu);
       kasa yanı delikleri ön 37 · + b1 96 · + b2 128 · + b3 … (boy başına tablo); raylar profilin ORTASINDA vidalanır (23 / 23).
     Array 46 (frenli / bas-aç): boylar 300–600, kasa ile gövde arası 13. Minnes H36 / H43 / H46 frenli, Yeniler 17 / 35 / 45, Canex 43: satıcı
       sayfalarında yalnız yükseklik ve boylar var. Samet dahil bu markalarda delik yerleri metinden okunamadı: sade 32'lik düzen alındı
       (`TELE_CAB` / `TELE_BOX`) — İZ DELİĞİ oldukları için (Ø3 × 2) işaret yeridir; rayın 5. adımından değiştirilir.
     Hepsinde ray kasa yanının TAM ORTASINDA başlar (`teleAt: 'center'`); alttan ölçüyle vermek rayın 3. adımında. */
const KA_BOX: Record<number, number[]> = {
  250: [96], 300: [96], 350: [96], 400: [96, 224], 450: [96, 224], 500: [96, 224, 288], 550: [96, 224, 288, 320, 352], 600: [96, 224, 320, 352, 384],
  650: [96, 224, 384, 416, 448], 700: [96, 224, 416, 448, 480],
};
/** Hettich KA 5632 — dolap yanı (dolabın ön kenarından): ön 37 · 165 · arka NL − 21 · kasa yanı (kasanın önünden): 37 + tablo. */
const kaHoles = (nl: number): number[] => [...new Set([37, 165, nl - 21])].filter(p => p <= nl - 8).sort((a, b) => a - b);
const kaBoxHoles = (nl: number): number[] => {
  const k = Math.max(...Object.keys(KA_BOX).map(Number).filter(l => l <= nl), 250);
  return [37, ...KA_BOX[k].map(b => 37 + b)].filter(p => p <= nl - 8);
};
/** Delik tablosu yazılı olmayan teleskopik raylar: 32'lik düzen — dolap yanı 37 · 165 · 293 · 389 · 485 …, kasa yanı 37 · 133 · 261 · 389 · 485 …
 *  (boyuna sığanlar). Liste sade kalır: her delik "şu boydan uzun raylarda" koşuluna iner. */
const TELE_CAB = [37, 165, 293, 389, 485, 581, 677], TELE_BOX = [37, 133, 261, 389, 485, 581, 677];
const teleHoles = (nl: number): number[] => TELE_CAB.filter(p => p <= nl - 8);
const teleBoxHoles = (nl: number): number[] => TELE_BOX.filter(p => p <= nl - 8);
type TelePart = CatalogPart & { tele: true; box: (nl: number) => number[] };
const TELE = (railH: number, sideGap = 13, safety = 1, box = teleBoxHoles): TelePart => ({ tele: true, box, railH, screwY: railH / 2, setback: 2, lift: 0, boxShorter: 0, safety, sideGap, grooveStart: 13 });
const STEP50_300 = [300, 350, 400, 450, 500, 550, 600], STEP50_700 = [250, 300, 350, 400, 450, 500, 550, 600, 650, 700];
/* METAL YANAKLI HAZIR RAYLAR (9 Ara 2026) — kaynak ve kesinlik. "K" = üretici föyünden okundu · "T" = föyden okunamadı, benzer sistemden TAHMİN
   (üretimden önce doğrulanmalı; hepsi ray düzenleyiciden değişir). Yükseklikler YANAĞIN ALT KENARINDAN, yandan mesafe dolabın yan panelinin
   iç yüzünden. Çekmece yüksekliği sabittir: arka panel yüksekliği rayın ölçüsüdür.
     Blum TANDEMBOX (antaro / plus): taban LW − 75, arka LW − 87, taban boyu NL − 24 (K); yanak N 68.5 · M 83.6 · K 115.6 (K); sunta arka N 69 ·
       M 84 · K 116 · B 135 · C 167 · D 199 (K) → arka yanakla aynı boyda: tabanın ARKASINDA durur. Blum taban ve arka için 16 mm önerir; 16'ya
       kadar işlem yok, 17–19 mm tabanda taban frezelenir (K, taban frezesi föyü; kademe ölçüsü föyde okunamadı → `thinW` 12 T); arka için freze
       yok. Kapak deliği Ø10 × 12, yandan 15.5 (K);
       düşeyde 47.5 + 32 (K, başvurusu föyde okunamadı: yanağın altı alındı), N'de 32.5 (T). Galeri başlığı deliği: C 143.5 · D 175.5 · B 111.5 (T).
     Blum MERIVOBOX: taban ve arka LW − 51, taban boyu NL − 26, en az derinlik NL + 3 (K); yanak N 68.5 · M 91 · K 129 · E 192 (K); arka M 83 ·
       K 121 · E 184 (K), N 60.5 (T: aynı 8 mm fark) → taban yanağın 8 mm içinde, arka tabanın arkasında. Kapak Ø10 × 12, yandan 20.5 (K); düşeyde
       33.5 (K) + 32 (T).
     Blum LEGRABOX: taban LW − 35, arka LW − 38, taban boyu NL − 10, en az derinlik NL + 3 (K); yanak N 66.5 · M 90.5 · K 128.5 · C 177 · F 241 (K);
       arka N 39 · M 63 · K 101 · C 148 · F 212 (K) → 11.5 + 16 + arka = yanak: arka tabanın ÜSTÜNDE. Kapak EXPANDO Ø10 × 12, yandan 14 (K);
       düşey yerler (T). Galeri yok (kapalı yanak).
     Samet SmartBox: taban KİG − 81 / NB − 5, arka KİG − 90, arka yüksekliği 68 / 116 / 180 (K, Samet SSS); yanak ~99 (K, ürün süzgeci).
       AlphaBox: taban KİG − 22 / NB − 12 (K), yanak 116 (K), arka ve delikler (T). FlowBox: yanak 106 / 138 / 192 / 256, iç yükseklik 58 / 90 /
       144 / 208 (K) = arka yüksekliği; taban ve delik ölçüleri AlphaBox'tan (T).
     Hettich AvanTech YOU: taban ve arka LB − 24, taban boyu NL − 21, en az derinlik NL + 3 (K); yanak 101 / 139 / 187 / 251 (K); arka = yanak (K,
       "height matches side height"); kapak Ø10 × 12 (K), yerleri (T). InnoTech Atira: yanak 70, sistem 70 / 144 / 176 (reling) (K), taban genişliği
       iç ölçü − 76.5, taban boyu NL − 3 (K, InnoTech föyü); boylar 260 … 520 (K). ArciTech: yanak 94 / 126, sistem 186 / 218 / 250 (reling) (K);
       taban / arka ölçüleri (T: TANDEMBOX ile aynı platform ölçüsü).
     Grass Nova Pro Scala: yanak 63 / 90 / 122 / 186 / 250 (K), arka 57 / 84 / 116 (K) · 180 / 244 (T), taban ve arka aynı genişlik (K; ölçü T: − 75);
       kapak deliği yandan 15.5 (K). Vionaro: yanak 63 / 89 / 121 / 185 / 249, arka 33 / 59 / 91 / 155 / 219 (= yanak − 30; K), taban iç − 21 /
       boy − 11, arka iç − 42 (K, Häfele föyü).
     Häfele Matrix Box P: yanak 92 / 115 (K), relingli arka 157 / 180 (K); 16 mm taban + arka (K); taban / arka ölçüleri ve delikler (T).
   Dolap yanı vida delikleri bütün metal ailelerde sade 32'lik düzen (İZ DELİĞİ Ø3 × 2): 37 · 133 · 261 · 389 · 517. */
type MetalFamily = Pick<DrawerRail, 'bottomGap' | 'backGap' | 'backJoin' | 'sideDrop' | 'railH' | 'screwY' | 'safety'> & { /** taban boyu = NL − len */ len: number; /** kapak deliği: yandan */ fx: number; /** yanağın kabul ettiği taban kalınlığı */ fit?: number };
type MetalPart = { metal: true; fam: MetalFamily; sideH: number; backH: number; front: number[]; gal: number[]; inner?: 'front' | 'gallery' };
// tabanın altı (`lift`) verilmez: yanak kızağa oturur, taban yanağın içinde `sideDrop` yukarıda (railSeated)
const MF = (bottomGap: number, backGap: number, len: number, backJoin: 'on' | 'behind', sideDrop: number, fx: number, safety = 3): MetalFamily =>
  ({ bottomGap, backGap, len, backJoin, sideDrop, fx, railH: 40, screwY: 26, safety });
const TBX = MF(37.5, 43.5, 24, 'behind', 0, 15.5), MRV = MF(25.5, 25.5, 26, 'behind', 8, 20.5), LGR = MF(17.5, 19, 10, 'on', 11.5, 14);
const SMB = { ...MF(40.5, 45, 5, 'on', 15, 15.5), fit: 18 }, ALP = { ...MF(11, 12, 12, 'on', 12, 9), fit: 18 }, FLW = { ...MF(11, 12, 12, 'on', 32, 9), fit: 18 };
const AVT = MF(12, 12, 21, 'behind', 0, 12), ATR = MF(38.25, 43.5, 3, 'behind', 0, 15.5, 26), ARC = MF(37.5, 43.5, 24, 'behind', 0, 15.5);
const NPS = MF(37.5, 37.5, 10, 'behind', 6, 15.5), VNR = MF(10.5, 21, 11, 'on', 14, 15.5), MXP = MF(37.5, 43.5, 24, 'behind', 8, 15.5);
/** Bir yükseklik seçeneği: yanak · arka · kapak deliklerinin yükseklikleri · bordür deliklerinin yükseklikleri (hepsi yanağın altından). */
const MT = (fam: MetalFamily, sideH: number, backH: number, front: number[], gal: number[] = []): MetalPart => ({ metal: true, fam, sideH, backH, front, gal });
const metalHoles = (nl: number): number[] => [37, 133, 261, 389, 517].filter(q => q <= nl - 12);
const L270_650 = [270, 300, 350, 400, 450, 500, 550, 600, 650], L270_600 = L270_650.slice(0, 8), L400_550 = [400, 450, 500, 550], ATIRA_L = [260, 300, 350, 420, 470, 520];
const metalRows = (brand: string, slug: string, fam: MetalFamily, lengths: number[], rows: Array<[string, string, number, number, number[], number[]?, number[]?]>) =>
  rows.map(([key, label, sideH, backH, front, gal, lens]) => ({ id: `rail-cat-mt-${slug}-${key}`, name: `${brand} — ${label}`, lengths: lens ?? lengths, holes: metalHoles, p: MT(fam, sideH, backH, front, gal) }));
/* GİZLİ (İÇ) ÇEKMECE seçenekleri — üretici programlarında her ailede vardır (Blum "inner drawer / inner pull-out", yüksek olanlarda "front piece
   with gallery"; Hettich "internal drawer / internal pot-and-pan drawer" + ön panel; Samet / Grass / Häfele iç çekmece ön paneli). Aynı rayın
   kopyasıdır: kapağa delik açılmaz, kapağın 20 mm gerisinde durur (T), önünde metal ön parça (yanak yüksekliğinde) + bordürlülerde enine bordür.
   Kiler (yüksek dolap, kapak arkasında üst üste iç çekmeceler) aynı parçalarla kurulur. */
const INNER_OF: Record<string, 'front' | 'gallery'> = {
  'tbx-m': 'front', 'tbx-k': 'front', 'tbx-c': 'gallery', 'tbx-d': 'gallery', 'mrv-m': 'front', 'mrv-k': 'front', 'mrv-e': 'gallery', 'lgr-m': 'front', 'lgr-k': 'front', 'lgr-c': 'front', 'lgr-f': 'front',
  'smb-68': 'front', 'smb-116': 'gallery', 'flw-106': 'front', 'flw-192': 'front', 'avt-101': 'front', 'avt-187': 'front', 'atr-70': 'front', 'atr-144': 'gallery', 'arc-94': 'front', 'arc-186': 'gallery',
  'nps-90': 'front', 'nps-90g': 'gallery', 'vnr-89': 'front', 'vnr-185': 'front', 'mxp-92': 'front', 'mxp-92g': 'gallery',
};
const withInner = <R extends { id: string; name: string; p: MetalPart }>(rows: R[]): R[] => rows.flatMap(r => {
  const kind = INNER_OF[r.id.replace('rail-cat-mt-', '')];
  return kind ? [r, { ...r, id: `${r.id}-in`, name: `${r.name} · inner drawer`, p: { ...r.p, inner: kind } }] : [r];
});
const CATALOG_METAL = withInner([
  ...metalRows('Blum TANDEMBOX antaro', 'tbx', TBX, L270_650, [
    ['n', 'N · 69', 68.5, 69, [32.5, 64.5], [], L400_550], ['m', 'M · 84', 83.6, 84, [47.5, 79.5]], ['k', 'K · 116', 115.6, 116, [47.5, 79.5]],
    ['c', 'C · 167 · gallery', 83.6, 167, [47.5, 79.5], [143.5]], ['d', 'D · 199 · gallery', 83.6, 199, [47.5, 79.5], [175.5]],
    ['dk', 'D · 199 · K side + gallery', 115.6, 199, [47.5, 79.5], [175.5]],
  ]),
  ...metalRows('Blum TANDEMBOX plus', 'tbp', TBX, L270_650, [
    ['b', 'B · 135 · gallery', 83.6, 135, [47.5, 79.5], [111.5]], ['d', 'D · 199 · double gallery', 83.6, 199, [47.5, 79.5], [111.5, 175.5]],
  ]),
  ...metalRows('Blum MERIVOBOX', 'mrv', MRV, L270_600, [
    ['n', 'N · 68.5', 68.5, 60.5, [33.5], [], L400_550], ['m', 'M · 91', 91, 83, [33.5, 65.5]], ['k', 'K · 129', 129, 121, [33.5, 65.5]],
    ['e', 'E · 192 · gallery', 91, 184, [33.5, 65.5], [168]], ['ec', 'E · 192 · BOXCAP', 192, 184, [33.5, 65.5, 161.5]],
  ]),
  ...metalRows('Blum LEGRABOX', 'lgr', LGR, L270_650, [
    ['n', 'N · 66.5', 66.5, 39, [30], [], [450, 500, 550]], ['m', 'M · 90.5', 90.5, 63, [30, 62]], ['k', 'K · 128.5', 128.5, 101, [30, 62], [], [350, 400, 450, 500, 550]],
    ['c', 'C · 177', 177, 148, [30, 62, 150]], ['f', 'F · 241', 241, 212, [30, 62, 150, 214], [], L400_550],
  ]),
  ...metalRows('Samet SmartBox', 'smb', SMB, L270_650, [
    ['68', 'H 68', 99, 68, [40, 72]], ['116', 'H 116 · gallery', 99, 116, [40, 72], [118]], ['180', 'H 180 · double gallery', 99, 180, [40, 72], [118, 182]],
  ]),
  ...metalRows('Samet AlphaBox', 'alp', ALP, L270_600, [['116', 'H 116', 116, 88, [40, 72]]]),
  ...metalRows('Samet FlowBox', 'flw', FLW, L270_600, [
    ['106', 'H 106', 106, 58, [40, 72]], ['138', 'H 138', 138, 90, [40, 72]], ['192', 'H 192', 192, 144, [40, 72, 168]], ['256', 'H 256', 256, 208, [40, 72, 232]],
  ]),
  ...metalRows('Hettich AvanTech YOU', 'avt', AVT, L270_650, [
    ['101', 'H 101', 101, 101, [30, 62]], ['139', 'H 139', 139, 139, [30, 62]], ['187', 'H 187', 187, 187, [30, 62, 158]], ['251', 'H 251', 251, 251, [30, 62, 222]],
  ]),
  ...metalRows('Hettich InnoTech Atira', 'atr', ATR, ATIRA_L, [
    ['70', 'H 70', 70, 70, [22, 54]], ['144', 'H 144 · railing', 70, 144, [22, 54], [128]], ['176', 'H 176 · railing', 70, 176, [22, 54], [160]],
  ]),
  ...metalRows('Hettich ArciTech', 'arc', ARC, L270_650, [
    ['94', 'H 94', 94, 94, [40, 72]], ['126', 'H 126', 126, 126, [40, 72]], ['186', 'H 186 · railing', 94, 186, [40, 72], [170]],
    ['218', 'H 218 · railing', 126, 218, [40, 72], [202]], ['250', 'H 250 · railing', 126, 250, [40, 72], [234]],
  ]),
  ...metalRows('Grass Nova Pro Scala', 'nps', NPS, L270_650, [
    ['63', 'H 63', 63, 57, [28]], ['90', 'H 90', 90, 84, [28.5, 60.5]], ['122', 'H 122', 122, 116, [28.5, 60.5]], ['186', 'H 186', 186, 180, [28.5, 60.5, 156]],
    ['250', 'H 250', 250, 244, [28.5, 60.5, 220]], ['90g', 'H 90 · railing', 90, 180, [28.5, 60.5], [165]],
  ]),
  ...metalRows('Grass Vionaro', 'vnr', VNR, L270_650, [
    ['63', 'H 63', 63, 33, [28]], ['89', 'H 89', 89, 59, [28.5, 60.5]], ['121', 'H 121', 121, 91, [28.5, 60.5]], ['185', 'H 185', 185, 155, [28.5, 60.5, 156]],
    ['249', 'H 249', 249, 219, [28.5, 60.5, 220]],
  ]),
  ...metalRows('Häfele Matrix Box P', 'mxp', MXP, [270, 300, 350, 400, 450, 500, 550], [
    ['92', 'H 92', 92, 84, [40, 72]], ['115', 'H 115', 115, 107, [40, 72]], ['92g', 'H 92 · railing', 92, 157, [40, 72], [141]], ['115g', 'H 115 · railing', 115, 180, [40, 72], [164]],
  ]),
]);
/** Hazır rayların ESKİ uzun adları ("— telescopic, soft-close, full extension"): kayıtlı raylar bu addaysa kısa ada geçer (Goker, 14 Ara 2026:
 *  "so class dediğimizde belli, isimleri kısa tut"). Kullanıcının değiştirdiği ad korunur. */
const RAIL_OLD_NAMES: Record<string, string> = {
  'rail-cat-samet-full': 'Samet Smart Slide — full extension',
  'rail-cat-samet-single': 'Samet Smart Slide — partial extension',
  'rail-cat-blum-560h': 'Blum TANDEM 560F (19 mm) — full extension',
  'rail-cat-blum-550h': 'Blum TANDEM 550F (19 mm) — partial extension',
  'rail-cat-hettich-v6': 'Hettich Quadro V6 (EB 23) — full extension',
  'rail-cat-hettich-part': 'Hettich Quadro (EB 23) — partial extension',
  'rail-cat-hafele-uma': 'Häfele Matrix Runner UM A — full extension',
  'rail-cat-grass-dynapro': 'Grass Dynapro 19 — full extension',
  'rail-cat-yeniler-full': 'Yeniler concealed rail — full extension',
  'rail-cat-yeniler-single': 'Yeniler concealed rail — partial extension',
  'rail-cat-dtc-full': 'DTC concealed runner — full extension',
  'rail-cat-array-maxplus': 'Array MaxPlus — full extension',
  'rail-cat-array-plus': 'Array Plus-BM — partial extension',
  'rail-cat-tele-samet-46': 'Samet SO Class 46 — telescopic, soft-close, full extension',
  'rail-cat-tele-samet-45': 'Samet SO Class 45 — telescopic, full extension',
  'rail-cat-tele-samet-35': 'Samet SO Class 35 — telescopic, full extension',
  'rail-cat-tele-array-46': 'Array 46 — telescopic, soft-close, full extension',
  'rail-cat-tele-yeniler-45': 'Yeniler 45 — telescopic, soft-close, full extension',
  'rail-cat-tele-canex-43': 'Canex 43 — telescopic, full extension',
  'rail-cat-tele-minnes-46': 'Minnes H46 — telescopic, soft-close, full extension',
  'rail-cat-tele-minnes-43': 'Minnes H43 — telescopic, full extension',
  'rail-cat-tele-hettich-ka5632': 'Hettich KA 5632 (46) — telescopic, full extension',
};
export const CATALOG_RAILS: Array<{ id: string; name: string; lengths: number[]; holes: (nl: number) => number[]; p: CatalogPart | TelePart | MetalPart }> = [
  { id: 'rail-cat-samet-full', name: 'Samet Smart Slide', lengths: STEP50, holes: tandemHoles, p: SAMET },
  { id: 'rail-cat-samet-single', name: 'Samet Smart Slide · partial', lengths: STEP50, holes: tandemHoles, p: SAMET },
  { id: 'rail-cat-blum-560h', name: 'Blum TANDEM 560F', lengths: [250, 270, 300, 350, 400, 450, 500, 550, 600], holes: tandemHoles, p: { ...BLUM, grooveStart: 12 } },
  { id: 'rail-cat-blum-550h', name: 'Blum TANDEM 550F', lengths: [270, 300, 350, 400, 450, 500, 550, 600, 650], holes: tandemHoles, p: { ...BLUM, grooveStart: 11 } },
  { id: 'rail-cat-hettich-v6', name: 'Hettich Quadro V6', lengths: Object.keys(QUADRO_V6_B).map(Number), holes: quadroHoles(QUADRO_V6_B), p: HETTICH },
  { id: 'rail-cat-hettich-part', name: 'Hettich Quadro · partial', lengths: Object.keys(QUADRO_PART_B).map(Number), holes: quadroHoles(QUADRO_PART_B), p: HETTICH },
  { id: 'rail-cat-hafele-uma', name: 'Häfele Matrix Runner UM A', lengths: [270, 300, 350, 400, 450, 500, 550], holes: tandemHoles, p: HAFELE },
  { id: 'rail-cat-grass-dynapro', name: 'Grass Dynapro 19', lengths: [250, 270, 300, 350, 400, 450, 500, 550, 600], holes: tandemHoles, p: GRASS },
  { id: 'rail-cat-yeniler-full', name: 'Yeniler Concealed', lengths: [350, 400, 450, 500, 550, 600], holes: tandemHoles, p: SAMET },
  { id: 'rail-cat-yeniler-single', name: 'Yeniler Concealed · partial', lengths: [350, 400, 450, 500, 550], holes: tandemHoles, p: SAMET },
  { id: 'rail-cat-dtc-full', name: 'DTC Concealed', lengths: [300, 350, 400, 450, 500, 550, 600], holes: tandemHoles, p: DTC },
  { id: 'rail-cat-array-maxplus', name: 'Array MaxPlus', lengths: [300, 350, 400, 450, 500, 550, 600], holes: tandemHoles, p: ARRAY },
  { id: 'rail-cat-array-plus', name: 'Array Plus-BM', lengths: [300, 350, 400, 450, 500, 550, 600], holes: tandemHoles, p: ARRAY },
  { id: 'rail-cat-tele-samet-46', name: 'Samet SO Class 46', lengths: [300, 350, 400, 450, 500, 550], holes: teleHoles, p: TELE(46) },
  { id: 'rail-cat-tele-samet-45', name: 'Samet SO Class 45', lengths: STEP50_700, holes: teleHoles, p: TELE(45) },
  { id: 'rail-cat-tele-samet-35', name: 'Samet SO Class 35', lengths: [300, 350, 400, 450, 500], holes: teleHoles, p: TELE(35) },
  { id: 'rail-cat-tele-array-46', name: 'Array 46', lengths: STEP50_300, holes: teleHoles, p: TELE(46) },
  { id: 'rail-cat-tele-yeniler-45', name: 'Yeniler 45', lengths: STEP50_300, holes: teleHoles, p: TELE(45) },
  { id: 'rail-cat-tele-canex-43', name: 'Canex 43', lengths: STEP50_300, holes: teleHoles, p: TELE(43) },
  { id: 'rail-cat-tele-minnes-46', name: 'Minnes H46', lengths: STEP50_300, holes: teleHoles, p: TELE(46) },
  { id: 'rail-cat-tele-minnes-43', name: 'Minnes H43', lengths: [300, 350, 400, 450, 500, 550, 600, 700], holes: teleHoles, p: TELE(43) },
  { id: 'rail-cat-tele-hettich-ka5632', name: 'Hettich KA 5632', lengths: STEP50_700, holes: kaHoles, p: TELE(46, 12.7, 2, kaBoxHoles) },
  ...CATALOG_METAL,
];
/** Bilinen ray markaları (adın başından tanınır): seçim listesi bunlarla gruplanır. Kullanıcının kendi rayları "My rails" altında. */
export const RAIL_BRANDS = ['Samet', 'Blum', 'Hettich', 'Häfele', 'Grass', 'Yeniler', 'DTC', 'Array', 'Canex', 'Minnes'];
const foldTr = (t: string) => t.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
/** Rayın markası ve marka adı çıkarılmış adı ("Blum TANDEM 560F — full" → Blum · "TANDEM 560F — full"). Marka yoksa null. */
export function railBrandOf(name: string): { brand: string | null; model: string } {
  const n = name.trim(), f = foldTr(n);
  for (const b of RAIL_BRANDS) {
    const k = foldTr(b);
    if (f === k || f.startsWith(`${k} `)) return { brand: b, model: n.slice(b.length).trim() || n };
  }
  return { brand: null, model: n };
}
/** Arama için katlanmış metin (Türkçe harfler, aksanlar, büyük-küçük harf farkı yok). */
export const searchFold = foldTr;
/** Hazır rayın kaydı: ahşap kasa varsayılanları + katalog ölçüleri; delikler boy başına verilip aile deliklerine çevrilir. İz deliği Ø3 × 2. */
export function catalogRail(c: (typeof CATALOG_RAILS)[number], createdAt = Date.now()): DrawerRail {
  if ('metal' in c.p) return catalogMetalRail(c as typeof c & { p: MetalPart }, createdAt);
  const lens = [...c.lengths].sort((a, b) => a - b), { tele, box, ...p } = c.p as CatalogPart & Partial<TelePart>, type: DrawerRailType = tele ? 'telescopic' : 'wood';
  const sizes = lens.map(length => ({ id: genId('rs'), length, holes: c.holes(length).map(q => ({ z: r1(q - p.setback) })) }));
  return normalizeRail({
    ...DRAWER_RAIL_DEFAULTS[type], ...p, id: c.id, name: c.name, type, holeD: 3, holeDepth: 2, panelT: CATALOG_PANEL_T, createdAt,
    sizes: sizes as unknown as RailSize[], holes: undefined as unknown as RailHole[],
    ...(tele && box ? { boxHoleD: 3, boxHoleDepth: 2, boxHoles: holesFromSizes(lens.map(length => ({ length, holes: box(length).map(q => ({ z: r1(q - p.setback) })) }))) } : {}),
  });
}
/** Metal yanaklı hazır ray: aile ölçüleri + yükseklik seçeneği. Kasa boyu: arka tabanın arkasındaysa taban boyu + arka kalınlığı, üstündeyse taban boyu. */
function catalogMetalRail(c: { id: string; name: string; lengths: number[]; holes: (nl: number) => number[]; p: MetalPart }, createdAt: number): DrawerRail {
  // Levha 18 mm (taban + arka). Yanak 16 kabul ediyorsa taban kenarları inceltilir (`fitT`); 16 / 18 seçenekli ailelerde (Samet) inceltme yok.
  const { fam, sideH, backH, front, gal, inner } = c.p, { len, fx, fit, ...f } = fam, d = DRAWER_RAIL_DEFAULTS.metal, T = 18;
  const sizes = [...c.lengths].sort((a, b) => a - b).map(length => ({ id: genId('rs'), length, holes: c.holes(length).map(q => ({ z: r1(q - d.setback) })) }));
  return normalizeRail({
    ...d, ...f, id: c.id, name: c.name, type: 'metal', holeD: 3, holeDepth: 2, panelT: T, bottomT: T, fitT: fit ?? 16, inner: inner ?? 'none', innerH: sideH, createdAt,
    boxShorter: f.backJoin === 'behind' ? len - T : len, bottomShorter: 0, sideH, backH,
    frontHoles: front.map((y, i) => ({ id: `fh${i + 1}`, x: fx, y })), galleries: gal.map((y, i) => ({ id: `gl${i + 1}`, y })), galleryX: fx,
    sizes: sizes as unknown as RailSize[], holes: undefined as unknown as RailHole[],
  });
}
/** Katalog verisinin sürümü: artınca kütüphanedeki DOKUNULMAMIŞ (hiç kaydedilmemiş: `updatedAt` yok) hazır raylar yenisiyle değişir. */
const CATALOG_KEY = 'yago.drawerRails.catalog', CATALOG_V = 8;
/** Hazır rayları kütüphaneye ekler (daha önce eklenmemiş olanlar — kullanıcının sildiği geri gelmez) ve sürüm artmışsa dokunulmamışları yeniler.
 *  Kütüphane yüklenince çağrılır. */
export async function seedCatalogRails(): Promise<void> {
  let seen: { v: number; ids: string[] } = { v: 0, ids: [] };
  try {
    const raw = JSON.parse(localStorage.getItem(CATALOG_KEY) ?? 'null') as unknown;
    seen = Array.isArray(raw) ? { v: 1, ids: raw as string[] } : raw && typeof raw === 'object' ? (raw as typeof seen) : seen;
  } catch { /* ilk kez */ }
  // ÖRNEK RAYLAR KALKAR ("Sample rail", "Sample rail 2" …): kütüphanede yalnız marka rayları + kullanıcının kendi rayları kalır. Kimlikleri
  // saklanır; o rayla yerleşmiş çekmeceler silinmez, yerine geçen marka rayına geçer (adoptMovedRails).
  const all = useAppStore.getState().drawerRails, samples = all.filter(isSampleRail), renewed: string[] = [];
  let renamed = false;   // yalnız ad değişti: kayıt yazılır, çekmeceler yeniden çözülmez
  const list = samples.length ? all.filter(r => !isSampleRail(r)) : all;
  if (samples.length) {
    const moved = movedRails(); for (const r of samples) moved[r.id] = SAMPLE_RAIL_HEIR;
    try { localStorage.setItem(RAIL_MOVED_KEY, JSON.stringify(moved)); } catch { /* yok */ }
    _movedRails = moved;
  }
  let next = list.map(r => {
    // eski uzun ad → kısa ad (iç çekmece kopyası "… · inner drawer" de)
    const base = r.id.replace(/-in$/, ''), oldName = RAIL_OLD_NAMES[base], short = CATALOG_RAILS.find(x => x.id === base)?.name;
    if (oldName && short && (r.name === oldName || r.name === `${oldName} · inner drawer`)) { renamed = true; r = { ...r, name: r.name.replace(oldName, short) }; }
    const c = seen.v < CATALOG_V && !r.updatedAt ? CATALOG_RAILS.find(x => x.id === r.id) : undefined;
    if (!c) {
      // DÜZENLENMİŞ hazır gizli ray düzenlemesini korur; yalnız eski (yanlış okunmuş) kısa kanat boyu gerçek boyuna çıkar (v7).
      if (seen.v < 7 && r.type === 'wood' && r.id.startsWith('rail-cat-') && RAIL_CONCEALED_H_OLD.includes(r.railH)) { renewed.push(r.id); return { ...r, railH: RAIL_CONCEALED_H }; }
      return r;
    }
    renewed.push(r.id);
    return r.isDefault ? { ...catalogRail(c, r.createdAt), isDefault: true } : catalogRail(c, r.createdAt);
  });
  // v8: metal yanak kızağa oturtuldu (yükleme zaten normalize eder) — o raylarla yerleşmiş çekmeceler yeni yükseklikle çözülsün, kayıt yazılsın
  if (seen.v < 8) for (const r of next) if (r.type === 'metal' && !renewed.includes(r.id)) renewed.push(r.id);
  const add = CATALOG_RAILS.filter(c => !seen.ids.includes(c.id) && !next.some(r => r.id === c.id));
  next = [...next, ...add.map(c => catalogRail(c))];
  try { localStorage.setItem(CATALOG_KEY, JSON.stringify({ v: CATALOG_V, ids: [...new Set([...seen.ids, ...CATALOG_RAILS.map(c => c.id)])] })); } catch { /* yok */ }
  if (!add.length && !renewed.length && !samples.length && !renamed) { adoptMovedRails(); return; }
  await saveDrawerRails(next);
  adoptMovedRails();
  if (renewed.length) refreshDrawerHosts(u => renewed.includes(u.railId));   // yerleşmiş çekmeceler yeni ölçülerle çözülür
}
/** Kendiliğinden eklenmiş eski örnek ray (adıyla tanınır; katalog rayı değil). Kullanıcı adını değiştirdiyse kendi rayıdır, kalır. */
const isSampleRail = (r: DrawerRail): boolean => /^Sample rail( \d+)?$/.test(r.name.trim()) && !r.id.startsWith('rail-cat-');
/** Kaldırılan örnek rayın yerine geçen marka rayı (aynı tür: ahşap kasa, gizli ray, tam açılım). */
const SAMPLE_RAIL_HEIR = 'rail-cat-samet-full', RAIL_MOVED_KEY = 'yago.drawerRails.moved';
let _movedRails: Record<string, string> | null = null;
function movedRails(): Record<string, string> {
  if (_movedRails) return _movedRails;
  let m: Record<string, string> = {};
  try { const raw = JSON.parse(localStorage.getItem(RAIL_MOVED_KEY) ?? '{}') as unknown; if (raw && typeof raw === 'object') m = raw as Record<string, string>; } catch { /* yok */ }
  return (_movedRails = m);
}
/** Kaldırılmış örnek rayla yerleşmiş çekmeceler yerine geçen marka rayına alınır (o da silinmişse ilk ahşap-kasa rayı) ve yeni ölçüyle
 *  yeniden çözülür. Proje sonradan açılsa da çalışsın diye çekmece eşitlemesi de çağırır. true = çekmece değişti. */
export function adoptMovedRails(): boolean {
  const st = useAppStore.getState(), moved = movedRails();
  if (!st.drawerUnits.length || !st.drawerRails.length || !Object.keys(moved).length) return false;
  const ids = new Set(st.drawerRails.map(r => r.id)), changed = new Set<string>();
  const heirOf = (id: string) => (ids.has(moved[id]) ? moved[id] : st.drawerRails.find(r => railBoxType(r.type) === 'wood')?.id);
  const units = st.drawerUnits.map(u => {
    if (ids.has(u.railId) || !(u.railId in moved)) return u;
    const to = heirOf(u.railId); if (!to) return u;
    changed.add(u.id);
    return { ...u, railId: to };
  });
  if (!changed.size) return false;
  st.setDrawerUnits(units);
  console.log(`[YAGO][ÇEKMECE] örnek ray kaldırıldı: ${changed.size} çekmece marka rayına alındı`);
  refreshDrawerHosts(u => changed.has(u.id));
  return true;
}
export const railSummary = (r: DrawerRail): string => {
  const ls = r.sizes.map(s => s.length);
  return `${ls.length ? (ls.length > 1 ? `${Math.min(...ls)}–${Math.max(...ls)} mm · ${ls.length} lengths` : `${ls[0]} mm`) : 'no length yet'} · ${r.holes.length} hole${r.holes.length === 1 ? '' : 's'}`;
};

// ───────── TEMSİLİ RAY PROFİLİ: ray hep tipin GERÇEĞE YAKIN kesitiyle çizilir (model yüklenmez) ─────────
/* Kesit ray çerçevesinin x–y düzlemindedir: x = yan panelin iç yüzünden boşluğa, y = rayın SIFIRINDAN (demirin EN ALTI) yukarı.
   Dik kanat rayın kendi ölçüsüdür (`railH` = yan paneldeki metal, vida hattı `screwY` onun üstünde). TAŞIYICI (G profil + kızak) ise kasayı
   TABANINDAN taşır: ahşapta üstü kasa tabanının altına DAYANIR (`lift` + taban kanalı) — arada boşluk görünmez, kasa havada durmaz.
   YATAYDA taşıyıcı kasa yanının iç yüzünü izler (yan boşluk + panel kalınlığı).
     AHŞAP KASA (gizli / alttan ray): yan panele vidalanan dik kanat → kasa yanının ALTINDAN geçen yatay kol → tabanın altında duran taşıyıcı
       (dış "G" profil + içindeki kızak).
     METAL YANAKLI: yan paneldeki dik kanat + altta taşıyıcı; çift cidarlı (içi boş) metal yanak ve tabanı taşıyan dil KASAYLA birlikte oynar.
   Aynı kesit üç yerde kullanılır: düzenleyicinin 3B sahnesi (derinlikte uzatılır), tip kartlarındaki küçük resim, ana sahnedeki ray. */
export type RailPt = [number, number];
export interface RailSectionPart {
  key: string; tone: 'member' | 'slide' | 'side'; outer: RailPt[]; hole?: RailPt[]; /** koyu çizilen ayrıntı (yanağın üst kapağı, alt eteği) */ dark?: boolean;
  /** kasa boyunca uzatılırken önden / arkadan kısaltma (mm): ucu başka bir parçanın (başlık, dikme, uç kapağı) İÇİNDE biter */ inset?: [number, number];
  /** yalnız ÖN UÇTA bu kadar mm uzatılır (yanağın ön uç kapağı) */ only?: number;
}
/** Yanak tonundaki kesit parçasının derinlikteki aralığı [arka, ön] — kasanın arkası `zB`, önü `zF` (ray çerçevesi). */
export const railPartSpan = (p: Pick<RailSectionPart, 'inset' | 'only'>, zB: number, zF: number): [number, number] =>
  (p.only != null ? [zF - p.only, zF] : [zB + (p.inset?.[1] ?? 0), zF - (p.inset?.[0] ?? 0)]);
/** Rayın sacı · metal tipte taşıyıcının yüksekliği (rayın altından) · metal yanağın tabanın altından yüksekliği (temsili). */
export const RAIL_SHEET = 1.6, RAIL_CARRIER_H = RAIL_CARRIER_H_, RAIL_METAL_SIDE_H = 84;
/** Kalınlıklı çizgi → çokgen (gönyeli köşe). Açık çizgi tek çokgen; kapalı çizgi dış çevre + iç boşluk (içi boş profil). */
function strokePoly(pts: RailPt[], t: number, closed = false): { outer: RailPt[]; hole?: RailPt[] } {
  const n = pts.length, h = t / 2;
  const nrm = (u: RailPt, v: RailPt): RailPt => { const dx = v[0] - u[0], dy = v[1] - u[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; };
  const off = (sg: 1 | -1): RailPt[] => pts.map((p, i): RailPt => {
    const a = closed ? pts[(i - 1 + n) % n] : pts[i - 1], b = closed ? pts[(i + 1) % n] : pts[i + 1];
    const n0 = a ? nrm(a, p) : null, n1 = b ? nrm(p, b) : null;
    if (n0 && n1) {
      const mx = n0[0] + n1[0], my = n0[1] + n1[1], ml = Math.hypot(mx, my) || 1, ux = mx / ml, uy = my / ml, k = h / Math.max(0.3, ux * n1[0] + uy * n1[1]);
      return [p[0] + sg * ux * k, p[1] + sg * uy * k];
    }
    const m = (n0 ?? n1)!;
    return [p[0] + sg * m[0] * h, p[1] + sg * m[1] * h];
  });
  if (!closed) return { outer: [...off(1), ...off(-1).reverse()] };
  let area = 0;
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  return area > 0 ? { outer: off(-1), hole: off(1) } : { outer: off(1), hole: off(-1) };   // saat yönünün tersi çizgide sol taraf içtir
}
type RailShape = Pick<DrawerRail, 'type' | 'railH' | 'lift' | 'grooveStart' | 'sideGap' | 'panelT' | 'bottomT' | 'bottomGap'>
  & Partial<Pick<DrawerRail, 'sideH' | 'sideDrop' | 'galleries' | 'galleryX' | 'galleryD' | 'setback' | 'boxShorter' | 'inner'>>;
/** Taşıyıcının üstü (rayın altından). Ahşap: kasa tabanının altı (`lift` + taban kanalı) — kızak tabana dayanır. Metal: sabit (dil yanağın altında). */
export const railCarrierTop = (rail: Pick<DrawerRail, 'type' | 'lift' | 'grooveStart' | 'railH'>): number =>
  rail.type === 'metal' ? RAIL_CARRIER_H : rail.type === 'telescopic' ? rail.railH : Math.max(10, rail.lift + rail.grooveStart);
/** Taşıyıcının yatay yeri (x0 … x1): ahşapta kasa yanının iç yüzünün dibinde, metalde yan panelin yanında. */
export function railCarrierX(rail: Pick<DrawerRail, 'type' | 'sideGap' | 'panelT' | 'bottomGap'>): [number, number] {
  if (rail.type === 'metal') { const x0 = 6; return [x0, Math.max(x0 + 12, Math.min(Math.max(24, rail.bottomGap) - 6, 30))]; }
  if (rail.type === 'telescopic') return [0, rail.sideGap];
  const x0 = rail.sideGap + rail.panelT + 1.2;
  return [x0, x0 + 21];
}
export function railSection(rail: RailShape): RailSectionPart[] {
  if (rail.type === 'telescopic') {
    // TELESKOPİK: yan boşluğun içinde üç iç içe "C" profil — dış ray dolabın yanında (sırtı yan panelde), orta ray bilyalarla arada, iç ray kasa
    // yanına vidalı (sırtı kasada). Kesit temsili: yükseklik `railH`, kalınlık yan boşluk (12.7 mm'lik profil 13'lük boşlukta).
    const G = Math.max(6, rail.sideGap), H = Math.max(10, rail.railH), w = G, xb = 0, lip = Math.min(3.4, H * 0.1);
    return [
      { key: 'member', tone: 'member', ...strokePoly([[xb + w * 0.6, H - 0.6 - lip], [xb + w * 0.6, H - 0.6], [xb + 0.6, H - 0.6], [xb + 0.6, 0.6], [xb + w * 0.6, 0.6], [xb + w * 0.6, 0.6 + lip]], 1.2) },
      { key: 'slide', tone: 'slide', ...strokePoly([[xb + w * 0.3, H * 0.82], [xb + w * 0.74, H * 0.82], [xb + w * 0.74, H * 0.18], [xb + w * 0.3, H * 0.18]], 1.1) },
      { key: 'inner', tone: 'member', ...strokePoly([[xb + w * 0.5, H * 0.68], [G - 0.55, H * 0.68], [G - 0.55, H * 0.32], [xb + w * 0.5, H * 0.32]], 1.1) },
    ];
  }
  const t = RAIL_SHEET, c = t / 2, top = railCarrierTop(rail), [x0, x1] = railCarrierX(rail), H = Math.max(RAIL_CARRIER_H + 4, rail.railH);
  // RAY: dik kanat sıfırdan `railH`'ye, yatay kol sıfırın hemen üstünde (kasa yanının altından geçer), taşıyıcı tabanın altına kadar.
  // Kanadın üst kenarı içe KIVRIKTIR (sac profilin sertlik kıvrımı): kasa yanına / metal yanağa değmeyecek kadar (yer yoksa düz biter).
  const room = (rail.type === 'metal' ? metalSideX(rail).xo : rail.sideGap) - t - 0.5, lip = Math.min(3, room);
  const web: RailPt[] = lip >= 1 ? [[c + lip, H - c], [c, H - c]] : [[c, H]];
  const parts: RailSectionPart[] = [
    { key: 'member', tone: 'member', ...strokePoly([...web, [c, c], [x1 - c, c], [x1 - c, top - c], [x0 + c, top - c], [x0 + c, t + (top - t) * 0.46]], t) },
    { key: 'slide', tone: 'slide', ...strokePoly([[x0 + 4.4, top - 4.2], [x1 - 4.6, top - 4.2], [x1 - 4.6, t + 2.2], [x0 + 4.4, t + 2.2]], 1.4) },
  ];
  if (rail.type !== 'metal') return [...parts, { key: 'tab', tone: 'slide', outer: [[x1, t + 2.6], [x1 + 2.2, t + 2.6], [x1 + 2.2, t + 7], [x1, t + 7]] }];
  // METAL YANAK (kasayla oynar): alt kenarı tabanın altında, iç cidarı tabanın kenarına iner; tabanı taşıyan dil tabanın altına girer.
  // Yanağın alt kenarı tabanın altından `sideDrop` aşağıda (taban yanağın İÇİNE oturur), yüksekliği `sideH` — rayın kendi ölçüsü.
  const { bG, xi, xo, slim } = metalSideX(rail), drop = rail.sideDrop ?? 0, side0 = rail.lift - drop, yb = side0, sTop = side0 + (rail.sideH ?? RAIL_METAL_SIDE_H);
  const kink = Math.max(yb + 6, Math.min(sTop - 10, rail.lift + rail.bottomT + 30));
  // dar yanak (ince cidarlı sistemler) düz kutu; geniş yanak üstte daralır (iç cidar tabana doğru açılır)
  const sidePts: RailPt[] = slim ? [[xo, yb], [xo, sTop], [xi, sTop], [xi, yb]] : [[xo, yb], [xo, sTop], [xo + 11, sTop], [xi, kink], [xi, yb]];
  // kapağa bağlanan çekmecede yanağın ön ucu UÇ KAPAĞIYLA kapanır: boyunca uzanan parçalar kapağın 0.6 mm içinde biter (yüzler çakışmasın)
  const capOn = (rail.inner ?? 'none') === 'none', inset: [number, number] = [capOn ? 0.6 : 0, 0], capW = slim ? xi - xo : 11;
  const out: RailSectionPart[] = [...parts,
    { key: 'side', tone: 'side', inset, ...strokePoly(sidePts, 1.3, true) },
    { key: 'ledge', tone: 'side', inset, ...strokePoly([[xi, rail.lift - 0.75], [bG + 11, rail.lift - 0.75]], 1.5) },
    // Yanağın ÜST KAPAĞI (dış cidarın üstünü saran dolu şerit) ve ALT ETEĞİ: çift cidarlı profil dolu görünsün (örnek ray çizimindeki gibi).
    { key: 'side-cap', tone: 'side', dark: true, inset, outer: [[xo - 0.9, sTop - 3.4], [xo + capW + 0.9, sTop - 3.4], [xo + capW + 0.9, sTop + 0.9], [xo - 0.9, sTop + 0.9]] },
    { key: 'side-skirt', tone: 'side', dark: true, inset, outer: [[xo - 0.9, yb - 0.9], [xi + 0.9, yb - 0.9], [xi + 0.9, yb + 2.2], [xo - 0.9, yb + 2.2]] },
  ];
  // ÖN UÇ KAPAĞI: yanağın kesitini dolu kapatan 4 mm'lik parça (kapağa dayanır; üstünden taşan ayrı bir blok yok).
  if (capOn) out.push({ key: 'side-end', tone: 'side', dark: true, only: 4, outer: strokePoly(sidePts, 3.1, true).outer });
  // BORDÜR (reling): yanağın üstünde, ön başlıktan arka dikmeye uzanan DİKDÖRTGEN kesit boru (içi boş) — iki ucu başlığın / dikmenin içinde biter.
  const [hw, hh] = railGalleryHalf(rail);
  for (const g of rail.galleries ?? []) {
    const cx = rail.galleryX ?? 15.5, cy = side0 + g.y;
    out.push({ key: `gallery-${g.id}`, tone: 'side', inset: [capOn ? 1 : 0, 1], ...strokePoly([[cx - hw, cy - hh], [cx + hw, cy - hh], [cx + hw, cy + hh], [cx - hw, cy + hh]], 1.4, true) });
  }
  return out;
}
/** Kesit parçası → derinlikte uzatılmış katı: ray çerçevesinde z ∈ [−length, zFront] (zFront < 0 = önden kesilmiş: kesit görünüşü). */
export function railPartGeometry(part: Pick<RailSectionPart, 'outer' | 'hole'>, length: number, zFront = 0): THREE.BufferGeometry {
  const sh = new THREE.Shape(part.outer.map(p => new THREE.Vector2(p[0], p[1])));
  if (part.hole) sh.holes.push(new THREE.Path(part.hole.map(p => new THREE.Vector2(p[0], p[1]))));
  const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.5, length + zFront), bevelEnabled: false, steps: 1 });
  g.translate(0, 0, -length);
  return g;
}
/** `geo` = hepsi tek ağ (hayalet / önizleme); `tones` = malzemesine göre ayrı ağlar: profil (galvaniz) · kızak · metal yanak · tutucu / ön parça. */
export type RailTone = 'member' | 'slide' | 'side' | 'extra';
export type RailGeo = { geo: THREE.BufferGeometry; box: CavityBox; tones: Record<RailTone, THREE.BufferGeometry | null> };
const _railGeo = new Map<string, RailGeo>();
/** Rayın ağı (ana sahne): dik kanat + taşıyıcı + kızak tek ağ. METAL YANAKLI rayda temsili YANAK ve BORDÜR çubukları da eklenir: kapağın iç
 *  yüzünden kasanın arkasına kadar (ray çerçevesinde z ∈ [setback − kasa boyu, setback]). `box` yalnız rayın kendisinin kutusudur. */
export function railProfileNow(rail: RailShape, length: number, full?: DrawerRail, lw?: number): RailGeo {
  const metal = rail.type === 'metal', sb = rail.setback ?? 0, d = Math.max(20, length - (rail.boxShorter ?? 0));
  const extras = full ? railExtras(full, length, lw).filter(e => e.kind !== 'peg') : [];   // pimler kapağın içindedir: ağa girmez
  const key = [rail.type, rail.railH, railCarrierTop(rail), rail.sideGap, rail.panelT, rail.bottomGap, length,
    ...(metal ? [rail.lift, rail.bottomT, rail.sideH ?? 0, rail.sideDrop ?? 0, rail.galleryX ?? 0, rail.galleryD ?? 0, (rail.galleries ?? []).map(g => g.y).join('/'), sb, d, rail.inner ?? ''] : []),
    extras.map(e => [...e.min, ...e.max].map(r1).join(',')).join(';')]
    .map(v => (typeof v === 'number' ? r1(v) : v)).join('|');
  let hit = _railGeo.get(key);
  if (!hit) {
    if (_railGeo.size > 48) { const k = _railGeo.keys().next().value as string; const old = _railGeo.get(k); old?.geo.dispose(); Object.values(old?.tones ?? {}).forEach(g => g?.dispose()); _railGeo.delete(k); }
    const section = railSection(rail), flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
    const of = (tone: RailSectionPart['tone']) => section.filter(p => p.tone === tone && tone !== 'side').map(p => flat(railPartGeometry(p, length)));
    const member = of('member'), slide = of('slide');
    const join = (l: THREE.BufferGeometry[]) => (l.length ? mergeGeometries(l, false) ?? l[0] : null);
    const own = join([...member, ...slide])!;
    own.computeBoundingBox(); const b = own.boundingBox!, box: CavityBox = { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] };
    const side = metal ? section.filter(p => p.tone === 'side').map(p => { const [z0, z1] = railPartSpan(p, sb - d, sb); return flat(railPartGeometry(p, -z0, z1)); }) : [];
    // tutucu / ön parça kutuları (indekssiz: öbür ağlarla birleşsin)
    const extra = extras.map(e => {
      const sx = Math.max(0.5, e.max[0] - e.min[0]), sy = Math.max(0.5, e.max[1] - e.min[1]), sz = Math.max(0.5, e.max[2] - e.min[2]);
      return new THREE.BoxGeometry(sx, sy, sz).translate((e.min[0] + e.max[0]) / 2, (e.min[1] + e.max[1]) / 2, (e.min[2] + e.max[2]) / 2).toNonIndexed();
    });
    const tones: RailGeo['tones'] = { member: join(member), slide: join(slide), side: join(side), extra: join(extra) };
    const geo = join([own, ...side, ...extra])!;
    for (const g of [...member, ...slide, ...side, ...extra, own]) if (g !== geo && !Object.values(tones).includes(g)) g.dispose();
    hit = { geo, box, tones };
    _railGeo.set(key, hit);
  }
  return hit;
}

// ═════════════════════════════════════════════════ 7. DOLABA YERLEŞTİRME (çekmece kapağının arkasına ray + kasa) ═════════════════════════════════════════════════
/* Çekmece = bir ÇEKMECE KAPAĞI (kapak ağacında tipi 'drawer' olan yaprak) + ray ailesi + kasa. Yer ve ölçü DOLAPTAN ÇÖZÜLÜR:
     yan sınırlar  = kapağın arkasındaki boşluğu iki yandan kapatan panellerin iç yüzleri (rayın sıfır noktası tam bu yüzlerde),
     arka sınır    = boşluğun gerisindeki ilk panel (arkalık / arka panel),
     ray boyu      = istenen en uzun boydan başlanır; ray + güvenlik boşluğu sığmıyorsa bir alt boya inilir,
     kasa          = ahşap: iç ölçü − 2 × yan boşluk · ray − kısalık;  metal: taban ve arka ayrı yan boşlukla, taban arkadan kısaltılabilir.
   Kasa, kütüphanedeki kasanın dökümünden AYRI BİR GÖVDE olarak kurulur (elle verilen adımlar, çizimler, roller aynen gelir) ve dolabı izler;
   ray delikleri dolabın panellerine son geçişte kesici olarak verilir (ayak delikleri gibi — sıralamaya / damgaya dokunmaz). */
export interface DrawerFrontInfo {
  key: string; groupId: string; leafId: string; vfId: string; panelId: string; box: CavityBox; axis: 0 | 1 | 2; side: 1 | -1; unit: DrawerUnit | null; label: string;
  /** kapak grubundaki üye sırası (1'den; önizlemedeki 8.1, 8.2 …'nin ikinci sayısı) */ num: number;
  /** GİZLİ ÇEKMECE YUVASI: aynı kapağın arkasındaki ikinci (kapağa bağlı olmayan) çekmece — `leafId` = kapağın yaprağı + INNER_TAG. */ inner?: boolean;
}
/* ───────── GİZLİ (KİLER) ÇEKMECE — çekmecenin İÇİNDE (Goker, 13 Ara 2026) ─────────
   Bir çekmece kapağına normal ray bağlanır; aynı kapağın arkasına, kapakla ana çekmecenin üstünde kalan boşluğa KAPAĞA BAĞLI OLMAYAN ikinci bir
   çekmece (gizli / kiler çekmecesi) yerleşebilir. Model: "sözde yaprak" — kimliği `yaprak~in`; ayarı (DrawerPlan) ve yerleşmiş birimi (DrawerUnit)
   sıradan çekmece gibidir, `drawerFrontsOf` onu ayarı / birimi OLDUĞU SÜRECE aynı kapağın ikinci önü olarak döndürür. Çözümde kapağın iç
   yüzünden geride başlar (gizli rayda `innerBack`, öteki raylarda INNER_SLOT_BACK), kapağa delik açmaz, ana çekmeceyle üst üste binemez. */
export const INNER_TAG = '~in';
export const isInnerLeaf = (leafId: string): boolean => leafId.endsWith(INNER_TAG);
export const hostLeafOf = (leafId: string): string => (isInnerLeaf(leafId) ? leafId.slice(0, -INNER_TAG.length) : leafId);
export const innerLeafOf = (leafId: string): string => hostLeafOf(leafId) + INNER_TAG;
const INNER_SLOT_BACK = 22, INNER_SLOT_CLEAR = 8;
/** Gizli çekmecede İLK gelen ray: rayın kendi eşi (`innerRailId`) → aynı ailenin "inner drawer" rayı (katalog `…-in`) → metal yanakta
 *  kütüphanedeki ilk gizli ray → rayın kendisi (ahşap / teleskopik: kasa kiler tipi seçilir). */
export function innerRailFor(rail: DrawerRail | null | undefined, st = useAppStore.getState()): DrawerRail | null {
  if (!rail) return st.drawerRails.find(r => railIsInner(r)) ?? st.drawerRails[0] ?? null;
  const own = rail.innerRailId ? st.drawerRails.find(r => r.id === rail.innerRailId) : undefined;
  if (own) return own;
  if (railIsInner(rail)) return rail;
  return st.drawerRails.find(r => r.id === `${rail.id}-in`) ?? (rail.type === 'metal' ? st.drawerRails.find(r => railIsInner(r)) : undefined) ?? rail;
}
export const drawerFrontKey = (groupId: string, leafId: string): string => `${groupId}:${leafId}`;
/** Gövdenin çekmece kapakları (tipi Drawer olan kapak yaprakları), yukarıdan aşağı. Kutular gövde-yerel. */
export function drawerFrontsOf(shapeId: string, st = useAppStore.getState()): DrawerFrontInfo[] {
  const parent = shapeById(shapeId, st.shapes); if (!parent) return [];
  const out: DrawerFrontInfo[] = [];
  for (const g of st.doorGroups) {
    if (g.shapeId !== shapeId) continue;
    let i = 0;
    for (const leaf of doorLeaves(g.tree)) {
      const n = doorLeafMembers(leaf.type), vfId = n ? g.memberVfIds[i] : undefined, num = i + 1;
      i += n;
      if (leaf.type !== 'drawer' || !vfId) continue;
      const panel = panelOfVf(vfId, st.shapes), box = panel ? panelLocalBox(panel, parent) : null;
      if (!panel || !box) continue;
      const real: DrawerFrontInfo = {
        key: drawerFrontKey(g.id, leaf.id), groupId: g.id, leafId: leaf.id, vfId, panelId: panel.id, box, axis: g.axis, side: g.side,
        unit: st.drawerUnits.find(u => u.doorGroupId === g.id && u.leafId === leaf.id) ?? null, label: '', num,
      };
      out.push(real);
      // Gizli çekmece yuvası: yerleşmiş birimi ya da paneldeki bekleyen ayarı varsa aynı kapağın ikinci önü olarak listelenir.
      const inId = leaf.id + INNER_TAG, inUnit = st.drawerUnits.find(u => u.doorGroupId === g.id && u.leafId === inId) ?? null;
      if (inUnit || (st.drawerFit?.groupId === g.id && st.drawerFit.plans[inId])) out.push({ ...real, key: drawerFrontKey(g.id, inId), leafId: inId, unit: inUnit, inner: true });
    }
  }
  out.sort((a, b) => b.box.max[1] - a.box.max[1] || a.box.min[0] - b.box.min[0] || a.box.min[2] - b.box.min[2] || Number(!!a.inner) - Number(!!b.inner));
  let k = 0;
  out.forEach(f => { if (!f.inner) k++; f.label = f.inner ? `Drawer ${k} · inner` : `Drawer ${k}`; });
  return out;
}
/** BLOK: aynı kapak grubunda birbirine KOMŞU duran çekmece kapaklarının tamamı — üst üste de yan yana da (arada yalnız derz / dikme / raf
 *  kalınlığı kadar boşluk). Komşuluk zincirlenir: 2 kolon × 3 sıra tek bloktur. Arada başka tipte kapak varsa blok orada biter. */
export function drawerFrontBlock(fronts: DrawerFrontInfo[], key: string): string[] {
  const f = fronts.find(x => x.key === key); if (!f) return [];
  const u = planeAxes(f.axis).u, GAP = 45;
  const lap = (a: CavityBox, b: CavityBox, i: number) => Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]);
  const near = (a: DrawerFrontInfo, b: DrawerFrontInfo) => { const lu = lap(a.box, b.box, u), ly = lap(a.box, b.box, 1); return (lu > 1 && ly > -GAP) || (ly > 1 && lu > -GAP); };
  const pool = fronts.filter(o => o.groupId === f.groupId && o.axis === f.axis), seen = new Set([f.key]), queue = [f];
  for (let q = queue.shift(); q; q = queue.shift()) for (const o of pool) if (!seen.has(o.key) && near(q, o)) { seen.add(o.key); queue.push(o); }
  return pool.filter(o => seen.has(o.key)).map(o => o.key);
}
/** Son yerleştirmede kullanılan ayar (tarayıcıda saklanır): yeni çekmece bununla başlar — aynı ray / kasa tekrar tekrar seçilmesin. */
const FIT_LAST_KEY = 'yago.drawerFit.last';
function fitLast(): Partial<DrawerPlan> { try { return JSON.parse(localStorage.getItem(FIT_LAST_KEY) || '{}') as Partial<DrawerPlan>; } catch { return {}; } }
/** NORMAL ÇEKMECENİN başlangıç rayı / kasası: ray yıldızlı → son kullanılan → ilk; GİZLİ (kiler) ray ve KİLER kasası hiçbir zaman ilk gelmez
 *  (Goker, 14 Ara 2026: "inner drawers default kiler gizli çekmecesi yerleştiriyor — default çekmece at"). Gizli çekmece rayını innerRailFor'dan alır. */
export function drawerStartPick(st = useAppStore.getState()): { rail: DrawerRail | null; box: DrawerBox | null; last: Partial<DrawerPlan> } {
  const last = fitLast(), normal = (r?: DrawerRail | null) => (r && !railIsInner(r) ? r : null);
  const rail = normal(defaultDrawerRail(st)) ?? normal(st.drawerRails.find(r => r.id === last.railId)) ?? st.drawerRails.find(r => !railIsInner(r)) ?? st.drawerRails[0] ?? null;
  const pool = rail ? st.drawerBoxes.filter(b => b.config.type === railBoxType(rail.type)) : [];
  const box = pool.find(b => b.id === last.boxId && b.config.kind !== 'pantry') ?? pool.find(b => b.config.kind === 'standard') ?? pool.find(b => b.config.kind !== 'pantry') ?? pool[0] ?? null;
  return { rail, box, last };
}
function rememberFit(p: DrawerPlan): void {
  try { localStorage.setItem(FIT_LAST_KEY, JSON.stringify({ railId: p.railId, boxId: p.boxId, maxLength: p.maxLength })); } catch { /* saklanamadı: önemsiz */ }
}
/** Paneldeki kapaklar: yalnız panelin açıldığı kapak grubunun çekmece kapakları; kartın numarası biliniyorsa önizlemedeki adlarla (8.1 …). */
export const fitFrontsOf = (fit: Pick<DrawerFit, 'shapeId' | 'groupId' | 'label'>, st = useAppStore.getState()): DrawerFrontInfo[] =>
  drawerFrontsOf(fit.shapeId, st).filter(f => f.groupId === fit.groupId).map(f => (fit.label ? { ...f, label: `${fit.label}.${f.num}${f.inner ? ' inner' : ''}` } : f));
const planOfUnit = (u: DrawerUnit): DrawerPlan => ({ railId: u.railId, boxId: u.boxId, frontBottom: u.frontBottom, boxHeight: u.boxHeight, maxLength: u.maxLength });
/** Kapağın GEÇERLİ ayarı: bekleyen ayar, yoksa yerleşmiş çekmecenin ayarı, o da yoksa boş (çekmece yok). */
export const fitPlanOf = (fit: Pick<DrawerFit, 'plans'>, f: DrawerFrontInfo): DrawerPlan | null => fit.plans[f.leafId] ?? (f.unit ? planOfUnit(f.unit) : null);
/** Bekleyen ayar yerleşmiş çekmeceden farklı mı (ya da çekmece hiç yok mu) → kurulacak. */
const planDirty = (f: DrawerFrontInfo, p: DrawerPlan, st = useAppStore.getState()): boolean => {
  const u = f.unit; if (!u) return true;
  const h = Math.max(30, p.boxHeight ?? st.drawerBoxes.find(b => b.id === p.boxId)?.size.h ?? u.boxHeight);
  return u.railId !== p.railId || u.boxId !== p.boxId || Math.abs(u.frontBottom - p.frontBottom) > 0.05 || Math.abs(u.boxHeight - h) > 0.05 || u.maxLength !== p.maxLength;
};
/** Paneli aç (çekmece kapağının rozetine ilk tık — `pickDrawerFront` çağırır). Yeni çekmece son kullanılan (yoksa ilk) ray + aynı tipte kasayla başlar. */
function beginDrawerFit(shapeId: string, groupId: string, label?: string): void {
  // Ray: yıldızlı (çekmeceyle gelen) → son kullanılan → ilk; kasa: son kullanılan (aynı tipte) → o tipin standardı — gizli ray / kiler kasası değil.
  const st = useAppStore.getState(), { rail, box, last } = drawerStartPick(st);
  st.setDrawerFit({
    shapeId, groupId, label, picks: [], last: null, plans: {},
    defaults: {
      railId: rail?.id ?? null, boxId: box?.id ?? null, frontBottom: DRAWER_CLEAR, boxHeight: null,
      maxLength: rail && last.maxLength != null && rail.sizes.some(z => z.length === last.maxLength) ? last.maxLength : null,
    },
  });
}
const refOf = (f: DrawerFrontInfo) => ({ groupId: f.groupId, leafId: f.leafId });
const pickedKeys = (fit: Pick<DrawerFit, 'picks'>) => fit.picks.map(p => drawerFrontKey(p.groupId, p.leafId));
/* ───────── RAYIN BAŞLANGICI: panelden KURTARARAK, her çekmecede AYNI BOŞLUK ─────────
   `frontBottom` = rayın altı kapağın alt kenarından ne kadar yukarıda. Her çekmecede rayın altındaki boşluk aynıdır (DRAWER_CLEAR, 4 mm):
   rayın / kasanın geldiği yerde panel varsa (alt çekmecenin altındaki taban, araya giren raf / kayıt) rayın altı o panelin üstünden 4 mm
   yukarıda, panel yoksa (üstteki çekmeceler) kapağın alt kenarından 4 mm yukarıda. Örnek: 18 mm taban kapağın altıyla aynı hizada → en alttaki
   22'den, üsttekiler 4'ten başlar (önce hepsi 22'den başlıyordu; üsttekilerde 18 mm boşa gidiyordu — Goker). Üstte panel varsa (tavan, üst kayıt)
   kasa yüksekliği onun DRAWER_CLEAR altına kadar kısalır; aynı boydaki kapakların kasaları aynı yükseklikte olur (`evenBoxHeights`). Hiçbir yer
   kurtarmıyorsa ilk başlangıçta kalır — çekmece yerleşmez, yan görünüş nedenini yazar. Aynı arama yerleşmeyen çekmeceye DÜZELTME ÖNERİR
   (`drawerFixFor`).
   KULLANICININ A'sı = RAYIN ALTINDAKİ BOŞLUK (Goker): rayın yerleşebileceği EN ALT yerden ölçülür — altında panel varsa o panelin üstü, yoksa
   kapağın alt kenarı (`drawerFloor`). A = frontBottom − taban; 0'ın altı yazılamaz, bu yüzden "ray panele giriyor / kapağın altında" uyarısı
   A'dan doğmaz. Yeni çekmece A = DRAWER_CLEAR ile başlar. */
export const DRAWER_CLEAR = 4;
const BOX_HEADROOM = 15;   // kasanın üstü ile kapağın üst kenarı arasında bırakılan pay (otomatik yükseklikte)
export interface DrawerFix { /** düğmenin yazısı: "A 124 · B 57" */ label: string; frontBottom: number | null; boxHeight: number | null }
const planInput = (f: DrawerFrontInfo, p: DrawerPlan, st: ReturnType<typeof useAppStore.getState>): DrawerSolveInput | null => {
  const shapeId = st.doorGroups.find(g => g.id === f.groupId)?.shapeId; if (!shapeId) return null;
  return { shapeId, groupId: f.groupId, leafId: f.leafId, rail: st.drawerRails.find(r => r.id === p.railId), box: st.drawerBoxes.find(b => b.id === p.boxId),
    frontBottom: p.frontBottom, boxHeight: p.boxHeight, maxLength: p.maxLength };
};
type YSpan = [number, number];
/** Çekmecenin kolonundaki ENGELLER (yükseklik aralıkları): kasanın izine ve iki ray şeridine (plan) düşen paneller. `all` = dolabın panel kutuları. */
function drawerObstacles(s: DrawerSolve, all: CavityBox[]): { boxObs: YSpan[]; railObs: YSpan[] } {
  const bx = s.box; if (!bx) return { boxObs: [], railObs: [] };
  const ax = s.axis, u = s.u, z0 = Math.min(s.zr, s.zr - s.side * s.length), z1 = Math.max(s.zr, s.zr - s.side * s.length), rw = Math.max(2, bx.gap);
  const lap = (b: CavityBox, lo: number, hi: number, i: number) => Math.min(b.max[i], hi) - Math.max(b.min[i], lo) > 1;
  const span = (b: CavityBox): YSpan => [b.min[1], b.max[1]];
  return {
    boxObs: all.filter(b => lap(b, bx.min[u], bx.max[u], u) && lap(b, bx.min[ax], bx.max[ax], ax)).map(span),
    railObs: all.filter(b => lap(b, z0, z1, ax) && (lap(b, s.left, s.left + rw, u) || lap(b, s.right - rw, s.right, u))).map(span),
  };
}
/** RAYIN TABANI = A'nın SIFIRI (başvuru cinsinden, kapağın alt kenarından): rayın yerleşebileceği en alt yer. Kapağın alt yarısındaki en yüksek
 *  engelin üstü — raydan (şeritteki panelin üstü) ya da kasadan (izindeki panelin üstü − lift); engel yoksa 0 (kapağın alt kenarı). Üst yarıdaki
 *  paneller (tavan, üst kayıt) taban değil tavandır. `h` = kasa yüksekliği (teleskopikte rayın yeri ona bağlı). */
/** Önün altından en çok bu kadar AŞAĞIDA kalan panel yine tabandır: içe gömülü önün altındaki kapak boşluğu (raf / taban önün alt kenarının
 *  birkaç mm altında). Daha aşağıdaki panel (ör. üst çekmecede dolabın tabanı) taban sayılmaz. */
const FLOOR_REACH = 10;
function drawerFloor(f: DrawerFrontInfo, rail: DrawerRail, h: number, obs: { boxObs: YSpan[]; railObs: YSpan[] }): number {
  const fmin = f.box.min[1], half = (f.box.max[1] - fmin) / 2, lift = railLift(rail), drop = railDrop(rail, h);
  // TABAN = alttaki panelin üstü — önün alt kenarının ALTINDA da olabilir (Goker, 14 Ara 2026: "kasa kapak boşluğuna göre panelden ilk kurtaran
  // ölçüde gelsin"): eskiden 0'a (önün altına) kırpılıyordu → ray panelden 4 yerine 4 + kapak boşluğu yukarıda duruyordu.
  const near = [...obs.railObs.map(o => o[1] - drop - fmin).filter(v => v + drop < half), ...obs.boxObs.map(o => o[1] - lift - fmin).filter(v => v + lift < half)]
    .filter(v => v >= -FLOOR_REACH);
  return r1(near.length ? Math.max(...near) : 0);
}
/** Çekmecenin tabanı + denenecek başlangıçlar + "şuradan başlanırsa geçerli mi" sınaması. */
function startSearch(f: DrawerFrontInfo, p: DrawerPlan, st: ReturnType<typeof useAppStore.getState>) {
  const inp = planInput(f, p, st), s = inp ? solveDrawer(inp, st) : null, rail = inp?.rail, box = inp?.box, parent = inp ? shapeById(inp.shapeId, st.shapes) : undefined;
  if (!inp || !s?.box || !rail || !box || !parent) return null;
  const obs = drawerObstacles(s, cabinetBoxes(parent, st)), { boxObs, railObs } = obs;
  const fmin = f.box.min[1], fmax = f.box.max[1], want = Math.max(30, p.boxHeight ?? box.size.h);
  // Başvuru (frontBottom) → kasanın altı `lift`, rayın altı `drop` kadar yukarıda (teleskopikte ray kasanın yanında, başvuru kasanın altıdır).
  const lift = railLift(rail), drop = (h: number) => railDrop(rail, h);
  const floor = drawerFloor(f, rail, want, obs);
  /** `fb`'den başlanırsa: geçerli ayar ya da null. `shrink` = kasa yüksekliği kısaltılabilir (üstteki panele / kapağın üstüne göre). */
  const at = (fb: number, shrink: boolean): DrawerPlan | null => {
    const yLo = fmin + fb + lift, railAt = (h: number) => fmin + fb + drop(h);
    const hit = (o: YSpan, lo: number, hi: number) => Math.min(o[1], hi) - Math.max(o[0], lo) > 0.05;
    // alttaki pay: kullanıcı A'yı DRAWER_CLEAR'dan küçük yazdıysa (ray panele daha yakın) o boşluk geçerlidir
    const clr = Math.min(DRAWER_CLEAR, Math.max(0, fb - floor));
    const railHit = (h: number) => railObs.some(o => hit(o, railAt(h) - clr, railAt(h) + rail.railH));
    if (fb < -0.05 || (!shrink && railHit(want)) || boxObs.some(o => hit(o, yLo - clr, yLo + 30))) return null;
    const above = boxObs.filter(o => o[0] >= yLo + 30 - 0.05).map(o => o[0]), ceil = above.length ? Math.min(...above) : Infinity;
    let h: number | null = p.boxHeight;
    if (shrink) {
      const room = Math.min(ceil - DRAWER_CLEAR, fmax - BOX_HEADROOM) - yLo;
      if (want > room + 0.05) { if (room < 30) return null; h = Math.floor(room); }
      if (railHit(h ?? want)) return null;
    } else if (yLo + want > Math.min(ceil, fmax) + 0.5) return null;
    const q: DrawerPlan = { ...p, frontBottom: r1(fb), boxHeight: h };
    return solveDrawer({ ...inp, frontBottom: q.frontBottom, boxHeight: q.boxHeight }, st).ok ? q : null;
  };
  // Denenecek başlangıçlar: standart başlangıç + her engelin hemen üstü (pay ile). Kasa için: kasanın altı engelin üstünde (ray `lift` kadar aşağıda).
  const tops = [...railObs.map(o => o[1] + DRAWER_CLEAR - drop(want)), ...boxObs.map(o => o[1] + DRAWER_CLEAR - lift)].map(y => r1(y - fmin)).filter(v => v < fmax - fmin);
  // İLK BAŞLANGIÇ = tabandan DRAWER_CLEAR yukarıda (taban önün altındaysa da; ray önün altına inmez → en az 0)
  const base = floor < 0 ? Math.max(0, r1(floor + DRAWER_CLEAR)) : DRAWER_CLEAR;
  const starts = [...new Set([base, ...tops.filter(v => v > base)])].sort((a, b) => a - b);
  return { s, rail, box, at, starts, floor };
}
/** Ayarın TABANI (A'nın sıfırı; ray / kasa seçilmemişse 0) ve A'sı (rayın altındaki boşluk). */
const planFloor = (f: DrawerFrontInfo, p: DrawerPlan, st = useAppStore.getState()): number => startSearch(f, p, st)?.floor ?? 0;
/** YENİ ÇEKMECENİN AYARI: rayın altında DRAWER_CLEAR boşlukla, panelden kurtararak (ilk kurtaran yer); kasa yüksekliği kapağa / üstteki panele
 *  sığacak kadar. (Seçili ray boyu bu kapağın arkasına sığmıyorsa çözücü kendiliğinden bir alt boya iner.) */
function newPlanFor(f: DrawerFrontInfo, d: DrawerPlan, st = useAppStore.getState()): DrawerPlan {
  const p: DrawerPlan = { ...d, frontBottom: DRAWER_CLEAR };
  const rail = st.drawerRails.find(r => r.id === p.railId), box = st.drawerBoxes.find(b => b.id === p.boxId);
  if (!rail || !box) return p;
  const search = startSearch(f, p, st), shrink = p.boxHeight == null;
  for (const fb of search?.starts ?? []) { const q = search!.at(fb, shrink); if (q) return q; }
  // Kurtaran yer yok: standart başlangıç, kasa kapağa sığacak kadar (çekmece yerleşmez; yan görünüş nedenini yazar).
  if (p.boxHeight != null) return p;
  const room = f.box.max[1] - f.box.min[1] - planBoxRise(p, rail) - BOX_HEADROOM;
  return { ...p, boxHeight: box.size.h > room ? Math.max(30, Math.floor(room)) : null };
}
/** YERLEŞMEYEN ÇEKMECEYE ÖNERİ — en az değişiklikle ilk kurtaran ayar: (1) yerinde kal, kasayı kısalt · (2) yukarı al · (3) yukarı al + kısalt ·
 *  (4) aşağı al. Öneri yoksa null (ör. kapak çok alçak). */
export function drawerFixFor(f: DrawerFrontInfo, p: DrawerPlan, st = useAppStore.getState()): DrawerFix | null {
  const inp = planInput(f, p, st), s0 = inp ? solveDrawer(inp, st) : null;
  if (!inp || !s0 || s0.ok || !inp.rail) return null;
  const search = startSearch(f, p, st); if (!search) return null;
  const cur = p.frontBottom, up = search.starts.filter(v => v > cur + 0.05), down = search.starts.filter(v => v < cur - 0.05).reverse();
  const tries: Array<[number, boolean]> = [[cur, true], ...up.map((v): [number, boolean] => [v, false]), ...up.map((v): [number, boolean] => [v, true]),
    ...down.map((v): [number, boolean] => [v, false]), ...down.map((v): [number, boolean] => [v, true])];
  for (const [fb, shrink] of tries) {
    const q = search.at(fb, shrink); if (!q) continue;
    const aCh = Math.abs(q.frontBottom - cur) > 0.05, bCh = q.boxHeight !== p.boxHeight;
    if (!aCh && !bCh) continue;
    return {
      label: [aCh ? `A ${fmtMm(r1(q.frontBottom - planFloor(f, q, st)))}` : '', bCh && q.boxHeight != null ? `B ${fmtMm(q.boxHeight)}` : ''].filter(Boolean).join(' · '),
      frontBottom: aCh ? q.frontBottom : null, boxHeight: bCh ? q.boxHeight : null,
    };
  }
  return null;
}
/** Öneriyi uygula: yalnız o çekmece seçilir, önerilen değerler ayarına yazılır (kendiliğinden kurulur). */
export function applyDrawerFix(key: string, fix: DrawerFix): void {
  setFitPicks(key, false);
  editFitPlans(p => ({ ...p, frontBottom: fix.frontBottom ?? p.frontBottom, boxHeight: fix.boxHeight ?? p.boxHeight }));
}
/** AYNI BOYDAKİ KAPAKLARIN KASALARI AYNI YÜKSEKLİKTE (Goker: "tüm çekmeceler aynı yükseklikte olsun" — en üstteki tavan yüzünden kısa
 *  kalıyordu): kapak yüksekliği ±1 mm aynı olan çekmeceler, aralarında SIĞAN en kısa kasa yüksekliğini alır. Otomatik yükseklik (null) önce
 *  kapağa / üstteki panele sığdırılır. `plans` yerinde değişir. */
function evenBoxHeights(fs: DrawerFrontInfo[], plans: Record<string, DrawerPlan>, st = useAppStore.getState()): void {
  const fitted = (f: DrawerFrontInfo): number | null => {
    const p = plans[f.leafId], box = p && st.drawerBoxes.find(b => b.id === p.boxId); if (!p || !box) return null;
    if (p.boxHeight != null) return p.boxHeight;
    return startSearch(f, p, st)?.at(p.frontBottom, true)?.boxHeight ?? box.size.h;
  };
  const rows: { h: number; fs: DrawerFrontInfo[] }[] = [];
  for (const f of fs) {
    const h = f.box.max[1] - f.box.min[1], row = rows.find(r => Math.abs(r.h - h) <= 1);
    if (row) row.fs.push(f); else rows.push({ h, fs: [f] });
  }
  for (const row of rows) {
    if (row.fs.length < 2) continue;
    const hs = row.fs.map(fitted); if (hs.some(h => h == null)) continue;
    const min = Math.min(...(hs as number[]));
    row.fs.forEach((f, i) => {
      const p = plans[f.leafId], full = st.drawerBoxes.find(b => b.id === p.boxId)?.size.h;
      if (Math.abs(hs[i]! - min) > 0.05 || p.boxHeight == null) plans[f.leafId] = { ...p, boxHeight: full != null && Math.abs(full - min) < 0.05 && p.boxHeight == null ? null : min };
    });
  }
}
/** Seçimi yaz: boş kapak seçilince (çekmece eklenecek) başlangıç ayarıyla bekleyen bir ayar doğar; yerleşmiş / bekleyen ayarlara dokunulmaz.
 *  Birlikte doğan yeni çekmecelerin kasaları aynı boydaki kapaklarda aynı yükseklikte. */
function takePicks(fit: DrawerFit, fronts: DrawerFrontInfo[], keys: string[], last: DrawerFit['last']): void {
  const fs = keys.map(k => fronts.find(f => f.key === k)).filter((f): f is DrawerFrontInfo => !!f), plans = { ...fit.plans };
  const fresh = fs.filter(f => !f.unit && !plans[f.leafId]);
  for (const f of fresh) plans[f.leafId] = newPlanFor(f, fit.defaults);
  evenBoxHeights(fresh, plans);
  useAppStore.getState().patchDrawerFit({ picks: fs.map(refOf), last, plans });
}
/** SEÇİM KURALI — tek ve basit:
 *    • panel KAPALIYKEN rozete tık → panel açılır, tıklanan kapağın BLOĞU (üst üste + yan yana komşular) birlikte seçilir;
 *    • panel AÇIKKEN rozete / kapağa / resimdeki çekmeceye tık → YALNIZ o çekmece (Shift / Ctrl: ekle / çıkar);
 *    • hepsi birden → paneldeki "All N" düğmesi (`setFitPicks(null)`).
 *  (Eski "aynı rozete bir daha tık: blok ↔ tek" geçişi kalktı: ne seçildiği belli olmuyordu.) */
export function pickDrawerFront(shapeId: string, groupId: string, leafId: string, additive = false, label?: string): void {
  const st = useAppStore.getState(), cur = st.drawerFit;
  if (cur && cur.groupId !== groupId) st.setDrawerFit(null);
  const key = drawerFrontKey(groupId, leafId);
  if (useAppStore.getState().drawerFit) {
    if (label && cur?.label !== label) st.patchDrawerFit({ label });
    setFitPicks(key, additive);
    return;
  }
  beginDrawerFit(shapeId, groupId, label);
  const fit = useAppStore.getState().drawerFit; if (!fit) return;
  const fronts = fitFrontsOf(fit), f = fronts.find(x => x.key === key); if (!f) return;
  const block = drawerFrontBlock(fronts, key);
  takePicks(fit, fronts, block, { ...refOf(f), single: block.length === 1 });
}
/** PANELDE SEÇİM (resimdeki çekmeceye / numarasına tık): `key` = yalnız o çekmece (Shift / Ctrl: ekle / çıkar) · null = tıklanan kapağın bloğu. */
export function setFitPicks(key: string | null, additive = false): void {
  const st = useAppStore.getState(), fit = st.drawerFit; if (!fit) return;
  const fronts = fitFrontsOf(fit, st), anchorRef = fit.last ?? fit.picks[0];
  const anchor = fronts.find(f => f.key === (key ?? (anchorRef ? drawerFrontKey(anchorRef.groupId, anchorRef.leafId) : ''))) ?? fronts[0]; if (!anchor) return;
  const cur = pickedKeys(fit);
  const keys = !key ? drawerFrontBlock(fronts, anchor.key) : additive ? (cur.includes(key) ? cur.filter(k => k !== key) : [...cur, key]) : [key];
  takePicks(fit, fronts, keys, { ...refOf(anchor), single: keys.length === 1 });
}
/** ÇAPA: üzerinde çalışılan çekmece — hücrelerdeki değerler ve seçili kartlar onun ayarıdır (tıklanan kapak seçiliyse o, değilse ilk seçili). */
export function fitAnchor(fit: DrawerFit, fronts: DrawerFrontInfo[]): DrawerFrontInfo | null {
  const keys = pickedKeys(fit), lastKey = fit.last ? drawerFrontKey(fit.last.groupId, fit.last.leafId) : '';
  return fronts.find(f => f.key === lastKey && keys.includes(f.key)) ?? fronts.find(f => keys.includes(f.key)) ?? null;
}
/** SEÇİLİ ÇEKMECELERİN AYARINI DEĞİŞTİR: her seçili çekmecenin geçerli ayarı `fn`'den geçer ve bekleyen ayar olur (yerleşmiş çekmece kurulum
 *  bitene kadar yerinde durur). Çapanın yeni ayarı sonraki yeni çekmecelerin başlangıcı olur. */
function editFitPlans(fn: (p: DrawerPlan, st: ReturnType<typeof useAppStore.getState>, f: DrawerFrontInfo) => DrawerPlan): void {
  const st = useAppStore.getState(), fit = st.drawerFit; if (!fit) return;
  const fronts = fitFrontsOf(fit, st), keys = pickedKeys(fit), plans = { ...fit.plans };
  for (const f of fronts) if (keys.includes(f.key)) plans[f.leafId] = fn(fitPlanOf(fit, f) ?? { ...fit.defaults }, st, f);
  const a = fitAnchor(fit, fronts);
  st.patchDrawerFit({ plans, defaults: a && plans[a.leafId] ? { ...plans[a.leafId], boxHeight: null } : fit.defaults });
}
/** Kasanın alt kenarı kapağın alt kenarından ne kadar yukarıda (saklanan değer rayın sıfırıdır; kasa rayın `lift`'i kadar üstünde durur). */
export const planBoxRise = (p: Pick<DrawerPlan, 'frontBottom'>, rail: Pick<DrawerRail, 'type' | 'lift'> | null | undefined): number => r1(p.frontBottom + (rail ? railLift(rail) : 0));
/** A girişi = RAYIN ALTINDAKİ BOŞLUK: her seçili çekmeceye KENDİ tabanından uygulanır (altında panel olan panelin üstünden, olmayan kapağın alt
 *  kenarından). 0'ın altı yazılamaz — taban rayın yerleşebileceği en alt yerdir. */
export function setFitBoxRise(v: number): void {
  if (!Number.isFinite(v)) return;
  const gap = Math.max(0, v);
  editFitPlans((p, st, f) => ({ ...p, frontBottom: r1(planFloor(f, p, st) + gap) }));
}
export function setFitBoxHeight(v: number): void {
  // Metal yanaklı rayda yükseklik rayın ölçüsüdür: o çekmecelere yazılmaz.
  if (Number.isFinite(v) && v >= 30) editFitPlans((p, st) => (railFixedBoxH(st.drawerRails.find(r => r.id === p.railId)) != null ? p : { ...p, boxHeight: r1(v) }));
}
export function setFitMaxLength(v: number | null): void { editFitPlans(p => ({ ...p, maxLength: v })); }
/** GİZLİ ÇEKMECENİN başlangıç ayarı: ray = ana çekmecenin rayının eşi (innerRailFor) · kasa = o rayın türünden (ana çekmecenin kasası uyuyorsa o;
 *  ahşapta varsa kiler kasası) · yeri = ana kasanın üstünden INNER_SLOT_CLEAR yukarıda · yüksekliği kapağın üstüne sığacak kadar. */
function innerPlanFor(host: DrawerFrontInfo, hp: DrawerPlan | null, st = useAppStore.getState()): DrawerPlan | null {
  const hostRail = hp ? st.drawerRails.find(r => r.id === hp.railId) : undefined, rail = innerRailFor(hostRail ?? defaultDrawerRail(st), st);
  if (!rail) return null;
  const type = railBoxType(rail.type), hostBox = hp ? st.drawerBoxes.find(b => b.id === hp.boxId) : undefined, pool = st.drawerBoxes.filter(b => b.config.type === type);
  const box = (type === 'wood' ? pool.find(b => b.config.kind === 'pantry') : undefined) ?? (hostBox?.config.type === type ? hostBox : undefined) ?? pool[0];
  if (!box) return null;
  const hs = hp && hostRail && hostBox ? solveDrawer({ shapeId: st.drawerFit?.shapeId ?? '', groupId: host.groupId, leafId: host.leafId, rail: hostRail, box: hostBox,
    frontBottom: hp.frontBottom, boxHeight: hp.boxHeight, maxLength: hp.maxLength }, st, true) : null;
  // `floorY` = gizli çekmecenin EN ALT noktasının (ray ya da kasa, hangisi aşağıdaysa) duracağı yükseklik: ana kasanın üstü + pay.
  const fixed = railFixedBoxH(rail), own = fixed ?? box.size.h, lift = railLift(rail), low = Math.min(lift, railDrop(rail, own));
  const floorY = hs?.box ? hs.box.max[1] + INNER_SLOT_CLEAR : host.box.min[1] + DRAWER_CLEAR + low;
  const room = host.box.max[1] - 10 - (floorY - low + lift);
  return { railId: rail.id, boxId: box.id, frontBottom: r1(floorY - host.box.min[1] - low), boxHeight: fixed != null || own <= room ? null : Math.max(40, Math.floor(room)), maxLength: hp?.maxLength ?? null };
}
/** Paneldeki "Inner drawer": seçili çekmece kapaklarına gizli çekmece EKLER (bekleyen ayar; Apply kurar) — hepsinde zaten varsa KALDIRIR
 *  (yerleşmiş olan sahneden de kalkar). Eklenenler seçilir: ray / kasa / A / B hemen onlara gider. */
export function toggleFitInner(): void {
  const st = useAppStore.getState(), fit = st.drawerFit; if (!fit) return;
  const fronts = fitFrontsOf(fit, st), keys = pickedKeys(fit);
  const hostIds = [...new Set(fronts.filter(f => keys.includes(f.key)).map(f => hostLeafOf(f.leafId)))], hosts = fronts.filter(f => !f.inner && hostIds.includes(f.leafId));
  if (!hosts.length) return;
  const innerOf = (h: DrawerFrontInfo) => fronts.find(f => f.inner && hostLeafOf(f.leafId) === h.leafId), plans = { ...fit.plans };
  if (hosts.every(h => innerOf(h))) {
    for (const h of hosts) { const f = innerOf(h)!; delete plans[f.leafId]; if (f.unit) void removeDrawerUnit(f.unit.id, true); }
    st.patchDrawerFit({ plans, picks: hosts.map(h => ({ groupId: h.groupId, leafId: h.leafId })), last: { groupId: hosts[0].groupId, leafId: hosts[0].leafId, single: hosts.length === 1 } });
    return;
  }
  const added: Array<{ groupId: string; leafId: string }> = [];
  for (const h of hosts) {
    if (innerOf(h)) continue;
    const p = innerPlanFor(h, fitPlanOf(fit, h), st); if (!p) continue;
    plans[innerLeafOf(h.leafId)] = p; added.push({ groupId: h.groupId, leafId: innerLeafOf(h.leafId) });
  }
  if (added.length) st.patchDrawerFit({ plans, picks: added, last: { ...added[0], single: added.length === 1 } });
}
/** Seçili çekmecelerin gizli çekmece durumu: 'all' = hepsinde var · 'some' · 'none' (düğmenin görünüşü). */
export function fitInnerState(fit: DrawerFit, st = useAppStore.getState()): 'all' | 'some' | 'none' {
  const fronts = fitFrontsOf(fit, st), keys = pickedKeys(fit), hostIds = [...new Set(fronts.filter(f => keys.includes(f.key)).map(f => hostLeafOf(f.leafId)))];
  const n = hostIds.filter(id => fronts.some(f => f.inner && hostLeafOf(f.leafId) === id)).length;
  return !hostIds.length || !n ? 'none' : n === hostIds.length ? 'all' : 'some';
}
export function pickFitBox(boxId: string): void {
  editFitPlans(p => (p.boxId === boxId ? p : { ...p, boxId, boxHeight: null }));
  const st = useAppStore.getState(), fit = st.drawerFit; if (!fit) return;
  const keys = pickedKeys(fit), plans = { ...fit.plans };
  evenBoxHeights(fitFrontsOf(fit, st).filter(f => keys.includes(f.key) && plans[f.leafId]?.boxHeight == null), plans, st);
  st.patchDrawerFit({ plans });
}
/** Ray seçimi: kasa aynı tipte değilse o tipin ilk kasasına döner; en uzun boy seçimi yeni rayda yoksa "en uzun"a döner.
 *  A (rayın altındaki boşluk) KORUNUR: yeni ray kendi tabanından aynı boşlukla başlar. Girilen kasa yüksekliği (B) de kalır. */
export function pickFitRail(railId: string): void {
  editFitPlans((p, st, f) => {
    const rail = st.drawerRails.find(r => r.id === railId); if (!rail) return p;
    const bt = railBoxType(rail.type), box = st.drawerBoxes.find(b => b.id === p.boxId && b.config.type === bt) ?? st.drawerBoxes.find(b => b.config.type === bt) ?? null;
    const gap = p.railId ? Math.max(0, p.frontBottom - planFloor(f, p, st)) : DRAWER_CLEAR;
    const q: DrawerPlan = { ...p, railId, boxId: box?.id ?? null, maxLength: p.maxLength != null && rail.sizes.some(z => z.length === p.maxLength) ? p.maxLength : null };
    // Yeni rayın tabanı ancak kasasıyla çözülür; o tipte kasa henüz yoksa (örnek kasa birazdan eklenir) ray olduğu yerde kalır.
    const sq = startSearch(f, q, st);
    return { ...q, frontBottom: sq ? r1(sq.floor + gap) : p.frontBottom };
  });
}

// ───────── ÇÖZÜM: kapak + ray + kasa → yerler ve ölçüler (saf hesap; önizleme, yerleştirme, delikler ve eşitleme aynı sonucu okur) ─────────
export interface DrawerSolve {
  /** `ok` kapalıyken çekmece yerleştirilmez. Kasa / ray kapağı aşıyor ya da bir panele çarpıyorsa yer ve ölçüler yine dolu döner (çizim için). */
  ok: boolean; error: string | null; warnings: string[];
  /** yerleşmeme nedeninin türü: kapağı aşıyor · panele çarpıyor */ block: 'front' | 'panel' | null;
  /** kapak düzleminin ekseni / dışa bakan yön · enine eksen */
  axis: 0 | 2; side: 1 | -1; u: 0 | 2;
  front: CavityBox; inner: number;
  left: number; right: number; back: number; lw: number; avail: number;
  /** rayın sıfır noktası: yükseklik · derinlik koordinatı */
  y0: number; zr: number;
  size: RailSize | null; length: number; free: number;
  /** seçilen boyda delinen vida delikleri (boy koşulları uygulanmış) */ holes: RailHoleAt[];
  box: { w: number; h: number; d: number; gap: number; min: Vec3; max: Vec3 } | null;
  /** kasa gövdesinin yerel orijini (gövde-yerel) + Y dönüşü */
  bodyAt: { origin: Vec3; rotY: number } | null;
  /** ray çifti: ray çerçevesi → gövde-yerel matris (16 sayı) · sıfır noktası · çerçeve eksenleri */
  rails: Array<{ m: number[]; zero: Vec3; ex: Vec3; ez: Vec3; mirrored: boolean }>;
}
export interface DrawerSolveInput {
  shapeId: string; groupId: string; leafId: string; rail: DrawerRail | null | undefined; box: DrawerBox | null | undefined;
  frontBottom: number; boxHeight: number | null; maxLength: number | null;
}
const failSolve = (error: string, part: Partial<DrawerSolve> = {}): DrawerSolve => ({
  ok: false, error, warnings: [], block: null, axis: 2, side: 1, u: 0, front: { min: [0, 0, 0], max: [0, 0, 0] }, inner: 0, left: 0, right: 0, back: 0, lw: 0, avail: 0, y0: 0, zr: 0,
  size: null, length: 0, free: 0, holes: [], box: null, bodyAt: null, rails: [], ...part,
});
const axisVec = (a: number, sign = 1): Vec3 => [a === 0 ? sign : 0, a === 1 ? sign : 0, a === 2 ? sign : 0];
/** Dolabın kapak dışındaki panellerinin kutuları (gövde-yerel): boşluğun sınırları ve çarpma denetimi bunlardan okunur. */
const cabinetBoxes = (parent: Shape, st: ReturnType<typeof useAppStore.getState>): CavityBox[] =>
  childPanelsOf(parent.id, st.shapes).filter(p => !isDoorPanel(p)).map(p => panelLocalBox(p, parent)).filter((b): b is CavityBox => !!b);
export function solveDrawer(inp: DrawerSolveInput, st = useAppStore.getState(), /** eş çekmeceyle (ana ↔ gizli) çakışma denetimi yapılmaz */ skipMate = false): DrawerSolve {
  const parent = shapeById(inp.shapeId, st.shapes), body = parent ? bodyLocalBox(parent) : null;
  const front = drawerFrontsOf(inp.shapeId, st).find(f => f.groupId === inp.groupId && f.leafId === inp.leafId);
  if (!parent || !body || !front) return failSolve('The drawer front is gone');
  if (front.axis === 1) return failSolve('A drawer needs an upright front');
  const ax = front.axis as 0 | 2, side = front.side, inward = -side, u = planeAxes(ax).u as 0 | 2, fb = front.box;
  const inner = side > 0 ? fb.min[ax] : fb.max[ax];
  const base: Partial<DrawerSolve> = { axis: ax, side, u, front: fb, inner };
  const { rail, box } = inp;
  if (!rail) return failSolve('Pick a rail', base);
  if (!rail.sizes.length) return failSolve('This rail has no length yet', base);
  if (!box) return failSolve('Pick a drawer box', base);
  if (box.config.type !== railBoxType(rail.type)) return failSolve(`This rail needs a ${railBoxType(rail.type) === 'metal' ? 'metal' : 'wood'} drawer box`, base);
  // `ref` = ayarın başvuru yüksekliği: kasanın altı `railLift`, rayın altı (`y0` = rayın sıfırı) `railDrop` kadar üstünde — bkz. RAYIN DÜŞEYDEKİ YERİ.
  // METAL YANAKLI rayda yükseklik rayın ölçüsüdür (seçilemez); ahşap kasada çekmecenin ayarı, yoksa kasanın kendi yüksekliği.
  const H = railFixedBoxH(rail) ?? Math.max(30, inp.boxHeight ?? box.size.h), ref = fb.min[1] + inp.frontBottom, yLo = ref + railLift(rail), yHi = yLo + H, y0 = ref + railDrop(rail, H);
  // Boşluğun sınırları: kapak hariç panellerin kutuları. Yanlar: kapağın hemen arkasında, kasanın yüksekliğinde duran panellerin iç yüzleri.
  const boxes = cabinetBoxes(parent, st);
  const yHits = (b: CavityBox) => Math.min(b.max[1], yHi) - Math.max(b.min[1], yLo) > 1;
  const probe = inner + inward * 40, uc = (fb.min[u] + fb.max[u]) / 2;
  let left = body.min[u], right = body.max[u];
  for (const b of boxes) {
    if (!yHits(b) || b.min[ax] > probe || b.max[ax] < probe) continue;
    if (b.max[u] <= uc && b.max[u] > left) left = b.max[u];
    if (b.min[u] >= uc && b.min[u] < right) right = b.min[u];
  }
  let back = inward < 0 ? body.min[ax] : body.max[ax];
  for (const b of boxes) {
    if (!yHits(b) || Math.min(b.max[u], right - 1) - Math.max(b.min[u], left + 1) < 1) continue;
    if (inward < 0) { if (b.max[ax] <= inner - 1 && b.max[ax] > back) back = b.max[ax]; }
    else if (b.min[ax] >= inner + 1 && b.min[ax] < back) back = b.min[ax];
  }
  // GİZLİ (iç) ÇEKMECE kapağa bağlı değildir: ray da kasa da kapağın iç yüzünden `innerBack` geride başlar (önünde metal ön parça durur).
  const innerShift = railIsInner(rail) ? Math.max(0, rail.innerBack) : front.inner ? INNER_SLOT_BACK : 0;
  const lw = r1(right - left), zr = inner + inward * (rail.setback + innerShift), avail = r1(Math.abs(back - zr));
  Object.assign(base, { left, right, back, lw, avail, y0, zr });
  // RAY BOYU: seçilen boy "EN ÇOK bu boy" demektir — o boydan başlanır; ray + güvenlik payı (`safety`) arkaya sığmıyorsa kendiliğinden bir alt
  // boya inilir (dolabın derinliği azalınca yerleşmiş çekmece de alt boya geçer; derinlik geri gelince seçilen boya döner). Boy seçilmemişse
  // ("longest") rayın en uzun boyundan başlanır.
  const sizes = [...rail.sizes].sort((a, b) => b.length - a.length);
  const pool = inp.maxLength == null ? sizes : sizes.filter(s => s.length <= inp.maxLength! + 0.01);
  const size = pool.find(z => z.length + rail.safety <= avail + 0.01) ?? null;
  if (!size) {
    const shortest = sizes[sizes.length - 1].length;
    return failSolve(pool.length ? `No rail fits: ${fmtMm(avail)} mm free behind the front, the shortest rail needs ${fmtMm(shortest + rail.safety)}` : 'No rail at or below the chosen longest length', base);
  }
  const L = size.length, gap = rail.type === 'metal' ? Math.min(rail.bottomGap, rail.backGap) : rail.sideGap;
  const w = r1(lw - 2 * gap), d = r1(L - rail.boxShorter), warnings: string[] = [];
  if (w < 60 || d < 60) return failSolve(w < 60 ? `The opening is too narrow (${fmtMm(lw)} mm)` : 'The rail is too short for a box', { ...base, size, length: L });
  const first = pool[0];
  if (first && first.id !== size.id) warnings.push(`${fmtMm(first.length)} does not fit — using ${fmtMm(L)}`);
  /* ENGELLER — böyle bir çekmece YERLEŞTİRİLMEZ (ok = false), ama yeri ve ölçüsü yine döner: yan görünüş kasayı / rayı kırmızıyla, taşan ya da
     çarpan yeriyle çizer; kullanıcı A / B / derinliği düzeltince kendiliğinden kurulur.
       • kasa ya da ray kapağın üstünden / altından taşıyor        • kasa ya da ray dolabın bir paneline giriyor (taban / raf / kayıt)
     (Ray boyu burada engel OLMAZ: sığmayan boy yukarıda bir alt boya inmiştir; hiçbir boy sığmıyorsa çözüm zaten "No rail fits" ile döner.) */
  const blocks: string[] = [], railTop = y0 + rail.railH;
  let block: DrawerSolve['block'] = null;
  if (yHi > fb.max[1] + 0.5) blocks.push(`The box is ${fmtMm(yHi - fb.max[1])} mm above the front`);
  else if (railTop > fb.max[1] + 0.5) blocks.push(`The rail is ${fmtMm(railTop - fb.max[1])} mm above the front`);
  if (yLo < fb.min[1] - 0.5) blocks.push(`The box is ${fmtMm(fb.min[1] - yLo)} mm below the front`);
  else if (y0 < fb.min[1] - 0.5) blocks.push(`The rail is ${fmtMm(fb.min[1] - y0)} mm below the front`);
  if (blocks.length) block = 'front';
  // Teleskopik ray kasa YANINA vidalanır: rayın tamamı kasa yanının yüksekliği içinde kalmalı.
  if (rail.type === 'telescopic' && (y0 < yLo - 0.5 || railTop > yHi + 0.5)) {
    blocks.push(y0 < yLo - 0.5 ? `The rail is ${fmtMm(yLo - y0)} mm below the box side` : `The rail is ${fmtMm(railTop - yHi)} mm above the box side`);
    block = block ?? 'front';
  }
  // Kasanın gövdesi: yerel +z dışa (kapağa), yerel x enine; yerel z = d kapağın iç yüzünde. Kiler kasada kendi gizli kapağı kapağın arkasında kalır.
  const rotY = ax === 2 ? (side > 0 ? 0 : Math.PI) : (side > 0 ? Math.PI / 2 : -Math.PI / 2);
  const su = Math.round(ax === 2 ? Math.cos(rotY) : -Math.sin(rotY)) as 1 | -1;
  const shift = (box.config.kind === 'pantry' && box.config.door.on ? box.config.door.thickness : 0) + innerShift;
  const origin: Vec3 = [0, yLo, 0];
  origin[ax] = inner - side * (d + shift); origin[u] = su > 0 ? left + gap : right - gap;
  const min: Vec3 = [0, yLo, 0], max: Vec3 = [0, yHi, 0];
  min[u] = left + gap; max[u] = right - gap;
  min[ax] = Math.min(inner - side * shift, origin[ax]); max[ax] = Math.max(inner - side * shift, origin[ax]);
  // Kasa ya da ray dolabın bir paneline giriyor mu (taban / raf / kayıt / arkalık). Ray: iki yanda, yan boşluğun içinde, sıfırından `railH` yukarı.
  const hitsPanel = (lo: Vec3, hi: Vec3) => boxes.some(b => [0, 1, 2].every(i => Math.min(b.max[i], hi[i]) - Math.max(b.min[i], lo[i]) > 1));
  const railHits = [left, right].some((at, k) => {
    const lo: Vec3 = [0, y0, 0], hi: Vec3 = [0, railTop, 0], rw = Math.max(2, gap);
    lo[u] = k === 0 ? at : at - rw; hi[u] = k === 0 ? at + rw : at;
    lo[ax] = Math.min(zr, zr + inward * L); hi[ax] = Math.max(zr, zr + inward * L);
    return hitsPanel(lo, hi);
  });
  if (hitsPanel(min, max)) blocks.push('The box hits a cabinet panel');
  else if (railHits) blocks.push('The rail hits a cabinet panel');
  // GİZLİ ÇEKMECE: aynı kapağın arkasındaki ana çekmeceyle üst üste binemez (arada INNER_SLOT_CLEAR kalmalı). Ana çekmecenin bekleyen ayarı
  // varsa o, yoksa yerleşmiş birimi okunur.
  if (front.inner && !skipMate) {
    const hostId = hostLeafOf(inp.leafId), hp = st.drawerFit?.groupId === inp.groupId ? st.drawerFit.plans[hostId] : undefined;
    const hu = st.drawerUnits.find(x => x.doorGroupId === inp.groupId && x.leafId === hostId), hq = hp ?? hu;
    const hs = hq ? solveDrawer({ shapeId: inp.shapeId, groupId: inp.groupId, leafId: hostId, rail: st.drawerRails.find(r => r.id === hq.railId),
      box: st.drawerBoxes.find(b => b.id === hq.boxId), frontBottom: hq.frontBottom, boxHeight: hq.boxHeight, maxLength: hq.maxLength }, st, true) : null;
    if (hs?.box && Math.min(hs.box.max[1], yHi) - Math.max(hs.box.min[1], Math.min(yLo, y0)) > -INNER_SLOT_CLEAR + 0.5)
      blocks.push(`The inner drawer is too close to the drawer below — leave ${INNER_SLOT_CLEAR} mm above it`);
  }
  if (blocks.length && !block) block = 'panel';
  // Ray çifti: sıfır noktası yan sınırın iç yüzünde; çerçeve x = boşluğa, y = yukarı, z = öne (dışa).
  const ez = axisVec(ax, side);
  const rails = [left, right].map((at, k) => {
    const ex = axisVec(u, k === 0 ? 1 : -1), zero: Vec3 = [0, y0, 0];
    zero[u] = at; zero[ax] = zr;
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...ex), new THREE.Vector3(0, 1, 0), new THREE.Vector3(...ez)).setPosition(zero[0], zero[1], zero[2]);
    return { m: m.toArray(), zero, ex, ez, mirrored: m.determinant() < 0 };
  });
  return {
    ok: !blocks.length, error: blocks[0] ?? null, warnings, block, axis: ax, side, u, front: fb, inner, left, right, back, lw, avail, y0, zr, size, length: L, free: r1(avail - L),
    holes: railHolesFor(rail, L), box: { w, h: r1(H), d, gap, min, max }, bodyAt: { origin, rotY }, rails,
  };
}
const fmtMm = (n: number): string => String(Math.round(n * 10) / 10);
/** Yerleşmiş çekmecenin çözümü. Depo dizileri değişmedikçe aynı sonuç döner (delik kesicileri panel başına sorar). */
let _solveMemo: { key: unknown[]; map: Map<string, DrawerSolve> } | null = null;
export function solveDrawerUnit(unit: DrawerUnit, st = useAppStore.getState()): DrawerSolve {
  const key = [st.shapes, st.drawerUnits, st.drawerRails, st.drawerBoxes, st.doorGroups];
  if (!_solveMemo || _solveMemo.key.some((x, i) => x !== key[i])) _solveMemo = { key, map: new Map() };
  let s = _solveMemo.map.get(unit.id);
  if (!s) {
    s = solveDrawer({
      shapeId: unit.shapeId, groupId: unit.doorGroupId, leafId: unit.leafId, rail: st.drawerRails.find(r => r.id === unit.railId), box: st.drawerBoxes.find(b => b.id === unit.boxId),
      frontBottom: unit.frontBottom, boxHeight: unit.boxHeight, maxLength: unit.maxLength,
    }, st);
    _solveMemo.map.set(unit.id, s);
  }
  return s;
}
/** Akıştaki seçili kapakların çözümü (önizleme: kapak kartındaki yan görünüş + sahnedeki hayaletler). */
/** Paneldeki çekmeceler: kapak grubunun ayarı olan (yerleşmiş ya da bekleyen) her kapağı, geçerli ayarıyla çözülmüş. `picked` = seçili ·
 *  `dirty` = bekleyen ayar (yeni ya da değişmiş): yan görünüşte ve sahnede (hayalet) gösterilir, "Apply" ile kurulur. */
export interface DrawerFitRow { front: DrawerFrontInfo; plan: DrawerPlan; solve: DrawerSolve; picked: boolean; dirty: boolean }
export function solveDrawerFit(fit: DrawerFit, st = useAppStore.getState()): DrawerFitRow[] {
  const keys = pickedKeys(fit);
  return fitFrontsOf(fit, st).flatMap((front): DrawerFitRow[] => {
    const plan = fitPlanOf(fit, front); if (!plan) return [];
    const dirty = !!fit.plans[front.leafId] && planDirty(front, plan, st);
    const solve = !dirty && front.unit ? solveDrawerUnit(front.unit, st) : solveDrawer({
      shapeId: fit.shapeId, groupId: front.groupId, leafId: front.leafId, rail: st.drawerRails.find(r => r.id === plan.railId), box: st.drawerBoxes.find(b => b.id === plan.boxId),
      frontBottom: plan.frontBottom, boxHeight: plan.boxHeight, maxLength: plan.maxLength,
    }, st);
    return [{ front, plan, solve, picked: keys.includes(front.key), dirty }];
  });
}

// ───────── YAN GÖRÜNÜŞ (çekmece paneli): tıklanan kapağın KOLONU, kapaktan arkaya kesit olarak — bütün çekmeceler birlikte ─────────
/* Düzlem: x = kapağın iç yüzünden içeri (mm; kapak x < 0'da) · y = gövde-yerel yükseklik (kapak düzleminin v'si). Kapak solda, arka sağda.
   Saf veri (PanelSchematics.DrawerSideSchematic çizer): kolondaki bütün kapak kesitleri (çekmece olsun olmasın), kesit düzlemindeki paneller ve
   ayarı olan her çekmecenin rayı + kasası. Kapak boşlukları burada yok: kapak kartının ön görünüşünde yazılır (tek yer). */
export interface DrawerSideRect { x0: number; x1: number; y0: number; y1: number }
export interface DrawerSideDoor extends DrawerSideRect { leafId: string; /** çekmece kapağıysa anahtarı */ key: string | null; label: string; picked: boolean; height: number }
export interface DrawerSideDrawer {
  key: string; label: string; picked: boolean; /** bekleyen ayar (yeni / değişmiş): kurulacak */ dirty: boolean; /** dolapta yerleşmiş hali var */ fitted: boolean; ok: boolean;
  /** sığmama nedeni (ray / kasa seçilmemişse boş: o eksik kartta zaten yazar) */ error: string | null; type: DrawerRailType;
  /** kapağın alt kenarı */ frontY: number; /** A: RAYIN ALTINDAKİ BOŞLUK — `zeroY`'den (rayın yerleşebileceği en alt yer: alttaki panelin üstü, yoksa kapağın
   *  alt kenarı) `refY`'ye (rayın altı; teleskopikte kasanın altı) */ a: number; zeroY: number; refY: number; /** B: kasa yüksekliği */ b: number;
  /** B SABİT: metal yanaklı rayda yüksekliği ray takımı belirler — rozet yalnız gösterir, yazılamaz */ bFixed: boolean;
  /** rayın boyları (büyükten küçüğe) + seçili başlangıç derinliği (boş = sığan en uzun): kasanın üstündeki derinlik seçicisi */ sizes: number[]; maxLength: number | null;
  rail: (DrawerSideRect & { length: number; carrierY: number }) | null; holes: Array<{ x: number; y: number; r: number }>;
  box: (DrawerSideRect & { wallT: number; bottom: [number, number] | null }) | null; free: number; backX: number;
  /** yerleşmeyen çekmeceye ÖNERİ: ilk kurtaran ayar (uyarının yanındaki düğme) */ fix: DrawerFix | null;
  /** yerleşmeyen çekmecede SORUNUN YERİ: kasanın / rayın kapaktan taşan kısmı ve kesitteki panellere giren kısımları (kırmızı çizilir) */ hits: DrawerSideRect[];
}
export interface DrawerSideScene extends DrawerSideRect {
  doors: DrawerSideDoor[]; cuts: DrawerSideRect[]; drawers: DrawerSideDrawer[];
  /** tıklanan kapağın bloğu (üst üste + yan yana komşular): "All · 1 · 2 …" düğmeleri. Kesit yalnız tıklanan kapağın kolonundandır. */
  block: Array<{ key: string; label: string; picked: boolean }>;
}
type LeafRect = { leafId: string; type: DoorType; u0: number; u1: number; v0: number; v1: number };
/** Kapak grubunun yaprak dikdörtgenleri (kapak düzleminde; çift kanatlı yaprakta kanatların birleşimi). */
function doorLeafRects(g: DoorGroup): LeafRect[] {
  const out = new Map<string, LeafRect>();
  for (const m of doorMemberRects(solveDoorTree(g))) {
    const c = out.get(m.leafId);
    if (c) { c.u0 = Math.min(c.u0, m.u0); c.u1 = Math.max(c.u1, m.u1); c.v0 = Math.min(c.v0, m.v0); c.v1 = Math.max(c.v1, m.v1); }
    else out.set(m.leafId, { leafId: m.leafId, type: m.type, u0: m.u0, u1: m.u1, v0: m.v0, v1: m.v1 });
  }
  return [...out.values()];
}
/** Panelin kapak grubu + tıklanan kapağın kolonu (enine yarıdan fazla örtüşen yapraklar, yukarıdan aşağı). */
function fitColumn(fit: DrawerFit, st: ReturnType<typeof useAppStore.getState>) {
  const g = st.doorGroups.find(x => x.id === fit.groupId), fronts = fitFrontsOf(fit, st), keys = pickedKeys(fit);
  const lastKey = fit.last ? drawerFrontKey(fit.last.groupId, fit.last.leafId) : '';
  const anchor = fronts.find(f => f.key === lastKey) ?? fronts.find(f => keys.includes(f.key)) ?? fronts[0];
  if (!g || !anchor) return null;
  const leaves = doorLeafRects(g), a = leaves.find(l => l.leafId === hostLeafOf(anchor.leafId)); if (!a) return null;
  const col = leaves.filter(l => Math.min(l.u1, a.u1) - Math.max(l.u0, a.u0) > 0.5 * Math.min(l.u1 - l.u0, a.u1 - a.u0)).sort((p, q) => q.v1 - p.v1);
  return { g, fronts, keys, anchor, leaves, col };
}
export function drawerSideScene(fit: DrawerFit, st = useAppStore.getState()): DrawerSideScene | null {
  const parent = shapeById(fit.shapeId, st.shapes), body = parent ? bodyLocalBox(parent) : null, c = fitColumn(fit, st);
  if (!parent || !body || !c || c.anchor.axis === 1) return null;
  const { fronts, keys, anchor, col } = c;
  const ax = anchor.axis as 0 | 2, inward = -anchor.side, u = planeAxes(ax).u as 0 | 2, inner = anchor.side > 0 ? anchor.box.min[ax] : anchor.box.max[ax];
  const X = (v: number) => (v - inner) * inward;
  const rect = (b: { min: number[]; max: number[] }): DrawerSideRect => { const p = X(b.min[ax]), q = X(b.max[ax]); return { x0: Math.min(p, q), x1: Math.max(p, q), y0: b.min[1], y1: b.max[1] }; };
  const dx = rect(anchor.box), frontOf = (leafId: string) => fronts.find(f => f.leafId === leafId && !f.inner) ?? null;
  const doors: DrawerSideDoor[] = col.map(l => {
    const f = frontOf(l.leafId);
    return { x0: dx.x0, x1: dx.x1, y0: l.v0, y1: l.v1, leafId: l.leafId, key: f?.key ?? null, label: f?.label ?? DOOR_TYPE_LABEL[l.type], picked: !!f && keys.includes(f.key), height: r1(l.v1 - l.v0) };
  });
  // Kadraj: kolonun bütün kapakları + üstte / altta biraz gövde (taban, tavan, baza görünsün); derinlikte kapağın dış yüzünden gövdenin arkasına.
  const top = Math.max(...col.map(l => l.v1)), bot = Math.min(...col.map(l => l.v0));
  const y0 = Math.min(bot - 8, Math.max(body.min[1], bot - 90)), y1 = Math.max(top + 8, Math.min(body.max[1], top + 90));
  const x0 = dx.x0, x1 = Math.max(X(body.min[ax]), X(body.max[ax])), uc = (anchor.box.min[u] + anchor.box.max[u]) / 2;
  const cuts = childPanelsOf(parent.id, st.shapes).filter(p => !isDoorPanel(p)).map(p => panelLocalBox(p, parent)).filter((b): b is CavityBox => !!b)
    .filter(b => b.min[u] < uc - 1 && b.max[u] > uc + 1).map(rect).filter(r => r.y1 > y0 && r.y0 < y1 && r.x1 > 0 && r.x0 < x1);
  const inCol = new Set(col.map(l => l.leafId)), panelBoxes = cabinetBoxes(parent, st);
  const drawers = solveDrawerFit(fit, st).filter(r => inCol.has(hostLeafOf(r.front.leafId))).map(({ front: f, plan, solve: s, picked, dirty }): DrawerSideDrawer => {
    const rail = st.drawerRails.find(r => r.id === plan.railId), dbox = st.drawerBoxes.find(b => b.id === plan.boxId);
    const rx = rail ? rail.setback : 0, cfg = dbox ? normalizeDrawerConfig(dbox.config) : null;
    const grooved = !!cfg && cfg.bottom.on && drawerBottomGrooved(cfg), start = !rail || !cfg || !grooved ? 0 : rail.type === 'wood' ? rail.grooveStart : cfg.bottom.start;
    const boxHoles = rail && s.length > 0 ? railBoxHolesFor(rail, s.length) : [];
    const bx = s.box ? rect(s.box) : null, rl = rail && s.length > 0 ? { x0: rx, x1: rx + s.length, y0: s.y0, y1: s.y0 + rail.railH } : null;
    // Sorunun yeri: parçanın kapağın üstünde / altında kalan dilimi + kesitteki panellerle kesişimleri.
    const hits: DrawerSideRect[] = [];
    if (!s.ok) for (const part of [bx, rl]) {
      if (!part) continue;
      if (part.y1 > f.box.max[1] + 0.5) hits.push({ ...part, y0: Math.max(part.y0, f.box.max[1]) });
      if (part.y0 < f.box.min[1] - 0.5) hits.push({ ...part, y1: Math.min(part.y1, f.box.min[1]) });
      for (const c of cuts) {
        const h = { x0: Math.max(part.x0, c.x0), x1: Math.min(part.x1, c.x1), y0: Math.max(part.y0, c.y0), y1: Math.min(part.y1, c.y1) };
        if (h.x1 - h.x0 > 0.5 && h.y1 - h.y0 > 0.5) hits.push(h);
      }
    }
    const floor = rail && s.box ? drawerFloor(f, rail, s.box.h, drawerObstacles(s, panelBoxes)) : 0;
    return {
      key: f.key, label: f.label, picked, dirty, fitted: !!f.unit, ok: s.ok, error: rail && dbox ? s.error : null, type: rail?.type ?? 'wood', frontY: f.box.min[1],
      a: r1(plan.frontBottom - floor), zeroY: f.box.min[1] + floor, refY: f.box.min[1] + plan.frontBottom, b: railFixedBoxH(rail) ?? Math.max(30, plan.boxHeight ?? dbox?.size.h ?? 150), bFixed: railFixedBoxH(rail) != null,
      sizes: rail ? [...rail.sizes].map(z => z.length).sort((p, q) => q - p) : [], maxLength: plan.maxLength,
      rail: rl ? { ...rl, length: s.length, carrierY: s.y0 + railCarrierTop(rail!) } : null,
      holes: rail && s.length > 0 ? [...s.holes, ...boxHoles].map(h => ({ x: rx + h.z, y: s.y0 + h.y, r: Math.max(0.5, h.diameter / 2) })) : [],
      box: bx && rail ? { ...bx, wallT: rail.panelT, bottom: cfg?.bottom.on ? [bx.y0 + start, bx.y0 + start + rail.bottomT] : null } : null,
      free: s.free, backX: s.ok ? X(s.back) : x1, hits, fix: !s.ok && rail && dbox ? drawerFixFor(f, plan, st) : null,
    };
  });
  const blockKeys = new Set(drawerFrontBlock(fronts, anchor.key));
  return {
    x0, x1, y0, y1, doors, cuts, drawers,
    block: fronts.filter(f => blockKeys.has(f.key)).sort((p, q) => p.num - q.num).map(f => ({ key: f.key, label: f.label, picked: keys.includes(f.key) })),
  };
}
/* ───────── DELİKLER → kesiciler (panelin GÖVDESİNİN yerelinde; PanelEngine son geçişte panelden çıkarır) ─────────
   Her panele YALNIZ kendi delikleri verilir (kesicinin ağzı yüzeyin 1 mm dışından başlar: komşu parçaya verilirse onda iz bırakır).
     DOLABIN panelleri  — yan sınırlar: ray çiftinin vida delikleri · ÇEKMECE KAPAĞI: kapak vidalarının kapaktaki karşılığı (iç yüzünden).
     KASANIN panelleri  — (atölyedeki kasa dahil) ön panel: kapak vidaları, kapakla değdiği yüzden içeri · gizli kapak (kiler) ve atölyedeki
                          temsili kapak: karşılığı · dolaba yerleşmişse rayından gelenler: gizli rayın ARKA KANCA delikleri (arka panelin arka
                          yüzü, iki yanda birer) ve teleskopik rayın KASA YANI delikleri (yanın dış yüzünden, rayın merkez hattında).
   Kasa-yerel çerçeve: x enine (0 … w) · y yukarı (0 … h) · z arkadan öne, z = d kapağın iç yüzü (ön panelin kapağa değen yüzü). */
type AddHole = (center: Vec3, dir: Vec3, d: number, depth: number, id: string, kind: string) => void;
function boxHoleCutters(body: Shape, part: DrawerPartKey, st: ReturnType<typeof useAppStore.getState>, add: AddHole): void {
  const cfg = drawerConfigOf(body); if (!cfg) return;
  const bp = body.parameters as Record<string, unknown>, bb = body.geometry ? localBboxOf(body.geometry) : null;
  const o: Vec3 = bb ? [bb.min.x, bb.min.y, bb.min.z] : [0, 0, 0], w = Number(bp.width) || 0, h = Number(bp.height) || 0, d = drawerBoxDepthOf(body);
  const P = (x: number, y: number, z: number): Vec3 => [o[0] + x, o[1] + y, o[2] + z];
  const unitId = bp.drawerUnitId as string | undefined;
  if ((part === 'front' || part === 'door') && drawerFrontFixOn(cfg)) {
    const f = cfg.frontFix;
    // Dolaba yerleşmiş standart / sink kasada kapak yuvası temsilidir (çizilmez): delik dolabın gerçek çekmece kapağına açılır.
    if (part === 'front' || cfg.kind === 'pantry' || !unitId) drawerFrontFixPoints(cfg, { w, h }).forEach((q, i) => (part === 'front'
      ? add(P(q.x, q.y, d), [0, 0, -1], f.frontD, f.frontDepth, `ff${i}`, 'drawer-front') : add(P(q.x, q.y, d), [0, 0, 1], f.doorD, f.doorDepth, `fd${i}`, 'drawer-door')));
  }
  const unit = unitId ? st.drawerUnits.find(u => u.id === unitId) : undefined, rail = unit ? st.drawerRails.find(r => r.id === unit.railId) : undefined;
  if (!rail) return;
  if (rail.type === 'wood' && rail.hook.on && (part === 'back' || part === 'backL' || part === 'backR')) {
    const k = rail.hook, tl = cfg.parts.left.on ? cfg.parts.left.thickness : 0, tr = cfg.parts.right.on ? cfg.parts.right.thickness : 0;
    const y = (cfg.bottom.on && drawerBottomGrooved(cfg) ? cfg.bottom.start : 0) + k.up;
    add(P(tl + k.side, y, 0), [0, 0, 1], k.d, k.depth, 'hkL', 'rail-hook');
    add(P(w - tr - k.side, y, 0), [0, 0, 1], k.d, k.depth, 'hkR', 'rail-hook');
  }
  if (rail.type === 'telescopic' && (part === 'left' || part === 'right')) {
    // Ray kapağın iç yüzünden `setback` geride başlar (kiler kasada kendi gizli kapağının kalınlığı kadar daha önde); boy = kasa + kısalık.
    const L = d + rail.boxShorter, zf = d + (cfg.kind === 'pantry' && cfg.door.on ? cfg.door.thickness : 0) - rail.setback, yc = rail.teleAt === 'bottom' ? rail.teleUp : h / 2;
    for (const hl of railBoxHolesFor(rail, L)) add(P(part === 'left' ? 0 : w, yc, zf - hl.z), [part === 'left' ? 1 : -1, 0, 0], hl.diameter, hl.depth, `bx${hl.id}`, 'rail-box');
  }
}
/** TABAN İNCELTMESİ (metal yanaklı ray): taban yanağın kabul ettiğinden kalınsa iki yan kenarı ALT yüzden `railThin` kadar, kenardan `thinW`
 *  genişliğinde frezelenir (kademe). Kutular kasa gövdesinin yerelinde; motor panelden çıkarır (kanal kesicileri gibi). */
export function drawerThinCuttersFor(panel: Shape, st = useAppStore.getState()): CavityBox[] {
  const pp = panel.parameters as { parentShapeId?: string; virtualFaceId?: string } | undefined, body = pp?.parentShapeId ? shapeById(pp.parentShapeId, st.shapes) : undefined;
  const unitId = body?.parameters?.drawerUnitId as string | undefined;
  if (!body || !unitId || !pp?.virtualFaceId) return [];
  const unit = st.drawerUnits.find(u => u.id === unitId), rail = unit ? st.drawerRails.find(r => r.id === unit.railId) : undefined, thin = rail ? railThin(rail) : 0;
  if (!rail || thin < 0.05 || !drawerSlotVfs(body.id, 'bottom', st).some(v => v.id === pp.virtualFaceId)) return [];
  const p = body.parameters as Record<string, number>, W = p.width, D = p.depth, db = rail.bottomGap - Math.min(rail.bottomGap, rail.backGap), w = Math.max(1, rail.thinW);
  return [
    { min: [db - 1, -1, -1], max: [db + w, thin, D + 1] },
    { min: [W - db - w, -1, -1], max: [W - db + 1, thin, D + 1] },
  ];
}
export function drawerHoleCuttersFor(panel: Shape, st = useAppStore.getState()): HoleCutter[] {
  const pp = panel.parameters as { parentShapeId?: string; virtualFaceId?: string } | undefined, parentId = pp?.parentShapeId;
  if (!parentId) return [];
  const out: HoleCutter[] = [], parent = shapeById(parentId, st.shapes);
  if (parent?.parameters?.drawerBox) {
    const part = pp?.virtualFaceId ? st.virtualFaces.find(f => f.id === pp.virtualFaceId)?.drawerPart : undefined;
    if (part) boxHoleCutters(parent, part, st, (center, dir, d, depth, id, kind) => out.push(holeCutterOf({ center, dir, radius: Math.max(0.25, d / 2), depth: Math.max(0.5, depth) },
      [0, 0, 0], `${parentId}:${id}`, { kind, unitId: parent.parameters?.drawerUnitId ?? null })));
    return out;
  }
  if (!st.drawerUnits.length) return out;
  const door = isDoorPanel(panel);
  for (const u of st.drawerUnits) {
    if (u.shapeId !== parentId) continue;
    const s = solveDrawerUnit(u, st);
    if (!s.ok || !s.size || !s.box || !s.bodyAt) continue;
    if (door && isInnerLeaf(u.leafId)) continue;   // gizli çekmece kapağa bağlanmaz: kapağa delik açmaz
    if (door) {
      // METAL YANAK — kapağa açılan delikler (ön bağlantı + bordür başlığı): her iki rayın yanında, kapağın İÇ yüzünden dışa doğru.
      const rail = st.drawerRails.find(r => r.id === u.railId);
      if (rail?.type === 'metal') {
        const dirOut = axisVec(s.axis, s.side);
        s.rails.forEach((r, k) => {
          for (const h of railDoorHoles(rail)) {
            const center: Vec3 = [r.zero[0] + r.ex[0] * h.x, r.zero[1] + h.y, r.zero[2] + r.ex[2] * h.x];
            center[s.axis] = s.inner;
            out.push(holeCutterOf({ center, dir: dirOut, radius: Math.max(0.25, h.d / 2), depth: Math.max(0.5, h.depth) }, [0, 0, 0], `${u.id}:${k}:${h.kind}:${h.id}`,
              { kind: h.kind === 'gallery' ? 'drawer-gallery' : 'drawer-front', unitId: u.id, side: k ? 'right' : 'left', holeId: h.id }));
          }
        });
      }
      // KAPAK VİDALARI — kapaktaki karşılık: kasanın ön yüzündeki noktalar dolabın yereline taşınır, kapağın İÇ yüzünden dışa doğru delinir.
      const box = st.drawerBoxes.find(b => b.id === u.boxId), cfg = box ? normalizeDrawerConfig(box.config) : null;
      if (!cfg || cfg.kind === 'pantry' || !drawerFrontFixOn(cfg)) continue;
      const m = new THREE.Matrix4().makeRotationY(s.bodyAt.rotY).setPosition(s.bodyAt.origin[0], s.bodyAt.origin[1], s.bodyAt.origin[2]), dir = axisVec(s.axis, s.side);
      drawerFrontFixPoints(cfg, { w: s.box.w, h: s.box.h }).forEach((q, i) => {
        const v = new THREE.Vector3(q.x, q.y, s.box!.d).applyMatrix4(m), center: Vec3 = [v.x, v.y, v.z];
        center[s.axis] = s.inner;
        out.push(holeCutterOf({ center, dir, radius: Math.max(0.25, cfg.frontFix.doorD / 2), depth: Math.max(0.5, cfg.frontFix.doorDepth) }, [0, 0, 0], `${u.id}:fd${i}`, { kind: 'drawer-door', unitId: u.id }));
      });
      continue;
    }
    s.rails.forEach((r, k) => {
      for (const h of s.holes) {
        const center: Vec3 = [r.zero[0] - r.ez[0] * h.z, r.zero[1] + h.y, r.zero[2] - r.ez[2] * h.z];
        out.push(holeCutterOf({ center, dir: [-r.ex[0], 0, -r.ex[2]], radius: Math.max(0.25, h.diameter / 2), depth: Math.max(0.5, h.depth) }, [0, 0, 0],
          `${u.id}:${k}:${h.id}`, { kind: 'rail', unitId: u.id, side: k ? 'right' : 'left', holeId: h.id }));
      }
    });
  }
  return out;
}

// ───────── KASA GÖVDESİ: dökümden kur (yeni kimliklerle) · raya göre ayarla · dolabı izle ─────────
/** Dökümdeki kimlikleri (gövde, VF, panel, gruplar) tek geçişte yeniler: aynı kasa sahnede birden çok kez durabilsin. Döküm daha önce
 *  yenilenmiş bir gövdeden alındıysa (`drawerIdTag`) eski ek ATILIP yenisi yazılır — kopyanın kopyasında kimlikler uzamaz. */
function remapSnapshot<T extends BodySnapshot>(snap: T, tag: string): T {
  const ids = [snap.body.id, ...snap.vfs.map(v => v.id), ...snap.panels.map(p => p.id), ...snap.panelGroups.map(g => g.id), ...snap.doorGroups.map(g => g.id),
    ...snap.backGroups.map(g => g.id), ...snap.plinthSets.map(g => g.id)].filter(x => typeof x === 'string' && x.length >= 6);
  const list = [...new Set(ids)].sort((a, b) => b.length - a.length).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!list.length) return clone(snap);
  const old = snap.body.parameters?.drawerIdTag ? `_${String(snap.body.parameters.drawerIdTag)}` : '';
  return JSON.parse(JSON.stringify(snap).replace(new RegExp(list.join('|'), 'g'), m => `${old && m.endsWith(old) ? m.slice(0, -old.length) : m}_${tag}`)) as T;
}
const newIdTag = (): string => (Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 7)).padEnd(9, '0');
/** Kasa gövdesinin dünya yeri / dönüşü: dolabın dönüşümü × (yerel orijin, Y dönüşü). */
function bodyWorldAt(parent: Shape, s: DrawerSolve): { position: Vec3; rotation: Vec3 } {
  const at = s.bodyAt!;
  const m = getShapeMatrix(parent).multiply(new THREE.Matrix4().makeRotationY(at.rotY).setPosition(at.origin[0], at.origin[1], at.origin[2]));
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  m.decompose(p, q, sc);
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ'), z = (n: number) => (Math.abs(n) < 1e-9 ? 0 : n);
  return { position: [z(p.x), z(p.y), z(p.z)], rotation: [z(e.x), z(e.y), z(e.z)] };
}
/** Kasanın bu raydaki ayarı — RAYDAN gelenler: panel kalınlığı (ahşap: yan / ön / arka · metal: arka dik), taban kalınlığı ve ahşap kasada taban
 *  kanalının başlangıcı (rayın istediği taban girintisi). Değişen yoksa aynı nesne döner (kurulum yinelenmez). */
function instanceConfig(cfg: DrawerBoxConfig, rail: DrawerRail): DrawerBoxConfig {
  const walls: DrawerWallKey[] = rail.type === 'metal' ? ['back'] : DRAWER_PARTS, near = (a: number, b: number) => Math.abs(a - b) < 0.05;
  const start = rail.type === 'wood' && cfg.bottom.on && drawerBottomGrooved(cfg) ? rail.grooveStart : cfg.bottom.start;
  // METAL: arka ↔ taban birleşimi rayın ayarı — 'on' = arka tabanın üstünde ('nail') · 'behind' = arka yere iner, taban ona dayanır ('butt').
  const backRel: DrawerBottomRel = rail.type === 'metal' ? (rail.backJoin === 'behind' ? 'butt' : 'nail') : cfg.bottom.rel.back;
  if (walls.every(k => near(cfg.parts[k].thickness, rail.panelT)) && near(cfg.bottom.thickness, rail.bottomT) && near(cfg.bottom.start, start) && cfg.bottom.rel.back === backRel) return cfg;
  const parts = { ...cfg.parts };
  for (const k of walls) parts[k] = { ...parts[k], thickness: rail.panelT };
  return { ...cfg, parts, bottom: { ...cfg.bottom, thickness: rail.bottomT, start, rel: { ...cfg.bottom.rel, back: backRel } } };
}
/** Rayın kasayı etkileyen ayarlarının imzası (kasa gövdesi bunlar değişince yeniden ayarlanır). */
const railBoxSig = (rail: DrawerRail): unknown => {
  const base = [rail.type === 'wood' ? rail.grooveStart : railTrims(rail), rail.panelT, rail.bottomT, ...(rail.type === 'metal' ? [rail.backJoin, rail.fitT, rail.thinW] : [])];
  // Kasaya delinen delikler de kasanın biçimidir: kanca (gizli ray) · kasa yanı delikleri (teleskopik). Deliği olmayan rayda imza eskisiyle aynı.
  const k = rail.hook, holes = rail.type === 'wood' && k.on ? ['hook', k.d, k.depth, k.side, k.up]
    : rail.type === 'telescopic' ? ['tele', rail.teleAt, rail.teleUp, rail.setback, rail.boxShorter, rail.boxHoleD, rail.boxHoleDepth, rail.boxHoles.map(h => [h.z, h.from ?? 0, h.to ?? 0])] : null;
  return holes ? [...base, holes] : base;
};
/** METAL YANAKLI rayın kırpmaları (`outer` ok adımı, eksi = kısalır): küp iki yan boşluğun KÜÇÜĞÜNE göre kurulur; öteki parça farkı kadar
 *  iki yandan, taban ayrıca arkadan kısalır. Her eşitlemede ayardan yeniden yazılır (elle verilen adımlar kalır). */
const TRIM_STEP = 'drl-';
function railTrims(rail: DrawerRail): Record<'bottom' | 'back', Array<[string, Vec3, number]>> {
  if (rail.type !== 'metal') return { bottom: [], back: [] };
  const g0 = Math.min(rail.bottomGap, rail.backGap), db = rail.bottomGap - g0, dk = rail.backGap - g0;
  // Taban inceltilmişse ortası oturma düzleminin altına sarkar; tabanın ARKASINDA duran arka panel oturma düzleminde başlar → alttan o kadar kısalır.
  const thin = rail.backJoin === 'behind' ? railThin(rail) : 0;
  return {
    bottom: [['l', [-1, 0, 0], db], ['r', [1, 0, 0], db], ['k', [0, 0, -1], rail.bottomShorter]],
    back: [['l', [-1, 0, 0], dk], ['r', [1, 0, 0], dk], ['b', [0, -1, 0], thin]],
  };
}
function applyRailTrims(bodyId: string, rail: DrawerRail): boolean {
  const st = useAppStore.getState(), body = shapeById(bodyId, st.shapes); if (!body) return false;
  const p = body.parameters as Record<string, number>, c: Vec3 = [p.width / 2, p.height / 2, p.depth / 2], trims = railTrims(rail);
  let changed = false;
  for (const slot of ['bottom', 'back'] as const) {
    for (const vf of drawerSlotVfs(bodyId, slot, st)) {
      const panel = panelOfVf(vf.id, st.shapes); if (!panel) continue;
      const cur = ((panel.parameters?.extrudeSteps as ExtrudeStep[] | undefined) ?? []), own = cur.filter(x => !String(x.id).startsWith(TRIM_STEP));
      const mine = trims[slot].filter(([, , v]) => v > 0.05).map(([k, n, v], i): ExtrudeStep => ({
        id: `${TRIM_STEP}${k}`, faceNormal: n, faceCenter: [n[0] < 0 ? 0 : n[0] > 0 ? p.width : c[0], n[1] < 0 ? 0 : c[1], n[2] < 0 ? 0 : c[2]],
        axisLabel: dominantAxisLabel({ x: n[0], y: n[1], z: n[2] }), value: -r1(v), isFixed: false, timestamp: i, outer: true,
      } as ExtrudeStep));
      const sig = (l: ExtrudeStep[]) => l.filter(x => String(x.id).startsWith(TRIM_STEP)).map(x => `${x.id}=${x.value}`).join(';');
      if (sig(cur) === sig(mine)) continue;
      const next = [...mine, ...own], params = { ...panel.parameters } as Record<string, unknown>;
      if (next.length) params.extrudeSteps = next; else delete params.extrudeSteps;
      st.updateShape(panel.id, { parameters: params });
      changed = true;
    }
  }
  return changed;
}
/** Gövdenin o anki ayarının imzası: aynıysa eşitleme hiçbir şey yapmaz. */
const fitSigOf = (unit: DrawerUnit, s: DrawerSolve, rail: DrawerRail, box: DrawerBox, at: { position: Vec3; rotation: Vec3 }): string => JSON.stringify([
  unit.railId, unit.boxId, box.updatedAt ?? box.createdAt, s.box, railBoxSig(rail),
  at.position.map(n => Math.round(n * 100) / 100), at.rotation.map(n => Math.round(n * 1e5) / 1e5),
]);
const unitBodyOf = (unit: DrawerUnit, st = useAppStore.getState()): Shape | undefined => (unit.bodyId ? shapeById(unit.bodyId, st.shapes) : undefined);
/** KASANIN BİÇİM ANAHTARI — yerinden bağımsız: aynı kasa (kütüphane sürümüyle) + aynı ölçü + aynı ray ayarı → panelleri birebir aynı. */
const fitSnapKey = (box: DrawerBox, rail: DrawerRail, s: DrawerSolve): string =>
  JSON.stringify([box.id, box.updatedAt ?? box.createdAt, s.box?.w, s.box?.h, s.box?.d, railBoxSig(rail)]);
/** Ayarlanmış gövdenin biçim anahtarı (imzasından): [kasa, sürüm, en, boy, derinlik, ray ayarı]. Ayarı bitmemiş gövdede null. */
function fitKeyOfBody(body: Shape | undefined): { key: string; boxId: string; stamp: unknown } | null {
  try {
    const a = JSON.parse(String(body?.parameters?.drawerFitSig ?? 'null')) as [string, string, unknown, { w?: number; h?: number; d?: number } | null, unknown] | null;
    return a ? { key: JSON.stringify([a[1], a[2], a[3]?.w, a[3]?.h, a[3]?.d, a[4]]), boxId: a[1], stamp: a[2] } : null;
  } catch { return null; }
}
/** Kasa gövdesini çözüme getirir: ayar (taban girintisi) → ölçü → yer / dönüş → metal kırpmaları. `fresh` = gövde dökümden az önce, panelleri
 *  ÜRETİLMEDEN kuruldu (ham levha): üretim buradaki adımların içinde bir kez yapılır; hiçbir adım üretmediyse sonda istenir. */
async function fitUnitBody(unit: DrawerUnit, s: DrawerSolve, rail: DrawerRail, box: DrawerBox, fresh = false): Promise<void> {
  const parent = shapeById(unit.shapeId), bodyId = unit.bodyId;
  if (!parent || !bodyId || !s.box || !s.bodyAt) return;
  const cfg0 = drawerConfigOf(shapeById(bodyId)); if (!cfg0) return;
  const raw = fresh ? new Set(childPanelsOf(bodyId).map(p => p.geometry?.uuid)) : null;
  const cfg = instanceConfig(cfg0, rail);
  let regen = false;   // bu çağrıda gövde baştan üretildi mi (ayar ya da ölçü): delikler o üretimde zaten kesildi
  if (cfg !== cfg0) {
    const b = shapeById(bodyId)!;
    useAppStore.getState().updateShape(bodyId, { parameters: { ...b.parameters, drawerBox: cfg } });
    await applyDrawerBox(bodyId, cfg);
    regen = true;
    // RAYA AYARLANMIŞ HAM KASA: ölçü henüz kütüphanedeki. Aynı kasa + aynı ray ayarının başka ölçüsü gerektiğinde buradan başlanır.
    const snap = fresh ? snapshotBody(bodyId) : null;
    if (snap) { if (_cfgSnaps.size >= 24) _cfgSnaps.delete(_cfgSnaps.keys().next().value as string); _cfgSnaps.set(cfgSnapKey(box, rail), snap); }
  }
  if (await resizeDrawerBody(bodyId, { w: s.box.w, h: s.box.h, d: s.box.d })) regen = true;
  await whenRebuildIdle(bodyId);
  // Dolap, kasa ayarlanırken (yukarıdaki beklemeler sürerken) taşınmış / dönmüş olabilir: yer dolabın ŞİMDİKİ dönüşümünden hesaplanır
  // (baştaki `parent` o anın kopyasıdır — onunla hesaplanınca kasa dolabın eski yerine yazılıyordu).
  const at = bodyWorldAt(shapeById(unit.shapeId) ?? parent, s), now = shapeById(bodyId); if (!now) return;
  const near = (a: readonly number[], b: readonly number[], e: number) => a.every((x, i) => Math.abs(x - b[i]) < e);
  if (!near(now.position, at.position, 0.005) || !near(now.rotation, at.rotation, 1e-6)) useAppStore.getState().updateShape(bodyId, { position: at.position, rotation: at.rotation });
  // Ham levhası kalan panel varsa (ayar da ölçü de değişmedi) üretim burada bir kez. Gövde bu çağrıda zaten üretildiyse kanca / kasa yanı
  // delikleri o üretimde kesildi (çekmece kaydı üretimden önce yazılır): ikinci bir "yalnız delikler" geçişi yapılmaz.
  if (applyRailTrims(bodyId, rail) || (raw && childPanelsOf(bodyId).some(p => raw.has(p.geometry?.uuid)))) await requestRebuild(bodyId);
  else if (!regen) await requestRebuild(bodyId, { connectorsOnly: true });   // yalnız delikleri değişen paneller (rayın kanca / kasa yanı delikleri değiştiyse)
  await bodyReady(bodyId);
  const done = shapeById(bodyId);
  if (done) useAppStore.getState().updateShape(bodyId, { parameters: { ...done.parameters, drawerFitSig: fitSigOf(unit, s, rail, box, at) } });
}
/** Kasa gövdesi hazır mı: üretim kuyruğu boş ve paneli eksik parça yok. `whenBodySettled`'in sessizlik penceresi burada
 *  gereksiz: kasanın bütün üretimleri bu kodun kendi istekleri ve hepsi beklendi; eksik panel varsa (başka bir iş üretecekse) uzun yola düşülür. */
async function bodyReady(bodyId: string): Promise<void> {
  await whenRebuildIdle(bodyId);
  if (useAppStore.getState().virtualFaces.some(f => f.shapeId === bodyId && !f.hasPanel && !f.plinthId)) await whenBodySettled(bodyId);
}
/* ───────── HIZLI YERLEŞİM (oturum içi önbellekler) ─────────
   Kasa gövdesinin panelleri gövde-YEREL'dir: kasanın dolaptaki yeri panelleri değiştirmez. Bu yüzden aynı biçim anahtarlı kasa bir kez
   üretilir, sonra:
     TAŞI     — yalnız yeri değişti (A / kapak / dolap): gövde yeni yerine alınır, motor çalışmaz.
     KOPYALA  — aynı kasadan bir tane daha (üst üste çekmeceler, yan dolap): üretilmiş panelleri (geometri + katı + delik kayıtları)
                yeni kimliklerle sahneye konur, motor çalışmaz. Kaynak: `_fitLive` (ayarı bitmiş gövdenin dökümü + panel kayıtları).
     ÖLÇÜLE   — aynı kasanın ölçüsü değişti (B / derinlik): duran gövde yerinde ölçülenir (tek üretim).
     KUR      — hiçbiri yoksa dökümden: paneller üretilmeden kurulur, ayar + ölçü içinde tek üretim. Raya ayarlanmış ham döküm
                (`_cfgSnaps`) varsa ondan başlanır (ayar adımı atlanır). */
type LiveSnap = BodySnapshot & { holes?: Record<string, unknown> };
const _fitLive = new Map<string, { snap: LiveSnap; shapes: Map<string, Shape> }>();
const _cfgSnaps = new Map<string, BodySnapshot>();
for (const c of [_fitLive, _cfgSnaps]) sceneCaches.add(c);
const cfgSnapKey = (box: DrawerBox, rail: DrawerRail): string =>
  JSON.stringify([box.id, box.updatedAt ?? box.createdAt, rail.type, rail.panelT, rail.bottomT, rail.type === 'wood' ? rail.grooveStart : null]);
/** Ayarı biten gövdeyi kopyalanabilir olarak saklar. Kanal / delikler işçide kesilir: yazılmaları beklenir (kopya son haliyle çoğalsın). */
async function keepFitted(key: string, bodyId: string): Promise<void> {
  await whenDecorIdle();
  const st = useAppStore.getState(), body = shapeById(bodyId, st.shapes), snap = snapshotBody(bodyId) as LiveSnap | null;
  if (!body?.geometry || !snap || fitKeyOfBody(body)?.key !== key) return;
  const shapes = new Map<string, Shape>([[body.id, body]]), holes: Record<string, unknown> = {};
  for (const p of childPanelsOf(bodyId, st.shapes)) { shapes.set(p.id, p); if (p.holes?.length) holes[p.id] = p.holes; }
  // Paneli eksik (üretilememiş) parçası olan gövde kopyalanmaz: o kasa her seferinde motorla kurulur.
  if (snap.panels.some(p => !shapes.get(p.id)?.geometry) || snap.vfs.some(v => !v.hasPanel && !v.plinthId)) return;
  snap.holes = clone(holes);
  if (_fitLive.size >= 24) _fitLive.delete(_fitLive.keys().next().value as string);
  _fitLive.set(key, { snap, shapes });
}
/** KOPYALA: saklanan gövdenin üretilmiş panelleri yeni kimliklerle sahneye konur — motor çalışmaz. Geometri / katı nesneleri paylaşılır
 *  (motor onları yerinde değiştirmez; yeniden üreten gövde kendi yeni nesnelerini yazar). */
function cloneFitted(key: string, unit: DrawerUnit, at: { position: Vec3; rotation: Vec3 }, sig: string): string | null {
  const live = _fitLive.get(key); if (!live) return null;
  const tag = newIdTag(), snap = remapSnapshot(live.snap, tag), body0 = live.shapes.get(live.snap.body.id);
  if (!body0 || snap.panels.length !== live.snap.panels.length) return null;
  const xf = () => ({ position: [...at.position] as Vec3, rotation: [...at.rotation] as Vec3 });
  const body: Shape = {
    ...body0, ...xf(), id: snap.body.id,
    parameters: { ...snap.body.parameters, drawerUnitId: unit.id, drawerHost: unit.shapeId, drawerFitSig: sig, drawerIdTag: tag },
  };
  const panels: Shape[] = [];
  for (let i = 0; i < snap.panels.length; i++) {
    const p0 = live.shapes.get(live.snap.panels[i].id), id = snap.panels[i].id; if (!p0) return null;
    panels.push({ ...p0, ...xf(), id, parameters: snap.panels[i].parameters as Shape['parameters'], holes: snap.holes?.[id] as Shape['holes'] });
  }
  for (const p of panels) sceneSwap.still.add(p.id);
  const mute = !sceneSwap.muted;
  if (mute) sceneSwap.muted = true;   // panel kümesi izleyicisi üretim istemesin: paneller zaten üretilmiş
  try {
    useAppStore.setState(x => ({
      shapes: [...x.shapes, body, ...panels], virtualFaces: [...x.virtualFaces, ...snap.vfs],
      panelGroups: [...x.panelGroups, ...snap.panelGroups], doorGroups: [...x.doorGroups, ...snap.doorGroups],
      backGroups: [...x.backGroups, ...snap.backGroups], plinthSets: [...x.plinthSets, ...snap.plinthSets],
    }));
  } finally { if (mute) sceneSwap.muted = false; }
  return body.id;
}
const setUnitBody = (unitId: string, bodyId: string | null): void =>
  useAppStore.setState(x => ({ drawerUnits: x.drawerUnits.map(u => (u.id === unitId ? { ...u, bodyId } : u)) }));
/** KUR: kasayı dökümünden yeni bir gövde olarak (yerine konmuş halde) kurar ve raya göre ayarlar. Döner: gövde kimliği. */
async function buildUnitBody(unit: DrawerUnit, s: DrawerSolve, rail: DrawerRail, box: DrawerBox): Promise<string | null> {
  const parent = shapeById(unit.shapeId);
  if (!parent || !s.bodyAt || !isBodySnapshot(box.snapshot)) return null;
  const tag = newIdTag(), snap = remapSnapshot(_cfgSnaps.get(cfgSnapKey(box, rail)) ?? box.snapshot, tag);
  snap.body.parameters = { ...snap.body.parameters, drawerUnitId: unit.id, drawerHost: unit.shapeId, drawerFitSig: undefined, drawerIdTag: tag };
  const bodyId = await restoreBody(snap, bodyWorldAt(parent, s), 'Fitting drawers', false);
  if (!bodyId) return null;
  setUnitBody(unit.id, bodyId);
  await fitUnitBody({ ...unit, bodyId }, s, rail, box, true);
  return bodyId;
}
/* ───────── GÖRÜNÜM: kasa her karede çekmecenin O ANKİ çözümünde durur ─────────
   Kasa gövdesinin asıl yeri / ölçüsü eşitlemeyle (taşı · kopyala · ölçüle · kur) birkaç yüz ms – birkaç sn sonra gelir. Bu arada dolap
   değişmişse (derinlik azaldı → kapak geri gitti) kasa eski yerinde kalıp kapaktan dışarı taşıyordu. Artık sahne kasayı ÇİZERKEN düzeltir:
     • Oturmuş kasa: panelleri imzasındaki ölçü için üretilmiştir (`drawerFitSig` → s.box). Çizim matrisi = şimdiki çözümün yeri × (yeni ölçü /
       üretildiği ölçü) × şimdiki yeri⁻¹ — kapak yürürken kasa aynı karede onunla gelir, ray boyu değişince boyu da.
     • Yeniden ölçülen / kurulan kasa (`freezeUnit`): motor panelleri birer birer değiştirirken karışık hali görünmesin diye gövde gizlenir;
       yerine BİTMİŞ eski halinin panelleri (donmuş kopya) aynı düzeltmeyle çizilir. Kurulum bitince (`thawUnit`) gerçek gövde aynı anahtarla
       döner — fark görünmez. Yeni çekmece (eski hali yok) kurulurken hiç çizilmez (panelin hayaleti durur).
   Ölçek kasanın arka-alt köşesinden: önü (kapağın iç yüzü) tam yerine gelir; kiler kasanın kendi kapağı kalınlığınca öne kaydırılır. */
type Freeze = { panels: Shape[]; dims: { w: number; h: number; d: number } | null };
const _frozen = new Map<string, Freeze>();
/** Sahne bunu dinler: donmuş kasa eklenip kalkınca yeniden çizilir. */
export const useDrawerFreeze = create<{ v: number }>(() => ({ v: 0 }));
const bumpFreeze = () => useDrawerFreeze.setState(x => ({ v: x.v + 1 }));
/** Gövdenin panellerinin üretildiği kasa ölçüsü (imzadan). */
function builtDims(body: Shape | undefined): { w: number; h: number; d: number } | null {
  try {
    const b = (JSON.parse(String(body?.parameters?.drawerFitSig ?? 'null')) as unknown[] | null)?.[3] as { w?: number; h?: number; d?: number } | null | undefined;
    return b && Number.isFinite(b.w) && Number.isFinite(b.h) && Number.isFinite(b.d) ? { w: b.w!, h: b.h!, d: b.d! } : null;
  } catch { return null; }
}
function freezeUnit(unit: DrawerUnit): void {
  const st = useAppStore.getState(), body = unitBodyOf(unit, st), dims = builtDims(body), doors = unitStandInDoorVfs(st);
  const panels = body && dims ? childPanelsOf(body.id, st.shapes).filter(p => !doors.has(String(p.parameters?.virtualFaceId))).map(p => ({ ...p })) : [];
  _frozen.set(unit.id, { panels, dims });
  bumpFreeze();
}
function thawUnit(unitId: string): void { if (_frozen.delete(unitId)) bumpFreeze(); }
/** Kasayı üretildiği ölçü / yerden (`W0`, `dims`) çekmecenin şimdiki çözümüne taşıyan çizim matrisi. Gerek yoksa (aynı) ya da çözüm yoksa null. */
function displayFix(unit: DrawerUnit, W0: THREE.Matrix4, dims: { w: number; h: number; d: number }, st: ReturnType<typeof useAppStore.getState>): THREE.Matrix4 | null {
  const s = solveDrawerUnit(unit, st), parent = shapeById(unit.shapeId, st.shapes), box = st.drawerBoxes.find(b => b.id === unit.boxId);
  if (!s.ok || !s.box || !s.bodyAt || !parent || dims.w < 1 || dims.h < 1 || dims.d < 1) return null;
  const at = bodyWorldAt(parent, s), W1 = getShapeMatrix({ position: at.position, rotation: at.rotation, scale: [1, 1, 1] });
  const kx = s.box.w / dims.w, ky = s.box.h / dims.h, kz = s.box.d / dims.d;
  const shift = box && box.config.kind === 'pantry' && box.config.door.on ? box.config.door.thickness : 0;
  const S = new THREE.Matrix4().makeScale(kx, ky, kz).setPosition(0, 0, shift * (1 - kz));
  const M = W1.multiply(S).multiply(W0.clone().invert());
  return M.elements.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-6) ? null : M;
}
export interface DrawerDisplay {
  /** çizilmeyecek kasa gövdeleri (ve panelleri): kurulumu süren çekmeceler */ hidden: Set<string>;
  /** kasa gövdesi → çizim matrisi (dünyada, gövdenin kendi dönüşümünün önüne) */ fix: Map<string, THREE.Matrix4>;
  /** kurulum sürerken gövdenin yerine çizilen bitmiş eski paneller */ frozen: Array<{ shape: Shape; fix: THREE.Matrix4 | null }>;
}
const NO_DISPLAY: DrawerDisplay = { hidden: new Set(), fix: new Map(), frozen: [] };
export function drawerDisplay(st = useAppStore.getState()): DrawerDisplay {
  if (!st.drawerUnits.length) return NO_DISPLAY;
  const out: DrawerDisplay = { hidden: new Set(), fix: new Map(), frozen: [] };
  for (const u of st.drawerUnits) {
    const fr = _frozen.get(u.id);
    if (!fr) {
      const body = unitBodyOf(u, st), dims = builtDims(body);
      const m = body && dims ? displayFix(u, getShapeMatrix(body), dims, st) : null;
      if (body && m) out.fix.set(body.id, m);
      continue;
    }
    for (const x of st.shapes) if (x.type !== 'panel' && x.parameters?.drawerUnitId === u.id) out.hidden.add(x.id);
    for (const p of fr.panels) {
      // Panel üst gövdenin dönüşümüyle çizilir: gövde duruyorsa onunki (kurulum sırasında yer değiştirebilir), kalktıysa panelin kendi kopyası.
      const host = shapeById(String(p.parameters?.parentShapeId ?? ''), st.shapes) ?? p;
      out.frozen.push({ shape: p, fix: fr.dims ? displayFix(u, getShapeMatrix(host), fr.dims, st) : null });
    }
  }
  return out;
}
/** Çekmecenin kasasını çözüme getirir — EN UCUZ yoldan (taşı · kopyala · ölçüle · kur; bkz. HIZLI YERLEŞİM). Döner: gövde kimliği. */
async function settleUnitBody(unit: DrawerUnit, s: DrawerSolve, rail: DrawerRail, box: DrawerBox): Promise<string | null> {
  const parent = shapeById(unit.shapeId); if (!parent || !s.bodyAt || !s.box) return null;
  const at = bodyWorldAt(parent, s), sig = fitSigOf(unit, s, rail, box, at), key = fitSnapKey(box, rail, s), body = unitBodyOf(unit), have = fitKeyOfBody(body);
  if (body && have?.key === key) {   // TAŞI
    if (body.parameters?.drawerFitSig !== sig) useAppStore.getState().updateShape(body.id, { position: at.position, rotation: at.rotation, parameters: { ...body.parameters, drawerFitSig: sig } });
    return body.id;
  }
  if (_fitLive.has(key)) {   // KOPYALA
    const id = cloneFitted(key, unit, at, sig);
    if (id) { setUnitBody(unit.id, id); dropUnitBody(unit.bodyId); return id; }   // önce kayıt yeni gövdeye bağlanır: gövdesi silinen çekmece kaydı da silinir
  }
  let bodyId: string | null;
  // Uzun yollar: gövde kurulum boyunca gizli, yerine bitmiş eski hali (yeni yerinde, yeni ölçüsünde) çizilir — bkz. GÖRÜNÜM.
  freezeUnit(unit);
  try {
    if (body && have && have.boxId === box.id && have.stamp === (box.updatedAt ?? box.createdAt)) { await fitUnitBody(unit, s, rail, box); bodyId = body.id; }   // ÖLÇÜLE
    else { setUnitBody(unit.id, null); dropUnitBody(unit.bodyId); bodyId = await buildUnitBody({ ...unit, bodyId: null }, s, rail, box); }   // KUR
  } finally { thawUnit(unit.id); }
  if (bodyId) await keepFitted(key, bodyId);
  return bodyId;
}
/** Çekmecenin kasa gövdesini (panelleri, VF'leri, gruplarıyla) sahneden kaldırır. */
function dropUnitBody(bodyId: string | null): void {
  if (!bodyId) return;
  const st = useAppStore.getState();
  if (shapeById(bodyId, st.shapes)) st.deleteShape(bodyId);
  useAppStore.setState(x => ({ virtualFaces: x.virtualFaces.filter(f => f.shapeId !== bodyId) }));
}
/** Dolaba yerleşmiş kasaların TEMSİLİ kapakları (standart / sink kasada kapak yuvası dolabın kapağını temsil eder): sahnede çizilmez —
 *  yerinde dolabın gerçek çekmece kapağı durur. Kiler kasanın gizli kapağı gerçek parçadır, çizilir. */
export function unitStandInDoorVfs(st = useAppStore.getState()): Set<string> {
  const out = new Set<string>();
  for (const u of st.drawerUnits) {
    const cfg = u.bodyId ? drawerConfigOf(shapeById(u.bodyId, st.shapes)) : null;
    if (!cfg || !drawerDoorStandIn(cfg)) continue;
    for (const vf of st.virtualFaces) if (vf.shapeId === u.bodyId && vf.drawerPart === 'door') out.add(vf.id);
  }
  return out;
}
/** Kasa gövdesinin (ya da panelinin) bağlı olduğu dolap: sahnede kasaya tık dolabı seçer. */
export const drawerUnitHost = (s: { parameters?: Record<string, unknown> } | null | undefined): string | null => (s?.parameters?.drawerHost as string | undefined) ?? null;
export const drawerUnitsOf = (shapeId: string, st = useAppStore.getState()): DrawerUnit[] => st.drawerUnits.filter(u => u.shapeId === shapeId);
export async function removeDrawerUnit(unitId: string, rebuildHost = true): Promise<void> {
  const st = useAppStore.getState(), unit = st.drawerUnits.find(u => u.id === unitId); if (!unit) return;
  dropUnitBody(unit.bodyId);
  useAppStore.setState(x => ({ drawerUnits: x.drawerUnits.filter(u => u.id !== unitId) }));
  if (rebuildHost && shapeById(unit.shapeId)) await requestRebuild(unit.shapeId, { connectorsOnly: true });   // ray delikleri kalkar (yalnız o paneller)
}
let fitBusy = false;
/** AYARLARI UYGULA: bekleyen (yeni / değişmiş) her çekmecenin ray çifti + kasası kurulur. Yalnız kullanıcı onaylayınca çağrılır (paneldeki
 *  "Apply" / Enter — Goker: ölçü yazarken her değişiklikte kurmak yavaşlatıyordu; önizleme anlık, sahneye uygulama onayla). Kasa en
 *  ucuz yoldan gelir (`settleUnitBody`); ray delikleri için dolabın YALNIZ deliği değişen panelleri (iki yan) yenilenir — bütün dolap değil. */
export async function placeDrawers(): Promise<{ placed: number; errors: string[] }> {
  const st0 = useAppStore.getState(), fit = st0.drawerFit;
  if (!fit || fitBusy) return { placed: 0, errors: [] };
  const rows = solveDrawerFit(fit, st0).filter(r => r.dirty);
  if (!rows.length) return { placed: 0, errors: [] };
  fitBusy = true;
  const errors: string[] = [], done: string[] = [];
  let placed = 0;
  try {
    await withEngineSession('Fitting drawers', async () => {
      // 1) KAYITLAR: yerleşecek her çekmece önce yazılır (dolabın ray delikleri ve kasanın kanca delikleri bu kayıtlardan okunur).
      type Job = { unit: DrawerUnit; front: DrawerFrontInfo; plan: DrawerPlan; solve: DrawerSolve; rail: DrawerRail; box: DrawerBox };
      const jobs: Job[] = [];
      for (const { front, plan, solve } of rows) {
        const st = useAppStore.getState(), rail = st.drawerRails.find(r => r.id === plan.railId), box = st.drawerBoxes.find(b => b.id === plan.boxId);
        // Rayı / kasası eksik ya da yerleşemeyen (kapağı aşan, panele çarpan, sığmayan) çekmece atlanır: nedeni panelde ve yan görünüşte yazar.
        if (!rail || !box || !solve.ok) continue;
        if (!isBodySnapshot(box.snapshot)) { errors.push(`${front.label}: open "${box.name}" under Accessories › Drawer box and save it once`); continue; }
        // Kapağın çekmecesi varsa KAYDI yerinde güncellenir (kasa gövdesi elden geldiğince korunur: taşınır / ölçülenir).
        const old = st.drawerUnits.find(u => u.id === front.unit?.id);
        const unit: DrawerUnit = {
          id: old?.id ?? genId('dru'), shapeId: fit.shapeId, doorGroupId: front.groupId, leafId: front.leafId, railId: rail.id, boxId: box.id, frontBottom: plan.frontBottom,
          boxHeight: Math.max(30, plan.boxHeight ?? box.size.h), maxLength: plan.maxLength, bodyId: old?.bodyId ?? null, createdAt: old?.createdAt ?? Date.now(),
        };
        useAppStore.setState(x => ({ drawerUnits: old ? x.drawerUnits.map(u => (u.id === unit.id ? unit : u)) : [...x.drawerUnits, unit] }));
        jobs.push({ unit, front, plan, solve, rail, box });
      }
      // 2) DOLABIN RAY DELİKLERİ (yalnız deliği değişen yan paneller) kasalar kurulurken AYNI ANDA kesilir — eskiden kasalardan sonra sırayla.
      const holes = jobs.length ? requestRebuild(fit.shapeId, { connectorsOnly: true }) : null;
      // 3) KASALAR: en ucuz yoldan (taşı · kopyala · ölçüle · kur). Aynı ölçüdeki ikinci, üçüncü kasa ilkinden kopyalanır.
      let dropped = false;
      for (const { unit, front, plan, solve, rail, box } of jobs) {
        let ok = false;
        try { ok = !!(await settleUnitBody(useAppStore.getState().drawerUnits.find(u => u.id === unit.id) ?? unit, solve, rail, box)); }
        catch (e) { console.warn('[YAGO][ÇEKMECE] yerleştirme hatası:', e); }
        // gizli (kiler) çekmece "son kullanılan" olarak saklanmaz — yoksa sonraki normal çekmece de kiler rayı / kasasıyla başlıyordu
        if (ok) { placed++; done.push(front.leafId); if (!front.inner && !railIsInner(rail) && box.config.kind !== 'pantry') rememberFit(plan); }
        else { errors.push(`${front.label}: the drawer box could not be built`); await removeDrawerUnit(unit.id, false); dropped = true; }
      }
      if (holes) await holes;
      if (dropped) await requestRebuild(fit.shapeId, { connectorsOnly: true });   // kurulamayan çekmecenin delikleri geri kapanır
      await whenRebuildIdle(fit.shapeId);
    });
  } finally { fitBusy = false; }
  // Kurulan çekmecelerin bekleyen ayarı kalkar (artık yerleşmiş ayar o); kurulamayanlarınki durur.
  const cur = useAppStore.getState().drawerFit;
  if (cur && cur.groupId === fit.groupId) useAppStore.getState().patchDrawerFit({ plans: Object.fromEntries(Object.entries(cur.plans).filter(([k]) => !done.includes(k))) });
  // Dolap seçili kalsın (kasa gövdeleri sahneye eklenirken seçim değişmemeli).
  if (useAppStore.getState().selectedShapeId !== fit.shapeId && shapeById(fit.shapeId)) useAppStore.setState({ selectedShapeId: fit.shapeId });
  return { placed, errors };
}

/* TEK TIKLA ÇEKMECE (Goker, 24 Ara 2026 — "detail kısmından yan sayfaya girmesi insanların gözünü korkutuyor"): kapak kartındaki "Fit drawers"
   düğmesi, bu karttaki HENÜZ ÇEKMECESİ OLMAYAN bütün çekmece kapaklarına kendiliğinden gelen rayı (yıldızlı → son kullanılan → ilk) ve o rayın
   kasasını, panelden kurtaran başlangıç ölçüleriyle kurar — yan panel hiç açılmaz. Yan panel ("Adjust") yalnız farklı ray / kasa / ölçü isteyene
   kalır. Sığmayan çekmece kurulmaz; kaç tanesinin sığmadığı döner (şerit "Adjust"e yönlendirir). */
export async function fitDrawersQuick(shapeId: string, groupId: string, label?: string): Promise<{ placed: number; errors: string[]; unfit: number }> {
  const none = { placed: 0, errors: [] as string[], unfit: 0 }, get = useAppStore.getState;
  if (get().drawerFit || fitBusy || get().drawerSampleBusy) return none;
  if (drawerSamplesNeeded()) await ensureDrawerSamples();
  if (get().drawerFit || !shapeById(shapeId) || !get().doorGroups.some(g => g.id === groupId)) return none;
  beginDrawerFit(shapeId, groupId, label);
  get().patchDrawerFit({ quiet: true });
  try {
    // Seçilen rayın tipinde kasa yoksa (ör. metal yanaklı ray, yalnız ahşap kasa var) örneği eklenir; eksik alanlar dolar.
    if (drawerSamplesNeeded()) await ensureDrawerSamples();
    const fit = get().drawerFit; if (!fit?.quiet) return none;
    const fronts = fitFrontsOf(fit), todo = fronts.filter(f => !f.unit);
    if (!todo.length) return none;
    takePicks(fit, fronts, todo.map(f => f.key), { ...refOf(todo[0]), single: todo.length === 1 });
    const now = get().drawerFit!, unfit = solveDrawerFit(now).filter(x => x.dirty && !x.solve.ok).length;
    const res = await placeDrawers();
    return { ...res, unfit };
  } finally { if (get().drawerFit?.quiet) get().setDrawerFit(null); }
}

/** BEKLEYEN AYARLARDAN VAZGEÇ: değişmiş çekmeceler yerleşmiş hallerine döner, henüz kurulmamış yeni çekmeceler kalkar (seçimden de çıkar). */
export function discardDrawerFit(): void {
  const st = useAppStore.getState(), fit = st.drawerFit; if (!fit) return;
  const fronts = fitFrontsOf(fit, st), pend = new Set(solveDrawerFit(fit, st).filter(r => r.dirty).map(r => r.front.leafId));
  if (!pend.size) return;
  const keep = (leafId: string) => !!fronts.find(f => f.leafId === leafId)?.unit;
  st.patchDrawerFit({
    plans: Object.fromEntries(Object.entries(fit.plans).filter(([k]) => !pend.has(k))),
    picks: fit.picks.filter(p => !pend.has(p.leafId) || keep(p.leafId)),
    last: fit.last && pend.has(fit.last.leafId) && !keep(fit.last.leafId) ? null : fit.last,
  });
}

// ───────── EŞİTLEME: dolap her üretildiğinde çekmeceleri yeniden çözer; değişen kasa gövdesini ayarlar ─────────
const _syncBusy = new Set<string>(), _syncAgain = new Set<string>();
/** Süren çekmece eşitlemeleri (çizim açılırken) bitsin. */
export async function whenUnitsSynced(timeoutMs = 60000): Promise<void> { for (const t0 = Date.now(); _syncBusy.size && Date.now() - t0 < timeoutMs;) await new Promise(r => setTimeout(r, 25)); }
/** PanelEngine her gövde üretiminin sonunda çağırır. Kapağı / rayı / kasası kalkan çekmece silinir; ölçüsü ya da yeri değişen kasa
 *  gövdesi yeniden ayarlanır (iş arka planda; dolabın üretimini bekletmez). */
export function syncDrawerUnits(parentId: string): void {
  if (fitBusy || !useAppStore.getState().drawerUnits.some(u => u.shapeId === parentId)) return;
  if (_syncBusy.has(parentId)) { _syncAgain.add(parentId); return; }
  _syncBusy.add(parentId);
  setTimeout(() => {
    void runUnitSync(parentId).catch(e => console.warn('[YAGO][ÇEKMECE] eşitleme hatası:', e)).finally(() => {
      _syncBusy.delete(parentId);
      if (_syncAgain.delete(parentId)) syncDrawerUnits(parentId);
    });
  }, 0);
}
async function runUnitSync(parentId: string): Promise<void> {
  adoptMovedRails();   // kaldırılmış örnek rayla kayıtlı çekmece (eski proje) silinmesin: önce marka rayına alınır
  await whenRebuildIdle(parentId);
  let removed = false;
  for (const u0 of drawerUnitsOf(parentId)) {
    const st = useAppStore.getState(), unit = st.drawerUnits.find(x => x.id === u0.id); if (!unit) continue;
    const rail = st.drawerRails.find(r => r.id === unit.railId), box = st.drawerBoxes.find(b => b.id === unit.boxId);
    const front = drawerFrontsOf(parentId, st).find(f => f.groupId === unit.doorGroupId && f.leafId === unit.leafId);
    if (!rail || !box || !front) { await removeDrawerUnit(unit.id, false); removed = true; continue; }
    const s = solveDrawerUnit(unit, st), parent = shapeById(parentId, st.shapes);
    if (!s.ok || !s.bodyAt || !parent) continue;   // sığmıyor: kasa olduğu gibi kalır, listede uyarı görünür
    const at = bodyWorldAt(parent, s), body = unitBodyOf(unit, st), sig = fitSigOf(unit, s, rail, box, at);
    if (body && body.parameters?.drawerFitSig === sig) continue;
    // Yalnız yeri değişti (dolap taşındı / döndü, kapak kaydı): motor oturumu açılmadan yerinde güncellenir — bekleme yok.
    if (body && fitKeyOfBody(body)?.key === fitSnapKey(box, rail, s)) { await settleUnitBody(unit, s, rail, box); continue; }
    // En ucuz yoldan: yalnız yeri değiştiyse taşınır; ölçüsü değiştiyse yerinde ölçülenir; kütüphanedeki kasa değiştiyse (ya da gövde yoksa)
    // dökümden yeniden kurulur — hazırı varsa kopyalanır.
    await withEngineSession('Fitting drawers', () => settleUnitBody(unit, s, rail, box));
  }
  if (removed && shapeById(parentId)) await requestRebuild(parentId, { connectorsOnly: true });   // kalkan rayın delikleri (yalnız o paneller)
}
/* ÇEKMECEYİ KALDIRMA YOLU = KAPAĞIN TİPİ: kapak çekmece olmaktan çıkınca (ya da kapak grubu silinince) arkasındaki ray + kasa hemen kalkar,
   delikleri kapanır (yalnız o paneller). Tip değişimi dolabı her zaman yeniden üretmez; bu yüzden kapak ağaçları burada izlenir. Atölye /
   örnek kasa kurulurken (sahne kenara alınmış) dokunulmaz. */
let _sweepQueued = false;
function sweepOrphanUnits(): void {
  _sweepQueued = false;
  const st = useAppStore.getState();
  if (fitBusy || busy || stash || st.drawerEdit || st.drawerSampleBusy) return;
  for (const u of st.drawerUnits) {
    if (!shapeById(u.shapeId, st.shapes)) continue;
    const g = st.doorGroups.find(x => x.id === u.doorGroupId);
    if (g && doorLeaves(g.tree).some(l => l.id === hostLeafOf(u.leafId) && l.type === 'drawer')) continue;
    void removeDrawerUnit(u.id, true).catch(e => console.warn('[YAGO][ÇEKMECE] çekmece kaldırılamadı:', e));
  }
}
useAppStore.subscribe((st, prev) => {
  if (st.doorGroups === prev.doorGroups || !st.drawerUnits.length || _sweepQueued) return;
  _sweepQueued = true;
  setTimeout(sweepOrphanUnits, 0);
});
/** Kütüphane değişti (ray / kasa): onu kullanan çekmecelerin dolapları yeniden üretilir → delikler + kasa gövdeleri güncellenir. */
export function refreshDrawerHosts(match: (u: DrawerUnit) => boolean): void {
  const hosts = new Set(useAppStore.getState().drawerUnits.filter(match).map(u => u.shapeId));
  for (const id of hosts) if (shapeById(id)) void requestRebuild(id);
}

// ═════════════════════════════════════ İÇ ÇEKMECE BÖLMESİ — hacimden çekmece (Assembly › Inner drawers) ═════════════════════════════════════
/* Menteşeli kapağın arkasındaki hacme çekmece (Goker, 13 Ara 2026). Ray dolabın yan paneline bağlanırsa kasa menteşeye / açık kapağın kenarına
   takılır; sektörde çözüm rayı menteşe payı kadar içeri almaktır: ara parça (25 mm), DİKME ya da hacme oturan İLAVE KABİN; kalan boşluğu önden
   KAPAMA kapatır. Bölme sıradan parçalardan KURULUR (her biri listede kendi satırı, kendi kartı; rolleri Panel rules › Inner drawers):
     dikme / ilave kabin yanı  — dikme grubu (1 üye): yan panelden `gap` içeride (kilitli boşluk), önü `recess` geride, arkası `backShort` kısa
     ilave kabin üstü / altı   — iki yanın arasında raf grubu (hacmin üstünden / altından `gapTop` / `gapBottom`)
     kapama                    — 'between': dikme ile yan panelin arasında, önlerin hizasından `fillerRecess` geride duran şerit ·
                                 'front': önlerle AYNI hizada, dikmenin kenarını da örten şerit (dikme kapama kalınlığı kadar geride durur)
                                 'L' biçimde yan panele yaslı `fillerReturn` derinliğinde dönüş parçası eklenir
     çekmece önleri            — dikmelerin (ilave kabinde üst / alt panelin de) arasında İÇ kapak grubu, `count` çekmece yaprağı (DoorGroup.bay)
   Çekmecelerin kendisi her zamanki çekmece panelinden yerleşir (ray dikmeye bağlanır: çözüm yan sınırı kapağın arkasındaki panelden okur). */
const BAY_NUM = (v: unknown, d: number, lo: number, hi: number): number => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
const BAY_RAIL = (r: Partial<RailSpec> | undefined, d: RailSpec): RailSpec => ({
  kind: r?.kind === 'horizontal' || r?.kind === 'vertical' ? r.kind : 'none', size: BAY_NUM(r?.size, d.size, 10, 600), setback: BAY_NUM(r?.setback, 0, 0, 600),
  ...(r?.join === 'rail' ? { join: 'rail' as const } : {}),
});
/** Üst / alt yüz (eski kayıtta yalnız `cabTop` / `cabBottom` anahtarı vardı → tam panel var / yok). */
const BAY_FACE = (r: Partial<QuickBodyRails> | undefined, legacyPanel: unknown, d: QuickBodyRails): QuickBodyRails => ({
  panel: typeof r?.panel === 'boolean' ? r.panel : legacyPanel !== false, front: BAY_RAIL(r?.front, d.front), rear: BAY_RAIL(r?.rear, d.rear), backRel: 'groove',
});
const BAY_DRAWER = (p: Partial<BayDrawerPlan> | null | undefined): BayDrawerPlan | null => (!p ? null : {
  railId: typeof p.railId === 'string' ? p.railId : null, boxId: typeof p.boxId === 'string' ? p.boxId : null, gap: BAY_NUM(p.gap, DRAWER_CLEAR, 0, 400),
  boxHeight: p.boxHeight != null && Number.isFinite(Number(p.boxHeight)) ? Math.max(30, Number(p.boxHeight)) : null,
  maxLength: p.maxLength != null && Number.isFinite(Number(p.maxLength)) ? Number(p.maxLength) : null,
});
/** Boşluk o yanda mı (önden bakışa göre) · o yanın etkin boşluğu (yoksa 0). */
export const baySideOn = (c: Pick<DrawerBayConfig, 'sides'>, left: boolean): boolean => c.sides === 'both' || c.sides === (left ? 'left' : 'right');
export const bayGap = (c: Pick<DrawerBayConfig, 'sides' | 'gapL' | 'gapR'>, left: boolean): number => (baySideOn(c, left) ? (left ? c.gapL : c.gapR) : 0);
const BAY_FILL = (v: unknown, r: Partial<DrawerBayConfig>): BayFillerShape => {
  if (v === 'none' || v === 'flat' || v === 'L') return v;
  const old = r as { filler?: string; fillerShape?: string };
  return old.filler === 'none' ? 'none' : old.fillerShape === 'L' ? 'L' : 'flat';
};
/** O yanın kapaması (yalnız boşluklu yanda; yoksa 'none'). */
export const bayFill = (c: Pick<DrawerBayConfig, 'sides' | 'fillerL' | 'fillerR'>, left: boolean): BayFillerShape => (baySideOn(c, left) ? (left ? c.fillerL : c.fillerR) : 'none');
export function normalizeBay(c: Partial<DrawerBayConfig> | null | undefined): DrawerBayConfig {
  const r = c ?? {}, d = BAY_DEFAULTS, old = r as { cabTop?: unknown; cabBottom?: unknown; gap?: number };
  const J = (k: CornerKey): JoinPass => (r.joins?.[k] === 'horiz' ? 'horiz' : 'side');
  return {
    // eski kayıt: mode left / right / both = dikme + o yanlar · cabinet = iki yan
    mode: r.mode === 'cabinet' ? 'cabinet' : 'upright',
    sides: r.sides === 'left' || r.sides === 'right' || r.sides === 'both' || r.sides === 'none' ? r.sides
      : (r.mode as string) === 'right' ? 'right' : (r.mode as string) === 'both' || r.mode === 'cabinet' ? 'both' : 'left',
    recess: BAY_NUM(r.recess, d.recess, 0, 300), gapL: BAY_NUM(r.gapL ?? old.gap, d.gapL, 0, 400), gapR: BAY_NUM(r.gapR ?? old.gap, d.gapR, 0, 400), backShort: BAY_NUM(r.backShort, d.backShort, 0, 600), thickness: BAY_NUM(r.thickness, d.thickness, 8, 40),
    // ilave kabinde önden kapama yok: önler kabinin içine gömülüdür, kapama arada durur
    // eski kayıt: filler 'none' = iki yan kapamasız · fillerShape iki yana birden
    // önden (Flush) kapama yalnız INSET önlerde: overlay önde ön zaten dikmenin kenarını örter
    filler: r.filler === 'front' && r.mode !== 'cabinet' && r.front !== 'overlay' ? 'front' : 'between', fillerL: BAY_FILL(r.fillerL, r), fillerR: BAY_FILL(r.fillerR, r),
    fillerRecess: BAY_NUM(r.fillerRecess, d.fillerRecess, 0, 300), fillerReturn: BAY_NUM(r.fillerReturn, d.fillerReturn, 20, 500), fillerReturnAt: r.fillerReturnAt === 'upright' ? 'upright' : 'side',
    top: BAY_FACE(r.top, old.cabTop, d.top), bottom: BAY_FACE(r.bottom, old.cabBottom, d.bottom), joins: { tl: J('tl'), tr: J('tr'), bl: J('bl'), br: J('br') },
    gapTop: BAY_NUM(r.gapTop, d.gapTop, 0, 600), gapBottom: BAY_NUM(r.gapBottom, d.gapBottom, 0, 600),
    count: Math.round(BAY_NUM(r.count, d.count, 1, 12)), drawer: BAY_DRAWER(r.drawer),
    front: r.front === 'overlay' ? 'overlay' : 'inset',   // alan yoksa (eski kayıt) inset; yeni taslak BAY_DEFAULTS'tan overlay alır
  };
}
/** İLAVE KABİNİN KARKASI hızlı gövde ayarı olarak: temsili dolap çizimi (Assembly › TopBottomBlock) ve köşe kuralları (effectiveJoins) aynı kodu okur.
 *  Taban düz, arkalık / ayak / baza yok. */
export function bayCarcass(c: Pick<DrawerBayConfig, 'thickness' | 'joins' | 'top' | 'bottom'>): QuickBodyConfig {
  return {
    ...DEFAULT_QUICK_BODY, base: 'plain', thickness: c.thickness, joins: { ...c.joins }, legs: { ...DEFAULT_QUICK_BODY.legs, count: 0 },
    back: { ...DEFAULT_QUICK_BODY.back, enabled: false }, top: c.top, bottom: c.bottom, backRef: 'body',
  };
}
/** İLAVE KABİNİN PARÇALARI — hacmin kendi ölçüsünde (x: önden bakışta soldan 0..w · y: alttan 0..h · z: hacmin önünden içeri 0..depth). Önizleme ve
 *  kurulum aynı listeyi okur. Kurallar hızlı gövdenin temsili dolabıyla aynıdır (miniCabinetModel): panelli yüzde kayıt panelin iç tarafına istiflenir;
 *  panelsiz yüzde iki kayıt da yataysa köşe birleşimi seçilir (kayıt yanların üstünden geçebilir); dikey kayıt `join: 'rail'` ile paneli geçer.
 *  `fix` = ölçüsü sabit kalan boyut (yatay kayıtta en, dikeyde yükseklik) · `hold` = o boyutta yerinde duran uç. */
export interface BayCabPart {
  key: string; name: string; type: PanelTypeId; /** shelf = yatay levha (kalınlık y) · cross = önde / arkada dik duran levha (kalınlık z) · side = kabin yanı (kalınlık x) */ orient: 'shelf' | 'cross' | 'side';
  x0: number; x1: number; y0: number; y1: number; z0: number; z1: number;
  fix?: { axis: 'x' | 'y' | 'z'; hold: 'min' | 'max'; value: number };
}
export interface BayCabinet { parts: BayCabPart[]; /** çekmece önlerinin alt / üst sınırı (y) · sınırı veren parçaların anahtarları */ yLo: number; yHi: number; bounds: string[] }
export function bayCabinetParts(c: DrawerBayConfig, w: number, h: number, depth: number): BayCabinet {
  const t = c.thickness, j = effectiveJoins(bayCarcass(c));
  // overlay önde kabinin önü önün kalınlığı kadar GERİDE: önler kabinin yanlarına / altına / üstüne basar
  const X0 = bayGap(c, true), X1 = w - bayGap(c, false), Y0 = c.gapBottom, Y1 = h - c.gapTop, Z0 = c.recess + (c.front === 'overlay' ? BAY_FRONT_T : 0), Z1 = depth - c.backShort;
  const parts: BayCabPart[] = [], bounds = ['left', 'right'];
  parts.push({ key: 'left', name: 'Inner cabinet side', type: 'bayCabSide', orient: 'side', x0: X0, x1: X0 + t, y0: Y0 + (j.bl === 'horiz' ? t : 0), y1: Y1 - (j.tl === 'horiz' ? t : 0), z0: Z0, z1: Z1 });
  parts.push({ key: 'right', name: 'Inner cabinet side', type: 'bayCabSide', orient: 'side', x0: X1 - t, x1: X1, y0: Y0 + (j.br === 'horiz' ? t : 0), y1: Y1 - (j.tr === 'horiz' ? t : 0), z0: Z0, z1: Z1 });
  const lim = { top: h, bottom: 0 };
  for (const face of ['bottom', 'top'] as const) {
    const r = c[face], top = face === 'top', off = r.panel ? t : 0, jl = top ? j.tl : j.bl, jr = top ? j.tr : j.br, Face = top ? 'top' : 'bottom';
    const passes = (pos: 'front' | 'rear') => r.panel && r[pos].kind === 'vertical' && r[pos].join === 'rail';
    const yb = (lo: number, hi: number) => (top ? { y0: Y1 - hi, y1: Y1 - lo } : { y0: Y0 + lo, y1: Y0 + hi });   // yüzün kenarından içeri [lo, hi]
    if (r.panel) {
      parts.push({ key: face, name: `Inner cabinet ${Face}`, type: top ? 'bayCabTop' : 'bayCabBottom', orient: 'shelf', x0: jl === 'horiz' ? X0 : X0 + t, x1: jr === 'horiz' ? X1 : X1 - t, ...yb(0, t),
        z0: Z0 + (passes('front') ? r.front.setback + t : 0), z1: Z1 - (passes('rear') ? r.rear.setback + t : 0) });
      lim[face] = top ? Y1 - t : Y0 + t;
      bounds.push(face);
    } else lim[face] = top ? h : 0;
    for (const pos of ['front', 'rear'] as const) {
      const sp = r[pos]; if (sp.kind === 'none') continue;
      const front = pos === 'front', key = `${face}-${pos}`, name = `Inner cabinet ${Face} ${pos} traverse`;
      let p: BayCabPart;
      if (sp.kind === 'horizontal') {
        const size = Math.min(sp.size, Math.max(10, Z1 - Z0 - sp.setback)), pass = !r.panel;
        p = { key, name, type: 'bayCabRailH', orient: 'shelf', x0: pass && jl === 'horiz' ? X0 : X0 + t, x1: pass && jr === 'horiz' ? X1 : X1 - t, ...yb(off, off + t),
          z0: front ? Z0 + sp.setback : Z1 - sp.setback - size, z1: front ? Z0 + sp.setback + size : Z1 - sp.setback, fix: { axis: 'z', hold: front ? 'min' : 'max', value: size } };
      } else {
        const o = passes(pos) ? 0 : off, size = Math.min(sp.size, Math.max(10, Y1 - Y0 - o));
        p = { key, name, type: 'bayCabRailV', orient: 'cross', x0: X0 + t, x1: X1 - t, ...yb(o, o + size),
          z0: front ? Z0 + sp.setback : Z1 - sp.setback - t, z1: front ? Z0 + sp.setback + t : Z1 - sp.setback, fix: { axis: 'y', hold: top ? 'max' : 'min', value: size } };
      }
      parts.push(p);
      // Öndeki kayıt (ön hizadaysa) çekmece önlerinin sınırıdır: önler onun altında / üstünde biter.
      if (front && sp.setback < 1) {
        lim[face] = top ? p.y0 : p.y1;
        if (!bounds.includes(key)) bounds.push(key);
        const i = bounds.indexOf(face); if (i >= 0) bounds.splice(i, 1);
      }
    }
  }
  return { parts, yLo: lim.bottom, yHi: lim.top, bounds };
}
/** Sihirbazın çekmece ayarı → kütüphanedeki ray + aynı tipte kasa (ray seçilmemişse ya da o tipte kasa yoksa null). */
export function bayDrawerOf(c: Pick<DrawerBayConfig, 'drawer'>, st = useAppStore.getState()): { rail: DrawerRail; box: DrawerBox; plan: BayDrawerPlan } | null {
  const p = c.drawer, rail = p?.railId ? st.drawerRails.find(r => r.id === p.railId) : null; if (!p || !rail) return null;
  const bt = railBoxType(rail.type), box = st.drawerBoxes.find(b => b.id === p.boxId && b.config.type === bt) ?? st.drawerBoxes.find(b => b.config.type === bt);
  return box ? { rail, box, plan: p } : null;
}
/** Sihirbazın BAŞLANGIÇ çekmece ayarı: çekmece panelindeki kuralla aynı (yıldızlı ray → son kullanılan → ilk; kasa aynı tipte son kullanılan → ilk). */
export function bayDrawerDefault(st = useAppStore.getState()): BayDrawerPlan {
  const { rail, box } = drawerStartPick(st);
  return { railId: rail?.id ?? null, boxId: box?.id ?? null, gap: DRAWER_CLEAR, boxHeight: null, maxLength: null };
}
/** ÖNİZLEME TAHMİNİ (sihirbazın yan görünüşü): seçilen rayla gelecek ray boyu ve kasa ölçüsü — çözücünün kuralıyla (en uzun sığan boy; ray +
 *  güvenlik payı arkaya sığmalı). Gerçek çözüm kurulumdan sonra dolaptan okunur (araya giren panel, kayıt). `free` = önlerin iç yüzünün arkasındaki derinlik. */
export interface BayDrawerEstimate { free: number; length: number | null; boxDepth: number | null; boxH: number; fixedH: boolean; lift: number; setback: number; railH: number }
export function bayDrawerEstimate(c: DrawerBayConfig, depth: number, frontH: number, st = useAppStore.getState()): BayDrawerEstimate | null {
  const dp = bayDrawerOf(c, st); if (!dp) return null;
  const { rail, box, plan } = dp, free = r1(depth - c.recess - BAY_FRONT_T), avail = free - rail.setback;
  const sizes = [...rail.sizes].sort((a, b) => b.length - a.length), pool = plan.maxLength == null ? sizes : sizes.filter(z => z.length <= plan.maxLength! + 0.01);
  const size = pool.find(z => z.length + rail.safety <= avail + 0.01) ?? null, fixed = railFixedBoxH(rail), lift = railLift(rail);
  const room = Math.max(30, frontH - plan.gap - lift - BOX_HEADROOM);
  return { free, length: size?.length ?? null, boxDepth: size ? r1(size.length - rail.boxShorter) : null, boxH: r1(fixed ?? Math.min(plan.boxHeight ?? box.size.h, room)), fixedH: fixed != null, lift,
    setback: rail.setback, railH: rail.railH };
}
/** Çekmece önünün (iç kapak) kalınlığı — önizleme tahmini için. */
export const BAY_FRONT_T = 18;
/** Hacmin eksenleri: `u` enine · `d` derinlik · `front` = ön yüzün dış yönü (d ekseninde) · `leftMin` = ÖNDEN bakışta sol, u'nun küçük ucu mu. */
export interface BayFrame { u: 0 | 2; d: 0 | 2; front: 1 | -1; leftMin: boolean }
export function bayFrameOf(pick: Pick<CavityPick, 'arrow'>): BayFrame | null {
  const d = pick.arrow.axis; if (d === 1) return null;
  const front = (pick.arrow.facing > 0 ? -1 : 1) as 1 | -1, mirrorU = (d === 2 && front < 0) || (d === 0 && front > 0);
  return { u: d === 2 ? 0 : 2, d, front, leftMin: !mirrorU };
}
/** Bölmenin ölçüleri (önizleme ve kurulum aynı hesabı okur): dikmelerin yanları, açıklık, önlerin hizası, sığıyor mu. */
/** BÖLMENİN PLANI: bütün parçalar (dikme / ilave kabin / kapama / L dönüşü) hacmin ölçüsünde kutularıyla (x: önden bakışta soldan · y: alttan ·
 *  z: hacmin önünden içeri). Önizleme, "ne değişti" listesi ve kurulum AYNI listeyi okur. `edge` = çekmece önlerini o yanda sınırlayan parça
 *  (yoksa dolabın kendi paneli) · `bounds` = kapak referansı olan parçalar. */
export interface BayPlan {
  parts: BayCabPart[]; bounds: string[]; yLo: number; yHi: number; /** çekmece açıklığı (x) */ openL: number; openR: number;
  edge: { l: string | null; r: string | null; b: string | null; t: string | null };
}
export function bayPlan(config: DrawerBayConfig, w: number, h: number, depth: number): BayPlan {
  const c = normalizeBay(config), t = c.thickness, cab = c.mode === 'cabinet';
  /** o yanda önden (önlerle aynı hizada) kapama var mı · o yandaki dikmenin önü */
  // dikmenin önü: önden kapama varsa onun arkasında · OVERLAY önde önün kalınlığı kadar geride (ön dikmenin kenarına basar)
  const ffOf = (left: boolean) => c.filler === 'front' && bayFill(c, left) !== 'none';
  const zuOf = (left: boolean) => c.recess + (ffOf(left) ? t : c.front === 'overlay' ? BAY_FRONT_T : 0);
  const Gs = (left: boolean) => bayGap(c, left), back = cab ? c.backShort : 0;
  const has = (left: boolean) => baySideOn(c, left), cabinet = cab ? bayCabinetParts(c, w, h, depth) : null;
  const parts: BayCabPart[] = cabinet ? [...cabinet.parts] : [], bounds: string[] = cabinet ? [...cabinet.bounds] : [];
  const edge: BayPlan['edge'] = { l: null, r: null, b: null, t: null };
  const X = (left: boolean, a: number, b: number) => (left ? { x0: a, x1: b } : { x0: w - b, x1: w - a });
  // dikmeler (ilave kabinde yanlar zaten listede)
  for (const left of [true, false]) {
    if (!has(left) && !cab) continue;
    const S = left ? 'L' : 'R';
    const G = Gs(left);
    if (!cab) parts.push({ key: `up-${S}`, name: 'Inner upright', type: 'bayUpright', orient: 'side', ...X(left, G, G + t), y0: 0, y1: h, z0: zuOf(left), z1: depth });
    const lim = cab ? (left ? 'left' : 'right') : ffOf(left) ? `fil-${S}` : `up-${S}`;
    if (left) edge.l = lim; else edge.r = lim;
    if (!cab) bounds.push(lim);
  }
  if (cabinet) { edge.b = cabinet.bounds.find(k => k.startsWith('bottom')) ?? null; edge.t = cabinet.bounds.find(k => k.startsWith('top')) ?? null; }
  // kapama + L dönüşü (yan panel ↔ dikme / ilave kabin arasındaki boşlukta)
  for (const left of [true, false]) {
    const shape = bayFill(c, left); if (shape === 'none') continue;
    const S = left ? 'L' : 'R', G = Gs(left);
    let behind = zuOf(left);
    if (ffOf(left)) parts.push({ key: `fil-${S}`, name: 'Filler', type: 'bayFiller', orient: 'cross', ...X(left, 0, G + t), y0: 0, y1: h, z0: c.recess, z1: c.recess + t, fix: { axis: 'x', hold: left ? 'min' : 'max', value: G + t } });
    else if (G >= 6) {
      const z0 = c.recess + c.fillerRecess;
      parts.push({ key: `fil-${S}`, name: 'Filler', type: 'bayFiller', orient: 'cross', ...X(left, 0, G), y0: 0, y1: h, z0, z1: z0 + t });
      behind = z0 + t;
    }
    if (shape === 'L' && G >= t + 2) {
      const a = c.fillerReturnAt === 'upright' ? G - t : 0, len = Math.max(20, Math.min(c.fillerReturn, depth - back - behind));
      parts.push({ key: `ret-${S}`, name: 'Filler return', type: 'bayFillerReturn', orient: 'side', ...X(left, a, a + t), y0: 0, y1: h, z0: behind, z1: behind + len, fix: { axis: 'z', hold: 'min', value: len } });
    }
  }
  return { parts, bounds, yLo: cabinet ? cabinet.yLo : 0, yHi: cabinet ? cabinet.yHi : h, openL: has(true) || cab ? Gs(true) + t : 0, openR: w - (has(false) || cab ? Gs(false) + t : 0), edge };
}
/** Parçanın listedeki adı ve ölçüsü (boy × en × kalınlık) — sihirbazın parça listesi. */
export function bayPartSize(q: BayCabPart): [number, number, number] {
  const d = [q.x1 - q.x0, q.y1 - q.y0, q.z1 - q.z0].map(r1).sort((a, b) => b - a);
  return [d[0], d[1], d[2]];
}
const BAY_PART_BOX = (q: BayCabPart): number[] => [q.x0, q.x1, q.y0, q.y1, q.z0, q.z1].map(r1);
/** "NE DEĞİŞTİ" LİSTESİ: plan ↔ son kurulan kutular (DoorGroup.bay.partBoxes). Yeni bölmede hepsi 'new'. */
/** `moved` = ölçüsü aynı, yeri değişti · `changed` = ölçüsü değişti (`was` = eski ölçü). */
export interface BayPartRow { key: string; name: string; size: [number, number, number]; status: 'new' | 'changed' | 'moved' | 'same' | 'removed'; was?: [number, number, number] }
const BAY_KEY_NAME = (key: string): string => (key.startsWith('up-') ? 'Inner upright' : key.startsWith('fil-') ? 'Filler' : key.startsWith('ret-') ? 'Filler return'
  : key === 'left' || key === 'right' ? 'Inner cabinet side' : `Inner cabinet ${key.replace('-', ' ')}${key.includes('-') ? ' traverse' : ''}`);
const boxSize3 = (b: number[]): [number, number, number] => { const d = [b[1] - b[0], b[3] - b[2], b[5] - b[4]].map(r1).sort((x, y) => y - x); return [d[0], d[1], d[2]]; };
export function bayPartRows(plan: BayPlan, old?: Record<string, number[]> | null): BayPartRow[] {
  const rows: BayPartRow[] = plan.parts.map(q => {
    const was = old?.[q.key], now = BAY_PART_BOX(q), same = !!was && was.length === 6 && was.every((v, i) => Math.abs(v - now[i]) < 0.06);
    const size = bayPartSize(q), ws = was && !same ? boxSize3(was) : null, resized = !!ws && ws.some((v, i) => Math.abs(v - size[i]) > 0.06);
    return { key: q.key, name: q.name, size, status: !old || !was ? 'new' : same ? 'same' : resized ? 'changed' : 'moved', ...(ws && resized ? { was: ws } : {}) };
  });
  for (const [key, b] of Object.entries(old ?? {})) if (!plan.parts.some(q => q.key === key)) rows.push({ key, name: BAY_KEY_NAME(key), size: boxSize3(b), status: 'removed' });
  return rows;
}
/** Bölmenin ölçüleri (önizleme ve kurulum aynı hesabı okur): dikmelerin yanları, açıklık, önlerin hizası, sığıyor mu. */
export interface BayLayout {
  frame: BayFrame; sides: Array<'min' | 'max'>; /** çekmece açıklığı (u) */ openMin: number; openMax: number; /** hacmin ön düzlemi · önlerin hizası · dikmenin önü */ F: number; zf: number; zu: number;
  /** çekmece önlerinin altı / üstü */ y0: number; y1: number; /** ilave kabinin parçaları (yalnız 'cabinet') */ cabinet: BayCabinet | null; /** bütün parçalar */ plan: BayPlan; error: string | null;
}
export function bayLayout(pick: Pick<CavityPick, 'arrow' | 'bbox'>, config: DrawerBayConfig): BayLayout | null {
  const frame = bayFrameOf(pick); if (!frame) return null;
  const c = normalizeBay(config), { u, d, front, leftMin } = frame, V = pick.bbox, t = c.thickness;
  const on = (min: boolean) => c.mode === 'cabinet' || baySideOn(c, min === leftMin);
  const sides: Array<'min' | 'max'> = (['min', 'max'] as const).filter(x => on(x === 'min'));
  const gMin = bayGap(c, leftMin), gMax = bayGap(c, !leftMin);
  const openMin = V.min[u] + (sides.includes('min') ? gMin + t : 0), openMax = V.max[u] - (sides.includes('max') ? gMax + t : 0);
  const F = front > 0 ? V.max[d] : V.min[d], zf = F - front * c.recess, cab = c.mode === 'cabinet';
  const zu = zf - front * (c.filler === 'front' && (bayFill(c, true) !== 'none' || bayFill(c, false) !== 'none') ? t : c.front === 'overlay' ? BAY_FRONT_T : 0);
  const depthAll = Math.abs(V.max[d] - V.min[d]), W = V.max[u] - V.min[u], H = V.max[1] - V.min[1];
  const cabinet = cab ? bayCabinetParts(c, W, H, depthAll) : null, plan = bayPlan(c, W, H, depthAll);
  const y0 = V.min[1] + plan.yLo, y1 = V.min[1] + plan.yHi;
  const depth = depthAll - c.recess - (cab ? c.backShort : 0);
  // İlave kabinin ÖN kaydı ya ön hizadadır (önler altında / üstünde biter) ya da en az ön kalınlığı kadar geridedir (önler önünden geçer).
  // (overlay önde önler kabinin önünde durur: kural yok)
  const tight = cab && c.front === 'inset' ? (['top', 'bottom'] as const).find(f => c[f].front.kind !== 'none' && c[f].front.setback >= 1 && c[f].front.setback < BAY_FRONT_T) : undefined;
  const error = openMax - openMin < 150 ? 'Too narrow — reduce the gaps' : y1 - y0 < 80 * c.count ? 'Too low for this many drawers' : depth < 200 ? 'Too shallow'
    : tight ? `${tight === 'top' ? 'Top' : 'Bottom'} front traverse: setback 0, or ${BAY_FRONT_T} and more (room for the drawer fronts)` : null;
  return { frame, sides, openMin, openMax, F, zf, zu, y0, y1, cabinet, plan, error };
}
const boxDist = (a: CavityBox, b: CavityBox): number => [0, 1, 2].reduce((n, i) => n + Math.abs(a.min[i] - b.min[i]) + Math.abs(a.max[i] - b.max[i]), 0);
/** Gövdenin ŞU ANKİ serbest hacim adayları: `axis` ekseninde `sign` yönünden (dışarıdan) `p` noktasına bakan ışınla; hedef kutuya en yakını. */
function bayCavity(shapeId: string, p: Vec3, axis: 0 | 1 | 2, sign: 1 | -1, kind: PanelGroup['kind'], target: CavityBox): CavityPick | null {
  const st = useAppStore.getState(), parent = shapeById(shapeId, st.shapes), body = parent ? bodyLocalBox(parent) : null;
  if (!parent || !body) return null;
  const grid = gridForObstacles(parent, collectObstacles(parent, st.shapes, () => true, backPickObstacle));
  if (!grid) return null;
  const o: Vec3 = [p[0], p[1], p[2]], dir: Vec3 = [0, 0, 0];
  o[axis] = (sign > 0 ? body.max[axis] : body.min[axis]) + sign * 600; dir[axis] = -sign;
  const cands = rayCavityCandidates(o, dir, grid, 2, kind);
  return cands.slice().sort((a, b) => boxDist(a.bbox, target) - boxDist(b.bbox, target))[0] ?? null;
}
/** Adımlar arası bekleme: motor bu kadar süre sessiz kalınca sıradaki parçaya geçilir (varsayılan 450 ms yerine — bölme 8–12 adımdır). */
const settleBay = async (shapeId: string): Promise<void> => { await requestRebuild(shapeId); await whenBodySettled(shapeId); };
const lockGap = (value: number): GapSpec => ({ value: Math.max(0, r1(value)), locked: true, edited: true });
const openGap = (value: number): GapSpec => ({ value: Math.max(0, r1(value)), locked: false });
/* ───────── TOPLU KURULUM / YERİNDE REVİZYON (Goker, 13 Ara 2026: "paneller tek tek çok yavaş yerleşiyor · quick body gibi sonradan değiştireyim,
   yalnız o paneller revize olsun") ─────────
   Bütün parçaların kutusu PLANDAN bellidir (bayPlan). Her parçanın serbest hacmi gerçek üretimi beklemeden bulunur: ızgaraya dolabın panelleri +
   sırada ondan ÖNCE gelen bölme parçalarının PLAN kutuları engel olarak verilir. Sonra bütün gruplar (ve çekmece önleri) art arda yazılır,
   dolap BİR KEZ üretilir. Yeniden düzenlemede aynı anahtarın grubu YERİNDE güncellenir (satır, panel, kimlik korunur), ayarı değişmeyen parçaya
   dokunulmaz, plandan çıkan silinir, yeni gelen eklenir; çekmece önleri sınırları aynı kaldıkça yerinde kalır ve parçaları izler. */
type BayJob = { part: BayCabPart; want: CavityBox; order: number; group: PanelGroup | null };
type BayFit = { pick: CavityPick; kind: PanelGroup['kind']; facing: 1 | -1; gaps: GapSpec[]; steps: NonNullable<PanelGroup['cavitySteps']> };
/** Parçanın serbest hacmi + boşlukları + hacim adımları. İstenen kutuyu İÇEREN en dar kutu seçilir; kalınlık ekseninde boşluklar, öteki dört yüzde
 *  hacmin yüzünden istenen yüze adım (komşusuna dayanan yüzde 0 → komşuyu izler). Sabit ölçü (kayıt eni / yüksekliği, önden kapamanın eni, L
 *  dönüşünün derinliği) ÖNCE yazılır ve duran uçtaki çekmeyi de içerir: motor adımları iki geçişte uygular; sabit adım çekmeden sonra gelirse
 *  ikinci geçişte hedef kayar ve adım boşa düşer. */
function bayFitPart(shapeId: string, fr: BayFrame, job: BayJob, skip: Set<string>, earlier: CavityBox[]): BayFit | null {
  const st = useAppStore.getState(), parent = shapeById(shapeId, st.shapes), body = parent ? bodyLocalBox(parent) : null; if (!parent || !body) return null;
  const self = job.group ?? ({ id: '_bay_new', createdAt: job.order, memberVfIds: [] } as unknown as PanelGroup);
  const bounds = groupBoundsPanelPredicate(self, st.panelGroups, st.virtualFaces);
  const oset = collectObstacles(parent, st.shapes, p => !skip.has(String(p.parameters?.panelGroupId ?? '')) && bounds(p), backPickObstacle);
  oset.obstacles.push(...earlier);
  const grid = gridForObstacles(parent, oset); if (!grid) return null;
  const { u, d, front, leftMin } = fr, q = job.part, want = job.want, orient = q.orient;
  const ray = orient === 'cross' ? u : d, sign = orient === 'cross' ? 1 : front, kind: PanelGroup['kind'] = orient === 'shelf' ? 'shelf' : 'divider';
  const o: Vec3 = [(want.min[0] + want.max[0]) / 2, (want.min[1] + want.max[1]) / 2, (want.min[2] + want.max[2]) / 2], dir: Vec3 = [0, 0, 0];
  o[ray] = (sign > 0 ? body.max[ray] : body.min[ray]) + sign * 600; dir[ray] = -sign;
  const holds = (b: CavityBox) => [0, 1, 2].every(i => b.min[i] <= want.min[i] + 0.6 && b.max[i] >= want.max[i] - 0.6);
  const vol = (b: CavityBox) => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]);
  const pick = rayCavityCandidates(o, dir, grid, 2, kind).filter(k => k.shape === 'box' && !k.fit && holds(k.bbox)).sort((x, y) => vol(x.bbox) - vol(y.bbox))[0];
  if (!pick) return null;
  const B = pick.bbox, ax = orient === 'shelf' ? 1 : orient === 'side' ? u : d;
  // Boşluklar: raf alttan, dikme enin küçük ucundan, dik levha ÖNDEN sayılır; yakın uçtaki boşluk kilitli (parça o uca bağlı), öteki serbest.
  const facing: 1 | -1 = orient === 'cross' ? (front > 0 ? -1 : 1) : 1, fromMin = facing > 0;
  const gMin = want.min[ax] - B.min[ax], gMax = B.max[ax] - want.max[ax], g0 = fromMin ? gMin : gMax, g1 = fromMin ? gMax : gMin;
  const gaps = g0 <= g1 ? [lockGap(g0), openGap(g1)] : [openGap(g0), lockGap(g1)];
  const fix = !q.fix ? null : q.fix.axis === 'y' ? { axis: 1 as const, hold: (q.fix.hold === 'max' ? 1 : -1) as 1 | -1 }
    : q.fix.axis === 'z' ? { axis: d, hold: ((q.fix.hold === 'min') === (front > 0) ? 1 : -1) as 1 | -1 } : { axis: u, hold: ((q.fix.hold === 'min') === leftMin ? -1 : 1) as 1 | -1 };
  const dyn: Array<[Vec3, number, boolean]> = [], fixed: Array<[Vec3, number, boolean]> = [];
  for (const a of [0, 1, 2] as const) {
    if (a === ax) continue;
    for (const sg of [-1, 1] as const) {
      const shrink = Math.max(0, r1(sg < 0 ? want.min[a] - B.min[a] : B.max[a] - want.max[a]));
      if (fix && fix.axis === a && sg !== fix.hold) {
        const hold = Math.max(0, r1(fix.hold < 0 ? want.min[a] - B.min[a] : B.max[a] - want.max[a]));
        fixed.push([axisVec(a, sg), q.fix!.value + hold, true]);
      } else if (shrink > 0.05) dyn.push([axisVec(a, sg), -shrink, false]);
    }
  }
  const steps = [...fixed, ...dyn].map(([n, value, isFixed], i) => ({
    id: genId('cav'), faceNormal: n, axisLabel: dominantAxisLabel({ x: n[0], y: n[1], z: n[2] }), value, isFixed, timestamp: Date.now() + i,
  }));
  return { pick, kind, facing, gaps, steps };
}
/** Grubun ayarı çözümle aynı mı (boşluklar + adımlar): aynıysa parçaya dokunulmaz. */
function bayFitSame(g: PanelGroup, f: BayFit, t: number): boolean {
  const cs = g.cavitySteps ?? [];
  return g.kind === f.kind && g.axis === f.pick.axis && (g.facing ?? 1) === f.facing && Math.abs(g.thickness - t) < 0.01 && g.gaps.length === f.gaps.length
    && g.gaps.every((x, i) => x.locked === f.gaps[i].locked && Math.abs(x.value - f.gaps[i].value) < 0.06) && cs.length === f.steps.length
    && cs.every((x, i) => !!x.isFixed === !!f.steps[i].isFixed && Math.abs(x.value - f.steps[i].value) < 0.06 && x.faceNormal.every((v, k) => Math.abs(v - f.steps[i].faceNormal[k]) < 0.01));
}
let bayBusy = false;
export interface BayResult { ok: boolean; error?: string; doorGroupId?: string }
/** Bölmeyi KURAR / YERİNDE REVİZE EDER (sihirbazın "Place" / "Rebuild"i). */
export async function placeDrawerBay(draft: BayDraft): Promise<BayResult> {
  if (bayBusy) return { ok: false, error: 'Still building the last one' };
  bayBusy = true;
  try { return await withEngineSession(draft.editOf ? 'Updating inner drawers' : 'Placing inner drawers', () => buildBay(draft)); }
  catch (e) { console.warn('[YAGO][BÖLME] kurulamadı:', e); return { ok: false, error: 'Could not build the inner drawers' }; }
  finally { bayBusy = false; }
}
async function buildBay(draft: BayDraft): Promise<BayResult> {
  const { shapeId } = draft, cfg = normalizeBay(draft.config), S = () => useAppStore.getState();
  let pick = draft.pick, carry: DrawerPlan[] = [], door = draft.editOf ? S().doorGroups.find(g => g.id === draft.editOf) ?? null : null;
  const oldFronts = door ? drawerFrontsOf(shapeId).filter(f => f.groupId === door!.id && !f.inner) : [];
  // ESKİ KAYIT (parça anahtarı yok): yerinde revize edilemez → kaldırılır, baştan kurulur; çekmecelerin ayarı taşınır.
  if (door && !door.bay?.partIds) {
    carry = oldFronts.map(f => f.unit).filter((x): x is DrawerUnit => !!x).map(planOfUnit);
    await removeDrawerBay(door.id);
    door = null;
    const fr0 = bayFrameOf(pick);
    if (fr0) pick = bayCavity(shapeId, pick.seed, fr0.d, fr0.front, 'divider', pick.bbox) ?? pick;
  }
  const lay = bayLayout(pick, cfg);
  if (!lay) return { ok: false, error: 'Pick the volume from the front of the body' };
  if (lay.error) return { ok: false, error: lay.error };
  const fr = lay.frame, { u, d, front, leftMin } = fr, V = pick.bbox, t = cfg.thickness, plan = lay.plan, old = door?.bay ?? null;
  const Ux = (x: number) => (leftMin ? V.min[u] + x : V.max[u] - x), Dz = (z: number) => lay.F - front * z;
  const wantOf = (q: BayCabPart): CavityBox => {
    const b: CavityBox = { min: [0, V.min[1] + q.y0, 0], max: [0, V.min[1] + q.y1, 0] }, ua = Ux(q.x0), ub = Ux(q.x1), da = Dz(q.z0), db = Dz(q.z1);
    b.min[u] = Math.min(ua, ub); b.max[u] = Math.max(ua, ub); b.min[d] = Math.min(da, db); b.max[d] = Math.max(da, db); return b;
  };
  // 1 · PARÇALAR: plandan çıkan (ya da duruşu değişen) silinir · kalan yerinde güncellenir · yeni gelen eklenir — üretim en sonda, bir kez.
  const ids: Record<string, string> = {}, kindOf = (q: BayCabPart): PanelGroup['kind'] => (q.orient === 'shelf' ? 'shelf' : 'divider');
  for (const [key, gid] of Object.entries(old?.partIds ?? {})) {
    const g = S().panelGroups.find(x => x.id === gid), q = plan.parts.find(x => x.key === key);
    if (g && q && g.kind === kindOf(q)) ids[key] = gid; else if (g) deletePanelGroupWithMembers(gid);
  }
  const base = Math.max(Date.now(), ...S().panelGroups.map(g => g.createdAt + 1), ...S().doorGroups.map(g => g.createdAt + 1));
  const jobs: BayJob[] = plan.parts.map((part, i) => {
    const group = ids[part.key] ? S().panelGroups.find(x => x.id === ids[part.key]) ?? null : null;
    return { part, want: wantOf(part), order: group ? group.createdAt : base + i, group };
  });
  const skip = new Set(Object.values(ids));
  for (const job of jobs) {
    const q = job.part, fit = bayFitPart(shapeId, fr, job, skip, jobs.filter(x => x !== job && x.order < job.order).map(x => x.want));
    if (!fit) { console.warn('[YAGO][BÖLME] parçaya yer bulunamadı:', q.key); if (job.group) { deletePanelGroupWithMembers(job.group.id); delete ids[q.key]; } continue; }
    const patch = { gaps: fit.gaps, thickness: t, memberThicknesses: [t], cavitySteps: fit.steps.length ? fit.steps : undefined, name: q.name, panelType: q.type };
    if (job.group) { if (!bayFitSame(job.group, fit, t)) retargetPanelGroup(job.group.id, { ...fit.pick, facing: fit.facing }, patch); }
    else {
      const g = createPanelGroupFromCavity(shapeId, fit.kind, { ...fit.pick, facing: fit.facing }, q.name, { ...patch, createdAt: job.order });
      if (g) ids[q.key] = g.id;
    }
  }
  const vfOf = (key: string | null): string | null => (key && ids[key] ? S().panelGroups.find(g => g.id === ids[key])?.memberVfIds[0] ?? null : null);
  // Önlerin derinliğini verecek bölme parçası yoksa (boşluksuz dikme bölmesi) önler kapak grubunun GERİ ÇEKMESİYLE içeri alınır.
  const noDepth = ![plan.edge.l, plan.edge.r, plan.edge.b, plan.edge.t].some(k => !!vfOf(k));
  for (const [key, gid] of Object.entries(ids)) for (const id of S().panelGroups.find(g => g.id === gid)?.memberVfIds ?? []) setVfDoorBound(id, plan.bounds.includes(key));
  // 2 · ÇEKMECE ÖNLERİ: sınırları ve adedi aynıysa yerinde kalır (parçaları izler); değilse yeniden kurulur — sınır panelleri henüz üretilmediği
  //     için aday aranmaz, kapak kaydı doğrudan yazılır (sınır = bölmenin parçası; o yanda parça yoksa dolabın kendi paneli).
  const edgeSig = (c: DrawerBayConfig, p: BayPlan) => JSON.stringify([c.count, p.edge, p.bounds, c.front]);
  const oldPlan = old ? bayPlan(old.config, V.max[u] - V.min[u], V.max[1] - V.min[1], Math.abs(V.max[d] - V.min[d])) : null;
  const keepDoor = !!door && !!old && !!oldPlan && edgeSig(normalizeBay(old.config), oldPlan) === edgeSig(cfg, plan);
  const bayRec = { config: cfg, partGroupIds: Object.values(ids), partIds: ids, partBoxes: Object.fromEntries(plan.parts.filter(q => ids[q.key]).map(q => [q.key, BAY_PART_BOX(q)])),
    seed: [...pick.seed] as [number, number, number], arrow: { ...pick.arrow }, axis: pick.axis, box: { min: [...V.min], max: [...V.max] } as CavityBox };
  if (door && !keepDoor) {
    carry = oldFronts.map(f => f.unit).filter((x): x is DrawerUnit => !!x).map(planOfUnit);
    for (const x of S().drawerUnits.filter(x => x.doorGroupId === door!.id)) await removeDrawerUnit(x.id, false);
    if (S().drawerFit?.groupId === door.id) S().setDrawerFit(null);
    deleteDoorGroupWithMembers(door.id);
    door = null;
  }
  const parent = shapeById(shapeId, S().shapes);
  if (!parent) return { ok: false, error: 'The body is gone' };
  if (!door) {
    const mid: Vec3 = [0, (lay.y0 + lay.y1) / 2, 0]; mid[u] = (lay.openMin + lay.openMax) / 2; mid[d] = lay.F;
    // dolabın kendi sınırları: bölmenin panelleri sayılmadan, açıklığı içeren en dar aday
    const own = doorCandidatesAt(parent, d, front, mid, S().shapes.filter(p => !skip.has(String(p.parameters?.panelGroupId ?? '')) && !Object.values(ids).includes(String(p.parameters?.panelGroupId ?? ''))), S().virtualFaces)
      .filter(k => k.inner.u0 <= lay.openMin + 1 && k.inner.u1 >= lay.openMax - 1 && k.inner.v0 <= lay.y0 + 1 && k.inner.v1 >= lay.y1 - 1).sort((a, b) => a.area - b.area)[0];
    const ref = (key: string | null, fallback: DoorPick['depth'] | undefined): DoorPick['depth'] => { const id = vfOf(key); return id ? { vfId: id } : fallback ?? { body: true }; };
    // ÖNLERİN ALTI / ÜSTÜ = SEÇİLEN HACMİN alt / üst paneli (raf, taban): yüzü hacmin alt / üst düzleminde duran ve açıklığın altını / üstünü
    // kaplayan panel. Önden geri çekilmiş (hareketli) raf ön düzlemde açıklık kurmaz → `own` tabandan tavana uzanıyor, önler rafın üstüne
    // de taşıyordu (Goker, 14 Ara 2026). Böyle panel yoksa eski davranış (ön düzlemin açıklığı).
    const faceRef = (top: boolean): DoorPick['depth'] | undefined => {
      const y = top ? V.max[1] : V.min[1], dIn = Math.min(V.min[d], V.max[d]), dOut = Math.max(V.min[d], V.max[d]);
      const hit = childPanelsOf(parent.id, S().shapes).find(p => {
        const pp = p.parameters as Record<string, unknown> | undefined;
        if (pp?.doorGroupId || pp?.backGroupId || Object.values(ids).includes(String(pp?.panelGroupId ?? ''))) return false;
        const b = panelLocalBox(p, parent);
        return !!b && Math.abs((top ? b.min[1] : b.max[1]) - y) < 1.5 && b.min[u] <= lay.openMin + 1 && b.max[u] >= lay.openMax - 1 && b.max[d] > dIn && b.min[d] < dOut;
      });
      const vf = (hit?.parameters as Record<string, unknown> | undefined)?.virtualFaceId;
      return typeof vf === 'string' ? { vfId: vf } : undefined;
    };
    const minKey = leftMin ? plan.edge.l : plan.edge.r, maxKey = leftMin ? plan.edge.r : plan.edge.l;
    const rect = { u0: lay.openMin, u1: lay.openMax, v0: lay.y0, v1: lay.y1, front: lay.zf };
    const depthKey = [minKey, maxKey, plan.edge.b, plan.edge.t].find(k => !!vfOf(k)) ?? null;
    const dp: DoorPick = {
      key: `bay:${Date.now()}`, axis: d, side: front, inner: rect, outer: rect, area: (rect.u1 - rect.u0) * (rect.v1 - rect.v0), at: [mid[u], mid[1]],
      bounds: { uMin: ref(minKey, own?.bounds.uMin), uMax: ref(maxKey, own?.bounds.uMax), vMin: ref(plan.edge.b, faceRef(false) ?? own?.bounds.vMin), vMax: ref(plan.edge.t, faceRef(true) ?? own?.bounds.vMax) },
      depth: ref(depthKey, own?.depth), depthIndex: 0, depthCount: 1, boundPanelCount: 4,
    };
    // OVERLAY: önler dikmelerin / ilave kabinin kenarına basar ('outer'; kapak çözücüsü kenar kenar karar verir — derinlik başvurusunun önünde
    // duran dikme örtülür, öne taşan raf / taban örtülmez). Basacak dikme / kabin yoksa (boşluk yok) içte kalır.
    const placement: DoorGroup['placement'] = cfg.front === 'overlay' && (cfg.mode === 'cabinet' || lay.sides.length > 0) ? 'outer' : 'inner';
    const made = createDoorGroupFromPick(shapeId, dp, placement, 'Inner drawers');
    if (!made) return { ok: false, error: 'The drawer fronts could not be placed' };
    const root = S().doorGroups.find(g => g.id === made.id)?.tree;
    if (root && cfg.count > 1) setDoorNodeSplit(made.id, root.id, 'v', cfg.count);
    const tree = S().doorGroups.find(g => g.id === made.id)?.tree;
    if (tree) void setDoorLeafTypes(made.id, doorLeaves(tree).map(l => l.id), 'drawer');
    door = S().doorGroups.find(g => g.id === made.id) ?? made;
  }
  S().updateDoorGroup(door.id, { name: 'Inner drawers', bay: bayRec, setback: noDepth ? cfg.recess : undefined });
  rememberBay(cfg);
  // 3 · TEK ÜRETİM
  await settleBay(shapeId);
  // 4 · ÇEKMECELER: sihirbazda ray + kasa seçildiyse hepsi BURADA kurulur; kart ve çekmece paneli ince ayar için açılır. Önler yerinde kaldıysa
  //     çekmeceler dolabı kendiliğinden izler — yalnız sihirbazda çekmece ayarına dokunulduysa yeniden ayarlanır.
  const doorId = door.id;
  S().setSelectedDoorGroupId(doorId);
  const fronts = drawerFrontsOf(shapeId).filter(f => f.groupId === doorId && !f.inner);
  if (!fronts.length) return { ok: false, error: 'The drawer fronts could not be placed between the uprights' };
  const dpl = bayDrawerOf(cfg, S()), fresh = !keepDoor, keep = carry.length > 0 && !draft.drawerTouched;
  pickDrawerFront(shapeId, doorId, fronts[0].leafId);
  if (S().drawerFit && (fresh || draft.drawerTouched)) {
    setFitPicks(null);
    if (dpl) {
      pickFitRail(dpl.rail.id); pickFitBox(dpl.box.id); setFitMaxLength(dpl.plan.maxLength);
      if (dpl.plan.boxHeight != null) setFitBoxHeight(dpl.plan.boxHeight);
      setFitBoxRise(dpl.plan.gap);
    }
    const fit = S().drawerFit;
    if (fit && carry.length && (keep || !dpl)) {
      // Eski ayar yeni öne SIĞIYORSA geri gelir; sığmıyorsa (adet / ölçü değişti) sihirbazın ayarı kalır. Ray seçilmemişse hepsi bekleyen ayar olur.
      const st = S(), plans = { ...fit.plans }, same = carry.length === fronts.length;
      fronts.slice(0, carry.length).forEach((f, i) => {
        const inp = planInput(f, carry[i], st);
        if (!dpl || (same && inp && solveDrawer(inp, st).ok)) plans[f.leafId] = carry[i];
      });
      st.patchDrawerFit({ plans });
    }
    if (dpl || keep) { try { await placeDrawers(); } catch (e) { console.warn('[YAGO][BÖLME] çekmeceler kurulamadı:', e); } }
  }
  return { ok: true, doorGroupId: doorId };
}
/** Bölmeyi kaldırır: çekmece önleri (çekmeceleriyle) + dikme / kapama / ilave kabin parçaları. */
export async function removeDrawerBay(doorGroupId: string): Promise<void> {
  const st = useAppStore.getState(), g = st.doorGroups.find(x => x.id === doorGroupId); if (!g) return;
  for (const u of st.drawerUnits.filter(x => x.doorGroupId === doorGroupId)) await removeDrawerUnit(u.id, false);
  if (st.drawerFit?.groupId === doorGroupId) st.setDrawerFit(null);
  deleteDoorGroupWithMembers(doorGroupId);
  for (const id of [...(g.bay?.partGroupIds ?? [])].reverse()) deletePanelGroupWithMembers(id);
  await settleBay(g.shapeId);
}
/** Yerleşmiş bölmeyi yeniden düzenlemek için sihirbaz taslağı (kapak kartındaki "Edit"). */
export function bayDraftOf(doorGroupId: string): BayDraft | null {
  const g = useAppStore.getState().doorGroups.find(x => x.id === doorGroupId), b = g?.bay; if (!g || !b) return null;
  const bbox: CavityBox = { min: [...b.box.min], max: [...b.box.max] };
  const pick = { key: `bay:${g.id}`, bbox, boxes: [bbox], surface: [], seed: [...b.seed], shape: 'box', arrow: { ...b.arrow }, axis: b.axis, facing: 1 } as unknown as CavityPick;
  const cfg = normalizeBay(b.config), u0 = useAppStore.getState().drawerUnits.find(x => x.doorGroupId === g.id && !isInnerLeaf(x.leafId));
  // Çekmeceler yerleşmişse sihirbazın çekmece ayarı onlardan (ilk çekmece) okunur — panelden sonradan değişmiş olabilir.
  if (u0) cfg.drawer = { railId: u0.railId, boxId: u0.boxId, gap: cfg.drawer?.gap ?? DRAWER_CLEAR, boxHeight: cfg.drawer?.boxHeight ?? null, maxLength: u0.maxLength };
  return { shapeId: g.shapeId, pick, config: cfg, editOf: g.id };
}
