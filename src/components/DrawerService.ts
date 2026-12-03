import * as THREE from 'three';
import {
  type BackGroup, type BackPick, type DoorGroup, type DrawerBackdrop, type DrawerBox, type DrawerBoxConfig, type DrawerBoxType, type DrawerBottomRel, type DrawerCornerKey,
  type DrawerPartKey, type DrawerSlot, type DrawerWallKey, type PanelGroup, type Shape, type VirtualFace, DRAWER_BOX_DEFAULTS, childPanelsOf, panelOfVf,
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
export const DRAWER_SLOTS: DrawerSlot[] = ['left', 'right', 'front', 'back', 'bottom', 'door'];
export const DRAWER_SLOT_LABEL: Record<DrawerSlot, string> = { left: 'Left side', right: 'Right side', front: 'Front', back: 'Back', bottom: 'Bottom', door: 'Door' };
export const DRAWER_TYPE_LABEL: Record<DrawerBoxType, string> = { wood: 'Wood box', metal: 'Metal box' };
export const DRAWER_TYPE_SUB: Record<DrawerBoxType, string> = {
  wood: 'Four wooden walls and a bottom',
  metal: 'Wooden back and bottom only — the sides are metal rails',
};
/** Köşe → [yan, ön / arka] parçası. */
export const DRAWER_CORNERS: Record<DrawerCornerKey, [DrawerWallKey, DrawerWallKey]> = { fl: ['left', 'front'], fr: ['right', 'front'], bl: ['left', 'back'], br: ['right', 'back'] };
const FACE_N: Record<DrawerPartKey, Vec3> = { left: [-1, 0, 0], right: [1, 0, 0], front: [0, 0, 1], back: [0, 0, -1], door: [0, 0, 1] };
const MIN_T = 1, MAX_T = 60;
/** Kapağın taşma adımları (`outer` ok adımı) bu önekle tanınır: her kurulumda ayardan yeniden yazılır, elle verilen adımlar korunur. */
const OVERLAY_STEP = 'dov-';
export const isDrawerOverlayStep = (s: { id?: string }): boolean => String(s.id ?? '').startsWith(OVERLAY_STEP);
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const num = (v: unknown, d: number, lo = 0, hi = 9999): number => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const WALL_REL = (v: unknown, d: DrawerBottomRel): DrawerBottomRel => (v === 'groove' || v === 'nail' ? v : d);

/** Kasa tipinde bu yuva var mı: metal kutuda yalnız TABAN, ARKA ve temsili KAPAK var — yanlar metal profil (panel değil), tahta ön yok. */
export const drawerSlotAllowed = (type: DrawerBoxType, slot: DrawerSlot): boolean =>
  type !== 'metal' || slot === 'back' || slot === 'bottom' || slot === 'door';
/** Kayıttan / elden gelen ayarı tamamlar (eksik alan → tipin varsayılanı; 1. aşamanın tek `mount` değeri kenarlara yayılır). */
export function normalizeDrawerConfig(raw: Partial<DrawerBoxConfig> | null | undefined): DrawerBoxConfig {
  const type: DrawerBoxType = raw?.type === 'metal' ? 'metal' : 'wood', d = DRAWER_BOX_DEFAULTS[type].config;
  const parts = {} as DrawerBoxConfig['parts'];
  for (const k of DRAWER_PARTS) {
    parts[k] = { on: drawerSlotAllowed(type, k) && (raw?.parts?.[k]?.on ?? d.parts[k].on), thickness: num(raw?.parts?.[k]?.thickness, d.parts[k].thickness, MIN_T, MAX_T) };
  }
  const joins = {} as DrawerBoxConfig['joins'];
  for (const c of Object.keys(DRAWER_CORNERS) as DrawerCornerKey[]) joins[c] = raw?.joins?.[c] === 'cross' ? 'cross' : 'side';
  const rd = raw?.door, dd = d.door;
  const door: DrawerBoxConfig['door'] = {
    on: rd?.on ?? dd.on, thickness: num(rd?.thickness, dd.thickness, MIN_T, MAX_T),
    overlay: { side: num(rd?.overlay?.side, dd.overlay.side, 0, 300), top: num(rd?.overlay?.top, dd.overlay.top, 0, 500), bottom: num(rd?.overlay?.bottom, dd.overlay.bottom, 0, 500) },
  };
  const b = raw?.bottom, db = d.bottom;
  const legacy = !b?.rel && (b?.mount === 'nailed' || b?.mount === 'grooved') ? b.mount : null;
  const legacyRel: DrawerBottomRel | null = legacy === 'nailed' ? 'nail' : legacy === 'grooved' ? 'groove' : null;
  const rel = {} as DrawerBoxConfig['bottom']['rel'];
  for (const k of DRAWER_PARTS) rel[k] = WALL_REL(b?.rel?.[k] ?? legacyRel, db.rel[k]);
  const rdoor = b?.rel?.door ?? (legacy === 'nailed' ? 'butt' : legacy === 'grooved' ? 'groove' : undefined);
  rel.door = rdoor === 'groove' || rdoor === 'butt' ? rdoor : db.rel.door;
  return {
    type, parts, joins, door,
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
/** VF hangi yuvanın: yan / ön / arka / kapak işaretinden, taban kasanın arkalık grubundan. */
export function drawerSlotOfVf(vf: VirtualFace | undefined | null, st = useAppStore.getState()): DrawerSlot | null {
  if (!vf) return null;
  if (vf.drawerPart) return vf.drawerPart;
  return vf.backGroupId && st.backGroups.some(g => g.id === vf.backGroupId && g.drawerBottom) ? 'bottom' : null;
}
/** Yuvanın VF'si (taban: grubun ilk parçası) — yoksa undefined. */
export function drawerSlotVf(bodyId: string, slot: DrawerSlot, st = useAppStore.getState()): VirtualFace | undefined {
  if (slot !== 'bottom') return st.virtualFaces.find(f => f.shapeId === bodyId && f.drawerPart === slot);
  const g = drawerBottomsOf(bodyId, st)[0];
  return g ? st.virtualFaces.find(f => f.id === g.memberVfIds[0]) : undefined;
}
export const drawerSlotOn = (cfg: DrawerBoxConfig, slot: DrawerSlot): boolean =>
  (slot === 'bottom' ? cfg.bottom.on : slot === 'door' ? cfg.door.on : cfg.parts[slot].on);
export const drawerSlotThickness = (cfg: DrawerBoxConfig, slot: DrawerSlot): number =>
  (slot === 'bottom' ? cfg.bottom.thickness : slot === 'door' ? cfg.door.thickness : cfg.parts[slot].thickness);
/** Kapağın küpte kapladığı derinlik (kapak yoksa 0). Küp derinliği = kasa derinliği + bu. */
export const drawerDoorDepth = (cfg: DrawerBoxConfig): number => (cfg.door.on ? cfg.door.thickness : 0);
/** Tabanın ön kenarı neye bakar: ön duvar, yoksa kapak, o da yoksa hiçbir şey (taban küpün önünde biter). */
export const drawerFrontBound = (cfg: DrawerBoxConfig): 'front' | 'door' | null => (cfg.parts.front.on ? 'front' : cfg.door.on ? 'door' : null);
/** Tabanın sınırladığı kenarlar (var olan duvarlar + ön sınır) ve her birinin birleşimi. */
export function drawerBottomEdges(cfg: DrawerBoxConfig): Array<{ key: DrawerWallKey | 'door'; rel: DrawerBottomRel }> {
  const fb = drawerFrontBound(cfg);
  const keys: Array<DrawerWallKey | 'door'> = [...(['left', 'right', 'back'] as const).filter(k => cfg.parts[k].on), ...(fb ? [fb] : [])];
  return keys.map(key => ({ key, rel: cfg.bottom.rel[key] }));
}
/** Herhangi bir kenarda kanal var mı (yoksa taban kasanın altında durur, `start` okunmaz). */
export const drawerBottomGrooved = (cfg: DrawerBoxConfig): boolean => drawerBottomEdges(cfg).some(e => e.rel === 'groove');

/** HAZIR KURULUŞLAR (resimli kartlar): her biri beş kenarın birleşimini birden yazar. Elle karışık seçimde hiçbiri seçili görünmez. */
export type DrawerBottomPreset = 'groove' | 'frontBackOn' | 'under';
export const DRAWER_BOTTOM_PRESETS: Array<{ key: DrawerBottomPreset; label: string; sub: string; rel: DrawerBoxConfig['bottom']['rel'] }> = [
  { key: 'groove', label: 'All in a groove', sub: 'every wall has a groove', rel: { left: 'groove', right: 'groove', front: 'groove', back: 'groove', door: 'groove' } },
  { key: 'frontBackOn', label: 'Front & back on top', sub: 'sides grooved', rel: { left: 'groove', right: 'groove', front: 'nail', back: 'nail', door: 'groove' } },
  { key: 'under', label: 'Under the walls', sub: 'walls stand on it', rel: { left: 'nail', right: 'nail', front: 'nail', back: 'nail', door: 'butt' } },
];
export function drawerBottomPresetOf(cfg: DrawerBoxConfig): DrawerBottomPreset | null {
  const keys = drawerBottomEdges(cfg).map(e => e.key);
  return DRAWER_BOTTOM_PRESETS.find(p => keys.every(k => p.rel[k] === cfg.bottom.rel[k]))?.key ?? null;
}

/** Köşe birleşimlerinden VF sırası (önce gelen geçer); kapak her zaman en önde. Fırıldak dizilişte (döngü) yanlar önce. */
export function drawerOrderFor(cfg: DrawerBoxConfig): { order: DrawerPartKey[]; cyclic: boolean } {
  const door: DrawerPartKey[] = cfg.door.on ? ['door'] : [];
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
/** Yuvanın TEMSİLİ kutusu (gövde-yerel; sahnedeki hayalet + vurgu + küçük resimler). `size` = küp (kapak dahil). */
export function drawerSlotBox(cfg: DrawerBoxConfig, size: { w: number; h: number; d: number }, slot: DrawerSlot): { min: Vec3; max: Vec3 } {
  const { w, h } = size, dz = drawerDoorDepth(cfg), d = size.d - dz, j = drawerJoinsEffective(cfg), t = (k: DrawerWallKey) => (cfg.parts[k].on ? cfg.parts[k].thickness : 0);
  const b = cfg.bottom, grooved = drawerBottomGrooved(cfg), bt = b.thickness, base = grooved ? b.start : 0;
  const relOf = (k: DrawerWallKey | 'door') => b.rel[k];
  /** duvar tabanın üstüne oturuyorsa altı tabanın üst yüzünde biter */
  const y0 = (k: DrawerWallKey) => (b.on && relOf(k) === 'nail' ? base + bt : 0);
  if (slot === 'door') {
    const o = cfg.door.overlay;
    return { min: [-o.side, -o.bottom, d], max: [w + o.side, h + o.top, d + cfg.door.thickness] };
  }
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
  return `${walls} wall${walls === 1 ? '' : 's'}${cfg.door.on ? ' + door' : ''} · ${bottom}`;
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
    const vfId = bounds[k]?.vfId, part = vfId ? st.virtualFaces.find(f => f.id === vfId)?.drawerPart : undefined;
    if (!part) continue;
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
    mk('l', [-1, 0, 0], [0, size.h / 2, zc], o.side, 0), mk('r', [1, 0, 0], [size.w, size.h / 2, zc], o.side, 1),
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
    customParameters: (body.parameters?.customParameters as unknown[]) ?? [], updateShape: useAppStore.getState().updateShape,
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
  const sig = { walls: JSON.stringify([cfg.type, cfg.parts, cfg.joins, cfg.door, size]), bottom: JSON.stringify(cfg.bottom) };
  const applied = body.parameters?.drawerApplied as { walls?: string; bottom?: string; doorD?: number } | undefined;
  const wallsSame = applied?.walls === sig.walls && prevVfs.length === order.length && order.every(k => !!prev.get(k)?.panel);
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
  // Gövdedeki ayar (`drawerBox`) ÇAĞIRANINDIR: kurulum sürerken kullanıcı yeni bir ayar yazmış olabilir — burada ezilirse o değişiklik kaybolur
  // (sıradaki kurulum eski ayarı okur). Yalnız gövdede hiç ayar yoksa yazılır; her kurulum kendi imzasını (`drawerApplied`) bırakır.
  const bodyParams = (x: Shape, extra: Record<string, unknown>) => ({ ...x.parameters, ...(x.parameters?.drawerBox ? {} : { drawerBox: clone(cfg) }), ...extra });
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
  if (live.length && (!cfg.bottom.on || !live.every(sameBounds))) { for (const g of live) deleteBackGroupWithMembers(g.id); live = []; }
  let bottom = false;
  if (cfg.bottom.on && live.length) {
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
    useAppStore.setState({ drawerDoorShown: true, drawerEdgeMark: null });   // her açılışta kapak görünür başlar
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
  applying = applyDrawerBox(body.id, cfg).catch(e => console.warn('[YAGO][ÇEKMECE] kurulum hatası:', e));
  await applying;
  applying = null;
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
export const setDrawerSlotOn = (slot: DrawerSlot, on: boolean) =>
  (on && !drawerSlotAllowed(drawerConfigOf(editBody())?.type ?? 'wood', slot) ? undefined : slot === 'bottom' ? setDrawerBottom({ on }, 0) : slot === 'door' ? setDrawerDoor({ on }, 0) : setDrawerPart(slot, { on }, 0));
export const setDrawerSlotThickness = (slot: DrawerSlot, thickness: number) =>
  (slot === 'bottom' ? setDrawerBottom({ thickness }) : slot === 'door' ? setDrawerDoor({ thickness }) : setDrawerPart(slot, { thickness }));
/** Tabanın bir kenardaki (ya da birkaç kenardaki: iki yan birlikte) birleşimi — duvar: kanal / üstte · kapak: kanal / düz. */
export const setDrawerBottomRel = (key: DrawerWallKey | 'door' | ReadonlyArray<DrawerWallKey | 'door'>, rel: DrawerBottomRel) =>
  setDrawerConfig(c => ({ ...c, bottom: { ...c.bottom, rel: { ...c.bottom.rel, ...Object.fromEntries((typeof key === 'string' ? [key] : key).map(k => [k, rel])) } } }), 0);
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
  setDrawerConfig(() => defaultDrawerConfig(type), 0);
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
    customParameters: (cur.parameters?.customParameters as unknown[]) ?? [], updateShape: useAppStore.getState().updateShape,
  } as Parameters<typeof applyShapeChanges>[0]);
  await requestRebuild(cur.id);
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
