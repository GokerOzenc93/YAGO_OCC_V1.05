/* KESİM İŞÇİSİ + PAYLAŞILAN OCC ÇEKİRDEĞİ
   Panel deliklerini (bağlayıcı + ayak delikleri, pocket / line) ana iş parçacığının DIŞINDA keser: OCC boolean'ı eşzamanlıdır, ana
   iş parçacığında 100–200 ms'lik bir kesim o sürece hiçbir kare çizdirmez (panel giriş animasyonu takılır). İşçi ikinci bir OCC örneği
   yükler (ilk kez birkaç sn, arka planda); o sürede kesimler kuyrukta bekler. Ana iş parçacığında ancak işçi hiç çalışmıyorsa kesilir.
   Dosya iki yerde çalışır:
   · ANA İŞ PARÇACIĞI — çekirdek işlevleri (Geometry ve PanelEngine kullanır) + işçi istemcisi (`cutInWorker`).
   · İŞÇİ — dosyanın sonundaki önyükleme (yalnız işçi kapsamında çalışır).
   Çekirdek store'a / pencereye dokunmaz; OCC örneği parametre olarak gelir. Katı, iş parçacıkları arasında BinTools ikili biçimiyle taşınır. */
import * as THREE from 'three';
import { Plane, cast, draw, makeCylinder, setOC } from 'replicad';
import ocFactory from 'replicad-opencascadejs/src/replicad_with_exceptions.js';
import ocWasm from 'replicad-opencascadejs/src/replicad_with_exceptions.wasm?url';

export type V3 = [number, number, number];
/** OCC örneği ve replicad katısı tipsizdir (paket tipleri bu sürümde kullanılmıyor): tek yerde adlandırılır. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Occ = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type OccShape = any;
/* OCC ÇEKİRDEĞİ — tek yükleme noktası (ana iş parçacığı: Geometry.initReplicad · kesim işçisi: bu dosyanın sonu).
   replicad'in kendi OpenCascade derlemesi kullanılır (replicad-opencascadejs, replicad ile aynı sürüm): yalnız replicad'in ve bu programın
   çağırdığı sınıfları içerir → wasm 19 MB (eski `opencascade.js` tam derlemesi 48 MB idi; açılışta bir kez, kesim işçisi için bir kez daha iniyordu).
   C++ istisnaları eski derlemedeki gibi AÇIK (`with_exceptions`): OCC'nin kendi içinde yakaladığı hatalar aynı davranır.
   Bu derlemede OLMAYAN iki sınıfın karşılığı Geometry'de:  BRepBuilderAPI_Copy → deepCopyShape (Transform + Copy) ·
   ShapeAnalysis_ShapeTolerance → shapeMaxTolerance (köşe / kenar / yüz toleranslarının en büyüğü). */
export function initOpenCascade(): Promise<Occ> {
  return (ocFactory as unknown as (o: { locateFile: (path: string) => string }) => Promise<Occ>)({ locateFile: () => ocWasm });
}
/** Kesici tarifi — iş parçacıkları arasında taşınabilir düz veri (kapanış yok). `unit` = birim araç (ConnectorService.ConnUnitCut):
 *  kanonik parçalar bir kez birleştirilir (`key` ile saklanır), `m` (3 × 4, satır satır) ile yerleştirilir; kurulamazsa `fallback` tek tek. */
export type ToolSpec =
  | { k: 'box'; min: V3; max: V3 }
  | { k: 'cyl'; start: V3; dir: V3; r: number; len: number }
  | { k: 'prism'; pts: V3[]; nOut: V3; lift: number; len: number }
  | { k: 'ring'; start: V3; dir: V3; rOut: number; rIn: number; len: number }
  | { k: 'unit'; key: string; m: number[]; parts: ToolSpec[]; fallback: ToolSpec[] };
export type CutBox = { min: V3; max: V3 };

/** B-Rep yüz bilgisi: her üçgenin ait olduğu gerçek yüzey (`tri`) ve düz / eğri (`curved`). Mesh açısı sezgisi teğet geçişte
 *  (düz → radüs → düz) üçünü tek yüz sayıyordu. Dikişle bölünmüş silindir parçaları tek kimlik alır (`surfaceKeyOf`). */
export interface BrepTriInfo { tri: Int32Array; curved: Uint8Array; keys: string[]; /** köşe başına GERÇEK yüzey normali (OCC) — eğri yüzde fasetanınki değil */ normals?: Float32Array }

// ───────── B-Rep yüz eşlemesi ─────────
/** Silindir yüzeyinin anahtarı: eksen yönü işaretsiz, eksen noktası eksen üzerinde orijine en yakın nokta → aynı silindir aynı anahtarı verir.
 *  (`d`, `o` yerinde değiştirilir.) */
const _q2 = (x: number) => (Math.round(x * 100) / 100 || 0).toFixed(2);
function cylinderKey(r: number, d: THREE.Vector3, o: THREE.Vector3): string {
  if (d.x < -1e-6 || (Math.abs(d.x) <= 1e-6 && (d.y < -1e-6 || (Math.abs(d.y) <= 1e-6 && d.z < 0)))) d.negate();
  o.addScaledVector(d, -o.dot(d));
  const q = _q2;
  return `c${q(r)}|${q(d.x)},${q(d.y)},${q(d.z)}|${q(o.x)},${q(o.y)},${q(o.z)}`;
}
/** Eğri yüzeyin kimliği: silindirde eksen + yarıçap (dikişle / kesimle ikiye bölünen aynı silindir tek yüz sayılır); ötekilerde yüzün kendisi. */
export function surfaceKeyOf(oc: Occ, face: OccShape, type: string, index: number): string {
  if (type !== 'CYLINDRE') return `f${index}`;
  let ad: OccShape = null;
  try {
    ad = new oc.BRepAdaptor_Surface_2(face.wrapped, true);
    const cyl = ad.Cylinder(), ax = cyl.Axis(), loc = ax.Location(), dir = ax.Direction(), r = cyl.Radius();
    return cylinderKey(r, new THREE.Vector3(dir.X(), dir.Y(), dir.Z()), new THREE.Vector3(loc.X(), loc.Y(), loc.Z()));
  } catch { return `f${index}`; }
  finally { try { ad?.delete(); } catch { /* sarmalayıcı zaten bırakılmış */ } }
}
export function brepTriInfo(oc: Occ, shape: OccShape, mesh: { triangles: ArrayLike<number>; vertices: ArrayLike<number>; normals?: ArrayLike<number>; faceGroups?: Array<{ start: number; count: number; faceId: number }> }): BrepTriInfo | null {
  const fg = mesh.faceGroups;
  if (!fg?.length) return null;
  try {
    const tri = new Int32Array(Math.floor(mesh.triangles.length / 3)).fill(-1);
    const curved: number[] = [], keys: string[] = [], keyId = new Map<string, number>();
    let k = 0, fi = 0;
    for (const face of shape.faces as OccShape[]) {
      fi++;
      if (k >= fg.length) break;
      if (face.hashCode !== fg[k].faceId) continue;   // üçgenlenmemiş yüz mesh'te yok
      const type = String(face.geomType);
      const key = type === 'PLANE' ? `p${fi}` : surfaceKeyOf(oc, face, type, fi);
      let id = keyId.get(key);
      if (id === undefined) { id = curved.length; keyId.set(key, id); curved.push(type === 'PLANE' ? 0 : 1); keys.push(key); }
      const t0 = fg[k].start / 3, t1 = t0 + fg[k].count / 3;
      for (let t = t0; t < t1; t++) tri[t] = id;
      k++;
    }
    if (k !== fg.length || tri.includes(-1)) return null;
    const hasNormals = !!mesh.normals && mesh.normals.length === mesh.vertices.length;
    // Teğet sürekli serbest eğri yüzler (elips / spline dilimleri) ortak köşelerde normaller aynıysa tek yüz olur ("fA+fB");
    // silindirler yalnız aynı eksen + yarıçapla birleşir.
    const free = curved.map((c, id) => !!c && keys[id].startsWith('f'));
    if (hasNormals && free.filter(Boolean).length > 1) {
      const root = curved.map((_, i) => i);
      const find = (x: number): number => { while (root[x] !== x) { root[x] = root[root[x]]; x = root[x]; } return x; };
      const V = mesh.vertices, Nn = mesh.normals!, T = mesh.triangles;
      const at = new Map<string, Array<{ id: number; v: number }>>();
      const seen = new Set<number>();
      for (let t = 0; t < tri.length; t++) {
        const id = tri[t];
        if (!free[id]) continue;
        for (let c = 0; c < 3; c++) {
          const v = T[t * 3 + c];
          if (seen.has(v)) continue;
          seen.add(v);
          const kk = `${Math.round(V[v * 3] * 100)},${Math.round(V[v * 3 + 1] * 100)},${Math.round(V[v * 3 + 2] * 100)}`;
          const l = at.get(kk);
          if (l) l.push({ id, v }); else at.set(kk, [{ id, v }]);
        }
      }
      const smooth = new Map<string, number>();
      for (const l of at.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
        const a = l[i], b = l[j];
        if (a.id === b.id) continue;
        const dot = Nn[a.v * 3] * Nn[b.v * 3] + Nn[a.v * 3 + 1] * Nn[b.v * 3 + 1] + Nn[a.v * 3 + 2] * Nn[b.v * 3 + 2];
        if (Math.abs(dot) < 0.9995) continue;
        const pk = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        smooth.set(pk, (smooth.get(pk) ?? 0) + 1);
      }
      for (const [pk, cnt] of smooth) {
        if (cnt < 2) continue;
        const [a, b] = pk.split('|').map(Number), ra = find(a), rb = find(b);
        if (ra !== rb) { root[Math.max(ra, rb)] = Math.min(ra, rb); }
      }
      if (root.some((r, i) => r !== i)) {
        const members = new Map<number, number[]>();
        root.forEach((_, i) => { const r = find(i); (members.get(r) ?? members.set(r, []).get(r)!).push(i); });
        for (const [r, list] of members) if (list.length > 1) keys[r] = list.map(i => keys[i]).join('+');
        for (let t = 0; t < tri.length; t++) tri[t] = find(tri[t]);
      }
    }
    const normals = curved.some(Boolean) && hasNormals ? Float32Array.from(mesh.normals!) : undefined;
    return { tri, curved: Uint8Array.from(curved), keys, normals };
  } catch { return null; }
}


// ───────── Mesh: OCC → düz veri → three ─────────
/** Görüntü ağı (düz veri): ana iş parçacığında da işçide de aynı tessellation + B-Rep yüz eşlemesi. */
export interface MeshData { vertices: Float32Array; triangles: Uint32Array; brep: BrepTriInfo | null }
export function meshDataOf(oc: Occ, shape: OccShape): MeshData {
  const mesh = shape.mesh({ tolerance: 0.1, angularTolerance: 30 });
  if (!mesh.vertices || !mesh.triangles) throw new Error('Invalid mesh data');
  return { vertices: Float32Array.from(mesh.vertices as ArrayLike<number>), triangles: Uint32Array.from(mesh.triangles as ArrayLike<number>), brep: brepTriInfo(oc, shape, mesh) };
}
export function geometryFromMeshData(d: MeshData): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(d.vertices, 3));
  // İndeks türü three'nin dizi kuralıyla aynı (en büyük indeks 65535'i aşarsa 32 bit).
  let max = 0;
  for (let i = 0; i < d.triangles.length; i++) if (d.triangles[i] > max) max = d.triangles[i];
  geometry.setIndex(new THREE.BufferAttribute(max >= 65535 ? d.triangles : Uint16Array.from(d.triangles), 1));
  // Üçgen → gerçek (B-Rep) yüzey eşlemesi: yüz gruplaması eğri / düz ayrımını buradan okur (getFacesAndGroups).
  if (d.brep) geometry.userData.brep = d.brep;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

// ───────── Katı ↔ bayt (BinTools, emscripten bellek dosyası) ─────────
let _fsSeq = 0;
export function shapeToBytes(oc: Occ, shape: OccShape): Uint8Array {
  const f = `/yago-shape-${++_fsSeq}.bin`, pr = new oc.Message_ProgressRange_1();
  try {
    if (!oc.BinTools.Write_3(shape.wrapped, f, pr)) throw new Error('shape write failed');
    return oc.FS.readFile(f) as Uint8Array;
  } finally { pr.delete(); try { oc.FS.unlink(f); } catch { /* dosya yazılmadı */ } }
}
export function shapeFromBytes(oc: Occ, bytes: Uint8Array): OccShape {
  const f = `/yago-shape-${++_fsSeq}.bin`, pr = new oc.Message_ProgressRange_1(), sh = new oc.TopoDS_Shape();
  try {
    oc.FS.writeFile(f, bytes);
    if (!oc.BinTools.Read_2(sh, f, pr) || sh.IsNull()) throw new Error('shape read failed');
    return cast(sh);
  } finally { pr.delete(); try { oc.FS.unlink(f); } catch { /* dosya yazılmadı */ } }
}

// ───────── Kesiciler ─────────
/** Çokgen prizma kesici: düzlemsel kapalı çokgen (`pts`, gövde-yerel), yüzeyin DIŞ normali `nOut`; çokgen `lift` kadar dışarıdan başlar,
 *  malzemeye doğru `len` kadar iner. Ardışık aynı noktalar atılır; 3'ten az köşe → null. */
export function prismTool(pts: V3[], nOut: V3, lift: number, len: number): OccShape {
  const n = new THREE.Vector3(...nOut).normalize(), P = pts.map(p => new THREE.Vector3(...p));
  const clean = P.filter((p, i) => p.distanceTo(P[(i + P.length - 1) % P.length]) > 1e-4);
  if (clean.length < 3) return null;
  const o = clean[0].clone().addScaledVector(n, lift);
  const u = clean[1].clone().sub(clean[0]).projectOnPlane(n).normalize(), v = new THREE.Vector3().crossVectors(n, u);
  const uv = clean.map(p => { const d = p.clone().sub(clean[0]); return [d.dot(u), d.dot(v)] as [number, number]; });
  let pen = draw(uv[0]);
  for (let i = 1; i < uv.length; i++) pen = pen.lineTo(uv[i]);
  return pen.close().sketchOnPlane(new Plane([o.x, o.y, o.z], [u.x, u.y, u.z], [n.x, n.y, n.z])).extrude(-(len + lift));
}
const boxTool = (min: V3, max: V3): OccShape =>
  draw().movePointerTo([0, 0]).lineTo([max[0] - min[0], 0]).lineTo([max[0] - min[0], max[1] - min[1]]).lineTo([0, max[1] - min[1]]).close()
    .sketchOnPlane().extrude(max[2] - min[2]).translate(min[0], min[1], min[2]);
/** Çok araçlı tek boolean: base − (tüm araçlar) tek BRepAlgoAPI_Cut (SetTools). `simplify` = eş-düzlem yüzleri birleştir. 3B katı değilse fırlatır. */
export function cutShape(oc: Occ, base: OccShape, tools: Array<{ wrapped: unknown }>, simplify = false, fuzzy = 0): OccShape {
  if (!tools.length) return base;
  const args = new oc.TopTools_ListOfShape_1(); args.Append_1(base.wrapped);
  const list = new oc.TopTools_ListOfShape_1(); for (const t of tools) list.Append_1(t.wrapped);
  const op = new oc.BRepAlgoAPI_Cut_1();
  const progress = new oc.Message_ProgressRange_1();
  try {
    op.SetArguments(args); op.SetTools(list);
    op.SetCheckInverted(false);   // girdiler düzgün katılar; ters katı denetimi atlanır (~%10)
    if (fuzzy > 0) op.SetFuzzyValue(fuzzy);
    op.Build(progress);
    if (simplify) op.SimplifyResult(true, true, 1e-3);
    if (op.HasErrors()) throw new Error('boolean cut failed');
    const out = cast(op.Shape());
    if (!(out as OccShape).wrapped || typeof (out as OccShape).cut !== 'function') throw new Error('cut result is not a 3D shape');
    return out;
  } finally { args.delete(); list.delete(); op.delete(); progress.delete(); }
}
/** Araçları TEK katıda birleştirir (tek BRepAlgoAPI_Fuse; birbirine değmeyenler bileşik olarak kalır). Tek araç aynen döner. */
export function fuseShapes(oc: Occ, tools: Array<{ wrapped: unknown }>): { wrapped: unknown } {
  if (tools.length < 2) return tools[0];
  const args = new oc.TopTools_ListOfShape_1(); args.Append_1(tools[0].wrapped);
  const list = new oc.TopTools_ListOfShape_1(); for (const t of tools.slice(1)) list.Append_1(t.wrapped);
  const op = new oc.BRepAlgoAPI_Fuse_1();
  const progress = new oc.Message_ProgressRange_1();
  try {
    op.SetArguments(args); op.SetTools(list);
    op.Build(progress);
    if (op.HasErrors()) throw new Error('tool fuse failed');
    const w = op.Shape();
    if (!w || w.IsNull()) throw new Error('tool fuse is empty');
    return { wrapped: w };
  } finally { args.delete(); list.delete(); op.delete(); progress.delete(); }
}
/** Katının katı dönüşümle (3 × 4, satır satır) yerleştirilmiş DERİN kopyası — saklanan araca boolean dokunmaz (bkz. Geometry.deepCopyShape). */
export function placeShapeBy(oc: Occ, shape: { wrapped: unknown }, m: number[]): { wrapped: unknown } {
  const t = new oc.gp_Trsf_1();
  t.SetValues(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11]);
  const tr = new oc.BRepBuilderAPI_Transform_2(shape.wrapped, t, true);
  try { return { wrapped: tr.Shape() }; }
  finally { tr.delete(); t.delete(); }
}
/** Birim araç önbelleği (anahtar = kanonik geometri): her iş parçacığının kendi önbelleği vardır. null = kurulamadı. */
export type UnitCache = Map<string, { wrapped: unknown } | null>;
/** Tariften OCC aracı. Kurulamazsa null (çağıran atlar ya da birimde yedeğe düşer). */
export function buildTool(oc: Occ, spec: ToolSpec, units: UnitCache): Array<{ wrapped: unknown }> {
  try {
    switch (spec.k) {
      case 'box': return [boxTool(spec.min, spec.max)];
      case 'cyl': return [makeCylinder(spec.r, spec.len, spec.start, spec.dir)];
      case 'prism': { const t = prismTool(spec.pts, spec.nOut, spec.lift, spec.len); return t ? [t] : []; }
      case 'ring': {
        const outer = makeCylinder(spec.rOut, spec.len, spec.start, spec.dir);
        return [spec.rIn > 0.05 ? outer.cut(makeCylinder(spec.rIn, spec.len, spec.start, spec.dir)) : outer];
      }
      case 'unit': {
        let base = units.get(spec.key);
        if (base === undefined) {
          base = null;
          try {
            const parts = spec.parts.flatMap(p => buildTool(oc, p, units));
            if (parts.length) base = fuseShapes(oc, parts);
          } catch (err) { console.warn('[YAGO][BAĞLAYICI] birim araç kurulamadı, parçalar tek tek kesilecek:', (err as Error)?.message ?? err); }
          if (units.size > 96) units.delete(units.keys().next().value as string);
          units.set(spec.key, base);
        }
        if (base) { try { return [placeShapeBy(oc, base, spec.m)]; } catch { /* yedeğe düş */ } }
        return spec.fallback.flatMap(p => buildTool(oc, p, units));
      }
    }
  } catch { /* bozuk kesici atlanır */ }
  return [];
}
/** Katıyı tariflerle keser: tek boolean; sonuç kutusu panelin kutusundan (`pb`) sapıyorsa / hata verirse ardışık kesime düşer. Hiçbiri
 *  kesilemezse null. */
export function cutBySpecs(oc: Occ, rp: OccShape, specs: ToolSpec[], pb: CutBox, simplify: boolean, units: UnitCache): OccShape | null {
  const tools = specs.flatMap(s => buildTool(oc, s, units));
  if (!tools.length) return null;
  const sane = (s: OccShape): boolean => {
    try {
      const b = s.boundingBox.bounds as [number[], number[]];
      return [0, 1, 2].every(a => Math.abs(b[0][a] - pb.min[a]) < 1 && Math.abs(b[1][a] - pb.max[a]) < 1);
    } catch { return false; }
  };
  try {
    const cut = cutShape(oc, rp, tools, simplify);
    if (sane(cut)) return cut;
    console.error('[YAGO][MOTOR] çok araçlı kesim kutuyu bozdu, ardışık kesime dönülüyor');
  } catch (err) { console.error('[YAGO][MOTOR] çok araçlı kesim hatası, ardışık kesime dönülüyor:', (err as Error)?.message ?? err); }
  let cut = rp, n = 0;
  for (const t of tools) { try { const c = cut.cut(t); if (sane(c)) { cut = c; n++; } } catch { /* kesilemeyen araç atlanır */ } }
  return n ? cut : null;
}

// ───────── HIZLI AĞ KESİMİ (yalnız ana iş parçacığı; çekirdek: MeshKernel) ─────────
/* DELİKLER PANELLE AYNI ANDA (Goker, 23 Ara 2026: "delik yerlerini oluşturacağım diye bağlayıcılar ve paneller epey yavaş yerleşiyor; bağlayıcı
   panelle beraber, yavaş olduğunu anlamayacağım şekilde yerleşsin"). OCC boolean'ı panel başına 100–300 ms sürer: işçide de olsa delikler
   panelden 1–3 sn SONRA beliriyordu. Burada AYNI kesiciler panelin GÖRÜNTÜ AĞINDAN kesilir (üçgen ağ boolean'ı; ölçülen: panel başına 2–8 ms,
   80 delikli panel 36 ms — OCC'de 500 ms) → panel sahneye ilk yazımda delikleriyle girer. KESİN KATI (B-Rep) yolu değişmedi: aynı tek boolean arka planda işçide yapılır, sahne
   durulunca yerine konur — son durum eskisiyle birebir aynıdır.
   Görüntü farkı olmasın diye: çember bölüntüsü OCC'nin ağıyla aynı sayıda ve aynı başlangıç yönünde (`circleSegs`, `ax2X`); köşeler yüz
   yüz ayrılır (düz yüz keskin, silindir duvarı yumuşak — OCC ağındaki gibi); üçgen → yüzey eşlemesi (`BrepTriInfo`) de yazılır.
   Kesici yüzleri çekirdeğe yüz kimliğiyle verilir; çıkan her üçgenin hangi yüzden geldiği bu kimlikten okunur (geometriyle tahmin yok).
   null döner (panel eskisi gibi deliksiz yazılır, delikler işçiden gelir): çekirdek yüklenmedi · ağ kapalı değil · sonuç panel kutusundan saptı. */
type MeshKernelApi = import('./MeshKernel').MeshKernel;
let _mk: MeshKernelApi | null = null, _mkLoad: Promise<boolean> | null = null;
/** Ağ çekirdeğini yükler (açılışta bir kez; 0,6 MB). Yüklenemezse false — program eski yolla çalışır. */
export function initMeshCut(): Promise<boolean> {
  return (_mkLoad ??= import('./MeshKernel').then(m => m.default()).then(k => {
    _mk = k;
    // Isınma: ilk kesim derlenmemiş kodla ~25 ms sürer; küçük bir deneme kesimi açılışta, arka planda yapılır.
    cutMeshBySpecs(new THREE.BoxGeometry(20, 20, 20).translate(10, 10, 10), [{ k: 'cyl', start: [10, -1, 10], dir: [0, 1, 0], r: 3, len: 10 }], { min: [0, 0, 0], max: [20, 20, 20] })?.dispose();
    return true;
  })
    .catch(err => { console.warn('[YAGO][KESİM] ağ çekirdeği yüklenemedi, delikler işçiden gelecek:', (err as Error)?.message ?? err); return false; }));
}
export const meshCutReady = (): boolean => !!_mk;
/** Çemberin kenar sayısı: OCC ağının bölüntüsü (ölçüldü: Ø5 → 16, Ø8 → 20, Ø15 → 28 = sehim 0,05 mm). */
const circleSegs = (r: number): number => Math.max(8, Math.ceil(Math.PI / Math.acos(1 - Math.min(0.5, 0.05 / r))));
/** OCC'nin eksenden X yönü seçimi (gp_Ax2): çemberin ilk köşesi bu yönde → ağ çekirdeğinin çemberi OCC'ninkiyle aynı köşelere düşer. */
function ax2X(v: THREE.Vector3): THREE.Vector3 {
  const A = v.x, B = v.y, C = v.z, a = Math.abs(A), b = Math.abs(B), c = Math.abs(C);
  const d = b <= a && b <= c ? (a > c ? new THREE.Vector3(-C, 0, A) : new THREE.Vector3(C, 0, -A))
    : a <= b && a <= c ? (b > c ? new THREE.Vector3(0, -C, B) : new THREE.Vector3(0, C, -B))
      : a > b ? new THREE.Vector3(-B, A, 0) : new THREE.Vector3(B, -A, 0);
  return d.normalize();
}
/** Kesicinin kapalı ağı + yüz kimlikleri (`face[t]` = `info` dizisindeki sıra). Köşeler paylaşımlı (kapalı ağ).
 *  `core` = halkanın iç dolgusu: kendinden önceki kesiciden ÇIKARILIR (panelde kalır). */
interface ToolMesh { v: number[]; t: number[]; face: number[]; core?: boolean }
type FaceInfo = { key: string; curved: 0 | 1 };
/** Tariften kesici ağları (birim → kanonik parçalar + `m` dönüşümü, OCC yoluyla aynı). `M` = uygulanacak katı dönüşüm (yoksa birim). */
function toolMeshes(spec: ToolSpec, info: FaceInfo[], out: ToolMesh[], M: THREE.Matrix4 | null = null): void {
  const P = (x: number, y: number, z: number): THREE.Vector3 => { const p = new THREE.Vector3(x, y, z); return M ? p.applyMatrix4(M) : p; };
  const D = (d: THREE.Vector3): THREE.Vector3 => (M ? d.transformDirection(M) : d);
  const flat = (tag: string): number => info.push({ key: `t${info.length}${tag}`, curved: 0 }) - 1;
  /** Silindir (start'tan dir boyunca len): duvar tek yüz, iki kapak. */
  const cylinder = (start: V3, dir: V3, r: number, len: number): ToolMesh => {
    const z = new THREE.Vector3(...dir).normalize(), x = ax2X(z), y = new THREE.Vector3().crossVectors(z, x), n = circleSegs(r);
    const tm: ToolMesh = { v: [], t: [], face: [] };
    for (const h of [0, len]) for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n, c = Math.cos(a) * r, s = Math.sin(a) * r;
      const p = P(start[0] + x.x * c + y.x * s + z.x * h, start[1] + x.y * c + y.y * s + z.y * h, start[2] + x.z * c + y.z * s + z.z * h);
      tm.v.push(p.x, p.y, p.z);
    }
    const o = P(start[0], start[1], start[2]), dW = D(z.clone());
    const wall = info.push({ key: cylinderKey(r, dW.clone(), o.clone()), curved: 1 }) - 1, capA = flat('a'), capB = flat('b');
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      tm.t.push(i, j, n + j, i, n + j, n + i); tm.face.push(wall, wall);
      if (i > 0 && i < n - 1) { tm.t.push(0, j, i, n, n + i, n + j); tm.face.push(capA, capB); }
    }
    return tm;
  };
  switch (spec.k) {
    case 'cyl': out.push(cylinder(spec.start, spec.dir, spec.r, spec.len)); return;
    case 'ring': {
      out.push(cylinder(spec.start, spec.dir, spec.rOut, spec.len));
      if (spec.rIn > 0.05) out.push({ ...cylinder(spec.start, spec.dir, spec.rIn, spec.len), core: true });
      return;
    }
    case 'box': {
      const [x0, y0, z0] = spec.min, [x1, y1, z1] = spec.max, tm: ToolMesh = { v: [], t: [], face: [] };
      for (const [x, y, z] of [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]) { const p = P(x, y, z); tm.v.push(p.x, p.y, p.z); }
      for (const [a, b, c, d] of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [3, 0, 4, 7]]) { const f = flat('q'); tm.t.push(a, b, c, a, c, d); tm.face.push(f, f); }
      out.push(tm); return;
    }
    case 'prism': {
      // prismTool ile aynı kurulum: çokgen yüzeyin `lift` dışından başlar, malzemeye doğru `len` iner.
      const n = new THREE.Vector3(...spec.nOut).normalize(), Q = spec.pts.map(p => new THREE.Vector3(...p));
      const clean = Q.filter((p, i) => p.distanceTo(Q[(i + Q.length - 1) % Q.length]) > 1e-4);
      if (clean.length < 3) return;
      const u = clean[1].clone().sub(clean[0]).projectOnPlane(n).normalize(), w = new THREE.Vector3().crossVectors(n, u);
      let uv = clean.map(p => { const d = p.clone().sub(clean[0]); return new THREE.Vector2(d.dot(u), d.dot(w)); });
      let ring = clean;
      if (THREE.ShapeUtils.area(uv) < 0) { uv = [...uv].reverse(); ring = [...clean].reverse(); }   // (u, w) düzleminde saat yönünün tersi = dış normal +n
      const m = ring.length, tm: ToolMesh = { v: [], t: [], face: [] };
      for (const h of [spec.lift, -spec.len]) for (const p of ring) { const q = P(p.x + n.x * h, p.y + n.y * h, p.z + n.z * h); tm.v.push(q.x, q.y, q.z); }
      const top = flat('a'), bot = flat('b');
      for (const [a, b0, c0] of THREE.ShapeUtils.triangulateShape(uv, [])) {
        // Üst kapak +n'ye bakar: üçgen (u, w) düzleminde saat yönünün tersine çevrilir.
        const ccw = (uv[b0].x - uv[a].x) * (uv[c0].y - uv[a].y) - (uv[b0].y - uv[a].y) * (uv[c0].x - uv[a].x) > 0, b = ccw ? b0 : c0, c = ccw ? c0 : b0;
        tm.t.push(a, b, c, m + a, m + c, m + b); tm.face.push(top, bot);
      }
      for (let i = 0; i < m; i++) { const j = (i + 1) % m, f = flat('s'); tm.t.push(i, m + i, m + j, i, m + j, j); tm.face.push(f, f); }
      out.push(tm); return;
    }
    case 'unit': {
      const m = spec.m, U = new THREE.Matrix4().set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11], 0, 0, 0, 1);
      for (const p of spec.parts) toolMeshes(p, info, out, M ? M.clone().multiply(U) : U);
      return;
    }
  }
}
/** Panelin görüntü ağından kesicileri çıkarır (ağ boolean'ı). Sonuç: delikli görüntü ağı (konum + normal + indeks + yüzey eşlemesi) ya da null. */
export function cutMeshBySpecs(geo: THREE.BufferGeometry, specs: ToolSpec[], pb: CutBox): THREE.BufferGeometry | null {
  const mk = _mk, pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined, index = geo.getIndex();
  if (!mk || !pos || !index || !specs.length) return null;
  const trash: Array<{ delete: () => void }> = [];
  const keep = <T extends { delete: () => void }>(x: T): T => { trash.push(x); return x; };
  try {
    const nTri = index.count / 3, brep = geo.userData?.brep as BrepTriInfo | undefined, info: FaceInfo[] = [];
    // Taban yüzleri: B-Rep eşlemesi varsa o (düz / eğri ayrımı korunur), yoksa üçgenin düzlemi.
    const faceID = new Uint32Array(nTri);
    if (brep && brep.tri.length === nTri) { brep.keys.forEach((key, i) => info.push({ key, curved: brep.curved[i] ? 1 : 0 })); faceID.set(brep.tri); }
    else {
      const ids = new Map<string, number>(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nrm = new THREE.Vector3();
      for (let t = 0; t < nTri; t++) {
        a.fromBufferAttribute(pos, index.getX(t * 3)); b.fromBufferAttribute(pos, index.getX(t * 3 + 1)); c.fromBufferAttribute(pos, index.getX(t * 3 + 2));
        nrm.crossVectors(b.sub(a), c.sub(a)).normalize();
        const key = `p${_q2(nrm.x)},${_q2(nrm.y)},${_q2(nrm.z)}|${(Math.round(nrm.dot(a) * 10) / 10 || 0).toFixed(1)}`;
        let id = ids.get(key);
        if (id === undefined) { id = info.push({ key, curved: 0 }) - 1; ids.set(key, id); }
        faceID[t] = id;
      }
    }
    const solidOf = (v: ArrayLike<number>, t: ArrayLike<number>, face: ArrayLike<number>, merge: boolean) => {
      const mesh = new mk.Mesh({ numProp: 3, vertProperties: Float32Array.from(v), triVerts: Uint32Array.from(t), faceID: Uint32Array.from(face) });
      return keep(new mk.Manifold(merge ? mesh.merge() : mesh));
    };
    // OCC ağında her yüzün kendi köşeleri vardır: çakışan köşeler birleştirilerek kapalı ağ kurulur (kapalı değilse hata → null).
    const base = solidOf(pos.array as ArrayLike<number>, index.array, faceID, true);
    if (!(base.volume() > 0)) return null;
    const tools: ToolMesh[] = [];
    for (const s of specs) { try { toolMeshes(s, info, tools); } catch { /* bozuk kesici atlanır (OCC yolundaki gibi) */ } }
    if (!tools.length) return null;
    // TEK işlem: taban − (bütün kesiciler). Kesiciler tek tek, ara sonuçlar elde tutularak çıkarılırsa çekirdek zinciri birleştiremez, her adımda
    // büyüyen ağı yeniden keser (ölçüldü: 80 delik 250 ms; tek işlemde 30 ms).
    const solids = [base];
    for (let i = 0; i < tools.length; i++) {
      let tool = solidOf(tools[i].v, tools[i].t, tools[i].face, false);
      // Halka: dış silindirden iç silindir çıkarılır, kalan kesilir (iç dolgu panelde kalır).
      const next = tools[i + 1];
      if (next?.core) { tool = keep(tool.subtract(solidOf(next.v, next.t, next.face, false))); i++; }
      solids.push(tool);
    }
    const m = keep(mk.Manifold.difference(solids)).getMesh(), V = m.vertProperties, T = m.triVerts, F = m.faceID, np = m.numProp, outTri = T.length / 3;
    if (!outTri || F.length !== outTri) return null;
    // Köşeler yüz yüz ayrılır (aynı anahtarlı yüzler — aynı eksenli silindir parçaları — tek yüz): düz yüz keskin, eğri yüz yumuşak gölgelenir.
    const groupOf = new Map<string, number>(), keys: string[] = [], curved: number[] = [], byFace = new Int32Array(info.length).fill(-1);
    const tri = new Int32Array(outTri), vertAt = new Map<number, number>(), P: number[] = [], I = new Uint32Array(T.length);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let t = 0; t < outTri; t++) {
      const f = F[t]; if (f >= info.length) return null;
      let g = byFace[f];
      if (g < 0) {
        const fi = info[f]; g = groupOf.get(fi.key) ?? -1;
        if (g < 0) { g = keys.push(fi.key) - 1; curved.push(fi.curved); groupOf.set(fi.key, g); }
        byFace[f] = g;
      }
      tri[t] = g;
      for (let c = 0; c < 3; c++) {
        const v = T[t * 3 + c], k = v * 65536 + g;
        let at = vertAt.get(k);
        if (at === undefined) {
          at = P.length / 3; vertAt.set(k, at);
          for (let x = 0; x < 3; x++) { const val = V[v * np + x]; P.push(val); if (val < lo[x]) lo[x] = val; if (val > hi[x]) hi[x] = val; }
        }
        I[t * 3 + c] = at;
      }
    }
    // Sonuç panelin kutusunda kalmalı (OCC yolundaki `sane` denetimi).
    if (![0, 1, 2].every(x => Math.abs(lo[x] - pb.min[x]) < 1 && Math.abs(hi[x] - pb.max[x]) < 1)) return null;
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(P), 3));
    out.setIndex(new THREE.BufferAttribute(P.length / 3 >= 65535 ? I : Uint16Array.from(I), 1));
    out.userData.brep = { tri, curved: Uint8Array.from(curved), keys } satisfies BrepTriInfo;
    out.computeVertexNormals();
    out.computeBoundingBox();
    out.computeBoundingSphere();
    return out;
  } catch (err) {
    console.warn('[YAGO][KESİM] hızlı ağ kesimi yapılamadı, delikler işçiden gelecek:', (err as Error)?.message ?? err);
    return null;
  } finally { for (const x of trash) { try { x.delete(); } catch { /* bırakılmış */ } } }
}

/* ───────── AĞLA HIZLI ELEME (27 Ara 2026) ─────────
   Motorun en sık sorduğu iki soru "bu iki katı iç içe mi?" ve "bu levha gövdenin dışına taşıyor mu?" — yanıt çoğu zaman HAYIR'dır, ama OCC'de
   sormak bile bir Common + bir Cut'tır (panel başına 40–400 ms; düşük özellikli cihazda 5 katı). Aynı ilişki görüntü ağlarından, ağ çekirdeğinde
   1–3 ms'de ölçülür: `common` = a ∩ b, `outside` = a − b (mm³).
   Düz yüzlü ağ katının kendisidir; EĞRİ yüzde ağ yaklaşıktır (kiriş yayın içinden geçer). Bu yüzden sonuç yalnız `box` bölgesinde (iki katının
   karşılaşabileceği yer) iki ağda da eğri yüz yoksa kesin sayılır: orada eğri üçgen varsa, ağın yüz bilgisi (B-Rep eşlemesi) yoksa, ağ kapalı
   kurulamıyorsa ya da çekirdek yüklenmediyse null döner — çağıran her zamanki OCC yoluna gider. */
const curvedIn = (g: THREE.BufferGeometry, box: THREE.Box3): boolean | null => {
  const brep = g.userData?.brep as BrepTriInfo | undefined, pos = g.getAttribute('position') as THREE.BufferAttribute | undefined, index = g.getIndex();
  if (!brep || !pos || !index || brep.tri.length * 3 !== index.count) return null;
  if (!brep.curved.some(c => c)) return false;
  const tb = new THREE.Box3(), v = new THREE.Vector3();
  for (let t = 0; t < brep.tri.length; t++) {
    if (!brep.curved[brep.tri[t]]) continue;
    tb.makeEmpty();
    for (let c = 0; c < 3; c++) tb.expandByPoint(v.fromBufferAttribute(pos, index.getX(t * 3 + c)));
    if (tb.intersectsBox(box)) return true;
  }
  return false;
};
export function meshRelation(a: THREE.BufferGeometry, b: THREE.BufferGeometry, box: THREE.Box3): { common: number; outside: number } | null {
  const mk = _mk;
  if (!mk || curvedIn(a, box) !== false || curvedIn(b, box) !== false) return null;
  const trash: Array<{ delete: () => void }> = [];
  const keep = <T extends { delete: () => void }>(x: T): T => { trash.push(x); return x; };
  try {
    const solid = (g: THREE.BufferGeometry) => {
      const mesh = new mk.Mesh({ numProp: 3, vertProperties: Float32Array.from(g.getAttribute('position').array as ArrayLike<number>), triVerts: Uint32Array.from(g.getIndex()!.array) });
      return keep(new mk.Manifold(mesh.merge()));
    };
    const A = solid(a), B = solid(b), va = A.volume();
    if (!(va > 0) || !(B.volume() > 0)) return null;   // kapalı kurulamadı (hata durumunda hacim 0)
    const common = keep(A.intersect(B)).volume();
    if (!Number.isFinite(common) || common < -1e-6 || common > va + 1e-3) return null;
    return { common: Math.max(0, common), outside: Math.max(0, va - common) };
  } catch { return null; }
  finally { for (const x of trash) { try { x.delete(); } catch { /* bırakılmış */ } } }
}

/** Prizma kesimi — duvar / kolon / kirişe çizilen Shape · Cut · Pocket (SketchHost). `loops` derinlik sırasıyla (çift: dolu, tek: delik), düzlem (x, y)
 *  koordinatında; `m` düzlem (x, y, dışa normal) → ağın koordinatı; depth: yüzden içeri kesim derinliği. `boxes`: kapı / pencere boşlukları.
 *  Çekirdek yüklenmediyse ya da ağ kapalı değilse null (çağıran kesilmemiş ağı gösterir). `bad`: hiçbir şey bırakmayan / kesmeyen adımların sırası. */
export interface PrismCut { op: 'cut' | 'shape'; loops: { pts: { x: number; y: number }[]; depth: number }[]; m: THREE.Matrix4; depth: number }
export function cutMeshByPrisms(geo: THREE.BufferGeometry, boxes: { min: V3; max: V3 }[], cuts: PrismCut[]): { geo: THREE.BufferGeometry; bad: number[] } | null {
  const mk = _mk, src = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!mk || !src) return null;
  const trash: Array<{ delete: () => void }> = [], bad: number[] = [];
  const keep = <T extends { delete: () => void }>(x: T): T => { trash.push(x); return x; };
  try {
    const idx = geo.getIndex(), n = idx ? idx.count : src.count, tri = new Uint32Array(n);
    for (let i = 0; i < n; i++) tri[i] = idx ? idx.getX(i) : i;
    let solid = keep(new mk.Manifold(new mk.Mesh({ numProp: 3, vertProperties: Float32Array.from(src.array as ArrayLike<number>), triVerts: tri }).merge()));
    if (!(solid.volume() > 0)) return null;
    for (const b of boxes) solid = keep(solid.subtract(keep(keep(mk.Manifold.cube([b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]])).translate(b.min))));
    const LIFT = 1;
    cuts.forEach((c, i) => {
      let cs = keep(new mk.CrossSection([]));
      for (const l of c.loops) {
        const pts = l.pts.map(p => [p.x, p.y] as [number, number]), area = pts.reduce((a, p, k) => { const q = pts[(k + 1) % pts.length]; return a + p[0] * q[1] - p[1] * q[0]; }, 0);
        const one = keep(new mk.CrossSection([area < 0 ? pts.reverse() : pts]));
        cs = keep(l.depth % 2 ? cs.subtract(one) : cs.add(one));
      }
      const tool = keep(keep(cs.extrude(c.depth + LIFT)).transform(c.m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -c.depth)).elements as unknown as Parameters<InstanceType<MeshKernelApi['Manifold']>['transform']>[0]));
      const next = keep(c.op === 'shape' ? solid.intersect(tool) : solid.subtract(tool));
      if (next.isEmpty() || !(next.volume() > 1)) { bad.push(i); return; }
      solid = next;
    });
    const m = solid.getMesh(), P = new Float32Array(m.triVerts.length * 3);
    for (let i = 0; i < m.triVerts.length; i++) for (let k = 0; k < 3; k++) P[i * 3 + k] = m.vertProperties[m.triVerts[i] * m.numProp + k];
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(P, 3));
    return { geo: out, bad };
  } catch (err) {
    console.warn('[YAGO][KESİM] mekân nesnesi kesilemedi:', (err as Error)?.message ?? err);
    return null;
  } finally { for (const x of trash) { try { x.delete(); } catch { /* bırakılmış */ } } }
}

// ───────── İşçi iletisi ─────────
export interface CutJob { id: number; base: Uint8Array; specs: ToolSpec[]; pb: CutBox; simplify: boolean }
export type CutReply =
  | { type: 'ready'; ms: number }
  | { type: 'failed'; msg: string }
  | { type: 'done'; id: number; ok: true; bytes: Uint8Array; mesh: MeshData; ms: number }
  | { type: 'done'; id: number; ok: false; msg: string; ms: number };

// ───────── İstemci (ana iş parçacığı) ─────────
/* Tek işçi, tek iş: OCC işçide de eşzamanlıdır. Kuyruk ana iş parçacığında tutulur → aynı panelin bekleyen eski işi gönderilmeden düşürülür. */
type Waiter = { job: CutJob; key: string; resolve: (r: CutReply) => void };
let _worker: Worker | null = null, _ready = false, _broken = false, _busy: Waiter | null = null;
const _queue: Waiter[] = [];
let _seq = 0;
/* BELLEK (Goker, 18 Ara 2026: "program çok bellek harcıyor"). İşçinin kendi OCC örneği ~200 MB tutar: açılışta yüklenmez, IDLE_MS boyunca iş
   gelmezse kapanır. HIZ (23 Ara 2026: "bağlayıcılar yerleşirken takılıyor"): işçi kapalıyken ilk kesimler ana iş parçacığında yapılıyordu
   (ölçüm: tek seferde ~1 sn donma — her 90 sn'lik aradan sonra yeniden). Artık bir yerleştirme aracı açılınca işçi önden başlar (PanelEngine)
   ve kesim, işçi hazır olana dek kuyrukta bekler: delikler biraz geç gelir, ekran donmaz. */
const IDLE_MS = 90_000;
let _idle: ReturnType<typeof setTimeout> | 0 = 0;
const armIdle = () => {
  if (_idle) clearTimeout(_idle);
  _idle = setTimeout(() => {
    _idle = 0; stopCutWorker();
  }, IDLE_MS);
};
/** Kesim işçiye verilebilir mi (kapalıysa başlatılır; açılırken gelen iş kuyrukta bekler). Tarayıcı desteklemiyorsa / çöktüyse false. */
export const cutWorkerReady = (): boolean => {
  if (!_worker && !_broken) startCutWorker();
  if (_ready) armIdle();
  return !!_worker && !_broken;
};
/** İşçiyi kapatır (çizim kapanınca belleği hemen bırakmak için). İş sürüyorsa boşta kalınca kendisi kapanır. */
export function stopCutWorker(): void {
  if (!_worker || _busy || _queue.length) return;
  if (_idle) { clearTimeout(_idle); _idle = 0; }
  try { _worker.terminate(); } catch { /* zaten kapalı */ }
  _worker = null; _ready = false;
}
/** İşçiyi başlatır (kapalıysa): yerleştirme aracı açılınca ya da ilk kesim isteğinde. */
export function startCutWorker(): void {
  if (_worker || _broken || typeof Worker === 'undefined') return;
  try {
    _worker = new Worker(new URL('./CutWorker.ts', import.meta.url), { type: 'module' });
  } catch (err) { _broken = true; console.warn('[YAGO][KESİM] işçi başlatılamadı, kesim ana iş parçacığında:', (err as Error)?.message ?? err); return; }
  _worker.onmessage = (e: MessageEvent<CutReply>) => {
    const r = e.data;
    if (r.type === 'ready') { _ready = true; armIdle(); pump(); return; }
    if (r.type === 'failed') { fail(r.msg); return; }
    const w = _busy; _busy = null;
    if (w && w.job.id === r.id) w.resolve(r);
    armIdle();
    pump();
  };
  _worker.onerror = e => fail(e.message || 'worker error');
}
function fail(msg: string): void {
  if (_broken) return;
  _broken = true; _ready = false;
  console.warn('[YAGO][KESİM] işçi kullanılamıyor, kesim ana iş parçacığında:', msg);
  try { _worker?.terminate(); } catch { /* zaten kapalı */ }
  const all = [...(_busy ? [_busy] : []), ..._queue.splice(0)];
  _busy = null;
  for (const w of all) w.resolve({ type: 'done', id: w.job.id, ok: false, msg: 'worker unavailable', ms: 0 });
}
function pump(): void {
  if (!_ready || _busy || !_worker) return;
  const w = _queue.shift(); if (!w) return;
  _busy = w;
  _worker.postMessage(w.job, [w.job.base.buffer]);
}
/** Kesim işini işçiye verir. `key` (panel kimliği) aynı olan, henüz gönderilmemiş eski iş düşürülür (yanıtı ok: false, msg 'superseded'). */
export function cutInWorker(key: string, base: Uint8Array, specs: ToolSpec[], pb: CutBox, simplify: boolean): Promise<CutReply> {
  return new Promise(resolve => {
    for (let i = _queue.length - 1; i >= 0; i--) {
      if (_queue[i].key !== key) continue;
      const [old] = _queue.splice(i, 1);
      old.resolve({ type: 'done', id: old.job.id, ok: false, msg: 'superseded', ms: 0 });
    }
    _queue.push({ job: { id: ++_seq, base, specs, pb, simplify }, key, resolve });
    pump();
  });
}

// ───────── İşçi önyüklemesi (yalnız işçi kapsamında) ─────────
const workerScope = (globalThis as { WorkerGlobalScope?: abstract new () => unknown }).WorkerGlobalScope;
const IN_WORKER = typeof self !== 'undefined' && !!workerScope && self instanceof workerScope;
if (IN_WORKER) {
  const scope = self as unknown as { postMessage: (m: CutReply, t?: Transferable[]) => void; onmessage: ((e: MessageEvent<CutJob>) => void) | null };
  const units: UnitCache = new Map();
  let oc: Occ = null;
  const t0 = performance.now();
  initOpenCascade()
    .then((o: Occ) => { oc = o; setOC(o); scope.postMessage({ type: 'ready', ms: performance.now() - t0 }); })
    .catch((err: unknown) => scope.postMessage({ type: 'failed', msg: String((err as Error)?.message ?? err) }));
  scope.onmessage = (e: MessageEvent<CutJob>) => {
    const job = e.data, t = performance.now();
    try {
      const base = shapeFromBytes(oc, job.base);
      const cut = cutBySpecs(oc, base, job.specs, job.pb, job.simplify, units);
      if (!cut) throw new Error('nothing was cut');
      const mesh = meshDataOf(oc, cut), bytes = shapeToBytes(oc, cut);
      const transfer: Transferable[] = [bytes.buffer, mesh.vertices.buffer, mesh.triangles.buffer];
      if (mesh.brep) { transfer.push(mesh.brep.tri.buffer, mesh.brep.curved.buffer); if (mesh.brep.normals) transfer.push(mesh.brep.normals.buffer); }
      try { base.delete?.(); cut.delete?.(); } catch { /* bırakılmış */ }
      scope.postMessage({ type: 'done', id: job.id, ok: true, bytes, mesh, ms: performance.now() - t }, transfer);
    } catch (err) {
      scope.postMessage({ type: 'done', id: job.id, ok: false, msg: String((err as Error)?.message ?? err), ms: performance.now() - t });
    }
  };
}
