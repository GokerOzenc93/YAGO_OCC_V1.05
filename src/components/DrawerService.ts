import * as THREE from 'three';
import {
  type BackGroup, type BackPick, type DoorGroup, type DrawerBackdrop, type DrawerBox, type DrawerBoxConfig, type DrawerBoxKind, type DrawerBoxType, type DrawerBottomRel,
  type DrawerCornerKey, type DrawerNotch, type DrawerPartKey, type DrawerSlot, type DrawerWallKey, type PanelGroup, type Shape, type VirtualFace, DRAWER_BOX_DEFAULTS,
  DRAWER_NOTCH_DEFAULT, childPanelsOf, panelOfVf,
  requestRebuild, sceneSwap, shapeById, useAppStore,
} from '../store';
import { type ExtrudeStep, type Vec3, applyShapeChanges, dominantAxisLabel, genId, getFacesAndGroups, getShapeMatrix, localBboxOf, rebuildBodySolid } from './Geometry';
import { type FaceCtx, panelShape, slabOf, vfOnFace } from './PanelGroupService';
import { backCandidatesAt, backPreviewStamp, createBackGroupFromPick, deleteBackGroupWithMembers, isBackPanel, setBackDefaults } from './BackService';
import { isDoorPanel } from './DoorService';
import type { PlinthSet } from './PlinthService';
import { DRAWER_BOXES_ID, libraryPut } from './AccessoryService';
import { whenBodySettled, whenRebuildIdle, withEngineSession } from './PanelEngine';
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
      geçici gövdesi durur; kapanınca asıl sahne OLDUĞU GİBİ geri konur (yeniden üretim yok, giriş animasyonu yok). */

// ═════════════════════════════════════════════════ 1. SABİTLER · KÜÇÜK YARDIMCILAR ═════════════════════════════════════════════════
/** Dört duvar (köşe birleşimi bunların arasında). */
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
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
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
  return {
    type, kind, parts, joins, door, notch,
    bottom: {
      on: b?.on ?? db.on, rel, thickness: num(b?.thickness, db.thickness, MIN_T, MAX_T), start: num(b?.start, db.start), inset: num(b?.inset, db.inset),
      clear: { above: num(b?.clear?.above, db.clear.above, 0, 20), below: num(b?.clear?.below, db.clear.below, 0, 20), depth: num(b?.clear?.depth, db.clear.depth, 0, 20) },
    },
  };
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
  const applied = body.parameters?.drawerApplied as { walls?: string; bottom?: string; doorD?: number } | undefined;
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
  writeBody({ drawerApplied: { ...sig, doorD: drawerDoorDepth(cfg) } });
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
/** Dökümü sahneye kurar (aynı kimliklerle) ve panelleri ürettirir. Dönen: gövdenin kimliği. */
export async function restoreBody(snapIn: BodySnapshot): Promise<string | null> {
  const snap = clone(snapIn), bp = snap.body.parameters as Record<string, number>;
  const size = { width: bp.width || 500, height: bp.height || 150, depth: bp.depth || 450 };
  const r = await rebuildBodySolid({ parameters: snap.body.parameters }, size);
  const body: Shape = {
    id: snap.body.id, type: snap.body.type || 'box', geometry: r.geometry, replicadShape: r.replicadShape, position: [0, 0, 0], rotation: [0, 0, 0],
    scale: [1, 1, 1], color: snap.body.color ?? '#2563eb', parameters: snap.body.parameters,
  };
  const vfById = new Map(snap.vfs.map(v => [v.id, v]));
  const panels: Shape[] = [];
  for (const p of snap.panels) {
    const vf = vfById.get(String(p.parameters.virtualFaceId)); if (!vf || vf.curved) continue;
    const t = Math.max(MIN_T, Number(p.parameters.panelThickness ?? p.parameters.depth) || 16);
    const slab = await slabOf(vf.vertices, vf.normal, t); if (!slab) continue;
    panels.push({
      id: p.id, type: 'panel', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], color: p.color ?? '#ffffff', geometry: slab.geo,
      replicadShape: slab.rp, parameters: p.parameters,
    } as Shape);
  }
  // Paneli kurulamayan VF panelsiz işaretlenir (Assembly yeniden üretir).
  const built = new Set(panels.map(p => String(p.parameters.virtualFaceId)));
  const vfs = snap.vfs.map(v => (v.plinthId || built.has(v.id) ? v : { ...v, hasPanel: false }));
  useAppStore.setState(s => ({
    shapes: [...s.shapes, body, ...panels], virtualFaces: [...s.virtualFaces, ...vfs],
    panelGroups: [...s.panelGroups, ...snap.panelGroups], doorGroups: [...s.doorGroups, ...snap.doorGroups],
    backGroups: [...s.backGroups, ...snap.backGroups], plinthSets: [...s.plinthSets, ...snap.plinthSets],
  }));
  await withEngineSession('Opening drawer box', async () => {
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
/** Atölye bir işin ortasında mı (aç / kaydet / kapat) — arayüz düğmeleri bununla kilitlenir. */
export const drawerWorkshopBusy = () => busy;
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
    return { url: cv.toDataURL('image/jpeg', 0.92), x: r.left - p.left, y: r.top - p.top, w: r.width, h: r.height };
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
    if (save) await saveDrawerWorkshop(); else await flushDrawerApply();
    await leaveWorld();
  } catch (e) {
    console.error('[YAGO][ÇEKMECE] atölye kapanırken hata:', e);
    if (stash) await leaveWorld().catch(() => undefined);
    useAppStore.getState().setDrawerEdit(null);
  } finally { busy = false; dropBackdrop(); }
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
  const p = body.parameters as Record<string, number>, dz = appliedDoorDepth(editBody());
  const width = num(patch.w, p.width, 60, 3000), height = num(patch.h, p.height, 30, 1500), depth = patch.d == null ? p.depth : num(patch.d, p.depth - dz, 60, 2000) + dz;
  if (width === p.width && height === p.height && depth === p.depth) return;
  const cur = editBody(); if (!cur) return;
  await applyShapeChanges({
    selectedShape: { ...cur, position: [...cur.position] as Vec3 }, width, height, depth, rotX: 0, rotY: 0, rotZ: 0,
    customParameters: (cur.parameters?.customParameters as unknown[]) ?? [], updateShape: keepLiveDrawerConfig,
  } as Parameters<typeof applyShapeChanges>[0]);
  await requestRebuild(cur.id);
  // Sink kasanın parçaları yüze oturmaz (yerleri hesaplanır): ölçü değişince yeniden kurulur.
  if (drawerConfigOf(editBody())?.kind === 'sink') await runApply();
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
