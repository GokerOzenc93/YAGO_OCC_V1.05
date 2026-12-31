/* AKSESUAR KÜTÜPHANESİ. PlinthService'i içe aktarmaz (o buradan okur).
   1) Dosya → tek BufferGeometry (Three yükleyicileri + STEP), birim / yukarı eksen normalize, taban y=0. DWG / DXF içe aktarırken
      dwg2stl.wasm ile STL'ye çevrilip STL olarak kaydedilir. 2) Kalıcılık: IndexedDB `yago-accessories` (yoksa yalnız bellek).
   3) AYAK (Accessories › Legs) = temsili ayak ya da kendi modeli (1–3 parça; `legAssembly` istifler) + PANELDEKİ delikler (`legPanelHolesAt`).
      Hazır ayaklar üretici föylerinden (LEG_CATALOG). 4) AYAK DİZİLİMİ (Accessories › Leg layout; LegPreset) ayaktan bağımsızdır → `legsFromPreset`.
   5) Katmanlar: parça rengi. 6) Delik kesicileri (`holeCutterOf`): ayak · ray · menteşe · askı ortak kullanır. */
import * as THREE from 'three';
import { LIB_DBS, cloudLib, hazirFetch, libDbName } from '../Cloud';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  type AccessoryLayer, type AccessoryModel, type AccessoryUnit, type CavityBox, type Connector, type HoleSpec, type LegHole, type LegKind, type LegModel, type LegModelPart, type LegRep,
  type ConnectorLayoutSet, type DrawerBox, type DrawerRail, type Handle, type HandlePlace, type Hanger, type Hinge, type HingeSet, type Lift, type LegPartRole, type LegPreset, type PanelHole, type PanelTypeConfig, type EdgeBandConfig, normalizeEdgeBandConfig, normalizePanelTypeConfig, useAppStore,
} from './store';
import { type AxisDir, type Vec3, convertReplicadToThreeGeometry, genId, initReplicad, round1, type LegFifth, type LegRule, standardLegRules, standardOf } from './Geometry';

/* ───────────────────────────── Biçimler ───────────────────────────── */
/** Desteklenen uzantılar (küçük harf, noktasız) → yükleyici anahtarı. */
export const ACCESSORY_FORMATS: Record<string, { loader: string; label: string }> = {
  glb: { loader: 'gltf', label: 'glTF binary' }, gltf: { loader: 'gltf', label: 'glTF' },
  obj: { loader: 'obj', label: 'Wavefront OBJ' }, stl: { loader: 'stl', label: 'STL' },
  fbx: { loader: 'fbx', label: 'Autodesk FBX' }, dae: { loader: 'dae', label: 'Collada' },
  ply: { loader: 'ply', label: 'PLY' }, '3mf': { loader: '3mf', label: '3MF' }, '3ds': { loader: '3ds', label: '3DS' },
  amf: { loader: 'amf', label: 'AMF' }, wrl: { loader: 'wrl', label: 'VRML' }, vrml: { loader: 'wrl', label: 'VRML' },
  step: { loader: 'step', label: 'STEP' }, stp: { loader: 'step', label: 'STEP' },
};
/** İçe aktarırken STL'ye ÇEVRİLEN çizim biçimleri (ayrıştırıcıları yok: kütüphaneye STL baytları yazılır). */
export const CAD_CONVERT_EXTS = ['dwg', 'dxf'];
export const ACCESSORY_ACCEPT = [...Object.keys(ACCESSORY_FORMATS), ...CAD_CONVERT_EXTS].map(e => `.${e}`).join(',');
/** Biçimin olağan yukarı ekseni: CAD / baskı biçimleri Z-yukarı (AutoCAD STLOUT dahil), diğerleri Y-yukarı. */
export const defaultUpAxis = (fileName: string): 'y' | 'z' => (['stl', 'step', 'stp', '3mf', 'amf', 'ply'].includes(extOf(fileName)) ? 'z' : 'y');
export const UNIT_FACTOR: Record<AccessoryUnit, number> = { mm: 1, cm: 10, m: 1000, in: 25.4 };
const ROLE_ORDER: Record<LegPartRole, number> = { base: 0, stem: 1, top: 2 };
export const extOf = (fileName: string) => (fileName.split('.').pop() || '').toLowerCase();
export const isSupportedAccessoryFile = (fileName: string) => !!ACCESSORY_FORMATS[extOf(fileName)] || CAD_CONVERT_EXTS.includes(extOf(fileName));

/* ───────────────────────────── Dosya → geometri ───────────────────────────── */
const textOf = (buf: ArrayBuffer) => new TextDecoder().decode(buf);

/** MODELİN KENDİ MALZEMESİ: `geo` = normalize ağın aynı köşeleri + doku koordinatı + malzeme grupları; `mats[grup.materialIndex]`.
 *  Yalnız dosyada gerçekten renk / doku varsa gelir (STL · STEP · DWG'de yok → parça tek renk çizilir). */
export interface AccessoryLook { geo: THREE.BufferGeometry; mats: THREE.Material[] }
type RawLook = { uv: Float32Array; groups: Array<{ start: number; count: number; mat: number }>; mats: THREE.Material[] };
const plainMat = (m: THREE.Material): boolean => { const a = m as THREE.MeshStandardMaterial; return !a.map && !(a.metalness > 0.5 && a.metalnessMap) && (!a.color || (a.color.r > 0.79 && a.color.g > 0.79 && a.color.b > 0.79)); };
/** Dosyadaki malzeme → fiziksel tabanlı eşi (OBJ / FBX / DAE / 3DS Phong ya da Lambert verir). Ayna kopyalı parçalarda içi dışına dönmesin: iki yüzlü. */
function toStandard(m: THREE.Material): THREE.Material {
  const a = m as THREE.MeshPhongMaterial & { isMeshStandardMaterial?: boolean };
  if (a.isMeshStandardMaterial) { m.side = THREE.DoubleSide; return m; }
  return new THREE.MeshStandardMaterial({ name: m.name, color: a.color ?? '#ffffff', map: a.map ?? null, normalMap: a.normalMap ?? null, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest,
    metalness: 0, roughness: a.shininess != null ? THREE.MathUtils.clamp(1 - Math.sqrt(a.shininess / 200), 0.2, 0.9) : 0.6, side: THREE.DoubleSide });
}
/** Ağları malzemesine göre dizer (aynı malzeme tek grup → az çizim) ve doku koordinatlarını toplar; anlamlı malzeme yoksa null. */
function lookOf(parts: Array<{ mat: THREE.Material; uv: Float32Array }>): RawLook | null {
  const mats = [...new Set(parts.map(p => p.mat))];
  if (!parts.length || mats.every(plainMat)) return null;
  const uv = new Float32Array(parts.reduce((n, p) => n + p.uv.length, 0)), groups: RawLook['groups'] = [];
  let at = 0;
  for (const p of parts) {
    uv.set(p.uv, at);
    const start = at / 2, count = p.uv.length / 2, mat = mats.indexOf(p.mat), last = groups[groups.length - 1];
    if (last && last.mat === mat) last.count += count; else groups.push({ start, count, mat });
    at += p.uv.length;
  }
  return { uv, groups, mats: mats.map(toStandard) };
}
/** Bir sahne / mesh ağacını TEK geometriye indirger (dünya matrisleri uygulanır; konum + varsa normal). Modelin malzemesi varsa
 *  `userData.look`'ta gelir (normalizeAccessoryGeometry ağa bağlar). */
/** Sıkıştırılmış (tamsayı / iç içe) nitelik → düz Float32: dönüşüm matrisi yalnız böyle kayıpsız uygulanır. */
function plainAttr(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
  if (a instanceof THREE.BufferAttribute && a.array instanceof Float32Array && !a.normalized) return a.clone();
  const out = new Float32Array(a.count * 3);
  for (let i = 0; i < a.count; i++) { out[i * 3] = a.getX(i); out[i * 3 + 1] = a.getY(i); out[i * 3 + 2] = a.getZ(i); }
  return new THREE.BufferAttribute(out, 3);
}
function flattenObject(root: THREE.Object3D): THREE.BufferGeometry | null {
  root.updateMatrixWorld(true);
  const found: Array<{ geo: THREE.BufferGeometry; mat: THREE.Material; uv: Float32Array }> = [];
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
    const pos = g.getAttribute('position');
    if (!pos || pos.count === 0) return;
    const only = new THREE.BufferGeometry();
    only.setAttribute('position', plainAttr(pos as THREE.BufferAttribute));
    const nrm = g.getAttribute('normal');
    if (nrm) only.setAttribute('normal', plainAttr(nrm as THREE.BufferAttribute));
    only.applyMatrix4(m.matrixWorld);
    const uvA = g.getAttribute('uv'), uv = new Float32Array(pos.count * 2), list = Array.isArray(m.material) ? m.material : [m.material];
    if (uvA) for (let i = 0; i < pos.count; i++) { uv[i * 2] = uvA.getX(i); uv[i * 2 + 1] = uvA.getY(i); }
    if (list.length < 2 || !g.groups.length) { found.push({ geo: only, mat: list[0], uv }); return; }
    // Çok malzemeli ağ: malzeme başına ayrı parça.
    for (const gr of g.groups) {
      const from = gr.start, to = Math.min(pos.count, gr.start + gr.count); if (!(to > from)) continue;
      const cut = new THREE.BufferGeometry();
      for (const k of Object.keys(only.attributes)) { const a = only.getAttribute(k) as THREE.BufferAttribute; cut.setAttribute(k, new THREE.BufferAttribute(a.array.slice(from * 3, to * 3), 3)); }
      found.push({ geo: cut, mat: list[gr.materialIndex ?? 0] ?? list[0], uv: uv.slice(from * 2, to * 2) });
    }
  });
  if (!found.length) return null;
  const order = [...new Set(found.map(f => f.mat))];
  found.sort((a, b) => order.indexOf(a.mat) - order.indexOf(b.mat));
  const parts = found.map(f => f.geo);
  const allNormals = parts.every(p => !!p.getAttribute('normal'));
  if (!allNormals) for (const p of parts) p.deleteAttribute('normal');
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (!merged) return null;
  // Normal yoksa ya da bozuksa (ör. STL'de sıfır yüz normalleri → siyah gölgeleme) yeniden hesaplanır.
  const nrm = merged.getAttribute('normal') as THREE.BufferAttribute | undefined;
  let bad = !nrm;
  if (nrm) for (let i = 0; i < nrm.count; i += Math.max(1, Math.floor(nrm.count / 256))) { if (Math.hypot(nrm.getX(i), nrm.getY(i), nrm.getZ(i)) < 0.5) { bad = true; break; } }
  if (bad) merged.computeVertexNormals();
  const look = lookOf(found);
  if (look) merged.userData.look = look;
  return merged;
}

/** Gömülü dokusu sonradan çözülen biçimlerde (FBX · DAE · 3DS) doku gelince sahne yeniden çizilsin. */
const lateTextures = (): THREE.LoadingManager => { const m = new THREE.LoadingManager(); m.onLoad = () => notify(); return m; };
/** Ham bayt dizisini biçimine göre çözer → ham (birimsiz, normalize edilmemiş) geometri. */
export async function parseAccessoryBytes(bytes: ArrayBuffer, fileName: string): Promise<THREE.BufferGeometry> {
  const ext = extOf(fileName);
  const fmt = ACCESSORY_FORMATS[ext];
  if (!fmt) throw new Error(`Unsupported file type: .${ext}`);
  const path = '';
  switch (fmt.loader) {
    case 'gltf': {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js')]);
      const gltf = await new Promise<{ scene: THREE.Group }>((res, rej) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(bytes, path, g => res(g as { scene: THREE.Group }), rej));
      return need(flattenObject(gltf.scene));
    }
    case 'obj': {
      const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js');
      return need(flattenObject(new OBJLoader().parse(textOf(bytes))));
    }
    case 'stl': {
      const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
      return need(flattenObject(new THREE.Mesh(new STLLoader().parse(bytes))));
    }
    case 'fbx': {
      const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
      return need(flattenObject(new FBXLoader(lateTextures()).parse(bytes, path)));
    }
    case 'dae': {
      const { ColladaLoader } = await import('three/examples/jsm/loaders/ColladaLoader.js');
      return need(flattenObject(new ColladaLoader(lateTextures()).parse(textOf(bytes), path).scene));
    }
    case 'ply': {
      const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js');
      return need(flattenObject(new THREE.Mesh(new PLYLoader().parse(bytes))));
    }
    case '3mf': {
      const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js');
      return need(flattenObject(new ThreeMFLoader().parse(bytes)));
    }
    case '3ds': {
      const { TDSLoader } = await import('three/examples/jsm/loaders/TDSLoader.js');
      return need(flattenObject(new TDSLoader(lateTextures()).parse(bytes, path)));
    }
    case 'amf': {
      const { AMFLoader } = await import('three/examples/jsm/loaders/AMFLoader.js');
      return need(flattenObject(new AMFLoader().parse(bytes)));
    }
    case 'wrl': {
      const { VRMLLoader } = await import('three/examples/jsm/loaders/VRMLLoader.js');
      return need(flattenObject(new VRMLLoader().parse(textOf(bytes), path)));
    }
    case 'step': {
      await initReplicad();
      const { importSTEP } = await import('replicad');
      const shape = await importSTEP(new Blob([bytes]));
      const geo = convertReplicadToThreeGeometry(shape);
      return need(flattenObject(new THREE.Mesh(geo)));
    }
    default: throw new Error(`Unsupported file type: .${ext}`);
  }
}
const need = (g: THREE.BufferGeometry | null): THREE.BufferGeometry => { if (!g) throw new Error('The file has no mesh geometry'); return g; };

/** NORMALİZE: birim ölçeği, yukarı ekseni (Z-yukarı → Y-yukarı), XZ'de merkez, taban y = 0. Döner: geometri + ölçü (mm). */
export interface AccessoryMesh { geo: THREE.BufferGeometry; size: Vec3; look?: AccessoryLook }
export function normalizeAccessoryGeometry(raw: THREE.BufferGeometry, unit: AccessoryUnit, upAxis: 'y' | 'z'): AccessoryMesh {
  const rl = raw.userData.look as RawLook | undefined;
  const geo = raw.clone(); geo.userData = {};
  const k = UNIT_FACTOR[unit];
  if (k !== 1) geo.scale(k, k, k);
  if (upAxis === 'z') geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
  geo.translate(-cx, -bb.min.y, -cz);
  geo.computeBoundingBox();
  const b2 = geo.boundingBox!, size: Vec3 = [round1(b2.max.x - b2.min.x), round1(b2.max.y - b2.min.y), round1(b2.max.z - b2.min.z)];
  if (!rl) return { geo, size };
  // Köşe dizileri ortaktır (ikinci kopya tutulmaz); doku koordinatı ve gruplar yalnız malzemeli eşinde: ağı birleştiren öteki okuyucular etkilenmez.
  const lg = new THREE.BufferGeometry();
  for (const k of ['position', 'normal']) { const a = geo.getAttribute(k); if (a) lg.setAttribute(k, a); }
  lg.setAttribute('uv', new THREE.BufferAttribute(rl.uv, 2));
  for (const g of rl.groups) lg.addGroup(g.start, g.count, g.mat);
  lg.boundingBox = b2.clone();
  return { geo, size, look: { geo: lg, mats: rl.mats } };
}

/* ───────────────────────────── DWG / DXF → STL (dwg2stl.wasm) ───────────────────────────── */
/** Dönüştürücü raporu. `units` = çizimin $INSUNITS değeri; `approxFaces` = tam çözülemeyip sınırından düz yama ile kapatılan yüzler. */
export interface DwgReport { units: number; solids: number; faces: number; approxFaces: number; meshes: number; triangles: number; notes: string[]; error: string | null }
/** $INSUNITS → kütüphane birimi (tanımadığı / birimsiz çizimde mm varsayılır). */
const DWG_UNIT: Record<number, AccessoryUnit> = { 1: 'in', 4: 'mm', 5: 'cm', 6: 'm' };
let dwgModule: Promise<WebAssembly.Module> | null = null;
function loadDwgModule(): Promise<WebAssembly.Module> {
  if (!dwgModule) {
    const url = `${import.meta.env.BASE_URL}dwg2stl.wasm`;
    dwgModule = fetch(url).then(async r => {
      if (!r.ok) throw new Error(`DWG converter could not be loaded (${r.status})`);
      return WebAssembly.compile(await r.arrayBuffer());
    });
    dwgModule.catch(() => { dwgModule = null; });   // ağ hatasından sonra yeniden denenebilsin
  }
  return dwgModule;
}
/** DWG / DXF → ikili STL, tamamen tarayıcıda. Her çağrı taze WASM örneği: dönüştürücü belleği bırakmaz, tuzak sonrakini etkilemesin.
 *  WASI vekili yalnız saat / rastgele / yazı çıktısı. */
export async function convertDwgToStl(bytes: ArrayBuffer): Promise<{ stl: ArrayBuffer; report: DwgReport }> {
  const mod = await loadDwgModule();
  let mem!: WebAssembly.Memory;
  const view = () => new DataView(mem.buffer);
  const wasi: Record<string, (...a: number[]) => number> = {
    random_get: (p, n) => { crypto.getRandomValues(new Uint8Array(mem.buffer, p, n)); return 0; },
    environ_sizes_get: (pc, ps) => { view().setUint32(pc, 0, true); view().setUint32(ps, 0, true); return 0; },
    environ_get: () => 0,
    clock_time_get: (_id, _prec, p) => { view().setBigUint64(p, BigInt(Math.round(performance.now() * 1e6)), true); return 0; },
    fd_write: (_fd, iovs, n, pw) => { let t = 0; for (let i = 0; i < n; i++) t += view().getUint32(iovs + i * 8 + 4, true); view().setUint32(pw, t, true); return 0; },
    fd_close: () => 0, fd_fdstat_get: () => 8, fd_prestat_get: () => 8, fd_prestat_dir_name: () => 8, path_open: () => 44,
    proc_exit: code => { throw new Error(`DWG converter stopped (${code})`); },
  };
  let res: { ok: number; stl: ArrayBuffer; report: DwgReport };
  try {
    const inst = await WebAssembly.instantiate(mod, { wasi_snapshot_preview1: wasi });
    const ex = inst.exports as unknown as { memory: WebAssembly.Memory; d2s_alloc: (n: number) => number; d2s_convert: (p: number, n: number, chord: number) => number };
    mem = ex.memory;
    const p = ex.d2s_alloc(bytes.byteLength);
    new Uint8Array(mem.buffer, p, bytes.byteLength).set(new Uint8Array(bytes));
    const r = ex.d2s_convert(p, bytes.byteLength, 0);   // 0 → varsayılan kiriş sapması (model köşegeninin binde biri)
    const [ok, dp, dl, jp, jl] = new Uint32Array(mem.buffer.slice(r, r + 20));
    res = { ok, stl: mem.buffer.slice(dp, dp + dl), report: JSON.parse(new TextDecoder().decode(new Uint8Array(mem.buffer, jp, jl))) as DwgReport };
  } catch (e) {
    console.error('[YAGO] dwg2stl', e);
    throw new Error('The drawing could not be converted (unsupported or damaged file)');
  }
  if (!res.ok) throw new Error(res.report.error || 'The drawing could not be converted');
  return { stl: res.stl, report: res.report };
}
/** Dönüşüm özeti (kullanıcıya): kaç katı / ağ, hangi birim varsayıldı, yamalanan yüz var mı. */
function dwgNote(rep: DwgReport, unit: AccessoryUnit): string {
  const parts = [rep.solids ? `${rep.solids} solid${rep.solids > 1 ? 's' : ''}` : '', rep.meshes ? `${rep.meshes} mesh${rep.meshes > 1 ? 'es' : ''}` : ''].filter(Boolean).join(' + ');
  const unitNote = DWG_UNIT[rep.units] ? `unit ${unit} (from the drawing)` : `unit ${unit} (drawing has none set)`;
  const approx = rep.approxFaces ? ` · ${rep.approxFaces} of ${rep.faces} faces approximated` : '';
  return `Converted to STL: ${parts} · ${rep.triangles.toLocaleString('en-US')} triangles · ${unitNote}${approx}`;
}

/* ───────────────────────────── Kalıcılık (IndexedDB) ───────────────────────────── */
/* Veritabanı adı / sürümü / depoları Cloud.LIB_DBS'te (bulut eşitlemesi aynı veritabanına yazar): v2 `layers` · v3 `connectors` + `settings`.
   Ad firmaya özeldir (libDbName); her yazma / silme buluta da gider (cloudLib) → firma klasörü / kutuphane / aksesuar / <depo> / <kayıt>. */
const DB_VERSION = LIB_DBS.aksesuar.version;
const STORES = LIB_DBS.aksesuar.stores;
type StoreName = typeof STORES[number];
type ModelRecord = AccessoryModel & { bytes: ArrayBuffer };
let dbPromise: Promise<IDBDatabase | null> | null = null;
function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const req = indexedDB.open(libDbName('aksesuar'), DB_VERSION);
      req.onupgradeneeded = () => { const db = req.result; for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { console.warn('[YAGO] accessories: IndexedDB unavailable', req.error); resolve(null); };
    } catch (e) { console.warn('[YAGO] accessories: IndexedDB unavailable', e); resolve(null); }
  });
  return dbPromise;
}
async function idbGetAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDb(); if (!db) return [];
  return new Promise(resolve => {
    const req = db.transaction(store, 'readonly').objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result as T[]); req.onerror = () => resolve([]);
  });
}
async function idbPut(store: StoreName, value: unknown): Promise<void> {
  const db = await openDb(); if (!db) return;
  await new Promise<void>(resolve => { const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(value); tx.oncomplete = () => resolve(); tx.onerror = () => resolve(); });
  cloudLib.put('aksesuar', store, value);
}
async function idbDelete(store: StoreName, id: string): Promise<void> {
  const db = await openDb(); if (!db) return;
  await new Promise<void>(resolve => { const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).delete(id); tx.oncomplete = () => resolve(); tx.onerror = () => resolve(); });
  cloudLib.del('aksesuar', store, id);
}

/** Kütüphane kaydı yaz / sil (ConnectorService: bağlayıcılar + panel tipi ayarı aynı veritabanını kullanır). */
export const libraryPut = (store: 'connectors' | 'settings', value: unknown): Promise<void> => idbPut(store, value);
export const libraryDelete = (store: 'connectors' | 'settings', id: string): Promise<void> => idbDelete(store, id);
/** `settings` deposundaki panel tipi kaydının kimliği. */
export const PANEL_TYPE_CONFIG_ID = 'panelTypes';
/** `settings` deposundaki bağlayıcı dizilimleri kaydı: `{ id, sets }` (tek kayıt — ayrı depo / sürüm artışı gerekmez). */
export const CONNECTOR_LAYOUTS_ID = 'connectorLayouts';
/** `settings` deposundaki kenar bandı kuralları kaydı. */
export const EDGE_BAND_CONFIG_ID = 'edgeBands';
/** `settings` deposundaki çekmece kasaları kaydı: `{ id, list }` (tek kayıt — ayrı depo / sürüm artışı gerekmez; DrawerService). */
export const DRAWER_BOXES_ID = 'drawerBoxes';
/** `settings` deposundaki çekmece rayları kaydı: `{ id, list }` (DrawerService). */
export const DRAWER_RAILS_ID = 'drawerRails';
/** `settings` deposundaki menteşeler ve menteşe setleri: `{ id, list }` (HingeService). */
export const HINGES_ID = 'hinges';
export const HINGE_SETS_ID = 'hingeSets';
/** `settings` deposundaki kalkar kapak mekanizmaları: `{ id, list }` (HingeService › 7). */
export const LIFTS_ID = 'lifts';
/** `settings` deposundaki askı aparatları: `{ id, list }` (HangerService). */
export const HANGERS_ID = 'hangers';
/** Kulplar + kulp yeri şablonları (HingeService › KULPLAR). */
export const HANDLES_ID = 'handles';
export const HANDLE_PLACES_ID = 'handlePlaces';

/** Çözülmüş (hazır) geometriler — eşzamanlı okuma için. */
const readyGeo = new Map<string, AccessoryMesh>();
/** Ham bayt dizileri (IDB'den ya da içe aktarımdan) — geometri çözümü için bellek kopyası. */
const bytesCache = new Map<string, ArrayBuffer>();
/** Normalize geometri + ölçü önbelleği (model id → söz). */
const geoCache = new Map<string, Promise<AccessoryMesh>>();
const listeners = new Set<() => void>();
const notify = () => { for (const l of listeners) l(); };
/** Geometri önbelleği değişince (yükleme bitti) bileşenler yeniden okusun. */
export function onAccessoryGeometry(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }

/** Kütüphaneyi IDB'den store'a yükler (uygulama açılışı). TEK SEFERLİK: geliştirme kipinde açılış efekti iki kez çalışır; ikinci yükleme
 *  kaydı örnek bağlayıcı eklenmeden önce okuyup eklendikten sonra listeyi boşla eziyordu ("Connector 1" kayıtta var, listede yok). */
let _libLoad: Promise<void> | null = null;
export function loadAccessoryLibrary(): Promise<void> {
  return (_libLoad ??= readAccessoryLibrary().catch(err => { _libLoad = null; throw err; }));
}
async function readAccessoryLibrary(): Promise<void> {
  const [models, legModels, legPresets, layersStored, connectors, settings] = await Promise.all([
    idbGetAll<ModelRecord>('models'), idbGetAll<LegModel>('legModels'), idbGetAll<LegPreset>('legPresets'), idbGetAll<AccessoryLayer>('layers'),
    idbGetAll<Connector>('connectors'), idbGetAll<PanelTypeConfig & { id: string }>('settings'),
  ]);
  for (const m of models) bytesCache.set(m.id, m.bytes);
  const meta: AccessoryModel[] = models.map(m => { const rest = { ...m } as Partial<ModelRecord>; delete rest.bytes; return rest as AccessoryModel; });
  const by = (a: { createdAt: number }, b: { createdAt: number }) => a.createdAt - b.createdAt;
  // Katman listesi ilk açılışta örnek katmanlarla gelir (sonradan hepsi silinirse boş kalır — bir daha tohumlanmaz).
  let layers = layersStored;
  if (!layers.length && !seededFlag()) {
    layers = DEFAULT_LAYERS.map((l, i) => ({ id: genId('layer'), name: l.name, color: l.color, createdAt: Date.now() + i }));
    for (const l of layers) await idbPut('layers', l);
    seededFlag(true);
  }
  useAppStore.getState().setAccessoryLibrary({ accessoryModels: meta.sort(by), legModels: legModels.sort(by), legPresets: legPresets.sort(by), accessoryLayers: layers.sort(by) });
  ensureCabinetLayers();
  await loadLegLibrary();   // eski kayıtlar bugünkü biçime + örnek ayak + hazır (katalog) ayaklar + ilk dizilim
  useAppStore.getState().setConnectors(connectors.sort(by));
  const cfg = settings.find(x => x.id === PANEL_TYPE_CONFIG_ID);
  if (cfg) useAppStore.getState().setPanelTypeConfig(normalizePanelTypeConfig(cfg));
  const lay = (settings as unknown as Array<{ id: string; sets?: ConnectorLayoutSet[] }>).find(x => x.id === CONNECTOR_LAYOUTS_ID);
  useAppStore.getState().setConnectorLayouts(Array.isArray(lay?.sets) ? lay!.sets! : []);
  const bands = (settings as unknown as Array<Partial<EdgeBandConfig> & { id: string }>).find(x => x.id === EDGE_BAND_CONFIG_ID);
  if (bands) useAppStore.getState().setEdgeBandConfig(normalizeEdgeBandConfig(bands));
  const boxes = (settings as unknown as Array<{ id: string; list?: DrawerBox[] }>).find(x => x.id === DRAWER_BOXES_ID);
  useAppStore.getState().setDrawerBoxes(Array.isArray(boxes?.list) ? boxes!.list! : []);
  const rails = (settings as unknown as Array<{ id: string; list?: DrawerRail[] }>).find(x => x.id === DRAWER_RAILS_ID);
  // Kayıt bugünkü biçime getirilir (önceki sürümlerden: boy başına delikler, deliğin kendi yüksekliği, ray modeli). DrawerService bu dosyayı içe aktarır;
  // döngü olmasın diye burada ancak gerektiğinde yüklenir.
  const railList = Array.isArray(rails?.list) ? rails!.list! : [];
  const DS = await import('./DrawerService');
  useAppStore.getState().setDrawerRails(railList.length ? railList.map(DS.normalizeRail) : []);
  await DS.seedCatalogRails();   // hazır raylar (Samet · Blum · Hettich) bir kez eklenir
  // Menteşeler + setler (HingeService bu dosyayı içe aktarır → burada gerektiğinde yüklenir). İlk açılışta her türden bir menteşe + varsayılan set gelir.
  const recs = settings as unknown as Array<{ id: string; list?: unknown[] }>;
  const HS = await import('./HingeService');
  await HS.loadHingeLibrary(recs.find(x => x.id === HINGES_ID) as { list?: Hinge[] } | undefined, recs.find(x => x.id === HINGE_SETS_ID) as { list?: HingeSet[] } | undefined);
  // Kalkar kapak mekanizmaları: ilk açılışta her tipten bir örnek + hazır (katalog) kayıtlar.
  await HS.loadLiftLibrary(recs.find(x => x.id === LIFTS_ID) as { list?: Lift[] } | undefined);
  // Kulplar: ilk açılışta üç temsili kulp (hiçbiri yıldızlı değil → kapaklar kulpsuz başlar) + bir yer şablonu.
  await HS.loadHandleLibrary(recs.find(x => x.id === HANDLES_ID) as { list?: Handle[] } | undefined, recs.find(x => x.id === HANDLE_PLACES_ID) as { list?: HandlePlace[] } | undefined);
  // Askı aparatları: ilk açılışta iki örnek (iç · dış) + hazır (katalog) kayıtlar; iç örnek varsayılandır.
  await (await import('./HangerService')).loadHangerLibrary(recs.find(x => x.id === HANGERS_ID) as { list?: Hanger[] } | undefined);
  // Kapak formları + bıçakları: ilk açılışta hazır beş bıçak ve dört form (DoorForms bu dosyayı içe aktarır → burada gerektiğinde yüklenir).
  const DF = await import('./DoorForms');
  await DF.loadFormLibrary(recs.find(x => x.id === DF.DOOR_FORMS_ID) as Parameters<typeof DF.loadFormLibrary>[0], recs.find(x => x.id === DF.FORM_CUTTERS_ID) as Parameters<typeof DF.loadFormLibrary>[1]);
  // Sahne aksesuarları kataloğu (ItemService bu dosyayı içe aktarır → burada gerektiğinde yüklenir): ilk açılışta başlıklar + her moddan temsili parça.
  const IS = await import('./ItemService');
  await IS.loadItemLibrary(recs.find(x => x.id === IS.SCENE_ITEMS_ID) as Parameters<typeof IS.loadItemLibrary>[0], recs.find(x => x.id === IS.SCENE_ITEM_CATS_ID) as Parameters<typeof IS.loadItemLibrary>[1]);
}
const SEEDED_KEY = 'yago.accessories.layersSeeded';
function seededFlag(set = false): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    if (set) { localStorage.setItem(SEEDED_KEY, '1'); return true; }
    return localStorage.getItem(SEEDED_KEY) === '1';
  } catch { return false; }
}

/** Dosya içe aktar: çöz, normalize et, kaydet (hata fırlatır). DWG / DXF STL olarak kaydedilir ($INSUNITS birimi, yukarı Z). */
export async function importAccessoryFile(file: File, unit?: AccessoryUnit, upAxis?: 'y' | 'z', name?: string, /** sabit kimlik (hazır katalog modelleri: yeniden eklenince aynı kayıt) */ id?: string): Promise<AccessoryModel> {
  const ext = extOf(file.name);
  if (!isSupportedAccessoryFile(file.name)) throw new Error(`Unsupported file type: .${ext}`);
  const base = file.name.replace(/\.[^.]+$/, '');
  let bytes = await file.arrayBuffer();
  let fileName = file.name;
  let converted: Pick<AccessoryModel, 'source' | 'note'> = {};
  if (CAD_CONVERT_EXTS.includes(ext)) {
    const { stl, report } = await convertDwgToStl(bytes);
    bytes = stl; fileName = `${base}.stl`;
    unit = unit ?? DWG_UNIT[report.units] ?? 'mm';
    converted = { source: file.name, note: dwgNote(report, unit) };
  }
  const up = upAxis ?? defaultUpAxis(fileName);
  let u: AccessoryUnit = unit ?? 'mm';
  const raw = await parseAccessoryBytes(bytes, fileName);
  // glTF'in birimi metredir; birim verilmediyse ve model birkaç birimden küçükse metre sayılır (1 mm'lik fırın gelmesin).
  if (!unit && ['glb', 'gltf'].includes(extOf(fileName))) { raw.computeBoundingBox(); const d = raw.boundingBox!.getSize(new THREE.Vector3()); if (Math.max(d.x, d.y, d.z) < 10) u = 'm'; }
  const { geo, size, look } = normalizeAccessoryGeometry(raw, u, up);
  raw.dispose();
  const model: AccessoryModel = {
    id: id ?? genId('acc'), name: (name || base).trim() || 'Model', fileName, ext: extOf(fileName), unit: u, upAxis: up, size, createdAt: Date.now(), ...converted,
  };
  bytesCache.set(model.id, bytes);
  geoCache.set(model.id, Promise.resolve({ geo, size, look })); readyGeo.set(model.id, { geo, size, look });
  useAppStore.getState().upsertAccessoryModel(model);
  await idbPut('models', { ...model, bytes } as ModelRecord);
  notify();
  return model;
}
/** Birim / yukarı ekseni değişince yeniden normalize edilir (baytlar aynı). */
export async function updateAccessoryModel(id: string, patch: Partial<Pick<AccessoryModel, 'name' | 'unit' | 'upAxis'>>): Promise<void> {
  const st = useAppStore.getState();
  const m = st.accessoryModels.find(x => x.id === id); if (!m) return;
  let next: AccessoryModel = { ...m, ...patch };
  if ((patch.unit && patch.unit !== m.unit) || (patch.upAxis && patch.upAxis !== m.upAxis)) {
    const bytes = bytesCache.get(id);
    if (bytes) {
      const raw = await parseAccessoryBytes(bytes, m.fileName);
      const n = normalizeAccessoryGeometry(raw, next.unit, next.upAxis);
      raw.dispose();
      geoCache.set(id, Promise.resolve(n)); readyGeo.set(id, n);
      next = { ...next, size: n.size };
    }
  }
  st.upsertAccessoryModel(next);
  const bytes = bytesCache.get(id);
  if (bytes) await idbPut('models', { ...next, bytes } as ModelRecord);
  notify();
}
export async function deleteAccessoryModel(id: string): Promise<void> {
  if (isPackModel(id)) return;
  const st = useAppStore.getState();
  st.removeAccessoryModel(id);
  // Parçayı kullanan ayak modellerinden düşer.
  for (const lm of st.legModels) if (lm.parts.some(p => p.modelId === id)) await saveLegModel({ ...lm, parts: lm.parts.filter(p => p.modelId !== id) });
  for (const c of st.connectors) if (c.parts.some(p => p.modelId === id)) {
    const next = { ...c, parts: c.parts.filter(p => p.modelId !== id) };
    st.upsertConnector(next); await idbPut('connectors', next);
  }
  bytesCache.delete(id); dropGeo(id);
  await idbDelete('models', id);
  notify();
}

/* HAZIR MODELLER — kütüphaneye kopyalanmaz, buluta yazılmaz: çizimde yalnız adı durur, ağı Yago'nun dağıtım deposundan gelir (metre, önü +Z).
   `ap:<ad>` cihazlar: public/appliance-models.pack — [u32 başlık boyu][JSON {ad: [başlangıç, boy]}][GLB'ler]. Lisanslar: public/appliance-models-licenses.txt.
   `dc:<ad>` süs + tezgâh üstü: public/decor/<ad>.glb — yalnız kullanılan iner. Katalog resimleri modeli indirmeden public/decor/thumbs.pack'ten gelir
   (aynı paket biçimi, WebP). Lisanslar: public/decor/licenses.txt. */
const PACK_PREFIX = 'ap:', DECOR_PREFIX = 'dc:';
export const isPackModel = (id: string | null | undefined): boolean => !!id && (id.startsWith(PACK_PREFIX) || id.startsWith(DECOR_PREFIX));
const badPack = new Set<string>();
/** Hazır model okunamadı mı (yerine temsili kutu çizilir). */
export const packModelMissing = (id: string): boolean => badPack.has(id);
type Pack = { index: Record<string, [number, number]>; bytes: ArrayBuffer; base: number };
const _packs = new Map<string, Promise<Pack>>();
const publicBytes = async (file: string): Promise<ArrayBuffer> => { const res = await hazirFetch(file); if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.arrayBuffer(); };
function openPack(file: string): Promise<Pack> {
  let p = _packs.get(file);
  if (!p) {
    p = publicBytes(file).then(bytes => { const n = new DataView(bytes).getUint32(0, true); return { index: JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, n))) as Pack['index'], bytes, base: 4 + n }; });
    p.catch(() => _packs.delete(file)); _packs.set(file, p);
  }
  return p;
}
const packPart = (k: Pack, name: string): ArrayBuffer => { const at = k.index[name]; if (!at) throw new Error('not in the pack'); return k.bytes.slice(k.base + at[0], k.base + at[0] + at[1]); };
/** `dc:` modellerinin hazır katalog resimleri: undefined = iniyor (gelince onAccessoryGeometry haber verir), null = yok (modelden çizilir). */
let _decorThumbs: Map<string, string> | null = null, _thumbJob = false;
export function decorThumbUrl(id: string | null | undefined): string | null | undefined {
  if (!id?.startsWith(DECOR_PREFIX)) return null;
  if (_decorThumbs) return _decorThumbs.get(id.slice(DECOR_PREFIX.length)) ?? null;
  if (!_thumbJob) {
    _thumbJob = true;
    openPack('decor/thumbs.pack').then(k => { _decorThumbs = new Map(Object.keys(k.index).map(n => [n, URL.createObjectURL(new Blob([packPart(k, n)], { type: 'image/webp' }))])); _packs.delete('decor/thumbs.pack'); },
      e => { console.warn('[YAGO][AKSESUAR] katalog resimleri okunamadı:', e); _decorThumbs = new Map(); }).finally(notify);
  }
  return undefined;
}
function packGeometry(id: string): Promise<AccessoryMesh> | null {
  if (badPack.has(id)) return null;
  const p = (async () => {
    const name = id.slice(PACK_PREFIX.length), bytes = id.startsWith(DECOR_PREFIX) ? await publicBytes(`decor/${name}.glb`) : packPart(await openPack('appliance-models.pack'), name);
    const raw = await parseAccessoryBytes(bytes, 'model.glb'), n = normalizeAccessoryGeometry(raw, 'm', 'y');
    raw.dispose(); return n;
  })();
  p.catch(e => { console.warn('[YAGO][AKSESUAR] hazır model okunamadı:', id, e); badPack.add(id); dropGeo(id); notify(); });
  geoCache.set(id, p);
  return p;
}
/** Modelin normalize geometrisi (önbellek; gerekirse baytlardan çözer). */
export function accessoryGeometry(modelId: string): Promise<AccessoryMesh> | null {
  const hit = geoCache.get(modelId);
  if (hit) return hit;
  if (isPackModel(modelId)) return packGeometry(modelId);
  const m = useAppStore.getState().accessoryModels.find(x => x.id === modelId);
  const bytes = bytesCache.get(modelId);
  if (!m || !bytes) return null;
  const p = parseAccessoryBytes(bytes, m.fileName).then(raw => { const n = normalizeAccessoryGeometry(raw, m.unit, m.upAxis); raw.dispose(); return n; });
  p.then(notify, e => { console.warn('[YAGO] accessory parse failed', m.fileName, e); dropGeo(modelId); notify(); });
  geoCache.set(modelId, p);
  return p;
}
/** Çözülmüş geometri (hazırsa); hazır değilse yüklemeyi başlatır ve null döner (hazır olunca onAccessoryGeometry tetiklenir). */
export function accessoryGeometryNow(modelId: string): AccessoryMesh | null {
  const r = readyGeo.get(modelId);
  if (r) return r;
  const p = accessoryGeometry(modelId);
  if (p) void p.then(v => { readyGeo.set(modelId, v); notify(); }, () => {});
  return null;
}
const dropGeo = (id: string) => { geoCache.delete(id); readyGeo.delete(id); };

/* ───────────────────────────── Ayak modelleri / setleri ───────────────────────────── */
export async function saveLegModel(m: LegModel): Promise<void> {
  useAppStore.getState().upsertLegModel(m);
  await idbPut('legModels', m);
}
export async function deleteLegModel(id: string): Promise<void> {
  const st = useAppStore.getState();
  st.removeLegModel(id);
  for (const p of st.legPresets) if (p.legModelId === id) await saveLegPreset({ ...p, legModelId: null });
  await idbDelete('legModels', id);
}
export async function saveLegPreset(p: LegPreset): Promise<void> {
  useAppStore.getState().upsertLegPreset(p);
  await idbPut('legPresets', p);
}
export async function deleteLegPreset(id: string): Promise<void> {
  useAppStore.getState().removeLegPreset(id);
  await idbDelete('legPresets', id);
}
/** Parça uzar mı: parçanın ayarı; eski kayıtta yoksa orta parça uzar, üst / alt sabit. */
export const legPartStretches = (p: Pick<LegModelPart, 'stretch' | 'role'>): boolean => p.stretch ?? p.role === 'stem';
/** Parçanın taşıması (mm). */
export const legPartOffset = (p: Pick<LegModelPart, 'offset'>): Vec3 => [p.offset?.[0] ?? 0, p.offset?.[1] ?? 0, p.offset?.[2] ?? 0];
/** Parçanın NİHAİ ölçüsü (mm): girilen `dims`, yoksa model ölçüsü (eski kayıt: orta parçanın X/Z çarpanı uygulanır). */
export function legPartDims(p: Pick<LegModelPart, 'dims' | 'scale' | 'role'>, size: Vec3): Vec3 {
  const old = p.role === 'stem' && p.scale ? p.scale : [1, 1];
  const d = (i: number, k: number) => (p.dims && p.dims[i] > 0 ? p.dims[i] : size[i] * k);
  return [d(0, old[0]), d(1, 1), d(2, old[1])];
}
/** Hiçbir ayak / bağlayıcı / kulp / sahne aksesuarı modelinde (ve `keep` içinde) kullanılmayan içe aktarılmış dosyaları siler (vazgeçilen / değiştirilen yuvalar). */
export async function pruneUnusedAccessoryModels(keep: string[] = []): Promise<void> {
  const st = useAppStore.getState();
  const used = new Set([...keep, ...st.legModels.flatMap(l => l.parts.map(p => p.modelId)), ...st.connectors.flatMap(c => c.parts.map(p => p.modelId)), ...st.handles.flatMap(h => (h.modelId ? [h.modelId] : [])),
    ...(await import('./ItemService')).itemModelIds()]);   // sahne aksesuarlarının (katalog + sahnedeki parçalar) modelleri
  for (const m of st.accessoryModels) if (!used.has(m.id)) await deleteAccessoryModel(m.id);
}
export const newLegPreset = (name = 'Leg layout'): LegPreset =>
  ({ id: genId('legset'), name, legModelId: null, count: 4, side: 60, front: 60, rear: 60, height: 100, rules: standardLegRules(4, 60, 60, 60), createdAt: Date.now() });

/** Parçalar rol sırasına (taban → mil → tabla) dizilir; aynı rolde ekleme sırası korunur. */
export const orderedParts = (parts: LegModelPart[]): LegModelPart[] => parts.map((p, i) => ({ p, i })).sort((a, b) => ROLE_ORDER[a.p.role] - ROLE_ORDER[b.p.role] || a.i - b.i).map(x => x.p);

/** Montajdaki parçanın YERİ: konum (x, y, z — parça yerel orijini: XZ merkezi, tabanı) + ölçek (model ölçüsüne göre çarpan) + katman. */
export interface LegPartPlacement {
  modelId: string; role: LegPartRole; stretch: boolean; x: number; y: number; z: number; scaleX: number; scaleY: number; scaleZ: number;
  size: Vec3; layerId: string | null;
  /** Temas düzleminin üstünde kalan (panele giren) kısım, mm — yalnız en üst parçada > 0. */
  embed: number;
}
/** Montajdaki parça: yer + çözülmüş geometri. */
export interface LegAssemblyPart extends LegPartPlacement { geo: THREE.BufferGeometry }
/** Ayak montaj düzeni (geometrisiz): parçalar alttan üste nihai ölçüde; uzayan parçalar kalan boyu oranla paylaşır, yoksa doğal boy.
 *  Y taşıma istifi kaydırır. Ölçüsü bilinmeyen parça varsa null. */
export function legLayout(leg: LegModel, h: number, sizeOf: (id: string) => Vec3 | null = modelSizeNow): LegPartPlacement[] | null {
  const parts = orderedParts(leg.parts);
  if (!parts.length) return null;
  const resolved = parts.map(p => ({ p, size: sizeOf(p.modelId) }));
  if (resolved.some(r => !r.size)) return null;
  const rows = resolved.map(r => ({ ...r, d: legPartDims(r.p, r.size!), st: legPartStretches(r.p), off: legPartOffset(r.p) }));
  const offY = rows.reduce((a, r) => a + r.off[1], 0);
  // Panele giren kısım: üst parçanın tepesinden `embed` kadarı temas düzleminin üstünde → model h + embed'e uzanır.
  const top = rows[rows.length - 1];
  const embed = top.st ? 0 : legPartEmbed(top.p, top.d[1]);
  const fixedH = rows.filter(r => !r.st).reduce((a, r) => a + r.d[1], 0) + offY - embed;
  const stretchNatural = rows.filter(r => r.st).reduce((a, r) => a + r.d[1], 0);
  const k = stretchNatural > 1e-6 ? Math.max(1, h - fixedH) / stretchNatural : 1;
  const out: LegPartPlacement[] = [];
  let y = 0;
  const ratio = (v: number, base: number) => (base > 1e-6 ? v / base : 1);
  for (const r of rows) {
    const size = r.size!, hy = r.st ? r.d[1] * k : r.d[1];
    y += r.off[1];
    out.push({
      modelId: r.p.modelId, role: r.p.role, stretch: r.st, x: r.off[0], y, z: r.off[2],
      scaleX: ratio(r.d[0], size[0]), scaleY: ratio(hy, size[1]), scaleZ: ratio(r.d[2], size[2]), size, layerId: r.p.layerId ?? null,
      embed: r === top ? embed : 0,
    });
    y += hy;
  }
  return out;
}
/** Parçanın panele giren kısmı (mm), parça boyundan küçük tutulur. */
export const legPartEmbed = (p: Pick<LegModelPart, 'embed'>, partHeight: number): number => Math.max(0, Math.min(p.embed ?? 0, Math.max(0, partHeight - 0.1)));
/** TEMAS YÜKSEKLİĞİ (panelin altı): en üst parçanın tepesi − panele giren kısım. */
export const legContactHeight = (parts: LegPartPlacement[]): number => parts.reduce((a, p) => Math.max(a, p.y + p.size[1] * p.scaleY - p.embed), 0);
/** Panele giren kısmı modelden bul: +Y bakan en büyük alanlı yatay düzlem = temas düzlemi; embed = tepe − düzlem (pim yoksa 0). */
export function detectPartEmbed(geo: THREE.BufferGeometry, scaleY = 1): number {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined; if (!pos) return 0;
  const index = geo.index; const n = index ? index.count : pos.count;
  const area = new Map<number, number>(); let top = -Infinity;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i + 2 < n; i += 3) {
    const i0 = index ? index.getX(i) : i, i1 = index ? index.getX(i + 1) : i + 1, i2 = index ? index.getX(i + 2) : i + 2;
    a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
    top = Math.max(top, a.y, b.y, c.y);
    u.subVectors(b, a); v.subVectors(c, a); u.cross(v);
    const l = u.length(); if (l < 1e-9 || u.y / l < 0.95) continue;
    const y = Math.round(((a.y + b.y + c.y) / 3) * 20) / 20;
    area.set(y, (area.get(y) ?? 0) + l / 2);
  }
  if (!area.size || !Number.isFinite(top)) return 0;
  let bestY = top, bestA = -1;
  for (const [y, ar] of area) if (ar > bestA) { bestA = ar; bestY = y; }
  return round1(Math.max(0, top - bestY) * scaleY);
}
const modelSizeNow = (id: string): Vec3 | null => useAppStore.getState().accessoryModels.find(m => m.id === id)?.size ?? null;
/** AYAK MONTAJI (çizim): düzen + çözülmüş geometriler. Hazır olmayan parça varsa null. */
export function legAssembly(leg: LegModel, h: number, geoOf: (id: string) => { geo: THREE.BufferGeometry; size: Vec3 } | null = accessoryGeometryNow): LegAssemblyPart[] | null {
  const geos = new Map<string, AccessoryMesh>();
  for (const p of leg.parts) { const g = geoOf(p.modelId); if (!g) return null; geos.set(p.modelId, g); }
  const lay = legLayout(leg, h, id => geos.get(id)?.size ?? null);
  return lay ? lay.map(p => ({ ...p, geo: geos.get(p.modelId)!.geo })) : null;
}
/** Modelin doğal yüksekliği (nihai ölçüler + Y taşımaları; uzama yok) ve taban izi çapı (ölçü + taşıma dahil). */
export function legModelDims(leg: LegModel | undefined, models = useAppStore.getState().accessoryModels): { height: number; diameter: number } | null {
  if (!leg || !leg.parts.length) return null;
  let h = 0, d = 0;
  const ordered = orderedParts(leg.parts);
  for (const p of ordered) {
    const m = models.find(x => x.id === p.modelId); if (!m) continue;
    const [ox, oy, oz] = legPartOffset(p), [dx, dy, dz] = legPartDims(p, m.size);
    h += dy + oy;
    if (p === ordered[ordered.length - 1] && !legPartStretches(p)) h -= legPartEmbed(p, dy);   // temas yüksekliği: panele giren kısım sayılmaz
    d = Math.max(d, dx + 2 * Math.abs(ox), dz + 2 * Math.abs(oz));
  }
  return { height: round1(h), diameter: round1(d) };
}
/** Ayak boyla değişir mi (en az bir uzayan parça). */
export const legModelHasStem = (leg: LegModel | undefined) => !!leg && leg.parts.some(legPartStretches);

export type LegLayoutValues = { count: 4 | 5 | 6; side: number; front: number; rear: number; fifth?: LegFifth };
/** Setin köşe düzeni; eski ayak ayak kurallar standart düzene denkse oradan okunur. `fifth` yalnız 5 ayakta anlamlı ('front' = ön orta). */
export function presetLayout(p: Pick<LegPreset, 'rules' | 'count' | 'side' | 'front' | 'rear' | 'fifth'>): LegLayoutValues {
  const std = p.rules && p.rules.length ? standardOf(p.rules) : null;
  const L = std ?? { count: p.count, side: p.side, front: p.front, rear: p.rear, fifth: p.fifth };
  return { ...L, fifth: L.count === 5 && L.fifth === 'front' ? 'front' : 'centre' };
}
/** Dizilimden PlinthLegs alanları (PlinthService / hızlı gövde): adet + kenar mesafeleri. Ayak (model, Ø, delikler) ayrı seçilir → `resolveLeg`. */
export function legsFromPreset(preset: LegPreset): LegLayoutValues & { presetId: string; rules: LegRule[] } {
  const L = presetLayout(preset);
  return { ...L, presetId: preset.id, rules: standardLegRules(L.count, L.side, L.front, L.rear, L.fifth) };
}
/** Dizilimin kısa adı: "4 legs" · "5 legs · centre" · "5 legs · front middle" · "6 legs". */
export const legCountText = (L: Pick<LegLayoutValues, 'count' | 'fifth'>): string =>
  L.count === 5 ? `5 legs · ${L.fifth === 'front' ? 'front middle' : 'centre'}` : `${L.count} legs`;
export const legPresetById = (id: string | null | undefined, st = useAppStore.getState()) => (id ? st.legPresets.find(p => p.id === id) : undefined);
/** Kendiliğinden gelen DİZİLİM: yıldızlı olan, yoksa ilki. */
export const defaultLegPreset = (st: Pick<ReturnType<typeof useAppStore.getState>, 'legPresets'> = useAppStore.getState()): LegPreset | undefined =>
  st.legPresets.find(p => p.isDefault) ?? st.legPresets[0];
/** Seçilen dizilim; seçilmemiş / silinmiş → yıldızlı dizilim. */
export const resolveLegPreset = (id: string | null | undefined, st = useAppStore.getState()): LegPreset | undefined =>
  legPresetById(id, st) ?? defaultLegPreset(st);
/** Yıldız: bu dizilim kendiliğinden gelsin (ötekilerin işareti kalkar). */
export async function setDefaultLegPreset(id: string): Promise<void> {
  for (const p of useAppStore.getState().legPresets) {
    const on = p.id === id;
    if (!!p.isDefault !== on) await saveLegPreset({ ...p, isDefault: on || undefined });
  }
}
export async function duplicateLegPreset(id: string): Promise<void> {
  const list = useAppStore.getState().legPresets, src = list.find(p => p.id === id); if (!src) return;
  await saveLegPreset({ ...src, id: genId('legset'), name: copyName(src.name, list.map(p => p.name)), isDefault: undefined, createdAt: Date.now() });
}
const copyName = (name: string, used: string[]): string => {
  let n = `${name} copy`;
  for (let i = 2; used.includes(n); i++) n = `${name} copy ${i}`;
  return n;
};
export const legModelById = (id: string | null | undefined, st = useAppStore.getState()) => (id ? st.legModels.find(p => p.id === id) : undefined);

/* ═════════════════════════════ AYAKLAR (Accessories › Legs) ═════════════════════════════
   Ayak = donanımın kendisi + PANELE açılan delikler (dizilim ayrı kayıt: LegPreset). İki tip (LegKind):
     'rep'   TEMSİLİ ayak — Goker'in örnek DWG'sindeki yapı: yivli taban + ayar mili + boru + kovan + tabla (kare / yuvarlak) + panele giren
             pimler; ölçüler `LegRep`, geometri `legRepParts` (sahne ve düzenleyici aynı ağı çizer).
     'model' KENDİ MODELİ — DWG / STL, 3 yuva (Top · Middle · Bottom; `legAssembly`).
   İkisinde de delikler PANELDE girilir (`panelHoles`: ayak ekseninden sağa x, öne z; ön-sol ayak için). `mirror` açıkken sağdaki ayaklarda x,
   arkadakilerde z aynalanır (köşeye bakan tablalar) — çerçeveyi PlinthService.plinthLegFrames verir, delikleri `legPanelHoleCutters` keser.
   Yıldızlı ayak kendiliğinden gelir (`resolveLeg`). Hazır ayaklar üretici föylerinden (`LEG_CATALOG`); güven rozeti askı aparatlarındaki gibi. */
export const LEG_KINDS: LegKind[] = ['rep', 'model'];
export const LEG_KIND_LABEL: Record<LegKind, string> = { rep: 'Representative leg', model: 'Own model' };
export const LEG_KIND_SUB: Record<LegKind, string> = {
  rep: 'a ready leg picture — enter its size and the holes in the panel',
  model: 'your own DWG / STL model — the holes are still entered on the panel',
};
export const LEG_HOLE_MAX = 12;
/** Derinliği 0 olan delik panel boyunca: kesici bu kadar uzar (en kalın panelden fazla). */
const LEG_THROUGH = 80;
/** Örnek DWG'deki ayak (ayak_örnek.dwg): taban Ø40 × 15 · boru Ø26 · kovan Ø40 × 22.5 · tabla 45 × 45 × 5 · boy 120. */
export const LEG_REP_DEFAULT: LegRep = { plate: 'square', plateW: 45, plateD: 45, plateT: 5, collarD: 40, collarH: 22.5, tubeD: 26, footD: 40, footH: 15 };
const lh = (x: number, z: number, d: number, depth: number): LegHole => ({ id: genId('lgh'), x, z, d, depth });
const lnum = (v: unknown, d: number, min = 0, max = 1e5): number => { const n = Number(v); return Number.isFinite(n) ? round1(Math.min(max, Math.max(min, n))) : d; };
/** Boş olmayan metin alanı: `{ [k]: kırpılmış metin }`, boşsa `{}` (kayıt normalleştirme). */
export function ltxt<K extends string>(k: K, v: unknown): Partial<Record<K, string>> { return typeof v === 'string' && v.trim() ? { [k]: v.trim() } as Record<K, string> : {}; }
export const legKindOf = (l: Pick<LegModel, 'kind' | 'parts'>): LegKind => l.kind ?? (l.parts?.length ? 'model' : 'rep');
const normLegHoles = (raw: unknown): LegHole[] => (Array.isArray(raw) ? (raw as Array<Partial<LegHole>>) : []).slice(0, LEG_HOLE_MAX).map(h => ({
  id: h?.id || genId('lgh'), x: lnum(h?.x, 0, -500, 500), z: lnum(h?.z, 0, -500, 500), d: lnum(h?.d, 3, 0.5, 80), depth: lnum(h?.depth, 10, 0, 80),
}));
/** Kayıt bugünkü biçime: tip, temsili ölçüler, paneldeki delikler, boy aralığı. Eski `holes` (modelin üstündeki delikler) açılışta çevrilene kadar taşınır. */
export function normalizeLeg(raw: Partial<LegModel> & { id: string }): LegModel {
  const parts = Array.isArray(raw.parts) ? raw.parts : [];
  const kind: LegKind = raw.kind === 'rep' || raw.kind === 'model' ? raw.kind : parts.length ? 'model' : 'rep';
  const r = { ...LEG_REP_DEFAULT, ...(raw.rep ?? {}) };
  const hMin = lnum(raw.hMin, 100, 10, 1000), hMax = Math.max(hMin, lnum(raw.hMax, 150, 10, 1000));
  return {
    id: raw.id, name: String(raw.name ?? '').trim() || LEG_KIND_LABEL[kind], parts, createdAt: raw.createdAt ?? Date.now(), updatedAt: raw.updatedAt,
    // anma boyu her zaman ayar aralığının içinde
    kind, mirror: raw.mirror !== false, isDefault: !!raw.isDefault, h: Math.min(hMax, Math.max(hMin, lnum(raw.h, Math.min(hMax, Math.max(hMin, 100)), 10, 1000))), hMin, hMax,
    rep: {
      plate: r.plate === 'round' ? 'round' : 'square', plateW: lnum(r.plateW, 45, 10, 400), plateD: lnum(r.plateD, 45, 10, 400), plateT: lnum(r.plateT, 5, 1, 40),
      collarD: lnum(r.collarD, 40, 8, 300), collarH: lnum(r.collarH, 22.5, 0, 200), tubeD: lnum(r.tubeD, 26, 6, 200), footD: lnum(r.footD, 40, 10, 300), footH: lnum(r.footH, 15, 2, 100),
    },
    panelHoles: normLegHoles(raw.panelHoles), ...ltxt('brand', raw.brand), ...ltxt('code', raw.code), ...ltxt('note', raw.note),
    ...(raw.panelHoles === undefined && raw.holes?.length ? { holes: raw.holes } : {}),
  };
}
export function nextLegName(base: string, list = useAppStore.getState().legModels): string {
  const used = new Set(list.map(l => l.name));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
}
export const newLeg = (kind: LegKind): LegModel => normalizeLeg({
  id: genId('leg'), kind, name: nextLegName(kind === 'rep' ? 'Leg' : 'Own leg'), parts: [], createdAt: Date.now(),
  ...(kind === 'rep' ? { panelHoles: [lh(-16.3, 16.3, 3, 10), lh(16.3, 16.3, 3, 10), lh(-16.3, -16.3, 3, 10), lh(16.3, -16.3, 3, 10)], h: 120 } : { panelHoles: [] }),
});
/** Tipi değiştirilen taslak: delikler ve ad kalır; temsili ayağa dönünce yüklenen model parçaları bırakılır. */
export const legWithKind = (l: LegModel, kind: LegKind): LegModel => normalizeLeg({ ...l, kind, parts: kind === 'rep' ? [] : l.parts });
/** Ayağı kaydet (kullanıcının kaydı: `updatedAt` yazılır → hazır katalog kaydı artık tazelenmez, güven rozeti kalkar). Varsayılan tektir. */
export async function saveLeg(l: LegModel): Promise<void> {
  const next = { ...normalizeLeg(l), updatedAt: Date.now() };
  if (next.isDefault) for (const o of useAppStore.getState().legModels) if (o.id !== next.id && o.isDefault) await saveLegModel({ ...o, isDefault: false });
  await saveLegModel(next);
}
/** Kendiliğinden gelen AYAK: yıldızlı olan, yoksa ilki. */
export const defaultLeg = (st: Pick<ReturnType<typeof useAppStore.getState>, 'legModels'> = useAppStore.getState()): LegModel | undefined =>
  st.legModels.find(l => l.isDefault) ?? st.legModels[0];
/** Seçilen ayak; seçilmemiş / silinmiş → yıldızlı ayak. */
export const resolveLeg = (id: string | null | undefined, st = useAppStore.getState()): LegModel | undefined => legModelById(id, st) ?? defaultLeg(st);
export async function setDefaultLeg(id: string): Promise<void> {
  for (const l of useAppStore.getState().legModels) {
    const on = l.id === id;
    if (!!l.isDefault !== on) await saveLegModel({ ...l, isDefault: on });
  }
}
export async function duplicateLeg(id: string): Promise<void> {
  const list = useAppStore.getState().legModels, src = list.find(l => l.id === id); if (!src) return;
  await saveLegModel({ ...(JSON.parse(JSON.stringify(src)) as LegModel), id: genId('leg'), name: copyName(src.name, list.map(l => l.name)), isDefault: false, createdAt: Date.now(), updatedAt: Date.now(),
    panelHoles: (src.panelHoles ?? []).map(h => ({ ...h, id: genId('lgh') })) });
}
/** Ayağın taban izi çapı (dizilimde kenara yaklaşma payı): temsili ayakta taban / tabla, kendi modelinde modelin ölçüsü. */
export function legDiameter(leg: LegModel | undefined, st: Pick<ReturnType<typeof useAppStore.getState>, 'accessoryModels'> = useAppStore.getState()): number {
  if (!leg) return 50;
  if (legKindOf(leg) === 'model') return legModelDims(leg, st.accessoryModels)?.diameter || 50;
  const r = leg.rep ?? LEG_REP_DEFAULT;
  return round1(Math.max(r.footD, r.plateW, r.plate === 'round' ? r.plateW : r.plateD));
}
/** AYAR ARALIĞI (Goker, 16 Ara 2026): ayak seçiliyse dolap çizerken ayak yüksekliği [hMin, hMax] dışına çıkamaz — hızlı gövde, serbest ayak
 *  seti, Volume okları ve yerleştirme şeridi bununla kıstırır. Ayak yoksa sınır yok (null). */
export function legHeightRange(leg: LegModel | undefined): { min: number; max: number } | null {
  if (!leg) return null;
  const min = leg.hMin ?? 100;
  return { min, max: Math.max(min, leg.hMax ?? 150) };
}
/** Yüksekliği ayağın aralığına kıstırır (ayak yoksa olduğu gibi). */
export function clampLegHeight(leg: LegModel | undefined, h: number): number {
  const r = legHeightRange(leg);
  return r ? round1(Math.min(r.max, Math.max(r.min, h))) : h;
}
/** Aralık metni (hücre başlığı / uyarı): "100–150 mm". */
export const legRangeText = (leg: LegModel | undefined): string => {
  const r = legHeightRange(leg);
  return r ? `${round1(r.min)}–${round1(r.max)} mm` : '';
};
/** Ayağın anma yüksekliği: ayaklı gövde / serbest ayak seti bu boyla gelir (uzamayan kendi modelinde modelin doğal boyu); aralığın içinde. */
export function legNominalHeight(leg: LegModel | undefined, st: Pick<ReturnType<typeof useAppStore.getState>, 'accessoryModels'> = useAppStore.getState()): number {
  if (!leg) return 100;
  if (legKindOf(leg) === 'model' && leg.parts.length && !legModelHasStem(leg)) return clampLegHeight(leg, legModelDims(leg, st.accessoryModels)?.height || leg.h || 100);
  return clampLegHeight(leg, leg.h && leg.h > 0 ? leg.h : 100);
}
const fmtMm = (v: number): string => String(round1(v));
export function legSummary(l: LegModel): string {
  const hs = l.panelHoles ?? [], n = hs.length, ds = [...new Set(hs.map(h => h.d))];
  const holes = n ? `${n} hole${n === 1 ? '' : 's'} Ø${ds.map(fmtMm).join(' / ')}` : 'no holes';
  return `${holes} · ${l.hMin === l.hMax ? `H ${fmtMm(l.hMin ?? 100)}` : `H ${fmtMm(l.hMin ?? 100)}–${fmtMm(l.hMax ?? 150)}`}`;
}
/** Ayağı ELLE seçmiş ayak seti sayısı (yıldızla gelenler sayılmaz). */
export const legUseCount = (id: string, sets = useAppStore.getState().plinthSets): number => sets.filter(s => s.legs.legModelId === id).length;

/** PANELDEKİ delik kesicileri (gövde-yerel): `top` = ayak ekseninin panelin alt yüzündeki noktası · `ex` / `ez` = ayağın SAĞ / ÖN yönü
 *  (gövde x, z; aynalı ayakta ters). Delik yukarı (+Y) delinir; derinlik 0 = panel boyunca. */
export function legPanelHoleCutters(leg: LegModel, top: Vec3, ex: [number, number], ez: [number, number], source: (holeId: string) => PanelHole['source']): HoleCutter[] {
  return (leg.panelHoles ?? []).map(h => {
    const c: Vec3 = [top[0] + ex[0] * h.x + ez[0] * h.z, top[1], top[2] + ex[1] * h.x + ez[1] * h.z];
    return holeCutterOf({ center: c, dir: [0, 1, 0], radius: Math.max(0.25, h.d / 2), depth: h.depth > 0 ? h.depth : LEG_THROUGH }, [0, 0, 0], `${h.id}@${c.map(round1).join(',')}`, source(h.id));
  });
}

/* ───────── TEMSİLİ AYAK GEOMETRİSİ ─────────
   Yerel çerçeve: orijin zeminde ayak ekseni, +Y yukarı, +X sağ, +Z ön; tablanın üstü y = h (panelin altı). Parçalar tona göre birleşik ağ. */
export type LegTone = 'foot' | 'tube' | 'collar' | 'plate' | 'pin';
export interface LegRepPart { tone: LegTone; geo: THREE.BufferGeometry }
const latheOf = (profile: Array<[number, number]>, seg = 48): THREE.BufferGeometry => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), seg);
/** Yiv: yarıçapı `from`dan büyük köşeler çevrede `n` dişle `depth` kadar içeri girip çıkar (elle tutma yivi / dişli taban). */
function flute(geo: THREE.BufferGeometry, from: number, n: number, depth: number): THREE.BufferGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), r = Math.hypot(x, z);
    if (r < from) continue;
    const k = (r - depth * (0.5 - 0.5 * Math.cos(n * Math.atan2(z, x)))) / r;
    pos.setXYZ(i, x * k, pos.getY(i), z * k);
  }
  return geo;
}
const crisp = (g: THREE.BufferGeometry, deg = 32): THREE.BufferGeometry => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('normal'); return toCreasedNormals(n, THREE.MathUtils.degToRad(deg)); };
const joinGeo = (list: THREE.BufferGeometry[]): THREE.BufferGeometry | null => {
  const flat = list.map(g => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; });
  return flat.length ? (flat.length === 1 ? flat[0] : mergeGeometries(flat, false)) : null;
};
const _repCache = new Map<string, LegRepPart[]>();
export function legRepParts(repIn: LegRep | undefined, h: number, holes: LegHole[] = []): LegRepPart[] {
  const rep = repIn ?? LEG_REP_DEFAULT;
  const key = `${JSON.stringify(rep)}|${round1(h)}|${holes.map(x => `${x.x},${x.z},${x.d},${x.depth}`).join(';')}`;
  const hit = _repCache.get(key); if (hit) return hit;
  const H = Math.max(24, h), pt = Math.min(rep.plateT, H * 0.2), footH = Math.min(rep.footH, H * 0.3);
  const collarH = Math.max(0, Math.min(rep.collarH, H - pt - footH - 8)), yPlate = H - pt, yCollar = yPlate - collarH;
  const rf = rep.footD / 2, rt = rep.tubeD / 2, rc = Math.max(rt + 1, rep.collarD / 2);
  // TABAN: zemine basan yivli disk (elle / anahtarla çevrilir) + üstünde boyun
  const foot = crisp(flute(latheOf([[0, 0], [rf - 1.2, 0], [rf, 1.2], [rf, footH - 1.6], [rf - 1.6, footH], [0, footH]], 96), rf - 0.4, 24, Math.min(1.4, rf * 0.07)));
  // AYAR MİLİ: taban ile boru arasında görünen dişli kısım (3 mm hatve)
  const gap = Math.max(0, yCollar - footH), spTop = footH + Math.min(gap * 0.28, 22), rs = Math.max(3, rt - 2.6), td = Math.min(1, rs * 0.14);
  const thread: Array<[number, number]> = [[0, footH - 0.5], [rs - td, footH - 0.5]];
  for (let y = footH; y < spTop - 1; y += 3) thread.push([rs, y + 1.5], [rs - td, Math.min(spTop, y + 3)]);
  thread.push([rs - td, spTop + 1], [0, spTop + 1]);
  // BORU: altında bilezik, kovana girer
  const tube = latheOf([[0, spTop], [rt + 1.4, spTop], [rt + 1.4, spTop + 3], [rt, spTop + 4.5], [rt, yCollar + Math.min(2, collarH)], [0, yCollar + Math.min(2, collarH)]], 48);
  const tubeGeo = joinGeo([crisp(latheOf(thread, 32), 50), crisp(tube)]);
  // KOVAN: borunun girdiği yuva — altı pahlı, çevresi ince yivli
  const collar = collarH > 0.5 ? crisp(flute(latheOf([[0, yCollar], [rc - Math.min(2, collarH * 0.4), yCollar], [rc, yCollar + Math.min(2, collarH * 0.4)], [rc, yPlate], [0, yPlate]], 96), rc - 0.3, 18, Math.min(0.8, rc * 0.04))) : null;
  // TABLA: panele dayanan parça (kare: köşeleri yuvarlak)
  let plate: THREE.BufferGeometry;
  if (rep.plate === 'round') plate = new THREE.CylinderGeometry(rep.plateW / 2, rep.plateW / 2, pt, 64).translate(0, yPlate + pt / 2, 0);
  else {
    const w = rep.plateW / 2, d = rep.plateD / 2, cr = Math.min(5, w * 0.4, d * 0.4), s = new THREE.Shape();
    s.moveTo(-w + cr, -d); s.lineTo(w - cr, -d); s.quadraticCurveTo(w, -d, w, -d + cr); s.lineTo(w, d - cr); s.quadraticCurveTo(w, d, w - cr, d);
    s.lineTo(-w + cr, d); s.quadraticCurveTo(-w, d, -w, d - cr); s.lineTo(-w, -d + cr); s.quadraticCurveTo(-w, -d, -w + cr, -d);
    plate = new THREE.ExtrudeGeometry(s, { depth: pt, bevelEnabled: false, curveSegments: 6 }).rotateX(-Math.PI / 2).translate(0, yPlate, 0);
  }
  // PİMLER: deliğe giren kısım (dübel / vida) — tablanın üstünden deliğin dibine (panel boyunca delikte 18)
  const pins = holes.map(x => { const len = Math.max(1, (x.depth > 0 ? x.depth : 18) - 0.5), r = Math.max(0.6, x.d / 2 - 0.2); return new THREE.CylinderGeometry(r, r, len, 20).translate(x.x, H + len / 2, x.z); });
  const pinGeo = joinGeo(pins.map(p => crisp(p)));
  const out: LegRepPart[] = [{ tone: 'foot', geo: foot }, ...(tubeGeo ? [{ tone: 'tube' as const, geo: tubeGeo }] : []), ...(collar ? [{ tone: 'collar' as const, geo: collar }] : []),
    { tone: 'plate', geo: crisp(plate) }, ...(pinGeo ? [{ tone: 'pin' as const, geo: pinGeo }] : [])];
  if (_repCache.size > 96) { for (const v of _repCache.values()) for (const p of v) p.geo.dispose(); _repCache.clear(); }
  _repCache.set(key, out);
  return out;
}

/* ───────── HAZIR AYAKLAR — üretici föylerinden (16 Ara 2026; föylerin ÇİZİMLERİ tarayıcıda büyütülerek görüldü) ─────────
   GÜVEN: 2 = bütün değerler üreticinin çiziminden (yeşil ✓) · 1 = çizimden; bir değer föyde yok (sarı !). Föyde ölçüsü OLMAYAN delik yeri
   uydurulmaz: o kayıt deliksiz gelir, not delikleri numuneden girmeyi söyler.
   Mesan (mesan.com.tr ürün föyleri): Master Baza Ayak 104-01-80 + üst 104-01-68 — üst Ø60 × 22, dört vida deliği Ø4.3, eksenin çevresinde 34 × 34
     kare; boru Ø32, taban Ø50; boy 100–150. Baza Üst Bağlantı 104-01-31 (Ø60 × 30, Ø4 vida delikleri — yerleri ölçüsüz) · Tespit Vidalı 104-01-32
     (M10 plastik tespit vidası 104-92-02 alt panelin içinden) · Kare 104-01-30 (64 × 52 × 30, vidalı — yerler ölçüsüz) · Kare Dübelli 104-01-34
     (64 × 52 × 30, iki Ø10 × 12 dübel — yerler ölçüsüz) · Dübelli 104-01-35 (Ø60 × 27, eksende Ø15 × 12 açılır dübel) · Hector Baza Üst 3 Pimli
     104-01-67 (eksende Ø15 × 13 dübel, iki dik kolda eksenden 64'te Ø10 × 12 dübel, 42'de vida deliği; gövde 29.5). Baza / Lockey boruları:
     boru Ø28, taban Ø46, 80 (75–105) · 100 (95–125) · 120 (115–145) · 150 (145–175), ayar −5 / +25.
   Häfele (US katalog FC 6.21–6.22, Base Cabinet Feet): Square Mounting Plate 637.79.300 (press-fit) / 637.79.301 (screw-mount) — dört bağlantı
     noktası 64 × 64 kare, pimler Ø10 × 11, plaka 25 yüksek; boru Ø35, taban Ø78; boy 80 / 100 / 120 / 150 (637.80.350–353), ayar −10 / +18.
   Hettich (Technik & Anwendung 2023 s. 796, Sockelverstellfuß Korrekt): Gleiter Universal zum Einschlagen 0 079 689 — iki Ø15 × 13 delik, 64
     arayla, eksenden geçen ve yan panele paralel çizgide; plaka 92 × 80 × 25; eksen yan panelin dışından 39.5.
   EKLENMEDİ (föyde ayak ekseninin delik desenine göre yeri yok): Häfele Triangle Mounting Plate 637.79.310 / 311, Hettich Gleiter Planform
     (3 dübel 0 074 667 / 668, vidalı 0 079 693), Mesan Ekonomik 104-01-33, Hector 104-01-65 / 66. Häfele PFT01 / PFT02 (Türkiye), Samet, Starax,
     Metali, Vedat Plastik, Adem Koç: üreticinin delik föyü bulunamadı. */
interface CatLeg { key: string; brand: string; model: string; code?: string; trust: 0 | 1 | 2; rep: Partial<LegRep>; holes: Array<[number, number, number, number]>; h: number; hMin: number; hMax: number; mirror?: boolean; seen: string; guess?: string }
const sq4 = (a: number, d: number, depth: number): Array<[number, number, number, number]> => [[-a, a, d, depth], [a, a, d, depth], [-a, -a, d, depth], [a, -a, d, depth]];
const MESAN_TUBE = { tubeD: 28, footD: 46, footH: 16 };
const NO_POS = 'the hole positions are not dimensioned on the sheet — this record comes WITHOUT holes; measure them on a sample and enter them in the Holes step';
const LEG_CATALOG: CatLeg[] = [
  { key: 'mesan-master', brand: 'Mesan', model: 'Master Baza Ayak 100–150', code: '104-01-80 + 104-01-68', trust: 1, h: 100, hMin: 100, hMax: 150,
    rep: { plate: 'round', plateW: 60, plateD: 60, plateT: 3, collarD: 50, collarH: 19, tubeD: 32, footD: 50, footH: 12 }, holes: sq4(17, 3, 10),
    seen: 'top section Ø60 × 22 mm (75 with its tab), four screw holes Ø4.3 on a 34 × 34 mm square around the leg axis; tube Ø32, foot Ø50; height 100–150 mm',
    guess: 'the screw diameter is not on the sheet — the holes here are Ø3 × 10 pilot holes' },
  { key: 'mesan-m10', brand: 'Mesan', model: 'Baza Üst Bağlantı · tespit vidalı (M10)', code: '104-01-32 + 104-92-02', trust: 1, h: 100, hMin: 95, hMax: 125,
    rep: { plate: 'round', plateW: 60, plateD: 60, plateT: 3, collarD: 50, collarH: 27, ...MESAN_TUBE }, holes: [[0, 0, 10, 0]],
    seen: 'top section Ø60 × 30 mm, fixed with the M10 plastic fixing screw (104-92-02) through the bottom panel on the leg axis; tube Ø28, foot Ø46; with Baza Boru 100: 95–125 mm (80: 75–105 · 120: 115–145 · 150: 145–175)',
    guess: 'the hole diameter is not on the sheet — Ø10 through the panel is taken for the M10 screw' },
  { key: 'mesan-dowel', brand: 'Mesan', model: 'Baza Üst Bağlantı · dübelli', code: '104-01-35', trust: 1, h: 100, hMin: 95, hMax: 125,
    rep: { plate: 'round', plateW: 60, plateD: 60, plateT: 3, collarD: 50, collarH: 24, ...MESAN_TUBE }, holes: [[0, 0, 15, 13]],
    seen: 'top section Ø60 × 27 mm (70 with its tab), one spreading dowel Ø15 × 12 mm on the leg axis; tube Ø28, foot Ø46; with Baza Boru 100: 95–125 mm',
    guess: 'the drilling depth is not on the sheet — 13 mm is taken for the 12 mm dowel' },
  { key: 'mesan-hector3', brand: 'Mesan', model: 'Hector Baza Üst · 3 pimli', code: '104-01-67', trust: 1, h: 100, hMin: 95, hMax: 125,
    rep: { plate: 'round', plateW: 60, plateD: 60, plateT: 3, collarD: 52, collarH: 26.5, ...MESAN_TUBE }, holes: [[0, 0, 15, 14], [64, 0, 10, 13], [0, -64, 10, 13]],
    seen: 'spreading dowel Ø15 × 13 mm on the leg axis and two Ø10 × 12 mm dowels 64 mm from the axis on two arms at a right angle (screw holes at 42 mm on each arm); housing 29.5 mm high, 106 × 106 mm overall',
    guess: 'the drilling depths are not on the sheet — 1 mm more than the dowels is taken; which way the two arms point on the cabinet is not on the sheet — here they run along the front (to the right) and along the side (to the rear) for the front-left leg; turn the two holes in the Holes step if you fit it the other way' },
  { key: 'mesan-round', brand: 'Mesan', model: 'Baza Üst Bağlantı · vidalı', code: '104-01-31', trust: 1, h: 100, hMin: 95, hMax: 125,
    rep: { plate: 'round', plateW: 60, plateD: 60, plateT: 3, collarD: 50, collarH: 27, ...MESAN_TUBE }, holes: [],
    seen: 'top section Ø60 × 30 mm, screwed to the bottom panel through Ø4 holes; tube Ø28, foot Ø46; with Baza Boru 100: 95–125 mm', guess: NO_POS },
  { key: 'mesan-square', brand: 'Mesan', model: 'Baza Üst Bağlantı · kare', code: '104-01-30', trust: 1, h: 100, hMin: 95, hMax: 125,
    rep: { plate: 'square', plateW: 64, plateD: 52, plateT: 3, collarD: 46, collarH: 27, ...MESAN_TUBE }, holes: [],
    seen: 'rectangular top section 64 × 52 × 30 mm, screwed to the bottom panel; tube Ø28, foot Ø46; with Baza Boru 100: 95–125 mm', guess: NO_POS },
  { key: 'mesan-square-dowel', brand: 'Mesan', model: 'Baza Üst Bağlantı · kare dübelli', code: '104-01-34', trust: 1, h: 100, hMin: 95, hMax: 125,
    rep: { plate: 'square', plateW: 64, plateD: 52, plateT: 3, collarD: 46, collarH: 27, ...MESAN_TUBE }, holes: [],
    seen: 'rectangular top section 64 × 52 × 30 mm with two dowels Ø10 × 12 mm on opposite corners; tube Ø28, foot Ø46; with Baza Boru 100: 95–125 mm', guess: NO_POS },
  { key: 'hafele-square-press', brand: 'Häfele', model: 'Square mounting plate · press-fit', code: '637.79.300', trust: 1, h: 100, hMin: 90, hMax: 118,
    rep: { plate: 'square', plateW: 78, plateD: 78, plateT: 4, collarD: 46, collarH: 21, tubeD: 35, footD: 78, footH: 30 }, holes: sq4(32, 10, 12),
    seen: 'four press-fit pins Ø10 × 11 mm on a 64 × 64 mm square around the tube; mounting plate 25 mm high; tube Ø35, foot Ø78; base heights 80 / 100 / 120 / 150 mm (637.80.350–353), adjustment −10 / +18 mm; 150 kg per leg',
    guess: 'the drilling depth is not on the sheet — 12 mm is taken for the 11 mm pins' },
  { key: 'hafele-square-screw', brand: 'Häfele', model: 'Square mounting plate · screw-mount', code: '637.79.301', trust: 1, h: 100, hMin: 90, hMax: 118,
    rep: { plate: 'square', plateW: 78, plateD: 78, plateT: 4, collarD: 46, collarH: 21, tubeD: 35, footD: 78, footH: 30 }, holes: sq4(32, 3, 10),
    seen: 'four fixing points on a 64 × 64 mm square around the tube; mounting plate 25 mm high; tube Ø35, foot Ø78; base heights 80 / 100 / 120 / 150 mm, adjustment −10 / +18 mm',
    guess: 'the screw diameter is not on the sheet — Ø3 × 10 pilot holes' },
  { key: 'hettich-universal', brand: 'Hettich', model: 'Korrekt · Gleiter Universal, 2 dowels', code: '0 079 689', trust: 2, h: 100, hMin: 89, hMax: 125,
    rep: { plate: 'square', plateW: 80, plateD: 92, plateT: 4, collarD: 50, collarH: 21, tubeD: 35, footD: 80, footH: 28 }, holes: [[0, 32, 15, 13], [0, -32, 15, 13]],
    seen: 'knock-in glide with two expanding dowels: two holes Ø15 × 13 mm, 64 mm apart, on a line through the leg axis parallel to the cabinet side; glide 92 × 80 × 25 mm; the leg axis sits 39.5 mm from the outside of the cabinet side (use it as "From side" in the leg layout); Korrekt leg 100: 89–125 mm' },
];
const legCatId = (key: string) => `leg-cat-${key}`;
const LEG_SEED_ID = 'leg-std-sample';
const LEG_TRUST_NOTE = ['Representative — enter the hole positions from the maker\'s template before drilling', 'From the maker\'s drawing; one value is not on the sheet — see below', 'Checked: every value is read from the maker\'s drawing'];
export const LEG_TRUST_TITLE = LEG_TRUST_NOTE;
const SEED_NOTE = `${LEG_TRUST_NOTE[1]}. From your leg drawing (ayak_örnek): foot Ø40 × 15, tube Ø26, socket Ø40, square top plate 45 × 45 × 5 with four Ø3 pins on a 32.6 × 32.6 mm square, 120 mm high. Not in the drawing: the hole depth (Ø3 × 10 pilot holes are taken) and the adjusting range (100–150 taken).`;
const seedLeg = (createdAt: number, isDefault: boolean, name = 'Plinth leg (sample)'): LegModel => normalizeLeg({
  id: LEG_SEED_ID, kind: 'rep', name, isDefault, createdAt, rep: LEG_REP_DEFAULT, panelHoles: sq4(16.3, 3, 10).map(([x, z, d, dp]) => lh(x, z, d, dp)), h: 120, hMin: 100, hMax: 150, note: SEED_NOTE });
function catalogLeg(c: CatLeg, createdAt = Date.now()): LegModel {
  return normalizeLeg({ id: legCatId(c.key), kind: 'rep', name: `${c.brand} ${c.model}`, brand: c.brand, code: c.code, createdAt, rep: { ...LEG_REP_DEFAULT, ...c.rep },
    panelHoles: c.holes.map(([x, z, d, dp]) => lh(x, z, d, dp)), mirror: c.mirror !== false, h: c.h, hMin: c.hMin, hMax: c.hMax,
    note: `${LEG_TRUST_NOTE[c.trust]}. From the ${c.brand} sheet: ${c.seen}.${c.guess ? ` Not on the sheet: ${c.guess}.` : ''}` });
}
export const LEG_BRANDS = [...new Set(LEG_CATALOG.map(c => c.brand))];
/** GÜVEN ROZETİ: dokunulmamış hazır kayıt / örnek için 1 | 2; kullanıcının kaydettiği (kendi ölçüleri) için null. */
export function legTrust(l: Pick<LegModel, 'id' | 'updatedAt'>): 0 | 1 | 2 | null {
  if (l.updatedAt) return null;
  const c = LEG_CATALOG.find(x => legCatId(x.key) === l.id); if (c) return c.trust;
  return l.id === LEG_SEED_ID ? 1 : null;
}
const LEG_CATALOG_KEY = 'yago.legs.catalog', LEG_CATALOG_V = 1;
/** Eski kayıt (delikler MODELİN üstünde): yukarı bakan delikler paneldeki deliğe çevrilir — yer aynı (ayak ekseninden x / z), derinlik panelin
 *  alt yüzünden itibaren kalan kısım. Yana / aşağı bakan delik panele değmediği için düşer. */
function migrateLegHoles(leg: LegModel): LegHole[] {
  const h0 = legModelDims(leg)?.height || 100, parts = legLayout(leg, h0), contact = parts ? legContactHeight(parts) : h0;
  return (leg.holes ?? []).filter(h => h.dir[1] > 0.7).map(h => {
    const p = holeLegPos(h, parts);
    return lh(round1(p[0]), round1(p[2]), round1(h.diameter), round1(Math.max(0.5, h.depth - Math.max(0, contact - p[1]))));
  });
}
function holeLegPos(hole: HoleSpec, parts: LegPartPlacement[] | null): Vec3 {
  const p = hole.part && parts ? parts.find(x => x.role === hole.part) ?? null : null;
  if (!p) return [...hole.pos] as Vec3;
  return [p.x + hole.pos[0] * p.scaleX, p.y + hole.pos[1] * p.scaleY, p.z + hole.pos[2] * p.scaleZ];
}
/** KÜTÜPHANE AÇILIŞI (store'a yüklenen kayıtlar üstünde): eski ayak modelleri bugünkü biçime (delikler panele, aynasız, tip 'model');
 *  hiç ayak yoksa ÖRNEK ayak gelir (varsayılan); hazır ayaklar bir kez eklenir (silinen geri gelmez, sürüm artınca dokunulmamışlar yenilenir);
 *  yıldızlı ayak / dizilim yoksa eski varsayılan setin modeli ve ilk dizilim yıldızlanır; hiç dizilim yoksa iki dizilim gelir. */
export async function loadLegLibrary(): Promise<void> {
  const st = useAppStore.getState();
  let seen: { v: number; ids: string[] } = { v: 0, ids: [] };
  try { const raw = JSON.parse(localStorage.getItem(LEG_CATALOG_KEY) ?? 'null') as typeof seen | null; if (raw && typeof raw === 'object') seen = { v: Number(raw.v) || 0, ids: Array.isArray(raw.ids) ? raw.ids : [] }; } catch { /* ilk kez */ }
  const stale = seen.v < LEG_CATALOG_V, put: LegModel[] = [];
  let list = st.legModels.map(l => {
    const old = l.kind === undefined;
    if (!old && !(stale && !l.updatedAt)) return l;
    let n: LegModel;
    if (old) { n = normalizeLeg({ ...l, kind: l.parts?.length ? 'model' : 'rep', mirror: false, panelHoles: undefined }); n = { ...n, panelHoles: migrateLegHoles(n), holes: undefined }; }
    else {
      const c = LEG_CATALOG.find(x => legCatId(x.key) === l.id);
      n = c ? { ...catalogLeg(c, l.createdAt), isDefault: !!l.isDefault } : l.id === LEG_SEED_ID ? seedLeg(l.createdAt, !!l.isDefault, l.name) : l;
    }
    if (n !== l) put.push(n);
    return n;
  });
  if (!list.length && !seen.ids.includes(LEG_SEED_ID)) { const s = seedLeg(Date.now(), true); list = [s]; put.push(s); }
  const add = LEG_CATALOG.filter(c => !seen.ids.includes(legCatId(c.key)) && !list.some(l => l.id === legCatId(c.key))).map((c, i) => catalogLeg(c, Date.now() + 10 + i));
  list = [...list, ...add]; put.push(...add);
  // Dizilimler: hiç yoksa standart (varsayılan) + örnek çizimdeki mesafeler.
  let presets = st.legPresets; const putP: LegPreset[] = [];
  if (!presets.length) {
    const mk = (name: string, side: number, front: number, rear: number, isDefault: boolean, k: number): LegPreset =>
      ({ id: genId('legset'), name, legModelId: null, count: 4, side, front, rear, height: 100, rules: standardLegRules(4, side, front, rear), createdAt: Date.now() + k, ...(isDefault ? { isDefault: true } : {}) });
    presets = [mk('Standard · 60 from the edges', 60, 60, 60, true, 0), mk('Sample drawing · 82.5 / 90.5 / 112.5', 82.5, 90.5, 112.5, false, 1)];
    putP.push(...presets);
  }
  // Eski setler modeli de taşıyordu: yıldızlı ayak yoksa varsayılan setin modeli yıldızlanır (yerleşmiş dolaplar aynı ayakla kalsın).
  if (!list.some(l => l.isDefault) && list.length) {
    const from = (presets.find(p => p.isDefault) ?? presets[0])?.legModelId, pick = list.find(l => l.id === from) ?? list[0];
    list = list.map(l => (l.id === pick.id ? { ...l, isDefault: true } : l));
    if (!put.some(x => x.id === pick.id)) put.push(list.find(l => l.id === pick.id)!); else put.splice(put.findIndex(x => x.id === pick.id), 1, list.find(l => l.id === pick.id)!);
  }
  st.setAccessoryLibrary({ legModels: list, legPresets: presets });
  for (const l of put) await idbPut('legModels', l);
  for (const p of putP) await idbPut('legPresets', p);
  try { localStorage.setItem(LEG_CATALOG_KEY, JSON.stringify({ v: LEG_CATALOG_V, ids: [...new Set([...seen.ids, LEG_SEED_ID, ...LEG_CATALOG.map(c => legCatId(c.key))])] })); } catch { /* yok */ }
}
/* ───────────────────────────── Katmanlar ─────────────────────────────
   Parça → katman bağı parçada (`layerId`); katman silinince bağ düşer. */
export const LAYER_PALETTE = ['#8a8f99', '#3f3f46', '#b45309', '#0f766e', '#2563eb', '#be123c', '#4d7c0f', '#7c3aed', '#a16207', '#57534e'];
const DEFAULT_LAYERS: Array<Pick<AccessoryLayer, 'name' | 'color'>> = [{ name: 'Metal', color: '#9aa0a8' }, { name: 'Plastic', color: '#56534f' }];
/** DOLAP KATMANLARI (Goker, 19 Ara 2026): gövde panelleri "Body", kapaklar ve çekmeceler "Door" katmanında yerleşir. Katman yöneticisinde
 *  yoksa adıyla oluşturulur (silinmişse yeniden) — malzeme "katmana ata" bu katmanlarla çalışır. */
export const CABINET_LAYERS = [{ k: 'body', name: 'Body', color: '#c8b496' }, { k: 'door', name: 'Door', color: '#9b7754' }] as const;
export function ensureCabinetLayers(): void {
  const st = useAppStore.getState();
  for (const L of CABINET_LAYERS) {
    if (st.accessoryLayers.some(l => l.name.trim().toLowerCase() === L.k)) continue;
    void saveAccessoryLayer({ id: genId('layer'), name: L.name, color: L.color, createdAt: Date.now() });
  }
}
/** Katmansız parçanın rengi (eski kayıtlar / katman silinmiş). */
export const LAYER_DEFAULT_COLOR = '#4a4542';
/** Listede kullanılmayan ilk palet rengi (hepsi kullanıldıysa sıradaki). */
export function nextLayerColor(layers = useAppStore.getState().accessoryLayers): string {
  const used = new Set(layers.map(l => l.color.toLowerCase()));
  return LAYER_PALETTE.find(c => !used.has(c)) ?? LAYER_PALETTE[layers.length % LAYER_PALETTE.length];
}
export const newAccessoryLayer = (name = 'Layer', color?: string): AccessoryLayer =>
  ({ id: genId('layer'), name, color: color ?? nextLayerColor(), createdAt: Date.now() });
export async function saveAccessoryLayer(l: AccessoryLayer): Promise<void> {
  useAppStore.getState().upsertAccessoryLayer(l);
  await idbPut('layers', l);
}
/** Katmanı siler; onu kullanan ayak parçaları katmansız kalır. */
export async function deleteAccessoryLayer(id: string): Promise<void> {
  const st = useAppStore.getState();
  st.removeAccessoryLayer(id);
  for (const lm of st.legModels) if (lm.parts.some(p => p.layerId === id)) await saveLegModel({ ...lm, parts: lm.parts.map(p => (p.layerId === id ? { ...p, layerId: null } : p)) });
  for (const c of st.connectors) if (c.parts.some(p => p.layerId === id)) {
    const next = { ...c, parts: c.parts.map(p => (p.layerId === id ? { ...p, layerId: null } : p)) };
    st.upsertConnector(next); await idbPut('connectors', next);
  }
  await idbDelete('layers', id);
}
/** Katmanı kullanan parça sayısı (liste rozeti). */
export const layerUseCount = (id: string, legModels = useAppStore.getState().legModels, connectors = useAppStore.getState().connectors): number =>
  legModels.reduce((n, lm) => n + lm.parts.filter(p => p.layerId === id).length, 0)
  + connectors.reduce((n, c) => n + c.parts.filter(p => p.layerId === id).length, 0);

/* ───────────────────────────── Delikler ─────────────────────────────
   Kesici ağzı HOLE_MOUTH geri alınır (panel yüzüyle çakışık kapak boolean'ı bozmasın); panelden çıkan = silindir ∩ panel. */
/** Ağız payı (mm): silindir ağızdan bu kadar geride başlar. */
export const HOLE_MOUTH = 1;
/** Yön eksen-hizalıysa (|c| > 0.95) ekseni, değilse null. */
export const holeAxisOf = (dir: Vec3): AxisDir | null => {
  for (const [i, l] of [[0, 'x'], [1, 'y'], [2, 'z']] as Array<[number, string]>) { if (dir[i] > 0.95) return `${l}+` as AxisDir; if (dir[i] < -0.95) return `${l}-` as AxisDir; }
  return null;
};
/** KESİCİ SİLİNDİR (gövde-yerel; PanelEngine): `start` = ağız − dir·mouth, `length` = mouth + depth. `key` önbellek imzası. */
export interface HoleCutter { id: string; key: string; start: Vec3; dir: Vec3; radius: number; length: number; mouth: number; source: PanelHole['source'] }
export function holeCutterOf(at: { center: Vec3; dir: Vec3; radius: number; depth: number }, origin: Vec3, id: string, source: PanelHole['source'], mouth = HOLE_MOUTH): HoleCutter {
  const start: Vec3 = [origin[0] + at.center[0] - at.dir[0] * mouth, origin[1] + at.center[1] - at.dir[1] * mouth, origin[2] + at.center[2] - at.dir[2] * mouth];
  const length = mouth + at.depth;
  const key = `${start.map(round1).join(',')}|${at.dir.map(v => v.toFixed(3)).join(',')}|${round1(at.radius)}|${round1(length)}`;
  return { id, key, start, dir: at.dir, radius: at.radius, length, mouth, source };
}
/** Kesicinin eksen-hizalı kutusu (panel kutusuyla hızlı eleme). */
export function holeCutterBox(c: HoleCutter): CavityBox {
  const end: Vec3 = [c.start[0] + c.dir[0] * c.length, c.start[1] + c.dir[1] * c.length, c.start[2] + c.dir[2] * c.length];
  const r = c.radius;
  return { min: [Math.min(c.start[0], end[0]) - r, Math.min(c.start[1], end[1]) - r, Math.min(c.start[2], end[2]) - r], max: [Math.max(c.start[0], end[0]) + r, Math.max(c.start[1], end[1]) + r, Math.max(c.start[2], end[2]) + r] };
}
/** Panel delik kaydı (üretim): giriş noktası, derinlik, giriş yüzü, geçiyor mu. Eğik delikte giriş ≈ silindir başı. */
export function panelHoleRecord(c: HoleCutter, pb: { min: Vec3; max: Vec3 } | null, /** panelin bir ucu bükülmüş komşuyu izliyor: kutunun içinde başlayan delik o eğri uçtadır */ fitted = false): PanelHole {
  const axis = holeAxisOf(c.dir);
  const end: Vec3 = [c.start[0] + c.dir[0] * c.length, c.start[1] + c.dir[1] * c.length, c.start[2] + c.dir[2] * c.length];
  // Bükülmüş panel (kutu yok): yüzey kutunun yüzünde değildir — giriş deliğin yüzeydeki yeri (silindir başı + ağız payı), derinlik kesicinin kendi derinliği.
  if (!pb) return { id: c.id, entry: [0, 1, 2].map(i => round1(c.start[i] + c.dir[i] * c.mouth)) as Vec3, dir: c.dir, diameter: round1(c.radius * 2), depth: round1(c.length - c.mouth), through: false, face: axis ? (`${axis[0]}${axis[1] === '+' ? '-' : '+'}` as AxisDir) : null, source: c.source };
  if (!axis) return { id: c.id, entry: c.start, dir: c.dir, diameter: round1(c.radius * 2), depth: round1(c.length - c.mouth), through: false, face: null, source: c.source };
  const a = axis[0] === 'x' ? 0 : axis[0] === 'y' ? 1 : 2, s = axis[1] === '+' ? 1 : -1;
  const faceAt = s > 0 ? pb.min[a] : pb.max[a], farAt = s > 0 ? pb.max[a] : pb.min[a];
  if (fitted && (c.start[a] - faceAt) * s > 0.05) return panelHoleRecord(c, null);
  // Giriş: kutu yüzü ya da (silindir panelin içinde başlıyorsa) silindir başı; derinlik uzak yüze kadar kırpılır.
  const entryAt = s > 0 ? Math.max(c.start[a], faceAt) : Math.min(c.start[a], faceAt);
  const endAt = s > 0 ? Math.min(end[a], farAt) : Math.max(end[a], farAt);
  const depth = Math.max(0, (endAt - entryAt) * s);
  const entry: Vec3 = [...c.start] as Vec3; entry[a] = entryAt;
  const face = `${'xyz'[a]}${s > 0 ? '-' : '+'}` as AxisDir;   // giriş yüzünün dış normali delme yönünün tersi
  return { id: c.id, entry: entry.map(round1) as Vec3, dir: c.dir, diameter: round1(c.radius * 2), depth: round1(depth), through: Math.abs((farAt - entryAt) * s - depth) < 0.05, face, source: c.source };
}
