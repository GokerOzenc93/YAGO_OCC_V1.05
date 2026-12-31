/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   ÇİZİM DOSYASI — CAD'in bulut kaydı (bkz. ../Cloud.ts, server/worker.js)
   ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
   ÇİZİM (.yago)  Sahnenin saf veri dökümü: gövdeler (DrawerService.BodySnapshot — geometri yazılmaz, açılışta paneller VF'den kurulur ve
                  motor üretir), yerleşmiş çekmeceler, katmanlar, malzeme atamaları, mekân (Space), 2B çizim (Draft) ve ölçüler (Dim).
                  Çizim ERP'deki ANA LİSTE satırına (iş) bağlıdır: firma klasörü / cizimler / <iş> / cizim.yago  (SIKI PAKET, bkz. packBytes; eski gzip'li dosyalar da okunur).
   KATALOG        Modül kataloğu ayrı dosyada (CatalogService.ts): seçili gövde buradaki `packBody` dökümüyle kataloğa yazılır, katalogdan
                  gelen döküm `placePack` ile sahneye kurulur.
   Çekmece kasaları dökülmez: yerleşmiş çekmecenin kaydı (ray + kasa kimliği) yazılır, kasa gövdesi açılışta kütüphaneden yeniden kurulur
   (PanelEngine her üretimin sonunda DrawerService.syncDrawerUnits'i çağırır).
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
import { create } from 'zustand';
import * as THREE from 'three';
import {
  type BackGroup, type DoorGroup, type DrawerUnit, type PanelGroup, type Shape, type VirtualFace, canvasSnapshot, childPanelsOf, engineLoad, entryGate, moduleIds, requestRebuild, sceneAtRest, sceneCaches,
  sceneSwap, shapeById, useAppStore,
} from './store';
import { type BodySnapshot, closeDrawerWorkshop, isBodySnapshot, restoreBody, snapshotBody, solveDrawerUnit, whenUnitsSynced } from './DrawerService';
import { type PlinthSet } from './PlinthService';
import { type CustomParameter, type Vec3, applyBodyParams, liveSketchFeatures, cloneJson } from './Geometry';
import { GROUND_PLANE, cancelCommand, useDraft } from './Draft';
import { cancelDim, dimOutside, useDim } from './Dim';
import { useSpace } from './Space';
import { holdNotchSync } from './NotchService';
import { loadMaterials, matForChain, panelChain, useMats } from './MaterialService';
import { formShopHooks, formShopOpen } from './DoorForms';
import { type EngineMark, decorPending, engineMarkOf, setEngineMark, whenBodySettled, whenRebuildIdle, withEngineSession } from './PanelEngine';
import { type BrepTriInfo, geometryFromMeshData, shapeFromBytes, shapeToBytes, startCutWorker, stopCutWorker } from './CutWorker';
import { type LinkKind, CloudError, FOLDERS, api, dropFileUrl, errText, files, openCache, useSession } from '../Cloud';
import { bodyHandles, bodyHinges, bodyLifts } from './HingeService';
import { bodyHangers } from './HangerService';
import { bodyBandTotals, bodyBanding, bodyJoints } from './ConnectorService';
import { bodyItemsOf, itemByMetre, solveItem } from './ItemService';
import { resolveLeg } from './AccessoryService';

/* ───────────────────────────── döküm biçimi ───────────────────────────── */
/** Bir gövde + ona bağlı her şey (yeri, çekmeceleri, katman ve malzeme atamaları). Çizimde liste halinde, katalogda tek başına durur. */
export interface BodyPack {
  snap: BodySnapshot;
  at: { position: Vec3; rotation: Vec3; scale: Vec3 };
  units: DrawerUnit[];
  layers: Record<string, string>;
  mats: Record<string, string>;
}
export interface ProjectDoc {
  app: 'yago-cad'; v: 1; savedAt: number;
  bodies: BodyPack[];
  /** gövdeye bağlı olmayan katman / malzeme atamaları (duvar, zemin, katman geneli …) */ layers: Record<string, string>; mats: Record<string, string>;
  space: Record<string, unknown>; draft: Record<string, unknown>; dims: Record<string, unknown>;
}
const SPACE_KEYS = ['nodes', 'walls', 'cols', 'beams', 'opens', 'tops', 'tiles', 'floor', 'show', 'layers', 'cfg', 'ccfg', 'bcfg', 'ocfg', 'tcfg', 'lcfg'] as const;
const clone = cloneJson;
const isBody = (s: Shape): boolean => s.type !== 'panel' && !s.parameters?.drawerUnitId;

/** Gövdenin kimlikleri (gövde, VF, panel, gruplar) — atama anahtarlarını (`vf:<id>`, `grp:<id>`, `mod:<gövde>:…`) gövdeye bağlamak için. */
export function packIds(snap: BodySnapshot, minLen = 6): string[] {
  return [snap.body.id, ...snap.vfs.map(v => v.id), ...snap.panels.map(p => p.id), ...snap.panelGroups.map(g => g.id), ...snap.doorGroups.map(g => g.id),
    ...snap.backGroups.map(g => g.id), ...snap.plinthSets.map(g => g.id)].filter(x => typeof x === 'string' && x.length >= minLen);
}
const keysOf = (map: Record<string, string>, ids: Set<string>): Record<string, string> =>
  Object.fromEntries(Object.entries(map).filter(([k]) => k.split(':').slice(1).some(part => ids.has(part))));
export function packBody(shapeId: string): BodyPack | null {
  const st = useAppStore.getState(), body = shapeById(shapeId, st.shapes), snap = body ? snapshotBody(shapeId) : null;
  if (!body || !snap) return null;
  // Çalışma sırasında yazılan geçici alanlar dökülmez.
  const ids = new Set(packIds(snap));
  return clone({
    snap, at: { position: body.position, rotation: body.rotation, scale: body.scale },
    units: st.drawerUnits.filter(u => u.shapeId === shapeId).map(u => ({ ...u, bodyId: null })),
    layers: keysOf(st.objectLayers, ids), mats: keysOf(useMats.getState().assign, ids),
  });
}
export function serializeProject(): ProjectDoc {
  const st = useAppStore.getState(), sp = useSpace.getState() as unknown as Record<string, unknown>, d = useDraft.getState(), dm = useDim.getState();
  // Katalogdan "Edit module" ile açılan geçici gövde çizimin parçası değildir: ne kendisi ne de katman / malzeme / ölçü kayıtları yazılır.
  const temp = st.tempBodyId, tp = temp ? packBody(temp) : null, tempIds = temp ? moduleIds(temp, st.shapes) : null;
  const bodies = st.shapes.filter(b => isBody(b) && b.id !== temp).map(b => packBody(b.id)).filter((p): p is BodyPack => !!p);
  const owned = new Set([...bodies, ...(tp ? [tp] : [])].flatMap(b => [...Object.keys(b.layers), ...Object.keys(b.mats)]));
  const rest = (map: Record<string, string>) => Object.fromEntries(Object.entries(map).filter(([k]) => !owned.has(k)));
  return clone({
    app: 'yago-cad', v: 1, savedAt: Date.now(), bodies,
    layers: rest(st.objectLayers), mats: rest(useMats.getState().assign),
    space: Object.fromEntries(SPACE_KEYS.map(k => [k, sp[k]])),
    draft: (() => { const own = new Set(d.planes.filter(p => p.frame).map(p => p.id)); return { planes: d.planes.filter(p => !own.has(p.id)), entities: d.entities.filter(e => !own.has(e.plane)) }; })(),   // çerçeveli düzlem (kapak formu atölyesi) çizimin parçası değildir
    dims: { dims: tempIds ? dm.dims.filter(x => dimOutside(x, tempIds)) : dm.dims, style: dm.style, visible: dm.visible },
  }) as ProjectDoc;
}

/* ───────────────────────────── sahneyi boşalt / kur ───────────────────────────── */
/** Açık araçlar (seçme kipleri, sahne okları, komutlar) kapanır ve motor durana dek beklenir. */
export async function quiesce(): Promise<void> {
  cancelCommand(); cancelDim();
  const d = useDraft.getState();
  if (d.isolate || d.session || d.planePick || d.activePlane !== GROUND_PLANE.id) { const { exitFace } = await import('./DraftView'); await exitFace(); }
  const st = useAppStore.getState();
  if (st.drawerEdit) await closeDrawerWorkshop(false);   // açık çekmece atölyesi kaydedilmeden kapanır (asıl sahne geri gelir)
  if (formShopOpen()) await formShopHooks.close?.();   // kapak formu atölyesi de
  useAppStore.setState({
    selectedShapeId: null, secondarySelectedShapeId: null, selectedPanelRow: null, selectedPanelRowParentId: null, selectedPanelGroupId: null, selectedDoorGroupId: null,
    selectedBackGroupId: null, backFocusVfIds: [], sceneExtrudePanelId: null, sceneExStatus: null, refIsolateId: null, faceExtrudeMode: false, faceExtrudeTargetPanelId: null,
    faceExtrudeSelectedFace: null, faceExtrudeRefCandidate: null, faceExtrudeCavityGroupId: null, faceExtrudePlinthId: null, panelMoveMode: false, panelMoveTargetPanelId: null,
    panelMoveAxis: null, panelRotateMode: false, panelRotateTargetPanelId: null, panelRotateAxis: null, raycastMode: false, raycastPendingVf: null, quickBodyMode: false,
    volumePickMode: null, volumePickGroupId: null, doorPickMode: false, backPickMode: false, plinthPickMode: false, doorRefPickGroupId: null, backRefPickGroupId: null,
    showFaceRoles: false, drawerFit: null, hingeFit: null, liftFit: null, hangerFit: null, bayDraft: null,
  });
  for (const b of useAppStore.getState().shapes) if (b.type !== 'panel') await whenRebuildIdle(b.id, 20000);
}
/** Sahneyi tümüyle boşaltır (yeni / başka çizim açılmadan önce). */
export async function clearScene(): Promise<void> { await quiesce(); wipeScene(); }
function wipeScene(): void {
  sceneSwap.muted = true;
  try { useAppStore.setState({ shapes: [], virtualFaces: [], panelGroups: [], doorGroups: [], backGroups: [], plinthSets: [], drawerUnits: [], objectLayers: {}, focusId: null, tempBodyId: null }); }
  finally { sceneSwap.muted = false; }
  useDraft.setState({ planes: [GROUND_PLANE], activePlane: GROUND_PLANE.id, entities: [], selection: [], undoStack: [], redoStack: [] });
  useDim.setState({ dims: [], selection: [], undo: [], result: null, preview: null });
  useSpace.setState({ nodes: {}, walls: [], cols: [], beams: [], opens: [], tops: [], tiles: [], chain: null, sel: null, hover: null, undo: [], redo: [], layers: { wall: null, floor: null, struct: null } });
  useMats.setState({ assign: {}, preview: null });
  // Önceki çizimin katıları ve ağları da bırakılır.
  for (const c of sceneCaches) c.clear();
  sceneSwap.still.clear(); entryGate.ready.clear();
}
/** Gövde paketini sahneye kurar (kimlikler paketteki gibi). Çekmece kayıtları ve atamalar üretimden ÖNCE yazılır: motor üretimin sonunda kasaları kurar. */
/** `resize`: modül kayıttan farklı ölçü / parametreyle kurulur (katalog) — gövde ham kurulur, ölçü uygulanır, üretim BİR KEZ yapılır. */
export async function placePack(pack: BodyPack, title: string, resize?: { W: number; H: number; D: number; custom: CustomParameter[] }, /** üretimi çağıran ister */ raw = false): Promise<string | null> {
  if (!isBodySnapshot(pack.snap)) return null;
  if (shapeById(pack.snap.body.id)) return null;   // aynı kimlik sahnede: iki kez kurulmaz
  // Gövde kurulurken kertik eşitlemesi bekler; kurulum bitince (bırakılınca) hemen çalışır — konan dolap kolonun / kirişin içindeyse kertilir.
  const releaseNotch = holdNotchSync();
  try {
    useAppStore.setState(s => ({ drawerUnits: [...s.drawerUnits, ...(pack.units ?? []).map(u => ({ ...u, bodyId: null }))], objectLayers: { ...s.objectLayers, ...(pack.layers ?? {}) } }));
    if (pack.mats && Object.keys(pack.mats).length) useMats.setState(s => ({ assign: { ...s.assign, ...pack.mats } }));
    const id = await restoreBody(pack.snap, { position: pack.at.position, rotation: pack.at.rotation }, title, !resize && !raw);
    if (id && resize) await withEngineSession(title, async () => { await applyBodyParams(id, resize); await whenBodySettled(id); });
    if (id && pack.at.scale?.some(v => Math.abs(v - 1) > 1e-9)) useAppStore.getState().updateShape(id, { scale: pack.at.scale });
    return id;
  } finally { releaseNotch(); }
}
/** Çizimi kurar. Gövdeler GİZLİ üretilir ve hepsi hazır olunca birlikte, yerlerinde görünür (yerleşme animasyonu yok). `ready`: bu dosyanın bu
 *  tarayıcıda saklı üretilmiş sahnesi — ondaki gövdeler için motor hiç çalışmaz. */
export async function restoreProject(doc: ProjectDoc, onProgress?: (done: number, total: number) => void, ready?: ReadyScene | null): Promise<{ bodies: number; failed: number }> {
  if (!doc || doc.app !== 'yago-cad' || !Array.isArray(doc.bodies)) throw new Error('This file is not a Yago drawing.');
  await clearScene();
  useAppStore.setState({ sceneHidden: true });
  try {
    const sp = doc.space ?? {}, d = doc.draft ?? {}, dm = doc.dims ?? {};
    useSpace.setState(Object.fromEntries(SPACE_KEYS.filter(k => sp[k] !== undefined).map(k => [k, sp[k]])) as never);
    if (Array.isArray(d.planes) && d.planes.length) useDraft.setState({ planes: d.planes, entities: Array.isArray(d.entities) ? d.entities : [] } as never);
    if (Array.isArray(dm.dims)) useDim.setState({ dims: dm.dims, ...(dm.style ? { style: dm.style } : {}), visible: dm.visible !== false } as never);
    useAppStore.setState({ objectLayers: { ...(doc.layers ?? {}) } });
    useMats.setState({ assign: { ...(doc.mats ?? {}) } });
    if (Object.keys(doc.mats ?? {}).length || doc.bodies.some(b => Object.keys(b.mats ?? {}).length)) void loadMaterials();
    let got = new Set<string>();
    if (ready) { try { got = placeReady(ready, doc); } catch (e) { console.warn('[YAGO][ÇİZİM] hazır sahne kurulamadı, motor üretecek:', e); wipeBodies(); } }
    const rest = doc.bodies.filter(p => !got.has(p?.snap?.body?.id)), ids: string[] = [];
    let failed = 0;
    if (rest.length) startCutWorker();
    const title = 'Opening drawing';
    for (const pack of rest) {
      try { const id = await placePack(pack, title, undefined, true); if (id) ids.push(id); else failed++; }
      catch (e) { failed++; console.warn('[YAGO][ÇİZİM] gövde kurulamadı:', pack?.snap?.body?.id, e); }
    }
    if (ids.length) {
      await withEngineSession(title, async () => {
        for (const [i, id] of ids.entries()) { await requestRebuild(id); onProgress?.(got.size + i + 1, doc.bodies.length); }
        await Promise.all(ids.map(id => whenBodySettled(id)));
        await whenUnitsSynced();
      });
      // Delikler işçide kesiliyor: kısa sürecekse beklenir (açılır açılmaz delik belirmesin), uzunsa sahne gösterilir.
      for (const t0 = Date.now(); decorPending() && Date.now() - t0 < 2500;) await new Promise(r => setTimeout(r, 30));
    }
    for (const s of useAppStore.getState().shapes) if (s.type === 'panel') sceneSwap.still.add(s.id);   // yeni doğmadılar: giriş animasyonu yok
    return { bodies: got.size + ids.length, failed };
  } finally { useAppStore.setState({ sceneHidden: false }); }
}

/* ───────────────────────────── HAZIR SAHNE (bu tarayıcıda; Cloud.openCache) ─────────────────────────────
   Goker, 23 Ara 2026: "kaydedilen proje açılırken de hızlı açılsın". Kayıttan ve motorla açılıştan sonra, sahne durulunca, üretilmiş gövdeler
   (ağ + B-Rep baytları + motorun kesici işaretleri) tarayıcıya yazılır. Aynı dosya yeniden açılınca doğrudan sahneye konur. İmza = dosyanın özeti +
   kütüphaneler + program sürümü; biri değiştiyse motor yeniden üretir. Çizim adımı olan panelli gövde saklanmaz (motorun çizim cebi kayıtlarına
   bağlı) — o gövde her açılışta üretilir. */
interface MeshRec { p: Float32Array; i: Uint32Array; b: BrepTriInfo | null }
interface ShapeRec { s: Omit<Shape, 'geometry' | 'replicadShape' | 'ungroovedGeometry'>; g: number; u: number; /** kesilmemiş ağ görüntülenenle eşleşiyor */ link: boolean; r: number; m: EngineMark | null }
export interface ReadyScene {
  doc: string; bodies: string[]; shapes: ShapeRec[]; meshes: MeshRec[]; solids: Uint8Array[];
  vfs: VirtualFace[]; panelGroups: PanelGroup[]; doorGroups: DoorGroup[]; backGroups: BackGroup[]; plinthSets: PlinthSet[]; units: DrawerUnit[];
}
const wipeBodies = (): void => {
  sceneSwap.muted = true;
  try { useAppStore.setState({ shapes: [], virtualFaces: [], panelGroups: [], doorGroups: [], backGroups: [], plinthSets: [], drawerUnits: [] }); } finally { sceneSwap.muted = false; }
};
function placeReady(R: ReadyScene, doc: ProjectDoc): Set<string> {
  const packs = new Map(doc.bodies.map(b => [b.snap.body.id, b])), got = new Set(R.bodies.filter(id => packs.has(id)));
  if (got.size !== R.bodies.length) throw new Error('cache does not match the drawing');
  const oc = window.__ocInstance, geo = R.meshes.map(m => geometryFromMeshData({ vertices: m.p, triangles: m.i, brep: m.b })), solid = R.solids.map(b => shapeFromBytes(oc, b));
  const shapes = R.shapes.map((x): Shape => {
    const s = { ...x.s, geometry: geo[x.g], ...(x.r >= 0 ? { replicadShape: solid[x.r] } : {}), ...(x.u >= 0 ? { ungroovedGeometry: geo[x.u] } : {}) } as Shape;
    if (x.link && s.ungroovedGeometry) s.ungroovedGeometry.userData.groovedUuid = s.geometry.uuid;
    if (x.m) setEngineMark(s, x.m);
    return s;
  });
  const mine = [...got].map(id => packs.get(id)!);
  sceneSwap.muted = true;
  try {
    useAppStore.setState(s => ({
      shapes, virtualFaces: R.vfs, panelGroups: R.panelGroups, doorGroups: R.doorGroups, backGroups: R.backGroups, plinthSets: R.plinthSets, drawerUnits: R.units,
      objectLayers: Object.assign({ ...s.objectLayers }, ...mine.map(p => p.layers ?? {})),
    }));
  } finally { sceneSwap.muted = false; }
  useMats.setState(s => ({ assign: Object.assign({ ...s.assign }, ...mine.map(p => p.mats ?? {})) }));
  return got;
}
async function readyScene(): Promise<{ data: ReadyScene; size: number } | null> {
  const st = useAppStore.getState(), doc = JSON.stringify(serializeProject()), oc = window.__ocInstance;
  const plain = (id: string) => childPanelsOf(id, st.shapes).every(p => p.geometry && p.replicadShape && !(p as Shape & { shapedGeometry?: unknown }).shapedGeometry && !liveSketchFeatures(p).length
    && !p.parameters?.postExtrudeSteps?.length) && !st.virtualFaces.some(f => f.shapeId === id && !f.hasPanel && !f.plinthId);
  const hosted = (id: string) => st.drawerUnits.filter(u => u.shapeId === id);
  const bodies = st.shapes.filter(b => isBody(b) && b.geometry && plain(b.id) && hosted(b.id).every(u => u.bodyId && shapeById(u.bodyId, st.shapes) && plain(u.bodyId))).map(b => b.id);
  if (!bodies.length) return null;
  const own = new Set([...bodies, ...bodies.flatMap(id => hosted(id).map(u => u.bodyId as string))]), of = (x: { shapeId: string }) => own.has(x.shapeId);
  const meshes: MeshRec[] = [], solids: Uint8Array[] = [], gAt = new Map<THREE.BufferGeometry, number>(), rAt = new Map<object, number>();
  let size = 0;
  const mesh = (g: THREE.BufferGeometry): number => {
    let k = gAt.get(g); if (k !== undefined) return k;
    const p = g.getAttribute('position').array as Float32Array, i = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: p.length / 3 }, (_, n) => n);
    k = meshes.push({ p: Float32Array.from(p), i, b: (g.userData.brep as BrepTriInfo | undefined) ?? null }) - 1; gAt.set(g, k); size += p.length * 4 + i.length * 8;
    return k;
  };
  const shapes: ShapeRec[] = [];
  let t = performance.now();
  for (const s of st.shapes) {
    if (!own.has(s.type === 'panel' ? String(s.parameters?.parentShapeId ?? '') : s.id)) continue;
    const { geometry, replicadShape, ungroovedGeometry, groupId: _g, isolated: _i, ...rest } = s;
    let r = -1;
    if (replicadShape) { const k = rAt.get(replicadShape); if (k !== undefined) r = k; else { const b = shapeToBytes(oc, replicadShape); size += b.length; r = solids.push(b) - 1; rAt.set(replicadShape, r); } }
    shapes.push({ s: rest, g: mesh(geometry), u: ungroovedGeometry ? mesh(ungroovedGeometry) : -1, link: ungroovedGeometry?.userData.groovedUuid === geometry.uuid, r, m: s.type === 'panel' ? engineMarkOf(s) : null });
    if (performance.now() - t > 12) { await new Promise(res => setTimeout(res, 16)); t = performance.now(); }   // kullanıcı çalışırken takılma olmasın
  }
  return { size, data: { doc, bodies, shapes, meshes, solids, vfs: st.virtualFaces.filter(of), panelGroups: st.panelGroups.filter(of), doorGroups: st.doorGroups.filter(of), backGroups: st.backGroups.filter(of),
    plinthSets: st.plinthSets.filter(of), units: st.drawerUnits.filter(of) } };
}
const digest = async (data: BufferSource): Promise<string> => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
/** Program sürümü: yayında paketin adı (içeriğe göre değişir); geliştirmede motor dosyalarının özeti. */
let _build: Promise<string> | null = null;
const ENGINE_FILES = ['PanelEngine', 'Geometry', 'CutWorker', 'ConnectorService', 'PanelGroupService', 'DoorService', 'BackService', 'DrawerService', 'HingeService', 'HangerService', 'PlinthService', 'ProjectFile'];
const buildId = (): Promise<string> => (_build ??= !import.meta.env.DEV ? Promise.resolve(import.meta.url.split('/').pop() ?? '')
  : Promise.all(ENGINE_FILES.map(n => fetch(`/src/cad/${n}.ts`).then(r => r.text()))).then(t => digest(new TextEncoder().encode(t.join('\n')))));
async function readySig(file: Uint8Array): Promise<string> {
  const s = useAppStore.getState();
  const lib = JSON.stringify([s.connectors, s.connectorLayouts, s.panelTypeConfig, s.edgeBandConfig, s.legModels, s.legPresets, s.drawerBoxes, s.drawerRails, s.hinges, s.hingeSets, s.lifts, s.hangers,
    s.accessoryModels.map(m => [m.id, m.createdAt])]);
  return `${await digest(file as BufferSource)}|${await digest(new TextEncoder().encode(lib))}|${await buildId()}`;
}
let _keepRun = 0;
/** Sahne durulunca (motor, kesim ve animasyonlar bitince), çizim hâlâ bu dosyayla aynıysa hazır sahneyi saklar. */
async function keepReady(jobId: string, file: Uint8Array): Promise<void> {
  const run = ++_keepRun;
  try {
    for (let i = 0; i < 120; i++) {
      await new Promise(r => setTimeout(r, 500));
      const d = dget(), st = useAppStore.getState();
      if (run !== _keepRun || d.job?.id !== jobId) return;
      if (d.loading || d.saving || rebase || !sceneAtRest() || engineLoad.active || decorPending() || st.engineBusy || st.drawerEdit || st.tempBodyId || formShopOpen()) continue;
      if (signature() !== baseSig) return;   // o arada değiştirildi: sonraki kayıtta saklanır
      const r = await readyScene();
      if (r && run === _keepRun && signature() === baseSig) await openCache.put(jobId, await readySig(file), r.data, r.size);
      return;
    }
  } catch (e) { console.warn('[YAGO][ÇİZİM] hazır sahne saklanamadı:', e); }
}

/* ───────────────────────────── SIKI PAKET (.yago) + küçük resim ─────────────────────────────
   Goker, 23 Ara 2026: "proje boyutu minimumda olsun, en sıkı şekilde saklansın". Dosya, çizim dökümüne ÖZEL bir modelle paketlenir: her bitin
   olasılığı karakter bağlamlarından, JSON'un yapısından (hangi alan, dizinin kaçıncı sayısı, aynı alanın önceki değeri) ve en uzun tekrardan
   kestirilir, aritmetik kodlanır (PAQ ailesi). Ölçüm: gzip'in yaklaşık üçte biri – yarısı. Kayıpsızdır; kayıttan önce geri açılıp karşılaştırılır,
   tutmazsa gzip yazılır. Biçim: "YGO2" + 4 bayt boy + akış. MODELİN HİÇBİR SABİTİ DEĞİŞTİRİLEMEZ (eski dosyalar açılmaz) — gerekirse YGO3 eklenir. */
const PACK_MAGIC = [0x59, 0x47, 0x4f, 0x32];
/** Modelin ön bilgisi: dökümde hep geçen alan adları ve kalıplar (biçimin parçası). */
const PACK_PRIME = `{"app":"yago-cad","v":1,"savedAt":1798,"bodies":[{"snap":{"v":1,"body":{"id":"box-1798","type":"box","color":"#2563eb","parameters":{"width":820,"height":600,"depth":560,"quickBody":{"base":"legs","thickness":18,"joins":{"tl":"side","tr":"side","bl":"side","br":"side"},"plinth":{"height":100,"front":0,"rear":50,"rearPlinth":true},"legs":{"count":0,"height":100,"diameter":50,"side":60,"front":60,"rear":60},"back":{"enabled":true,"placement":"inner","thickness":8,"setback":10,"inset":10,"clear":{"front":0.5,"back":0.5,"depth":1}},"top":{"panel":true,"front":{"kind":"none","size":100,"setback":0},"rear":{"kind":"none","size":100,"setback":0},"backRel":"groove"},"bottom":{"panel":true,"front":{"kind":"none","size":100,"setback":0},"rear":{"kind":"none","size":100,"setback":0},"backRel":"groove"}},"quickBodyRules":2,"customParameters":[]}},"vfs":[{"id":"vf-1798","shapeId":"box-1798","normal":[0,-1,0],"center":[300,0,300],"description":"Legs","hasPanel":false,"interior":true,"plinthId":"plinth-1798","vertices":[[0,0,0],[600,0,0],[600,0,600],[0,0,600]]},{"id":"vf-1798","shapeId":"box-1798","normal":[-1,0,0],"center":[0,300,300],"vertices":[[0,100,560],[0,600,560],[0,600,0],[0,100,0]],"description":"Left","hasPanel":true,"parentFaceShape":true,"touchingSiblingIds":[],"sideRelations":{},"faceGroupDescriptor":{"normal":[-1,0,0],"normalizedCenter":[0,0.5,0.5],"area":180000,"isCurved":false,"axisDirection":"x-","axisPosition":0},"doorBound":true,"backBound":true,"quickBand":{"n":[0,-1,0],"from":"contour","skip":100},"regionAnchor":[0,0.5,0.5],"quickBody":"left","rawFaceBBox":{"xMin":-560,"xMax":0,"yMin":-600,"yMax":0,"xSpan":560,"ySpan":600}},{"id":"vf-1798","shapeId":"box-1798","normal":[0,1,0],"center":[300,600,300],"vertices":[[802,600,0],[18,600,0],[18,600,560],[802,600,560]],"description":"Top","hasPanel":true,"parentFaceShape":true,"touchingSiblingIds":["panel-vf-1798","panel-vf-1798"],"sideRelations":{"panel-vf-1798":-1,"panel-vf-1798":1},"faceGroupDescriptor":{"normal":[0,1,0],"normalizedCenter":[0.5,1,0.5],"area":180000,"isCurved":false,"axisDirection":"y+","axisPosition":600},"doorBound":true,"backBound":true,"regionAnchor":[0.5,600,0.5],"quickBody":"top","rawFaceBBox":{"xMin":-560,"xMax":0,"yMin":-820,"yMax":0,"xSpan":560,"ySpan":820}},{"id":"vf-1798","shapeId":"box-1798","normal":[0,-1,0],"center":[300,100,300],"vertices":[[18,100,0],[802,100,0],[802,100,560],[18,100,560]],"description":"Bottom","hasPanel":true,"parentFaceShape":true,"touchingSiblingIds":["panel-vf-1798","panel-vf-1798"],"sideRelations":{"panel-vf-1798":-1,"panel-vf-1798":1},"faceGroupDescriptor":{"normal":[0,-1,0],"normalizedCenter":[0.5,0,0.5],"area":180000,"isCurved":false,"axisDirection":"y-","axisPosition":0},"doorBound":true,"backBound":true,"stackDepth":100,"regionAnchor":[0.5,100,0.5],"quickBody":"bottom","rawFaceBBox":{"xMin":0,"xMax":560,"yMin":-820,"yMax":0,"xSpan":560,"ySpan":820}},{"id":"vf-back-1798","shapeId":"box-1798","normal":[0,0,-1],"center":[410,350,10],"vertices":[[8,108,10],[812,108,10],[812,592,10],[8,592,10]],"description":"Back","hasPanel":true,"parentFaceShape":false,"interior":true,"backGroupId":"back-1798","backIndex":0,"regionAnchor":[410,350,10]},{"id":"vf-int-1798","shapeId":"box-1798","normal":[0,1,0],"center":[410,359,289.25],"vertices":[[18,359,18.5],[802,359,18.5],[802,359,560],[18,359,560]],"description":"Fixed shelf","hasPanel":true,"parentFaceShape":false,"interior":true,"groupId":"shelf-1798","groupIndex":0,"regionAnchor":[410,359,289.25]},{"id":"vf-door-1798","shapeId":"box-1798","normal":[0,0,1],"center":[410,300,578],"vertices":[[3,3,578],[817,3,578],[817,597,578],[3,597,578]],"description":"Door","hasPanel":true,"parentFaceShape":false,"interior":true,"doorGroupId":"door-1798","doorIndex":0,"regionAnchor":[410,300,578]}],"panels":[{"id":"panel-vf-1798","color":"#ffffff","parameters":{"width":500,"height":600,"depth":18,"parentShapeId":"box-1798","faceIndex":-1,"virtualFaceId":"vf-1798","arrowRotated":false,"panelThickness":18}}],"panelGroups":[{"id":"shelf-1798","shapeId":"box-1798","kind":"shelf","axis":1,"facing":1,"arrow":{"axis":2,"facing":-1},"anchorFrac":[0.5,0.5,0.5],"name":"Shelf","cavity":{"min":[18,118,18.5],"max":[802,582,560]},"region":[{"min":[18,118,18.5],"max":[802,582,34.125]}],"count":1,"gaps":[{"value":223,"locked":false}],"thickness":18,"memberThicknesses":[18],"memberVfIds":["vf-int-1798"],"createdAt":1798,"boxMode":true,"boxFrac":{"min":[0.03,0.5,0.5],"max":[0.97,0.97,1]}}],"doorGroups":[{"id":"door-1798","shapeId":"box-1798","axis":2,"side":1,"placement":"outer","bounds":{"uMin":{"vfId":"vf-1798"},"uMax":{"vfId":"vf-1798"},"vMin":{"body":true},"vMax":{"vfId":"vf-1798"}},"depthRef":{"vfId":"vf-1798"},"rect":{"u0":0,"u1":820,"v0":0,"v1":600,"front":560},"anchor":[0.5,0.5],"tree":{"id":"dl-1798","kind":"leaf","type":"left"},"faceBox":{"min":[0,0,560],"max":[820,600,560]},"edgeGaps":{"uMin":3,"uMax":3,"vMin":3,"vMax":3},"gap":3,"thickness":18,"memberVfIds":["vf-door-1798"],"name":"Door","createdAt":1798}],"backGroups":[{"id":"back-1798","shapeId":"box-1798","setback":10,"inset":10,"axis":2,"side":-1,"placement":"inner","bounds":{"uMin":{"vfId":"vf-1798"},"uMax":{"vfId":"vf-1798"},"vMin":{"vfId":"vf-1798"},"vMax":{"vfId":"vf-1798"}},"depthRef":{"vfId":"vf-1798"},"rect":{"u0":18,"u1":802,"v0":118,"v1":582,"front":0},"anchor":[300,350],"tree":{"id":"bl-1798","kind":"leaf"},"gap":0,"thickness":8,"faceBox":{"min":[0,0,0],"max":[820,600,0]},"memberVfIds":["vf-back-1798"],"name":"Back","createdAt":1798,"grooveClear":{"front":0.5,"back":0.5,"depth":1},"quickBody":true,"depthRefLive":false}],"plinthSets":[{"id":"plinth-1798","shapeId":"box-1798","name":"Legs","vfId":"vf-1798","box":{"min":[0,0,0],"max":[600,100,600]},"host":{"min":[0,0],"max":[600,600]},"legs":{"count":4,"diameter":45,"side":60,"front":60,"rear":60,"legModelId":"leg-std-sample","presetId":"legset-1798","ownLayout":false},"createdAt":1798,"bottomVfId":"vf-1798","quickBody":true}]},"at":{"position":[0,0,0],"rotation":[0,0,0],"scale":[1,1,1]},"units":[],"layers":{},"mats":{}}],"layers":{},"mats":{},"space":{"nodes":{},"walls":[],"cols":[],"beams":[],"opens":[],"floor":{"on":true,"over":100},"show":{"wall":true,"floor":true,"struct":true,"glass":true,"pvc":true,"door":true,"hw":true,"sill":true},"layers":{"wall":null,"floor":null,"struct":null},"cfg":{"h":2700,"t":200,"angle":"axis"},"ccfg":{"w":400,"d":400,"h":2700,"rot":0},"bcfg":{"w":250,"d":500,"top":2700,"rot":0},"ocfg":{"door":{"model":"01ML201","w":1110,"h":2180,"sill":0,"swing":"in","hand":"l"},"window":{"model":"C","w":1200,"h":1220,"sill":900,"swing":"in","hand":"l"}}},"draft":{"planes":[{"id":"ground","kind":"ground","origin":[0,0,0],"u":[1,0,0],"v":[0,0,-1],"n":[0,1,0],"label":"Ground"}],"entities":[]},"dims":{"dims":[],"style":{"text":12,"arrow":9,"arrowKind":"open","gap":5,"over":7,"prec":1,"aprec":1,"color":"#1c1917","spacing":26},"visible":true}}`;
/** Üstel, yalnız dört işlemle: Math.exp son basamakta tarayıcıdan tarayıcıya değişebilir, model ise her yerde AYNI sayıları üretmeli. */
const exactExp = (x: number): number => { const y = x / 1024; let t = 1, s = 1; for (let i = 1; i < 12; i++) { t = t * y / i; s += t; } for (let i = 0; i < 10; i++) s *= s; return s; };
let _curve: { sq: Uint16Array; st: Int16Array } | null = null;
/** Lojistik eğri (sq: −12…12 → olasılık/65536) ve tersi (st: olasılık/4096 → ×256). */
function curve(): { sq: Uint16Array; st: Int16Array } {
  if (_curve) return _curve;
  const sq = new Uint16Array(6144), st = new Int16Array(4096);
  for (let d = 0; d < 6144; d++) sq[d] = Math.max(1, Math.min(65535, Math.floor(65536 / (1 + exactExp((3072 - d) / 256)))));
  for (let p = 0, d = 0; p < 4096; p++) { while (d < 6143 && sq[d] < p * 16 + 8) d++; st[p] = d - 3072; }
  return (_curve = { sq, st });
}
const mix = (a: number, b: number): number => { const v = Math.imul(a ^ (b + 0x9e3779b9 + (a << 6) + (a >>> 2)), 0x2c1b3c6d); return v ^ (v >>> 15); };
function makeModel(buf: Uint8Array) {
  const { sq, st } = curve(), C = 8, NI = (C + 1) * 2, BITS = Math.max(15, Math.min(20, Math.ceil(Math.log2(buf.length + 1)) + 3)), MASK = (1 << BITS) - 1;
  const tab = new Uint32Array(C << BITS).fill(0x80000000), RATE = Float64Array.from({ length: 256 }, (_, n) => 1 / (Math.min(n, 120) + 1.4));
  const x = new Float64Array(NI), idx = new Int32Array(C), h = new Int32Array(8), W = new Float64Array(NI * 256 * 3).fill(0.12);
  const HB = 16, last = new Int32Array(1 << HB).fill(-1), mP = Float64Array.from({ length: 40 }, (_, i) => 1 - 1 / (i * 4 + 4)), mN = new Uint8Array(40);
  const aP = new Float64Array(768 * 33); for (let i = 0; i < 768; i++) for (let j = 0; j < 33; j++) aP[i * 33 + j] = sq[Math.min(6143, j * 192)];
  const mlq = (l: number) => (l < 16 ? l : l < 32 ? 16 + ((l - 16) >> 2) : l < 512 ? 20 + ((l - 32) >> 5) : 36);
  let mp = -1, ml = 0, mbit = -1, w0 = 0, aI = 0, aF = 0, c0 = 1, nb = 0, pos = 0, prMix = 32768;
  let inStr = false, esc = false, str = 0, strAt = 0, key = 0, elem = 0, word = 0, depth = 0, ai = 0, cur = 0, ref = -1, refOk = true;
  const stack = new Int32Array(256), aiS = new Int32Array(256), prevAt = new Map<number, number>();
  function contexts(): void {
    const b1 = pos > 0 ? buf[pos - 1] : 0, b2 = pos > 1 ? buf[pos - 2] : 0, b3 = pos > 2 ? buf[pos - 3] : 0, b4 = pos > 3 ? buf[pos - 4] : 0, o3 = b1 | b2 << 8 | b3 << 16, o4 = o3 | b4 << 24;
    const live = ref >= 0 && refOk, r1 = live ? buf[ref + pos - cur] : 256, r2 = live ? buf[ref + pos - cur + 1] : 0;
    h[0] = mix(3, o3); h[1] = mix(mix(5, o4), pos > 5 ? buf[pos - 5] | buf[pos - 6] << 8 : 0);
    h[2] = mix(mix(mix(8, key), ai > 40 ? 40 : ai), elem); h[3] = mix(mix(mix(9, key), stack[depth]), mix(elem, ai & 3));
    h[4] = mix(mix(10, r1 | r2 << 9), mix(key, live ? 1 : 0)); h[5] = mix(mix(11, r1), b1 | b2 << 8);
    h[6] = mix(mix(12, key), inStr ? 1 + Math.min(20, pos - strAt) : 0); h[7] = mix(mix(6, word), key);
    slots();
  }
  function slots(): void { for (let i = 0; i < C; i++) idx[i] = (i << BITS) + (mix(h[i], c0) & MASK); }
  /** Sonraki bitin 1 olma olasılığı (/65536). */
  function predict(): number {
    w0 = ((ml === 0 ? 0 : ml < 16 ? 1 : 2) * 256 + c0) * NI;
    let s = 0;
    for (let i = 0; i < C; i++) {
      const v = tab[idx[i]], n = v & 1023, j = i * 2;
      if (n) { const p = v >>> 20, t = st[p]; x[j] = t; x[j + 1] = n > 3 ? p - 2048 : (p - 2048) / 2; s += t * W[w0 + j] + x[j + 1] * W[w0 + j + 1]; } else x[j] = x[j + 1] = 0;
    }
    const j = C * 2;
    mbit = ml > 0 && (buf[mp] | 256) >> (8 - nb) === c0 ? (buf[mp] >> (7 - nb)) & 1 : -1;
    if (mbit >= 0) { const p = Math.floor(mP[mlq(ml)] * 4095), t = st[p]; x[j] = mbit ? t : -t; x[j + 1] = mbit ? p - 2048 : 2048 - p; s += x[j] * W[w0 + j] + x[j + 1] * W[w0 + j + 1]; } else x[j] = x[j + 1] = 0;
    const d = s > 3071 ? 6143 : s < -3071 ? 1 : Math.floor(s) + 3072;
    prMix = sq[d];
    // Son düzeltme: bu durumda gerçekleşen oran.
    const k = Math.floor(d / 192); aF = d / 192 - k; aI = ((mbit >= 0 ? 256 + (mbit << 8) : 0) + c0) * 33 + k;
    const pr = Math.floor((prMix * 3 + aP[aI] * (1 - aF) + aP[aI + 1] * aF) / 4);
    return pr < 24 ? 24 : pr > 65512 ? 65512 : pr;
  }
  function update(bit: number): void {
    const to = bit ? 65535 : 0, err = (to - prMix) * (1.5 / 4294967296);
    for (let i = 0; i < NI; i++) W[w0 + i] += x[i] * err;
    const a = aF > 0.5 ? aI + 1 : aI; aP[a] += (to - aP[a]) / 64;
    for (let i = 0; i < C; i++) { const k = idx[i], v = tab[k], n = v & 1023, p = v >>> 10; tab[k] = ((p + Math.floor(((bit ? 4194303 : 0) - p) * RATE[n])) << 10 | (n < 255 ? n + 1 : n)) >>> 0; }
    if (mbit >= 0) { const k = mlq(ml), hit = mbit === bit; mP[k] += ((hit ? 1 : 0) - mP[k]) / (mN[k] + 5.5); if (mN[k] < 250) mN[k]++; if (!hit) ml = 0; }
    c0 = c0 << 1 | bit; nb++;
    if (nb < 8) { slots(); return; }
    byte(c0 & 255); c0 = 1; nb = 0; contexts();
  }
  function byte(c: number): void {
    buf[pos++] = c;
    if (ml > 0 && buf[mp] === c) { mp++; if (ml < 65535) ml++; } else ml = 0;
    if (pos >= 5) {
      const k = mix(buf[pos - 1] | buf[pos - 2] << 8 | buf[pos - 3] << 16 | buf[pos - 4] << 24, buf[pos - 5]) >>> (32 - HB);
      if (!ml) { mp = last[k]; if (mp >= 0) { while (ml < 400 && mp - ml > 0 && buf[mp - ml - 1] === buf[pos - ml - 1]) ml++; if (ml < 5) ml = 0; } }
      last[k] = pos;
    }
    if (refOk && ref >= 0 && buf[ref + pos - 1 - cur] !== c) refOk = false;
    word = (c >= 48 && c <= 57) || ((c | 32) >= 97 && (c | 32) <= 122) ? mix(word, c) : 0;
    if (inStr) { if (esc) esc = false; else if (c === 92) esc = true; else if (c === 34) inStr = false; else str = mix(str, c); elem = mix(elem, c); return; }
    if (c === 34) { inStr = true; str = 0; strAt = pos; elem = mix(elem, c); }
    else if (c === 58) { key = str; elem = 0; ai = 0; start(); }
    else if (c === 123 || c === 91) { if (depth < 255) depth++; stack[depth] = key; aiS[depth] = ai; ai = 0; elem = 0; if (c === 91) start(); }
    else if (c === 125 || c === 93) { key = stack[depth]; ai = aiS[depth]; if (depth) depth--; elem = 1; }
    else if (c === 44) { ai++; elem = 0; start(); }
    else elem = mix(elem, c);
  }
  /** Yeni değer başlıyor: aynı alanın (dizide aynı sıranın) bir önceki değeri örnek alınır. */
  function start(): void { const k = mix(mix(key, stack[depth]), Math.min(ai, 12)); ref = prevAt.get(k) ?? -1; refOk = true; cur = pos; prevAt.set(k, pos); }
  contexts();
  for (const c of PRIME()) for (let i = 7; i >= 0; i--) { predict(); update(c >> i & 1); }
  return { predict, update };
}
const PRIME = () => new TextEncoder().encode(PACK_PRIME);
const split = (lo: number, hi: number, p: number): number => { const r = hi - lo; return lo + Math.floor(r / 65536) * p + Math.floor((r % 65536) * p / 65536); };
const breathe = async (t: { at: number }): Promise<void> => { if (performance.now() - t.at > 24) { await new Promise(r => setTimeout(r, 0)); t.at = performance.now(); } };
export async function packBytes(src: Uint8Array): Promise<Uint8Array> {
  const n = src.length, m = makeModel(new Uint8Array(PRIME().length + n + 1)), out: number[] = [...PACK_MAGIC, n & 255, n >>> 8 & 255, n >>> 16 & 255, n >>> 24];
  const tick = { at: performance.now() };
  let lo = 0, hi = 0xffffffff;
  for (let q = 0; q < n; q++) { const c = src[q]; if (!(q & 1023)) await breathe(tick); for (let i = 7; i >= 0; i--) {
    const bit = c >> i & 1, mid = split(lo, hi, m.predict());
    if (bit) hi = mid; else lo = mid + 1;
    m.update(bit);
    while (((lo ^ hi) & 0xff000000) === 0) { out.push(hi >>> 24); lo = (lo << 8) >>> 0; hi = (hi << 8 | 255) >>> 0; }
  } }
  for (let k = 1; k <= 4; k++) { const sh = 2 ** (32 - 8 * k), v = Math.ceil(lo / sh) * sh; if (v <= hi) { for (let i = 0; i < k; i++) out.push(Math.floor(v / 2 ** (24 - 8 * i)) & 255); break; } }
  while (out.length > 8 && out[out.length - 1] === 0) out.pop();
  return Uint8Array.from(out);
}
export async function unpackBytes(u8: Uint8Array): Promise<Uint8Array> {
  const n = (u8[4] | u8[5] << 8 | u8[6] << 16 | u8[7] << 24) >>> 0, base = PRIME().length, all = new Uint8Array(base + n + 1), m = makeModel(all);
  const tick = { at: performance.now() };
  let at = 8, lo = 0, hi = 0xffffffff, x = 0;
  for (let i = 0; i < 4; i++) x = (x << 8 | (u8[at++] ?? 0)) >>> 0;
  for (let k = 0; k < n * 8; k++) {
    if (!(k & 8191)) await breathe(tick);
    const mid = split(lo, hi, m.predict()), bit = x <= mid ? 1 : 0;
    if (bit) hi = mid; else lo = mid + 1;
    m.update(bit);
    while (((lo ^ hi) & 0xff000000) === 0) { lo = (lo << 8) >>> 0; hi = (hi << 8 | 255) >>> 0; x = (x << 8 | (u8[at++] ?? 0)) >>> 0; }
  }
  return all.slice(base, base + n);
}
async function encodeDoc(text: string): Promise<Uint8Array> {
  const raw = new TextEncoder().encode(text);
  try {
    const out = await packBytes(raw), back = await unpackBytes(out);
    if (back.length === raw.length && back.every((v, i) => v === raw[i])) return out;
    console.warn('[YAGO][ÇİZİM] sıkı paket doğrulanamadı, gzip yazılıyor');
  } catch (e) { console.warn('[YAGO][ÇİZİM] sıkı paketlenemedi, gzip yazılıyor:', e); }
  if (typeof CompressionStream === 'undefined') return raw;
  return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}
async function decodeDoc(u8: Uint8Array): Promise<string> {
  if (PACK_MAGIC.every((v, i) => u8[i] === v)) return new TextDecoder().decode(await unpackBytes(u8));
  if (u8[0] !== 0x1f || u8[1] !== 0x8b || typeof DecompressionStream === 'undefined') return new TextDecoder().decode(u8);
  return new Response(new Blob([u8 as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
/** Sahnenin o anki görüntüsü, küçültülmüş WebP (ana listedeki önizleme); tarayıcı WebP yazamıyorsa JPEG. */
export async function sceneThumb(maxW = 360, quality = 0.7): Promise<{ blob: Blob; ext: 'webp' | 'jpg' } | null> {
  try {
    const url = canvasSnapshot.fn?.('image/jpeg', 0.95); if (!url) return null;
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, maxW / img.width), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k));
    const g = cv.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, cv.width, cv.height);
    const as = (type: string) => new Promise<Blob | null>(r => cv.toBlob(r, type, quality));
    const webp = await as('image/webp'); if (webp?.type === 'image/webp') return { blob: webp, ext: 'webp' };
    const jpg = await as('image/jpeg'); return jpg ? { blob: jpg, ext: 'jpg' } : null;
  } catch { return null; }
}

/* ───────────────────────────── AÇIK ÇİZİM (iş satırına bağlı) ───────────────────────────── */
/** ERP'deki ana liste satırı — çizim buna kaydolur. */
export interface DocJob { id: string; no: number; name: string; customer_name: string | null; project_name: string | null; drawing_path: string | null; thumb_path?: string | null }
export interface DocState {
  job: DocJob | null;
  /** açılıyor / kaydediliyor (ekran kilidi + başlıkta durum) */ loading: string | null; saving: boolean;
  /** kaydedilmemiş değişiklik var */ dirty: boolean; savedAt: number | null;
  /** son işlem mesajı (başlıkta kısa süre görünür) */ note: { text: string; tone: 'ok' | 'err' } | null;
  /** CAD'den panele dönüş (kök bileşen bağlar) */ exit: (() => void) | null;
}
export const useDoc = create<DocState>(() => ({ job: null, loading: null, saving: false, dirty: false, savedAt: null, note: null, exit: null }));
const dget = useDoc.getState, dset = useDoc.setState;
let noteT: ReturnType<typeof setTimeout> | null = null;
function say(text: string, tone: 'ok' | 'err' = 'ok'): void {
  if (noteT) clearTimeout(noteT);
  dset({ note: { text, tone } });
  noteT = setTimeout(() => dset({ note: null }), tone === 'err' ? 9000 : 3500);
}
export const drawingPath = (jobId: string): string => `${FOLDERS.drawings}/${jobId}/cizim.yago`;
const thumbPath = (jobId: string, ext: string): string => `${FOLDERS.images}/isler/${jobId}.${ext}`;

/* KAYDEDİLMEMİŞ DEĞİŞİKLİK: sahnenin dökümü, son kayıt / açılıştaki dökümle karşılaştırılır (geometri değil veri — motorun kendi yazıları sayılmaz).
   Depolar değişince kısa bir gecikmeyle bakılır; açılış / kayıttan sonraki ilk sakin an yeni taban sayılır. */
let baseSig: string | null = null, rebase = true, sigT: ReturnType<typeof setTimeout> | null = null, watching = false;
const signature = (): string => { const d = serializeProject() as Partial<ProjectDoc>; delete d.savedAt; return JSON.stringify(d); };
function checkDirty(): void {
  sigT = null;
  if (!dget().job || dget().loading || dget().saving) return;
  if (engineLoad.active || useAppStore.getState().engineBusy) { poke(900); return; }
  const sig = signature();
  if (rebase) { baseSig = sig; rebase = false; if (dget().dirty) dset({ dirty: false }); return; }
  const dirty = sig !== baseSig;
  if (dirty !== dget().dirty) dset({ dirty });
}
function poke(ms = 1200): void { if (sigT) clearTimeout(sigT); sigT = setTimeout(checkDirty, ms); }
function watch(): void {
  if (watching) return; watching = true;
  useAppStore.subscribe((s, p) => { if (s.shapes !== p.shapes || s.virtualFaces !== p.virtualFaces || s.panelGroups !== p.panelGroups || s.doorGroups !== p.doorGroups
    || s.backGroups !== p.backGroups || s.plinthSets !== p.plinthSets || s.drawerUnits !== p.drawerUnits || s.objectLayers !== p.objectLayers) poke(); });
  useDraft.subscribe((s, p) => { if (s.entities !== p.entities || s.planes !== p.planes) poke(); });
  useDim.subscribe((s, p) => { if (s.dims !== p.dims) poke(); });
  useSpace.subscribe((s, p) => { if (s.nodes !== p.nodes || s.walls !== p.walls || s.cols !== p.cols || s.beams !== p.beams || s.opens !== p.opens || s.tops !== p.tops || s.tiles !== p.tiles) poke(); });
  useMats.subscribe((s, p) => { if (s.assign !== p.assign) poke(); });
  // Kaydedilmemiş değişiklikle sekme kapatılırsa tarayıcı sorar.
  window.addEventListener('beforeunload', e => { if (dget().job && dget().dirty) { e.preventDefault(); e.returnValue = ''; } });
}

/** İŞİN ÇİZİMİNİ AÇ: sahne boşalır; işin kayıtlı çizimi varsa kurulur, yoksa boş sahneyle başlanır. */
export async function openJobDrawing(job: DocJob): Promise<void> {
  watch();
  dset({ job, loading: 'Opening drawing…', dirty: false, savedAt: null, note: null });
  try {
    const down = job.drawing_path ? files.get(job.drawing_path, 'company') : null;   // inerken sahne boşalır
    down?.catch(() => undefined);
    await clearScene();
    if (down) {
      const buf = await down;
      if (!buf) say('The drawing file of this job was not found — opened empty.', 'err');
      else {
        const file = new Uint8Array(buf), ready = await readySig(file).then(sig => openCache.get<ReadyScene>(job.id, sig)).catch(() => null);
        const doc = JSON.parse(ready?.doc ?? await decodeDoc(file)) as ProjectDoc;
        const r = await restoreProject(doc, (i, n) => dset({ loading: `Opening drawing… ${i} / ${n}` }), ready);
        if (!ready && !r.failed) void keepReady(job.id, file);
        dset({ savedAt: doc.savedAt ?? null });
        if (r.failed) say(`${r.failed} ${r.failed === 1 ? 'body' : 'bodies'} could not be opened.`, 'err');
      }
    }
  } catch (e) { console.error('[YAGO][ÇİZİM] açılamadı:', e); say(`Could not open the drawing: ${errText(e)}`, 'err'); }
  finally { rebase = true; dset({ loading: null, dirty: false }); poke(1500); }
}
/** KAYDET: çizim işin klasörüne yazılır, iş satırına bağlanır; önizleme görseli de güncellenir. */
/* ───────────────────────────── işin ihtiyacı (stok) ─────────────────────────────
   Çizim kaydedilince sahnedeki HAM kullanım sayılır ve işin satırına yazılır (PUT /jobs/<iş>/needs): hangi kayıttan (menteşe, ray, kasa, kalkar, askı,
   kulp, ayak, bağlayıcı, sahne aksesuarı) kaç tane, hangi malzemeden hangi kalınlıkta kaç m², hangi kenar bandından kaç metre. Stok KARTINA çevirme
   sunucudadır (kayıt ↔ stok kartı bağlantıları: Ui.StockLink, server/worker.js › expandNeeds) — bağlantı sonradan kurulsa da çizimi yeniden
   kaydetmek gerekmez. Kütüphane kaydı olmayan iki satırın (kenar bandı, malzemesi seçilmemiş paneller) adı panelde göründüğü için Türkçedir. `variant`: rayda ray boyu (mm), malzemede panel kalınlığı (mm), askı borusu / LED'de 'm' (satır metredir). Bir gövde sayılamazsa atlanır (kayıt yine tamamlanır). */
export interface NeedRow { kind: LinkKind; ref_id: string; ref_name: string; variant: string; qty: number; unit: string }
export function collectNeeds(): NeedRow[] {
  const st = useAppStore.getState(), temp = st.tempBodyId, acc = new Map<string, NeedRow>();
  const add = (kind: LinkKind, id: string | null | undefined, name: string, qty: number, unit: string, variant = '') => {
    if (!id || !(qty > 0)) return;
    const k = `${kind}|${id}|${variant}`, r = acc.get(k);
    if (r) r.qty += qty; else acc.set(k, { kind, ref_id: id, ref_name: name, variant, qty, unit });
  };
  const safe = (what: string, id: string, run: () => void) => { try { run(); } catch (e) { console.warn(`[YAGO][İHTİYAÇ] ${what} sayılamadı:`, id, e); } };
  for (const b of st.shapes) {
    if (b.type === 'panel' || b.id === temp) continue;
    // Levha ve kenar bandı: gövdenin (ve çekmece kasasının) bütün panelleri.
    safe('levha', b.id, () => {
      for (const p of bodyBanding(b.id, st)) {
        if (!p.size) continue;
        const m = matForChain(panelChain(p.vfId, st)), t = Math.round((p.tRange[1] - p.tRange[0]) * 10) / 10;
        add('material', m ? m.id : '-', m ? m.name : 'Malzemesi seçilmemiş paneller', (p.size[0] * p.size[1]) / 1e6, 'm²', t > 0 ? String(t) : '');
      }
      for (const r of bodyBandTotals(b.id, st).rows) add('band', `${r.band}x${r.width}`, `Kenar bandı ${r.band} mm · ${r.width} mm kenar`, r.length / 1000, 'mt');
    });
    if (!isBody(b)) continue;
    safe('menteşe', b.id, () => { for (const d of bodyHinges(b.id, st)) if (!d.off && !d.error && d.hinge) add('hinge', d.hinge.id, d.hinge.name, d.items.filter(i => i.ok).length, 'adet'); });
    safe('kalkar', b.id, () => { for (const d of bodyLifts(b.id, st)) if (!d.off && !d.error && d.lift) add('lift', d.lift.id, d.lift.name, d.spots.filter(x => x.ok).length, 'adet'); });
    safe('kulp', b.id, () => { for (const d of bodyHandles(b.id, st)) if (d.handle && !d.error) add('handle', d.handle.id, d.handle.name, d.spots.filter(x => !x.error).length, 'adet'); });
    safe('askı', b.id, () => { for (const h of bodyHangers(b.id, st)) if (h.on && h.hanger && !h.error) add('hanger', h.hanger.id, h.hanger.name, h.spots.filter(x => x.ok).length, 'adet'); });
    safe('çekmece', b.id, () => {
      for (const u of st.drawerUnits) {
        if (u.shapeId !== b.id) continue;
        const rail = st.drawerRails.find(r => r.id === u.railId), box = st.drawerBoxes.find(x => x.id === u.boxId);
        if (rail) { const len = solveDrawerUnit(u, st).length; add('rail', rail.id, rail.name, 1, 'takım', len > 0 ? String(Math.round(len)) : ''); }
        if (box) add('box', box.id, box.name, 1, 'adet');
      }
    });
    safe('ayak', b.id, () => { for (const s of st.plinthSets) if (s.shapeId === b.id) { const leg = resolveLeg(s.legs.legModelId, st); if (leg) add('leg', leg.id, leg.name, s.legs.count, 'adet'); } });
    safe('bağlayıcı', b.id, () => { for (const j of bodyJoints(b.id, st)) add('connector', j.connector.id, j.connector.name, j.positions.length, 'adet'); });
    safe('aksesuar', b.id, () => { 
      for (const it of bodyItemsOf(b)) {
        add('item', it.itemId, it.def?.name ?? 'Accessory', 1, 'adet');
        // Askı borusu / LED: ayrıca toplam boyu ('m' = metre başına bağlanan kartlar bunu okur; uç parçaları adet satırını).
        if (it.def && itemByMetre(it.def)) add('item', it.itemId, it.def.name, (solveItem(b, it, st)?.size[0] ?? it.def.size[0]) / 1000, 'mt', 'm');
      }
    });
  }
  return [...acc.values()].map(r => ({ ...r, qty: Math.round(r.qty * 1000) / 1000 }));
}
export async function saveProject(): Promise<boolean> {
  const { job, saving, loading } = dget();
  if (saving || loading) return false;
  if (useSession.getState().phase !== 'in') { say('Signed out — sign in again to save.', 'err'); return false; }
  if (!job) { say('This drawing is not linked to a job. Open it from a row of the main list.', 'err'); return false; }
  if (useAppStore.getState().drawerEdit) { say('Close the drawer workshop first.', 'err'); return false; }
  if (formShopOpen()) { say('Close the door form workshop first.', 'err'); return false; }
  dset({ saving: true });
  try {
    const doc = serializeProject(), path = drawingPath(job.id);
    const file = await encodeDoc(JSON.stringify(doc));
    await files.put(path, file, 'application/x-yago-drawing');
    const patch: Record<string, unknown> = { drawing_path: path };
    const th = await sceneThumb();
    let thumb = job.thumb_path;
    if (th) { try {
      const at = thumbPath(job.id, th.ext);
      await files.put(at, th.blob, th.blob.type); patch.thumb_path = thumb = at; dropFileUrl(at);
    } catch (e) { console.warn('[YAGO][ÇİZİM] önizleme kaydedilemedi:', e); } }
    await api(`/jobs/${job.id}`, { method: 'PATCH', body: patch });
    // İşin malzeme / donanım ihtiyacı (panel › İhtiyaç Planlama): yazılamazsa çizim yine kaydedilmiş sayılır.
    try { await api(`/jobs/${job.id}/needs`, { method: 'PUT', body: { rows: collectNeeds() } }); } catch (e) { console.warn('[YAGO][İHTİYAÇ] işin ihtiyaç listesi yazılamadı:', e); }
    if (job.thumb_path && thumb && job.thumb_path !== thumb) { dropFileUrl(job.thumb_path); void files.remove(job.thumb_path).catch(() => undefined); }   // eski (büyük JPEG) önizleme yer kaplamasın
    const d = clone(doc) as Partial<ProjectDoc>; delete d.savedAt; baseSig = JSON.stringify(d); rebase = false;
    dset({ job: { ...job, drawing_path: path, thumb_path: thumb }, dirty: false, savedAt: doc.savedAt });
    say('Saved');
    void keepReady(job.id, file);
    return true;
  } catch (e) {
    console.error('[YAGO][ÇİZİM] kaydedilemedi:', e);
    say(e instanceof CloudError && e.status === 507 ? 'Not saved: the storage space of your company is full.' : `Not saved: ${errText(e)}`, 'err');
    return false;
  } finally { dset({ saving: false }); }
}
/** Panele dönüldü: sahne, katılar, ağlar ve kesim işçisi (~200 MB) bırakılır. O arada başka çizim açıldıysa dokunulmaz (açılış kendisi boşaltır). */
export async function releaseDrawing(): Promise<void> {
  if (dget().job) return;
  await quiesce();
  if (dget().job) return;
  wipeScene(); stopCutWorker();
}
/** Panele dön. Kaydedilmemiş değişiklik varsa sorar (Kaydet / Kaydetme / Vazgeç — çağıran gösterir). */
export function closeDrawing(): void { dset({ job: null, dirty: false, savedAt: null, note: null }); baseSig = null; rebase = true; }
