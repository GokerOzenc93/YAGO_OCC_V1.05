import * as THREE from 'three';
import { Plane, type Shape3D, cast, draw, iterTopo, makePolygon, makeSolid, measureVolume, setOC } from 'replicad';
import { type BrepTriInfo, cutShape, geometryFromMeshData, initOpenCascade, meshDataOf } from './CutWorker';
import {
  type VirtualFace, type FaceDescriptor, type Shape, shapeById, requestRebuild, sceneCaches, vfOfPanel, type RefFacePick,
  type RailStripSpec, type RailExt, type RailExtTarget, type QuickBand, type QuickEdge, type SketchFeature, type PanelSplit, type SplitAt, useAppStore,
} from './store';
import {
  type Shape2, profileLoops, scaleShapeXY, moveShape, resolveParam, solveDimsX, hasDims, bindsOf, prefsOf, tessellate, useDraft, pointInPoly, signedArea,
} from './Draft';

/* GEOMETRY — 1) geometri çekirdeği + OCC katı servisi · 2) yüz bölgesi · 3) panel işlem adımları (taşı / döndür / extrude, ref yüz). */

// ════════════════════════════════════════════ 1. GEOMETRİ ÇEKİRDEĞİ + OCC ════════════════════════════════════════════
// (A) saf three.js: eksen / matris / kutu, VF düzlem tabanı, dönüş çözücüleri, mesh yüz çıkarımı ve gruplama;
// (B) replicad / OCC: kutu, boolean, VF'den panel, gövde rebuild (kutu + çizim adımları).

export type Vec3 = [number, number, number];
export type AxisDir = 'x+' | 'x-' | 'y+' | 'y-' | 'z+' | 'z-';
export type AxisLetter = 'x' | 'y' | 'z';

export const genId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
export const round1 = (v: number) => Math.round(v * 10) / 10;
export const round3 = (v: number) => Math.round(v * 1000) / 1000;
export const errMsg = (e: unknown) => (e as any)?.message || String(e);

type XYZ = { x: number; y: number; z: number };
export const vec3 = (v: XYZ): Vec3 => [v.x, v.y, v.z];
export const toVector3 = (a: ArrayLike<number>) => new THREE.Vector3(a[0], a[1], a[2]);
/** Dizi-nokta · vektör (a[0]·n.x + a[1]·n.y + a[2]·n.z). */
export const dot3 = (a: ArrayLike<number>, n: XYZ) => a[0] * n.x + a[1] * n.y + a[2] * n.z;
/** Dizi vektörler: a·b · orta nokta. */
export const vdot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const vmid = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
/** Mutlak değeri en büyük bileşenin ekseni (eşitlikte küçük eksen). */
export const maxAxis = (v: ArrayLike<number> | XYZ): 0 | 1 | 2 => {
  const a = 'x' in v ? [v.x, v.y, v.z] : v;
  return [0, 1, 2].reduce((m, k) => (Math.abs(a[k]) > Math.abs(a[m]) ? k : m), 0) as 0 | 1 | 2;
};
/** Olay dinleyicilerini ekler; dönen işlev hepsini kaldırır (useEffect temizliği). */
export function listen(target: EventTarget, handlers: Record<string, (e: any) => void>, opts?: boolean | AddEventListenerOptions): () => void {
  const list = Object.entries(handlers);
  for (const [t, h] of list) target.addEventListener(t, h, opts);
  return () => { for (const [t, h] of list) target.removeEventListener(t, h, opts); };
}
/* TIK ≠ SÜRÜKLEME (Goker, 25 Ara 2026: "fare tıklamalarında döndürme ile seçme davranışlarını aynı tık olmasına rağmen ayıralım … point to point
   taşımada kamerayı çevirmek istiyorum ama sol tıka basılı tutarken 2. nokta seçiliyor"). KURAL — sahnede nokta / yüz / hacim seçen her araçta:
   sol tuş BASILDIĞINDA hiçbir şey seçilmez; birkaç pikselden az oynayıp BIRAKILIRSA tıktır (seçer), sürüklenirse görünüm döner (OrbitControls).
   Araç basışı `pressStart` ile alır (basış kameraya gider, sahne nesnelerine gitmez: Scene › events.filter `pressOwned`), bırakışta `pressStill` sorar. */
export interface PressAt { x: number; y: number; slop: number }
const ownedPress = { at: -1 };
/** Sol tuşa basıldı: yer tutulur; `own` → bırakılana dek sahne nesneleri (gövde, panel, tutamak) bu basışı görmez. */
export function pressStart(e: PointerEvent, own = true): PressAt {
  if (own) ownedPress.at = e.timeStamp;
  return { x: e.clientX, y: e.clientY, slop: e.pointerType === 'touch' ? 10 : 5 };
}
/** Bırakıldı (ya da oynadı): basıldığı yerden ayrılmadıysa tık. */
export function pressStill(p: PressAt | null, e: { clientX: number; clientY: number }): boolean {
  return !!p && Math.hypot(e.clientX - p.x, e.clientY - p.y) <= p.slop;
}
/** `t` anındaki basış bir aracın mı (Scene.watchPress). */
export function pressOwned(t: number): boolean { return ownedPress.at === t; }
export function pressRelease(): void { ownedPress.at = -1; }
/** Düz verinin derin kopyası (JSON). */
export function cloneJson<T>(x: T): T { return JSON.parse(JSON.stringify(x)) as T; }
/** Yumuşak giriş-çıkış (kübik). */
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** Düzlem çerçevesinden 3B nokta: u·x + v·y + n·d. */
export const fromPlaneUV = (u: THREE.Vector3, v: THREE.Vector3, n: THREE.Vector3, x: number, y: number, d: number) =>
  new THREE.Vector3().addScaledVector(u, x).addScaledVector(v, y).addScaledVector(n, d);
/** Köşelerin `i` eksenindeki açıklığı (|max − min|). */
export function spanAlong(verts: ArrayLike<number>[], i: number): number {
  let min = Infinity, max = -Infinity;
  for (const c of verts) { if (c[i] < min) min = c[i]; if (c[i] > max) max = c[i]; }
  return Math.abs(max - min);
}

export const axisIndexOf = (axis: string): 0 | 1 | 2 => (axis[0] === 'x' ? 0 : axis[0] === 'y' ? 1 : 2);

/** Tanımsız harf → sıfır vektör. */
export function axisDirToVec(a: string): THREE.Vector3 {
  const v = new THREE.Vector3();
  const i = 'xyz'.indexOf(a[0] || '');
  if (i >= 0) v.setComponent(i, a[1] === '-' ? -1 : 1);
  return v;
}

export function axisLetterVec(axis: string): THREE.Vector3 {
  return new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
}

/** Vektörün baskın ekseni: 'X+' | 'Y-' … (eşitlikte x > y > z; işaret `> 0`). */
export function dominantAxisLabel(v: { x: number; y: number; z: number }): string {
  const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
  const i = a.indexOf(Math.max(...a));
  return i === 0 ? (v.x > 0 ? 'X+' : 'X-') : i === 1 ? (v.y > 0 ? 'Y+' : 'Y-') : (v.z > 0 ? 'Z+' : 'Z-');
}

export const FLAT_NORMAL_THRESHOLD = 0.999;
export const isFlatNormal = (n: { x: number; y: number; z: number }, tol = FLAT_NORMAL_THRESHOLD) =>
  Math.abs(n.x) > tol || Math.abs(n.y) > tol || Math.abs(n.z) > tol;

export function getShapeMatrix(shape: any): THREE.Matrix4 {
  const s = shape.scale ?? [1, 1, 1];
  return new THREE.Matrix4().compose(
    new THREE.Vector3(shape.position[0], shape.position[1], shape.position[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(shape.rotation[0], shape.rotation[1], shape.rotation[2], 'XYZ')),
    new THREE.Vector3(s[0], s[1], s[2])
  );
}

export function localBboxOf(geometry: THREE.BufferGeometry | undefined | null): THREE.Box3 | null {
  const pos = geometry?.getAttribute('position') as THREE.BufferAttribute | undefined;
  return pos ? new THREE.Box3().setFromBufferAttribute(pos) : null;
}

export function worldBboxOf(shape: any, geometry: THREE.BufferGeometry | undefined): THREE.Box3 | null {
  const bb = localBboxOf(geometry);
  return bb ? bb.applyMatrix4(getShapeMatrix(shape)) : null;
}

/** Bölge/ayak izi hesaplarının tek u/v kuralı. */
export function getFacePlaneAxes(normal: THREE.Vector3): { u: THREE.Vector3; v: THREE.Vector3 } {
  const n = normal.clone().normalize();
  const absX = Math.abs(n.x), absY = Math.abs(n.y), absZ = Math.abs(n.z);
  const up = absY > absX && absY > absZ ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = new THREE.Vector3().crossVectors(n, up).normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  return { u, v };
}

/** Düzlem üzerinde merkezli, 2H×2H köşe listesi (yarım-uzay kesicileri için). */
export function hugeRectOnPlane(center: THREE.Vector3, n: THREE.Vector3, H: number): Vec3[] {
  const { u, v } = getFacePlaneAxes(n);
  return [[-H, -H], [H, -H], [H, H], [-H, H]].map(([a, b]) => vec3(center.clone().addScaledVector(u, a).addScaledVector(v, b)));
}

export function panelThickness(shape: any): number {
  return parseFloat(shape?.parameters?.panelThickness) || 18;
}

export function projRange(pts: Iterable<THREE.Vector3>, dir: THREE.Vector3): { min: number; max: number } {
  let min = Infinity, max = -Infinity;
  for (const p of pts) { const d = p.dot(dir); if (d < min) min = d; if (d > max) max = d; }
  return { min, max };
}

export function fracInBox(box: THREE.Box3, p: Vec3): Vec3 {
  const fr = (a: number, b: number, x: number) => (Math.abs(b - a) < 1e-9 ? 0 : (x - a) / (b - a));
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  return [clamp01(fr(box.min.x, box.max.x, p[0])), clamp01(fr(box.min.y, box.max.y, p[1])), clamp01(fr(box.min.z, box.max.z, p[2]))];
}

export function pointFromFracBox(box: THREE.Box3, f: Vec3): THREE.Vector3 {
  return new THREE.Vector3(
    box.min.x + f[0] * (box.max.x - box.min.x),
    box.min.y + f[1] * (box.max.y - box.min.y),
    box.min.z + f[2] * (box.max.z - box.min.z),
  );
}

export function boundsOverlapBox(rb: number[][], bb: THREE.Box3): boolean {
  return rb[0][0] < bb.max.x - 0.5 && rb[1][0] > bb.min.x + 0.5
    && rb[0][1] < bb.max.y - 0.5 && rb[1][1] > bb.min.y + 0.5
    && rb[0][2] < bb.max.z - 0.5 && rb[1][2] > bb.min.z + 0.5;
}

/** 1/scale ızgarasında tekilleştirir (ilk görülen kalır). */
export function uniquePoints(pts: Iterable<THREE.Vector3>, scale = 10): THREE.Vector3[] {
  const out: THREE.Vector3[] = [], seen = new Set<string>();
  for (const p of pts) {
    const key = `${Math.round(p.x * scale)},${Math.round(p.y * scale)},${Math.round(p.z * scale)}`;
    if (seen.has(key)) continue;
    seen.add(key); out.push(p);
  }
  return out;
}

export function uniqueMeshPoints(geometry: THREE.BufferGeometry, scale = 10): THREE.Vector3[] {
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  if (!pos) return [];
  return uniquePoints(Array.from({ length: pos.count }, (_, i) => new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i))), scale);
}

export function edgePointsOf(geometry: THREE.BufferGeometry, thresholdDeg = 15): [number, number, number][] {
  const eg = new THREE.EdgesGeometry(geometry, thresholdDeg);
  const pos = eg.getAttribute('position') as THREE.BufferAttribute;
  const pts: [number, number, number][] = [];
  for (let i = 0; i < pos.count; i++) pts.push([pos.getX(i), pos.getY(i), pos.getZ(i)]);
  eg.dispose();
  return pts;
}

// Pivot / nişan VF dikdörtgenine oransal saklanır (u / v ∈ [0,1] + normal ofseti).
// NOT: vfPlaneBasis getFacePlaneAxes'tan farklıdır; kayıtlı oranlar buna bağlı — birleştirilemez.

function vfPlaneBasis(normal: Vec3 | number[]): { n: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3 } {
  const n = new THREE.Vector3(normal[0], normal[1], normal[2]).normalize();
  const up = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(up, n).normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  return { n, u, v };
}

type VfLike = { normal: Vec3 | number[]; vertices: Array<Vec3 | number[]> };

function vfUvBox(vf: VfLike) {
  const { n, u, v } = vfPlaneBasis(vf.normal);
  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity, nOff = 0;
  for (const c of vf.vertices) {
    const w = toVector3(c);
    uMin = Math.min(uMin, w.dot(u)); uMax = Math.max(uMax, w.dot(u));
    vMin = Math.min(vMin, w.dot(v)); vMax = Math.max(vMax, w.dot(v));
    nOff = w.dot(n);
  }
  return { n, u, v, uMin, uMax, vMin, vMax, nOff };
}

export function vfFracOfPoint(vf: VfLike | undefined | null, point: Vec3): Vec3 | undefined {
  if (!vf?.normal || !Array.isArray(vf.vertices) || vf.vertices.length < 3) return undefined;
  const b = vfUvBox(vf);
  const pw = new THREE.Vector3(...point);
  const su = Math.max(b.uMax - b.uMin, 1e-6), sv = Math.max(b.vMax - b.vMin, 1e-6);
  return [
    Math.max(0, Math.min(1, (pw.dot(b.u) - b.uMin) / su)),
    Math.max(0, Math.min(1, (pw.dot(b.v) - b.vMin) / sv)),
    pw.dot(b.n) - b.nOff,
  ];
}

export function resolveVfFracPoint(frac: Vec3, vf: VfLike): THREE.Vector3 {
  const b = vfUvBox(vf);
  const [fu, fv, dn] = frac;
  return new THREE.Vector3()
    .addScaledVector(b.u, b.uMin + fu * (b.uMax - b.uMin))
    .addScaledVector(b.v, b.vMin + fv * (b.vMax - b.vMin))
    .addScaledVector(b.n, b.nOff + dn);
}

export function mapAxisToVfLocal(vf: { normal: Vec3 | number[] } | undefined | null, axis: AxisLetter): Vec3 | undefined {
  if (!vf?.normal) return undefined;
  const { n, u, v } = vfPlaneBasis(vf.normal);
  const wa = axisLetterVec(axis);
  const du = Math.abs(wa.dot(u)), dv = Math.abs(wa.dot(v)), dn = Math.abs(wa.dot(n));
  const chosen = dn >= du && dn >= dv ? n : du >= dv ? u : v;
  return vec3(chosen);
}

/** FIXED taşıma çıpası: VF HAM yüzünün eksen boyunca min konumu (yüz kaydıkça ters öteleme → panel mutlak konumda kalır). */
export function vfRawMinAlong(vf: VirtualFace, axisLetter: string): number | null {
  if (!vf?.vertices || vf.vertices.length < 3) return null;
  const a = axisDirToVec(axisLetter);
  const p = new THREE.Vector3(Math.abs(a.x), Math.abs(a.y), Math.abs(a.z));
  if (p.lengthSq() < 0.5) return null;
  const n = new THREE.Vector3(...(vf.normal as Vec3)).normalize();
  const planeD = dot3(vf.vertices[0], n);
  const rb = (vf as any).rawFaceBBox as { xMin: number; xMax: number; yMin: number; yMax: number } | undefined;
  let min = Infinity;
  if (rb) {
    const { u, v } = getFacePlaneAxes(n);
    for (const x of [rb.xMin, rb.xMax]) for (const y of [rb.yMin, rb.yMax]) min = Math.min(min, fromPlaneUV(u, v, n, x, y, planeD).dot(p));
  } else {
    for (const c of vf.vertices) min = Math.min(min, dot3(c, p));
  }
  return Number.isFinite(min) ? min : null;
}

export function rotateAboutAxis(pt: THREE.Vector3, pivot: THREE.Vector3, axis: THREE.Vector3, deg: number): THREE.Vector3 {
  const q = new THREE.Quaternion().setFromAxisAngle(axis.clone().normalize(), (deg * Math.PI) / 180);
  return pt.clone().sub(pivot).applyQuaternion(q).add(pivot);
}

/** Pivot etrafında dönen nişan düzleme hangi açıda değer: A cosθ + B sinθ = c'nin `prefer`e yakın kökü.
 *  Ulaşılamıyorsa en yakın açı (touched=false); nişan eksen üstündeyse null. */
export function angleToTouchPlane(
  pivot: THREE.Vector3, arm: THREE.Vector3, axis: THREE.Vector3,
  planeNormal: THREE.Vector3, planePoint: THREE.Vector3, prefer = 0
): { deg: number; touched: boolean } | null {
  const u = axis.clone().normalize();
  const n = planeNormal.clone().normalize();
  const a0 = arm.clone().sub(pivot);
  const aPar = u.clone().multiplyScalar(u.dot(a0));
  const aPerp = a0.clone().sub(aPar);
  if (aPerp.length() < 1e-6) return null;
  const w = new THREE.Vector3().crossVectors(u, aPerp);
  const A = n.dot(aPerp), B = n.dot(w);
  const c = n.dot(planePoint) - n.dot(pivot) - n.dot(aPar);
  const R = Math.hypot(A, B);
  if (R < 1e-9) return null;
  const phi = Math.atan2(B, A);
  if (Math.abs(c) > R) return { deg: normDeg(c > 0 ? phi : phi + Math.PI), touched: false };
  const delta = Math.acos(Math.max(-1, Math.min(1, c / R)));
  const roots = [normDeg(phi - delta), normDeg(phi + delta)];
  const off = (d: number) => Math.abs(((d - prefer + 540) % 360) - 180);
  return { deg: roots.reduce((best, d) => (off(d) < off(best) ? d : best)), touched: true };
}

export function normDeg(rad: number): number {
  let d = (rad * 180) / Math.PI;
  while (d > 180) d -= 360;
  while (d <= -180) d += 360;
  return d;
}

export interface FaceData {
  faceIndex: number;
  normal: THREE.Vector3;
  center: THREE.Vector3;
  vertices: THREE.Vector3[];
  area: number;
  isCurved?: boolean;
}

export interface CoplanarFaceGroup {
  normal: THREE.Vector3;
  faceIndices: number[];
  center: THREE.Vector3;
  totalArea: number;
  isCurved?: boolean;
}

const angleDeg = (a: THREE.Vector3, b: THREE.Vector3) => Math.acos(Math.min(1, Math.max(-1, a.dot(b)))) * (180 / Math.PI);

export function extractFacesFromGeometry(geometry: THREE.BufferGeometry): FaceData[] {
  const faces: FaceData[] = [];
  const positionAttribute = geometry.getAttribute('position');
  if (!positionAttribute) return faces;
  const positions = positionAttribute.array as Float32Array;
  const indices = geometry.getIndex()?.array as Uint16Array | Uint32Array | undefined;
  const faceCount = Math.floor((indices ? indices.length : positions.length / 3) / 3);
  const at = (i: number) => new THREE.Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
  for (let i = 0; i < faceCount; i++) {
    const v0 = at(indices ? indices[i * 3] : i * 3);
    const v1 = at(indices ? indices[i * 3 + 1] : i * 3 + 1);
    const v2 = at(indices ? indices[i * 3 + 2] : i * 3 + 2);
    const edge1 = new THREE.Vector3().subVectors(v1, v0);
    const edge2 = new THREE.Vector3().subVectors(v2, v0);
    const normal = new THREE.Vector3().crossVectors(edge1, edge2).normalize();
    const center = new THREE.Vector3().add(v0).add(v1).add(v2).divideScalar(3);
    const area = edge1.cross(edge2).length() / 2;
    faces.push({ faceIndex: i, normal, center, vertices: [v0, v1, v2], area });
  }
  return faces;
}

/** Yüz tipi: eksen hizalı ya da eş-düzlem komşusu olan (miter/eğik) yüz düz; aksi eğri. */
function calculateSurfaceType(face: FaceData, faces: FaceData[], adjacencyMap: Map<number, Set<number>>): 'flat' | 'curved' {
  if (isFlatNormal(face.normal)) return 'flat';
  const neighbors = adjacencyMap.get(face.faceIndex);
  if (!neighbors || neighbors.size === 0) return 'curved';
  for (const neighborIdx of neighbors) if (angleDeg(face.normal, faces[neighborIdx].normal) < 2) return 'flat';
  return 'curved';
}

// B-Rep yüz bilgisi (`BrepTriInfo`, `surfaceKeyOf`) ve mesh dönüşümü CutWorker çekirdeğinde: kesim işçisi de aynı kodu kullanır.
export { surfaceKeyOf, type BrepTriInfo } from './CutWorker';
const brepInfoOf = (geometry: THREE.BufferGeometry, faceCount: number): BrepTriInfo | null => {
  const b = geometry.userData?.brep as BrepTriInfo | undefined;
  return b && b.tri?.length === faceCount ? b : null;
};
/** Köşe paylaşan üçgen komşuluğu (tol 0.001). Uzamsal ızgarayla O(F); O(F²) taramayla birebir aynı sıra. */
function buildAdjacencyMap(faces: FaceData[], tolerance = 0.001): Map<number, Set<number>> {
  const cellOf = (x: number) => Math.floor(x / tolerance);
  const grid = new Map<string, Array<{ fi: number; p: THREE.Vector3 }>>();
  faces.forEach((f, fi) => {
    for (const p of f.vertices) {
      const k = `${cellOf(p.x)},${cellOf(p.y)},${cellOf(p.z)}`;
      const list = grid.get(k);
      if (list) list.push({ fi, p }); else grid.set(k, [{ fi, p }]);
    }
  });
  const adjacencyMap = new Map<number, Set<number>>();
  faces.forEach((f, i) => {
    const near = new Set<number>();
    for (const p of f.vertices) {
      const cx = cellOf(p.x), cy = cellOf(p.y), cz = cellOf(p.z);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const list = grid.get(`${cx + dx},${cy + dy},${cz + dz}`);
        if (!list) continue;
        for (const e of list) if (e.fi !== i && !near.has(e.fi) && p.distanceTo(e.p) < tolerance) near.add(e.fi);
      }
    }
    adjacencyMap.set(i, new Set([...near].sort((a, b) => a - b)));
  });
  return adjacencyMap;
}

function groupCoplanarFaces(faces: FaceData[], thresholdAngleDegrees = 10, brep: BrepTriInfo | null = null): CoplanarFaceGroup[] {
  const groups: CoplanarFaceGroup[] = [];
  const visited = new Set<number>();
  const adjacencyMap = buildAdjacencyMap(faces);
  const surfaceTypes = new Map<number, 'flat' | 'curved'>();
  faces.forEach((face) => {
    const surfaceType = brep ? (brep.curved[brep.tri[face.faceIndex]] ? 'curved' : 'flat') : calculateSurfaceType(face, faces, adjacencyMap);
    surfaceTypes.set(face.faceIndex, surfaceType);
    face.isCurved = surfaceType === 'curved';
  });
  // B-Rep kipinde düz yüzeylerin normali (alan ağırlıklı): kıymık üçgenin gürültülü normali eş-düzlem sınamasını bozmasın.
  const surfNormal: THREE.Vector3[] = [];
  if (brep) {
    for (const f of faces) {
      const id = brep.tri[f.faceIndex];
      (surfNormal[id] ??= new THREE.Vector3()).addScaledVector(f.normal, f.area);
    }
    surfNormal.forEach(n => n.normalize());
  }
  /** Komşu üçgen aynı yüz mü: B-Rep'te düzde aynı yüzey ya da eş-düzlem (< 1°), eğride aynı kimlik. B-Rep yoksa eski açı eşiği. */
  const joins = (curr: number, next: number, curvedStart: boolean): boolean => {
    if (!brep) return angleDeg(faces[curr].normal, faces[next].normal) < (curvedStart ? 45 : thresholdAngleDegrees);
    const a = brep.tri[curr], b = brep.tri[next];
    return a === b || (!curvedStart && angleDeg(surfNormal[a], surfNormal[b]) < 1);
  };
  for (let startIdx = 0; startIdx < faces.length; startIdx++) {
    if (visited.has(startIdx)) continue;
    const currentGroup: number[] = [startIdx];
    visited.add(startIdx);
    const stack: number[] = [startIdx];
    const startSurfaceType = surfaceTypes.get(startIdx) || 'curved';
    while (stack.length > 0) {
      const currIdx = stack.pop()!;
      const neighbors = adjacencyMap.get(currIdx);
      if (!neighbors) continue;
      for (const neighborIdx of neighbors) {
        if (visited.has(neighborIdx) || startSurfaceType !== (surfaceTypes.get(neighborIdx) || 'curved')) continue;
        if (joins(currIdx, neighborIdx, startSurfaceType === 'curved')) {
          visited.add(neighborIdx);
          currentGroup.push(neighborIdx);
          stack.push(neighborIdx);
        }
      }
    }
    const avgCenter = new THREE.Vector3(), avgNormal = new THREE.Vector3();
    let totalArea = 0;
    for (const idx of currentGroup) { const f = faces[idx]; avgCenter.add(f.center); avgNormal.add(f.normal); totalArea += f.area; }
    avgCenter.divideScalar(currentGroup.length);
    avgNormal.divideScalar(currentGroup.length).normalize();
    groups.push({ normal: avgNormal, faceIndices: currentGroup, center: avgCenter, totalArea, isCurved: startSurfaceType === 'curved' });
  }
  return groups;
}

/** DÖNEN DİZİLER PAYLAŞIMLIDIR: çağıran yerinde değiştirmemeli. Önbellek anahtarı: position dizi kimliği + sürüm. */
const _faceGroupCache = new WeakMap<THREE.BufferGeometry, { arr: unknown; ver: number; faces: FaceData[]; groups: CoplanarFaceGroup[] }>();
export function getFacesAndGroups(geometry: THREE.BufferGeometry): { faces: FaceData[]; groups: CoplanarFaceGroup[] } {
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  const idx = geometry.getIndex();
  const ver = (pos?.version ?? 0) * 1e6 + (idx?.version ?? 0);
  const hit = _faceGroupCache.get(geometry);
  if (hit && hit.arr === pos?.array && hit.ver === ver) return hit;
  const faces = extractFacesFromGeometry(geometry);
  const groups = groupCoplanarFaces(faces, 10, brepInfoOf(geometry, faces.length));
  const entry = { arr: pos?.array, ver, faces, groups };
  _faceGroupCache.set(geometry, entry);
  return entry;
}

export function groupIndexOfFace(groups: CoplanarFaceGroup[], faceIndex: number | undefined): number {
  if (faceIndex === undefined) return -1;
  return groups.findIndex(g => g.faceIndices.includes(faceIndex));
}

/** Yalnız gerçekten eğri (isCurved) gruplar en yakın aynı-eksenli düz gruba çekilir; coplanar eğik gruplar olduğu gibi kalır. */
export function snapToFlatGroup(gi: number, groups: CoplanarFaceGroup[]): number {
  if (gi < 0 || gi >= groups.length) return gi;
  const group = groups[gi];
  const n = group.normal.clone().normalize();
  if (isFlatNormal(n) || !group.isCurved) return gi;
  const axLbl = dominantAxisLabel(n);
  let bestIdx = gi, bestDist = Infinity;
  groups.forEach((g, idx) => {
    const gn = g.normal.clone().normalize();
    if (isFlatNormal(gn) && dominantAxisLabel(gn) === axLbl) {
      const d = g.center.distanceTo(group.center);
      if (d < bestDist) { bestDist = d; bestIdx = idx; }
    }
  });
  return bestIdx;
}

export const flatGroupOfFace = (groups: CoplanarFaceGroup[], faceIndex: number | undefined) =>
  snapToFlatGroup(groupIndexOfFace(groups, faceIndex), groups);

/** Eğri yüz VF'sinin güncel gövde mesh'indeki yüzü: ortalama normali benzer (dot > 0.5) eğri gruplardan, üçgeni `center`a en yakın olan. */
export function matchCurvedFaceGroup(center: THREE.Vector3, normal: THREE.Vector3, faces: FaceData[], groups: CoplanarFaceGroup[]):
  { group: CoplanarFaceGroup; nearest: THREE.Vector3 } | null {
  let best: { group: CoplanarFaceGroup; nearest: THREE.Vector3 } | null = null, bestScore = Infinity;
  for (const g of groups) {
    if (!g.isCurved) continue;
    const dot = g.normal.clone().normalize().dot(normal);
    if (dot < 0.5) continue;
    let d2 = Infinity, near: THREE.Vector3 | null = null;
    for (const fi of g.faceIndices) { const f = faces[fi]; if (!f) continue; const d = f.center.distanceToSquared(center); if (d < d2) { d2 = d; near = f.center; } }
    if (!near) continue;
    const score = Math.sqrt(d2) + (1 - dot) * 200;
    if (score < bestScore) { bestScore = score; best = { group: g, nearest: near.clone() }; }
  }
  return best;
}

/* EĞRİ YÜZÜN BÖLÜNMESİ (Goker, 27 Ara 2026: "önce dikme atıp sonra bombe paneli yerleştirirken dikme o bombe yeri 2'ye bölemiyor, dikmenin içinden
   geçiyor"). Sırada ÖNCE gelen düz levha (dikme / raf / gövde paneli) eğri yüzü boydan boya kesiyorsa yüz parçalara ayrılır; eğri panel yalnız
   TIKLANAN parçaya yerleşir — düz yüzdeki "tıklanan bölmede kal" kuralının eğri yüzdeki karşılığı. Kararı motor katıda verir (kardeş kesimlerinden
   sonra çıpaya yakın parça — PanelEngine.fitRotatedPanel); buradaki ağ çözümü önizleme ve "bu parça dolu mu" sorusu içindir. Çıpa = VF.center = TIK. */
/** Düz levhanın kendi çerçevesi (gövde-yerel): kalınlık normali `n` (en büyük yüz), düzlem-içi u / v ve üç eksendeki kapsamı. */
export interface SlabFrame { n: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3; n0: number; n1: number; u0: number; u1: number; v0: number; v1: number }
const _slabFrames = new WeakMap<THREE.BufferGeometry, SlabFrame | null>();
export function slabFrameOf(p: { geometry?: THREE.BufferGeometry | null; parameters?: { curved?: unknown } | null } | null | undefined): SlabFrame | null {
  const geo = p?.geometry;
  if (!geo || p?.parameters?.curved || !geo.getAttribute('position')) return null;
  let f = _slabFrames.get(geo);
  if (f === undefined) {
    f = null;
    const n = largestFaceNormal(geo), pts = n ? uniqueMeshPoints(geo) : [];
    if (n && pts.length >= 4) {
      const { u, v } = getFacePlaneAxes(n), rn = projRange(pts, n), ru = projRange(pts, u), rv = projRange(pts, v);
      if (rn.max - rn.min > 0.5) f = { n, u, v, n0: rn.min, n1: rn.max, u0: ru.min, u1: ru.max, v0: rv.min, v1: rv.max };
    }
    _slabFrames.set(geo, f);
  }
  return f;
}
/** Levha yüzü GEÇİYOR mu: düzlem-içi kapsamında (± pay) yüzün iki yanında da — kalınlığının altında ve üstünde — noktası var. Yüzün kenarına
 *  dayanan komşu (bombenin omzundaki düz üst panel, yan panel, arkadaki panel) yüzü geçmez. */
export const SLAB_REACH = 2;
export function slabCrosses(s: SlabFrame, pts: Iterable<THREE.Vector3>, pad = s.n1 - s.n0 + SLAB_REACH): boolean {
  let below = false, above = false;
  for (const q of pts) {
    const a = q.dot(s.u), b = q.dot(s.v);
    if (a < s.u0 - pad || a > s.u1 + pad || b < s.v0 - pad || b > s.v1 + pad) continue;
    const d = q.dot(s.n);
    if (d < s.n0 - 0.5) below = true; else if (d > s.n1 + 0.5) above = true;
    if (below && above) return true;
  }
  return false;
}
/** Dışbükey çokgenin `n·p ≤ d` yanı. Kesim noktası kenarın uçları SABİT sırayla alınarak hesaplanır: komşu üçgenler ortak kenarda bit bit aynı
 *  noktayı üretir (parçaların bağlılığı köşe eşlemesiyle bulunur). */
function clipPolyBelow(poly: THREE.Vector3[], n: THREE.Vector3, d: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], da = a.dot(n) - d, db = b.dot(n) - d;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const swap = a.x > b.x || (a.x === b.x && (a.y > b.y || (a.y === b.y && a.z > b.z)));
      const p = swap ? b : a, q = swap ? a : b, dp = swap ? db : da, dq = swap ? da : db;
      out.push(p.clone().lerp(q, dp / (dp - dq)));
    }
  }
  return out;
}
/** Eğri yüzün (üçgenleri `faceIndices`) levhalarla kesildikten sonra `seed` noktasını taşıyan BAĞLI parçası: üçgen çorbası (9 sayı / üçgen).
 *  `split`: yüz birden çok parçaya ayrıldı mı. Levha, düzlem-içi kapsamından kalınlığı + 2 mm kadar taşırılır (ucu yüzeye dayanan dikme yüzeyi
 *  kıl payı aşmaz; arada kalan incecik köprü parçaları birleştirmesin). */
export function curvedFacePart(faces: FaceData[], faceIndices: number[], seed: THREE.Vector3, slabs: SlabFrame[]): { soup: Float32Array; /** parçanın dış kenarı (çizgi parçaları) */ edges: Float32Array; split: boolean } {
  let polys: THREE.Vector3[][] = [];
  for (const fi of faceIndices) { const f = faces[fi]; if (f?.vertices?.length === 3) polys.push(f.vertices); }
  const fb = new THREE.Box3();
  for (const p of polys) for (const q of p) fb.expandByPoint(q);
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3(i & 1 ? fb.max.x : fb.min.x, i & 2 ? fb.max.y : fb.min.y, i & 4 ? fb.max.z : fb.min.z));
  for (const s of slabs) {
    const pad = s.n1 - s.n0 + SLAB_REACH;
    // Kutunun altı yüzü: [normal, sınır] — içi `n·p ≤ d`.
    const planes: Array<[THREE.Vector3, number]> = [
      [s.n, s.n1], [s.n.clone().negate(), -s.n0], [s.u, s.u1 + pad], [s.u.clone().negate(), -(s.u0 - pad)], [s.v, s.v1 + pad], [s.v.clone().negate(), -(s.v0 - pad)],
    ];
    if (planes.some(([n, d]) => corners.every(c => c.dot(n) > d))) continue;   // levha yüzün kutusuna hiç girmiyor
    if (!slabCrosses(s, polys.flat(), pad)) continue;   // yalnız yüzü geçen levha keser (kenara dayanan komşu vurgudan pay almaz)
    const next: THREE.Vector3[][] = [];
    for (const poly of polys) {
      // Dışbükey çıkarma: sırayla her düzlemin DIŞINDA kalan kısım ayrılır, içeride kalan bir sonrakine geçer; sonda kalan kutunun içidir (atılır).
      let rest = poly;
      for (const [n, d] of planes) {
        if (rest.length < 3) break;
        const outside = clipPolyBelow(rest, n.clone().negate(), -d);
        if (outside.length >= 3) next.push(outside);
        rest = clipPolyBelow(rest, n, d);
      }
    }
    polys = next;
  }
  // Çokgenler → üçgen çorbası; bağlılık 0,05 mm ızgarada köşe eşlemesiyle.
  const tris: THREE.Vector3[][] = [];
  for (const p of polys) for (let i = 1; i + 1 < p.length; i++) {
    if (new THREE.Vector3().crossVectors(p[i].clone().sub(p[0]), p[i + 1].clone().sub(p[0])).lengthSq() > 1e-8) tris.push([p[0], p[i], p[i + 1]]);
  }
  const head = new Int32Array(tris.length).map((_, i) => i), ids = new Map<string, number>();
  const find = (x: number): number => { while (head[x] !== x) { head[x] = head[head[x]]; x = head[x]; } return x; };
  tris.forEach((t, i) => { for (const q of t) {
    const k = `${Math.round(q.x * 20)},${Math.round(q.y * 20)},${Math.round(q.z * 20)}`, j = ids.get(k);
    if (j === undefined) ids.set(k, i); else head[find(i)] = find(j);
  } });
  const tri = new THREE.Triangle(), cp = new THREE.Vector3(), near = new Map<number, number>();
  tris.forEach((t, i) => { tri.set(t[0], t[1], t[2]); tri.closestPointToPoint(seed, cp); const r = find(i), d = cp.distanceToSquared(seed); if (!(near.get(r)! <= d)) near.set(r, d); });
  let best = -1, bd = Infinity;
  near.forEach((d, r) => { if (d < bd) { bd = d; best = r; } });
  const keep = tris.filter((_, i) => find(i) === best), soup = new Float32Array(keep.length * 9);
  keep.forEach((t, i) => t.forEach((q, k) => q.toArray(soup, i * 9 + k * 3)));
  // Dış kenar: parçada yalnız BİR üçgenin kullandığı kenarlar.
  const key = (q: THREE.Vector3) => `${Math.round(q.x * 20)},${Math.round(q.y * 20)},${Math.round(q.z * 20)}`, once = new Map<string, [THREE.Vector3, THREE.Vector3] | null>();
  for (const t of keep) for (let k = 0; k < 3; k++) {
    const a = t[k], b = t[(k + 1) % 3], ka = key(a), kb = key(b);
    if (ka === kb) continue;
    const ek = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    once.set(ek, once.has(ek) ? null : [a, b]);
  }
  const lines: number[] = [];
  once.forEach(e => { if (e) lines.push(e[0].x, e[0].y, e[0].z, e[1].x, e[1].y, e[1].z); });
  return { soup, edges: new Float32Array(lines), split: near.size > 1 };
}
/** Noktanın yüz grubundaki en yakın noktası (eğri yüz çıpası yüzeyde kalır). */
export function closestPointOnFaces(faces: FaceData[], faceIndices: number[], p: THREE.Vector3): THREE.Vector3 | null {
  const tri = new THREE.Triangle(), cp = new THREE.Vector3();
  let best: THREE.Vector3 | null = null, bd = Infinity;
  for (const fi of faceIndices) {
    const vs = faces[fi]?.vertices; if (!vs || vs.length < 3) continue;
    tri.set(vs[0], vs[1], vs[2]); tri.closestPointToPoint(p, cp);
    const d = cp.distanceToSquared(p);
    if (d < bd) { bd = d; best = cp.clone(); }
  }
  return best;
}

export function createFaceHighlightGeometry(faces: FaceData[], faceIndices: number[]): THREE.BufferGeometry {
  const positions: number[] = [];
  for (const fi of faceIndices) faces[fi]?.vertices.forEach(v => positions.push(v.x, v.y, v.z));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function getAxisDirection(normal: THREE.Vector3): AxisDir | null {
  const tol = 0.95;
  for (const [i, l] of [[0, 'x'], [1, 'y'], [2, 'z']] as Array<[number, string]>) {
    const c = normal.getComponent(i);
    if (c > tol) return `${l}+` as AxisDir;
    if (c < -tol) return `${l}-` as AxisDir;
  }
  return null;
}

function describeFace(face: FaceData, boundingBox: THREE.Box3): FaceDescriptor {
  const size = new THREE.Vector3();
  boundingBox.getSize(size);
  const min = boundingBox.min;
  const normalizedCenter: Vec3 = [
    size.x > 0 ? (face.center.x - min.x) / size.x : 0.5,
    size.y > 0 ? (face.center.y - min.y) / size.y : 0.5,
    size.z > 0 ? (face.center.z - min.z) / size.z : 0.5,
  ];
  const axisDirection = getAxisDirection(face.normal);
  return {
    normal: vec3(face.normal),
    normalizedCenter,
    area: face.area,
    isCurved: face.isCurved || axisDirection === null,
    axisDirection,
    axisPosition: axisDirection === null ? undefined : face.center.getComponent(axisIndexOf(axisDirection)),
  };
}

export function createFaceDescriptor(face: FaceData, geometry: THREE.BufferGeometry): FaceDescriptor {
  return describeFace(face, localBboxOf(geometry)!);
}

/** Tanımlayıcıya en iyi uyan yüz: düz yüzlerde eksen + eksen konumu / düzlem-içi merkez; eğrilerde normal açısı + merkez. */
export function findFaceByDescriptor(descriptor: FaceDescriptor, faces: FaceData[], geometry: THREE.BufferGeometry): FaceData | null {
  let bestMatch: FaceData | null = null, bestScore = Infinity;
  const targetNormal = new THREE.Vector3(...descriptor.normal);
  const targetAxisDir = descriptor.axisDirection || getAxisDirection(targetNormal);
  const isFlatSurface = targetAxisDir !== null && !descriptor.isCurved;
  const bbox = localBboxOf(geometry)!;
  const skipAxis = targetAxisDir ? axisIndexOf(targetAxisDir) : -1;
  const centerDiff = (fd: FaceDescriptor, axes: number[]) =>
    Math.sqrt(axes.reduce((s, i) => s + Math.pow(fd.normalizedCenter[i] - descriptor.normalizedCenter[i], 2), 0));
  for (const face of faces) {
    const fd = describeFace(face, bbox);
    let score: number;
    if (isFlatSurface) {
      if (fd.axisDirection !== targetAxisDir) continue;
      score = descriptor.axisPosition !== undefined && fd.axisPosition !== undefined
        ? Math.abs(fd.axisPosition - descriptor.axisPosition)
        : centerDiff(fd, [0, 1, 2].filter(i => i !== skipAxis)) * 10;
    } else {
      const normalAngle = angleDeg(targetNormal, face.normal);
      if (normalAngle > 15) continue;
      score = normalAngle * 2 + centerDiff(fd, [0, 1, 2]) * 10;
    }
    if (score < bestScore) { bestScore = score; bestMatch = face; }
  }
  return bestMatch;
}

// Gövde katısı (OCC). rebuildBodySolid TEK yoldur: store, ParametersPanel ve katalog yükleme buradan geçer.

declare global {
  interface Window { __ocInstance?: any; __ocInitPromise?: Promise<any> }
}

export const initReplicad = async () => {
  if (window.__ocInstance) return window.__ocInstance;
  if (window.__ocInitPromise) return window.__ocInitPromise;
  window.__ocInitPromise = (async () => {
    const oc = await initOpenCascade();
    setOC(oc);
    window.__ocInstance = oc;
    // Kesim işçisi (ikinci OCC örneği, ~200 MB) açılışta yüklenmez: ilk kesim isteğinde başlar, boşta kalınca kapanır (CutWorker.cutWorkerReady).
    return oc;
  })().catch((error) => {
    window.__ocInitPromise = undefined;
    console.error('Failed to initialize Replicad:', error);
    throw error;
  });
  return window.__ocInitPromise;
};

export interface BoxSize { width: number; height: number; depth: number }

export const createReplicadBox = async ({ width, height, depth }: BoxSize): Promise<any> => {
  // replicad dosyanın başında durağan içe aktarılır: sık çağrılan kurucularda `await import()` her çağrıda bir görev sırası bekliyordu.
  await initReplicad();
  return draw().movePointerTo([0, 0]).lineTo([width, 0]).lineTo([width, height]).lineTo([0, height]).close().sketchOnPlane().extrude(depth);
};

/** min..max köşeli eksen-hizalı kutu katısı. */
export const createReplicadBoxAt = async (min: ArrayLike<number>, max: ArrayLike<number>): Promise<any> =>
  (await createReplicadBox({ width: max[0] - min[0], height: max[1] - min[1], depth: max[2] - min[2] })).translate(min[0], min[1], min[2]);

/** DERİN kopya (yeni TShape). replicad `clone()` yüzeyseldir (aynı TShape'i paylaşır) ve OCC boolean'ı girdilerinin köşe / kenar
 *  toleransını YERİNDE büyütebilir: teğete yakın tek bir kesişim gövde katısının toleransını 0 → 7,4 mm yapıyordu (ölçüldü); o andan sonra
 *  gövdeyle ve ondan türeyen panellerle yapılan kesimler 7 mm içindeki her şeyi "çakışık" sayıp sessizce boş dönüyordu. Uzun ömürlü katı
 *  (gövde, kardeş panel, önbellekteki katı) boolean'a bu kopyayla girer. Kopyalanamazsa katı aynen döner.
 *  Kopya birim dönüşümle (BRepBuilderAPI_Transform, Copy = true) alınır: geometri ve bütün alt şekiller yeniden kurulur, toleranslar aynen taşınır
 *  (BRepBuilderAPI_Copy ile aynı sonuç; o sınıf replicad'in OCC derlemesinde yok — CutWorker.initOpenCascade). */
export function deepCopyShape<T>(shape: T): T {
  const oc = window.__ocInstance, w = (shape as any)?.wrapped;
  if (!oc || !w) return shape;
  let cp: any = null, unit: any = null;
  try {
    unit = new oc.gp_Trsf_1();
    cp = new oc.BRepBuilderAPI_Transform_2(w, unit, true);
    const out = cast(cp.Shape()) as any;
    return out?.wrapped && out.constructor === (shape as any).constructor ? out : shape;
  } catch { return shape; }
  finally {
    try { cp?.delete(); } catch { /* sarmalayıcı zaten bırakılmış */ }
    try { unit?.delete(); } catch { /* bırakılmış */ }
  }
}
/** Katının en büyük toleransı (mm): bütün köşe, kenar ve yüzlerinin toleranslarının en büyüğü (ShapeAnalysis_ShapeTolerance'ın "en büyük" kipiyle
 *  aynı değer; o sınıf replicad'in OCC derlemesinde yok — CutWorker.initOpenCascade). Okunamazsa 0. */
export function shapeMaxTolerance(shape: unknown): number {
  const oc = window.__ocInstance, w = (shape as any)?.wrapped;
  if (!oc || !w) return 0;
  const E = oc.TopAbs_ShapeEnum;
  let tol = 0;
  const scan = (kind: unknown, read: (s: any) => number) => {
    const it = new oc.TopExp_Explorer_2(w, kind, E.TopAbs_SHAPE);
    try { for (; it.More(); it.Next()) { const t = read(it.Current()); if (t > tol) tol = t; } } finally { it.delete(); }
  };
  try {
    scan(E.TopAbs_VERTEX, x => oc.BRep_Tool.Tolerance_3(oc.TopoDS.Vertex_1(x)));
    scan(E.TopAbs_EDGE, x => oc.BRep_Tool.Tolerance_2(oc.TopoDS.Edge_1(x)));
    scan(E.TopAbs_FACE, x => oc.BRep_Tool.Tolerance_1(oc.TopoDS.Face_1(x)));
  } catch { /* okunamayan alt şekil: o ana dek bulunan değer */ }
  return tol;
}
/** Çok araçlı tek boolean: base − (tüm araçlar) tek BRepAlgoAPI_Cut (SetTools). 16 delikte ardışık cut 958 ms → 119 ms.
 *  Glue (commonFace) kesimi atlıyor → kullanılmaz. `simplify` = eş-düzlem yüzleri birleştir. 3B katı değilse fırlatır. */
export async function cutWithTools(base: any, tools: any[], simplify = false, /** OCC bulanık toleransı (mm): eş-yüzeyli çiftte sağlam kesim. */ fuzzy = 0): Promise<any> {
  if (!tools.length) return base;
  return cutShape(await initReplicad(), base, tools, simplify, fuzzy);
}

/* KATI PARMAK İZİ — pahalı boolean sonuçlarının SAKLAMA ANAHTARI. Hacim + ağırlık merkezi + atalet (hacim integrali) + kenarların
   toplam boyu ve merkezi + köşe konumlarının toplamı + köşe / yüz sayıları; hepsi gövde çerçevesinde, konuma duyarlı. Aynı izli iki katı
   aynı katıdır kabul edilir: üretim her rebuild'de (ve her geçişte) aynı panelleri aynı gövdeyle / aynı kardeşlerle yeniden kesiyordu —
   girdi değişmediyse sonuç da değişmez. İz ≈ 1–2 ms (yüzey alanı integrali 10–30 ms tuttuğu için alınmaz), kesim 40–400 ms.
   Okunamazsa null (çağıran saklamadan hesaplar).
   ATALET, orijinden geçen ALTI eksene göre momentle okunur (X · Y · Z · XY · XZ · YZ köşegenleri = atalet matrisinin altı bileşeni).
   Eskiden `MatrixOfInertia` okunuyordu: küçük OCC derlemesinde (CutWorker › initOpenCascade) `gp_Mat` bağlı değil → çağrı fırlatıyor, iz hep
   null dönüyor, BÜTÜN sonuç depoları (gövde kesişimi, kardeş kesimi, çizim cebi) sessizce boşa çalışıyordu: her üretim her boolean'ı yeniden
   yapıyordu (27 Ara 2026). İz okunamazsa artık bir kez uyarı yazılır. */
interface OcPnt { X(): number; Y(): number; Z(): number; delete(): void }
interface OcGProps { Mass(): number; CentreOfMass(): OcPnt; MomentOfInertia(axis: unknown): number; delete(): void }
interface OcExplorer { More(): boolean; Next(): void; Current(): unknown; delete(): void }
let _fpAxes: { oc: unknown; axes: unknown[] } | null = null, _fpWarned = false;
/** Atalet eksenleri (çekirdek başına bir kez kurulur). */
type OcDel = { delete(): void };
interface OcAxes { gp_Pnt_3: new (x: number, y: number, z: number) => OcDel; gp_Dir_4: new (x: number, y: number, z: number) => OcDel; gp_Ax1_2: new (p: OcDel, d: OcDel) => OcDel }
function fingerprintAxes(oc: OcAxes): unknown[] {
  if (_fpAxes && _fpAxes.oc === oc) return _fpAxes.axes;
  const o = new oc.gp_Pnt_3(0, 0, 0), k = Math.SQRT1_2;
  const axes = ([[1, 0, 0], [0, 1, 0], [0, 0, 1], [k, k, 0], [k, 0, k], [0, k, k]] as const).map(([x, y, z]) => { const d = new oc.gp_Dir_4(x, y, z), a = new oc.gp_Ax1_2(o, d); d.delete(); return a; });
  o.delete();
  _fpAxes = { oc, axes };
  return axes;
}
export function solidFingerprint(shape: unknown): string | null {
  const oc = window.__ocInstance, w = (shape as { wrapped?: unknown } | null)?.wrapped;
  if (!oc || !w) return null;
  let vp: OcGProps | null = null, lp: OcGProps | null = null, ex: OcExplorer | null = null;
  try {
    const gv: OcGProps = new oc.GProp_GProps_1(), gl: OcGProps = new oc.GProp_GProps_1();
    vp = gv; lp = gl;
    oc.BRepGProp.VolumeProperties_1(w, gv, false, false, false);
    oc.BRepGProp.LinearProperties(w, gl, false, false);
    const c = gv.CentreOfMass(), lc = gl.CentreOfMass();
    const r = (x: number, k: number) => Math.round(x * k).toString(36);
    // Atalet hacim × uzunluk² ölçeğindedir: göreli yuvarlama (11 anlamlı basamak), ötekiler mutlak.
    const rel = (x: number) => Number(x.toPrecision(11)).toString(36);
    const inertia = fingerprintAxes(oc).map(a => { const v = gv.MomentOfInertia(a); if (!Number.isFinite(v)) throw new Error('inertia'); return rel(v); });
    let nv = 0, sx = 0, sy = 0, sz = 0, faces = 0;
    const it: OcExplorer = new oc.TopExp_Explorer_2(w, oc.TopAbs_ShapeEnum.TopAbs_VERTEX, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
    ex = it;
    for (; it.More(); it.Next()) { const p = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex_1(it.Current())); sx += p.X(); sy += p.Y(); sz += p.Z(); nv++; p.delete(); }
    for (const f of iterTopo(w as Parameters<typeof iterTopo>[0], 'face')) faces += f ? 1 : 0;
    const out = [r(gv.Mass(), 1e3), r(c.X(), 1e4), r(c.Y(), 1e4), r(c.Z(), 1e4), ...inertia,
      r(gl.Mass(), 1e3), r(lc.X(), 1e3), r(lc.Y(), 1e3), r(lc.Z(), 1e3), nv, r(sx, 1e2), r(sy, 1e2), r(sz, 1e2), faces].join('_');
    try { c.delete(); lc.delete(); } catch { /* bırakılmış */ }
    return out;
  } catch (e) {
    if (!_fpWarned) { _fpWarned = true; console.warn('[YAGO][MOTOR] katı parmak izi okunamadı — sonuç depoları kapalı, her üretim baştan hesaplar:', e); }
    return null;
  }
  finally { try { vp?.delete(); lp?.delete(); ex?.delete(); } catch { /* bırakılmış */ } }
}
/** Parmak iziyle anahtarlanan küçük sonuç deposu (en eski düşer). */
export class SolidMemo<V> {
  private m = new Map<string, V>();
  constructor(private max: number) {}
  get(k: string | null): V | undefined { if (k === null) return undefined; const v = this.m.get(k); if (v !== undefined) { this.m.delete(k); this.m.set(k, v); } return v; }
  set(k: string | null, v: V): void { if (k === null) return; this.m.delete(k); this.m.set(k, v); if (this.m.size > this.max) this.m.delete(this.m.keys().next().value as string); }
  clear(): void { this.m.clear(); }
}
export async function overlapVolumeByCut(a: any, b: any): Promise<number> {
  try {
    const { measureVolume } = await import('replicad');
    const v0 = measureVolume(a);
    const rest = a.clone().cut(b.clone());
    let v1 = 0; try { v1 = measureVolume(rest); } catch { v1 = 0; }
    const dv = v0 - v1;
    return Number.isFinite(dv) && dv > 0 ? dv : 0;
  } catch { return 0; }
}

// ── ÇİZİM ADIMLARI ──
// Adım (`SketchFeature`) yüz yönü + çapa + bağıl 2B nesneler. Yüz çerçevesi her üretimde kesilmemiş mesh'ten okunur → ölçü değişince
// çizim çapasına göre yer korur. Panelde son geçişte katıya uygulanır; ayak izi / damga / sıralama `ungroovedGeometry` okur.
export interface SketchFrame { o: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3; n: THREE.Vector3; w: number; h: number; through: number }
/** Yüz çerçevesi: mesh'in n yönündeki en dış düzlemi (inset içeride), orijin o düzlemdeki köşelerin sol-alt köşesi.
 *  q: adımdan sonra eklenen dönüşler (n, u dönüş öncesi). through = karşı yüze mesafe. */
export function sketchFrameOf(mesh: THREE.BufferGeometry | undefined | null, n3: Vec3, u3: Vec3, inset = 0, q?: THREE.Quaternion | null): SketchFrame | null {
  const pos = mesh?.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos || !pos.count) return null;
  const n = toVector3(n3).normalize(), u = toVector3(u3);
  if (q) { n.applyQuaternion(q); u.applyQuaternion(q); }
  u.addScaledVector(n, -u.dot(n));
  if (u.lengthSq() < 1e-9) return null;
  u.normalize();
  const v = new THREE.Vector3().crossVectors(n, u), p = new THREE.Vector3();
  let dMax = -Infinity, dMin = Infinity;
  for (let i = 0; i < pos.count; i++) { const d = p.fromBufferAttribute(pos, i).dot(n); if (d > dMax) dMax = d; if (d < dMin) dMin = d; }
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    if (dMax - p.dot(n) > 0.3) continue;
    const pu = p.dot(u), pv = p.dot(v);
    if (pu < u0) u0 = pu; if (pu > u1) u1 = pu; if (pv < v0) v0 = pv; if (pv > v1) v1 = pv;
  }
  if (!isFinite(u0)) return null;
  const d = dMax - Math.max(0, inset);
  return { o: n.clone().multiplyScalar(d).addScaledVector(u, u0).addScaledVector(v, v0), u, v, n, w: u1 - u0, h: v1 - v0, through: d - dMin };
}
/** Adımın nesneleri yüz koordinatında (orijin = yüzün alt-sol köşesi): uzama ölçeği + çapa ötelemesi uygulanmış. */
export function placeSketchShapes(f: SketchFeature, w: number, h: number, vars: Record<string, number> = {}): Shape2[] {
  // Parametric kip: her kontrol noktası kendi bağıyla (kenar / oran / formül) çözülür, sonra kenar ölçüleri uygulanır; çözülemezse fırlatır.
  if (f.mode === 'points' && f.pts) {
    // Gövdeyi süren profil (fit): yüz = profilin dış kutusu → nokta bağları özdeşliktir, saklı nesneler doğrudan kullanılır (bağ yuvarlaması girmez).
    const asStored = !!f.fit && Math.abs(w - f.baseSize[0]) < 0.011 && Math.abs(h - f.baseSize[1]) < 0.011;
    const base = asStored ? f.shapes : resolveParam(f.shapes, f.pts, f.radii, w, h, vars);
    if (!hasDims(f.dims)) return base;
    const r = solveDimsX(base, f.dims, f.pin, vars, undefined, f.angs);
    if (r.crossed) throw new Error('The outline crosses itself with these dimension values');   // adım uygulanmaz, Assembly'de "!" olur
    return r.shapes;
  }
  const sx = f.stretch[0] && f.baseSize[0] > 1e-6 ? w / f.baseSize[0] : 1, sy = f.stretch[1] && f.baseSize[1] > 1e-6 ? h / f.baseSize[1] : 1;
  const at = { x: f.anchor[0] * w, y: f.anchor[1] * h };
  return f.shapes.map(s => moveShape(scaleShapeXY(s, sx, sy), at));
}
/** Düzenlenen adım üretimde atlanır (çizim oturumu boyunca katı o adım olmadan görünür). */
let _sketchSuppressed: string | null = null;
export const setSketchSuppressed = (id: string | null) => { _sketchSuppressed = id; };
export const liveSketchFeatures = (shape: { parameters?: any } | undefined | null): SketchFeature[] =>
  ((shape?.parameters?.sketchFeatures ?? []) as SketchFeature[]).filter(f => f && f.id !== _sketchSuppressed);
/** Önbellek anahtarı: adımların üretimi etkileyen tüm alanları. */
export const sketchFeaturesKey = (feats: SketchFeature[]) =>
  JSON.stringify(feats.map(f => [f.id, f.op, f.depth, f.n, f.u, f.inset, f.anchor, f.stretch, f.baseSize, f.shapes, f.mode, f.pts, f.radii, f.dims, f.pin, f.fit, f.angs]));
/** Çizim formül değişkenleri — Parameters panelindeki adlarla aynı: W / H / D gövde ölçüleri + gövdenin özel parametreleri (aynı adda
 *  özel parametre gövde ölçüsünü örter, Parameters panelinin kuralı). Panelde üst gövdeninkiler. BW / BH / BD eski adımlar için gizli eş ad. */
export const SKETCH_HIDDEN_VARS = ['BW', 'BH', 'BD'];
export function sketchVarsOf(bodyParams: any, size?: { width: number; height: number; depth: number }): Record<string, number> {
  const W = size?.width ?? bodyParams?.width ?? 0, H = size?.height ?? bodyParams?.height ?? 0, D = size?.depth ?? bodyParams?.depth ?? 0;
  const out: Record<string, number> = { W, H, D, BW: W, BH: H, BD: D };
  for (const p of (bodyParams?.customParameters ?? []) as { name?: string; result?: number }[]) {
    if (p?.name && typeof p.result === 'number' && Number.isFinite(p.result)) out[p.name] = p.result;
  }
  return out;
}

/** Profil gövdeyi sürer: `fit` işaretli ölçülü adımda (tam dış yüze Shape) profil O ANKİ parametrelerle çözülür; gövdenin o yüzdeki iki
 *  ölçüsü (axes: 0 = W, 1 = H, 2 = D → size) profilin dış kutusu olur, adım yeni kutuya göre yeniden tabanlanır (saklı nesneler = çözülmüş
 *  hâl, dış kutu orijinde).
 *  shift: gövde-yerel öteleme — sabit nokta dünyada yerinde kalsın diye gövde bu kadar kayar. Adım yoksa / çözülemezse null
 *  (çözülemeyen ölçü üretimde `sketchErrors`a düşer, gövde olduğu gibi kalır). */
export function fitDrivenBody(parameters: any): { axes: [number, number]; size: [number, number]; shift: Vec3; features: SketchFeature[]; changed: boolean } | null {
  const feats = (parameters?.sketchFeatures ?? []) as SketchFeature[];
  const f = feats.find(x => x?.fit && x.op === 'shape' && x.mode === 'points' && !!x.pts && hasDims(x.dims));
  const dims = [Number(parameters?.width), Number(parameters?.height), Number(parameters?.depth)];
  if (!f || dims.some(d => !Number.isFinite(d))) return null;
  const n = toVector3(f.n).normalize(), u = toVector3(f.u).normalize(), v = new THREE.Vector3().crossVectors(n, u);
  const axisOf = (q: THREE.Vector3) => { const a = [Math.abs(q.x), Math.abs(q.y), Math.abs(q.z)], i = a.indexOf(Math.max(...a)); return a[i] > 0.9999 ? { i, s: Math.sign(q.getComponent(i)) } : null; };
  const U = axisOf(u), V = axisOf(v);
  if (!U || !V || U.i === V.i) return null;
  const [w0, h0] = f.baseSize, size3 = [...dims];
  const lo = (q: number) => Math.floor(q * 100 + 1e-6) / 100, up = (q: number) => Math.ceil(q * 100 - 1e-6) / 100;
  let solved: Shape2[] = f.shapes, angs: typeof f.angs | null = null, vars: Record<string, number> = {}, ox = 0, oy = 0, w = w0, h = h0;
  // W / H / D = gövde ölçüsü, gövde ölçüsü de profilden gelir: ifade o adı kullanıyorsa önce verilen değerle (Parameters'a yazılan) çözülür;
  // profil kutudan taşıyorsa kutu (ve o ad) büyür, profil yeni değerle yeniden çözülür — durulana kadar (en çok 4 geçiş).
  for (let pass = 0; pass < 4; pass++) {
    vars = sketchVarsOf(parameters, { width: size3[0], height: size3[1], depth: size3[2] });
    try {
      const r = solveDimsX(f.shapes, f.dims, f.pin, vars, undefined, f.angs);
      if (r.crossed) return null;   // kendini kesen çevre: gövde olduğu gibi kalır, adım üretimde hata verir
      solved = r.shapes; angs = r.angs as typeof f.angs | null;
    } catch { return null; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of solved) for (const p of tessellate(s, Math.PI / 720)) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    // 0,01 mm dışa yuvarlanır (yay tepesi kutu yüzüyle kesilmesin) — DraftView.fitBodyToProfile ile aynı kural.
    ox = lo(x0); oy = lo(y0); w = up(x1 - ox); h = up(y1 - oy);
    if (!(w > 1) || !(h > 1)) return null;
    if (Math.abs(size3[U.i] - w) < 1e-9 && Math.abs(size3[V.i] - h) < 1e-9) break;
    size3[U.i] = w; size3[V.i] = h;
  }
  const shift: Vec3 = [0, 0, 0];
  shift[U.i] = U.s > 0 ? ox : w0 - (ox + w);
  shift[V.i] += V.s > 0 ? oy : h0 - (oy + h);
  const moved = solved.some((s, i) => s !== f.shapes[i]) || Math.abs(ox) > 1e-9 || Math.abs(oy) > 1e-9 || JSON.stringify(angs ?? null) !== JSON.stringify(f.angs ?? null);
  const changed = moved || Math.abs(w - dims[U.i]) > 1e-9 || Math.abs(h - dims[V.i]) > 1e-9 || Math.abs(w - w0) > 1e-9 || Math.abs(h - h0) > 1e-9;
  const shapes = moved ? solved.map(s => moveShape(s, { x: -ox, y: -oy })) : f.shapes;
  const next: SketchFeature = !changed ? f : {
    ...f, shapes, baseSize: [w, h], angs: angs ?? undefined,
    pts: shapes.map((s, i) => bindsOf(s, prefsOf(f.pts![i]), w, h, ['A', 'A'], vars)),
    // Referans çizgiler çizimle birlikte kayar (kutunun yeni sol-alt köşesine göre).
    ...(f.guides?.length ? { guides: f.guides.map(s => moveShape(s, { x: -ox, y: -oy })), gpts: undefined } : {}),
  };
  if (!next.angs) delete next.angs;
  return { axes: [U.i, V.i], size: [w, h], shift, features: feats.map(x => (x === f ? next : x)), changed };
}

/** Adımın kesici katısı: kapalı döngüler yüz düzleminin 1 mm DIŞINDAN içeri doğru prizmalanır; iç içe döngülerde tek sıra ada / deliktir. */
async function sketchToolOf(f: SketchFeature, fr: SketchFrame, vars: Record<string, number>): Promise<any | null> {
  await initReplicad();
  const { loops } = profileLoops(placeSketchShapes(f, fr.w, fr.h, vars));
  if (!loops.length) return null;
  const LIFT = 1;
  const through = f.op === 'shape' || f.depth == null || !(f.depth > 0);
  const len = (through ? fr.through + 1 : Math.min(f.depth as number, fr.through + 1)) + LIFT;
  const plane = new Plane(vec3(fr.o.clone().addScaledVector(fr.n, LIFT)), vec3(fr.u), vec3(fr.n));
  let tool: any = null;
  for (const l of loops) {
    let pen: any = draw([l.start.x, l.start.y]);
    l.segs.forEach((s, i) => {
      if (s.mid) pen = pen.threePointsArcTo([s.to.x, s.to.y], [s.mid.x, s.mid.y]);
      else if (s.bez) pen = pen.bezierCurveTo([s.to.x, s.to.y], [[s.bez[0].x, s.bez[0].y], [s.bez[1].x, s.bez[1].y]]);   // elips yayı (gerçek eğri)
      else if (i < l.segs.length - 1) pen = pen.lineTo([s.to.x, s.to.y]);   // son doğruyu close() çizer (aynı noktaya lineTo OCC'de fırlatır)
    });
    const prism = pen.close().sketchOnPlane(plane).extrude(-len);
    tool = !tool ? prism : l.depth % 2 === 0 ? tool.fuse(prism) : tool.cut(prism);
  }
  return tool;
}
/** Adımları sırayla uygular (cut çıkar, shape içini bırakır); çerçeve her adımda kesilmemiş mesh'ten. Uygulanamayan adım `errors`a yazılır. */
export async function applySketchFeatures(solid: any, mesh: THREE.BufferGeometry, feats: SketchFeature[], q?: THREE.Quaternion | null,
  vars: Record<string, number> = {}):
  Promise<{ shape: any; applied: number; errors: Record<string, string> }> {
  let shape = solid, applied = 0;
  const errors: Record<string, string> = {};
  for (const f of feats) {
    try {
      const fr = sketchFrameOf(mesh, f.n, f.u, f.inset, q);
      if (!fr) throw new Error('Face not found');
      const tool = await sketchToolOf(f, fr, vars);
      if (!tool) throw new Error('No closed profile');
      const next = f.op === 'shape' ? shape.intersect(tool) : shape.cut(tool);
      if (!next?.wrapped || typeof next.cut !== 'function') throw new Error('Result is not a solid');
      const b = next.boundingBox.bounds as [number[], number[]];
      if (![...b[0], ...b[1]].every(Number.isFinite) || b[1].some((x, i) => x - b[0][i] < 1e-6)) throw new Error(f.op === 'shape' ? 'Profile does not overlap the face' : 'Nothing left after the cut');
      shape = next; applied++;
    } catch (err) {
      // OCC istisnaları sayı (WASM işaretçisi) olarak gelir → okunur bir nedene çevrilir.
      const raw = errMsg(err);
      errors[f.id] = /^\d+$/.test(raw) ? (f.op === 'shape' ? 'Profile does not overlap the face' : 'Profile could not be cut (check for self-intersections)') : raw;
      console.error('[YAGO][ÇİZİM] adım uygulanamadı:', f.name, raw);
    }
  }
  return { shape, applied, errors };
}

/** Boş/bozuk OCC katısında bounds erişimi fırlatır → çağıranın catch'ine düşer (sonuç yazılmaz). */
export function assertBounds(shape: any): void {
  shape.boundingBox.bounds.forEach((v: number[]) => v.forEach(n => n.toFixed(0)));
}

export const convertReplicadToThreeGeometry = (shape: any): THREE.BufferGeometry => {
  try {
    // Mesh + B-Rep yüz eşlemesi çekirdekte (kesim işçisi aynı kodla düz veri üretir, burada yalnız three geometrisine çevrilir).
    return geometryFromMeshData(meshDataOf(window.__ocInstance, shape));
  } catch (error) {
    console.error('convertReplicadToThreeGeometry failed:', error);
    throw error;
  }
};

export const createPanelFromVirtualFace = async (
  vertices: Vec3[], normal: Vec3, panelThickness: number, planeExpand = 0
): Promise<any> => {
  await initReplicad();
  const n = new THREE.Vector3(...normal).normalize();

  // up: normale en dik dünya ekseni (en küçük |bileşen|); baskın bileşen seçimi 45°'de dejenere cross üretir.
  const anx = Math.abs(n.x), any_ = Math.abs(n.y), anz = Math.abs(n.z);
  const up = anx <= any_ && anx <= anz ? new THREE.Vector3(1, 0, 0)
    : any_ <= anx && any_ <= anz ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  const uAxis = new THREE.Vector3().crossVectors(n, up).normalize();
  const vAxis = new THREE.Vector3().crossVectors(n, uAxis).normalize();

  const v3s = vertices.map(toVector3);
  const center = new THREE.Vector3();
  v3s.forEach(v => center.add(v));
  center.divideScalar(v3s.length);
  let projected: [number, number][] = v3s.map(v => {
    const d = new THREE.Vector3().subVectors(v, center);
    return [d.dot(uAxis), d.dot(vAxis)];
  });

  // Dönmüş panelde slab kübü aşacak kadar büyütülür, gövde kesişimi kırpar. Yalnız sınır dikdörtgeni büyür (köşe itmek konkav VF'yi katlar).
  if (planeExpand > 0) {
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [pu, pv] of projected) { minU = Math.min(minU, pu); maxU = Math.max(maxU, pu); minV = Math.min(minV, pv); maxV = Math.max(maxV, pv); }
    minU -= planeExpand; maxU += planeExpand; minV -= planeExpand; maxV += planeExpand;
    projected = [[minU, minV], [maxU, minV], [maxU, maxV], [minU, maxV]];
  }

  // Sutherland-Hodgman aynı noktayı üretebilir; draw().lineTo(aynı nokta) OCC'de WASM exception atar → ardışık çiftler ayıklanır.
  const DUP_TOL = 1e-4;
  const cleaned: [number, number][] = [];
  for (const p of projected) {
    const prev = cleaned[cleaned.length - 1];
    if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < DUP_TOL) continue;
    cleaned.push(p);
  }
  while (cleaned.length >= 2) {
    const f = cleaned[0], l = cleaned[cleaned.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) < DUP_TOL) cleaned.pop(); else break;
  }
  if (cleaned.length < 3) return null;   // dejenere çokgen → panel atlanır
  projected = cleaned;

  // CCW garantisi — replicad CW çokgeni delik sayar. SIFIR-ALAN KAPISI: kıymık elenir.
  let signedArea = 0;
  for (let i = 0; i < projected.length; i++) {
    const j = (i + 1) % projected.length;
    signedArea += projected[i][0] * projected[j][1] - projected[j][0] * projected[i][1];
  }
  if (Math.abs(signedArea) / 2 < 1e-3) return null;
  if (signedArea < 0) projected = projected.slice().reverse();

  let sketch = draw().movePointerTo(projected[0]);
  for (let i = 1; i < projected.length; i++) sketch = sketch.lineTo(projected[i]);
  const plane = new Plane(vec3(center), vec3(uAxis), vec3(n));
  return sketch.close().sketchOnPlane(plane).extrude(-panelThickness);
};

/** Yarım-uzay kesici: düzlemde 2H×2H levha, `keepN`in tersine H kalınlaşır → keepN tarafı kalır. */
export const halfSpaceSlab = (center: THREE.Vector3, planeN: THREE.Vector3, keepN: THREE.Vector3, H: number) =>
  createPanelFromVirtualFace(hugeRectOnPlane(center, planeN, H), vec3(keepN), H, 0);

export function evaluateExpression(expression: string, context: Record<string, number>, fallback = 0): number {
  try {
    let expr = expression.trim();
    Object.entries(context).forEach(([key, value]) => { expr = expr.replace(new RegExp(`\\b${key}\\b`, 'g'), value.toString()); });
    const result = Function(`"use strict"; return (${expr.replace(/[^0-9+\-*/().\s]/g, '')})`)();
    return isNaN(result) ? fallback : result;
  } catch { return fallback; }
}

// ── GÖVDE PARAMETRELERİ (tip · sınır · seçenek) ──
/* Goker, 22 Ara 2026: "parametrenin bir tipi olsun — serbest, max-min, açılır liste ve sabit; bu tip modülün parametresi olarak da kaydolsun."
   W / H / D'nin kuralı `parameters.paramRules`ta, özel parametrenin kuralı kendi kaydında (`rule`) durur; kataloğa modülle birlikte yazılır.
   Kural TEK yerde uygulanır (applyShapeChanges): Parameters sayfası, katalog önizlemesi ve yerleştirme aynı sonucu verir. */
export type ParamType = 'free' | 'range' | 'list' | 'fixed';
export interface ParamRule { type: ParamType; min?: number; max?: number; /** açılır listenin değerleri (küçükten büyüğe) */ options?: number[]; /** W / H / D açıklaması (özel parametreninki kendi `description`ı) */ desc?: string }
export interface CustomParameter { id: string; name: string; expression: string; result: number; description: string; rule?: ParamRule }
export type DimKey = 'W' | 'H' | 'D';
export const DIM_KEYS: DimKey[] = ['W', 'H', 'D'];
export const DIM_FIELD: Record<DimKey, 'width' | 'height' | 'depth'> = { W: 'width', H: 'height', D: 'depth' };
export const DIM_DESC: Record<DimKey, string> = { W: 'Width', H: 'Height', D: 'Depth' };
export const FREE_RULE: ParamRule = { type: 'free' };
/** Arayüzde (Parameters · katalog kaydı · katalog kartı) tek satır parametre. `key`: W / H / D ya da özel parametrenin kimliği. */
export interface ModParam { key: string; name: string; desc: string; expr: string; value: number; rule: ParamRule }
export const isDimKey = (k: string): k is DimKey => k === 'W' || k === 'H' || k === 'D';
/** Değeri kurala uydurur: max-min → sınıra çekilir · liste → en yakın seçenek · serbest / sabit → olduğu gibi. */
export function ruleValue(rule: ParamRule | undefined, v: number): number {
  if (rule?.type === 'range') return Math.max(rule.min ?? -Infinity, Math.min(rule.max ?? Infinity, v));
  if (rule?.type === 'list' && rule.options?.length) return rule.options.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
  return v;
}
/** Özel parametreler sırayla hesaplanır (bir parametre W / H / D'yi ve öncekileri kullanabilir); sonuç kendi kuralına uyar. */
export function solveCustomParams(list: CustomParameter[], dims: Record<DimKey, number>): CustomParameter[] {
  const ctx: Record<string, number> = { ...dims };
  return list.map(q => { const result = ruleValue(q.rule, evaluateExpression(q.expression, ctx)); if (q.name) ctx[q.name] = result; return q.result === result ? q : { ...q, result }; });
}
export const customParamsOf = (p: Record<string, unknown> | undefined | null): CustomParameter[] => (Array.isArray(p?.customParameters) ? p!.customParameters as CustomParameter[] : []);
export const dimRulesOf = (p: Record<string, unknown> | undefined | null): Partial<Record<DimKey, ParamRule>> => (p?.paramRules as Partial<Record<DimKey, ParamRule>> | undefined) ?? {};
/** "12,5" → "12.5" (ondalık virgül); ifadeye dokunmaz. */
export const plainNum = (t: string): string => (/^\s*-?\d+,\d+\s*$/.test(t) ? t.replace(',', '.').trim() : t.trim());
/** Gövdenin bütün parametreleri: W · H · D, sonra özel parametreler. */
export function bodyParamList(p: Record<string, unknown> | undefined | null): ModParam[] {
  const rules = dimRulesOf(p);
  return [
    ...DIM_KEYS.map(k => { const v = Number(p?.[DIM_FIELD[k]]) || 0; return { key: k, name: k, desc: rules[k]?.desc || DIM_DESC[k], expr: String(v), value: v, rule: rules[k] ?? FREE_RULE }; }),
    ...customParamsOf(p).map(q => ({ key: q.id, name: q.name, desc: q.description ?? '', expr: q.expression, value: q.result, rule: q.rule ?? FREE_RULE })),
  ];
}
/** Gövdeye parametre değişikliği uygular (kurallar applyShapeChanges'te) ve panelleri yeniden üretir. */
export async function applyBodyParams(id: string, p: { W?: number; H?: number; D?: number; rot?: Vec3; custom?: CustomParameter[] }): Promise<void> {
  const cur = shapeById(id);
  if (!cur) return;
  const cp = cur.parameters ?? {}, r = p.rot ?? ([0, 1, 2].map(i => (cur.rotation?.[i] || 0) * (180 / Math.PI)) as Vec3);
  await applyShapeChanges({
    selectedShape: { ...cur, position: [...cur.position] as Vec3 }, width: p.W ?? cp.width ?? 0, height: p.H ?? cp.height ?? 0, depth: p.D ?? cp.depth ?? 0,
    rotX: r[0], rotY: r[1], rotZ: r[2], customParameters: p.custom ?? cp.customParameters ?? [], updateShape: useAppStore.getState().updateShape,
  });
  await requestRebuild(id);
}
/** Parametrenin kuralını / açıklamasını / adını / ifadesini değiştirir. O anki değer yeni kurala uymuyorsa gövde uyan değere geçer. */
export async function setBodyParam(id: string, key: string, patch: { rule?: ParamRule; desc?: string; name?: string; expr?: string }): Promise<void> {
  const cur = shapeById(id);
  if (!cur) return;
  const P = cur.parameters ?? {}, dims: Record<DimKey, number> = { W: P.width || 0, H: P.height || 0, D: P.depth || 0 };
  const write = (x: Record<string, unknown>) => useAppStore.getState().updateShape(id, { parameters: { ...P, ...x } });
  if (isDimKey(key)) {
    const old = dimRulesOf(P)[key], desc = patch.desc !== undefined ? patch.desc.trim() : old?.desc;
    const rule: ParamRule = { ...(patch.rule ?? old ?? FREE_RULE) };
    if (desc && desc !== DIM_DESC[key]) rule.desc = desc; else delete rule.desc;
    write({ paramRules: { ...dimRulesOf(P), [key]: rule } });
    const want = patch.expr !== undefined ? parseFloat(patch.expr.replace(',', '.')) : dims[key];
    if (Number.isFinite(want) && want > 0 && Math.abs(ruleValue(rule, want) - dims[key]) > 1e-9) await applyBodyParams(id, { [key]: want });
    return;
  }
  const was = customParamsOf(P), next = solveCustomParams(was.map(q => (q.id !== key ? q : {
    ...q, ...(patch.rule ? { rule: patch.rule } : {}), ...(patch.desc !== undefined ? { description: patch.desc } : {}),
    ...(patch.name?.trim() ? { name: patch.name.trim() } : {}), ...(patch.expr !== undefined ? { expression: plainNum(patch.expr) } : {}),
  })), dims);
  // Yalnız açıklama / tip değiştiyse üretim yok; ad, ifade ya da sonuç değişince gövde uygulanır (çizim adımları onları okur).
  if (next.some((q, i) => q.name !== was[i].name || q.result !== was[i].result || q.expression !== was[i].expression)) await applyBodyParams(id, { custom: next });
  else write({ customParameters: next });
}
export function addBodyParam(id: string): void {
  const cur = shapeById(id), list = customParamsOf(cur?.parameters);
  if (!cur) return;
  let n = list.length + 1; while (list.some(q => q.name === `P${n}`)) n++;
  useAppStore.getState().updateShape(id, { parameters: { ...cur.parameters, customParameters: [...list, { id: `param-${Date.now()}`, name: `P${n}`, expression: '0', result: 0, description: '' }] } });
}
export function removeBodyParam(id: string, key: string): void {
  const P = shapeById(id)?.parameters;
  if (P) useAppStore.getState().updateShape(id, { parameters: { ...P, customParameters: solveCustomParams(customParamsOf(P).filter(q => q.id !== key), { W: P.width || 0, H: P.height || 0, D: P.depth || 0 }) } });
}

export interface RebuiltBody {
  replicadShape: any; geometry: THREE.BufferGeometry;
  /** Çizim adımı olan gövdede: adımlar uygulanmadan ÖNCEKİ mesh (yüz çerçevesinin okunduğu) ve uygulanamayan adımlar. */
  sketchBase?: THREE.BufferGeometry; sketchErrors?: Record<string, string>;
}

/* ───────── KERTİK (kolon / kiriş) — gövdedeki kayıt ve etkin boşluk ─────────
   Mekândaki kolon / kiriş dolabın içine giriyorsa gövde katısından o hacim (+ boşluk payı) çıkarılır (NotchService eşitler, panelleri örer).
   Kayıt gövdenin parametresidir (`parameters.notch`): `voids` = engelin gövde-yerel HAM kutusu (pay eklenmemiş), `opts` = engel başına seçimler
   (engel uzaklaşıp geri gelince de korunur). Etkin boşluk her okumada ham kutudan hesaplanır → pay / gövde ölçüsü değişince aynı kayıt yeter. */
export type NotchSrc = 'col' | 'beam';
/** Boşluğun yüzü: eksen + yön (boşluktan DIŞARI). Gövdenin o yüzdeki dış normali bunun tersidir. */
export type NotchFaceKey = 'x-' | 'x+' | 'y-' | 'y+' | 'z-' | 'z+';
export const NOTCH_FACE_KEYS: NotchFaceKey[] = ['x-', 'x+', 'y-', 'y+', 'z-', 'z+'];
export interface NotchVoid { id: string; kind: NotchSrc; min: Vec3; max: Vec3 }
export type NotchEndSide = 'lo' | 'hi';
/** Ucun gövde paneliyle birleşimi: `through` = paneli geçer (yoksa arada biter); `ext` = geçtikten sonra dış yüzden öteye uzatma (mm) — yoksa
 *  OTOMATİK: altta ayak / baza yüksekliği (zemine iner), öteki uçlarda 0. */
export interface NotchEnd { through?: boolean; ext?: number }
export interface NotchOpts {
  /** kolon / kiriş ile kertik paneli arasındaki pay (mm); yoksa NOTCH_GAP */ gap?: number;
  /** köşede ÖN (cepheye paralel) panel geçer; yoksa yan / yatay panel geçer */ frontPasses?: boolean;
  /** ESKİ kayıt (4. tura kadar): bütün kertik panelleri boydan boya. Yeni seçimler panel panel `ends`te; `ends`i olmayan uç bunu izler. */ over?: boolean;
  /** PANEL PANEL UÇLAR: kertik panelinin iki ucu (kolonda alt `lo` / üst `hi`, kirişte dolabın iki yanı) */ ends?: Partial<Record<NotchFaceKey, Partial<Record<NotchEndSide, NotchEnd>>>>;
  /** yüz başına: 'back' = panel yerine arkalık */ parts?: Partial<Record<NotchFaceKey, 'panel' | 'back'>>;
}
export interface NotchState { voids: NotchVoid[]; opts?: Record<string, NotchOpts>; /** hangi kural sürümüyle uygulandı (NotchService.NOTCH_RULES) */ rev?: number }
export const NOTCH_GAP = 10;
/** Boşluk gövde kenarına bundan yakın biterse kenara kadar açılır (arada panel sığmayan ince dilim kalmasın). */
export const NOTCH_KEEP = 40;
export const notchStateOf = (p: Record<string, unknown> | undefined | null): NotchState => {
  const n = p?.notch as NotchState | undefined;
  return n && Array.isArray(n.voids) ? n : { voids: [] };
};
export const notchOptsOf = (st: NotchState, id: string): NotchOpts => st.opts?.[id] ?? {};
export const notchGapOf = (o: NotchOpts | undefined): number => (Number.isFinite(o?.gap) ? Math.max(0, o!.gap!) : NOTCH_GAP);
/** ETKİN BOŞLUK (gövde-yerel, gövde kutusuna kırpılmış): ham kutu her yöne pay kadar büyür; gövde kenarına NOTCH_KEEP'ten yakın biten yan
 *  kenara kadar açılır. Ham kutu gövdeyle kesişmiyorsa, boşluk gövdenin tamamını yutuyor ya da gövdeyi ikiye bölüyorsa null. */
export function notchBoxOf(v: Pick<NotchVoid, 'min' | 'max'>, gap: number, size: BoxSize): { min: Vec3; max: Vec3 } | null {
  const B = [size.width, size.height, size.depth], min: Vec3 = [0, 0, 0], max: Vec3 = [0, 0, 0];
  for (let a = 0; a < 3; a++) {
    if (Math.min(B[a], v.max[a]) - Math.max(0, v.min[a]) < 0.5) return null;
    const lo = v.min[a] - gap, hi = v.max[a] + gap;
    min[a] = lo < NOTCH_KEEP ? 0 : round1(lo); max[a] = hi > B[a] - NOTCH_KEEP ? B[a] : round1(hi);
  }
  const full = [0, 1, 2].filter(a => min[a] <= 0 && max[a] >= B[a]);
  if (full.length === 3) return null;
  if (full.length === 2) { const a = [0, 1, 2].find(i => !full.includes(i))!; if (min[a] > 0 && max[a] < B[a]) return null; }
  return { min, max };
}
/** Gövdenin etkin boşlukları (kayıt sırasıyla; etkisiz kayıt atlanır). */
export function notchBoxesOf(parameters: Record<string, unknown> | undefined | null, size?: BoxSize): Array<{ id: string; kind: NotchSrc; min: Vec3; max: Vec3 }> {
  const st = notchStateOf(parameters); if (!st.voids.length) return [];
  const P = parameters as { width?: number; height?: number; depth?: number };
  const sz = size ?? { width: P.width || 1, height: P.height || 1, depth: P.depth || 1 };
  return st.voids.flatMap(v => { const b = notchBoxOf(v, notchGapOf(notchOptsOf(st, v.id)), sz); return b ? [{ id: v.id, kind: v.kind, ...b }] : []; });
}
/** Boşluğun gövde İÇİNDE kalan yüzleri (kertik yüzleri): o yanda gövde devam ediyor. */
export const notchInnerFaces = (b: { min: Vec3; max: Vec3 }, size: BoxSize): NotchFaceKey[] => {
  const B = [size.width, size.height, size.depth];
  return NOTCH_FACE_KEYS.filter(k => { const a = axisIndexOf(k); return k[1] === '-' ? b.min[a] > 0.01 : b.max[a] < B[a] - 0.01; });
};

/** Gövde katısı = kutu + çizim adımları (Drawing kipi: Shape / Cut) sırayla + kolon / kiriş kertikleri. withSketch=false → yalnız kutu. */
export async function rebuildBodySolid(body: { parameters?: any }, size?: BoxSize, withSketch = true): Promise<RebuiltBody> {
  const sz: BoxSize = size || { width: body.parameters?.width || 1, height: body.parameters?.height || 1, depth: body.parameters?.depth || 1 };
  let shape = await createReplicadBox(sz);
  const feats = withSketch ? liveSketchFeatures(body) : [];
  let sketchBase: THREE.BufferGeometry | undefined, sketchErrors: Record<string, string> | undefined;
  if (feats.length) {
    sketchBase = convertReplicadToThreeGeometry(shape);
    const res = await applySketchFeatures(shape, sketchBase, feats, null, sketchVarsOf(body.parameters, sz));
    shape = res.shape;
    if (Object.keys(res.errors).length) sketchErrors = res.errors;
  }
  // Kertikler en son: açık yanlarda kesici gövdenin 1 mm dışına taşar (eş-düzlem yüz kalmasın).
  const cuts = withSketch ? notchBoxesOf(body.parameters, sz) : [];
  if (cuts.length) {
    const B = [sz.width, sz.height, sz.depth];
    try {
      shape = await cutWithTools(shape, await Promise.all(cuts.map(c => createReplicadBoxAt(
        c.min.map(q => (q <= 0 ? -1 : q)), c.max.map((q, a) => (q >= B[a] ? B[a] + 1 : q))))), true);
    } catch (e) { console.warn('[YAGO][KERTİK] gövde kesilemedi:', errMsg(e)); }
  }
  return { replicadShape: shape, geometry: convertReplicadToThreeGeometry(shape), sketchBase, sketchErrors };
}

export interface ApplyShapeChangesParams {
  selectedShape: any;
  width: number; height: number; depth: number;
  rotX: number; rotY: number; rotZ: number;
  customParameters: any[];
  updateShape: (id: string, updates: any) => void;
}

const degToRad = (a: number, b: number, c: number): Vec3 => [a * (Math.PI / 180), b * (Math.PI / 180), c * (Math.PI / 180)];
/** Gövdeyi kendi eksenlerinde öteler (profil kutuyu sola / aşağı büyüttüğünde sabit nokta dünyada yerinde kalsın). Gövde + kendi panelleri
 *  doğrudan yazılır (updateShape grubun öbür üyelerini de taşırdı); gövdenin çizim düzlemleri dünyada yerinde kalır. */
export function shiftBodyLocal(id: string, shift: Vec3) {
  if (!shift.some(q => Math.abs(q) > 1e-9)) return;
  const body = shapeById(id);
  if (!body) return;
  const M = getShapeMatrix(body), d = toVector3(shift).applyMatrix4(M).sub(new THREE.Vector3().applyMatrix4(M));
  const pos: Vec3 = [body.position[0] + d.x, body.position[1] + d.y, body.position[2] + d.z];
  useAppStore.setState(st => ({
    shapes: st.shapes.map(x => (x.id === id ? { ...x, position: pos }
      : x.type === 'panel' && (x.parameters as any)?.parentShapeId === id ? { ...x, position: [...pos] as Vec3 } : x)),
  }));
  useDraft.setState(st => ({
    planes: st.planes.map(pl => (pl.kind === 'face' && pl.shapeId === id ? { ...pl, origin: [pl.origin[0] - shift[0], pl.origin[1] - shift[1], pl.origin[2] - shift[2]] as Vec3 } : pl)),
  }));
}

export async function applyShapeChanges(params: ApplyShapeChangesParams) {
  const { selectedShape, rotX, rotY, rotZ, updateShape } = params;
  let { width, height, depth, customParameters } = params;
  if (!selectedShape) return;
  // Parametre kuralları: sabit ölçü değişmez, sınırlı / listeli ölçü kurala uyar; özel parametreler yeni W / H / D ile yeniden hesaplanır.
  const rules = dimRulesOf(selectedShape.parameters), obey = (k: DimKey, v: number) => {
    const was = selectedShape.parameters?.[DIM_FIELD[k]];
    return rules[k]?.type === 'fixed' && was > 0 ? was : ruleValue(rules[k], v);
  };
  width = obey('W', width); height = obey('H', height); depth = obey('D', depth);
  if (customParameters?.length) customParameters = solveCustomParams(customParameters, { W: width, H: height, D: depth });
  try {
    // Ölçülü profil gövdeyi sürüyorsa (fit): profil yeni parametre değerleriyle çözülür, gövdenin o yüzdeki iki ölçüsü profilden gelir
    // (o eksenlere elle yazılan ölçü geçersizdir), adım yeni kutuya göre yeniden tabanlanır.
    // Yazılan W / H / D profilin girdisidir (ifadeler o adı kullanıyorsa); kullanmıyorsa profil ölçüsü geçerlidir.
    const driven = fitDrivenBody({ ...selectedShape.parameters, width, height, depth, customParameters });
    if (driven) { const d3 = [width, height, depth]; d3[driven.axes[0]] = driven.size[0]; d3[driven.axes[1]] = driven.size[1]; [width, height, depth] = d3; }
    const cur = driven?.changed ? { ...selectedShape.parameters, sketchFeatures: driven.features } : selectedShape.parameters;
    const dimensionsChanged = width !== cur.width || height !== cur.height || depth !== cur.depth;
    const rotation = degToRad(rotX, rotY, rotZ), scale = selectedShape.scale;
    const parameters = { ...cur, width, height, depth, customParameters };
    let needsSolid = dimensionsChanged;
    // Parametric çizim adımı olan gövdede özel parametre değeri değişirse katı yeniden kurulur (adım formülleri o değerleri okur).
    const customKey = (list: any[] | undefined) => JSON.stringify((list ?? []).map(p => [p?.name, p?.result]));
    if ((cur.sketchFeatures ?? []).some((f: SketchFeature) => f?.mode === 'points') && customKey(cur.customParameters) !== customKey(customParameters)) needsSolid = true;
    if (driven?.changed) needsSolid = true;
    if (!needsSolid) { updateShape(selectedShape.id, { rotation, scale, parameters }); return; }
    const r = await rebuildBodySolid({ parameters }, { width, height, depth });
    updateShape(selectedShape.id, {
      // Konum yazılmaz: katı kurulurken dolap taşındıysa eski yerine dönmesin.
      geometry: r.geometry, replicadShape: r.replicadShape, rotation, scale,
      // Çizim adımı olan gövdede uygulanamayan adımlar tazelenir (adımı olmayan gövdede parametreler eskisiyle aynı kalır).
      parameters: { ...parameters, ...(parameters.sketchFeatures?.length ? { sketchErrors: r.sketchErrors } : {}) },
    });
    if (driven) shiftBodyLocal(selectedShape.id, driven.shift);
  } catch (error) {
    console.error('Failed to update parameters:', error);
    updateShape(selectedShape.id, { parameters: { ...selectedShape.parameters, width, height, depth, customParameters } });
  }
}

// ═══════════════════════════════════════════════════ 2. YÜZ BÖLGESİ ═══════════════════════════════════════════════════
// Panel atma zincirinin saf geometri çekirdeği; yakalama ve regen aynı fonksiyonları kullanır.
//  • Öncelik (computeFreeRegionLocal): kayıtlı bağ-ilişkisi > örtüşme sürekliliği > seed.
//  • Tam siluet yalnız sentetik damgada; gerçek dönmüş geometri kesit yolundan. Çentikli kardeşin her şeridi ayrı engel.

export type Point2D = { x: number; y: number };
type BBox2 = { x0: number; x1: number; y0: number; y1: number };

function bbox2(pts: Point2D[]): BBox2 {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const q of pts) { if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y; }
  return { x0, x1, y0, y1 };
}
function signedArea2(pts: Point2D[]): number {
  let s = 0;
  for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; s += a.x * b.y - b.x * a.y; }
  return s;
}
const cross2 = (a: Point2D, b: Point2D, c: Point2D) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
/** 3B noktanın (u, v) düzlem koordinatı. */
export const toUV = (p: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3): Point2D => ({ x: p.dot(u), y: p.dot(v) });

export function convexHull2D(points: Point2D[]): Point2D[] {
  if (points.length < 3) return [...points];
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross2(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross2(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

// 2B ÇOKGEN YARDIMCILARI (kapak/arkalık şema ve kesimleri ortak kullanır): yarım düzlem kırpma, imzalı alan, dışbükeyle kırpma.
/** A·x + B·y ≤ C tarafı kalır (Sutherland–Hodgman tek kenar). */
export function clipHalfPlane(poly: Point2D[], A: number, B: number, C: number): Point2D[] {
  const out: Point2D[] = [];
  const f = (p: Point2D) => A * p.x + B * p.y - C;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const fa = f(a), fb = f(b);
    if (fa <= 0) out.push(a);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
  }
  return out;
}
export const polyArea = (p: Point2D[]) => signedArea2(p) / 2;
/** AÇILIŞ İŞARETİNİN SİVRİ UCU nerede (Goker, 13 Ara 2026: eski "uç menteşede" sektör alışkanlığına TERS bulundu): 'handle' = uç KULP
 *  kenarında, açık ağız menteşe kenarında (menteşe noktaları da orada durur) · 'hinge' = eski kural. Şema, tip kartları ve 3B işaret bunu okur. */
export const SWING_APEX: 'handle' | 'hinge' = 'handle';
/** Kapak açılış işareti noktaları [köşe, tepe, köşe]: menteşe kenarı = dış normali `hinge` yönüne en çok bakan (eşitlikte en uzun) kenar, kulp
 *  kenarı karşısı; tepe SWING_APEX kenarının ortasından `ins` içeride, köşeler karşı kenarın uçları. Şema ve 3B işaret aynı kuralı okur. */
export function swingPoints(pts: Point2D[], hinge: Point2D, ins: number, minLen = 0): [Point2D, Point2D, Point2D] | null {
  if (pts.length < 3) return null;
  const c = { x: pts.reduce((a, q) => a + q.x, 0) / pts.length, y: pts.reduce((a, q) => a + q.y, 0) / pts.length };
  const edges = pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let nx = (b.y - a.y) / len, ny = -(b.x - a.x) / len;
    if (nx * ((a.x + b.x) / 2 - c.x) + ny * ((a.y + b.y) / 2 - c.y) < 0) { nx = -nx; ny = -ny; }
    return { a, b, len, nx, ny };
  }).filter(e => e.len > minLen);
  const pick = (d: Point2D) => {
    const sc = edges.map(e => ({ e, dot: e.nx * d.x + e.ny * d.y })).filter(x => x.dot > 0.5);
    if (!sc.length) return null;
    const top = Math.max(...sc.map(x => x.dot));
    return sc.filter(x => x.dot > top - 0.15).sort((p, q) => q.e.len - p.e.len)[0].e;
  };
  const apexDir = SWING_APEX === 'handle' ? { x: -hinge.x, y: -hinge.y } : hinge;
  const he = pick(apexDir), pe = pick({ x: -apexDir.x, y: -apexDir.y });   // he = tepenin durduğu kenar · pe = açık ağzın kenarı
  if (!he || !pe) return null;
  const inward = (q: Point2D) => {
    const dx = c.x - q.x, dy = c.y - q.y, l = Math.hypot(dx, dy) || 1;
    return { x: q.x + dx / l * ins * 1.4, y: q.y + dy / l * ins * 1.4 };
  };
  return [inward(pe.a), { x: (he.a.x + he.b.x) / 2 - he.nx * ins, y: (he.a.y + he.b.y) / 2 - he.ny * ins }, inward(pe.b)];
}

/* ───────── KAYIT ŞERİDİ (VirtualFace.railStrip) ─────────
   Yatay kayıt yüz konturunun bir kenarına bağlı şerittir: dış normali `n`, tohuma en yakın kenar; `setback`..`setback+size` içeri,
   kenar boyunca uçlar (+ `ext`). Serbest bölge bu şeride kırpılır. Kenar her regen'de yeniden bulunur (L konturda doğru yüz). */
export interface RailStripClip { polygon: Point2D[]; center: Point2D; edge: { a: Point2D; b: Point2D } }
/** `resolveExt` (motor regen'i): hedefli uzatmanın miktarını yeniden ölçer — `fromUV` = kenarın o ucunda bandın ortası (düzlem koord.). */
export function clipRegionToRailStrip(
  polygon: Point2D[], ring2D: Point2D[], strip: RailStripSpec, u: THREE.Vector3, v: THREE.Vector3, seedUV: Point2D,
  resolveExt?: (e: RailExt, fromUV: Point2D) => number | null,
): RailStripClip | null {
  if (polygon.length < 3 || ring2D.length < 3) return null;
  const n3 = new THREE.Vector3(...strip.n);
  let nx = n3.dot(u), ny = n3.dot(v);
  const nl = Math.hypot(nx, ny); if (nl < 1e-6) return null;
  nx /= nl; ny /= nl;
  // Kontur kenarları: dış normal yönelimden (imzalı alan); `n` ile eş yönlü olanlar arasından tohuma en yakın (eşitlikte uzun).
  const ccw = signedArea2(ring2D) > 0;
  let best: { a: Point2D; b: Point2D; dist: number; len: number } | null = null;
  for (let i = 0; i < ring2D.length; i++) {
    const a = ring2D[i], b = ring2D[(i + 1) % ring2D.length];
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy); if (len < 1e-6) continue;
    const ex = ccw ? dy / len : -dy / len, ey = ccw ? -dx / len : dx / len;
    if (ex * nx + ey * ny < 0.95) continue;
    const t = Math.max(0, Math.min(1, ((seedUV.x - a.x) * dx + (seedUV.y - a.y) * dy) / (len * len)));
    const dist = Math.hypot(seedUV.x - (a.x + dx * t), seedUV.y - (a.y + dy * t));
    if (!best || dist < best.dist - 1e-6 || (Math.abs(dist - best.dist) <= 1e-6 && len > best.len)) best = { a, b, dist, len };
  }
  if (!best) return null;
  const { a, b } = best;
  const tx = (b.x - a.x) / best.len, ty = (b.y - a.y) / best.len;     // kenar yönü
  const d = nx * a.x + ny * a.y;                                       // kenar çizgisi: n·p = d
  let lo = Math.min(tx * a.x + ty * a.y, tx * b.x + ty * b.y), hi = Math.max(tx * a.x + ty * a.y, tx * b.x + ty * b.y);
  const s = Math.max(0, strip.setback), w = Math.max(0.5, strip.size);
  const ta = tx * a.x + ty * a.y;
  const lineAt = (tt: number, off: number): Point2D => ({ x: a.x + (tt - ta) * tx - nx * off, y: a.y + (tt - ta) * ty - ny * off });
  for (const e of strip.ext ?? []) {
    const dv = new THREE.Vector3(...e.dir);
    const toHi = dv.dot(u) * tx + dv.dot(v) * ty > 0;
    // Hedefli uzatma: kenarın o ucunda bandın ortasından hedef yüze kadar yeniden ölçülür; ölçülemezse kayıtlı miktar.
    const live = e.to && resolveExt ? resolveExt(e, lineAt(toHi ? hi : lo, s + w / 2)) : null;
    // + uzatır (iç köşe), − kısaltır (dış köşede komşu kayıtın / arkalığın gerisinde kalmak için).
    const amount = live != null && live > 0.5 ? live : e.amount;
    if (Math.abs(amount) < 1e-6) continue;
    if (toHi) hi += amount; else lo -= amount;
  }
  let out = clipHalfPlane(polygon, nx, ny, d - s);                     // kenardan setback içeri
  out = clipHalfPlane(out, -nx, -ny, -(d - s - w));                     // genişlik
  out = clipHalfPlane(out, tx, ty, hi);                                 // kenar boyu (+ uzatma)
  out = clipHalfPlane(out, -tx, -ty, -lo);
  // Temizlik: ardışık yinelenen ve doğrudaş (kenar ortası) noktalar
  const clean: Point2D[] = [];
  for (const q of out) { const l = clean[clean.length - 1]; if (!l || Math.hypot(l.x - q.x, l.y - q.y) > 0.01) clean.push(q); }
  while (clean.length > 1 && Math.hypot(clean[0].x - clean[clean.length - 1].x, clean[0].y - clean[clean.length - 1].y) <= 0.01) clean.pop();
  // Doğrudaş ve geri dönen (sıfır genişlikli diken) köşeler: açının sinüsü ~0; değişmeyene kadar.
  for (let changed = true, guard = 0; changed && clean.length > 3 && guard < 8; guard++) {
    changed = false;
    for (let i = clean.length - 1; i >= 0 && clean.length > 3; i--) {
      const p = clean[(i - 1 + clean.length) % clean.length], q = clean[i], r = clean[(i + 1) % clean.length];
      const la = Math.hypot(q.x - p.x, q.y - p.y), lb = Math.hypot(r.x - q.x, r.y - q.y);
      if (la < 0.01 || lb < 0.01 || Math.abs(cross2(p, q, r)) <= 1e-3 * la * lb) { clean.splice(i, 1); changed = true; }
    }
  }
  if (clean.length < 3 || Math.abs(polyArea(clean)) < 1) return null;
  // Merkez: şerit çokgeninin ağırlık merkezi (tohum sonraki regen'de şeridin içinde kalsın)
  let A = 0, cx = 0, cy = 0;
  for (let i = 0; i < clean.length; i++) {
    const p = clean[i], q = clean[(i + 1) % clean.length], wgt = p.x * q.y - q.x * p.y;
    A += wgt; cx += (p.x + q.x) * wgt; cy += (p.y + q.y) * wgt;
  }
  const center = Math.abs(A) > 1e-9 ? { x: cx / (3 * A), y: cy / (3 * A) }
    : { x: clean.reduce((s0, p) => s0 + p.x, 0) / clean.length, y: clean.reduce((s0, p) => s0 + p.y, 0) / clean.length };
  return { polygon: clean, center, edge: { a, b } };
}
/** İç köşeden uzayan kaydın hedefe mesafesi: `from`dan `dir` yönünde dış normali `to.n` olan ilk yüze − `to.depth`. Yoksa null. */
export function railLandingOnBody(faces: FaceData[], groups: CoplanarFaceGroup[], from: THREE.Vector3, dir: THREE.Vector3, to: RailExtTarget): number | null {
  const n = new THREE.Vector3(...to.n).normalize(), d = dir.clone().normalize();
  const dn = d.dot(n);
  if (dn < 0.2) return null;
  let best: number | null = null;
  for (const g of groups) {
    const gn = g.normal.clone().normalize();
    if (gn.dot(n) < 0.95) continue;
    const s = (g.center.dot(gn) - from.dot(gn)) / d.dot(gn);
    if (!(s > 0.5) || (best != null && s >= best)) continue;
    const q = from.clone().addScaledVector(d, s);
    const bb = new THREE.Box3();
    for (const fi of g.faceIndices) for (const p of faces[fi]?.vertices ?? []) bb.expandByPoint(p);
    if (bb.isEmpty() || !bb.expandByScalar(1).containsPoint(q)) continue;
    best = s;
  }
  return best == null ? null : best - Math.max(0, to.depth) / dn;
}
/** Çokgenin `dir` ucunu T düzlemine getirir: ötedeyse kırpar, berideyse uç köşeleri taşır. */
export function setPolygonEndAlong(verts: THREE.Vector3[], dir: THREE.Vector3, T: number): THREE.Vector3[] {
  if (verts.length < 3) return verts;
  const d = dir.clone().normalize();
  const pr = verts.map(p => p.dot(d)), mx = Math.max(...pr);
  if (Math.abs(T - mx) < 0.01) return verts;
  if (T > mx) return verts.map((p, i) => (pr[i] >= mx - 0.01 ? p.clone().addScaledVector(d, T - mx) : p));
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i], b = verts[(i + 1) % verts.length], fa = pr[i] - T, fb = pr[(i + 1) % verts.length] - T;
    if (fa <= 0) out.push(a);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) out.push(a.clone().lerp(b, fa / (fa - fb)));
  }
  return out.length >= 3 ? out : verts;
}
/** Dikey kayıt uç ölçüm noktası: yüz konturunun `dir` uç köşelerinin ortası (köşe çizgisi), VF düzleminden bant ortası kadar içeri. */
export function railExtOrigin(contour: THREE.Vector3[], dir: THREE.Vector3, normal: THREE.Vector3, band: [number, number]): THREE.Vector3 {
  const d = dir.clone().normalize();
  const pr = contour.map(p => p.dot(d)), mx = Math.max(...pr);
  const ends = contour.filter((_, i) => pr[i] >= mx - 0.01);
  const c = ends.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(Math.max(1, ends.length));
  return c.addScaledVector(normal.clone().normalize(), -(band[0] + band[1]) / 2);
}
/** Dikey kayıt uç ayarları (railExt): her uç kontur ucundan `amount` ötede biter (+ uzatır — `land` ile her regen ölçülür, − kısaltır). */
export function applyRailExt(
  verts: THREE.Vector3[], contour: THREE.Vector3[], normal: THREE.Vector3, exts: Array<RailExt & { band: [number, number] }> | undefined,
  land?: (from: THREE.Vector3, dir: THREE.Vector3, to: RailExtTarget) => number | null,
): THREE.Vector3[] {
  let out = verts;
  for (const e of exts ?? []) {
    const dir = new THREE.Vector3(...e.dir).normalize();
    const live = e.to && land ? land(railExtOrigin(contour, dir, normal, e.band), dir, e.to) : null;
    const amount = live != null && live > 0.5 ? live : e.amount;
    const cmax = Math.max(...contour.map(p => p.dot(dir)));
    const rmax = Math.max(...out.map(p => p.dot(dir)));
    const T = cmax + amount;
    if (amount < 0 && T >= rmax - 0.01) continue;     // bölge zaten kısa (önceki parça damgalamış)
    out = setPolygonEndAlong(out, dir, T);
  }
  return out;
}
/* ───────── HIZLI GÖVDE DOĞAL KURALLARI (VirtualFace.quickBand / quickEdges) ─────────
   Parçaya taşıma / extrude adımı yazılmaz: bölge sıradan çözülür, şablonun kuralı çözülen bölgenin kendisine uygulanır. */
/** Kendi üstüne katlanan (gidip aynı doğrudan geri dönen) köşeleri ve üst üste düşen köşeleri siler. Böyle bir köşe kalırsa kontur dört köşeli
 *  görünmez: üçgenleyici yüzün yarısını atlar, panel ÜÇGEN çizilir (Goker, 24 Ara 2026: kertikte "Runs through"). */
function dropFolds(verts: THREE.Vector3[]): THREE.Vector3[] {
  const out = [...verts], a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0, still = 0; out.length > 3 && still < out.length;) {
    const n = out.length, k = i % n, p = out[k];
    a.subVectors(p, out[(k + n - 1) % n]); b.subVectors(out[(k + 1) % n], p);
    const la = a.length(), lb = b.length();
    if (la < 0.01 || lb < 0.01 || a.dot(b) < -0.999999 * la * lb) { out.splice(k, 1); still = 0; i = Math.max(0, k - 1); } else { still++; i = k + 1; }
  }
  return out;
}
/** Bölgenin `n` yönünde `limit`i aşan kısmını KESER (L bölgede de doğru; uç köşeleri kaydırmak basamağı katlardı). Bölge yok olacaksa dokunmaz. */
function cutRegionEnd(verts: THREE.Vector3[], n: THREE.Vector3, limit: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < verts.length; i++) {
    const p = verts[i], q = verts[(i + 1) % verts.length], dp = limit - p.dot(n), dq = limit - q.dot(n);
    if (dp >= -1e-6) out.push(p);
    if ((dp < -1e-6 && dq > 1e-6) || (dp > 1e-6 && dq < -1e-6)) out.push(p.clone().lerp(q, dp / (dp - dq)));
  }
  return out.length < 3 ? verts : dropFolds(out);
}
/** Bölgeyi banda kırpar: `n` ucundan (kontur ya da bölge) `skip` içeride başlar, `size` sürer. Yalnız kırpar; bant bölgenin dışındaysa dokunmaz. */
export function applyQuickBand(verts: THREE.Vector3[], contour: THREE.Vector3[], band: QuickBand | undefined): THREE.Vector3[] {
  if (!band || verts.length < 3) return verts;
  const n = new THREE.Vector3(...band.n).normalize(), back = n.clone().multiplyScalar(-1);
  const ref = Math.max(...(band.from === 'contour' && contour.length ? contour : verts).map(p => p.dot(n)));
  const hi = ref - Math.max(0, band.skip);
  let out = verts;
  if (Math.max(...out.map(p => p.dot(n))) > hi + 0.01 && Math.min(...out.map(p => p.dot(n))) < hi - 0.5) out = cutRegionEnd(out, n, hi);
  if (band.size != null && Number.isFinite(band.size)) {
    const lo = hi - Math.max(0.5, band.size);
    if (Math.min(...out.map(p => p.dot(n))) < lo - 0.01 && Math.max(...out.map(p => p.dot(n))) > lo + 0.5) out = cutRegionEnd(out, back, -lo);
  }
  return out;
}
/** Bölgeyi eksen-hizalı kutuya kırpar (VirtualFace.regionClip — kertik paneli kendi kertiğinin yüzünde kalır: kolonun önü ile kirişin önü aynı
 *  düzlemde birleşince yüz tek L olur, iki panel onu paylaşır). Kırpma bölgeyi yok edecekse dokunmaz. */
export function applyRegionClip(verts: THREE.Vector3[], box: { min: Vec3; max: Vec3 } | undefined): THREE.Vector3[] {
  if (!box || verts.length < 3) return verts;
  let out = verts;
  for (let a = 0; a < 3; a++) for (const [lim, s] of [[box.min[a], 1], [box.max[a], -1]] as Array<[number, number]>) {
    if (!Number.isFinite(lim)) continue;
    const d = (p: THREE.Vector3) => s * (p.getComponent(a) - lim), next: THREE.Vector3[] = [];
    for (let i = 0; i < out.length; i++) {
      const p = out[i], q = out[(i + 1) % out.length], dp = d(p), dq = d(q);
      if (dp >= -1e-6) next.push(p);
      if ((dp < -1e-6 && dq > 1e-6) || (dp > 1e-6 && dq < -1e-6)) next.push(p.clone().lerp(q, dp / (dp - dq)));
    }
    if (next.length < 3) return verts;
    out = next;
  }
  return dropFolds(out);
}
/** Bölge uçlarını ayarlar: her kayıt o yöndeki ucu `amount` kadar öteler (+ uzatır, − kısaltır; bölgeyi yok edecek kısaltma uygulanmaz). */
export function applyQuickEdges(verts: THREE.Vector3[], edges: QuickEdge[] | undefined): THREE.Vector3[] {
  let out = verts;
  for (const e of edges ?? []) {
    if (!(Math.abs(e.amount) > 0.01) || out.length < 3) continue;
    const d = new THREE.Vector3(...e.dir).normalize(), pr = out.map(p => p.dot(d));
    const mx = Math.max(...pr), mn = Math.min(...pr);
    if (e.amount < 0 && mx + e.amount < mn + 0.5) continue;
    out = e.amount < 0 ? cutRegionEnd(out, d, mx + e.amount) : setPolygonEndAlong(out, d, mx + e.amount);
  }
  return out;
}
/** SONRADAN BÖLÜNMÜŞ PANEL (VirtualFace.split): çözülen (bölünmemiş) bölge parçanın payına kırpılır. Kesim yeri panelin kendi bölgesinden DEĞİL
 *  gövde yüzünün kutusundan (`ref` = yüz konturunun sınır dikdörtgeninin köşeleri) ölçülür: parçaların sıradaki yeri farklıysa her biri başka
 *  bölge çözer (biri yan paneli geçer, öteki ona dayanır) ama kesim çizgisi hepsinde AYNI yerdedir. Parçada en az 1 mm kalır (gövde küçülünce
 *  parça yok olmaz). `lines` = parçayı ayıran çizgiler, `n` kalan tarafa bakar (motor: büyütülen / uzatılan levha da aynı çizgide kesilir);
 *  `ranges` = her açıklığın ölçüldüğü aralık (araç yeni kesimi bundan yazar). Eğri panel açıklıkları burada işlenmez. */
export function applySplitSpans(verts: THREE.Vector3[], split: PanelSplit | undefined, ref: THREE.Vector3[]): { verts: THREE.Vector3[]; lines: Array<{ p: Vec3; n: Vec3 }>; ranges: Array<[number, number]> } {
  const lines: Array<{ p: Vec3; n: Vec3 }> = [], ranges: Array<[number, number]> = [];
  let out = verts;
  for (const sp of split?.spans ?? []) {
    if (!Array.isArray(sp.dir) || out.length < 3 || !ref.length) { ranges.push([0, 0]); continue; }
    const d = new THREE.Vector3(...sp.dir).normalize(), rr = ref.map(p => p.dot(d)), r0 = Math.min(...rr), r1 = Math.max(...rr);
    ranges.push([r0, r1]);
    const pr = out.map(p => p.dot(d)), mn = Math.min(...pr), mx = Math.max(...pr);
    if (mx - mn < 2.5) continue;
    const posOf = (a: SplitAt) => Math.min(mx - 1, Math.max(mn + 1, a.from === 'min' ? r0 + a.at : r1 - a.at));
    const c = out.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / out.length);
    const cut = (pos: number, keep: 1 | -1) => {
      // keep = +1: p·d ≥ pos kalır · −1: p·d ≤ pos kalır
      out = cutRegionEnd(out, d.clone().multiplyScalar(-keep), -keep * pos);
      lines.push({ p: vec3(c.clone().addScaledVector(d, pos - c.dot(d))), n: vec3(d.clone().multiplyScalar(keep)) });
    };
    if (sp.lo) cut(posOf(sp.lo), 1);
    if (sp.hi) cut(posOf(sp.hi), -1);
  }
  return { verts: out, lines, ranges };
}
/** Bölme kesimlerinin ölçüldüğü köşeler: gövde yüzünün sınır dikdörtgeni (VirtualFace.rawFaceBBox), VF düzleminde. Yoksa boş. */
export function splitRefCorners(vf: Pick<VirtualFace, 'normal' | 'vertices'> & { rawFaceBBox?: { xMin: number; xMax: number; yMin: number; yMax: number } }): THREE.Vector3[] {
  const b = vf.rawFaceBBox;
  if (!b || !vf.vertices?.length) return [];
  const n = new THREE.Vector3(...vf.normal).normalize(), { u, v } = getFacePlaneAxes(n), d = new THREE.Vector3(...vf.vertices[0]).dot(n);
  return [[b.xMin, b.yMin], [b.xMax, b.yMin], [b.xMax, b.yMax], [b.xMin, b.yMax]].map(([x, y]) => fromPlaneUV(u, v, n, x, y, d));
}
/** Tohumu bandın içine alır: `n` boyunca çokgenin aralığı dışındaysa aralığın ortasına taşınır (yanal konumu korunur) — sonraki regen'de
 *  tohum parçanın kendi bandında kalsın (gövde yükselince üst kayıt tohumu eski yükseklikte kalmasın). */
export function seedIntoBand(seed: THREE.Vector3, verts: THREE.Vector3[], band: QuickBand | undefined): THREE.Vector3 {
  if (!band || verts.length < 3) return seed;
  const n = new THREE.Vector3(...band.n).normalize(), pr = verts.map(p => p.dot(n));
  const mn = Math.min(...pr), mx = Math.max(...pr), sv = seed.dot(n);
  return sv > mn + 0.5 && sv < mx - 0.5 ? seed : seed.clone().addScaledVector(n, (mn + mx) / 2 - sv);
}
/** Çokgeni DIŞBÜKEY çokgenle kırpar (yönelim CW / CCW fark etmez). */
export function clipPolyToConvex(poly: Point2D[], convex: Point2D[]): Point2D[] {
  if (convex.length < 3) return poly;
  const ccw = polyArea(convex) > 0;
  let out = poly;
  for (let i = 0; i < convex.length && out.length >= 3; i++) {
    const a = convex[i], b = convex[(i + 1) % convex.length];
    let A = b.y - a.y, B = -(b.x - a.x);   // CCW'de iç taraf kenarın solu: A·x + B·y ≤ A·ax + B·ay
    if (!ccw) { A = -A; B = -B; }
    out = clipHalfPlane(out, A, B, A * a.x + B * a.y);
  }
  return out;
}
/** Noktaların (u,v) izdüşümünün dışbükey zarfı (tekilleştirilmiş). */
export function frontHullOf(pts: Iterable<[number, number, number]>, u: 0 | 1 | 2, v: 0 | 1 | 2): Point2D[] {
  const out: Point2D[] = [], seen = new Set<string>();
  for (const q of pts) {
    const k = `${Math.round(q[u] * 10)},${Math.round(q[v] * 10)}`;
    if (!seen.has(k)) { seen.add(k); out.push({ x: q[u], y: q[v] }); }
  }
  return convexHull2D(out);
}
/** Panelin ön görünüşü (gövde çerçevesinde u,v izdüşüm zarfı, önbellekli): pahlı yan panel yamuktur, eksen-hizalı kutu
 *  eğik paneli örterdi. */
const _frontHullCache = new WeakMap<object, { key: string; hull: Point2D[] }>();
export function panelFrontHull(p: { geometry?: any; position?: number[] }, parent: { position?: number[] }, u: 0 | 1 | 2, v: 0 | 1 | 2): Point2D[] | null {
  const pos = p.geometry?.getAttribute?.('position') as THREE.BufferAttribute | undefined;
  if (!pos || pos.count < 3) return null;
  const off = [0, 1, 2].map(k => (p.position?.[k] ?? 0) - (parent.position?.[k] ?? 0));
  const key = `${u}${v}:${off.map(x => x.toFixed(2)).join(',')}:${pos.count}:${pos.version}`;
  const hit = _frontHullCache.get(p.geometry);
  if (hit && hit.key === key) return hit.hull;
  const pts = function* () {
    for (let i = 0; i < pos.count; i++) yield [pos.getX(i) + off[0], pos.getY(i) + off[1], pos.getZ(i) + off[2]] as [number, number, number];
  };
  const hull = frontHullOf(pts(), u, v);
  _frontHullCache.set(p.geometry, { key, hull });
  return hull;
}

function isPointInsidePolygon(p: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
    if ((yi > p.y) !== (yj > p.y) && p.x < (xj - xi) * (p.y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function makePip(poly: Point2D[]): (x: number, y: number) => boolean {
  const b = bbox2(poly);
  const EPS = 1e-6;
  return (x, y) => {
    // y kutu dışı → hiçbir kenar kesişmez; x kutunun ötesinde → kesişim sayısı çift/0.
    if (y >= b.y1 || y < b.y0 || x > b.x1 + EPS || x < b.x0 - EPS) return false;
    return isPointInsidePolygon({ x, y }, poly);
  };
}

function isConvexPolygon2D(poly: Point2D[]): boolean {
  if (poly.length < 3) return false;
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const cr = cross2(poly[i], poly[(i + 1) % poly.length], poly[(i + 2) % poly.length]);
    if (Math.abs(cr) < 1e-9) continue;
    if (sign === 0) sign = Math.sign(cr);
    else if (Math.sign(cr) !== sign) return false;
  }
  return true;
}

/** Çokgeni (a→b) doğrusunun SAĞ tarafıyla (cross <= 0) keser — tek kenarlı Sutherland-Hodgman. */
function clipByHalfPlane(poly: Point2D[], a: Point2D, b: Point2D): Point2D[] {
  const side = (p: Point2D) => cross2(a, b, p);
  const out: Point2D[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
    const sc = side(cur), sp = side(prev);
    const cIn = sc <= 1e-9, pIn = sp <= 1e-9;
    if (cIn !== pIn) { const t = sp / (sp - sc); out.push({ x: prev.x + t * (cur.x - prev.x), y: prev.y + t * (cur.y - prev.y) }); }
    if (cIn) out.push(cur);
  }
  return out;
}

export function earClipTriangulate(vertices: Point2D[]): number[] {
  if (vertices.length < 3) return [];
  if (vertices.length === 3) return [0, 1, 2];
  const sgn = (p1: Point2D, p2: Point2D, p3: Point2D) => (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
  const pointInTriangle = (p: Point2D, a: Point2D, b: Point2D, c: Point2D) => {
    const d1 = sgn(p, a, b), d2 = sgn(p, b, c), d3 = sgn(p, c, a);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  const indices: number[] = [];
  const remaining = vertices.map((_, i) => i);
  let safety = remaining.length * remaining.length;
  while (remaining.length > 3 && safety > 0) {
    safety--;
    let earFound = false;
    for (let i = 0; i < remaining.length; i++) {
      const prevIdx = (i + remaining.length - 1) % remaining.length, nextIdx = (i + 1) % remaining.length;
      const a = vertices[remaining[prevIdx]], b = vertices[remaining[i]], c = vertices[remaining[nextIdx]];
      if (cross2(a, b, c) < 1e-10) continue;
      let isEar = true;
      for (let j = 0; j < remaining.length; j++) {
        if (j === prevIdx || j === i || j === nextIdx) continue;
        if (pointInTriangle(vertices[remaining[j]], a, b, c)) { isEar = false; break; }
      }
      if (isEar) { indices.push(remaining[prevIdx], remaining[i], remaining[nextIdx]); remaining.splice(i, 1); earFound = true; break; }
    }
    if (!earFound) remaining.reverse();
  }
  if (remaining.length === 3) indices.push(remaining[0], remaining[1], remaining[2]);
  return indices;
}

export function pointInTriangle3D(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): boolean {
  const v0 = c.clone().sub(a), v1 = b.clone().sub(a), v2 = p.clone().sub(a);
  const dot00 = v0.dot(v0), dot01 = v0.dot(v1), dot02 = v0.dot(v2), dot11 = v1.dot(v1), dot12 = v1.dot(v2);
  const inv = 1 / (dot00 * dot11 - dot01 * dot01);
  const u = (dot11 * dot02 - dot01 * dot12) * inv;
  const v = (dot00 * dot12 - dot01 * dot02) * inv;
  return u >= -0.01 && v >= -0.01 && (u + v) <= 1.02;
}

type Edge2 = { a: Point2D; b: Point2D };

/** Kenar-halkası grafiğinden halkalar. all=true: tüm bağlantısız halkalar (çentikli kardeş ayrı şeritlerle değer). */
function walkBoundaryLoops(edges2: Edge2[], all: boolean): Point2D[][] {
  if (edges2.length < 3) return [];
  const keyOf = (p: Point2D) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
  const edges = edges2.map(e => ({ a: e.a, b: e.b, ak: keyOf(e.a), bk: keyOf(e.b) }));
  const adj = new Map<string, { other: string; point: Point2D }[]>();
  for (const e of edges) {
    if (e.ak === e.bk) continue;
    if (!adj.has(e.ak)) adj.set(e.ak, []);
    if (!adj.has(e.bk)) adj.set(e.bk, []);
    adj.get(e.ak)!.push({ other: e.bk, point: e.b });
    adj.get(e.bk)!.push({ other: e.ak, point: e.a });
  }
  const loops: Point2D[][] = [];
  const visited = new Set<string>();
  for (const e0 of edges) {
    if (all && (e0.ak === e0.bk || visited.has(e0.ak))) continue;
    const startKey = e0.ak;
    const loop: Point2D[] = [e0.a];
    let cur = startKey, prev = '';
    while (true) {
      visited.add(cur);
      const next = (adj.get(cur) || []).find(n => n.other !== prev && !visited.has(n.other));
      if (!next) break;
      loop.push(next.point);
      prev = cur; cur = next.other;
      if (cur === startKey || loop.length > edges.length + 2) break;
    }
    if (loop.length >= 3) loops.push(loop);
    if (!all) break;
    // Aynı bağlantılı bileşenin kalan düğümleri de ziyaret edildi sayılır (ikinci kısmi halka üretilmez).
    const stack = [startKey];
    while (stack.length) {
      const k = stack.pop()!;
      for (const n of adj.get(k) || []) if (!visited.has(n.other)) { visited.add(n.other); stack.push(n.other); }
    }
  }
  return loops;
}

/** Üçgen köşe indeksi okuyucu (indeksli / indekssiz geometri). */
function triIndexer(geometry: THREE.BufferGeometry): { cnt: number; at: (k: number) => number } {
  const idx = geometry.getIndex();
  return { cnt: idx ? idx.count : (geometry.getAttribute('position') as THREE.BufferAttribute).count, at: k => (idx ? idx.getX(k) : k) };
}

function onPlaneBoundaryEdges(geometry: THREE.BufferGeometry, onPlane: boolean[], pt2: (i: number) => Point2D): Edge2[] {
  const { cnt, at } = triIndexer(geometry);
  const edgeCount = new Map<string, number>();
  const edgeData = new Map<string, Edge2>();
  for (let t = 0; t + 2 < cnt; t += 3) {
    const i0 = at(t), i1 = at(t + 1), i2 = at(t + 2);
    if (!onPlane[i0] || !onPlane[i1] || !onPlane[i2]) continue;
    for (const [a, b] of [[i0, i1], [i1, i2], [i2, i0]]) {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      edgeCount.set(key, (edgeCount.get(key) || 0) + 1);
      if (!edgeData.has(key)) edgeData.set(key, { a: pt2(a), b: pt2(b) });
    }
  }
  const out: Edge2[] = [];
  for (const [key, c] of edgeCount) if (c === 1) out.push(edgeData.get(key)!);
  return out;
}

/** Ayak izi geometrisi: arkalık kanalı açılmış panelde KANALSIZ mesh (yalnız kendi grooved mesh'iyle eşleşiyorsa — sentetik
 *  damga değil). */
export function footprintGeometry(panel: any): THREE.BufferGeometry | undefined {
  const ug = panel?.ungroovedGeometry as THREE.BufferGeometry | undefined;
  return ug && panel.geometry && ug.userData?.groovedUuid === panel.geometry.uuid ? ug : panel?.geometry;
}
/** Panelin BİÇİM ağı: çizim (Shape / Cut) ve çizim sonrası extrude uygulanmış, kanal / delik / bağlayıcı KESİLMEMİŞ (`shapedGeometry`, motor
 *  son geçişte yazar). Bağlayıcı birleşimleri ve taşıma / döndürme referans noktaları bunu okur — ayak izi (damga, VF sırası) çizim ÖNCESİ ağda
 *  kalır. Çizimsiz panelde ayak izi ağının kendisi. */
export function outlineGeometry(panel: any): THREE.BufferGeometry | undefined {
  const sg = panel?.shapedGeometry as THREE.BufferGeometry | undefined, g = panel?.geometry as THREE.BufferGeometry | undefined;
  if (sg && g && (sg === g || sg.userData?.shapedFor === g.uuid)) return sg;
  // Sonradan bükülmüş panelin ayak izi DÜZ ağıdır: biçim ağı yoksa (dosyadan yeni açıldı) görünen bükülmüş ağ okunur, düz ayak izi değil.
  return panel?.parameters?._bendBase && g ? g : footprintGeometry(panel);
}
/** Panelin DÜZ biçim ağı: sonradan bükülmüş panelde (VF.bend; motor `_bendBase` yazar) düz ayak izi, ötekilerde biçim ağı. Bölme / bükme
 *  araçları ve birleşim / bant hesapları paneli düz haliyle okur; gösterim ve referans noktaları `outlineGeometry` ile bükülmüş ağı. */
export function flatOutlineGeometry(panel: Parameters<typeof outlineGeometry>[0]): THREE.BufferGeometry | undefined {
  return panel?.parameters?._bendBase ? footprintGeometry(panel) : outlineGeometry(panel);
}
/* ÇİZİM ÇERÇEVESİ AĞI: çizim adımının yüz çerçevesi (çapa kutusu) bu ağdan okunur — motor da çizim arayüzü de. Normalde ayak izi ağı;
   "yüzeyin şeklini al" ile komşunun boşluğundan geçmiş panelde UZANTI ÖNCESİ levha (dil / sütun kutuyu büyütüp çapayı kaydırmasın: komşu
   döndürülünce panelin kendi çizimi yerinden oynuyordu). Motor yazar; anahtar ayak izi ağı. */
const _sketchFrameGeo = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
export function setSketchFrameGeometry(footprint: THREE.BufferGeometry, base: THREE.BufferGeometry): void { _sketchFrameGeo.set(footprint, base); }
export function sketchFrameGeometry(panel: { geometry?: THREE.BufferGeometry } | null | undefined): THREE.BufferGeometry | undefined {
  const f = footprintGeometry(panel);
  return (f && _sketchFrameGeo.get(f)) ?? f;
}
/** Panelin yüz düzlemine değen 2B ayak izi; değmiyorsa null (o yüzeyde engel değil). */
function panelFootprintOnPlane(
  panel: any, facePlaneNormal: THREE.Vector3, facePlaneOrigin: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, planeTolerance = 5.0
): Point2D[] | null {
  const geometry = footprintGeometry(panel);
  if (!geometry) return null;
  const panelMatrix = getShapeMatrix(panel);
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const pts2D: Point2D[] = [], all2D: Point2D[] = [], onPlane: boolean[] = [];
  let nMin = Infinity, nMax = -Infinity;
  for (let i = 0; i < posAttr.count; i++) {
    const d = new THREE.Vector3(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i)).applyMatrix4(panelMatrix).sub(facePlaneOrigin);
    const signed = facePlaneNormal.dot(d);
    nMin = Math.min(nMin, signed); nMax = Math.max(nMax, signed);
    const p2 = toUV(d, u, v), on = Math.abs(signed) < planeTolerance;
    all2D.push(p2); onPlane.push(on);
    if (on) pts2D.push(p2);
  }
  if (pts2D.length < 3) {
    if (nMin <= planeTolerance && nMax >= -planeTolerance && all2D.length >= 3) {
      const hullAll = convexHull2D(all2D);
      return hullAll.length >= 3 ? hullAll : null;
    }
    return null;
  }
  // Düzlem-üstü üçgenlerin gerçek (içbükey korunur) sınır halkası; zincir başarısızsa dışbükey zarf.
  const loop = walkBoundaryLoops(onPlaneBoundaryEdges(geometry, onPlane, i => all2D[i]), false)[0];
  if (loop && loop.length >= 3) return loop;
  const hull = convexHull2D(pts2D);
  return hull.length >= 3 ? hull : null;
}

/** ÜST ÜSTE PANEL (eğimli taban): tabanın `toward` noktasına bakan BÜYÜK yüzü (iki büyük yüzden normali o yöne bakan). Gövde-yerel. */
export function panelInnerBigFace(panel: any, toward: THREE.Vector3): { faces: FaceData[]; group: CoplanarFaceGroup } | null {
  const geo = panel?.geometry; if (!geo) return null;
  const { faces, groups } = getFacesAndGroups(geo);
  const big = [...groups].filter(g => !g.isCurved).sort((a, b) => b.totalArea - a.totalArea).slice(0, 2);
  const g = big.find(x => x.normal.clone().normalize().dot(toward.clone().sub(x.center)) > 0) ?? null;
  return g ? { faces, group: g } : null;
}

/** Üst üste panel: panelin tamamı yüzün `planeInward` içindeki düzlemin gerisinde mi? Düzlemi aşan levhalar engel kalır. */
export function panelBehindStackPlane(panel: any, nOut: THREE.Vector3, planeInward: number, tol = 0.5): boolean {
  // Gerçek köşeler (bbox değil): dönmüş levhanın eksen-hizalı kutusu düzlemin iki yanına taşar, kendisi taşmaz.
  const geo: THREE.BufferGeometry | undefined = footprintGeometry(panel) ?? panel?.geometry;
  const pos = geo?.getAttribute?.('position') as THREE.BufferAttribute | undefined;
  if (!pos) return false;
  const inw = nOut.clone().multiplyScalar(-1);
  let maxIn = -Infinity;
  for (let i = 0; i < pos.count; i++) maxIn = Math.max(maxIn, pos.getX(i) * inw.x + pos.getY(i) * inw.y + pos.getZ(i) * inw.z);
  return maxIn <= planeInward + tol;
}

export function findPanelCoveringPoint(worldPt: THREE.Vector3, childPanels: any[], facePlaneNormal: THREE.Vector3, facePlaneOrigin: THREE.Vector3): any | null {
  const { u, v } = getFacePlaneAxes(facePlaneNormal);
  const p2 = toUV(new THREE.Vector3().subVectors(worldPt, facePlaneOrigin), u, v);
  for (const panel of childPanels) {
    const fp = panelFootprintOnPlane(panel, facePlaneNormal, facePlaneOrigin, u, v);
    if (fp && isPointInsidePolygon(p2, fp)) return panel;
  }
  return null;
}

/** Seed'in bağlantılı bileşeninin konturu, sınır kenarları ve merkezi. VF her zaman tıklanan bileşenin gerçek konturu. */
export function computeFaceComponentContour(
  faces: FaceData[], faceIndices: number[], seedLocal: THREE.Vector3, groupNormal: THREE.Vector3
): FaceContour | null {
  // Aynı ağ + aynı yüz grubu + aynı tohum → aynı kontur: VF yeniden hesabı her panelden sonra gövdenin BÜTÜN yüzlerini yeniden
  // dolaşıyordu (eğri gövdede yüz başına yüzlerce üçgen, karesel tarama). Anahtar dizilerin kimliği (getFacesAndGroups ağ başına saklar)
  // + tam sayı değerleri; çağırana her seferinde KOPYA verilir (depodaki vektörlere dokunulmaz).
  let byGroup = _contourMemo.get(faces);
  if (!byGroup) { byGroup = new WeakMap(); _contourMemo.set(faces, byGroup); }
  let m = byGroup.get(faceIndices);
  if (!m) { m = new Map(); byGroup.set(faceIndices, m); }
  const key = `${seedLocal.x},${seedLocal.y},${seedLocal.z}|${groupNormal.x},${groupNormal.y},${groupNormal.z}`;
  const hit = m.get(key);
  if (hit !== undefined) return hit ? cloneContour(hit) : null;
  const res = faceComponentContourRaw(faces, faceIndices, seedLocal, groupNormal);
  if (m.size > 64) m.clear();
  m.set(key, res ? cloneContour(res) : null);
  return res;
}
type FaceContour = { comp: number[]; seedFi: number; corners: THREE.Vector3[]; center: THREE.Vector3; boundary: Array<{ a: THREE.Vector3; b: THREE.Vector3 }> };
const _contourMemo = new WeakMap<FaceData[], WeakMap<number[], Map<string, FaceContour | null>>>();
const cloneContour = (c: FaceContour): FaceContour => ({
  comp: c.comp.slice(), seedFi: c.seedFi, corners: c.corners.map(p => p.clone()), center: c.center.clone(),
  boundary: c.boundary.map(e => ({ ...e, a: e.a.clone(), b: e.b.clone() })),
});
function faceComponentContourRaw(faces: FaceData[], faceIndices: number[], seedLocal: THREE.Vector3, groupNormal: THREE.Vector3): FaceContour | null {
  let seedFi = -1, bestD = Infinity;
  for (const fi of faceIndices) {
    const f = faces[fi];
    if (!f) continue;
    if (pointInTriangle3D(seedLocal, f.vertices[0], f.vertices[1], f.vertices[2])) { seedFi = fi; break; }
    // İçeren üçgen yoksa: en yakın MERKEZ değil, üçgen ÜZERİNDEKİ en yakın nokta (kenar clamp).
    let dMin = Infinity;
    for (let k = 0; k < 3; k++) {
      const a = f.vertices[k], b = f.vertices[(k + 1) % 3];
      const ab = new THREE.Vector3().subVectors(b, a);
      const t = Math.max(0, Math.min(1, new THREE.Vector3().subVectors(seedLocal, a).dot(ab) / (ab.lengthSq() || 1)));
      dMin = Math.min(dMin, a.clone().addScaledVector(ab, t).distanceTo(seedLocal));
    }
    if (dMin < bestD) { bestD = dMin; seedFi = fi; }
  }
  if (seedFi === -1) return null;

  const vKey = (v3: THREE.Vector3) => `${v3.x.toFixed(1)},${v3.y.toFixed(1)},${v3.z.toFixed(1)}`;
  const triKeys = new Map<number, string[]>();
  for (const fi of faceIndices) { const f = faces[fi]; if (f) triKeys.set(fi, f.vertices.map(vKey)); }
  const comp = new Set<number>([seedFi]);
  const stack = [seedFi];
  while (stack.length) {
    const ck = new Set(triKeys.get(stack.pop()!) || []);
    for (const [fi, ks] of triKeys) {
      if (comp.has(fi)) continue;
      if (ks.some(k => ck.has(k))) { comp.add(fi); stack.push(fi); }
    }
  }

  const edgeMap = new Map<string, { a: THREE.Vector3; b: THREE.Vector3; n: number }>();
  for (const fi of comp) {
    const f = faces[fi]!;
    for (let i = 0; i < 3; i++) {
      const a = f.vertices[i], b = f.vertices[(i + 1) % 3];
      const k = [vKey(a), vKey(b)].sort().join('|');
      const e = edgeMap.get(k);
      if (e) e.n++; else edgeMap.set(k, { a: a.clone(), b: b.clone(), n: 1 });
    }
  }
  const boundary = [...edgeMap.values()].filter(e => e.n === 1);
  if (boundary.length < 3) return null;

  const remaining = boundary.map(e => ({ a: e.a, b: e.b }));
  const ring: THREE.Vector3[] = [remaining[0].a, remaining[0].b];
  remaining.splice(0, 1);
  let guard = boundary.length * 2;
  while (remaining.length > 0 && guard-- > 0) {
    const tk = vKey(ring[ring.length - 1]);
    const idx = remaining.findIndex(e => vKey(e.a) === tk || vKey(e.b) === tk);
    if (idx === -1) break;
    const e = remaining[idx];
    ring.push(vKey(e.a) === tk ? e.b : e.a);
    remaining.splice(idx, 1);
  }
  if (ring.length >= 2 && vKey(ring[0]) === vKey(ring[ring.length - 1])) ring.pop();
  if (ring.length < 3) return null;

  const { u, v } = getFacePlaneAxes(groupNormal.clone().normalize());
  const ring2D = ring.map(p3 => toUV(p3, u, v));
  const keep: number[] = [];
  for (let i = 0; i < ring2D.length; i++) {
    if (Math.abs(cross2(ring2D[(i - 1 + ring2D.length) % ring2D.length], ring2D[i], ring2D[(i + 1) % ring2D.length])) > 0.05) keep.push(i);
  }
  const corners = keep.length >= 3 ? keep.map(i => ring[i]) : ring;

  const center = new THREE.Vector3();
  let areaSum = 0;
  for (const fi of comp) {
    const f = faces[fi]!;
    const ar = new THREE.Vector3().subVectors(f.vertices[1], f.vertices[0]).cross(new THREE.Vector3().subVectors(f.vertices[2], f.vertices[0])).length() / 2;
    center.addScaledVector(f.vertices[0].clone().add(f.vertices[1]).add(f.vertices[2]).multiplyScalar(1 / 3), ar);
    areaSum += ar;
  }
  if (areaSum > 0) center.multiplyScalar(1 / areaSum);
  return { comp: [...comp], seedFi, corners, center, boundary };
}

export interface RotOp { kind?: 'rotate' | 'translate'; pivot?: THREE.Vector3; axis?: THREE.Vector3; angleRad?: number; d?: THREE.Vector3 }

/** Dönüş ops'u; varsa composeSteps'in çözdüğü __composedOps (gerçek dönüşle birebir). Pivot/axis DÜNYA koordinatında. */
function buildRotationOpsFromPanel(panel: any): RotOp[] {
  if (Array.isArray(panel?.__composedOps)) return panel.__composedOps;
  const steps: any[] = Array.isArray(panel?.parameters?.transformSteps) ? panel.parameters.transformSteps.filter((s: any) => s?.type === 'rotate') : [];
  const ops: RotOp[] = [];
  for (const s of steps) {
    const deg = s.value || 0;
    if (Math.abs(deg) < 1e-6) continue;
    ops.push({
      kind: 'rotate', angleRad: (deg * Math.PI) / 180,
      axis: s.axisVec ? new THREE.Vector3(...s.axisVec).normalize() : axisDirToVec(s.axis),
      pivot: s.pivot ? new THREE.Vector3(...s.pivot) : new THREE.Vector3(),
    });
  }
  return ops;
}

/** Kardeş panelin bu yüz düzlemindeki ayak izi — tüm bağlantısız parçalar; yüze değmiyorsa null. */
function panelFootprintsInParentLocal(
  panel: any, parentWorldToLocal: THREE.Matrix4, nrm: THREE.Vector3, planeN: number, u: THREE.Vector3, v: THREE.Vector3, tol = 3.0
): Point2D[][] | null {
  const geometry = footprintGeometry(panel);
  if (!geometry) return null;
  const pos = geometry.getAttribute('position');
  if (!pos) return null;
  const M = new THREE.Matrix4().multiplyMatrices(parentWorldToLocal, getShapeMatrix(panel));
  // Konveks siluet yalnız sentetik damgada; gerçek dönmüş geometride engel panelin yüze değen alanıdır, gölgesi değil.
  const isRotated = panel.__isRotatedPanel === true && panel.__rotatedRealGeom !== true;
  const pts: THREE.Vector3[] = []; const d: number[] = [];
  let dMin = Infinity, dMax = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const p = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(M);
    const dd = p.dot(nrm) - planeN;
    pts.push(p); d.push(dd);
    if (dd < dMin) dMin = dd; if (dd > dMax) dMax = dd;
  }
  if (pts.length < 3) return null;
  // Tüm köşeler düzlemin aynı tarafında ve tolerans dışındaysa iz yok (paralel/uzak kardeş).
  if (dMin > tol || dMax < -tol) return null;
  const out: Point2D[] = [];
  let flatVertCount = 0;
  for (let i = 0; i < pts.length; i++) if (Math.abs(d[i]) < tol) { out.push(toUV(pts[i], u, v)); flatVertCount++; }
  if (isRotated) {
    const localOps = buildRotationOpsFromPanel(panel).map(op => ({
      kind: op.kind || 'rotate',
      pivot: op.pivot ? op.pivot.clone().applyMatrix4(parentWorldToLocal) : undefined,
      axis: op.axis ? op.axis.clone().transformDirection(parentWorldToLocal).normalize() : undefined,
      angleRad: op.angleRad || 0,
      // Öteleme normalize EDİLMEZ (transformDirection birim vektör döndürür).
      d: op.d ? op.d.clone().applyMatrix3(new THREE.Matrix3().setFromMatrix4(parentWorldToLocal)) : undefined,
    }));
    const moved = pts.map(p => {
      const v3 = p.clone();
      for (const op of localOps) {
        if (op.kind === 'translate') { if (op.d) v3.add(op.d); }
        else if (op.pivot && op.axis) { v3.sub(op.pivot); v3.applyAxisAngle(op.axis, op.angleRad); v3.add(op.pivot); }
      }
      return v3;
    });
    // Taşınmış damga: değme kapısı adımlardan SONRA yeniden sınanır (hayalet iz olmasın).
    if (localOps.some(op => op.kind === 'translate' && op.d && op.d.lengthSq() > 1e-6)) {
      let mn = Infinity, mx = -Infinity;
      for (const q of moved) { const dd = q.dot(nrm) - planeN; if (dd < mn) mn = dd; if (dd > mx) mx = dd; }
      if (mn > tol || mx < -tol) return null;
    }
    if (moved.length < 3) return null;
    const hull = convexHull2D(moved.map(v3 => toUV(v3, u, v)));
    return hull.length >= 3 ? [hull] : null;
  }
  const pierces = dMin < -tol && dMax > tol;
  if (pierces) {
    const { cnt, at } = triIndexer(geometry);
    for (let t = 0; t + 2 < cnt; t += 3) {
      const tri = [at(t), at(t + 1), at(t + 2)];
      for (let e = 0; e < 3; e++) {
        const a = tri[e], b = tri[(e + 1) % 3], da = d[a], db = d[b];
        if ((da > 0 && db > 0) || (da < 0 && db < 0)) continue;
        const den = da - db;
        if (Math.abs(den) < 1e-9) continue;
        const sT = da / den;
        if (sT < 0 || sT > 1) continue;
        out.push(toUV(new THREE.Vector3().lerpVectors(pts[a], pts[b], sT), u, v));
      }
    }
  }
  if (out.length < 3) return null;
  // İçbükey sınır: düzlem-üstü üçgenlerin kenar halkaları (çok parçalı temasta hepsi; dejenere halkalar elenir).
  const bEdges = onPlaneBoundaryEdges(geometry, d.map(dd => Math.abs(dd) < tol), i => toUV(pts[i], u, v));
  if (bEdges.length >= 3) {
    const good = walkBoundaryLoops(bEdges, true).filter(l => l.length >= 3 && Math.abs(signedArea2(l)) / 2 > 1.0);
    // Halka yönü mesh sarımından gelir; clipByFootprint CCW varsayar — ters halkada uzak kenar seçilip bölge dikmeden geçerdi.
    for (const l of good) if (signedArea2(l) < 0) l.reverse();
    if (good.length > 0) {
      // DELEN ENGEL düzlemi boydan boya keserken düzlemde yalnız küçük bir yüzü varsa (çentiğin tabanı tam bu düzlemde): engel o küçük yüz
      // değil kesitin tamamıdır — yoksa levha engel sayılmaz, sonraki parça içine çözülür.
      if (pierces && panel.__pierceObstacle === true) {
        const hullAll = convexHull2D(out);
        const loopsA = good.reduce((sum, l) => sum + Math.abs(signedArea2(l)) / 2, 0);
        if (hullAll.length >= 3 && loopsA < 0.5 * Math.abs(signedArea2(hullAll)) / 2) return [hullAll];
      }
      return good;
    }
  }
  const hull = convexHull2D(out);
  if (hull.length < 3) return null;
  // Salt-kesit temas: yüzü yalnız delen ince kesit engel değil (rebuild'de boolean biçer); yatık yüzle yaslanan gerçek engel.
  // İstisna: üst üste panel düzleminde delen levhalar engeldir (__pierceObstacle).
  if (pierces && flatVertCount === 0 && !isRotated && panel.__pierceObstacle !== true) {
    const hb = bbox2(hull);
    const minSpan = Math.min(hb.x1 - hb.x0, hb.y1 - hb.y0);
    // İnce eşiği: geometrinin en ince ekseni (kalınlık, en az 18) + 12 mm pay.
    const sz = localBboxOf(geometry)!.getSize(new THREE.Vector3());
    const thinThreshold = Math.max(Math.min(sz.x, sz.y, sz.z), 18) + 12;
    if (minSpan <= thinThreshold) return null;
  }
  return [hull];
}

function flood4(free: Uint8Array, nx: number, ny: number, start: number, mark: Uint8Array | Int32Array, value = 1): void {
  const stack = [start];
  mark[start] = value;
  while (stack.length) {
    const k0 = stack.pop()!;
    const i = k0 % nx, j = (k0 / nx) | 0;
    for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]] as Array<[number, number]>) {
      if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
      const k = b * nx + a;
      if (free[k] && mark[k] !== value && (mark instanceof Uint8Array || mark[k] === -1)) { mark[k] = value; stack.push(k); }
    }
  }
}

function traceReachBoundary(reach: Uint8Array, nx: number, ny: number, uMin: number, vMin: number, cw: number, ch: number): Point2D[] {
  const segs: Array<[Point2D, Point2D]> = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!reach[j * nx + i]) continue;
    const x0 = uMin + i * cw, x1 = x0 + cw, y0 = vMin + j * ch, y1 = y0 + ch;
    if (i === 0 || !reach[j * nx + i - 1]) segs.push([{ x: x0, y: y0 }, { x: x0, y: y1 }]);
    if (i === nx - 1 || !reach[j * nx + i + 1]) segs.push([{ x: x1, y: y0 }, { x: x1, y: y1 }]);
    if (j === 0 || !reach[(j - 1) * nx + i]) segs.push([{ x: x0, y: y0 }, { x: x1, y: y0 }]);
    if (j === ny - 1 || !reach[(j + 1) * nx + i]) segs.push([{ x: x0, y: y1 }, { x: x1, y: y1 }]);
  }
  if (segs.length < 3) return [];
  // KENAR bazlı yürüyüş: çapraz birleşen köşeden halka iki kez geçer; köşe-ziyaret işareti zinciri erken keserdi.
  const K = (p: Point2D) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`;
  const adj = new Map<string, Array<{ to: Point2D; si: number }>>();
  segs.forEach(([a, b], si) => {
    const ka = K(a), kb = K(b);
    if (!adj.has(ka)) adj.set(ka, []);
    if (!adj.has(kb)) adj.set(kb, []);
    adj.get(ka)!.push({ to: b, si });
    adj.get(kb)!.push({ to: a, si });
  });
  const usedSeg = new Uint8Array(segs.length);
  let bestRing: Point2D[] = [];
  for (let s0 = 0; s0 < segs.length; s0++) {
    if (usedSeg[s0]) continue;
    const startP = segs[s0][0];
    const ring: Point2D[] = [startP];
    let cur = startP;
    for (let guard = 0; guard <= segs.length + 4; guard++) {
      const nxt = (adj.get(K(cur)) || []).find(e => !usedSeg[e.si]);
      if (!nxt) break;
      usedSeg[nxt.si] = 1;
      cur = nxt.to;
      if (K(cur) === K(startP)) break;
      ring.push(cur);
    }
    if (ring.length > bestRing.length) bestRing = ring;
  }
  if (bestRing.length < 3) return [];
  const out = bestRing.filter((b, i) => Math.abs(cross2(bestRing[(i - 1 + bestRing.length) % bestRing.length], b, bestRing[(i + 1) % bestRing.length])) > 1e-6);
  return out.length >= 3 ? out : bestRing;
}

/** Grid halkasını kaynak kenarlara oturtur (merdiven basamakları tek köşegene çöker). */
function fitTracedPolygonToSources(poly: Point2D[], sources: Point2D[][], tolDist: number): Point2D[] {
  if (poly.length < 3) return poly;
  type Seg = { a: Point2D; d: Point2D; len: number };
  const segs: Seg[] = [];
  for (const src of sources) for (let i = 0; i < src.length; i++) {
    const a = src[i], b = src[(i + 1) % src.length];
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
    if (L > 1e-6) segs.push({ a, d: { x: dx / L, y: dy / L }, len: L });
  }
  const segT = (q: Point2D, s: Seg) => (q.x - s.a.x) * s.d.x + (q.y - s.a.y) * s.d.y;
  const segDist = (q: Point2D, s: Seg): number => {
    const t = segT(q, s);
    if (t < -tolDist || t > s.len + tolDist) return Infinity;
    return Math.abs((q.x - s.a.x) * s.d.y - (q.y - s.a.y) * s.d.x);
  };
  const fitted: Point2D[] = poly.map(q => {
    const near = segs.map(s => ({ s, dd: segDist(q, s) })).filter(e => e.dd <= tolDist).sort((p, r) => p.dd - r.dd);
    if (near.length === 0) return q;
    const s1 = near[0].s;
    const s2 = near.find(e => Math.abs(s1.d.x * e.s.d.y - s1.d.y * e.s.d.x) > 0.15)?.s;
    if (s2) {
      const den = s1.d.x * s2.d.y - s1.d.y * s2.d.x;
      const t = ((s2.a.x - s1.a.x) * s2.d.y - (s2.a.y - s1.a.y) * s2.d.x) / den;
      const ip = { x: s1.a.x + s1.d.x * t, y: s1.a.y + s1.d.y * t };
      if (Math.hypot(ip.x - q.x, ip.y - q.y) <= 2 * tolDist) return ip;
    }
    const t = segT(q, s1);
    return { x: s1.a.x + s1.d.x * t, y: s1.a.y + s1.d.y * t };
  });
  const dedup: Point2D[] = [];
  for (const p of fitted) {
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.5) dedup.push(p);
  }
  while (dedup.length > 1 && Math.hypot(dedup[0].x - dedup[dedup.length - 1].x, dedup[0].y - dedup[dedup.length - 1].y) <= 0.5) dedup.pop();
  let out = dedup;
  for (let pass = 0; pass < 4 && out.length > 3; pass++) {
    const next: Point2D[] = [];
    let removed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length], b = out[i], c = out[(i + 1) % out.length];
      const dist = Math.abs(cross2(a, b, c)) / (Math.hypot(c.x - a.x, c.y - a.y) || 1e-9);
      if (dist < 0.5) { removed = true; continue; }
      next.push(b);
    }
    if (next.length < 3) break;
    out = next;
    if (!removed) break;
  }
  return out.length >= 3 ? out : poly;
}

/** Etkin levha kalınlığı: parametre ile geometrinin en ince ekseninin büyüğü (extrude'la kalınlaşmış panel). */
function effectiveSlabThickness(panel: any): number {
  const base = panelThickness(panel);
  const box = panel?.geometry ? localBboxOf(panel.geometry) : null;
  if (!box) return base;
  const sz = box.getSize(new THREE.Vector3());
  const mn = Math.min(sz.x, sz.y, sz.z);
  return Number.isFinite(mn) && mn > 0.5 ? Math.max(base, mn) : base;
}

/** Kanonik şerit çerçevesi: hull merkezi + uzun kenara dik kanonik eksen — taraf işareti regen'ler arası karşılaştırılabilir. */
function canonicalStripFrame(fp: Point2D[]): { c: Point2D; p: Point2D } {
  let cx = 0, cy = 0;
  for (const q of fp) { cx += q.x; cy += q.y; }
  cx /= fp.length; cy /= fp.length;
  let bl = -1, dx = 1, dy = 0;
  for (let k = 0; k < fp.length; k++) {
    const a = fp[k], b = fp[(k + 1) % fp.length];
    const ex = b.x - a.x, ey = b.y - a.y, L = ex * ex + ey * ey;
    if (L > bl) { bl = L; dx = ex; dy = ey; }
  }
  const len = Math.hypot(dx, dy) || 1e-9;
  let px = -dy / len, py = dx / len;
  if (Math.abs(py) >= Math.abs(px)) { if (py < 0) { px = -px; py = -py; } }
  else if (px < 0) { px = -px; py = -py; }
  return { c: { x: cx, y: cy }, p: { x: px, y: py } };
}
const stripSide = (pt: Point2D, fr: { c: Point2D; p: Point2D }) => (pt.x - fr.c.x) * fr.p.x + (pt.y - fr.c.y) * fr.p.y;

/* ── KESİN SERBEST BÖLGE — HER BİÇİMDE KONTUR ───────────────────────────────────────────────────────────────────────────────────────
   Goker, 29 Ara 2026 (iç bükey yay önlü köşe dolabının tabanı): "doğru highlight ediyor ancak panel böyle yerleşiyor ... yüzeye fit edince
   bari o yüze yayılmalı ... panelin içine de girebiliyor parça ... highlight edilen yüzey de kırık kırık görünüyor".
   Kesin çözüm yalnız eksen-hizalı kontur + dikdörtgen izler içindi (rectilinearFreeRegion). Eğri / eğik konturda bölge IZGARADAN okunuyordu
   (hücre 2 – 20 mm): vurgu basamaklı, "yüzeyin şeklini al" çokgeni basamaklardan oturtma — büyük yüzde hücre panel kalınlığına yaklaşınca
   panel yüze yayılmıyor (2,4 m'lik tabanda %3,4 eksik) ya da komşunun izini atlıyordu; içbükey konturda basma düzlemi kesimini geri alan
   kurtarma da hiç çalışmıyordu (panel yüzün yalnız bir şeridine yerleşiyordu).
   Burada bölge çokgen farkıdır: kontur − izler, çapanın kaldığı parça. Köşeler konturun KENDİ köşeleri + izlerin kendi köşeleri / kesişimleri
   (ızgara yok). Çakışık kenar (kontur kenarına yatan şerit) sorununu aşmak için iz `eps` şişirilir, kesişimler bulunur, sonra her köşe özgün
   doğrusuna geri taşınır. null: iz bölgenin ortasında ada (delikli bölge çokgenle yazılamaz) / çapa iz içinde / çözülemedi → çağıran eski yola döner. */
const loopClean = (pts: Point2D[], tol = 1e-7): Point2D[] => {
  const out: Point2D[] = [];
  for (const q of pts) if (!out.length || Math.hypot(q.x - out[out.length - 1].x, q.y - out[out.length - 1].y) > tol) out.push(q);
  while (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) <= tol) out.pop();
  return out;
};
/** SYY (alanı +) çokgeni dışa `eps` öteler (gönye köşe; çok sivri köşede açıortay). */
function inflateLoop(B: Point2D[], eps: number): Point2D[] {
  const n = B.length, out: Point2D[] = [];
  for (let k = 0; k < n; k++) {
    const a = B[(k + n - 1) % n], b = B[k], c = B[(k + 1) % n];
    const d0x = b.x - a.x, d0y = b.y - a.y, d1x = c.x - b.x, d1y = c.y - b.y, l0 = Math.hypot(d0x, d0y) || 1, l1 = Math.hypot(d1x, d1y) || 1;
    const n0x = d0y / l0, n0y = -d0x / l0, n1x = d1y / l1, n1y = -d1x / l1;   // dış normaller
    const den = d0x * d1y - d0y * d1x;
    let x = b.x + n0x * eps, y = b.y + n0y * eps;
    if (Math.abs(den) > 1e-9 * l0 * l1) {
      // (a + n0·eps) + t·d0 = (b + n1·eps) + s·d1
      const px = b.x + n1x * eps - (a.x + n0x * eps), py = b.y + n1y * eps - (a.y + n0y * eps), t = (px * d1y - py * d1x) / den;
      const mx = a.x + n0x * eps + t * d0x, my = a.y + n0y * eps + t * d0y;
      if (Math.hypot(mx - b.x, my - b.y) <= 8 * eps) { x = mx; y = my; }
      else { const hx = n0x + n1x, hy = n0y + n1y, hl = Math.hypot(hx, hy) || 1; x = b.x + (hx / hl) * eps; y = b.y + (hy / hl) * eps; }
    }
    out.push({ x, y });
  }
  return out;
}
/** A − B (ikisi de SYY), çapanın kaldığı parça. 'retry' = dejenere kesişim (köşe tam kenarda) → başka `eps` ile yeniden. */
function subtractLoopOnce(A: Point2D[], B: Point2D[], eps: number, anchor: Point2D): Point2D[] | null | 'retry' {
  const Bi = inflateLoop(B, eps), nA = A.length, nB = Bi.length, bb = bbox2(Bi), T = 1e-9;
  type X = { p: Point2D; ia: number; ta: number; ib: number; tb: number; enter: boolean; used: boolean; ka: number; kb: number };
  const xs: X[] = [];
  for (let ia = 0; ia < nA; ia++) {
    const a0 = A[ia], a1 = A[(ia + 1) % nA];
    if (Math.max(a0.x, a1.x) < bb.x0 || Math.min(a0.x, a1.x) > bb.x1 || Math.max(a0.y, a1.y) < bb.y0 || Math.min(a0.y, a1.y) > bb.y1) continue;
    const dax = a1.x - a0.x, day = a1.y - a0.y, la = Math.hypot(dax, day);
    for (let ib = 0; ib < nB; ib++) {
      const b0 = Bi[ib], b1 = Bi[(ib + 1) % nB], dbx = b1.x - b0.x, dby = b1.y - b0.y, den = dax * dby - day * dbx;
      if (Math.abs(den) < 1e-12 * la * Math.hypot(dbx, dby)) continue;   // paralel (çakışık kenar şişirmeyle ayrıldı)
      const ta = ((b0.x - a0.x) * dby - (b0.y - a0.y) * dbx) / den, tb = ((b0.x - a0.x) * day - (b0.y - a0.y) * dax) / den;
      if (ta < -T || ta > 1 + T || tb < -T || tb > 1 + T) continue;
      if (ta < T || ta > 1 - T || tb < T || tb > 1 - T) return 'retry';
      // B SYY: içi kenarın solunda → A, B kenarının soluna geçiyorsa B'ye GİRİYOR (cross(dB, dA) > 0 ⇔ den < 0)
      xs.push({ p: { x: a0.x + dax * ta, y: a0.y + day * ta }, ia, ta, ib, tb, enter: den < 0, used: false, ka: -1, kb: -1 });
    }
  }
  if (!xs.length) {
    if (isPointInsidePolygon(A[0], Bi)) return null;      // kontur izin içinde: serbest yer yok
    if (isPointInsidePolygon(Bi[0], A)) return null;      // ada: bölge delikli olurdu
    return A;
  }
  if (xs.length % 2) return 'retry';
  // sıralı düğüm listeleri: köşe, ardından o kenardaki kesişimler
  type Node = { x: X | null; v: number };
  const seqA: Node[] = [], seqB: Node[] = [];
  for (let i = 0; i < nA; i++) { seqA.push({ x: null, v: i }); for (const x of xs.filter(q => q.ia === i).sort((p, q) => p.ta - q.ta)) { x.ka = seqA.length; seqA.push({ x, v: i }); } }
  for (let k = 0; k < nB; k++) { seqB.push({ x: null, v: k }); for (const x of xs.filter(q => q.ib === k).sort((p, q) => p.tb - q.tb)) { x.kb = seqB.length; seqB.push({ x, v: k }); } }
  /** Kesişim köşesi özgün (şişirilmemiş) iz kenarının doğrusuna geri taşınır. */
  const exact = (x: X): Point2D => {
    const a0 = A[x.ia], a1 = A[(x.ia + 1) % nA], b0 = B[x.ib], b1 = B[(x.ib + 1) % nB];
    const dax = a1.x - a0.x, day = a1.y - a0.y, dbx = b1.x - b0.x, dby = b1.y - b0.y, den = dax * dby - day * dbx, ll = Math.hypot(dax, day) * Math.hypot(dbx, dby);
    if (Math.abs(den) < 1e-9 * ll) return x.p;
    const ta = Math.min(1, Math.max(0, ((b0.x - a0.x) * dby - (b0.y - a0.y) * dbx) / den)), q = { x: a0.x + dax * ta, y: a0.y + day * ta };
    return Math.hypot(q.x - x.p.x, q.y - x.p.y) <= (6 * eps * ll) / Math.abs(den) + 1e-6 ? q : x.p;
  };
  const loops: Point2D[][] = [], LIMIT = seqA.length + seqB.length + 8;
  for (const x0 of xs) {
    if (x0.enter || x0.used) continue;
    const loop: Point2D[] = [];
    let x = x0, guard = 0;
    do {
      x.used = true;
      loop.push(exact(x));
      let i = x.ka, nx: X | null = null;                       // A boyunca ileri: B'nin dışındayız
      while (!nx) { i = (i + 1) % seqA.length; const nd = seqA[i]; if (nd.x) nx = nd.x; else loop.push(A[nd.v]); if (++guard > LIMIT) return 'retry'; }
      if (!nx.enter) return 'retry';
      loop.push(exact(nx));
      let k = nx.kb, bx: X | null = null;                      // B boyunca geri: izin kenarı bölgenin sınırı
      while (!bx) { k = (k - 1 + seqB.length) % seqB.length; const nd = seqB[k]; if (nd.x) bx = nd.x; else loop.push(B[nd.v]); if (++guard > LIMIT) return 'retry'; }
      if (bx.enter) return 'retry';
      x = bx;
    } while (x !== x0);
    const clean = loopClean(loop, 1e-6);
    if (clean.length >= 3) loops.push(clean);
  }
  return loops.find(l => isPointInsidePolygon(anchor, l)) ?? null;
}
function polygonFreeRegion(ring: Point2D[], blockers: Point2D[][], anchor: Point2D): Point2D[] | null {
  let cur = loopClean(ring);
  if (cur.length < 3) return null;
  if (signedArea2(cur) < 0) cur = cur.slice().reverse();
  for (const fp of blockers) {
    let B = loopClean(fp);
    if (B.length < 3) continue;
    if (signedArea2(B) < 0) B = B.slice().reverse();
    let r: Point2D[] | null | 'retry' = 'retry';
    // eps > ağın yay sapması (0,1 mm): izin yay kenarı konturun AYNI yayını başka kirişlerle izler; arada kalan kıl payı şerit bölgeye diş
    // olarak girmesin (sivri uçta 3 mm'lik diş çıkıyordu).
    for (const eps of [0.25, 0.31, 0.19, 0.37]) { r = subtractLoopOnce(cur, B, eps, anchor); if (r !== 'retry') break; }
    if (!r || r === 'retry') return null;
    cur = r;
  }
  // aynı doğrudaki ara köşeler (kesişimden kalan) düşer; yay kirişlerine dokunulmaz (sapmaları bunun çok üstünde)
  const n = cur.length, keep = cur.filter((q, k) => { const a = cur[(k + n - 1) % n], b = cur[(k + 1) % n]; return Math.abs(cross2(a, q, b)) > 1e-4 * (Math.hypot(b.x - a.x, b.y - a.y) || 1) || (q.x - a.x) * (b.x - q.x) + (q.y - a.y) * (b.y - q.y) < 0; });
  return keep.length >= 3 ? keep : cur;
}
/** Eksen-hizalı kontur + dikdörtgen izler mi (rectilinearFreeRegion'un çözebildiği girdi). */
function rectilinearInput(ring2D: Point2D[], blockers: Point2D[][]): boolean {
  if (ring2D.length < 4) return false;
  for (let k = 0; k < ring2D.length; k++) { const a = ring2D[k], b = ring2D[(k + 1) % ring2D.length]; if (Math.abs(a.x - b.x) > 0.05 && Math.abs(a.y - b.y) > 0.05) return false; }
  return blockers.every(fp => { if (fp.length < 3) return false; const r = bbox2(fp), bbA = (r.x1 - r.x0) * (r.y1 - r.y0); return bbA > 1e-6 && Math.abs(Math.abs(signedArea2(fp)) / 2 - bbA) <= Math.max(1, bbA * 0.01); });
}
/** Vurgu için: çözülen bölgenin (çapadan erişilen serbest alan) KESİN dış çizgisi. Izgaradaki erişimle tutmuyorsa / yazılamıyorsa null
 *  (çağıran hücreleri çizer). */
export function freeRegionOutline(r: FreeRegionResult): Point2D[] | null {
  const poly = polygonFreeRegion(r.ring2D, r.footprints, r.anchor);
  if (!poly || poly.length < 3) return null;
  const pip = makePip(poly), pipRing = makePip(r.ring2D);
  let total = 0, inside = 0, stray = 0;
  for (let j = 0; j < r.ny; j++) for (let i = 0; i < r.nx; i++) {
    const x = r.uMin + (i + 0.5) * r.cw, y = r.vMin + (j + 0.5) * r.ch, isIn = pip(x, y);
    if (r.reach[j * r.nx + i]) { total++; if (isIn) inside++; } else if (isIn && pipRing(x, y)) stray++;
  }
  return total > 0 && inside >= total * 0.97 && stray <= total * 0.03 ? poly : null;
}

/** Dikdörtgensel kesin serbest bölge (koordinat-sıkıştırılmış ızgara): yarım-düzlem kırpması L / U kolunu siliyordu. `nib` = cep budama. */
function rectilinearFreeRegion(ring2D: Point2D[], blockers: Point2D[][], anchorPt: Point2D, nib = 25): Point2D[] | null {
  const AX = 0.05;
  if (ring2D.length < 4) return null;
  for (let k = 0; k < ring2D.length; k++) {
    const a = ring2D[k], b = ring2D[(k + 1) % ring2D.length];
    if (Math.abs(a.x - b.x) > AX && Math.abs(a.y - b.y) > AX) return null;
  }
  const rects: BBox2[] = [];
  for (const fp of blockers) {
    if (fp.length < 3) return null;
    const r = bbox2(fp);
    const bbA = (r.x1 - r.x0) * (r.y1 - r.y0);
    if (bbA <= 1e-6 || Math.abs(Math.abs(signedArea2(fp)) / 2 - bbA) > Math.max(1, bbA * 0.01)) return null; // dikdörtgen değil
    rects.push(r);
  }
  const uniq = (vals: number[]) => {
    vals.sort((p, q) => p - q);
    const out: number[] = [];
    for (const val of vals) if (!out.length || val - out[out.length - 1] > AX) out.push(val);
    return out;
  };
  const rb = bbox2(ring2D);
  const clampX = (x: number) => Math.max(rb.x0, Math.min(rb.x1, x));
  const clampY = (y: number) => Math.max(rb.y0, Math.min(rb.y1, y));
  const xs = uniq([...ring2D.map(q => q.x), ...rects.flatMap(r => [clampX(r.x0), clampX(r.x1)])]);
  const ys = uniq([...ring2D.map(q => q.y), ...rects.flatMap(r => [clampY(r.y0), clampY(r.y1)])]);
  const NX = xs.length - 1, NY = ys.length - 1;
  if (NX < 1 || NY < 1 || NX * NY > 40000) return null;
  const free = new Uint8Array(NX * NY);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const pt = { x: (xs[i] + xs[i + 1]) / 2, y: (ys[j] + ys[j + 1]) / 2 };
    if (!isPointInsidePolygon(pt, ring2D)) continue;
    if (!rects.some(r => pt.x > r.x0 && pt.x < r.x1 && pt.y > r.y0 && pt.y < r.y1)) free[j * NX + i] = 1;
  }
  let ai = -1, aj = -1;
  for (let i = 0; i < NX; i++) if (anchorPt.x >= xs[i] && anchorPt.x <= xs[i + 1]) { ai = i; break; }
  for (let j = 0; j < NY; j++) if (anchorPt.y >= ys[j] && anchorPt.y <= ys[j + 1]) { aj = j; break; }
  if (ai < 0 || aj < 0 || !free[aj * NX + ai]) return null;
  const reached = new Uint8Array(NX * NY);
  flood4(free, NX, NY, aj * NX + ai, reached);
  // KÖŞE CEBİ BUDAMA: ≤nib×≤nib hücre iki eksende de tek taraftan komşuluysa atılır (tırnak/çentik olmasın).
  const R = (i: number, j: number) => i >= 0 && j >= 0 && i < NX && j < NY && reached[j * NX + i] === 1;
  for (let changed = nib > 0; changed;) {
    changed = false;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      if (!reached[j * NX + i] || (i === ai && j === aj)) continue;
      if (xs[i + 1] - xs[i] > nib || ys[j + 1] - ys[j] > nib) continue;
      if ((R(i - 1, j) && R(i + 1, j)) || (R(i, j - 1) && R(i, j + 1))) continue;
      reached[j * NX + i] = 0; changed = true;
    }
  }
  // Sınır kenarları (CCW); sıkışma köşesi / delik → vazgeç
  const edges = new Map<string, Array<[number, number]>>();
  let edgeCount = 0;
  const addE = (x0: number, y0: number, x1: number, y1: number) => {
    const key = `${x0},${y0}`;
    if (!edges.has(key)) edges.set(key, []);
    edges.get(key)!.push([x1, y1]);
    edgeCount++;
  };
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    if (!R(i, j)) continue;
    if (!R(i, j - 1)) addE(i, j, i + 1, j);
    if (!R(i + 1, j)) addE(i + 1, j, i + 1, j + 1);
    if (!R(i, j + 1)) addE(i + 1, j + 1, i, j + 1);
    if (!R(i - 1, j)) addE(i, j + 1, i, j);
  }
  for (const lst of edges.values()) if (lst.length !== 1) return null;
  const startKey = edges.keys().next().value as string | undefined;
  if (!startKey) return null;
  const loop: Array<[number, number]> = [];
  let cur = startKey.split(',').map(Number) as [number, number];
  for (let guard = 0; guard <= edgeCount; guard++) {
    loop.push(cur);
    const nxt = edges.get(`${cur[0]},${cur[1]}`)![0];
    if (`${nxt[0]},${nxt[1]}` === startKey) break;
    cur = nxt;
  }
  if (loop.length !== edgeCount) return null;
  const simp = loop.filter((c, k) => {
    const p = loop[(k + loop.length - 1) % loop.length], n = loop[(k + 1) % loop.length];
    return !(p[0] === c[0] && c[0] === n[0]) && !(p[1] === c[1] && c[1] === n[1]);
  });
  if (simp.length < 4) return null;
  const poly: Point2D[] = simp.map(([i, j]) => ({ x: xs[i], y: ys[j] }));
  if (Math.sign(signedArea2(poly)) !== Math.sign(signedArea2(ring2D))) poly.reverse();
  return poly;
}

const _tiltCache = new WeakMap<object, boolean>();
/** En büyük toplam alanlı yüz normali (işaret: ilk sıfırdan farklı bileşen +). `tol`: önizlemede gürültüye karşı. */
export function largestFaceNormal(geo: any, tol = 0): THREE.Vector3 | null {
  if (!geo || typeof geo.getAttribute !== 'function') return null;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos) return null;
  const { cnt, at } = triIndexer(geo);
  const bins = new Map<string, { n: THREE.Vector3; a: number }>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let t = 0; t + 2 < cnt; t += 3) {
    a.fromBufferAttribute(pos, at(t)); b.fromBufferAttribute(pos, at(t + 1)); c.fromBufferAttribute(pos, at(t + 2));
    n.crossVectors(b.sub(a), c.sub(a));
    const area = n.length() / 2;
    if (area < 1e-6) continue;
    n.divideScalar(area * 2);
    const x0 = Math.abs(n.x) < 1e-6;
    if (n.x < -tol || (x0 && n.y < -tol) || (x0 && Math.abs(n.y) < 1e-6 && n.z < 0)) n.negate();
    const key = `${n.x.toFixed(2)},${n.y.toFixed(2)},${n.z.toFixed(2)}`;
    const e = bins.get(key);
    if (e) e.a += area; else bins.set(key, { n: n.clone(), a: area });
  }
  let best: { n: THREE.Vector3; a: number } | null = null;
  bins.forEach(e => { if (!best || e.a > best.a) best = e; });
  return best ? (best as { n: THREE.Vector3; a: number }).n.clone() : null;
}
/** VF-eğimli levha (eğilmiş gövde yüzünde): dönüş adımı yok ama DÖNMÜŞ kardeş gibi ele alınır. */
/** Gövdede eksen-dışı (eğik) ya da eğri yüz var mı (çizimle biçimlenmiş). */
const _shapedBodyCache = new WeakMap<THREE.BufferGeometry, boolean>();
export function isShapedBody(parent: { geometry?: THREE.BufferGeometry | null } | null | undefined): boolean {
  if (!parent?.geometry) return false;
  const geo = parent.geometry;
  let v = _shapedBodyCache.get(geo);
  if (v === undefined) {
    v = !!geo.userData?.brep && getFacesAndGroups(geo).groups.some(g => g.isCurved || !isFlatNormal(g.normal.clone().normalize(), 0.999 - Number.EPSILON));
    _shapedBodyCache.set(geo, v);
  }
  return v;
}
export function panelIsTiltedSlab(panel: any): boolean {
  // Eğri yüz paneli eğik levha değildir (dilimlenmiş silindir yüzü "en büyük yüz" oyununu şansa bırakır); kendi yoluyla çözülür.
  if (panel?.parameters?.curved) return false;
  const geo = panel?.geometry;
  if (!geo || typeof geo.getAttribute !== 'function') return false;
  const hit = _tiltCache.get(geo);
  if (hit !== undefined) return hit;
  let tilted = false;
  try {
    const best = largestFaceNormal(geo);
    if (best) tilted = !isFlatNormal(best, 0.999 - Number.EPSILON);
  } catch { tilted = false; }
  _tiltCache.set(geo, tilted);
  return tilted;
}

/** Sıfır olmayan dönüş adımı var mı (VF-eğimli levha da sayılır)? Ref dönüşte gerçek açı resolvedValue'dadır. */
export function panelHasRotation(panel: any): boolean {
  if (panelIsTiltedSlab(panel)) return true;
  const ops = panel?.__composedOps;
  if (Array.isArray(ops) && ops.some((o: any) => o?.kind === 'rotate' && Math.abs(o.angleRad || 0) > 1e-6)) return true;
  const ts = panel?.parameters?.transformSteps;
  const degOf = (st: any) => (typeof st?.resolvedValue === 'number' ? st.resolvedValue : (st?.value || 0));
  return Array.isArray(ts) && ts.some((st: any) => st?.type === 'rotate' && (Math.abs(degOf(st)) > 1e-6 || Math.abs(st?.value || 0) > 1e-6));
}

// Serbest bölge: geometri tam çokgen farkından (tırtıksız), grid yalnız karar verir.

export interface FreeRegionResult {
  u: THREE.Vector3; v: THREE.Vector3; planeN: number;
  ring2D: Point2D[]; footprints: Point2D[][]; touchingSiblingIds: string[];
  uMin: number; vMin: number; cw: number; ch: number; nx: number; ny: number;
  reach: Uint8Array; anchor: Point2D;
  polygon: Point2D[];
  /** Her ayak izinin sahibi: panel id (ilk parça) ya da `${id}#k` (ek parçalar). */
  footprintIds: (string | null)[];
  /** Kardeş ayak izine göre taraf (id → ±1); VF'de saklanır, regen'e geri geçer. */
  sideRelations: Record<string, number>;
}

/** @param prevRegionCorners önceki VF çokgeni (bölge taraf değiştirmesin).
 *  @param storedSideRelations ilk temas tarafı. @param fitFaceShape true → çapadan dolan bölgenin tam şekli. */
export function computeFreeRegionLocal(
  contourCorners: THREE.Vector3[], normalLocal: THREE.Vector3, seedLocal: THREE.Vector3,
  siblingPanels: any[], parentWorldToLocal: THREE.Matrix4, parentShapeId?: string,
  prevRegionCorners?: THREE.Vector3[], storedSideRelations?: Record<string, number>, fitFaceShape?: boolean
): FreeRegionResult | null {
  if (contourCorners.length < 3) return null;
  const nrm = normalLocal.clone().normalize();
  const { u, v } = getFacePlaneAxes(nrm);
  const ring2D = contourCorners.map(c => toUV(c, u, v));
  const planeN = contourCorners[0].dot(nrm);

  const footprints: Point2D[][] = [];
  const fpRotated: boolean[] = [];
  const fpIds: (string | null)[] = [];
  // Kalınlık şeridi: yüzü dik kesen düz kardeşin izi; basma düzlemi şeridin UZUN kenarıdır, kısa kenar panelin ucu.
  const fpStrip: boolean[] = [];
  const touchingSiblingIds: string[] = [];
  const notches: Point2D[][] = [];
  for (const panel of siblingPanels) {
    if (parentShapeId && panel?.parameters?.parentShapeId && panel.parameters.parentShapeId !== parentShapeId) continue;
    const pieces = panelFootprintsInParentLocal(panel, parentWorldToLocal, nrm, planeN, u, v);
    if (!pieces || pieces.length === 0) continue;
    // ÇENTİK İZİ (`__notch`): kenarın yalnız bir kısmını tutan parça (baza, dikey kayıt) basma düzlemine girmez — yoksa yanı BOYDAN BOYA
    // keserdi. İzi, çözülen bölgeden aşağıda düşülür: yan panel yalnız o iz kadar çentiklenir.
    if (panel.__notch === true) { notches.push(...pieces); if (panel.id) touchingSiblingIds.push(panel.id); continue; }
    const rotated = panelHasRotation(panel);
    // Geometrinin en ince ekseni: yoksa extrude'la kalınlaşmış rafın izi şerit sayılmaz, basma-düzlemi kesimi düşer.
    const th = effectiveSlabThickness(panel);
    pieces.forEach((fp, k) => {
      footprints.push(fp);
      const b = bbox2(fp);
      const mn = Math.min(b.x1 - b.x0, b.y1 - b.y0), mx = Math.max(b.x1 - b.x0, b.y1 - b.y0);
      fpStrip.push(mn <= th * 1.5 + 0.5 && mx >= 2 * mn);
      // Dönmüş kardeş: uzak-teğet kırpması; gerçek eğik kesimi PanelEngine'deki dönüş-kesimi yapar.
      fpRotated.push(rotated);
      const pid = panel?.id ?? null;
      fpIds.push(pid ? (k === 0 ? pid : `${pid}#${k}`) : null);
    });
    if (panel.id) touchingSiblingIds.push(panel.id);
  }

  const res = solveFreeRegionMemo({
    ring2D, nrm, u, v, planeN, footprints, fpRotated, fpIds, fpStrip, touchingSiblingIds,
    seedU: seedLocal.dot(u), seedV: seedLocal.dot(v),
    prev2D: prevRegionCorners && prevRegionCorners.length >= 3 ? prevRegionCorners.map(c => toUV(c, u, v)) : undefined,
    storedSideRelations, fitFaceShape: !!fitFaceShape,
  });
  if (!notches.length || !res || res.polygon.length < 3) return res;
  // Çentik: eksen-hizalı bölgeden dikdörtgen izler düşülür (tohumun kaldığı parça). Çözülemezse (eğik bölge / tohum izin içinde) bölge
  // olduğu gibi kalır — motorun son geçişteki iç içe geçme kesimi katıyı yine keser.
  const seed2 = { x: seedLocal.dot(u), y: seedLocal.dot(v) };
  const cut = rectilinearFreeRegion(res.polygon, notches, seed2, 0) ?? (rectilinearInput(res.polygon, notches) ? null : polygonFreeRegion(res.polygon, notches, seed2));
  return cut && cut.length >= 3 ? { ...res, polygon: cut } : res;
}

interface FreeRegionInput {
  ring2D: Point2D[]; nrm: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3; planeN: number;
  footprints: Point2D[][]; fpRotated: boolean[]; fpIds: (string | null)[]; fpStrip: boolean[];
  touchingSiblingIds: string[]; seedU: number; seedV: number; prev2D?: Point2D[];
  storedSideRelations?: Record<string, number>; fitFaceShape: boolean;
}

// Çözüm girdilerin saf fonksiyonudur; rebuild her panelden sonra tüm VF'leri yeniden hesapladığı için önbelleklenir.
const _regionMemo = new Map<string, FreeRegionResult>();
for (const c of [_regionMemo]) sceneCaches.add(c);
const REGION_MEMO_MAX = 400;
function regionKey(q: FreeRegionInput): string {
  const P = (pts: Point2D[]) => pts.map(p => `${p.x},${p.y}`).join(';');
  return [
    P(q.ring2D), `${q.nrm.x},${q.nrm.y},${q.nrm.z}`, q.planeN,
    q.footprints.map(P).join('|'), q.fpRotated.join(','), q.fpIds.join(','), q.fpStrip.join(','),
    q.touchingSiblingIds.join(','), q.seedU, q.seedV, q.prev2D ? P(q.prev2D) : '-',
    q.storedSideRelations ? JSON.stringify(q.storedSideRelations) : '-', q.fitFaceShape ? 1 : 0,
  ].join('#');
}
function solveFreeRegionMemo(q: FreeRegionInput): FreeRegionResult {
  const key = regionKey(q);
  let r = _regionMemo.get(key);
  if (!r) {
    r = solveFreeRegion(q);
    if (_regionMemo.size >= REGION_MEMO_MAX) _regionMemo.delete(_regionMemo.keys().next().value as string);
    _regionMemo.set(key, r);
  }
  // Çağıranlar sonucu VF'ye yazar — paylaşılan kapsayıcılar kopyalanır.
  return { ...r, polygon: [...r.polygon], footprints: [...r.footprints], footprintIds: [...r.footprintIds], touchingSiblingIds: [...r.touchingSiblingIds],
    sideRelations: { ...r.sideRelations }, reach: r.reach.slice(), anchor: { ...r.anchor }, ring2D: [...r.ring2D] };
}

/** Uzak-teğet kırpma: kenar hull'un en uzak noktasının 1 mm içine ötelenir (dışarıda kırpılırsa kıymık kalır). */
function farTangentEdge(fp: Point2D[], a: Point2D, b: Point2D, anchorPt: Point2D): [Point2D, Point2D] {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1e-9;
  let nX = dy / len, nY = -dx / len;      // sağ normal
  if (nX * (anchorPt.x - a.x) + nY * (anchorPt.y - a.y) > 0) { nX = -nX; nY = -nY; }
  let w = 0;
  for (const q of fp) { const dpr = nX * (q.x - a.x) + nY * (q.y - a.y); if (dpr > w) w = dpr; }
  const off = w - 1.0;
  return [{ x: a.x + nX * off, y: a.y + nY * off }, { x: b.x + nX * off, y: b.y + nY * off }];
}

function solveFreeRegion(q: FreeRegionInput): FreeRegionResult {
  const { ring2D, u, v, planeN, footprints, fpRotated, fpIds, fpStrip, touchingSiblingIds, storedSideRelations, fitFaceShape } = q;

  const rb = bbox2(ring2D);
  const uMin = rb.x0, vMin = rb.y0;
  const uSpan = Math.max(rb.x1 - rb.x0, 1e-6), vSpan = Math.max(rb.y1 - rb.y0, 1e-6);
  const cell = Math.min(20, Math.max(2, Math.max(uSpan, vSpan) / 140));
  const nx = Math.min(240, Math.max(1, Math.ceil(uSpan / cell)));
  const ny = Math.min(240, Math.max(1, Math.ceil(vSpan / cell)));
  const cw = uSpan / nx, ch = vSpan / ny;
  const cellPt = (i: number, j: number): Point2D => ({ x: uMin + (i + 0.5) * cw, y: vMin + (j + 0.5) * ch });
  const cellOf = (x: number, y: number): [number, number] => [
    Math.max(0, Math.min(nx - 1, Math.floor((x - uMin) / cw))), Math.max(0, Math.min(ny - 1, Math.floor((y - vMin) / ch)))];

  const PX = new Float64Array(nx), PY = new Float64Array(ny);
  for (let i = 0; i < nx; i++) PX[i] = uMin + (i + 0.5) * cw;
  for (let j = 0; j < ny; j++) PY[j] = vMin + (j + 0.5) * ch;
  const pipRing = makePip(ring2D);
  const inRing = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (pipRing(PX[i], PY[j])) inRing[j * nx + i] = 1;
  const fpPips = footprints.map(makePip);
  const freeMask = (pips: Array<(x: number, y: number) => boolean>) => {
    const m = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (inRing[j * nx + i] && !pips.some(pip => pip(PX[i], PY[j]))) m[j * nx + i] = 1;
    }
    return m;
  };
  const free = freeMask(fpPips);
  const nearestFree = (ti: number, tj: number, pred?: (i: number, j: number) => boolean): [number, number, number] => {
    let bd = Infinity, bi = -1, bj = -1, count = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (!free[j * nx + i] || (pred && !pred(i, j))) continue;
      count++;
      const dd = (i - ti) * (i - ti) + (j - tj) * (j - tj);
      if (dd < bd) { bd = dd; bi = i; bj = j; }
    }
    return [bi, bj, count];
  };

  const cu = q.seedU, cv = q.seedV;
  let [ci, cj] = cellOf(cu, cv);
  let continuityChosen = false;
  let continuityConnected = false; // tek-bileşenli süreklilik (doğrulama gevşetilir)
  let relationChosen = false;      // kayıtlı bağ ilişkisi uygulandı (doğrulama gevşetilir)

  // Öncelik 1 — yarı-düzlem kısıtları: kayıtlı taraf işaretleri, yoksa seed'den; engel sıçrasa da panel kısıt tarafında kalır.
  {
    const seedPt = cellPt(ci, cj);
    const constraints: Array<{ fr: { c: Point2D; p: Point2D }; sign: number }> = [];
    for (let f = 0; f < footprints.length; f++) {
      const id = fpIds[f];
      if (!id) continue;
      const fr = canonicalStripFrame(footprints[f]);
      let sgn: number | undefined;
      const stored = storedSideRelations?.[id];
      if (stored === 1 || stored === -1) sgn = stored;
      if (sgn === undefined) { const s = stripSide(seedPt, fr); if (Math.abs(s) > 1e-6) sgn = s > 0 ? 1 : -1; }
      if (sgn !== undefined) constraints.push({ fr, sign: sgn });
    }
    if (constraints.length > 0) {
      const satisfies = (i: number, j: number) => { const pt = cellPt(i, j); return constraints.every(k => stripSide(pt, k.fr) * k.sign >= 0); };
      const [bi, bj] = nearestFree(ci, cj, satisfies);
      if (bi >= 0) {
        ci = bi; cj = bj;
        relationChosen = true;
      } else {
        // Taraf sözleşmesi MUTLAK: kısıtı sağlayan serbest hücrelerin merkezine en yakın hücreye gidilir.
        let sumI = 0, sumJ = 0, cnt = 0;
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (free[j * nx + i] && satisfies(i, j)) { sumI += i; sumJ += j; cnt++; }
        const [fbi, fbj] = cnt > 0 ? nearestFree(sumI / cnt, sumJ / cnt, satisfies) : [-1, -1, 0];
        if (fbi >= 0) {
          ci = fbi; cj = fbj;
          relationChosen = true;
        }
      }
    }
  }

  // ÖNCELİK 2 — bölge sürekliliği (önceki VF ile en çok örtüşen bileşen).
  if (!relationChosen && q.prev2D) {
    const prev2D: Point2D[] = q.prev2D;
    const label = new Int32Array(nx * ny).fill(-1);
    let nComp = 0;
    for (let s = 0; s < nx * ny; s++) if (free[s] && label[s] === -1) flood4(free, nx, ny, s, label, nComp++);
    if (nComp > 1) {
      const overlap = new Array<number>(nComp).fill(0);
      const bestCell = new Array<number>(nComp).fill(-1);
      const bestD = new Array<number>(nComp).fill(Infinity);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if (!free[k]) continue;
        const L = label[k];
        if (isPointInsidePolygon(cellPt(i, j), prev2D)) overlap[L]++;
        const dd = (i - ci) * (i - ci) + (j - cj) * (j - cj);
        if (dd < bestD[L]) { bestD[L] = dd; bestCell[L] = k; }
      }
      let bl = -1, bo = 0;
      for (let L = 0; L < nComp; L++) if (overlap[L] > bo) { bo = overlap[L]; bl = L; }
      if (bl >= 0 && bestCell[bl] >= 0) {
        ci = bestCell[bl] % nx; cj = (bestCell[bl] / nx) | 0;
        continuityChosen = true;
      }
    } else if (nComp === 1 && footprints.length > 0) {
      // Tek bileşen (şerit kenara ulaşmıyor): kırpma tarafını çapa belirler → çapa önceki bölgenin merkezine taşınır.
      let pcx = 0, pcy = 0;
      for (const p of prev2D) { pcx += p.x; pcy += p.y; }
      const [pi, pj] = cellOf(pcx / prev2D.length, pcy / prev2D.length);
      const [bi, bj] = nearestFree(pi, pj, (i, j) => isPointInsidePolygon(cellPt(i, j), prev2D));
      if (bi >= 0) {
        ci = bi; cj = bj;
        continuityChosen = true;
        continuityConnected = true;
      }
    }
  }
  if (!relationChosen && !continuityChosen && !free[cj * nx + ci]) {
    const [bi, bj] = nearestFree(ci, cj);
    if (bi >= 0) { ci = bi; cj = bj; }
  }
  const reach = new Uint8Array(nx * ny);
  if (free[cj * nx + ci]) flood4(free, nx, ny, cj * nx + ci, reach);
  // Yüz tamamen doluysa bölge boş döner (eskiden tam kontur dönüp var olan panelin üstüne ikinci panel konuyordu).
  if (!free[cj * nx + ci]) {
    const finalAnchor0 = cellPt(ci, cj);
    return { u, v, planeN, ring2D, footprints, footprintIds: fpIds, touchingSiblingIds, uMin, vMin, cw, ch, nx, ny, reach, anchor: finalAnchor0, polygon: [], sideRelations: {} };
  }

  // Engel = yalnız çapanın eriştiği bölgeye bitişik iz (yarım-düzlem sonsuz; uzak iz bu bölmeyi de keserdi).
  const nearReach = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!reach[j * nx + i]) continue;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b = j + dj;
      if (a >= 0 && b >= 0 && a < nx && b < ny) nearReach[b * nx + a] = 1;
    }
  }
  const blocking: Point2D[][] = [], blockingRotated: boolean[] = [], blockingStrip: boolean[] = [];
  for (let f = 0; f < footprints.length; f++) {
    const pip = fpPips[f];
    let blocks = false;
    for (let j = 0; j < ny && !blocks; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (inRing[k] && nearReach[k] && pip(PX[i], PY[j])) { blocks = true; break; }
    }
    if (blocks) { blocking.push(footprints[f]); blockingRotated.push(fpRotated[f]); blockingStrip.push(fpStrip[f]); }
  }

  const anchorPt = cellPt(ci, cj);
  const rotPips = blocking.map((fp, f) => (blockingRotated[f] ? makePip(fp) : null)).filter(Boolean) as Array<(x: number, y: number) => boolean>;
  const inRot = new Uint8Array(nx * ny);
  if (rotPips.length) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    for (const pip of rotPips) if (pip(PX[i], PY[j])) { inRot[j * nx + i] = 1; break; }
  }
  const gridCount = (poly: Point2D[]) => {
    const pip = makePip(poly);
    let total = 0, inside = 0, stray = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const isIn = pip(PX[i], PY[j]);
      if (reach[k]) { total++; if (isIn) inside++; }
      else if (isIn && inRing[k] && !inRot[k]) stray++;
    }
    return { total, inside, stray };
  };
  const scoreOf = (poly: Point2D[]): number => { if (poly.length < 3) return -Infinity; const c = gridCount(poly); return c.inside - 3 * c.stray; };
  const scorePoly = (poly: Point2D[]): { cover: number; leak: number } => {
    const { total, inside, stray } = gridCount(poly);
    return { cover: total > 0 ? inside / total : 0, leak: total > 0 ? stray / total : 1 };
  };
  /** Konveks ayak izini, çapaya göre DIŞARIDA kalınan kenarların en iyi (grid) skorlu yarım-düzlemiyle keser. */
  const clipByFootprint = (poly: Point2D[], fp: Point2D[], rotated: boolean, allowEdge?: (k: number) => boolean): Point2D[] | null => {
    let best: Point2D[] | null = null, bestScore = -Infinity;
    for (let k = 0; k < fp.length; k++) {
      let a = fp[k], b = fp[(k + 1) % fp.length];
      if (cross2(a, b, anchorPt) >= -1e-9) continue;          // çapa bu kenara göre dışarıda değil
      if (allowEdge && !allowEdge(k)) continue;
      if (rotated) [a, b] = farTangentEdge(fp, a, b, anchorPt);
      const cand = clipByHalfPlane(poly, a, b);
      const sc = scoreOf(cand);
      if (sc > bestScore) { bestScore = sc; best = cand; }
    }
    return best && best.length >= 3 ? best : null;
  };

  // Basma düzlemi: basan basılanı büyük yüzünün düzlemiyle keser, ucuyla değil (uç kesimi yalnız "yüzeyin şeklini al"da).
  let pressedCutApplied = false;
  let exact: Point2D[] = ring2D;
  for (let f = 0; f < blocking.length; f++) {
    const fp = blocking[f];
    let pressEdges: Set<number> | null = null;
    if (!fitFaceShape && !blockingRotated[f] && blockingStrip[f]) {
      const fr = canonicalStripFrame(fp);           // fr.p ⟂ en uzun kenar
      const cand = new Set<number>();
      for (let k = 0; k < fp.length; k++) {
        const a = fp[k], b = fp[(k + 1) % fp.length];
        const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
        if (L < 1e-6 || cross2(a, b, anchorPt) >= -1e-9) continue;
        if (Math.abs((dx / L) * fr.p.x + (dy / L) * fr.p.y) < 0.2) cand.add(k); // uzun eksene paralel
      }
      if (cand.size > 0) pressEdges = cand;
    }
    const best = clipByFootprint(exact, fp, blockingRotated[f], pressEdges ? (k => pressEdges!.has(k)) : undefined);
    if (best) {
      exact = best;
      if (pressEdges) pressedCutApplied = true;
    }
  }

  let polygon = ring2D;
  // İçbükey kurtarma: yarım-düzlem sonucu reach'in belirgin kısmını kaybettiyse kesin dikdörtgensel bölge (basma düzleminde atlanır).
  const skipConcaveRecovery = pressedCutApplied && isConvexPolygon2D(ring2D);
  if (exact.length >= 3 && blocking.length > 0 && !blockingRotated.some(Boolean) && !skipConcaveRecovery) {
    const hp = scorePoly(exact);
    if (hp.cover < 0.95) {
      // Eksen-hizalı değilse (eğri / eğik kontur, eğik uçlu iz) kesin çokgen farkı: yoksa içbükey yüzde panel basma düzleminin gerisindeki
      // şeritte kalıyordu (yay önlü köşe dolabının tabanı — vurgu bütün tabanı gösterirken).
      const rl = rectilinearFreeRegion(ring2D, blocking, anchorPt) ?? (rectilinearInput(ring2D, blocking) ? null : polygonFreeRegion(ring2D, blocking, anchorPt));
      if (rl) {
        const rs = scorePoly(rl);
        if (rs.cover >= 0.9 && rs.leak <= 0.1 && rs.cover > hp.cover) exact = rl;
      }
    }
  }

  if (exact.length >= 3 && blocking.length > 0) {
    let total = 0;
    for (let k = 0; k < nx * ny; k++) if (reach[k]) total++;
    const { cover, leak } = scorePoly(exact);
    // Tek-bileşen süreklilik / ilişki / basma kesimi reach'in bir kısmını bilerek bırakır → kapsama eşiği gevşer.
    const coverMin = (continuityConnected || relationChosen || pressedCutApplied) ? 0.25 : 0.9;
    if (total > 0 && cover >= coverMin && leak <= 0.1) polygon = exact;
    else {
      // GÜVENLİ YEDEK (tam kontur yan panellerin içine girer): çapayı içeren, engellere girmeyen en geniş dikdörtgen.
      let rx0 = rb.x0, rx1 = rb.x1, ry0 = rb.y0, ry1 = rb.y1;
      const EPS = 1e-6;
      for (let f = 0; f < blocking.length; f++) {
        if (blockingRotated[f]) continue;            // dönmüş şerit: açılı, dikdörtgen kırpmaya uygun değil
        const fb = bbox2(blocking[f]);
        if (anchorPt.y > fb.y0 - EPS && anchorPt.y < fb.y1 + EPS) {
          if (fb.x1 <= anchorPt.x + EPS && fb.x1 > rx0) rx0 = fb.x1;
          if (fb.x0 >= anchorPt.x - EPS && fb.x0 < rx1) rx1 = fb.x0;
        }
        if (anchorPt.x > fb.x0 - EPS && anchorPt.x < fb.x1 + EPS) {
          if (fb.y1 <= anchorPt.y + EPS && fb.y1 > ry0) ry0 = fb.y1;
          if (fb.y0 >= anchorPt.y - EPS && fb.y0 < ry1) ry1 = fb.y0;
        }
      }
      // Dikdörtgen de çıkmazsa tam kontur kalır.
      if (rx1 - rx0 > 0.5 && ry1 - ry0 > 0.5) {
        const rect: Point2D[] = [{ x: rx0, y: ry0 }, { x: rx1, y: ry0 }, { x: rx1, y: ry1 }, { x: rx0, y: ry1 }];
        const rs = scorePoly(rect);
        // Taşmayan kırpılmış poligon, kapsaması düşük değilse dar dikdörtgene tercih edilir (alakasız paneller kısalmasın).
        const exactSafe = leak <= 0.1 && exact.length >= 3;
        polygon = exactSafe && (!(rs.leak <= 0.1) || cover >= rs.cover) ? exact : rect;
      }
    }
  }

  // Yüzeyin şeklini al: çapadan dolan bölgenin tamamı; eksen-hizalıysa kesin, değilse grid + oturtma. Doğrulanmazsa mod-kapalı sonuç.
  if (fitFaceShape) {
    const straight: Point2D[][] = [], rotatedFps: Point2D[][] = [];
    for (let f = 0; f < blocking.length; f++) (blockingRotated[f] ? rotatedFps : straight).push(blocking[f]);
    let shapePoly: Point2D[] | null = straight.length === 0 ? ring2D.map(p => ({ ...p })) : rectilinearFreeRegion(ring2D, straight, anchorPt, 0);
    // Eğri / eğik kontur: kesin çokgen farkı (köşeler konturun kendi köşeleri). Izgaradan oturtma yalnız o da çözemezse (ada iz).
    if (!shapePoly) {
      const ex = polygonFreeRegion(ring2D, straight, anchorPt);
      if (ex && ex.length >= 3) { const es = scorePoly(rotatedFps.reduce((p, fp) => clipByFootprint(p, fp, true) ?? p, ex)); if (es.leak <= 0.1 && es.cover >= 0.9) shapePoly = ex; }
    }
    if (!shapePoly) {
      // Genel yol (eğik kontur / eksen-hizasız engel); dönmüş şeritler burada engel sayılmaz.
      const free2 = freeMask(straight.map(makePip));
      const reach2 = new Uint8Array(nx * ny);
      if (free2[cj * nx + ci]) flood4(free2, nx, ny, cj * nx + ci, reach2);
      const traced = traceReachBoundary(reach2, nx, ny, uMin, vMin, cw, ch);
      if (traced.length >= 3) shapePoly = fitTracedPolygonToSources(traced, [ring2D, ...straight], Math.max(cw, ch) * 1.6);
    }
    if (shapePoly && shapePoly.length >= 3) {
      for (const fp of rotatedFps) { const best = clipByFootprint(shapePoly, fp, true); if (best) shapePoly = best; }
      const ss = scorePoly(shapePoly);
      if (ss.leak <= 0.1 && ss.cover >= 0.9) polygon = shapePoly;
    }
  }

  const finalAnchor = cellPt(ci, cj);
  const sideRelations: Record<string, number> = {};
  for (let f = 0; f < footprints.length; f++) {
    const id = fpIds[f];
    if (!id) continue;
    const s = stripSide(finalAnchor, canonicalStripFrame(footprints[f]));
    if (Math.abs(s) > 1e-6) sideRelations[id] = s > 0 ? 1 : -1;
  }

  return {
    u, v, planeN, ring2D, footprints, footprintIds: fpIds, touchingSiblingIds, uMin, vMin, cw, ch, nx, ny, reach, anchor: finalAnchor, polygon, sideRelations,
  };
}

// ══════════════════════════════════════════════ 3. PANEL İŞLEM ADIMLARI ══════════════════════════════════════════════
// Tek kaynak: parameters.transformSteps + extrudeSteps; PanelEngine her rebuild'de sıfırdan üretir, burada yalnız adım yazılır.
// Eksen panel-yerel, pivot / nişan VF'ye oransal; ref bağları her rebuild'de güncel geometriden (value yedek).

type UpdateShape = (id: string, updates: Partial<Shape>) => void;

export interface MoveTransformStep {
  id: string;
  type: 'move';
  axis: AxisDir;
  value: number;
  timestamp: number;
  /** DYN taşımada oluşturma anındaki VF açıklığı → değer açıklık oranıyla ölçeklenir. */
  anchor?: { faceSpanAlongAxis: number; [k: string]: unknown };
  isFixed?: boolean;
  fixedRef?: number;
  refTargetPanelId?: string;
  refSourceFrac?: Vec3;
  /** REF taşımada seçilen kaynak nokta (dünya). Motor ilk çözümde KENDİ kutusuna oranlayıp `refSourceFrac` yazar ve bunu siler. */
  refSourcePoint?: Vec3;
  refTargetFrac?: Vec3;
  _refAxisVec?: Vec3;
  _refDist?: number;
}

export interface RotateTransformStep {
  id: string;
  type: 'rotate';
  axis: AxisLetter;
  axisVec?: Vec3;
  /** Derece. REF adımında yalnız yedek; gerçek açı resolvedValue. */
  value: number;
  pivot: Vec3;
  pivotVfFrac?: Vec3;
  timestamp: number;
  refTargetPanelId?: string;
  refTargetFaceGroupIndex?: number;
  refTargetFaceNormal?: Vec3;
  refTargetFacePoint?: Vec3;
  refArmVertex?: Vec3;
  refArmVfFrac?: Vec3;
  resolvedValue?: number;
}

export type TransformStep = MoveTransformStep | RotateTransformStep;

export interface ExtrudeStep {
  id: string;
  faceNormal: Vec3;
  faceCenter: Vec3;
  axisLabel: string;
  value: number;
  isFixed: boolean;
  timestamp: number;
  samplePoint?: Vec3;
  refShapeId?: string;
  refFaceGroupIndex?: number;
  refNormalWorld?: Vec3;
  refPointWorld?: Vec3;
  /** Referans EĞRİ (bombeli) yüz: Extrude'da uç o yüzeyin şeklini alır, Dimensions edit'te düz uç yüzeye İLK değdiği yerde durur. */
  refCurved?: boolean;
  /** Yalnız rebuild anında (kalıcı değil): referansın çözülen düzlemi. */
  refPlaneCenterLocal?: Vec3;
  refPlaneNormalLocal?: Vec3;
  /** Yalnız rebuild anında: eğri referans yüzeyi — üçgenleri (panel çerçevesinde), sahibinin katısı, sahibi gövde mi. */
  refSurface?: { tris: Float64Array; solid: Shape3D; body: boolean };
  resolvedValue?: number;
  /** OK modu adımı: her rebuild'de bu eksen yönündeki EN DIŞ yüze uygulanır (aynı ok tekrar tıklanınca değer toplanır). */
  outer?: boolean;
  /** Çizim sonrası adım (`postExtrudeSteps`): çizim uygulanmış katının yüzüne; yalnız katı / görünüm (komşular tepki vermez). */
  afterSketch?: boolean;
  /** DIMENSIONS EDIT adımı: yüz OLDUĞU GİBİ (eğikse eğik) kendi düzlemine paralel oynar, komşu yüzler kendi düzlemlerinde yeni düzleme kadar
   *  uzar / kısalır → yeni yüz oluşmaz (`planeMoveTool`). Fixed ölçüsü kutudan değil yüz NORMALİ boyunca; ref ucu pahlanmaz. */
  plane?: boolean;
}

/** Panelin güncel store kopyası (komut, bayat prop yerine bunu kullanır). */
const freshShape = (panel: Shape): Shape => shapeById(panel.id) || panel;

async function commitAndRebuild(panel: Shape, patch: Record<string, unknown>, updateShape: UpdateShape): Promise<boolean> {
  updateShape(panel.id, { parameters: { ...panel.parameters, ...patch } } as any);
  const parentId = (panel.parameters as any)?.parentShapeId as string | undefined;
  if (parentId) await requestRebuild(parentId, { changedPanelId: panel.id, orderChanged: false });
  return true;
}

export function getUnifiedSteps(panel: Shape): TransformStep[] {
  const t: TransformStep[] = Array.isArray(panel.parameters?.transformSteps) ? [...panel.parameters.transformSteps] : [];
  return t.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
}

const commitSteps = (panel: Shape, steps: TransformStep[], updateShape: UpdateShape) => {
  if (steps.some(s => s.type === 'rotate')) freezeCutters(panel);
  return commitAndRebuild(panel, { transformSteps: steps }, updateShape);
};
/** Panel döndürülmeden önce: gövdedeki kapak / arkalık gruplarına, onları ŞU AN kesen açılı paneller yazılır (bkz. DoorGroup.cutBy). */
function freezeCutters(panel: Shape): void {
  const st = useAppStore.getState(), bodyId = panel.parameters?.parentShapeId as string | undefined;
  const open = (g: { shapeId: string; cutBy?: string[] }) => g.shapeId === bodyId && !g.cutBy;
  if (!bodyId || !(st.doorGroups.some(open) || st.backGroups.some(open))) return;
  const cutBy = st.shapes.filter(p => p.type === 'panel' && p.parameters?.parentShapeId === bodyId && panelHasRotation(p)).map(p => String(p.parameters?.virtualFaceId));
  const put = <G extends { shapeId: string; cutBy?: string[] }>(list: G[]): G[] => list.map(g => (open(g) ? { ...g, cutBy } : g));
  useAppStore.setState({ doorGroups: put(st.doorGroups), backGroups: put(st.backGroups) });
}
/** Adımı sıralı listenin sonuna ekler ve rebuild tetikler. */
const appendStep = (panel: Shape, step: TransformStep, updateShape: UpdateShape) =>
  commitSteps(panel, [...getUnifiedSteps(panel), step], updateShape);

export function stepRefTargets(panel: any): { extrude: Set<string>; move: Set<string>; rotate: Set<string>; /** çizim sonrası extrude ref'leri: yalnız üretim sırası */ post: Set<string> } {
  const extrude = new Set<string>(), move = new Set<string>(), rotate = new Set<string>(), post = new Set<string>();
  const p = panel?.parameters;
  if (Array.isArray(p?.extrudeSteps)) for (const s of p.extrudeSteps) if (s?.refShapeId) extrude.add(s.refShapeId);
  if (Array.isArray(p?.postExtrudeSteps)) for (const s of p.postExtrudeSteps) if (s?.refShapeId) post.add(s.refShapeId);
  if (Array.isArray(p?.transformSteps)) for (const s of p.transformSteps) {
    if (!s?.refTargetPanelId) continue;
    if (s.type === 'move') move.add(s.refTargetPanelId);
    else if (s.type === 'rotate') rotate.add(s.refTargetPanelId);
  }
  return { extrude, move, rotate, post };
}

// Motorla AYNI kural: move o anki dönüş çerçevesinin ekseninde ilerler.
export function applyTransformSteps(basePosition: Vec3, baseRotation: Vec3, steps: TransformStep[]): { position: Vec3; rotation: Vec3 } {
  let pos = new THREE.Vector3(...basePosition);
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(...baseRotation, 'XYZ'));
  for (const s of steps) {
    if (s.type === 'move') {
      if (s._refAxisVec && s._refDist) pos.add(new THREE.Vector3(...s._refAxisVec).multiplyScalar(s._refDist));
      else pos.add(axisDirToVec(s.axis).applyQuaternion(quat).multiplyScalar(s.value));
    } else {
      const axis = s.axisVec ? new THREE.Vector3(...s.axisVec).normalize() : axisLetterVec(s.axis);
      const worldAxis = axis.applyQuaternion(quat).normalize();
      const deg = typeof s.resolvedValue === 'number' ? s.resolvedValue : s.value;
      const q = new THREE.Quaternion().setFromAxisAngle(worldAxis, (deg * Math.PI) / 180);
      quat.premultiply(q);
      const pivot = new THREE.Vector3(...s.pivot);
      pos = pivot.clone().add(pos.sub(pivot).applyQuaternion(q));
    }
  }
  return { position: vec3(pos), rotation: vec3(new THREE.Euler().setFromQuaternion(quat, 'XYZ')) };
}

export interface PanelMoveParams { panelShape: Shape; axis: AxisDir; value: number; updateShape: UpdateShape }

/** DYN: yüze göre ofset, yüz büyüyünce açıklık oranında ölçeklenir. FIXED: parent çerçevesinde MUTLAK konum. */
export const executePanelMove = (p: PanelMoveParams) => addMoveStep(p, false);
export const executePanelMoveFixed = (p: PanelMoveParams) => addMoveStep(p, true);

async function addMoveStep({ panelShape, axis, value, updateShape }: PanelMoveParams, isFixed: boolean): Promise<boolean> {
  if (Math.abs(value) < 0.001) return false;
  const fresh = freshShape(panelShape);
  const steps = getUnifiedSteps(fresh);
  const vf = vfOfPanel(fresh);
  const now = Date.now();
  let anchor: MoveTransformStep['anchor'];
  if (vf && vf.vertices.length >= 3) {
    const span = spanAlong(vf.vertices, axisIndexOf(axis));
    if (span >= 1) anchor = { faceSpanAlongAxis: span };
  }
  // FIXED çıpası yalnız henüz dönüş adımı yoksa (ham konum dönmemiş çerçevede geçerli).
  let fixedRef: number | undefined;
  if (isFixed && vf && !steps.some(s => s.type === 'rotate')) {
    const r = vfRawMinAlong(vf, axis);
    if (r !== null) fixedRef = r;
  }
  const step: MoveTransformStep = {
    id: `step-${now}`, type: 'move', axis, value, timestamp: now,
    ...(isFixed ? { isFixed: true } : {}), ...(fixedRef !== undefined ? { fixedRef } : {}), ...(anchor ? { anchor } : {}),
  };
  return commitSteps(fresh, [...steps, step], updateShape);
}

/** REF taşıma: köşeler şekillerinin dünya kutusunda ORANSAL saklanır → hedef boyutlanınca bağ yeniden çözülür. */
async function executePanelMoveRef(
  panelShape: Shape, sourceVertex: Vec3, targetPanelId: string, targetVertex: Vec3, updateShape: UpdateShape,
): Promise<boolean> {
  const d = new THREE.Vector3(...targetVertex).sub(new THREE.Vector3(...sourceVertex));
  const dist = d.length();
  if (dist < 0.001) return false;
  const axis = dominantAxisLabel(d).toLowerCase() as AxisDir;
  const fresh = freshShape(panelShape);
  const target = shapeById(targetPanelId);
  const tgtBox = target ? worldBboxOf(target, target.geometry) : null;
  const refTargetFrac = tgtBox ? fracInBox(tgtBox, targetVertex) : undefined;
  const now = Date.now();
  // Kaynak nokta ORAN olarak burada hesaplanmaz: motor adımı çözerken levhanın o andaki kutusunu kullanır (extrude / kesim / çizim ÖNCESİ);
  // oran son geometrinin kutusundan alınınca çizimle biçimlenmiş ya da extrude edilmiş panel seçilen köşeden değil kutu köşesinden taşınıyordu.
  const step: MoveTransformStep = {
    id: `step-${now}`, type: 'move', axis, value: round1(dist), timestamp: now, refTargetPanelId: targetPanelId,
    refSourcePoint: sourceVertex, ...(refTargetFrac ? { refTargetFrac } : {}),
    _refAxisVec: [d.x / dist, d.y / dist, d.z / dist], _refDist: dist,
  };
  return appendStep(fresh, step, updateShape);
}

export interface PanelRotateParams { panelShape: Shape; axis: AxisLetter; value: number; pivot: Vec3; updateShape: UpdateShape }

export async function executePanelRotate({ panelShape, axis, value, pivot, updateShape }: PanelRotateParams): Promise<boolean> {
  if (Math.abs(value) < 0.001) return false;
  const fresh = freshShape(panelShape);
  const vf = vfOfPanel(fresh);
  const now = Date.now();
  const step: RotateTransformStep = {
    id: `step-${now}`, type: 'rotate', axis, axisVec: vf?.normal ? mapAxisToVfLocal(vf, axis) : undefined,
    value, pivot, pivotVfFrac: vf?.normal ? vfFracOfPoint(vf, pivot) : undefined, timestamp: now,
  };
  return appendStep(fresh, step, updateShape);
}

/** REF dönüş: nişan noktası referans yüzün düzlemine değene kadar döner; açı her rebuild'de
 * yeniden çözülür (PanelEngine.resolveRefRotateDeg). */
async function executePanelRotateRef(
  panelShape: Shape, pivot: Vec3, armVertex: Vec3, axis: AxisLetter, face: RefFacePick, updateShape: UpdateShape,
): Promise<boolean> {
  const fresh = freshShape(panelShape);
  const vf = vfOfPanel(fresh);
  const axisVec = mapAxisToVfLocal(vf, axis);
  const axisWorld = axisVec ? new THREE.Vector3(...axisVec) : axisLetterVec(axis);
  // Oluşturma anındaki açı — yalnız çözüm başarısız olursa yedek; yüze ulaşılamıyorsa en yakın yaklaşma açısı.
  const sol = angleToTouchPlane(new THREE.Vector3(...pivot), new THREE.Vector3(...armVertex), axisWorld,
    new THREE.Vector3(...face.normalWorld), new THREE.Vector3(...face.pointWorld), 0);
  if (!sol) return false;   // nişan noktası eksen üstünde — açı tanımsız
  const deg0 = round3(sol.deg);
  const pivotVfFrac = vf ? vfFracOfPoint(vf, pivot) : undefined;
  const refArmVfFrac = vf ? vfFracOfPoint(vf, armVertex) : undefined;
  const now = Date.now();
  const step: RotateTransformStep = {
    id: `step-${now}`, type: 'rotate', axis, axisVec, value: deg0, resolvedValue: deg0, pivot, pivotVfFrac, timestamp: now,
    refTargetPanelId: face.panelId, refTargetFaceGroupIndex: face.faceGroupIndex, refTargetFaceNormal: face.normalWorld, refTargetFacePoint: face.pointWorld,
    refArmVertex: armVertex, ...(refArmVfFrac ? { refArmVfFrac } : {}),
  };
  return appendStep(fresh, step, updateShape);
}

export function updateTransformStep(panelShape: Shape, stepId: string, newValue: number, updateShape: UpdateShape): Promise<boolean> {
  const fresh = freshShape(panelShape);
  return commitSteps(fresh, getUnifiedSteps(fresh).map(s => (s.id === stepId ? { ...s, value: newValue } : s)), updateShape);
}

export function deleteTransformStep(panelShape: Shape, stepId: string, updateShape: UpdateShape): Promise<boolean> {
  const fresh = freshShape(panelShape);
  return commitSteps(fresh, getUnifiedSteps(fresh).filter(s => s.id !== stepId), updateShape);
}

type ExtrudeListKey = 'extrudeSteps' | 'postExtrudeSteps';
const extrudeStepsOf = (panel: Shape, key: ExtrudeListKey = 'extrudeSteps'): ExtrudeStep[] => panel.parameters?.[key] || [];
/** Çizim SONRASI extrude adımları (çizim adımları uygulanmış katının yüzlerine). */
export const postExtrudeStepsOf = (panel: Shape | undefined | null): ExtrudeStep[] => (panel?.parameters?.postExtrudeSteps as ExtrudeStep[] | undefined) ?? [];
/** Adımın durduğu liste (çizim öncesi / sonrası). */
const extrudeListOf = (panel: Shape, stepId: string): ExtrudeListKey => (postExtrudeStepsOf(panel).some(s => s.id === stepId) ? 'postExtrudeSteps' : 'extrudeSteps');

// Taşıma adımlarındaki gibi store'daki güncel panel okunur: liste bir görünüm kopyası verebilir (çekmece kapağı taşma adımlarını göstermez).
export function updateExtrudeStep(panelShape: Shape, stepId: string, newValue: number, updateShape: UpdateShape): Promise<boolean> {
  const fresh = freshShape(panelShape), key = extrudeListOf(fresh, stepId);
  const steps = extrudeStepsOf(fresh, key).map(s => (s.id === stepId ? { ...s, value: newValue } : s));
  return commitAndRebuild(fresh, { [key]: steps }, updateShape);
}

export function deleteExtrudeStep(panelShape: Shape, stepId: string, updateShape: UpdateShape): Promise<boolean> {
  const fresh = freshShape(panelShape), key = extrudeListOf(fresh, stepId);
  return commitAndRebuild(fresh, { [key]: extrudeStepsOf(fresh, key).filter(s => s.id !== stepId) }, updateShape);
}

export async function confirmPanelMoveRef(): Promise<boolean> {
  const st = useAppStore.getState();
  const ps = shapeById(st.panelMoveTargetPanelId, st.shapes);
  if (!ps || !st.panelMoveRefSourceVertex || !st.panelMoveRefTargetPanelId || !st.panelMoveRefTargetVertex) return false;
  return executePanelMoveRef(ps, st.panelMoveRefSourceVertex, st.panelMoveRefTargetPanelId, st.panelMoveRefTargetVertex, st.updateShape);
}

export async function confirmPanelRotateRef(): Promise<boolean> {
  const st = useAppStore.getState();
  const ps = shapeById(st.panelRotateTargetPanelId, st.shapes);
  const face = st.panelRotateRefFace;
  if (!ps || !st.panelRotatePivot || !st.panelRotateRefArmVertex || st.panelRotateAxis === null || !face) return false;
  return executePanelRotateRef(ps, st.panelRotatePivot, st.panelRotateRefArmVertex, st.panelRotateAxis, face, st.updateShape);
}

/** Editörün "Uygula" düğmesi ve panel/gövde sağ tıkı — üçü de bunu çağırır. */
export async function confirmRefFaceExtrude(): Promise<void> {
  const st = useAppStore.getState();
  const cand = st.faceExtrudeRefCandidate;
  const selFace = st.faceExtrudeSelectedFace;
  const ps = shapeById(st.faceExtrudeTargetPanelId, st.shapes);
  if (!cand || cand.faceGroupIndex < 0 || selFace === null || !ps) return;
  await executeFaceExtrudeToReference(ps, selFace, cand, st.faceExtrudeClickPoint ?? undefined, st.updateShape,
    st.sceneExtrudePlane && st.sceneExtrudePanelId === ps.id);
  st.setFaceExtrudeSelectedFace(null);
  st.setFaceExtrudeMode(false);
  st.setFaceExtrudeRefCandidate(null);
}

const dominantAxis = (n: THREE.Vector3): AxisLetter => dominantAxisLabel(n)[0].toLowerCase() as AxisLetter;

/** Referans yüz grubunu güncel geometride bulur: normal (> 0.8) + tıklamaya en yakın merkez; yoksa saklı indeks. */
export function matchReferenceFace(
  ref: Shape | undefined, refFaceGroupIndex: number, refNormalWorld?: Vec3, refPointWorld?: Vec3, /** eğri yüz referansı */ curved = false,
): { group: CoplanarFaceGroup; faces: FaceData[]; matrix: THREE.Matrix4 } | null {
  if (!ref?.geometry) return null;
  const { faces, groups } = getFacesAndGroups(ref.geometry);
  let group = groups[refFaceGroupIndex];
  const matrix = getShapeMatrix(ref);
  if (curved) {
    // Eğri yüzün ortalama normali / merkezi yüzü tanıtmaz: tıklanan noktaya en yakın EĞRİ yüz (üçgen merkezlerinden).
    const lp = refPointWorld ? new THREE.Vector3(...refPointWorld).applyMatrix4(matrix.clone().invert()) : null;
    let best: CoplanarFaceGroup | null = null, bd = Infinity;
    if (lp) for (const g of groups) {
      if (!g.isCurved) continue;
      for (const fi of g.faceIndices) { const d = faces[fi].center.distanceToSquared(lp); if (d < bd) { bd = d; best = g; } }
    }
    if (best) group = best;
    return group?.isCurved ? { group, faces, matrix } : null;
  }
  if (refNormalWorld && refPointWorld) {
    // Nokta için TERS matris (klon), normal için orijinal matris.
    const localPoint = new THREE.Vector3(...refPointWorld).applyMatrix4(matrix.clone().invert());
    const targetNormal = new THREE.Vector3(...refNormalWorld).transformDirection(matrix);
    const matched = groups
      .filter(g => g.normal.clone().normalize().dot(targetNormal) > 0.8)
      .sort((a, b) => a.center.distanceTo(localPoint) - b.center.distanceTo(localPoint))[0];
    if (matched) group = matched;
  }
  return group ? { group, faces, matrix } : null;
}

export function resolveReferenceFacePlane(
  refShapeId: string, refFaceGroupIndex: number, shapes: Shape[], refNormalWorld?: Vec3, refPointWorld?: Vec3
): { center: THREE.Vector3; normal: THREE.Vector3 } | null {
  const m = matchReferenceFace(shapeById(refShapeId, shapes), refFaceGroupIndex, refNormalWorld, refPointWorld);
  return m ? { center: m.group.center.clone(), normal: m.group.normal.clone().normalize() } : null;
}

/** Yüz grubunun üçgenleri düz dizi olarak (9 sayı / üçgen), isteğe bağlı matrisle dönüştürülmüş. */
export function groupTriangles(faces: FaceData[], group: CoplanarFaceGroup, matrix?: THREE.Matrix4): Float64Array {
  const out = new Float64Array(group.faceIndices.length * 9), v = new THREE.Vector3();
  group.faceIndices.forEach((fi, k) => {
    const vs = faces[fi]?.vertices ?? [];
    for (let j = 0; j < 3; j++) { v.copy(vs[j] ?? vs[0]); if (matrix) v.applyMatrix4(matrix); out[k * 9 + j * 3] = v.x; out[k * 9 + j * 3 + 1] = v.y; out[k * 9 + j * 3 + 2] = v.z; }
  });
  return out;
}
/** `o + t·d` DOĞRUSUNUN (iki yön) üçgenlerle kesişimi: |t| en küçük olan; kesişmiyorsa null. Eğri referans yüzeyine uzaklık. */
export function lineToTriangles(tris: Float64Array, o: THREE.Vector3, d: THREE.Vector3): number | null {
  let best: number | null = null;
  for (let i = 0; i + 8 < tris.length; i += 9) {
    const ax = tris[i], ay = tris[i + 1], az = tris[i + 2];
    const e1x = tris[i + 3] - ax, e1y = tris[i + 4] - ay, e1z = tris[i + 5] - az, e2x = tris[i + 6] - ax, e2y = tris[i + 7] - ay, e2z = tris[i + 8] - az;
    const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-10) continue;
    const inv = 1 / det, tx = o.x - ax, ty = o.y - ay, tz = o.z - az;
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (d.x * qx + d.y * qy + d.z * qz) * inv;
    if (v < -1e-6 || u + v > 1 + 1e-6) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (best === null || Math.abs(t) < Math.abs(best)) best = t;
  }
  return best;
}
/** Yüz grubunun örnek noktaları: her üçgenin köşeleri + kenar ortaları + merkezi (uzun üçgen kenarı `step` mm'den seyrek kalmayacak biçimde bölünür). */
function groupSamplePoints(faces: FaceData[], group: CoplanarFaceGroup, step = 12): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const fi of group.faceIndices) {
    const vs = faces[fi]?.vertices; if (!vs || vs.length < 3) continue;
    const [a, b, c] = vs, L = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)), n = Math.min(24, Math.max(2, Math.ceil(L / step)));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const u = i / n, v = j / n;
      out.push(new THREE.Vector3().copy(a).multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v));
    }
  }
  return out;
}
/** Katının `v` yönündeki GÖLGESİ, parça parça (kaynaksız — parçaları çağıran sırayla ekler):
 *  · DİK katı (`v`'ye tam karşı bakan düzlem yüzü var: boydan boya kesimin cebi, kardeş dönmemiş): o ARKA yüzlerin `v` prizmaları — her
 *    prizma kendi parçasını içinden geçerek örter, katıyla kaynak gerekmez (yan yüzleri çakışan kaynak OCC'de atıyordu).
 *  · EĞİK katı (kardeş döndürülmüş): katının kendisi + `v`'ye bakan düzlem yüzlerinin prizmaları (prizma katıdan dışarı uzar, onunla yalnız
 *    taban yüzünü paylaşır). Eğri yüz süpürülmez (kendini keser). */
export function shadowPieces<T>(shape: T, v: THREE.Vector3): T[] {
  const oc = window.__ocInstance, L = v.length(), src = shape as unknown as Shape3D;
  if (!oc || L < 1e-3) return [shape];
  const prism = (face: { wrapped: unknown }): Shape3D | null => {
    try {
      const pb = new oc.BRepPrimAPI_MakePrism_1(face.wrapped, new oc.gp_Vec_4(v.x, v.y, v.z), false, true);
      pb.Build(new oc.Message_ProgressRange_1());
      const pr = cast(pb.Shape()) as Shape3D;
      return Math.abs(measureVolume(pr)) > 1 ? pr : null;
    } catch { return null; }
  };
  try {
    const back: Shape3D[] = [], front: Shape3D[] = [];
    for (const face of src.faces) {
      if (String(face.geomType) !== 'PLANE') continue;
      const nv = face.normalAt(), c = (nv.x * v.x + nv.y * v.y + nv.z * v.z) / L;
      if (c > -0.9999 && c < 0.2) continue;
      const pr = prism(face);
      if (pr) (c < 0 ? back : front).push(pr);
    }
    return (back.length ? back : [src, ...front]) as unknown as T[];
  } catch { return [shape]; }
}
/** Katının parçaları (tek parçalıysa kendisi). */
export function solidsOf<T>(shape: T): T[] {
  try {
    const list = Array.from(iterTopo((shape as unknown as Shape3D).wrapped, 'solid')).map(s => cast(s) as unknown as T);
    return list.length ? list : [shape];
  } catch { return [shape]; }
}
/* ÇİZİM CEBİ: çizimin (Drawing › Cut / Shape) panelden ÇIKARDIĞI hacim, parça parça (ağ; panel geometrisinin çerçevesinde). Motor son
   geçişte yazar, anahtar panelin SON geometrisidir (geometri değişince kayıt kendiliğinden düşer). Hacim seçimi okur: çizimli panele dayanan
   hacmin "biçimi izleyen" seçeneği (PanelGroupService.candidateFamily). */
const _sketchPocketMeshes = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry[]>();
export function setSketchPockets(finalGeo: THREE.BufferGeometry, pieces: THREE.BufferGeometry[]): void { _sketchPocketMeshes.set(finalGeo, pieces); }
export function sketchPocketsOf(panel: { geometry?: THREE.BufferGeometry } | null | undefined): THREE.BufferGeometry[] {
  const g = panel?.geometry;
  return (g && _sketchPocketMeshes.get(g)) || [];
}
/** Çok parçalı katıdan tek parça: `near` verilirse kutusu o noktaya en yakın olan (eşitlikte büyük hacim), verilmezse en büyük hacimli.
 *  Tek parçalıysa katının kendisi. Eğri yüzeyle kesimden / uzatmadan sonra öte yanda kalan kopuk artık atılır. */
export function keepMainSolid<T>(shape: T, near?: THREE.Vector3): T {
  try {
    const solids = Array.from(iterTopo((shape as unknown as Shape3D).wrapped, 'solid')).map(s => cast(s) as Shape3D);
    if (solids.length <= 1) return shape;
    let best: Shape3D | null = null, bd = Infinity, bv = -Infinity;
    for (const s of solids) {
      const v = measureVolume(s);
      if (v < 1) continue;
      let d = 0;
      if (near) { const [lo, hi] = s.boundingBox.bounds as unknown as number[][]; d = Math.hypot(...[0, 1, 2].map(k => Math.max(lo[k] - near.getComponent(k), 0, near.getComponent(k) - hi[k]))); }
      if (d < bd - 0.5 || (Math.abs(d - bd) <= 0.5 && v > bv)) { best = s; bd = d; bv = v; }
    }
    return best ? (best as unknown as T) : shape;
  } catch { return shape; }
}


/** DÜZLEM KAYDIRMA — köşenin birim kayması: yüz düzlemi normali `n` boyunca 1 mm oynarken, iki komşu düzlemin (normalleri `ma`, `mb`) arakesiti
 *  üzerinde kalan köşe ne kadar kayar. Komşular yüze dikse sonuç `n` (düz extrude). Bozuksa (komşular paralel / yüze neredeyse paralel) null. */
export function planeVertexShift(n: THREE.Vector3, ma: THREE.Vector3, mb: THREE.Vector3): THREE.Vector3 | null {
  const c = new THREE.Vector3().crossVectors(ma, mb), k = c.dot(n);
  if (Math.abs(k) < 1e-6) return null;
  return c.multiplyScalar(1 / k);
}
/** Kenarın komşu düzlemi kaydırmada kullanılabilir mi (yüze en az ~10° açılı düz yüz)? Değilse kenar DİK uzar: düzlem = kenar + yüz normali. */
export function planeNeighbourNormal(n: THREE.Vector3, edgeDir: THREE.Vector3, neighbour: THREE.Vector3 | null): THREE.Vector3 {
  if (neighbour && Math.abs(neighbour.dot(n)) < 0.985 && Math.abs(neighbour.dot(edgeDir)) < 1e-3) return neighbour;
  return new THREE.Vector3().crossVectors(edgeDir, n).normalize();
}
/** Köşe kayması, bozuk durumlar dahil: iki kenar aynı doğrultuda / aynı komşu düzlemdeyse köşe o düzlemde kenara dik kayar. */
export function planeCornerShift(n: THREE.Vector3, ea: THREE.Vector3, ma: THREE.Vector3, mb: THREE.Vector3): THREE.Vector3 {
  const s = planeVertexShift(n, ma, mb);
  if (s && s.length() < 12) return s;
  const w = new THREE.Vector3().crossVectors(ma, ea), k = w.dot(n);
  return Math.abs(k) > 0.08 ? w.multiplyScalar(1 / k) : n.clone();
}

/** DÜZLEM KAYDIRMA aracı (Dimensions edit): `face` düzlemi `amount` kadar oynayınca eklenecek (+) / çıkarılacak (−) katı — yüz ile yeni
 *  düzlemdeki karşılığı arasında, yanları KOMŞU YÜZLERİN düzlemlerinde kalan çokyüzlü. Katıyla birleşince / kesilince yan yüzler komşularla aynı
 *  düzlemde olduğundan yeni yüz doğmaz. Yerel: yalnız bu yüzün komşuları (L panelin öteki kolu etkilenmez; yuva dibinde duvarlar uzar).
 *  'prism' = düz extrude aynı sonucu verir (bütün komşular dik) ya da yüzün kenarı eğri (çokgen değil). null = uygulanamaz (komşular yeni
 *  düzleme varmadan kesişiyor → bir kenar tersine dönüyor). */
function planeMoveTool(shape: any, face: any, n: THREE.Vector3, amount: number): any | 'prism' | null {
  const v3 = (p: any) => new THREE.Vector3(p.x, p.y, p.z);
  const others: Array<{ normal: THREE.Vector3 | null; edges: any[] }> = [];
  for (const g of shape.faces || []) {
    if (g.isSame(face)) continue;
    let normal: THREE.Vector3 | null = null;
    try { if (g.geomType === 'PLANE') normal = v3(g.normalAt()).normalize(); } catch { /* düzlem okunamadı → dik uzar */ }
    others.push({ normal, edges: g.edges });
  }
  // Eşleşen yüz adımın yüzüne paralel değilse (yanlış yüz) düzlem kaydırma yapılmaz.
  try { if (v3(face.normalAt()).normalize().dot(n) < 0.999) return null; } catch { return null; }
  let tilted = false;
  const loopTool = (wire: any): any | 'prism' | null => {
    const segs: Array<{ a: THREE.Vector3; b: THREE.Vector3; e: THREE.Vector3; m: THREE.Vector3 }> = [];
    for (const edge of wire.edges) {
      if (edge.geomType !== 'LINE') return 'prism';
      const a = v3(edge.startPoint), b = v3(edge.endPoint), e = b.clone().sub(a);
      if (e.length() < 1e-6) continue;
      e.normalize();
      const nb = others.find(o => o.edges.some((x: any) => x.isSame(edge)));
      const m = planeNeighbourNormal(n, e, nb?.normal ?? null);
      if (Math.abs(m.dot(n)) > 1e-4) tilted = true;
      segs.push({ a, b, e, m });
    }
    if (segs.length < 3) return 'prism';
    // Kenarları uç uca diz (tel sırası garanti değil; kenar yönü de ters olabilir).
    const near = (p: THREE.Vector3, q: THREE.Vector3) => p.distanceToSquared(q) < 1e-8;
    const chain = [segs[0]], left = segs.slice(1);
    while (left.length) {
      const tail = chain[chain.length - 1].b;
      let i = left.findIndex(x => near(x.a, tail));
      if (i < 0) { i = left.findIndex(x => near(x.b, tail)); if (i < 0) return 'prism'; const x = left[i]; [x.a, x.b] = [x.b, x.a]; x.e.negate(); }
      chain.push(left.splice(i, 1)[0]);
    }
    if (!near(chain[chain.length - 1].b, chain[0].a)) return 'prism';
    const N = chain.length;
    const P = chain.map(x => x.a);
    const Q = chain.map((x, i) => { const prev = chain[(i + N - 1) % N]; return x.a.clone().addScaledVector(planeCornerShift(n, x.e, prev.m, x.m), amount); });
    for (let i = 0; i < N; i++) {
      const ep = P[(i + 1) % N].clone().sub(P[i]), eq = Q[(i + 1) % N].clone().sub(Q[i]);
      if (eq.dot(ep) < 1e-3 * ep.lengthSq() + 1e-6) return null;   // kenar yok oldu / tersine döndü → topoloji değişiyor
    }
    const pt = (p: THREE.Vector3): [number, number, number] => [p.x, p.y, p.z];
    const quads = P.map((p, i) => { const j = (i + 1) % N; return makePolygon([pt(p), pt(P[j]), pt(Q[j]), pt(Q[i])]); });
    return makeSolid([makePolygon(P.map(pt)), makePolygon(Q.map(pt)), ...quads]);
  };
  // replicad'in outerWire() / innerWires()'ı çağrıldığı yüzü SİLER → kopya üzerinden; iç teller = dış tel olmayanlar.
  const outerWire = face.clone().outerWire();
  const outer = loopTool(outerWire);
  if (outer === 'prism' || outer === null) return outer;
  let tool = outer;
  for (const w of face.wires) {
    if (w.isSame(outerWire)) continue;
    const hole = loopTool(w);
    if (hole === 'prism' || hole === null) return hole;
    tool = tool.cut(hole);
  }
  return tilted ? tool : 'prism';
}

function findMatchingReplicadFace(
  replicadShape: any, targetNormal: THREE.Vector3, targetCenter: THREE.Vector3, samplePoint?: THREE.Vector3,
): any | null {
  const faces = replicadShape.faces;
  if (!faces || faces.length === 0) return null;
  const targetLabel = dominantAxisLabel(targetNormal);
  const candidates: Array<{ face: any; dot: number; dist: number; minPtDist: number }> = [];
  for (const face of faces) {
    try {
      const nv = face.normalAt(0.5, 0.5);
      const faceNormal = new THREE.Vector3(nv.x, nv.y, nv.z);
      const dot = faceNormal.dot(targetNormal);
      // Baskın eksen süzgeci, hedefe PARALEL yüzü elemesin: tam 45° eğik yüzde baskın eksen iki yana da düşebilir (hedef X+, yüz Z+ okunur).
      if (dominantAxisLabel(faceNormal) !== targetLabel && dot <= 0.9995) continue;
      if (dot < 0.5) continue;
      let center = new THREE.Vector3();
      let minPtDist = Infinity;
      try {
        const fm = face.mesh({ tolerance: 1.0, angularTolerance: 15 });
        if (fm.vertices && fm.vertices.length >= 3) {
          let sx = 0, sy = 0, sz = 0;
          const n = fm.vertices.length / 3;
          for (let j = 0; j < fm.vertices.length; j += 3) {
            const x = fm.vertices[j], y = fm.vertices[j + 1], z = fm.vertices[j + 2];
            sx += x; sy += y; sz += z;
            if (samplePoint) minPtDist = Math.min(minPtDist, Math.hypot(x - samplePoint.x, y - samplePoint.y, z - samplePoint.z));
          }
          center = new THREE.Vector3(sx / n, sy / n, sz / n);
        }
      } catch { candidates.push({ face, dot, dist: Infinity, minPtDist: Infinity }); continue; }
      candidates.push({ face, dot, dist: center.distanceTo(targetCenter), minPtDist });
    } catch { continue; }
  }
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0].face;
  // EĞİK hedef (çizimin açtığı pahlı yüz): önce hedefe PARALEL yüzler — aynı baskın eksendeki düz uç yüzü yanlışlıkla seçilmesin.
  const parallel = isFlatNormal(targetNormal) ? [] : candidates.filter(c => c.dot > 0.9995);
  const pool = parallel.length ? parallel : candidates;
  // Tıklama noktası varsa: tessellation'ı o noktaya EN YAKIN yüz (iç yuva duvarları uzak kalır).
  if (samplePoint) pool.sort((a, b) => a.minPtDist - b.minPtDist || b.dot - a.dot);
  else pool.sort((a, b) => a.dist - b.dist || b.dot - a.dot);
  return pool[0].face;
}

/** Düzlem kaydırmanın Fixed ölçüsü: katının yüz NORMALİ boyunca yüzün arkasında kalan boyu (eksen-hizalı yüzde kutu ölçüsüyle aynı). */
export function planeSpanOf(geometry: THREE.BufferGeometry, n: THREE.Vector3, onFace: THREE.Vector3): number {
  const pos = geometry.getAttribute('position');
  let min = Infinity;
  for (let i = 0; i < pos.count; i++) { const t = pos.getX(i) * n.x + pos.getY(i) * n.y + pos.getZ(i) * n.z; if (t < min) min = t; }
  return Number.isFinite(min) ? onFace.dot(n) - min : 0;
}

/** Katı eksen-hizalı düz bir kutuysa kesin (çift duyarlıklı) sınırları; değilse null. */
function exactBoxOf(shape: any): THREE.Box3 | null {
  try {
    const edges = shape.edges;
    if (edges.length !== 12 || shape.faces.length !== 6) return null;
    const pts: THREE.Vector3[] = [], b = new THREE.Box3();
    for (const e of edges) {
      if (e.geomType !== 'LINE') return null;
      for (const p of [e.startPoint, e.endPoint]) { const v = new THREE.Vector3(p.x, p.y, p.z); pts.push(v); b.expandByPoint(v); }
    }
    const at = (v: number, lo: number, hi: number): boolean => Math.abs(v - lo) < 1e-6 || Math.abs(v - hi) < 1e-6;
    return pts.every(v => at(v.x, b.min.x, b.max.x) && at(v.y, b.min.y, b.max.y) && at(v.z, b.min.z, b.max.z)) ? b : null;
  } catch { return null; }
}

type ExtrudeResult = { replicadShape: any; geometry: THREE.BufferGeometry; amount: number };
/** Adım uygulanabilir ama miktar ≈ 0 (ör. referans düzlemi yüzle çakışık): katı değişmez, çözülen değer yine kaydedilir. */
type ExtrudeNoop = { noop: true; amount: number };

async function applyOneExtrudeStep(currentShape: any, step: ExtrudeStep, geometry: THREE.BufferGeometry): Promise<ExtrudeResult | ExtrudeNoop | null> {
  const oc = await initReplicad();
  const { faces, groups } = getFacesAndGroups(geometry);
  const stepNormal = new THREE.Vector3(...step.faceNormal);

  // Önce düz (eksen-hizalı) gruplar; yoksa eğri normal saklı eski adımlar için gevşek eşleşme.
  const onAxis = (pred: (n: THREE.Vector3) => boolean) =>
    groups.filter(g => { const n = g.normal.clone().normalize(); return dominantAxisLabel(n) === step.axisLabel && pred(n); });
  const flatAligned = onAxis(n => isFlatNormal(n));
  // EĞİK yüz adımı (çizimin açtığı pah): yalnız o normale paralel DÜZ gruplar — aynı baskın eksendeki uç yüzüne kaymasın.
  const stepUnit = stepNormal.clone().normalize();
  const tiltedExact = isFlatNormal(stepUnit) ? [] : groups.filter(g => !g.isCurved && g.normal.clone().normalize().dot(stepUnit) > 0.9995);
  const aligned = tiltedExact.length > 0 ? tiltedExact : flatAligned.length > 0 ? flatAligned : onAxis(n => n.dot(stepNormal) > 0.5);
  if (aligned.length === 0) return null;

  const box = localBboxOf(geometry)!;
  const stepCenter = new THREE.Vector3(...step.faceCenter);
  const stepNorm = stepNormal.clone().normalize();

  // Adım yüzü kutu sınırındaysa (dış yüz niyeti) sınırda olmayan iç yuva yüzleri cezalandırılır.
  const axisKey = dominantAxis(stepNorm);
  const expectedBoundary = stepNorm[axisKey] > 0 ? box.max[axisKey] : box.min[axisKey];
  const BOUNDARY_TOL = 5.0;
  const stepNearBoundary = Math.abs(stepCenter[axisKey] - expectedBoundary) < BOUNDARY_TOL;
  let bestGroup = aligned[0];
  if (step.outer) {
    // OK modu: kaydedilen merkeze bakılmaz, o yöndeki EN DIŞ yüz (çentikli panelde yuva yüzü değil).
    for (const g of aligned) if (g.center.dot(stepNorm) > bestGroup.center.dot(stepNorm) + 1e-6) bestGroup = g;
  } else if (aligned.length > 1) {
    let bestScore = Infinity;
    for (const g of aligned) {
      const penalty = stepNearBoundary && Math.abs(g.center[axisKey] - expectedBoundary) > BOUNDARY_TOL ? 10000 : 0;
      const score = g.center.distanceTo(stepCenter) + penalty;
      if (score < bestScore) { bestScore = score; bestGroup = g; }
    }
  }
  const faceNormal = bestGroup.normal.clone().normalize();
  const faceCenter = bestGroup.center.clone();

  let extrudeAmount: number;
  // AÇILI referans: yüz köşelerinin düzleme (yüz normali boyunca) mesafe aralığı; uç eğime göre pahlanır.
  let bevel: { refC: THREE.Vector3; nOut: THREE.Vector3; tMin: number; tMax: number } | null = null;
  // EĞRİ referans: yüzün örnek noktalarından yüz normali boyunca eğri yüzeye uzaklık aralığı.
  let curve: { tMin: number; tMax: number } | null = null;
  if (step.refSurface) {
    const tris = step.refSurface.tris;
    let tMin = Infinity, tMax = -Infinity;
    for (const p of groupSamplePoints(faces, bestGroup)) {
      const t = lineToTriangles(tris, p, faceNormal);
      if (t === null) continue;
      if (t < tMin) tMin = t; if (t > tMax) tMax = t;
    }
    if (!Number.isFinite(tMin)) return null;   // yüz o yüzeye hiç bakmıyor → adım atlanır
    const tc = lineToTriangles(tris, faceCenter, faceNormal);
    if (step.plane) extrudeAmount = tMin;      // Dimensions edit: düz uç yüzeye İLK değdiği yerde durur (yüzeyin içine girmez)
    else { curve = { tMin, tMax }; extrudeAmount = tc ?? (tMin + tMax) / 2; }
  } else if (step.refPlaneCenterLocal) {
    const refC = new THREE.Vector3(...step.refPlaneCenterLocal);
    const refN = step.refPlaneNormalLocal ? new THREE.Vector3(...step.refPlaneNormalLocal).normalize() : null;
    const par = refN ? refN.dot(faceNormal) : 1;
    if (Math.abs(par) < 0.5) return null;   // ref yüzü extrude eksenine çok dik → adım atlanır
    // Düzlem kaydırma: yüz paralel oynar (uç pahlanmaz) — referans düzlemine yüz ORTASINDA değer.
    if (step.plane) extrudeAmount = refN ? refC.clone().sub(faceCenter).dot(refN) / par : refC.clone().sub(faceCenter).dot(faceNormal);
    else if (refN && Math.abs(par) < 0.9999) {
      const tOf = (p: THREE.Vector3) => refC.clone().sub(p).dot(refN) / par;
      let tMin = Infinity, tMax = -Infinity;
      for (const fi of bestGroup.faceIndices) {
        for (const v of faces[fi]?.vertices || []) { const t = tOf(v); if (t < tMin) tMin = t; if (t > tMax) tMax = t; }
      }
      extrudeAmount = tOf(faceCenter);
      // Kesilecek yarım-uzay: düzlemin yüz normali tarafı.
      bevel = { refC, nOut: par > 0 ? refN.clone() : refN.clone().negate(), tMin, tMax };
    } else extrudeAmount = refC.clone().sub(faceCenter).dot(faceNormal);
  } else if (step.isFixed && step.plane) {
    extrudeAmount = step.value - planeSpanOf(geometry, faceNormal, faceCenter);
  } else if (step.isFixed) {
    const k = dominantAxis(faceNormal);
    const faceDist = faceNormal[k] > 0 ? faceCenter[k] - box.min[k] : box.max[k] - faceCenter[k];
    extrudeAmount = step.value - faceDist;
  } else {
    extrudeAmount = step.value;
  }
  if (!bevel && !curve && Math.abs(extrudeAmount) < 0.01) return { noop: true, amount: 0 };

  // DÜZ LEVHA (en sık durum): bir yanı uzayan / kısalan kutu yine kutudur — yüz aranmaz, birleştirme (boolean) yapılmaz, yeni kutu kurulur.
  if (!bevel && !curve && isFlatNormal(faceNormal)) {
    const b = exactBoxOf(currentShape), k = dominantAxis(faceNormal);
    if (b) {
      const side = faceNormal[k] > 0 ? b.max : b.min;
      if (Math.abs(faceCenter[k] - side[k]) < 0.01) {
        side[k] += Math.sign(faceNormal[k]) * extrudeAmount;
        if (b.max[k] - b.min[k] > 0.01) {
          const moved = await createReplicadBoxAt(b.min.toArray(), b.max.toArray());
          return { replicadShape: moved, geometry: convertReplicadToThreeGeometry(moved), amount: extrudeAmount };
        }
      }
    }
  }
  const samplePt = step.samplePoint ? new THREE.Vector3(...step.samplePoint) : undefined;
  const matchingFace = findMatchingReplicadFace(currentShape, faceNormal, faceCenter, samplePt);
  if (!matchingFace) return null;
  const prismOf = (face: any, len: number): any => {
    const vec = new oc.gp_Vec_4(faceNormal.x * len, faceNormal.y * len, faceNormal.z * len);
    const pb = new oc.BRepPrimAPI_MakePrism_1(face.wrapped, vec, false, true);
    pb.Build(new oc.Message_ProgressRange_1());
    return cast(pb.Shape());
  };
  if (curve && step.refSurface) {
    // 1) Yüz, eğri yüzeyi her noktada geçecek kadar uzatılır; 2) yüz sütununun yüzeyin ÖTESİNDE kalan kısmı kesilir → uç yüzeyin şeklini
    //    alır. "Ötesi" yüzeyin sahibinden okunur: panelse katısının içi, gövdeyse gövdenin dışı. 3) Öte yanda kalan kopuk artık atılır.
    const ext = curve.tMax + 2;
    let shape = currentShape;
    if (ext > 0.01) shape = shape.fuse(prismOf(matchingFace, ext));
    const lo = Math.min(curve.tMin, 0) - 2, hi = Math.max(curve.tMax, 0) + 2;
    const column = prismOf(matchingFace.clone().translate(faceNormal.x * lo, faceNormal.y * lo, faceNormal.z * lo), hi - lo);
    const owner = step.refSurface.solid.clone();
    let tool: Shape3D | null = null;
    if (step.refSurface.body) tool = column.cut(owner);
    else {
      try { const common: Shape3D = column.intersect(owner); tool = measureVolume(common) > 0.5 ? common : null; } catch { tool = null; }
      // Common boş / hatalı dönebiliyor → örtüşme kesmeyle kurulur (sütun − (sütun − panel)).
      if (!tool) tool = column.clone().cut(column.clone().cut(step.refSurface.solid.clone()));
    }
    let toolVol = 0; try { toolVol = tool ? measureVolume(tool) : 0; } catch { toolVol = 0; }
    const cutShape = toolVol > 0.5 ? shape.cut(tool) : shape;
    const finalShape = keepMainSolid(cutShape, faceCenter.clone().addScaledVector(faceNormal, Math.min(curve.tMin, 0) - 5));
    if (!(measureVolume(finalShape) > 1)) return null;
    return { replicadShape: finalShape, geometry: convertReplicadToThreeGeometry(finalShape), amount: extrudeAmount };
  }
  if (bevel) {
    // 1) Yüz, düzlemi her köşede geçecek kadar uzatılır; 2) yüz sütunu ∩ düzlemin ötesi kesilir → uç eğimli.
    let shape = currentShape;
    const ext = bevel.tMax + 1;
    if (ext > 0.01) shape = shape.fuse(prismOf(matchingFace, ext));
    const lo = Math.min(bevel.tMin, 0) - 2, hi = Math.max(bevel.tMax, 0) + 2;
    const column = prismOf(matchingFace.clone().translate(faceNormal.x * lo, faceNormal.y * lo, faceNormal.z * lo), hi - lo);
    const H = Math.max(box.getSize(new THREE.Vector3()).length(), hi - lo) * 2 + 500;
    const half = await halfSpaceSlab(bevel.refC, bevel.nOut, bevel.nOut.clone().negate(), H);
    if (!half) return null;
    const finalShape = shape.cut(column.intersect(half));
    return { replicadShape: finalShape, geometry: convertReplicadToThreeGeometry(finalShape), amount: extrudeAmount };
  }
  if (step.plane) {
    let tool: any | 'prism' | null = null;
    try { tool = planeMoveTool(currentShape, matchingFace, faceNormal, extrudeAmount); }
    catch (err) { console.warn('[dimensions edit] plane move failed, skipped', err); return null; }
    if (tool === null) return null;
    if (tool !== 'prism') {
      const moved = extrudeAmount > 0 ? currentShape.fuse(tool) : currentShape.cut(tool);
      return { replicadShape: moved, geometry: convertReplicadToThreeGeometry(moved), amount: extrudeAmount };
    }
  }
  // OK modu: en dış düzlemdeki TÜM yüzler birlikte (çentikli panelde yuvanın iki yanındaki uç parçaları da) — tek yüz değil.
  const faceList = step.outer ? outermostReplicadFaces(currentShape, faceNormal, matchingFace) : [matchingFace];
  let finalShape = currentShape;
  for (const f of faceList) {
    const extrudedShape = prismOf(f, extrudeAmount);
    finalShape = extrudeAmount > 0 ? finalShape.fuse(extrudedShape) : finalShape.cut(extrudedShape);
  }
  return { replicadShape: finalShape, geometry: convertReplicadToThreeGeometry(finalShape), amount: extrudeAmount };
}

/** `n` yönünde en dışta (eşleşen yüzün düzleminde, ±0.5 mm) duran, aynı normalli bütün replicad yüzleri; `first` listede kalır. */
function outermostReplicadFaces(replicadShape: any, n: THREE.Vector3, first: any): any[] {
  const planeOf = (face: any): number | null => {
    try {
      const fm = face.mesh({ tolerance: 1.0, angularTolerance: 15 });
      if (!fm.vertices || fm.vertices.length < 3) return null;
      let s = 0; const cnt = fm.vertices.length / 3;
      for (let j = 0; j < fm.vertices.length; j += 3) s += fm.vertices[j] * n.x + fm.vertices[j + 1] * n.y + fm.vertices[j + 2] * n.z;
      return s / cnt;
    } catch { return null; }
  };
  const d0 = planeOf(first);
  if (d0 == null) return [first];
  const out: any[] = [first];
  for (const face of replicadShape.faces || []) {
    if (face === first) continue;
    try {
      const nv = face.normalAt(0.5, 0.5);
      if (new THREE.Vector3(nv.x, nv.y, nv.z).dot(n) < 0.9) continue;
      const d = planeOf(face);
      if (d != null && Math.abs(d - d0) < 0.5) out.push(face);
    } catch { /* yüz okunamadı */ }
  }
  return out;
}

/** Katı, çağıran tarafından DOĞRU ÇERÇEVEDE verilmeli (VF'den üretilmiş + dönüşümler işlenmiş). */
export async function applyExtrudeSteps(
  shape: any, steps: ExtrudeStep[], shapes?: Shape[]
): Promise<{ shape: any; geometry: THREE.BufferGeometry; resolved: Array<{ id: string; value: number }> } | null> {
  if (!steps || steps.length === 0) return null;
  let currentReplicad = shape;
  let currentGeometry = convertReplicadToThreeGeometry(currentReplicad);
  let anyApplied = false;
  const resolved: Array<{ id: string; value: number }> = [];
  for (const step of steps) {
    let effectiveStep = step;
    if (step.refShapeId && shapes && step.refCurved) {
      // EĞRİ referans: yüzey her rebuild'de sahibinin güncel ağından + katısından okunur.
      const owner = shapeById(step.refShapeId, shapes);
      const m = matchReferenceFace(owner, step.refFaceGroupIndex ?? -1, step.refNormalWorld, step.refPointWorld, true);
      if (!m || !owner?.replicadShape) continue;
      effectiveStep = { ...step, refSurface: { tris: groupTriangles(m.faces, m.group), solid: owner.replicadShape, body: owner.type !== 'panel' } };
    } else if (step.refShapeId && shapes) {
      const plane = resolveReferenceFacePlane(step.refShapeId, step.refFaceGroupIndex ?? -1, shapes, step.refNormalWorld, step.refPointWorld);
      // Referans silinmiş/çözülemiyor → adım HİÇ uygulanmaz (yanlışlıkla tam kesim olmasın).
      if (!plane) continue;
      effectiveStep = { ...step, refPlaneCenterLocal: vec3(plane.center), refPlaneNormalLocal: vec3(plane.normal) };
    }
    const result = await applyOneExtrudeStep(currentReplicad, effectiveStep, currentGeometry);
    // 0 mm'e çözülen ref adımında da resolvedValue=0 yazılır — yoksa damga adımı "fixed 0 − açıklık" sayıp çöküyordu.
    if (result && 'noop' in result) { if (step.refShapeId) resolved.push({ id: step.id, value: 0 }); continue; }
    if (result) {
      currentReplicad = result.replicadShape;
      currentGeometry = result.geometry;
      anyApplied = true;
      if (step.refShapeId) resolved.push({ id: step.id, value: round1(result.amount) });
    }
  }
  // Hiç uygulanmasa da çözülen (0 mm) ref değerleri geri döner → resolvedValue yazılır.
  return anyApplied || resolved.length ? { shape: currentReplicad, geometry: currentGeometry, resolved } : null;
}

/** Tıklanan yüz grubu; eğri grup en yakın düz yüze yaslanır. `exact`: eğik düz yüz olduğu gibi kalır. */
function resolveClickedFace(panel: Shape, faceGroupIndex: number, exact = false): { faceNormal: THREE.Vector3; faceCenter: THREE.Vector3 } | null {
  if (!panel.geometry) return null;
  const { groups } = getFacesAndGroups(panel.geometry);
  if (faceGroupIndex < 0 || faceGroupIndex >= groups.length) return null;
  const raw = groups[faceGroupIndex];
  let faceNormal = raw.normal.clone().normalize();
  let faceCenter = raw.center.clone();
  if (!isFlatNormal(faceNormal) && !(exact && !raw.isCurved)) {
    const axLbl = dominantAxisLabel(faceNormal);
    const candidate = groups
      .filter(g => { const n = g.normal.clone().normalize(); return isFlatNormal(n) && dominantAxisLabel(n) === axLbl; })
      .sort((a, b) => a.center.distanceTo(raw.center) - b.center.distanceTo(raw.center))[0];
    if (candidate) { faceNormal = candidate.normal.clone().normalize(); faceCenter = candidate.center.clone(); }
  }
  return { faceNormal, faceCenter };
}

/** Çizim sonrası yüz mü? Çizim motorun son aşaması; önceki extrude çizimin açtığı yüzü bulamıyordu. Shape adımı varsa her düz yüz,
 *  yalnız Cut varsa kesimin açtığı yüz çizim sonrası extrude edilir. */
export function isPostSketchFace(panel: Shape, faceGroupIndex: number): boolean {
  const feats = liveSketchFeatures(panel);
  if (!feats.length || !panel.geometry) return false;
  const g = getFacesAndGroups(panel.geometry).groups[faceGroupIndex];
  if (!g || g.isCurved) return false;
  if (feats.some(f => f.op === 'shape')) return true;
  const pre = footprintGeometry(panel);
  if (!pre || pre === panel.geometry) return false;
  const n = g.normal.clone().normalize(), d = g.center.dot(n);
  const { faces: pf, groups: pg } = getFacesAndGroups(pre);
  // Çizim öncesi katıda aynı düzlemde, bu yüzün merkezini kapsayan yüz var mı?
  return !pg.some(q => {
    if (q.isCurved || q.normal.clone().normalize().dot(n) < 0.9995 || Math.abs(q.center.dot(n) - d) > 0.1) return false;
    const bb = new THREE.Box3();
    for (const fi of q.faceIndices) for (const p of pf[fi]?.vertices ?? []) bb.expandByPoint(p);
    return bb.expandByScalar(0.5).containsPoint(g.center);
  });
}

/** Tıklanan yüze extrude adımı; aynı yüz (aynı eksen + merkez < 1 mm) → mevcut adımın yerine konur. `key` = adımın yazılacağı liste. */
function upsertFaceStep(
  panel: Shape, faceGroupIndex: number, value: number, isFixed: boolean, clickPoint: Vec3 | undefined, extra: Partial<ExtrudeStep> = {},
): { steps: ExtrudeStep[]; existed: boolean; key: ExtrudeListKey } | null {
  const post = isPostSketchFace(panel, faceGroupIndex);
  const face = resolveClickedFace(panel, faceGroupIndex, post || !!extra.plane);   // düzlem kaydırma: eğik yüz olduğu gibi
  if (!face) return null;
  const key: ExtrudeListKey = post ? 'postExtrudeSteps' : 'extrudeSteps';
  const steps = extrudeStepsOf(panel, key);
  const step: ExtrudeStep = {
    id: genId('ext'), faceNormal: vec3(face.faceNormal), faceCenter: vec3(face.faceCenter), axisLabel: dominantAxisLabel(face.faceNormal),
    value, isFixed, timestamp: Date.now(), samplePoint: clickPoint, ...(post ? { afterSketch: true } : {}), ...extra,
  };
  const center = new THREE.Vector3(...step.faceCenter), normal = new THREE.Vector3(...step.faceNormal);
  // Çizim sonrası adımda aynı baskın eksende birden çok eğik yüz olabilir → normal de eşleşmeli.
  const idx = steps.findIndex(s => s.axisLabel === step.axisLabel && new THREE.Vector3(...s.faceCenter).distanceTo(center) < 1.0
    && (!(post || extra.plane) || new THREE.Vector3(...s.faceNormal).dot(normal) > 0.999));
  return { steps: idx >= 0 ? steps.map((s, i) => (i === idx ? step : s)) : [...steps, step], existed: idx >= 0, key };
}

export interface FaceExtrudeParams {
  panelShape: Shape; faceGroupIndex: number; value: number; isFixed: boolean; updateShape: UpdateShape;
  clickPoint?: Vec3;
  /** Dimensions edit: düzlem kaydırma adımı (`ExtrudeStep.plane`). */ plane?: boolean;
}

export async function executeFaceExtrude({ panelShape: panel, faceGroupIndex, value, isFixed, updateShape, clickPoint, plane }: FaceExtrudeParams): Promise<boolean> {
  const up = upsertFaceStep(panel, faceGroupIndex, value, isFixed, clickPoint, plane ? { plane: true } : {});
  if (!up) return false;
  // Dinamik modda değer = delta.
  if (!isFixed && Math.abs(value) < 0.01 && !up.existed) return false;
  return commitAndRebuild(panel, { [up.key]: up.steps }, updateShape);
}

/** Ref extrude: değer rebuild'de referansın güncel düzleminden çözülür (value=0 işaretçi). */
async function executeFaceExtrudeToReference(
  panel: Shape, faceGroupIndex: number, ref: RefFacePick, clickPoint: Vec3 | undefined, updateShape: UpdateShape, plane = false,
): Promise<boolean> {
  const up = upsertFaceStep(panel, faceGroupIndex, 0, true, clickPoint, {
    refShapeId: ref.panelId, refFaceGroupIndex: ref.faceGroupIndex, refNormalWorld: ref.normalWorld, refPointWorld: ref.pointWorld,
    ...(ref.curved ? { refCurved: true } : {}), ...(plane ? { plane: true } : {}),
  });
  if (!up) return false;
  return commitAndRebuild(panel, { [up.key]: up.steps }, updateShape);
}

// Referans yüz seçimi sahnededir (Scene › REFERANS SEÇİMİ: panel → yalnız bırak → yüz); burada yalnız renkler.
export const REF_COLORS = {
  hover: 0xf2d57e, selected: 0xdfae4c, hoverCss: '#f2d57e', selectedCss: '#dfae4c', hoverOpacity: 0.42, selectedOpacity: 0.68,
} as const;

// ═════════════════════════════════════════════════ AYAK DÜZENİ ve ÇOKGEN YARDIMCILARI ═════════════════════════════════════════════════
/* Saf hesap (store'a bağlı değil); PlinthService / Accessories kullanır.
   Kural (LegRule): her eksende çapa + mm öteleme, hacmin ön yönüne göre (u sağa, v öne). resolveLegRules çapayı iz çokgeninin
   gerçek kenarlarına göre düzeltir (L / pahlı / çukur şekiller), ayağı çokgenin içinde kıstırır. autoLegPoints köşelere rolüne göre ayak koyar. */
export { pointInPoly, signedArea };
export type LegAnchorX = 'left' | 'center' | 'right';
export type LegAnchorZ = 'front' | 'center' | 'rear';
export interface LegRule { ax: LegAnchorX; dx: number; az: LegAnchorZ; dz: number }
export type Pt = { x: number; y: number };
export type Facing = AxisDir;

const r1 = (v: number) => Math.round(v * 10) / 10;
export const sameRule = (a: LegRule, b: LegRule) => a.ax === b.ax && a.az === b.az && Math.abs(a.dx - b.dx) < 0.05 && Math.abs(a.dz - b.dz) < 0.05;

/** 5 AYAKTA 5. AYAĞIN YERİ: 'centre' = gövdenin ortası (varsayılan, eski kayıtlar) · 'front' = ön kenarın ortası (önden mesafeyle). */
export type LegFifth = 'centre' | 'front';
/** STANDART DÜZEN (eski count / side / front / rear): 4 köşe · 5 = + orta (ya da ön orta) · 6 = + ön/arka orta. Kurallar sonra ayak ayak düzenlenebilir. */
export function standardLegRules(count: 4 | 5 | 6, side: number, front: number, rear: number, fifth: LegFifth = 'centre'): LegRule[] {
  const rules: LegRule[] = [
    { ax: 'left', dx: side, az: 'front', dz: front }, { ax: 'right', dx: side, az: 'front', dz: front },
    { ax: 'left', dx: side, az: 'rear', dz: rear }, { ax: 'right', dx: side, az: 'rear', dz: rear },
  ];
  if (count === 5) rules.push(fifth === 'front' ? { ax: 'center', dx: 0, az: 'front', dz: front } : { ax: 'center', dx: 0, az: 'center', dz: 0 });
  if (count === 6) rules.push({ ax: 'center', dx: 0, az: 'front', dz: front }, { ax: 'center', dx: 0, az: 'rear', dz: rear });
  return rules;
}
/** Kurallar standart düzene denk mi (4/5/6 + ortak side/front/rear)? Denkse parametreleri döner (basit kart için). */
export function standardOf(rules: LegRule[]): { count: 4 | 5 | 6; side: number; front: number; rear: number; fifth?: LegFifth } | null {
  if (rules.length < 4 || rules.length > 6) return null;
  const f = rules.find(r => r.ax === 'left' && r.az === 'front'), b = rules.find(r => r.ax === 'left' && r.az === 'rear');
  if (!f || !b) return null;
  const n = rules.length as 4 | 5 | 6;
  for (const fifth of (n === 5 ? ['centre', 'front'] : ['centre']) as LegFifth[]) {
    const guess = standardLegRules(n, f.dx, f.dz, b.dz, fifth);
    if (guess.every((g, i) => rules[i] && sameRule(g, rules[i]))) return { count: n, side: f.dx, front: f.dz, rear: b.dz, ...(n === 5 ? { fifth } : {}) };
  }
  return null;
}

/* ───────── Ön çerçeve: gövde-yerel (x, z) ↔ önden bakış (u sağa, v öne) ───────── */
/** Gövde-yerel (x,z) → ön çerçeve (u,v). Önde durup gövdeye bakan kişinin sağı +u, gövdenin önü +v. */
export function toFacing(p: Pt, facing: Facing): Pt {
  switch (facing) {
    case 'z-': return { x: -p.x, y: -p.y };
    case 'x+': return { x: -p.y, y: p.x };
    case 'x-': return { x: p.y, y: -p.x };
    default: return { x: p.x, y: p.y };   // z+
  }
}
export function fromFacing(q: Pt, facing: Facing): Pt {
  switch (facing) {
    case 'z-': return { x: -q.x, y: -q.y };
    case 'x+': return { x: q.y, y: -q.x };
    case 'x-': return { x: -q.y, y: q.x };
    default: return { x: q.x, y: q.y };
  }
}

/* ───────── Çokgen yardımcıları ───────── */
export const rectPoly = (x0: number, y0: number, x1: number, y1: number): Pt[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
export function polyExtent(p: Pt[]): { x0: number; x1: number; y0: number; y1: number } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const q of p) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
  return { x0, x1, y0, y1 };
}
/** Dikey çizgi x = c ile çokgenin kesişim aralıkları (y; sıralı, çiftler). */
function spansAtX(poly: Pt[], c: number): Array<[number, number]> {
  const ys: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if ((a.x <= c && b.x > c) || (b.x <= c && a.x > c)) ys.push(a.y + ((c - a.x) * (b.y - a.y)) / (b.x - a.x));
  }
  ys.sort((p, q) => p - q);
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < ys.length; i += 2) out.push([ys[i], ys[i + 1]]);
  return out;
}
const swap = (p: Pt[]): Pt[] => p.map(q => ({ x: q.y, y: q.x }));
/** Yatay çizgi y = c ile kesişim aralıkları (x). */
const spansAtY = (poly: Pt[], c: number) => spansAtX(swap(poly), c);
/** Aralıklardan mevcut değeri içeren, yoksa ona en yakın olanı. */
function pickSpan(spans: Array<[number, number]>, cur: number): [number, number] | null {
  if (!spans.length) return null;
  const hit = spans.find(([a, b]) => cur >= a - 1e-6 && cur <= b + 1e-6);
  if (hit) return hit;
  return spans.reduce((best, s) => (Math.min(Math.abs(s[0] - cur), Math.abs(s[1] - cur)) < Math.min(Math.abs(best[0] - cur), Math.abs(best[1] - cur)) ? s : best));
}
const along = (anchor: 'left' | 'center' | 'right' | 'front' | 'rear', lo: number, hi: number, d: number) =>
  anchor === 'left' || anchor === 'rear' ? lo + d : anchor === 'right' || anchor === 'front' ? hi - d : (lo + hi) / 2 + d;
const clampIn = (v: number, lo: number, hi: number, R: number) => {
  const a = lo + R, b = hi - R;
  return b < a ? (lo + hi) / 2 : Math.min(b, Math.max(a, v));
};

/** TEK KURAL → ön çerçevede nokta. `R` = ayak yarıçapı (iz içinde kalma payı). */
export function resolveLegRule(rule: LegRule, poly: Pt[], R: number): Pt {
  const e = polyExtent(poly);
  let u = along(rule.ax, e.x0, e.x1, rule.dx);
  let v = along(rule.az, e.y0, e.y1, rule.dz);
  for (let pass = 0; pass < 2; pass++) {
    const sv = pickSpan(spansAtX(poly, u), v);
    if (sv) v = along(rule.az, sv[0], sv[1], rule.dz);
    const su = pickSpan(spansAtY(poly, v), u);
    if (su) u = along(rule.ax, su[0], su[1], rule.dx);
  }
  return clampInsidePoly({ x: u, y: v }, poly, R);   // iz içinde kal (kenara yakın / dışarı taşan kural)
}

/** Noktayı iz çokgeninin içinde R payıyla tutar: o çizgideki aralığa kıstırır; yine dışardaysa (bozuk çokgen) kapsam dikdörtgenine. */
export function clampInsidePoly(q: Pt, poly: Pt[], R: number): Pt {
  let u = q.x, v = q.y;
  const sv = pickSpan(spansAtX(poly, u), v); if (sv) v = clampIn(v, sv[0], sv[1], R);
  const su = pickSpan(spansAtY(poly, v), u); if (su) u = clampIn(u, su[0], su[1], R);
  if (!pointInPoly({ x: u, y: v }, poly)) { const e = polyExtent(poly); u = clampIn(u, e.x0, e.x1, R); v = clampIn(v, e.y0, e.y1, R); }
  return { x: r1(u), y: r1(v) };
}

/* ───────── YÜZ / KENAR ROLLERİ ─────────
   Rol = dış normalin ön yöne göre baskın bileşeni. Gövde yüzü rolü PlinthService.bodyFaces'ten (parametre üstüne yazar),
   panel kesiğinden gelen kenar normalden. */
export type FaceRole = 'front' | 'rear' | 'left' | 'right' | 'top' | 'bottom';
export const FACE_ROLES: FaceRole[] = ['front', 'rear', 'left', 'right', 'top', 'bottom'];
export const FACE_ROLE_LABEL: Record<FaceRole, string> = { front: 'Front', rear: 'Rear', left: 'Left', right: 'Right', top: 'Top', bottom: 'Bottom' };
/** Yüzün ÖZEL GÖREVİ (yalnız elle seçilir): duvardaki kolonu / kirişi dönen yüz. Yön rolü (ön / arka / …) aynen kalır — ayak, kapak, arkalık,
 *  hızlı gövde ve kenar adları onu okur; görev yalnız o yüze konan panelin TİPİNİ belirler (ConnectorService). */
export type FaceKind = 'columnSide' | 'columnFront' | 'beamFront' | 'beamHoriz';
export const FACE_KINDS: FaceKind[] = ['columnSide', 'columnFront', 'beamFront', 'beamHoriz'];
export const FACE_KIND_LABEL: Record<FaceKind, string> = { columnSide: 'Column side', columnFront: 'Column front', beamFront: 'Beam front', beamHoriz: 'Beam horizontal' };
/** Rol rengi: küpteki etiket, soldaki liste ve rol menüsü aynı noktayı kullanır. */
export const FACE_ROLE_COLOR: Record<FaceRole | FaceKind, string> = {
  front: '#c2410c', rear: '#44403c', left: '#2563eb', right: '#0f766e', top: '#a8a29e', bottom: '#a8a29e',
  columnSide: '#6d5fa3', columnFront: '#6d5fa3', beamFront: '#a16207', beamHoriz: '#a16207',
};
export const isFaceKind = (v: unknown): v is FaceKind => FACE_KINDS.includes(v as FaceKind);
/** Yüz seçiminde gösterilen ad: özel görev varsa o, yoksa yön rolü. */
export const faceRoleText = (f: { role: FaceRole; kind?: FaceKind }): string => (f.kind ? FACE_KIND_LABEL[f.kind] : FACE_ROLE_LABEL[f.role]);
/** Ön yön vektörü (gövde-yerel x,z) ve sağ = up × front (önde durup gövdeye bakanın sağı). toFacing ile aynı çerçeve. */
export function facingVectors(facing: Facing): { front: Pt; right: Pt } {
  switch (facing) {
    case 'z-': return { front: { x: 0, y: -1 }, right: { x: -1, y: 0 } };
    case 'x+': return { front: { x: 1, y: 0 }, right: { x: 0, y: -1 } };
    case 'x-': return { front: { x: -1, y: 0 }, right: { x: 0, y: 1 } };
    default: return { front: { x: 0, y: 1 }, right: { x: 1, y: 0 } };
  }
}
/** Yatay DIŞ normal (gövde-yerel x,z) → rol; eşitlikte (45°) ön/arka kazanır. */
export function roleOfHorizontal(n: Pt, facing: Facing): FaceRole {
  const { front, right } = facingVectors(facing);
  const df = n.x * front.x + n.y * front.y, dr = n.x * right.x + n.y * right.y;
  return Math.abs(df) >= Math.abs(dr) - 1e-9 ? (df >= 0 ? 'front' : 'rear') : (dr > 0 ? 'right' : 'left');
}
/** 3B dış normal → rol: |ny| yatay bileşene baskınsa üst / alt. */
export function roleOfNormal(n: { x: number; y: number; z: number }, facing: Facing): FaceRole {
  if (Math.abs(n.y) >= Math.hypot(n.x, n.z)) return n.y > 0 ? 'top' : 'bottom';
  return roleOfHorizontal({ x: n.x, y: n.z }, facing);
}

/* ───────── Çokgen kenarları ───────── */
/** Ardışık yinelenen ve doğrudaş (kenar ortası) noktalar düşer; kapanış yinelemesi kalkar. */
export function cleanPoly(poly: Pt[], tol = 1e-3): Pt[] {
  const out: Pt[] = [];
  for (const q of poly) { const l = out[out.length - 1]; if (!l || Math.hypot(l.x - q.x, l.y - q.y) > tol) out.push({ x: q.x, y: q.y }); }
  while (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) <= tol) out.pop();
  for (let pass = 0; pass < 2 && out.length > 3; pass++) {
    for (let i = out.length - 1; i >= 0 && out.length > 3; i--) {
      const p = out[(i - 1 + out.length) % out.length], q = out[i], r = out[(i + 1) % out.length];
      const cr = (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x);
      const l1 = Math.hypot(q.x - p.x, q.y - p.y), l2 = Math.hypot(r.x - q.x, r.y - q.y);
      // |cr| = l1·l2·sinθ → sinθ ≈ 0 ve aynı yön → kenar ortası
      if (Math.abs(cr) <= 1e-6 * Math.max(1, l1 * l2) && (q.x - p.x) * (r.x - q.x) + (q.y - p.y) * (r.y - q.y) > 0) out.splice(i, 1);
    }
  }
  return out;
}
export interface PolyEdge { i: number; a: Pt; b: Pt; mid: Pt; d: Pt; n: Pt; len: number }
/** Kenarlar (a→b), birim yön d ve birim DIŞ normal n (yönelim imzalı alandan). */
export function polygonEdges(poly: Pt[]): PolyEdge[] {
  const ccw = signedArea(poly) > 0;
  const out: PolyEdge[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y); if (len < 1e-6) continue;
    const d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const n = ccw ? { x: d.y, y: -d.x } : { x: -d.y, y: d.x };
    out.push({ i, a, b, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, d, n, len });
  }
  return out;
}
export interface EdgeRole extends PolyEdge { role: FaceRole; source: 'body' | 'auto' }
/** Kenar rolleri: `resolve` (gövde yüzü eşlemesi, parametre rolü dahil) bir rol verirse o; yoksa normalden otomatik. */
export function edgeRoles(poly: Pt[], facing: Facing, resolve?: (mid: Pt, n: Pt) => FaceRole | null): EdgeRole[] {
  return polygonEdges(poly).map(e => {
    const r = resolve ? resolve(e.mid, e.n) : null;
    return { ...e, role: r ?? roleOfHorizontal(e.n, facing), source: r ? 'body' : 'auto' };
  });
}
/** Noktanın [a,b] parçasına uzaklığı. */
const segDist = (q: Pt, a: Pt, b: Pt): number => {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(q.x - (a.x + dx * t), q.y - (a.y + dy * t));
};

/* ───────── OTOMATİK KÖŞE DÜZENİ ─────────
   Her köşeyi kuran iki kenar kendi rolünün mesafesi kadar içeri ötelenir; kesişim ayak merkezidir (açıdan bağımsız: pah, L, U).
   5 = + merkez (fifth 'front' → ön kenar ortası), 6 = + ön / arka kenar ortası. Dikdörtgende eski legSpots düzeniyle birebir. */
export interface AutoLegCfg { count: 4 | 5 | 6; side: number; front: number; rear: number; inner?: boolean; fifth?: LegFifth }
export const offsetForRole = (r: FaceRole, cfg: Pick<AutoLegCfg, 'side' | 'front' | 'rear'>): number =>
  r === 'front' ? cfg.front : r === 'rear' ? cfg.rear : cfg.side;
export function autoLegPoints(poly: Pt[], edges: EdgeRole[], cfg: AutoLegCfg, facing: Facing, R: number): Pt[] {
  const n = edges.length; if (n < 3) return [];
  const ccw = signedArea(poly) > 0;
  const inner = cfg.inner !== false;
  const lineC = (e: EdgeRole) => e.n.x * e.a.x + e.n.y * e.a.y - offsetForRole(e.role, cfg);   // n·q = c (içeri öteli)
  const settle = (q: Pt): Pt | null => {
    // Ayak (yarıçap R) hiçbir kenara R'den yakın olmasın: yakın kenardan içeri itilir; sonunda çokgenin içinde kalmalı.
    let p = { x: q.x, y: q.y };
    for (let pass = 0; pass < 3; pass++) {
      for (const e of edges) {
        const dist = segDist(p, e.a, e.b);
        if (dist < R - 1e-6) { const push = R - dist; p = { x: p.x - e.n.x * push, y: p.y - e.n.y * push }; }
      }
    }
    return pointInPoly(p, poly) ? { x: r1(p.x), y: r1(p.y) } : null;
  };
  const pts: Pt[] = [];
  const add = (q: Pt | null) => { if (q && !pts.some(p => Math.hypot(p.x - q.x, p.y - q.y) < 1)) pts.push(q); };
  for (let i = 0; i < n; i++) {
    const e0 = edges[(i - 1 + n) % n], e1 = edges[i];
    const cross = e0.d.x * e1.d.y - e0.d.y * e1.d.x;
    if (Math.abs(cross) < 1e-6) continue;                       // doğrudaş: köşe değil
    const convex = (cross > 0) === ccw;
    if (!convex && !inner) continue;
    const c0 = lineC(e0), c1 = lineC(e1), det = e0.n.x * e1.n.y - e0.n.y * e1.n.x;
    if (Math.abs(det) < 1e-9) continue;
    add(settle({ x: (c0 * e1.n.y - c1 * e0.n.y) / det, y: (e0.n.x * c1 - e1.n.x * c0) / det }));
  }
  if (cfg.count === 5 && cfg.fifth !== 'front') {
    const q = fromFacing(resolveLegRule({ ax: 'center', dx: 0, az: 'center', dz: 0 }, poly.map(p => toFacing(p, facing)), R), facing);
    add(settle(q));
  }
  // 6 = ön ve arka kenarların ortası · 5 + ön orta = yalnız ön kenar(lar)ın ortası (iki ön köşe ayağının arası)
  if (cfg.count === 6 || (cfg.count === 5 && cfg.fifth === 'front')) {
    for (const e of edges) {
      if (e.role !== 'front' && (e.role !== 'rear' || cfg.count === 5)) continue;
      const c = lineC(e);
      const on = pts.filter(p => Math.abs(e.n.x * p.x + e.n.y * p.y - c) < 0.5).sort((p, q) => (p.x * e.d.x + p.y * e.d.y) - (q.x * e.d.x + q.y * e.d.y));
      for (let k = 0; k + 1 < on.length; k++) {
        const a = on[k], b = on[k + 1];
        if (Math.hypot(b.x - a.x, b.y - a.y) > 4 * R) add(settle({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }));
      }
    }
  }
  // Numaralama kararlı: önden arkaya (v azalan), soldan sağa (u artan).
  return pts.map(p => ({ p, f: toFacing(p, facing) })).sort((a, b) => (b.f.y - a.f.y) || (a.f.x - b.f.x)).map(x => x.p);
}

/** Çokgeni eksen-hizalı dikdörtgenle kırpar (Sutherland–Hodgman, 4 kenar). */
export function clipPolyToRect(poly: Pt[], x0: number, y0: number, x1: number, y1: number): Pt[] {
  const clip = (p: Pt[], keep: (q: Pt) => number): Pt[] => {
    const out: Pt[] = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length], fa = keep(a), fb = keep(b);
      if (fa >= 0) out.push(a);
      if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
    }
    return out;
  };
  let p = poly;
  p = clip(p, q => q.x - x0); p = clip(p, q => x1 - q.x); p = clip(p, q => q.y - y0); p = clip(p, q => y1 - q.y);
  return p;
}
