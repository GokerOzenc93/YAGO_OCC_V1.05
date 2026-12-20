/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   ÇİZİM DOSYASI + DOLAP KATALOĞU — CAD'in bulut kaydı (bkz. ../Cloud.ts, server/worker.js)
   ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
   ÇİZİM (.yago)  Sahnenin saf veri dökümü: gövdeler (DrawerService.BodySnapshot — geometri yazılmaz, açılışta paneller VF'den kurulur ve
                  motor üretir), yerleşmiş çekmeceler, katmanlar, malzeme atamaları, mekân (Space), 2B çizim (Draft) ve ölçüler (Dim).
                  Çizim ERP'deki ANA LİSTE satırına (iş) bağlıdır: firma klasörü / cizimler / <iş> / cizim.yago  (gzip'li JSON).
   KATALOG        Seçili dolap tek kayıt olarak kataloğa eklenir: firma klasörü / katalog / <kayıt>.json. Listede Yago'nun varsayılan
                  kataloğu + firmanın kendi kayıtları birlikte görünür.
   Çekmece kasaları dökülmez: yerleşmiş çekmecenin kaydı (ray + kasa kimliği) yazılır, kasa gövdesi açılışta kütüphaneden yeniden kurulur
   (PanelEngine her üretimin sonunda DrawerService.syncDrawerUnits'i çağırır).
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
import { create } from 'zustand';
import { type DrawerUnit, type Shape, canvasSnapshot, engineLoad, sceneSwap, shapeById, useAppStore } from './store';
import { type BodySnapshot, closeDrawerWorkshop, isBodySnapshot, restoreBody, snapshotBody } from './DrawerService';
import { type Vec3, genId } from './Geometry';
import { GROUND_PLANE, cancelCommand, useDraft } from './Draft';
import { cancelDim, useDim } from './Dim';
import { useSpace } from './Space';
import { loadMaterials, useMats } from './MaterialService';
import { whenRebuildIdle } from './PanelEngine';
import { CloudError, FOLDERS, api, errText, files, useSession } from '../Cloud';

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
const SPACE_KEYS = ['nodes', 'walls', 'cols', 'beams', 'opens', 'floor', 'show', 'layers', 'cfg', 'ccfg', 'bcfg', 'ocfg'] as const;
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const isBody = (s: Shape): boolean => s.type !== 'panel' && !s.parameters?.drawerUnitId;

/** Gövdenin kimlikleri (gövde, VF, panel, gruplar) — atama anahtarlarını (`vf:<id>`, `grp:<id>`, `mod:<gövde>:…`) gövdeye bağlamak için. */
function idsOf(snap: BodySnapshot): string[] {
  return [snap.body.id, ...snap.vfs.map(v => v.id), ...snap.panels.map(p => p.id), ...snap.panelGroups.map(g => g.id), ...snap.doorGroups.map(g => g.id),
    ...snap.backGroups.map(g => g.id), ...snap.plinthSets.map(g => g.id)].filter(x => typeof x === 'string' && x.length >= 6);
}
const keysOf = (map: Record<string, string>, ids: Set<string>): Record<string, string> =>
  Object.fromEntries(Object.entries(map).filter(([k]) => k.split(':').slice(1).some(part => ids.has(part))));
export function packBody(shapeId: string): BodyPack | null {
  const st = useAppStore.getState(), body = shapeById(shapeId, st.shapes), snap = body ? snapshotBody(shapeId) : null;
  if (!body || !snap) return null;
  // Çalışma sırasında yazılan geçici alanlar dökülmez.
  const ids = new Set(idsOf(snap));
  return clone({
    snap, at: { position: body.position, rotation: body.rotation, scale: body.scale },
    units: st.drawerUnits.filter(u => u.shapeId === shapeId).map(u => ({ ...u, bodyId: null })),
    layers: keysOf(st.objectLayers, ids), mats: keysOf(useMats.getState().assign, ids),
  });
}
export function serializeProject(): ProjectDoc {
  const st = useAppStore.getState(), sp = useSpace.getState() as unknown as Record<string, unknown>, d = useDraft.getState(), dm = useDim.getState();
  const bodies = st.shapes.filter(isBody).map(b => packBody(b.id)).filter((p): p is BodyPack => !!p);
  const owned = new Set(bodies.flatMap(b => [...Object.keys(b.layers), ...Object.keys(b.mats)]));
  const rest = (map: Record<string, string>) => Object.fromEntries(Object.entries(map).filter(([k]) => !owned.has(k)));
  return clone({
    app: 'yago-cad', v: 1, savedAt: Date.now(), bodies,
    layers: rest(st.objectLayers), mats: rest(useMats.getState().assign),
    space: Object.fromEntries(SPACE_KEYS.map(k => [k, sp[k]])),
    draft: { planes: d.planes, entities: d.entities },
    dims: { dims: dm.dims, style: dm.style, visible: dm.visible },
  }) as ProjectDoc;
}

/* ───────────────────────────── sahneyi boşalt / kur ───────────────────────────── */
/** Açık araçlar (seçme kipleri, sahne okları, komutlar) kapanır ve motor durana dek beklenir. */
async function quiesce(): Promise<void> {
  cancelCommand(); cancelDim();
  const d = useDraft.getState();
  if (d.isolate || d.session || d.planePick || d.activePlane !== GROUND_PLANE.id) { const { exitFace } = await import('./DraftView'); await exitFace(); }
  const st = useAppStore.getState();
  if (st.drawerEdit) await closeDrawerWorkshop(false);   // açık çekmece atölyesi kaydedilmeden kapanır (asıl sahne geri gelir)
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
export async function clearScene(): Promise<void> {
  await quiesce();
  sceneSwap.muted = true;
  try { useAppStore.setState({ shapes: [], virtualFaces: [], panelGroups: [], doorGroups: [], backGroups: [], plinthSets: [], drawerUnits: [], objectLayers: {} }); }
  finally { sceneSwap.muted = false; }
  useDraft.setState({ planes: [GROUND_PLANE], activePlane: GROUND_PLANE.id, entities: [], selection: [], undoStack: [], redoStack: [] });
  useDim.setState({ dims: [], selection: [], undo: [], result: null, preview: null });
  useSpace.setState({ nodes: {}, walls: [], cols: [], beams: [], opens: [], chain: null, sel: null, hover: null, undo: [], redo: [], layers: { wall: null, floor: null, struct: null } });
  useMats.setState({ assign: {}, preview: null });
}
/** Gövde paketini sahneye kurar (kimlikler paketteki gibi). Çekmece kayıtları ve atamalar üretimden ÖNCE yazılır: motor üretimin sonunda kasaları kurar. */
async function placePack(pack: BodyPack, title: string): Promise<string | null> {
  if (!isBodySnapshot(pack.snap)) return null;
  if (shapeById(pack.snap.body.id)) return null;   // aynı kimlik sahnede: iki kez kurulmaz
  useAppStore.setState(s => ({ drawerUnits: [...s.drawerUnits, ...(pack.units ?? []).map(u => ({ ...u, bodyId: null }))], objectLayers: { ...s.objectLayers, ...(pack.layers ?? {}) } }));
  if (pack.mats && Object.keys(pack.mats).length) useMats.setState(s => ({ assign: { ...s.assign, ...pack.mats } }));
  const id = await restoreBody(pack.snap, { position: pack.at.position, rotation: pack.at.rotation }, title, true);
  if (id && pack.at.scale?.some(v => Math.abs(v - 1) > 1e-9)) useAppStore.getState().updateShape(id, { scale: pack.at.scale });
  return id;
}
export async function restoreProject(doc: ProjectDoc, onProgress?: (done: number, total: number) => void): Promise<{ bodies: number; failed: number }> {
  if (!doc || doc.app !== 'yago-cad' || !Array.isArray(doc.bodies)) throw new Error('This file is not a Yago drawing.');
  await clearScene();
  const sp = doc.space ?? {}, d = doc.draft ?? {}, dm = doc.dims ?? {};
  useSpace.setState(Object.fromEntries(SPACE_KEYS.filter(k => sp[k] !== undefined).map(k => [k, sp[k]])) as never);
  if (Array.isArray(d.planes) && d.planes.length) useDraft.setState({ planes: d.planes, entities: Array.isArray(d.entities) ? d.entities : [] } as never);
  if (Array.isArray(dm.dims)) useDim.setState({ dims: dm.dims, ...(dm.style ? { style: dm.style } : {}), visible: dm.visible !== false } as never);
  useAppStore.setState({ objectLayers: { ...(doc.layers ?? {}) } });
  useMats.setState({ assign: { ...(doc.mats ?? {}) } });
  if (Object.keys(doc.mats ?? {}).length || doc.bodies.some(b => Object.keys(b.mats ?? {}).length)) void loadMaterials();
  let ok = 0, failed = 0;
  for (const [i, pack] of doc.bodies.entries()) {
    try { if (await placePack(pack, `Opening drawing — body ${i + 1} of ${doc.bodies.length}`)) ok++; else failed++; }
    catch (e) { failed++; console.warn('[YAGO][ÇİZİM] gövde kurulamadı:', pack?.snap?.body?.id, e); }
    onProgress?.(i + 1, doc.bodies.length);
  }
  return { bodies: ok, failed };
}

/* ───────────────────────────── gzip + küçük resim ───────────────────────────── */
async function gzip(text: string): Promise<Blob> {
  const src = new Blob([text], { type: 'application/json' });
  if (typeof CompressionStream === 'undefined') return src;
  return new Response(src.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}
async function gunzip(buf: ArrayBuffer): Promise<string> {
  const u8 = new Uint8Array(buf);
  if (u8[0] !== 0x1f || u8[1] !== 0x8b || typeof DecompressionStream === 'undefined') return new TextDecoder().decode(u8);
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
/** Sahnenin o anki görüntüsü, küçültülmüş JPEG (ana listedeki önizleme / katalog kartı). */
export async function sceneThumb(maxW = 520, quality = 0.82): Promise<{ blob: Blob; dataUrl: string } | null> {
  try {
    const url = canvasSnapshot.fn?.('image/jpeg', 0.92); if (!url) return null;
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, maxW / img.width), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k));
    cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise<Blob | null>(r => cv.toBlob(r, 'image/jpeg', quality));
    return blob ? { blob, dataUrl: cv.toDataURL('image/jpeg', quality) } : null;
  } catch { return null; }
}

/* ───────────────────────────── AÇIK ÇİZİM (iş satırına bağlı) ───────────────────────────── */
/** ERP'deki ana liste satırı — çizim buna kaydolur. */
export interface DocJob { id: string; no: number; name: string; customer_name: string | null; project_name: string | null; drawing_path: string | null }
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
const thumbPath = (jobId: string): string => `${FOLDERS.images}/isler/${jobId}.jpg`;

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
  useSpace.subscribe((s, p) => { if (s.nodes !== p.nodes || s.walls !== p.walls || s.cols !== p.cols || s.beams !== p.beams || s.opens !== p.opens) poke(); });
  useMats.subscribe((s, p) => { if (s.assign !== p.assign) poke(); });
  // Kaydedilmemiş değişiklikle sekme kapatılırsa tarayıcı sorar.
  window.addEventListener('beforeunload', e => { if (dget().job && dget().dirty) { e.preventDefault(); e.returnValue = ''; } });
}

/** İŞİN ÇİZİMİNİ AÇ: sahne boşalır; işin kayıtlı çizimi varsa kurulur, yoksa boş sahneyle başlanır. */
export async function openJobDrawing(job: DocJob): Promise<void> {
  watch();
  dset({ job, loading: 'Opening drawing…', dirty: false, savedAt: null, note: null });
  try {
    await clearScene();
    if (job.drawing_path) {
      const buf = await files.get(job.drawing_path, 'company');
      if (!buf) say('The drawing file of this job was not found — opened empty.', 'err');
      else {
        const doc = JSON.parse(await gunzip(buf)) as ProjectDoc;
        const r = await restoreProject(doc, (i, n) => dset({ loading: `Opening drawing… ${i} / ${n}` }));
        dset({ savedAt: doc.savedAt ?? null });
        if (r.failed) say(`${r.failed} ${r.failed === 1 ? 'body' : 'bodies'} could not be opened.`, 'err');
      }
    }
  } catch (e) { console.error('[YAGO][ÇİZİM] açılamadı:', e); say(`Could not open the drawing: ${errText(e)}`, 'err'); }
  finally { rebase = true; dset({ loading: null, dirty: false }); poke(1500); }
}
/** KAYDET: çizim işin klasörüne yazılır, iş satırına bağlanır; önizleme görseli de güncellenir. */
export async function saveProject(): Promise<boolean> {
  const { job, saving, loading } = dget();
  if (saving || loading) return false;
  if (useSession.getState().phase !== 'in') { say('Signed out — sign in again to save.', 'err'); return false; }
  if (!job) { say('This drawing is not linked to a job. Open it from a row of the main list.', 'err'); return false; }
  if (useAppStore.getState().drawerEdit) { say('Close the drawer workshop first.', 'err'); return false; }
  dset({ saving: true });
  try {
    const doc = serializeProject(), path = drawingPath(job.id);
    await files.put(path, await gzip(JSON.stringify(doc)), 'application/x-yago-drawing');
    const patch: Record<string, unknown> = { drawing_path: path };
    const th = await sceneThumb();
    if (th) { try { await files.put(thumbPath(job.id), th.blob, 'image/jpeg'); patch.thumb_path = thumbPath(job.id); } catch (e) { console.warn('[YAGO][ÇİZİM] önizleme kaydedilemedi:', e); } }
    await api(`/jobs/${job.id}`, { method: 'PATCH', body: patch });
    const d = clone(doc) as Partial<ProjectDoc>; delete d.savedAt; baseSig = JSON.stringify(d); rebase = false;
    dset({ job: { ...job, drawing_path: path }, dirty: false, savedAt: doc.savedAt });
    say('Saved');
    return true;
  } catch (e) {
    console.error('[YAGO][ÇİZİM] kaydedilemedi:', e);
    say(e instanceof CloudError && e.status === 507 ? 'Not saved: the storage space of your company is full.' : `Not saved: ${errText(e)}`, 'err');
    return false;
  } finally { dset({ saving: false }); }
}
/** Panele dön. Kaydedilmemiş değişiklik varsa sorar (Kaydet / Kaydetme / Vazgeç — çağıran gösterir). */
export function closeDrawing(): void { dset({ job: null, dirty: false, savedAt: null, note: null }); baseSig = null; rebase = true; }

/* ───────────────────────────── DOLAP KATALOĞU ───────────────────────────── */
export interface CatalogItem {
  id: string; code: string; description: string; tags: string[];
  /** önizleme küpü + eski kayıt uyumu */ geometry_data: { type: string; parameters?: Record<string, number>; color?: string; rotation?: Vec3; scale?: Vec3 };
  shape_parameters?: Record<string, number | string>;
  preview_image?: string; created_at: string; updated_at: string;
  /** gövdenin tam dökümü (paneller, kapaklar, çekmeceler …). Yoksa (eski kayıt) kayıtlı ölçülerde boş kutu eklenir. */ pack?: BodyPack;
  /** Yago'nun varsayılan kataloğundan mı (firma silemez) */ scope?: 'company' | 'default';
}
const catalogPath = (id: string) => `${FOLDERS.catalog}/${encodeURIComponent(id)}.json`;
export const catalogService = {
  async getAll(): Promise<CatalogItem[]> {
    if (useSession.getState().phase !== 'in') return [];
    const list = await files.list(`${FOLDERS.catalog}/`, 'all'), out: CatalogItem[] = [];
    for (let i = 0; i < list.length; i += 6) {
      const part = await Promise.all(list.slice(i, i + 6).map(f => files.getJson<CatalogItem>(f.path, f.scope).then(x => (x ? { ...x, scope: f.scope } : null)).catch(() => null)));
      for (const x of part) if (x && x.id) out.push(x);
    }
    return out.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  },
  /** Seçili gövdeyi kataloğa yazar. */
  async saveBody(shapeId: string, meta: { code: string; description: string; tags: string[] }): Promise<CatalogItem> {
    const pack = packBody(shapeId), body = shapeById(shapeId);
    if (!pack || !body) throw new Error('Select a body first.');
    const p = body.parameters ?? {}, t = new Date().toISOString(), th = await sceneThumb(360, 0.8);
    const item: CatalogItem = {
      id: genId('cat'), code: meta.code.trim() || 'CABINET', description: meta.description.trim(), tags: meta.tags.map(x => x.trim()).filter(Boolean),
      geometry_data: { type: body.type || 'box', parameters: { width: Number(p.width) || 600, height: Number(p.height) || 600, depth: Number(p.depth) || 600 }, color: body.color },
      shape_parameters: { width: Number(p.width) || 600, height: Number(p.height) || 600, depth: Number(p.depth) || 600 },
      preview_image: th?.dataUrl, created_at: t, updated_at: t, pack,
    };
    await files.putJson(catalogPath(item.id), item);
    return item;
  },
  async delete(id: string): Promise<boolean> {
    try { await files.remove(catalogPath(id)); return true; } catch (e) { console.error('Error deleting catalog item:', e); return false; }
  },
  /** Katalog kaydını sahneye ekler: kimlikler yenilenir (aynı dolap birden çok kez eklenebilsin). Dökümü olmayan eski kayıt için false döner. */
  async insert(item: CatalogItem): Promise<boolean> {
    if (!item.pack || !isBodySnapshot(item.pack.snap)) return false;
    const tag = (Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 7)).padEnd(9, '0');
    const ids = [...new Set(idsOf(item.pack.snap))].sort((a, b) => b.length - a.length).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const pack = (ids.length ? JSON.parse(JSON.stringify(item.pack).replace(new RegExp(ids.join('|'), 'g'), m => `${m}_${tag}`)) : clone(item.pack)) as BodyPack;
    pack.units = (pack.units ?? []).map(u => ({ ...u, id: genId('dunit'), bodyId: null }));
    pack.at = { position: [0, 0, 0], rotation: pack.at?.rotation ?? [0, 0, 0], scale: [1, 1, 1] };
    const id = await placePack(pack, 'Inserting from catalog');
    if (id) useAppStore.getState().selectShape(id);
    return !!id;
  },
};
