/* KERTİK (Notch) — mekândaki KOLON / KİRİŞ dolabın içine giriyorsa dolap kendiliğinden kertilir, kolonun / kirişin geldiği yer kertik
   panelleriyle örülür (Goker, 24 Ara 2026 — "dolap ne olursa olsun kertik olmalı, kertik panelleri örülsün mutlaka; animasyonla yerleştirme,
   direkt akıcı şekilde kertikli panelleri göreyim").

   AKIŞ (hepsi otomatik; kullanıcı yalnız seçenek değiştirir):
   1) Engel kaynağı (Space: kolonlar + kirişler) ya da bir gövdenin yeri / ölçüsü değişince `requestNotchSync` → her gövde için engellerin
      gövde-yerel kutusu çıkarılır, gövdeyle kesişenler `parameters.notch.voids`e yazılır (Geometry › KERTİK: kayıt + etkin boşluk).
   2) Gövde katısı yeniden kurulur (Geometry.rebuildBodySolid boşlukları kutudan çıkarır) → gövdenin bütün panelleri motorun olağan yoluyla
      yeni şekle oturur (üst / alt L olur, yan kısalır, raf kertilir …). Hızlı gövde varsa ayarı yerinde yeniden uygulanır.
   3) `placeNotchPanels`: boşluğun gövde içinde kalan her yüzüne bir kertik paneli (VirtualFace.notch) — rolü Panel rules'taki hazır roller:
      Column side · Column front · Beam front · Beam horizontal (ConnectorService.notchTypeOf) → kenar bandı ve bağlayıcı kuralları oradan.

   BİRLEŞİMLER = VF SIRASI + UÇ KURALI (motorun kendi yolu; panele adım yazılmaz):
   · Kertik paneli ↔ gövde panelleri: varsayılan ARADA (kertik panelleri gövde panellerinden SONRA sıralanır → üst / alt / yan onları keser);
     `over` seçilirse en BAŞA sıralanır → kertik paneli boydan boya geçer, gövde panelleri ona dayanır.
   · İki kertik paneli (içbükey gövde köşesi): geçen panelin o ucu kalınlık kadar uzar (VirtualFace.quickEdges); varsayılan yan / yatay panel
     geçer (rol kurallarındaki bantlı ön kenar onda), `frontPasses` seçilirse ön panel geçer.
   · `parts[yüz] = 'back'`: o yüze panel yerine arkalık (BackGroup.notchKey) — sınırları kertik ve gövde panelleri.
   Kertik panelleri giriş animasyonu oynamaz (store.sceneSwap.quiet). */
import * as THREE from 'three';
import { type CavityBox, type Shape, type VirtualFace, useAppStore, shapeById, childPanelsOf, panelOfVf, requestRebuild, sceneSwap } from './store';
import {
  type BoxSize, type NotchFaceKey, type NotchOpts, type NotchSrc, type NotchState, type NotchVoid, type Vec3, NOTCH_GAP,
  axisIndexOf, errMsg, getFacesAndGroups, getShapeMatrix, initReplicad, localBboxOf, notchBoxOf, notchBoxesOf, notchGapOf, notchInnerFaces, notchOptsOf, notchStateOf,
  rebuildBodySolid, round1,
} from './Geometry';
import { type FaceCtx, applyQuickBody, baseLiftOf, panelShape, quickBodyOf, quickBodyVfsOf, slabOf, vfOnFace } from './PanelGroupService';
import { isDoorPanel } from './DoorService';
import { backCandidatesAt, backPreviewStamp, createBackGroupFromPick, deleteBackGroupWithMembers, isBackPanel, BACK_INSET, BACK_SETBACK, BACK_THICKNESS } from './BackService';
import { bodyFrontAxis } from './PlinthService';

/** Mekândaki engel (dünya): plan çokgeni (dünya X, Z) + kot aralığı. */
export interface NotchObstacle { id: string; kind: NotchSrc; poly: Array<[number, number]>; y0: number; y1: number }
export type NotchPartMode = 'panel' | 'back';
/** Kertik yüzünün düzlemi: yan (cepheye dik düşey) · ön (cepheye paralel düşey) · yatay. */
export type NotchPlane = 'side' | 'front' | 'horiz';
export interface NotchFace { key: NotchFaceKey; axis: 0 | 1 | 2; sign: 1 | -1; plane: NotchPlane; mode: NotchPartMode }
export interface NotchInfo {
  id: string; kind: NotchSrc; box: { min: Vec3; max: Vec3 }; opts: NotchOpts; gap: number; faces: NotchFace[];
  /** kertik panellerinin kalınlığı (hızlı gövdenin kalınlığı, yoksa 18) */ t: number;
}
export const NOTCH_THICKNESS = 18;
export const notchKey = (id: string, face: NotchFaceKey) => `${id}:${face}`;
export const isNotchVf = (vf: Pick<VirtualFace, 'notch'> | undefined | null): boolean => !!vf?.notch;
const sizeOf = (body: Shape): BoxSize => ({ width: body.parameters?.width || 1, height: body.parameters?.height || 1, depth: body.parameters?.depth || 1 });
const dirOf = (k: NotchFaceKey): Vec3 => { const d: Vec3 = [0, 0, 0]; d[axisIndexOf(k)] = k[1] === '+' ? 1 : -1; return d; };
const planeOf = (body: Shape, axis: 0 | 1 | 2): NotchPlane =>
  (axis === 1 ? 'horiz' : axisIndexOf(bodyFrontAxis(body).facing) === axis ? 'front' : 'side');

/** Gövdenin kertikleri (etkin boşluk + seçenekler + yüzler). Okuma amaçlı: kart, satır, yerleşim aynı listeyi kullanır. */
export function notchesOf(body: Shape | undefined | null): NotchInfo[] {
  if (!body) return [];
  const st = notchStateOf(body.parameters), size = sizeOf(body), t = Math.max(1, quickBodyOf(body)?.thickness ?? NOTCH_THICKNESS);
  return notchBoxesOf(body.parameters, size).map(b => {
    const opts = notchOptsOf(st, b.id);
    const faces = notchInnerFaces(b, size).map((key): NotchFace => {
      const axis = axisIndexOf(key);
      return { key, axis, sign: key[1] === '+' ? 1 : -1, plane: planeOf(body, axis), mode: opts.parts?.[key] === 'back' ? 'back' : 'panel' };
    });
    return { id: b.id, kind: b.kind, box: { min: b.min, max: b.max }, opts, gap: notchGapOf(opts), faces, t };
  });
}
/** Köşede GEÇME önceliği (küçük = geçer): arkalık hep sonda; `frontPasses` ön paneli öne alır. */
const passRank = (f: NotchFace, o: NotchOpts): number =>
  (f.mode === 'back' ? 9 : (o.frontPasses ? { front: 0, horiz: 1, side: 2 } : { side: 0, horiz: 1, front: 2 })[f.plane]);
export const notchPassOrder = (n: Pick<NotchInfo, 'faces' | 'opts'>): NotchFace[] => [...n.faces].sort((a, b) => passRank(a, n.opts) - passRank(b, n.opts));

/* ───────── GÖVDE YÜZÜ SÜZGECİ ─────────
   Kertik yüzleri gövdenin yön rollerini (sol / sağ / arka / üst) taşır ama oraya gövde paneli / arkalık DEĞİL kertik paneli gelir: hızlı gövde
   rol yüzlerini bununla süzer. Yüz = boşluğun iç yüzünün düzleminde ve o yüzle örtüşüyor (kolonun önü ile kirişin önü aynı düzlemdeyse gövdede
   TEK L yüz olur — merkezi iki boşluğun da dışına düşebilir, o yüzden merkeze değil yüzün kutusuna bakılır). */
export function notchFaceTest(body: Shape | undefined | null): (f: { center: Vec3; normal: Vec3; bounds?: { min: Vec3; max: Vec3 } }) => boolean {
  const list = body ? notchesOf(body) : [];
  if (!list.length) return () => false;
  return f => list.some(n => n.faces.some(nf => {
    if (f.normal[nf.axis] * nf.sign > -0.9) return false;
    const at = nf.sign > 0 ? n.box.max[nf.axis] : n.box.min[nf.axis];
    if (Math.abs(f.center[nf.axis] - at) > 1) return false;
    const lo = f.bounds?.min ?? f.center, hi = f.bounds?.max ?? f.center;
    return [0, 1, 2].every(a => a === nf.axis || (hi[a] > n.box.min[a] + 1 && lo[a] < n.box.max[a] - 1) || (lo === hi && lo[a] > n.box.min[a] - 1 && lo[a] < n.box.max[a] + 1));
  }));
}
/** Arkalığın yeniden kurulması gerektiğini gösteren iz: kertikler + yüzleri + panel / arkalık seçimleri (hızlı gövde saklar, karşılaştırır).
 *  Köşe birleşimi ve arada / boydan boya seçimi ize girmez: arkalığın sınır panelleri aynı kalır, arkalık onları canlı izler. */
export const notchSignature = (body: Shape | undefined | null): string =>
  notchesOf(body).map(n => `${n.id}[${n.box.min.map(Math.round)}|${n.box.max.map(Math.round)}]${n.faces.map(f => f.key + f.mode[0]).join('')}`).join(';');

/* ───────── KERTİK PANELLERİ ───────── */
const notchVfsOf = (bodyId: string, vfs = useAppStore.getState().virtualFaces) => vfs.filter(f => f.shapeId === bodyId && !!f.notch);
const notchBacksOf = (bodyId: string) => useAppStore.getState().backGroups.filter(g => g.shapeId === bodyId && !!g.notchKey);
const ROLE_NAME: Record<NotchPlane, Record<NotchSrc, string>> = {
  side: { col: 'Column side', beam: 'Column side' }, front: { col: 'Column front', beam: 'Beam front' }, horiz: { col: 'Beam horizontal', beam: 'Beam horizontal' },
};
export const notchFaceName = (kind: NotchSrc, plane: NotchPlane) => ROLE_NAME[plane][kind];

/** Kertik panellerini (ve "arkalık" seçilen yüzlerin arkalıklarını) gövdenin şimdiki kertiklerine göre kurar / günceller / kaldırır.
 *  Aynı yüzün paneli yerinde güncellenir (VF ve panel kimliği korunur: bağlayıcı / bant seçimleri, kullanıcının adımları kalır).
 *  Gövdede başka panel yoksa kertik paneli de kurulmaz (boş küp yalnız kertilir). Değişiklik olduysa true. */
export async function placeNotchPanels(bodyId: string): Promise<boolean> {
  const st = useAppStore.getState();
  const body = shapeById(bodyId, st.shapes); if (!body?.geometry) return false;
  const prevVfs = notchVfsOf(bodyId, st.virtualFaces);
  const prev = new Map(prevVfs.map(v => [notchKey(v.notch!.id, v.notch!.face), { vf: v, panel: panelOfVf(v.id, st.shapes) }]));
  const prevPanelIds = new Set([...prev.values()].map(p => p.panel?.id).filter((id): id is string => !!id));
  const mine = new Set(prevVfs.map(v => v.id));
  const backVfIds = new Set(notchBacksOf(bodyId).flatMap(g => g.memberVfIds));
  const others = childPanelsOf(bodyId, st.shapes).filter(p => !prevPanelIds.has(p.id) && !backVfIds.has(p.parameters?.virtualFaceId));
  const list = others.length ? notchesOf(body) : [];
  const wantBack = new Map(list.flatMap(n => n.faces.filter(f => f.mode === 'back').map(f => [notchKey(n.id, f.key), { n, f }] as const)));
  let changed = false;
  for (const g of notchBacksOf(bodyId)) if (!wantBack.has(g.notchKey!)) { deleteBackGroupWithMembers(g.id); changed = true; }
  if (!list.length && !prevVfs.length) return changed;

  await initReplicad();
  const eff = body.geometry, { faces, groups } = getFacesAndGroups(eff), box = localBboxOf(eff);
  if (!box) return changed;
  const ctx: FaceCtx = { body, eff, faces, groups, W2L: getShapeMatrix(body).clone().invert(), box };
  const size = sizeOf(body), B = [size.width, size.height, size.depth];
  const quick = quickBodyOf(body), lift = quick && quickBodyVfsOf(bodyId, st.virtualFaces).length ? Math.max(0, baseLiftOf(quick)) : 0;

  // SIRA: "arada" kertikler gövde panellerinden sonra (hızlı gövde parçalarının / iç panellerden önceki gövde panellerinin ardına),
  // "geçen" kertikler en başa (baza seti yer tutucusunun ardına).
  const bodyVfs = st.virtualFaces.filter(f => f.shapeId === bodyId && !mine.has(f.id));
  const lastQuick = bodyVfs.reduce((k, f, i) => (f.quickBody ? i : k), -1);
  const firstInner = bodyVfs.findIndex(f => f.interior && !f.plinthId);
  const cutBetween = lastQuick >= 0 ? lastQuick + 1 : firstInner >= 0 ? firstInner : bodyVfs.length;
  const firstReal = bodyVfs.findIndex(f => !f.plinthId), cutOver = firstReal < 0 ? bodyVfs.length : firstReal;
  const stampOf = (p: Shape): Shape | null => (isDoorPanel(p) ? null : isBackPanel(p) ? backPreviewStamp(p) : p);
  const panelsBefore = (cut: number): Shape[] => {
    const ids = new Set(bodyVfs.slice(0, cut).map(f => f.id));
    return others.filter(p => ids.has(p.parameters?.virtualFaceId)).map(stampOf).filter((p): p is Shape => !!p);
  };

  const made: Array<{ vf: VirtualFace; shape: Shape; over: boolean }> = [];
  for (const n of list) {
    const over = !!n.opts.over, order = notchPassOrder(n);
    const siblings: Shape[] = [...panelsBefore(over ? cutOver : cutBetween), ...made.filter(m => over || !m.over).map(m => m.shape)];
    for (const [rank, f] of order.entries()) {
      if (f.mode !== 'panel') continue;
      const key = notchKey(n.id, f.key), old = prev.get(key);
      const nrm: Vec3 = [0, 0, 0]; nrm[f.axis] = -f.sign;
      const seed = new THREE.Vector3(...([0, 1, 2].map(a => (a === f.axis ? (f.sign > 0 ? n.box.max[a] : n.box.min[a])
        : (Math.max(0, n.box.min[a]) + Math.min(B[a], n.box.max[a])) / 2)) as Vec3));
      // Köşede GEÇEN panel: sırada sonra gelen (başka eksendeki) her yüzün yönünde kalınlık kadar uzar → içbükey köşe dolar.
      const edges = order.slice(rank + 1).filter(g => g.axis !== f.axis).map(g => ({ dir: dirOf(g.key), amount: n.t }));
      // Ayaklı gövdede boydan boya geçen düşey kertik paneli de yanlar gibi ayak payı kadar yukarıda biter.
      const band = over && lift > 0 && f.axis !== 1 && quick?.base === 'legs' ? { n: [0, -1, 0] as Vec3, from: 'contour' as const, skip: lift } : undefined;
      // Panel KENDİ kertiğinin yüzünde kalır (komşu kertiğin yüzüyle aynı düzlemde birleşen L yüzü paylaşırlar): bölge kertik kutusuna kırpılır.
      const BIG = 1e6, clip = { min: n.box.min.map((q, a) => (a === f.axis ? -BIG : Math.max(0, q))) as Vec3, max: n.box.max.map((q, a) => (a === f.axis ? BIG : Math.min(B[a], q))) as Vec3 };
      const fresh = vfOnFace(ctx, nrm, seed, siblings, old?.vf.description ?? '', undefined, undefined, undefined, { band, edges, clip });
      if (!fresh) continue;
      const o = old?.vf;
      const vf: VirtualFace = {
        ...fresh, id: o?.id ?? fresh.id, notch: { id: n.id, face: f.key }, doorBound: o?.doorBound ?? false, backBound: o?.backBound ?? true,
        ...(o?.panelType ? { panelType: o.panelType } : {}), ...(o?.connectorSets ? { connectorSets: o.connectorSets } : {}),
        ...(o?.connectorFlip !== undefined ? { connectorFlip: o.connectorFlip } : {}), ...(o?.connectorEdges ? { connectorEdges: o.connectorEdges } : {}),
        ...(o?.edgeBands ? { edgeBands: o.edgeBands } : {}),
      };
      const slab = await slabOf(vf.vertices, vf.normal, n.t);
      if (!slab) continue;
      const extra: Record<string, unknown> = {}, op = old?.panel?.parameters as { transformSteps?: unknown[]; extrudeSteps?: unknown[] } | undefined;
      if (op?.transformSteps?.length) extra.transformSteps = op.transformSteps;
      if (op?.extrudeSteps?.length) extra.extrudeSteps = op.extrudeSteps;
      const shape = panelShape(body, vf, made.length, slab.geo, slab.rp, n.t, extra, old?.panel);
      made.push({ vf, shape, over });
      siblings.push({ ...shape, ...(edges.length ? { __quickOut: edges.map(e => e.dir) } : {}) } as Shape);
    }
  }

  const keepVf = new Set(made.map(m => m.vf.id)), keepPanel = new Map(made.map(m => [m.shape.id, m.shape]));
  const sameAsBefore = made.length === prevVfs.length && made.every(m => {
    const o = prev.get(notchKey(m.vf.notch!.id, m.vf.notch!.face))?.vf;
    return !!o && JSON.stringify([o.vertices, o.quickEdges ?? null, o.quickBand ?? null, o.regionClip ?? null]) === JSON.stringify([m.vf.vertices, m.vf.quickEdges ?? null, m.vf.quickBand ?? null, m.vf.regionClip ?? null]);
  });
  // Sıra da aynı mı (seçenek değişti: arada ↔ geçer)
  const orderNow = st.virtualFaces.filter(f => f.shapeId === bodyId).map(f => f.id).join('|');
  for (const m of made) if (!m.shape.id || !prevPanelIds.has(m.shape.id)) sceneSwap.still.add(m.shape.id);
  useAppStore.setState(s => {
    const rest = s.virtualFaces.filter(f => !mine.has(f.id));
    const own = rest.filter(f => f.shapeId === bodyId), at = (k: number) => (k < own.length ? rest.indexOf(own[k]) : own.length ? rest.indexOf(own[own.length - 1]) + 1 : rest.length);
    const iOver = at(cutOver), iBetween = at(cutBetween);
    const vOver = made.filter(m => m.over).map(m => m.vf), vBetween = made.filter(m => !m.over).map(m => m.vf);
    const virtualFaces = [...rest.slice(0, iOver), ...vOver, ...rest.slice(iOver, iBetween), ...vBetween, ...rest.slice(iBetween)];
    const dropPanel = new Set([...prevPanelIds].filter(id => !keepPanel.has(id)));
    const shapes = s.shapes.filter(x => !dropPanel.has(x.id)).map(x => keepPanel.get(x.id) ?? x);
    const added = made.map(m => m.shape).filter(p => !s.shapes.some(x => x.id === p.id));
    const row = typeof s.selectedPanelRow === 'string' ? s.selectedPanelRow.replace(/^vf-/, '') : null;
    return { virtualFaces, shapes: [...shapes, ...added], ...(row && mine.has(row) && !keepVf.has(row) ? { selectedPanelRow: null } : {}) };
  });
  const orderAfter = useAppStore.getState().virtualFaces.filter(f => f.shapeId === bodyId).map(f => f.id).join('|');
  if (!sameAsBefore || orderNow !== orderAfter) changed = true;
  const { whenRebuildIdle } = await import('./PanelEngine');
  if (changed) { await requestRebuild(bodyId); await whenRebuildIdle(bodyId); }

  // "Arkalık" seçilen yüzler: kertik ve gövde panelleri yerleştikten sonra, o yüzdeki en geniş aday.
  if (wantBack.size) {
    const live = new Map(notchBacksOf(bodyId).map(g => [g.notchKey!, g]));
    const b = quick?.back, placed: string[] = [];
    for (const [key, { n, f }] of wantBack) {
      if (live.has(key)) continue;
      const now = shapeById(bodyId); if (!now) break;
      const faceBox: CavityBox = { min: n.box.min.map(q => Math.max(0, q)) as Vec3, max: n.box.max.map((q, a) => Math.min(B[a], q)) as Vec3 };
      const at = f.sign > 0 ? n.box.max[f.axis] : n.box.min[f.axis];
      faceBox.min[f.axis] = at; faceBox.max[f.axis] = at;
      const click = [0, 1, 2].map(a => (faceBox.min[a] + faceBox.max[a]) / 2) as Vec3;
      // Komşu kertik paneli yüzün DIŞINDA (içbükey köşenin ötesinde) durur: sınır sayılsın diye yüz kutusu o yöne kalınlık kadar açılır.
      for (const g of n.faces) if (g.axis !== f.axis) { if (g.sign > 0) faceBox.max[g.axis] += n.t + 1; else faceBox.min[g.axis] -= n.t + 1; }
      // En çok panelle sınırlanan aday (eşitlikte en geniş): arkalık gövde kenarına değil alt / üst / yan panellere otursun.
      const pick = backCandidatesAt(now, f.axis, -f.sign as 1 | -1, click, undefined, undefined, faceBox).sort((a, c) => c.boundPanelCount - a.boundPanelCount || c.area - a.area)[0];
      if (!pick) { console.warn('[YAGO][KERTİK] arkalık adayı yok:', key); continue; }
      const g = createBackGroupFromPick(bodyId, pick, b?.enabled ? b.placement : 'inner', `${notchFaceName(n.kind, f.plane)} back`, {
        thickness: Math.max(1, b?.thickness ?? BACK_THICKNESS), setback: Math.max(0, b?.setback ?? BACK_SETBACK), inset: Math.max(0, b?.inset ?? BACK_INSET), notchKey: key,
      }, false);
      if (g) { changed = true; placed.push(...g.memberVfIds); }
    }
    // Kertik arkalığı da kertik panellerinin sıradaki yerinde durur (sona eklenirse raf / dikme onu engel saymaz, içinden geçer).
    if (placed.length) {
      const ids = new Set(placed);
      useAppStore.setState(s => {
        const rest = s.virtualFaces.filter(f => !ids.has(f.id)), own = rest.filter(f => f.shapeId === bodyId);
        const lastNotch = own.reduce((k, f, i) => (f.notch ? i : k), -1), lastQ = own.reduce((k, f, i) => (f.quickBody ? i : k), -1), inner = own.findIndex(f => f.interior && !f.plinthId);
        const k = lastNotch >= 0 ? lastNotch + 1 : lastQ >= 0 ? lastQ + 1 : inner;
        if (k < 0 || k >= own.length) return {};
        const at = rest.indexOf(own[k]);
        return { virtualFaces: [...rest.slice(0, at), ...s.virtualFaces.filter(f => ids.has(f.id)), ...rest.slice(at)] };
      });
      // (yeniden üretim: yeni arkalık parçalarının panelleri doğunca motor kendiliğinden ister)
    }
  }
  return changed;
}

/* ───────── UYGULAMA ───────── */
/** Hızlı gövdesi olmayan dolap: kertiğe değen gövde panelleri yüzün yeni (L / kertikli) şeklini alsın diye "yüzeyin şeklini al" açılır;
 *  kertik kalkınca bu açılanlar geri kapanır (`NotchState.fit`). */
function markFit(bodyId: string): void {
  const st = useAppStore.getState(), body = shapeById(bodyId, st.shapes); if (!body) return;
  const state = notchStateOf(body.parameters), boxes = notchBoxesOf(body.parameters, sizeOf(body));
  const was = new Set((state as NotchState & { fit?: string[] }).fit ?? []), now: string[] = [];
  const touches = (p: Shape | undefined) => {
    const bb = p?.geometry ? localBboxOf(p.geometry) : null; if (!bb) return false;
    const lo = [bb.min.x, bb.min.y, bb.min.z], hi = [bb.max.x, bb.max.y, bb.max.z];
    return boxes.some(b => [0, 1, 2].every(a => lo[a] < b.max[a] + 1 && hi[a] > b.min[a] - 1));
  };
  const patch = new Map<string, boolean>();
  for (const vf of st.virtualFaces) {
    if (vf.shapeId !== bodyId || vf.interior || vf.curved || vf.notch || !vf.parentFaceShape) continue;
    const hit = touches(panelOfVf(vf.id, st.shapes));
    if (hit && (!vf.fitFaceShape || was.has(vf.id))) { now.push(vf.id); if (!vf.fitFaceShape) patch.set(vf.id, true); }
    else if (!hit && was.has(vf.id) && vf.fitFaceShape) patch.set(vf.id, false);
  }
  if (!patch.size && now.length === was.size && now.every(id => was.has(id))) return;
  useAppStore.setState(s => ({
    virtualFaces: patch.size ? s.virtualFaces.map(f => (patch.has(f.id) ? { ...f, fitFaceShape: patch.get(f.id) } : f)) : s.virtualFaces,
    shapes: s.shapes.map(x => (x.id === bodyId ? { ...x, parameters: { ...x.parameters, notch: { ...notchStateOf(x.parameters), fit: now } } } : x)),
  }));
}
/** Kertiğe değen RAF / DİKME grupları: "düz kutu" hacimle yerleşmiş grup kertiğin önünde düz kesilirdi (raf kolonun iki yanına uzanmazdı) —
 *  bölgenin tam şeklini alsın diye şekilli hacme çevrilir; kertik kalkınca çevrilenler geri döner (`NotchState.boxGroups`). */
function markGroups(bodyId: string): void {
  const st = useAppStore.getState(), body = shapeById(bodyId, st.shapes); if (!body) return;
  const state = notchStateOf(body.parameters) as NotchState & { boxGroups?: string[] };
  const list = notchesOf(body), was = new Set(state.boxGroups ?? []), now: string[] = [];
  const touches = (c: CavityBox) => list.some(n => [0, 1, 2].every(a => c.min[a] < n.box.max[a] + n.t + 2 && c.max[a] > n.box.min[a] - n.t - 2));
  for (const g of st.panelGroups) {
    if (g.shapeId !== bodyId) continue;
    const hit = touches(g.cavity);
    if (hit && (g.boxMode || was.has(g.id))) { now.push(g.id); if (g.boxMode) st.updatePanelGroup(g.id, { boxMode: false }); }
    else if (!hit && was.has(g.id) && !g.boxMode) st.updatePanelGroup(g.id, { boxMode: true });
  }
  if (now.length === was.size && now.every(id => was.has(id))) return;
  useAppStore.setState(s => ({ shapes: s.shapes.map(x => (x.id === bodyId ? { ...x, parameters: { ...x.parameters, notch: { ...notchStateOf(x.parameters), boxGroups: now } } } : x)) }));
}
/** Gövdenin panellerini şimdiki kertiklere oturtur (gövde katısı önceden güncellenmiş olmalı). Tek motor oturumu, animasyonsuz.
 *  `light`: gövde ve kertik yüzleri aynı, yalnız kertik panellerinin birleşimi / sırası değişti → gövde parçalarına dokunulmaz. */
export async function applyNotch(bodyId: string, light = false): Promise<void> {
  const { withEngineSession, whenBodySettled, whenRebuildIdle } = await import('./PanelEngine');
  sceneSwap.quiet++;
  try {
    await withEngineSession('Fitting the notch', async () => {
      const body = shapeById(bodyId); if (!body) return;
      const quick = quickBodyOf(body);
      markGroups(bodyId);
      // Hızlı gövde: ayarı yerinde yeniden uygulanır (parçalar yeni yüzlere oturur, arkalık yeni sınırlarla kurulur); kertik panelleri o akışın
      // içinde, arkalıktan ÖNCE yerleşir (PanelGroupService.applyQuickBodyInner → placeNotchPanels).
      if (light) await placeNotchPanels(bodyId);
      else if (quick && quickBodyVfsOf(bodyId).length) await applyQuickBody(bodyId, quick, { keepParts: true });
      else {
        markFit(bodyId);
        await requestRebuild(bodyId); await whenRebuildIdle(bodyId);
        await placeNotchPanels(bodyId);
      }
      await whenBodySettled(bodyId);
    });
  } catch (e) { console.error('[YAGO][KERTİK] uygulanamadı:', errMsg(e)); }
  finally { setTimeout(() => { sceneSwap.quiet = Math.max(0, sceneSwap.quiet - 1); }, 500); }
  // Açık olan Notch satırının kertiği kalktıysa (kolon / kiriş uzaklaştı, silindi) seçim de düşer.
  const st = useAppStore.getState(), row = st.selectedPanelRow, pre = `notch-${bodyId}-`;
  if (typeof row === 'string' && row.startsWith(pre) && !notchesOf(shapeById(bodyId, st.shapes)).some(n => n.id === row.slice(pre.length))) st.setSelectedPanelRow(null);
}

/* ───────── EŞİTLEME (engeller ↔ gövdeler) ───────── */
let _source: (() => NotchObstacle[]) | null = null;
let _timer: ReturnType<typeof setTimeout> | null = null, _running = false, _again = false;
/** Engel kaynağı (Space kaydeder): mekândaki kolon ve kirişler, dünya koordinatında. */
export function setNotchSource(fn: () => NotchObstacle[]): void { _source = fn; }
const isNotchBody = (s: Shape, tempBodyId: string | null): boolean =>
  s.type !== 'panel' && !!s.replicadShape && !!s.geometry && !s.parameters?.drawerUnitId && !s.parameters?.drawerHost && !s.isReferenceBox && s.id !== tempBodyId && s.isolated !== false
  && (s.parameters?.width ?? 0) > 0 && (s.parameters?.height ?? 0) > 0 && (s.parameters?.depth ?? 0) > 0;
/** Engelin gövde-yerel kutusu (döndürülmüş gövde / kolon: eksen-hizalı kapsayan kutu). */
function localBoxOfObstacle(body: Shape, o: NotchObstacle): { min: Vec3; max: Vec3 } {
  const inv = getShapeMatrix(body).clone().invert(), bb = new THREE.Box3(), p = new THREE.Vector3();
  for (const [x, z] of o.poly) for (const y of [o.y0, o.y1]) bb.expandByPoint(p.set(x, y, z).applyMatrix4(inv));
  return { min: [round1(bb.min.x), round1(bb.min.y), round1(bb.min.z)], max: [round1(bb.max.x), round1(bb.max.y), round1(bb.max.z)] };
}
const sameVoids = (a: NotchVoid[], b: NotchVoid[]) => a.length === b.length && a.every((v, i) => v.id === b[i].id && v.kind === b[i].kind
  && [0, 1, 2].every(k => Math.abs(v.min[k] - b[i].min[k]) < 0.05 && Math.abs(v.max[k] - b[i].max[k]) < 0.05));
/** Gövdenin kertik kaydını yazar, katısını yeniden kurar ve panellerini oturtur. */
async function writeNotch(bodyId: string, next: NotchState): Promise<void> {
  const body = shapeById(bodyId); if (!body) return;
  const keep = next.voids.length || Object.keys(next.opts ?? {}).length;
  const { notch: _old, ...rest } = body.parameters as Record<string, unknown>; void _old;
  const { fit, boxGroups } = notchStateOf(body.parameters) as NotchState & { fit?: string[]; boxGroups?: string[] };
  const marks = { ...(fit?.length ? { fit } : {}), ...(boxGroups?.length ? { boxGroups } : {}) };
  const parameters = keep || Object.keys(marks).length ? { ...rest, notch: { ...next, ...marks } } : rest;
  const r = await rebuildBodySolid({ parameters });
  useAppStore.getState().updateShape(bodyId, { geometry: r.geometry, replicadShape: r.replicadShape, parameters } as Partial<Shape>);
  await applyNotch(bodyId);
}
async function syncAll(): Promise<void> {
  if (_running) { _again = true; return; }
  _running = true;
  try {
    const obstacles = _source?.() ?? [], alive = new Set(obstacles.map(o => o.id));
    const st = useAppStore.getState();
    for (const b of st.shapes.filter(s => isNotchBody(s, st.tempBodyId))) {
      const body = shapeById(b.id); if (!body) continue;
      const cur = notchStateOf(body.parameters), size = sizeOf(body), gap0 = defaultNotchGap();
      const gapOf = (id: string) => (cur.opts?.[id] ? notchGapOf(cur.opts[id]) : gap0);
      const voids = obstacles.map((o): NotchVoid => ({ id: o.id, kind: o.kind, ...localBoxOfObstacle(body, o) })).filter(v => !!notchBoxOf(v, gapOf(v.id), size));
      if (sameVoids(cur.voids, voids)) continue;
      // Silinen kolonun / kirişin seçimleri düşer; yalnız uzaklaşanınki kalır (geri gelince aynı seçimle kertilir). Yeni kertik son girilen payla doğar.
      const opts: Record<string, NotchOpts> = Object.fromEntries(Object.entries(cur.opts ?? {}).filter(([id]) => alive.has(id)));
      for (const v of voids) if (!opts[v.id] && gap0 !== NOTCH_GAP) opts[v.id] = { gap: gap0 };
      await writeNotch(body.id, { voids, ...(Object.keys(opts).length ? { opts } : {}) });
    }
  } catch (e) { console.error('[YAGO][KERTİK] eşitleme hatası:', errMsg(e)); }
  finally { _running = false; if (_again) { _again = false; requestNotchSync(0); } }
}
/** Fare tuşu basılıyken (kolon / kiriş / modül sürükleniyor) eşitleme başlamaz: motor çalışırken girişi kilitler, sürükleme takılırdı —
 *  bırakılınca hemen eşitlenir. */
let _down = false;
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pointerdown', () => { _down = true; }, true);
  for (const t of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(t, () => { _down = false; }, true);
}
/** Kertikleri engellerle eşitle (ertelenmiş, art arda istekler birleşir). Çağıranlar: Space (kolon / kiriş değişti) ve gövde izleyicisi. */
export function requestNotchSync(delay = 140): void {
  if (_timer) clearTimeout(_timer);
  // Çizim açılırken (gövdeler gizli kuruluyor) de beklenir: yarı kurulmuş gövde kertilmez.
  _timer = setTimeout(() => { _timer = null; if (_down || useAppStore.getState().sceneHidden) requestNotchSync(160); else void syncAll(); }, delay);
}
/** Hemen eşitle ve bitmesini bekle (harness / çizim açılışı). */
export const syncNotchesNow = (): Promise<void> => syncAll();
// Gövde izleyicisi: yeri / dönüşü / ölçüsü değişen ya da yeni gelen gövde yeniden ölçülür. Kertiğin kendi yazdıkları (kayıt, geometri) eşitleme
// sürerken gelir → `_running` sırasında istek birikir, sonda tek kez yeniden bakılır (kayıt aynıysa iş yapılmaz).
const bodyKey = (s: Shape) => `${s.position.join(',')}|${s.rotation.join(',')}|${s.parameters?.width},${s.parameters?.height},${s.parameters?.depth}`;
useAppStore.subscribe((s, p) => {
  if (s.shapes === p.shapes || !_source || sceneSwap.muted) return;
  const before = new Map(p.shapes.filter(x => x.type !== 'panel').map(x => [x.id, x]));
  let dirty = false;
  for (const x of s.shapes) {
    if (x.type === 'panel') continue;
    const o = before.get(x.id);
    if (!o) { dirty = true; break; }
    if (o !== x && bodyKey(o) !== bodyKey(x)) { dirty = true; break; }
  }
  if (dirty) requestNotchSync();
});

/* ───────── SEÇENEKLER (kart) ───────── */
/** Kertiğin seçeneklerini değiştirir: pay gövde katısını da değiştirir (yeniden kesilir); ötekiler yalnız panelleri yeniden yerleştirir. */
export async function setNotchOpts(bodyId: string, id: string, patch: Partial<NotchOpts>): Promise<void> {
  const body = shapeById(bodyId); if (!body) return;
  const st = notchStateOf(body.parameters), cur = notchOptsOf(st, id);
  const next: NotchOpts = { ...cur, ...patch, ...(patch.parts ? { parts: { ...cur.parts, ...patch.parts } } : {}) };
  if (next.gap !== undefined) next.gap = Math.max(0, Math.min(200, round1(next.gap)));
  const state: NotchState = { ...st, opts: { ...st.opts, [id]: next } };
  if (patch.gap !== undefined && patch.gap !== cur.gap) {
    try { localStorage.setItem(GAP_KEY, String(next.gap)); } catch { /* depolama kapalı */ }
    // Pay değişince boşluk gövdeden çıkabilir / girebilir: kayıt eşitlemeyle aynı ölçütle yeniden süzülür.
    await writeNotch(bodyId, state);
    requestNotchSync(0);
    return;
  }
  useAppStore.getState().updateShape(bodyId, { parameters: { ...body.parameters, notch: state } } as Partial<Shape>);
  // Panel ↔ arkalık değişimi arkalıkların sınırlarını değiştirir (tam uygulama); köşe birleşimi / arada-boydan yalnız kertik panellerini.
  await applyNotch(bodyId, !patch.parts);
}
const GAP_KEY = 'yago.notch.gap';
/** Yeni kertiğin payı: en son girilen değer (yoksa NOTCH_GAP). */
export function defaultNotchGap(): number {
  try { const v = parseFloat(localStorage.getItem(GAP_KEY) ?? ''); return Number.isFinite(v) && v >= 0 ? v : NOTCH_GAP; } catch { return NOTCH_GAP; }
}
/** Kertiğin panelleri (liste satırı / kart): VF + panel, geçme sırasıyla. */
export function notchPanelsOf(bodyId: string, id: string, st = useAppStore.getState()): Array<{ vf: VirtualFace; panel: Shape | undefined }> {
  return notchVfsOf(bodyId, st.virtualFaces).filter(v => v.notch!.id === id).map(vf => ({ vf, panel: panelOfVf(vf.id, st.shapes) }));
}
