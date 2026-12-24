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
     seçim PANEL PANEL, uç uçtur (`ends`): geçen uç gövde panelinden önce sıralanır → o panel kertik paneline dayanır; altta ayak / baza
     yüksekliği kadar kendiliğinden uzar (`ext`).
   · İki kertik paneli (içbükey gövde köşesi): geçen panelin o ucu kalınlık kadar uzar (VirtualFace.quickEdges); varsayılan yan / yatay panel
     geçer (rol kurallarındaki bantlı ön kenar onda), `frontPasses` seçilirse ön panel geçer.
   · `parts[yüz] = 'back'`: o yüze panel yerine arkalık (BackGroup.notchKey) — sınırları kertik ve gövde panelleri.
   Kertik panelleri giriş animasyonu oynamaz (store.sceneSwap.quiet). */
import * as THREE from 'three';
import { type CavityBox, type Shape, type VirtualFace, useAppStore, shapeById, childPanelsOf, panelOfVf, requestRebuild, sceneSwap } from './store';
import {
  type BoxSize, type NotchEndSide, type NotchFaceKey, type NotchOpts, type NotchSrc, type NotchState, type NotchVoid, type Vec3, NOTCH_GAP,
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
type BackGroupClear = { front?: number; back?: number; depth?: number };
export const NOTCH_THICKNESS = 18;
/** KURAL SÜRÜMÜ: kertiğin gövdeye uygulanışı değişince artar — eski kuralla kertilmiş kayıtlı dolap açılınca bir kez yeniden oturtulur.
 *  2: arka kayıt kertik panelinin iç yüzünde biter (arada), arkalık kertik paneline de kanal açar.
 *  3: ayak payı kontur köşesini kaydırmaz, keser ("Runs through"da üçgen çıkan yan panel).
 *  4: uçlar panel panel (alt / üst ayrı, uzatmalı); boydan boya geçen panel yalnız sorulan ucu geçer, dolabın yanlarını geçmez. */
const NOTCH_RULES = 4;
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
export function notchFaceTest(body: Shape | undefined | null, /** yalnız PANEL duran yüzler (arkalığa çevrilen sayılmaz) */ panelOnly = false): (f: { center: Vec3; normal: Vec3; bounds?: { min: Vec3; max: Vec3 } }) => boolean {
  const list = body ? notchesOf(body) : [];
  if (!list.length) return () => false;
  return f => list.some(n => n.faces.some(nf => {
    if (panelOnly && nf.mode !== 'panel') return false;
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

/* ───────── UÇLAR (panel panel) ─────────
   Goker, 24 Ara 2026: "seçenekler panel panel yapılsın, her kenar için aşağı ve yukarı uzatma değeri olsun; ayaklı veya bazalıysa uzatmayı kendisi
   atasın, sonradan da değiştirilsin." Her kertik panelinin iki ucu ayrı: arada / geçer + dış yüzden öteye uzatma. */
export interface NotchEndInfo {
  side: NotchEndSide; axis: 0 | 1 | 2; through: boolean; /** etkin uzatma */ ext: number; /** kendiliğinden atanan değer */ auto: number; isAuto: boolean; max: number;
}
export const NOTCH_EXT_MAX = 300;
/** Uçların ekseni: kolonda düşey, kirişte dolabın eni. */
const spanAxisOf = (body: Shape, n: Pick<NotchInfo, 'faces'>): 0 | 1 | 2 => (n.faces.some(f => f.plane === 'side') ? 1 : axisIndexOf(bodyFrontAxis(body).facing) === 2 ? 0 : 2);
const liftOf = (body: Shape): number => { const q = quickBodyOf(body); return q && quickBodyVfsOf(body.id).length ? Math.max(0, baseLiftOf(q)) : 0; };
/** Kertik panelinin sorulan uçları (arkalığa çevrilen yüzde ve kertiğin kapalı yanında uç yok). */
export function notchEndsOf(body: Shape, n: NotchInfo, f: NotchFace): NotchEndInfo[] {
  const axis = spanAxisOf(body, n);
  if (f.mode !== 'panel' || f.axis === axis) return [];
  const lift = axis === 1 ? liftOf(body) : 0;
  return (['lo', 'hi'] as const).filter(side => !n.faces.some(g => g.axis === axis && g.sign === (side === 'lo' ? -1 : 1))).map(side => {
    const e = n.opts.ends?.[f.key]?.[side], auto = side === 'lo' ? lift : 0, max = auto > 0 ? auto : NOTCH_EXT_MAX;
    return { side, axis, through: e?.through ?? !!n.opts.over, ext: Math.max(0, Math.min(max, e?.ext ?? auto)), auto, isAuto: e?.ext === undefined || e.ext === auto, max };
  });
}
/** Satır özeti: bütün uçlar arada · hepsi geçer · karışık. */
export const notchEndWord = (body: Shape, n: NotchInfo): string => {
  const all = n.faces.flatMap(f => notchEndsOf(body, n, f));
  return all.every(e => !e.through) ? 'in between' : all.every(e => e.through) ? 'runs through' : 'mixed';
};
/** Seçimleri birleştirir (parts ve ends yüz yüz, uç uç). */
export function mergeNotchOpts(a: NotchOpts, b: Partial<NotchOpts> | null | undefined): NotchOpts {
  if (!b) return a;
  const out: NotchOpts = { ...a, ...b };
  if (a.parts || b.parts) out.parts = { ...a.parts, ...b.parts };
  if (a.ends || b.ends) {
    out.ends = { ...a.ends };
    for (const [k, v] of Object.entries(b.ends ?? {}) as Array<[NotchFaceKey, NonNullable<NotchOpts['ends']>[NotchFaceKey]]>) {
      const o = out.ends[k];
      out.ends[k] = { ...o, ...(v?.lo ? { lo: { ...o?.lo, ...v.lo } } : {}), ...(v?.hi ? { hi: { ...o?.hi, ...v.hi } } : {}) };
    }
  }
  return out;
}
/** Gövdenin DIŞ panelleri (üst · alt · yanlar): "arada" biten kertik paneli onların iç yüzünde durur. Baza ve kayıtlar sınır değildir. */
interface ShellPanel { vfId: string; min: number[]; max: number[]; thin: number }
function shellPanelsOf(bodyId: string, st = useAppStore.getState()): ShellPanel[] {
  return childPanelsOf(bodyId, st.shapes).flatMap(p => {
    const vf = st.virtualFaces.find(f => f.id === p.parameters?.virtualFaceId), shell = !vf?.quickBody || /^(left|right|top|bottom)(#|$)/.test(String(vf.quickBody));
    const bb = vf && shell && !vf.notch && !vf.interior && !isDoorPanel(p) && !isBackPanel(p) ? localBboxOf(p.geometry) : null;
    if (!vf || !bb) return [];
    const min = bb.min.toArray(), max = bb.max.toArray(), ext = [0, 1, 2].map(a => max[a] - min[a]);
    return [{ vfId: vf.id, min, max, thin: ext.indexOf(Math.min(...ext)) }];
  });
}
/** `a` ekseninin alçak / yüksek yanında, [min..max] kutusunun dayandığı dış paneller ve iç yüzleri. */
function shellStop(shell: ShellPanel[], B: number[], a: number, low: boolean, min: number[], max: number[], t: number): { hits: ShellPanel[]; at: number | null } {
  const hits = shell.filter(p => p.thin === a && ((p.min[a] + p.max[a]) / 2 < B[a] / 2) === low
    && [0, 1, 2].every(k => k === a || (p.max[k] > min[k] - t - 2 && p.min[k] < max[k] + t + 2)));
  return { hits, at: hits.length ? (low ? Math.max(...hits.map(p => p.max[a])) : Math.min(...hits.map(p => p.min[a]))) : null };
}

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
  const quick = quickBodyOf(body), lift = liftOf(body), shell = shellPanelsOf(bodyId, st);

  // SIRA: "arada" kertikler gövde panellerinden sonra (hızlı gövde parçalarının / iç panellerden önceki gövde panellerinin ardına). Bir ucu gövde
  // panelini GEÇEN kertik, geçtiği ilk panelin hemen önüne girer (o panel kertik paneline göre kesilir); bu yüzden kendinden sonraya kalan ama
  // geçmediği paneller varsa ucu onların iç yüzünde KUTUYLA durdurulur (regionClip).
  const bodyVfs = st.virtualFaces.filter(f => f.shapeId === bodyId && !mine.has(f.id));
  const lastQuick = bodyVfs.reduce((k, f, i) => (f.quickBody ? i : k), -1);
  const firstInner = bodyVfs.findIndex(f => f.interior && !f.plinthId);
  const cutBetween = lastQuick >= 0 ? lastQuick + 1 : firstInner >= 0 ? firstInner : bodyVfs.length;
  const stampOf = (p: Shape): Shape | null => (isDoorPanel(p) ? null : isBackPanel(p) ? backPreviewStamp(p) : p);
  const panelsBefore = (cut: number): Shape[] => {
    const ids = new Set(bodyVfs.slice(0, cut).map(f => f.id));
    return others.filter(p => ids.has(p.parameters?.virtualFaceId)).map(stampOf).filter((p): p is Shape => !!p);
  };

  const idxOf = new Map(bodyVfs.map((f, i) => [f.id, i]));
  const made: Array<{ vf: VirtualFace; shape: Shape; cut: number }> = [];
  for (const n of list) {
    const order = notchPassOrder(n), lo = n.box.min.map(q => Math.max(0, q)), hi = n.box.max.map((q, a) => Math.min(B[a], q));
    const ends = new Map(order.map(f => [f.key, notchEndsOf(body, n, f)]));
    // Kertiğin sıradaki yeri: geçilen panellerin (altta baza parçaları da) ilkinin önü. Aynı kertiğin panelleri bir arada durur (köşe sırası).
    let cut = cutBetween;
    for (const f of order) for (const e of ends.get(f.key)!) {
      if (!e.through) continue;
      for (const h of shellStop(shell, B, e.axis, e.side === 'lo', lo, hi, n.t).hits) cut = Math.min(cut, idxOf.get(h.vfId) ?? cut);
      if (e.axis === 1 && e.side === 'lo' && e.ext > 0) bodyVfs.forEach((v, i) => { if (/^(plinth|rearPlinth)(#|$)/.test(String(v.quickBody ?? ''))) cut = Math.min(cut, i); });
    }
    const siblings: Shape[] = [...panelsBefore(cut), ...made.filter(m => m.cut >= cut).map(m => m.shape)];
    for (const [rank, f] of order.entries()) {
      if (f.mode !== 'panel') continue;
      const key = notchKey(n.id, f.key), old = prev.get(key);
      const nrm: Vec3 = [0, 0, 0]; nrm[f.axis] = -f.sign;
      const seed = new THREE.Vector3(...([0, 1, 2].map(a => (a === f.axis ? (f.sign > 0 ? n.box.max[a] : n.box.min[a])
        : (Math.max(0, n.box.min[a]) + Math.min(B[a], n.box.max[a])) / 2)) as Vec3));
      // Köşede GEÇEN panel: sırada sonra gelen (başka eksendeki) her yüzün yönünde kalınlık kadar uzar → içbükey köşe dolar.
      const edges = order.slice(rank + 1).filter(g => g.axis !== f.axis).map(g => ({ dir: dirOf(g.key), amount: n.t }));
      // Panel KENDİ kertiğinin yüzünde kalır (komşu kertiğin yüzüyle aynı düzlemde birleşen L yüzü paylaşırlar): bölge kertik kutusuna kırpılır.
      const BIG = 1e6, clip = { min: lo.map((q, a) => (a === f.axis ? -BIG : q)) as Vec3, max: hi.map((q, a) => (a === f.axis ? BIG : q)) as Vec3 };
      let band: { n: Vec3; from: 'contour'; skip: number } | undefined;
      for (const a of [0, 1, 2] as const) for (const side of ['lo', 'hi'] as const) {
        const low = side === 'lo';
        if (a === f.axis || n.faces.some(g => g.axis === a && g.sign === (low ? -1 : 1))) continue;   // kapalı yan: komşu kertik paneli
        const e = ends.get(f.key)!.find(q => q.axis === a && q.side === side), dir: Vec3 = [0, 0, 0]; dir[a] = low ? -1 : 1;
        if (e?.through) {
          // Dış yüz: altta ayak / baza payının üstü, öteki yanlarda gövdenin kenarı. Uzatma payın içindeyse bant kısalır, dışındaysa uç uzar.
          const inside = low && a === 1 ? lift : 0, more = e.ext - inside;
          if (more < -0.01) band = { n: dir, from: 'contour', skip: -more }; else if (more > 0.01) edges.push({ dir, amount: more });
          continue;
        }
        const s0 = shellStop(shell, B, a, low, lo, hi, n.t);
        if (s0.at !== null && s0.hits.some(h => (idxOf.get(h.vfId) ?? -1) >= cut)) (low ? clip.min : clip.max)[a] = s0.at;
      }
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
      made.push({ vf, shape, cut });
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
    const virtualFaces = [...rest];
    // Sondan başa: her kertik kendi yerine (aynı yere gelenler kuruluş sırasıyla).
    for (const k of [...new Set(made.map(m => m.cut))].sort((a, b) => b - a)) virtualFaces.splice(at(k), 0, ...made.filter(m => m.cut === k).map(m => m.vf));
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
    // Ayar DOLABIN ARKALIĞINDAN (tip, kalınlık, kanal ölçüleri): kertik yüzündeki arkalık dolabın öteki arkalığıyla aynı ayarda doğar;
    // dolapta arkalık yoksa hızlı gövdenin ayarı, o da yoksa program varsayılanı.
    const main = useAppStore.getState().backGroups.filter(g => g.shapeId === bodyId && !g.notchKey && !g.drawerBottom).sort((a, c) => Number(!!c.quickBody) - Number(!!a.quickBody))[0];
    const b = main ? { enabled: true, placement: main.placement, thickness: main.thickness, setback: main.setback, inset: main.inset, clear: main.grooveClear } : quick?.back.enabled ? { ...quick.back, clear: quick.back.clear as BackGroupClear } : undefined;
    const placed: string[] = [];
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
      const g = createBackGroupFromPick(bodyId, pick, b ? b.placement : 'inner', `${notchFaceName(n.kind, f.plane)} back`, {
        thickness: Math.max(1, b?.thickness ?? BACK_THICKNESS), setback: Math.max(0, b?.setback ?? BACK_SETBACK), inset: Math.max(0, b?.inset ?? BACK_INSET),
        ...(b?.clear ? { grooveClear: { ...b.clear } } : {}), notchKey: key,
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

/* ───────── KART SAHNESİ İÇİN ÖLÇÜ ─────────
   Kart, seçimi motor bitirmeden gösterir (üzerine gelince / tıklayınca parça sahnede hemen kayar): kertik parçalarının yeri aynı kurallarla
   doğrudan hesaplanır. Motor bitince kart gerçek panellerin kutusunu çizer. */
export interface NotchPart { key: NotchFaceKey; mode: NotchPartMode; min: Vec3; max: Vec3 }
/** Kertiğin, seçenekleri `opts` olsaydı alacağı hal. */
export function notchWith(body: Shape, id: string, opts: NotchOpts): NotchInfo | null {
  const st = notchStateOf(body.parameters);
  return notchesOf({ ...body, parameters: { ...body.parameters, notch: { ...st, opts: { ...st.opts, [id]: opts } } } }).find(n => n.id === id) ?? null;
}
/** Kertik parçalarının sahnedeki GERÇEK kutuları (kurulmamış parça listede yok). */
export function notchRealParts(bodyId: string, n: NotchInfo, st = useAppStore.getState()): NotchPart[] {
  const out: NotchPart[] = [];
  for (const f of n.faces) {
    const vfId = f.mode === 'panel' ? st.virtualFaces.find(v => v.shapeId === bodyId && v.notch?.id === n.id && v.notch.face === f.key)?.id
      : st.backGroups.find(g => g.shapeId === bodyId && g.notchKey === notchKey(n.id, f.key))?.memberVfIds[0];
    const bb = vfId ? localBboxOf(panelOfVf(vfId, st.shapes)?.geometry) : null;
    if (bb) out.push({ key: f.key, mode: f.mode, min: bb.min.toArray() as Vec3, max: bb.max.toArray() as Vec3 });
  }
  return out;
}
export function notchPlannedParts(body: Shape, n: NotchInfo, st = useAppStore.getState()): NotchPart[] {
  const size = sizeOf(body), B = [size.width, size.height, size.depth], order = notchPassOrder(n);
  const shell = shellPanelsOf(body.id, st), lift = liftOf(body);
  const main = st.backGroups.find(g => g.shapeId === body.id && !g.notchKey && !g.drawerBottom);
  return order.map((f, rank): NotchPart => {
    const min = n.box.min.map(q => Math.max(0, q)) as Vec3, max = n.box.max.map((q, a) => Math.min(B[a], q)) as Vec3, at = f.sign > 0 ? max[f.axis] : min[f.axis], back = f.mode === 'back', ends = notchEndsOf(body, n, f);
    if (back) {
      const bt = main?.thickness ?? BACK_THICKNESS, inner = (main?.placement ?? 'inner') === 'inner', o = inner ? main?.setback ?? BACK_SETBACK : -bt;
      min[f.axis] = at + (f.sign > 0 ? o : -o - bt); max[f.axis] = min[f.axis] + bt;
    } else if (f.sign > 0) { min[f.axis] = at; max[f.axis] = at + n.t; } else { max[f.axis] = at; min[f.axis] = at - n.t; }
    for (const a of [0, 1, 2]) {
      if (a === f.axis) continue;
      const lo = n.faces.find(g => g.axis === a && g.sign < 0), hi = n.faces.find(g => g.axis === a && g.sign > 0);
      const passes = (g: NotchFace) => order.indexOf(g) > rank;
      /** açık yandaki dış panelin iç yüzü */
      const stop = (low: boolean): number => {
        const e = ends.find(q => q.axis === a && (q.side === 'lo') === low);
        if (e?.through) return low ? (a === 1 ? lift : 0) - e.ext : B[a] + e.ext;
        const end = shellStop(shell, B, a, low, min, max, n.t).at;
        return end === null ? (low ? 0 : B[a]) : back ? end + (low ? -BACK_INSET : BACK_INSET) : end;
      };
      const reach = (g: NotchFace) => (back ? BACK_INSET : g.mode === 'panel' && !passes(g) ? 0 : n.t);
      min[a] = lo ? min[a] - reach(lo) : stop(true);
      max[a] = hi ? max[a] + reach(hi) : stop(false);
    }
    return { key: f.key, mode: f.mode, min, max };
  });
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
  // Saklı düz hal: son kertikten beri dolap elle değiştiyse (raf eklendi, ölçü değişti …) artık geçersiz.
  const snap0 = _plain.get(bodyId);
  if (snap0?.stamp && snap0.stamp !== structSig(bodyId)) _plain.delete(bodyId);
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
  const snap1 = _plain.get(bodyId);
  if (snap1) snap1.stamp = structSig(bodyId);
  // Açık olan Notch satırının kertiği kalktıysa (kolon / kiriş uzaklaştı, silindi) seçim de düşer.
  const st = useAppStore.getState(), row = st.selectedPanelRow, pre = `notch-${bodyId}-`;
  if (typeof row === 'string' && row.startsWith(pre) && !notchesOf(shapeById(bodyId, st.shapes)).some(n => n.id === row.slice(pre.length))) st.setSelectedPanelRow(null);
}

/* ───────── EŞİTLEME (engeller ↔ gövdeler) ───────── */
let _source: (() => NotchObstacle[]) | null = null;
let _timer: ReturnType<typeof setTimeout> | null = null, _running = false, _again = false;
/** Modül sürükleniyor (canlı önizleme açık): depoya bırakınca yazılır, eşitleme o zamana kalır. */
let _live = 0, _pass = 0;
/** Engel kaynağı (Space kaydeder): mekândaki kolon ve kirişler, dünya koordinatında. */
export function setNotchSource(fn: () => NotchObstacle[]): void { _source = fn; }
const isNotchBody = (s: Shape, tempBodyId: string | null): boolean =>
  s.type !== 'panel' && !!s.replicadShape && !!s.geometry && !s.parameters?.drawerUnitId && !s.parameters?.drawerHost && !s.isReferenceBox && s.id !== tempBodyId && s.isolated !== false
  && (s.parameters?.width ?? 0) > 0 && (s.parameters?.height ?? 0) > 0 && (s.parameters?.depth ?? 0) > 0;
/** Engelin gövde-yerel kutusu (döndürülmüş gövde / kolon: eksen-hizalı kapsayan kutu). */
function localBoxOfObstacle(body: Pick<Shape, 'position' | 'rotation' | 'scale'>, o: NotchObstacle): { min: Vec3; max: Vec3 } {
  const inv = getShapeMatrix(body).clone().invert(), bb = new THREE.Box3(), p = new THREE.Vector3();
  for (const [x, z] of o.poly) for (const y of [o.y0, o.y1]) bb.expandByPoint(p.set(x, y, z).applyMatrix4(inv));
  return { min: [round1(bb.min.x), round1(bb.min.y), round1(bb.min.z)], max: [round1(bb.max.x), round1(bb.max.y), round1(bb.max.z)] };
}
const sameVoids = (a: NotchVoid[], b: NotchVoid[]) => a.length === b.length && a.every((v, i) => v.id === b[i].id && v.kind === b[i].kind
  && [0, 1, 2].every(k => Math.abs(v.min[k] - b[i].min[k]) < 0.05 && Math.abs(v.max[k] - b[i].max[k]) < 0.05));
/** Gövdenin kertik kaydını yazar, katısını yeniden kurar ve panellerini oturtur. */
async function writeNotch(bodyId: string, next: NotchState): Promise<void> {
  const body = shapeById(bodyId); if (!body) return;
  // Düz (kertiksiz) halin görüntüsü: dolap İLK kertilirken saklanır, kertik kalkınca bırakılır (bkz. CANLI ÖNİZLEME).
  if (!next.voids.length) _plain.delete(bodyId);
  else if (!notchStateOf(body.parameters).voids.length) capturePlain(bodyId);
  const keep = next.voids.length || Object.keys(next.opts ?? {}).length;
  const { notch: _old, ...rest } = body.parameters as Record<string, unknown>; void _old;
  const { fit, boxGroups } = notchStateOf(body.parameters) as NotchState & { fit?: string[]; boxGroups?: string[] };
  const marks = { ...(fit?.length ? { fit } : {}), ...(boxGroups?.length ? { boxGroups } : {}) };
  const parameters = keep || Object.keys(marks).length ? { ...rest, notch: { ...next, ...marks, rev: NOTCH_RULES } } : rest;
  const r = await rebuildBodySolid({ parameters });
  useAppStore.getState().updateShape(bodyId, { geometry: r.geometry, replicadShape: r.replicadShape, parameters } as Partial<Shape>);
  await applyNotch(bodyId);
}
async function syncAll(): Promise<void> {
  if (_running) { _again = true; return; }
  _running = true;
  const pass = ++_pass;
  try {
    const obstacles = _source?.() ?? [], alive = new Set(obstacles.map(o => o.id));
    const st = useAppStore.getState();
    for (const b of st.shapes.filter(s => isNotchBody(s, st.tempBodyId))) {
      const body = shapeById(b.id); if (!body) continue;
      const cur = notchStateOf(body.parameters), size = sizeOf(body), gap0 = defaultNotchGap();
      const gapOf = (id: string) => (cur.opts?.[id] ? notchGapOf(cur.opts[id]) : gap0);
      const voids = obstacles.map((o): NotchVoid => ({ id: o.id, kind: o.kind, ...localBoxOfObstacle(body, o) })).filter(v => !!notchBoxOf(v, gapOf(v.id), size));
      const resized = _resized.delete(b.id);
      if (sameVoids(cur.voids, voids) && (!voids.length || cur.rev === NOTCH_RULES)) {
        // Kolon aynı yerde ama dolabın ölçüsü değişti: kertik panellerinin durduğu / uzadığı yerler yeni alt, üst ve yan panele göre yenilenir.
        if (resized && voids.length) await applyNotch(b.id, true);
        continue;
      }
      // Silinen kolonun / kirişin seçimleri düşer; yalnız uzaklaşanınki kalır (geri gelince aynı seçimle kertilir). Yeni kertik son girilen payla doğar.
      const opts: Record<string, NotchOpts> = Object.fromEntries(Object.entries(cur.opts ?? {}).filter(([id]) => alive.has(id)));
      for (const v of voids) if (!opts[v.id] && gap0 !== NOTCH_GAP) opts[v.id] = { gap: gap0 };
      await writeNotch(body.id, { voids, ...(Object.keys(opts).length ? { opts } : {}) });
    }
  } catch (e) { console.error('[YAGO][KERTİK] eşitleme hatası:', errMsg(e)); }
  finally {
    _running = false;
    // Bırakılan modülün canlı önizlemesi gerçek paneller oturana kadar yerinde kalmıştı: şimdi kalkar.
    for (const p of [..._retained]) if (p.waitPass <= pass) p.dispose();
    if (_again) { _again = false; requestNotchSync(0); }
  }
}
/** Fare tuşu basılıyken (kolon / kiriş / modül sürükleniyor) eşitleme başlamaz: motor çalışırken girişi kilitler, sürükleme takılırdı —
 *  bırakılınca hemen eşitlenir. */
let _down = false;
/** Gövde KURULURKEN (katalogdan yerleşim, kopya, çizim açılışı — ProjectFile.placePack) eşitleme bekler: yarı kurulmuş gövde kertilmez, kurulum
 *  biter bitmez eşitlenir (Goker, 24 Ara 2026: "kertik dolabı ilk yerleştirdiğimde uygulanmıyor, move edince devreye girdi"). */
let _hold = 0;
export function holdNotchSync(): () => void {
  _hold++;
  let done = false;
  return () => { if (done) return; done = true; _hold = Math.max(0, _hold - 1); if (!_hold) requestNotchSync(0); };
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pointerdown', () => { _down = true; }, true);
  for (const t of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(t, () => { _down = false; }, true);
}
/** Kertikleri engellerle eşitle (ertelenmiş, art arda istekler birleşir). Çağıranlar: Space (kolon / kiriş değişti) ve gövde izleyicisi. */
export function requestNotchSync(delay = 140): void {
  if (_timer) clearTimeout(_timer);
  // Çizim açılırken (gövdeler gizli kuruluyor) de beklenir: yarı kurulmuş gövde kertilmez.
  // Motor başka bir iş yapıyorken (ölçü değişimi, yerleşim) de beklenir: iki oturum aynı gövdeyi aynı anda kurmasın.
  _timer = setTimeout(() => {
    _timer = null;
    if (_down || _hold || _live || useAppStore.getState().sceneHidden) { requestNotchSync(160); return; }
    void import('./PanelEngine').then(E => { if (E.engineSessionOpen()) requestNotchSync(120); else void syncAll(); });
  }, delay);
}
/** Hemen eşitle ve bitmesini bekle (harness / çizim açılışı). */
export const syncNotchesNow = (): Promise<void> => syncAll();
// Gövde izleyicisi: yeri / dönüşü / ölçüsü değişen ya da yeni gelen gövde yeniden ölçülür. Kertiğin kendi yazdıkları (kayıt, geometri) eşitleme
// sürerken gelir → `_running` sırasında istek birikir, sonda tek kez yeniden bakılır (kayıt aynıysa iş yapılmaz).
/** Ölçüsü değişen kertikli gövdeler (bir sonraki eşitlemede kertik panelleri yeni ölçüye oturur). */
const _resized = new Set<string>();
const dimKey = (s: Shape) => `${s.parameters?.width},${s.parameters?.height},${s.parameters?.depth}`;
const bodyKey = (s: Shape) => `${s.position.join(',')}|${s.rotation.join(',')}|${dimKey(s)}`;
useAppStore.subscribe((s, p) => {
  if (s.shapes === p.shapes || !_source) return;
  const before = new Map(p.shapes.filter(x => x.type !== 'panel').map(x => [x.id, x]));
  let dirty = false;
  for (const x of s.shapes) {
    if (x.type === 'panel') continue;
    const o = before.get(x.id);
    // Sessiz yazımda (sceneSwap.muted: yerleşen modül, açılan çizim) da YENİ gövde ölçülür — katalogdan konan dolap kolonun içine düşebilir.
    if (!o) { dirty = true; break; }
    if (!sceneSwap.muted && o !== x && bodyKey(o) !== bodyKey(x)) { dirty = true; if (dimKey(o) !== dimKey(x) && notchStateOf(x.parameters).voids.length) _resized.add(x.id); }
  }
  if (dirty) requestNotchSync();
});

/* ───────── CANLI ÖNİZLEME (modül sürüklenirken) ─────────
   Goker, 24 Ara 2026: "kertiği dolap üzerinde realtime, hareket ettikçe güncellendiğini göreyim — dolabın hareket halindeyken kertildiğini".
   Gerçek kertik motorun işi (gövde katısı kesilir, bütün paneller yeniden çözülür ≈ 1 sn) — her karede yapılamaz. Sürüklerken GÖRÜNTÜ kertilir:
   · modülün panelleri ve çizgileri, kolonun / kirişin o anki yerine göre gövde-yerel kutularla ekran kartında kırpılır (parça gölgelendiricisi;
     depo ve geometri değişmez), kutular her karede yeniden ölçülür;
   · kertik panellerinin yerine aynı kalınlıkta önizleme levhaları çizilir;
   · dolap zaten kertikliyse saklı DÜZ (kertiksiz) hali gösterilir (`_plain`: ilk kertilirken saklanan ağlar) — eski kertik dolapla birlikte
     sürüklenmez, kertik kolonun olduğu yerde kalır. Saklı hal yoksa / eskidiyse (çizim dosyadan açıldı, dolap sonradan değişti) eski kertik
     bırakılana kadar görünür.
   Bırakınca gerçek eşitleme çalışır; önizleme gerçek paneller oturana kadar yerinde kalır (arada eski hal görünmez), sonra kalkar. */
const LIVE_MAX = 4;
type LiveXf = { position: Vec3; rotation: Vec3 };
interface PlainSnap { body: THREE.BufferGeometry | null; panels: Map<string, THREE.BufferGeometry>; stamp: string; used: number }
const _plain = new Map<string, PlainSnap>();
const _retained = new Set<NotchLive>();
function capturePlain(bodyId: string): void {
  const st = useAppStore.getState(), body = shapeById(bodyId, st.shapes); if (!body?.geometry) return;
  const panels = new Map<string, THREE.BufferGeometry>();
  for (const p of childPanelsOf(bodyId, st.shapes)) if (p.geometry) panels.set(p.id, p.geometry);
  _plain.set(bodyId, { body: body.geometry, panels, stamp: '', used: Date.now() });
  // Bellek: en çok 8 dolabın düz hali tutulur (en eski kullanılan bırakılır).
  while (_plain.size > 8) { const old = [..._plain].sort((a, c) => a[1].used - c[1].used)[0]; _plain.delete(old[0]); }
}
/** Dolabın KULLANICIYA AİT durumu (kertiğin yazdıkları hariç): saklı düz hal bununla damgalanır; değiştiyse düz hal eskimiştir. */
function structSig(bodyId: string): string {
  try {
    const st = useAppStore.getState(), body = shapeById(bodyId, st.shapes); if (!body) return '';
    const { notch: _n, ...bp } = (body.parameters ?? {}) as Record<string, unknown>; void _n;
    const mine = <T extends { shapeId: string }>(a: T[]) => a.filter(g => g.shapeId === bodyId);
    const txt = JSON.stringify([bp, mine(st.virtualFaces), childPanelsOf(bodyId, st.shapes).map(p => [p.id, p.parameters, p.color]),
      mine(st.panelGroups), mine(st.doorGroups), mine(st.backGroups), st.plinthSets.filter(x => (x as unknown as { shapeId?: string }).shapeId === bodyId)]);
    let h = 2166136261;
    for (let i = 0; i < txt.length; i++) { h ^= txt.charCodeAt(i); h = Math.imul(h, 16777619); }
    return `${txt.length}:${h >>> 0}`;
  } catch { return ''; }
}
const NC_VARY = 'varying vec3 vNcPos;\n';
const NC_FRAG_PARS = `${NC_VARY}uniform int uNcN;\nuniform vec3 uNcMin[${LIVE_MAX}];\nuniform vec3 uNcMax[${LIVE_MAX}];\n`;
const NC_FRAG = `\n  for (int ncI = 0; ncI < ${LIVE_MAX}; ncI++) { if (ncI < uNcN && all(greaterThan(vNcPos, uNcMin[ncI])) && all(lessThan(vNcPos, uNcMax[ncI]))) discard; }\n`;
type ClipUniforms = { uNcN: { value: number }; uNcMin: { value: THREE.Vector3[] }; uNcMax: { value: THREE.Vector3[] } };
/** Malzemeye kırpmayı takar (kendi kancası zincirlenir); dönen işlev söker. Tanımadığı gölgelendiriciye dokunmaz. */
function installClip(mat: THREE.Material, u: ClipUniforms): () => void {
  const obc = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  const fat = !!(mat as unknown as { isLineMaterial?: boolean }).isLineMaterial;   // drei <Line>: kalın çizgi (uçlar instanceStart / instanceEnd)
  const hook = fat ? 'void main() {' : '#include <begin_vertex>', set = fat ? 'void main() {\n  vNcPos = ( position.y < 0.5 ) ? instanceStart : instanceEnd;' : '#include <begin_vertex>\n  vNcPos = transformed;';
  const mine: typeof mat.onBeforeCompile = (sh, r) => {
    obc.call(mat, sh, r);
    if (!sh.vertexShader.includes(hook) || !sh.fragmentShader.includes('#include <clipping_planes_fragment>')) return;
    Object.assign(sh.uniforms, u);
    sh.vertexShader = NC_VARY + sh.vertexShader.replace(hook, set);
    sh.fragmentShader = NC_FRAG_PARS + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>${NC_FRAG}`);
  };
  mat.onBeforeCompile = mine;
  mat.customProgramCacheKey = () => `${key.call(mat)}|yago-notch-live`;
  mat.needsUpdate = true;
  // Araya başka bir kanca girdiyse (panelin giriş efekti kendi gölgelendiricisini takıp söktü) eskisi GERİ YAZILMAZ: o an geçerli olan kalır —
  // yoksa bitmiş efektin kancası panelde kalıyor, panel yarı görünmez çiziliyordu.
  return () => { if (mat.onBeforeCompile !== mine) return; mat.onBeforeCompile = obc; mat.customProgramCacheKey = key; mat.needsUpdate = true; };
}
let _unitBox: THREE.BoxGeometry | null = null, _unitEdges: THREE.EdgesGeometry | null = null;
const _edgeCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function edgeGeoOf(geo: THREE.BufferGeometry): THREE.BufferGeometry | null {
  let e = _edgeCache.get(geo);
  if (!e) { try { e = new THREE.EdgesGeometry(geo, 15); } catch { return null; } _edgeCache.set(geo, e); }
  return e;
}
export class NotchLive {
  private group = new THREE.Group();
  private u: ClipUniforms = {
    uNcN: { value: 0 }, uNcMin: { value: Array.from({ length: LIVE_MAX }, () => new THREE.Vector3()) }, uNcMax: { value: Array.from({ length: LIVE_MAX }, () => new THREE.Vector3()) },
  };
  private undo: Array<() => void> = [];
  private own: Array<{ dispose(): void }> = [];
  private slabs: Array<{ mesh: THREE.Mesh; line: THREE.LineSegments }> = [];
  private on = false; private done = false; private key = '\u0000';
  private size: BoxSize; private t: number; private state: NotchState; private gap0: number; private panels: boolean;
  private slabMat: THREE.MeshLambertMaterial | null = null; private tempMat: THREE.MeshLambertMaterial | null = null;
  private lineMats = new Map<number, THREE.LineBasicMaterial>(); private edgeColor = new THREE.Color('#5b6470'); private wire = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** bırakıldıktan sonra beklenen eşitleme geçişi */ waitPass = 0;
  constructor(private scene: THREE.Scene, private body: Shape, private obstacles: NotchObstacle[]) {
    _live++;
    this.size = sizeOf(body); this.state = notchStateOf(body.parameters); this.gap0 = defaultNotchGap();
    this.t = Math.max(1, quickBodyOf(body)?.thickness ?? NOTCH_THICKNESS);
    this.panels = childPanelsOf(body.id).length > 0;
    this.group.matrixAutoUpdate = false; this.group.name = 'notch-live';
  }
  get bodyId(): string { return this.body.id; }
  private gapOf(id: string): number { return this.state.opts?.[id] ? notchGapOf(this.state.opts[id]) : this.gap0; }
  private voidsAt(to: LiveXf): NotchVoid[] {
    const xf = { position: to.position, rotation: to.rotation, scale: this.body.scale };
    return this.obstacles.map((o): NotchVoid => ({ id: o.id, kind: o.kind, ...localBoxOfObstacle(xf, o) })).filter(v => !!notchBoxOf(v, this.gapOf(v.id), this.size));
  }
  /** Her karede: modül `to` yerindeyken kertik nerede olurdu → kırpma kutuları + önizleme levhaları. */
  update(to: LiveXf): void {
    if (this.done) return;
    const boxes = this.voidsAt(to).slice(0, LIVE_MAX).map(v => ({ id: v.id, ...notchBoxOf(v, this.gapOf(v.id), this.size)! }));
    if (!this.on) { if (!boxes.length && !this.state.voids.length) return; this.install(); }
    this.group.matrix.copy(getShapeMatrix({ position: to.position, rotation: to.rotation, scale: this.body.scale }));
    this.group.matrixWorldNeedsUpdate = true;
    const key = boxes.map(b => `${b.id}:${b.min.join(',')}:${b.max.join(',')}`).join('|');
    if (key === this.key) return;
    this.key = key;
    const B = [this.size.width, this.size.height, this.size.depth], t = this.t;
    let k = 0;
    boxes.forEach((b, i) => {
      const opts = notchOptsOf(this.state, b.id);
      const faces = notchInnerFaces(b, this.size).map((fk): NotchFace => {
        const axis = axisIndexOf(fk);
        return { key: fk, axis, sign: fk[1] === '+' ? 1 : -1, plane: planeOf(this.body, axis), mode: !this.panels || opts.parts?.[fk] === 'back' ? 'back' : 'panel' };
      });
      // Kırpma: açık yanlarda sınırsız; panel gelecek iç yüzde panel kalınlığı kadar içeri (raf / arkalık kertik panelinin iç yüzünde bitsin).
      const lo = this.u.uNcMin.value[i], hi = this.u.uNcMax.value[i];
      for (let a = 0; a < 3; a++) {
        const fl = faces.find(f => f.axis === a && f.sign < 0), fh = faces.find(f => f.axis === a && f.sign > 0);
        lo.setComponent(a, fl ? b.min[a] - (fl.mode === 'panel' ? t : 0) + 0.05 : -1e7);
        hi.setComponent(a, fh ? b.max[a] + (fh.mode === 'panel' ? t : 0) - 0.05 : 1e7);
      }
      for (const f of faces) {
        if (f.mode !== 'panel') continue;
        const min = [...b.min] as Vec3, max = [...b.max] as Vec3;
        if (f.sign > 0) { min[f.axis] = b.max[f.axis]; max[f.axis] = b.max[f.axis] + t; } else { max[f.axis] = b.min[f.axis]; min[f.axis] = b.min[f.axis] - t; }
        // Köşe: geçen panel (gerçek kuralla aynı sıra) komşu yüzün kalınlığı kadar uzar.
        for (const g of faces) {
          if (g.axis === f.axis || g.mode !== 'panel' || passRank(f, opts) > passRank(g, opts)) continue;
          if (g.sign > 0) max[g.axis] += t; else min[g.axis] -= t;
        }
        for (let a = 0; a < 3; a++) { min[a] = Math.max(0, min[a]); max[a] = Math.min(B[a], max[a]); }
        if (max[0] - min[0] < 0.5 || max[1] - min[1] < 0.5 || max[2] - min[2] < 0.5) continue;
        this.slab(k++, min, max);
      }
    });
    this.u.uNcN.value = boxes.length;
    for (let i = k; i < this.slabs.length; i++) { this.slabs[i].mesh.visible = false; this.slabs[i].line.visible = false; }
  }
  private lineMat(color: THREE.Color, clip: boolean): THREE.LineBasicMaterial {
    const id = color.getHex() * 2 + (clip ? 1 : 0);
    let m = this.lineMats.get(id);
    if (!m) { m = new THREE.LineBasicMaterial({ color }); if (clip) installClip(m, this.u); this.lineMats.set(id, m); this.own.push(m); }
    return m;
  }
  private slab(i: number, min: Vec3, max: Vec3): void {
    _unitBox ??= new THREE.BoxGeometry(1, 1, 1); _unitEdges ??= new THREE.EdgesGeometry(_unitBox);
    let s = this.slabs[i];
    if (!s) {
      const mesh = new THREE.Mesh(_unitBox, this.slabMat ?? undefined), line = new THREE.LineSegments(_unitEdges, this.lineMat(this.edgeColor, false));
      mesh.castShadow = mesh.receiveShadow = true; mesh.raycast = line.raycast = () => { /* seçilmez */ };
      line.renderOrder = 1;
      this.group.add(mesh, line);
      s = this.slabs[i] = { mesh, line };
    }
    for (const o of [s.mesh, s.line]) {
      o.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
      o.scale.set(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    }
    s.mesh.visible = !this.wire; s.line.visible = true;
  }
  /** İlk kez kertik görünecekken: modülün malzemelerine kırpma takılır; dolap kertikliyse saklı düz hali gösterilir. */
  private install(): void {
    this.on = true;
    const st = useAppStore.getState(), panels = childPanelsOf(this.body.id, st.shapes);
    const want = new Set([this.body.id, ...panels.map(p => p.id)]), roots = new Map<string, THREE.Object3D>();
    this.scene.traverse(o => { if (o.name.startsWith('shape-') && want.has(o.name.slice(6))) roots.set(o.name.slice(6), o); });
    (roots.get(this.body.id)?.parent ?? this.scene).add(this.group);
    // Önizleme levhalarının görünüşü: modülün bir panelinden (renk, saydamlık) ve kenar çizgisinden.
    let ref: THREE.MeshLambertMaterial | null = null, refLine: THREE.Color | null = null;
    for (const p of panels) {
      roots.get(p.id)?.traverse(o => {
        const any = o as unknown as { isMesh?: boolean; isLine2?: boolean; isLineSegments2?: boolean; userData: Record<string, unknown>; material?: THREE.Material & { color?: THREE.Color } };
        if (!ref && any.isMesh && any.userData?.plain && (any.material as THREE.MeshLambertMaterial | undefined)?.isMeshLambertMaterial) ref = any.material as THREE.MeshLambertMaterial;
        if (!refLine && (any.isLine2 || any.isLineSegments2) && any.userData?.plain && any.material?.color) refLine = any.material.color.clone();
      });
      if (ref && refLine) break;
    }
    const look = ref as THREE.MeshLambertMaterial | null;
    this.wire = this.panels && !look;
    if (refLine) this.edgeColor.copy(refLine);
    const mk = (vertexColors: boolean) => {
      const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      if (look) { m.color.copy(look.color); m.emissive.copy(look.emissive); m.emissiveIntensity = look.emissiveIntensity; m.transparent = look.transparent; m.opacity = look.opacity; m.depthWrite = look.depthWrite; }
      this.own.push(m);
      return m;
    };
    this.slabMat = mk(false);
    for (const s of this.slabs) s.mesh.material = this.slabMat;
    const seen = new Set<THREE.Material>();
    for (const root of roots.values()) root.traverse(o => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      for (const x of Array.isArray(m) ? m : m ? [m] : []) if (!seen.has(x)) { seen.add(x); this.undo.push(installClip(x, this.u)); }
    });
    const snap = _plain.get(this.body.id);
    if (!this.state.voids.length || !snap?.stamp || snap.stamp !== structSig(this.body.id)) return;
    // DÜZ HAL: aynı kimlikli panelin ağı düz haliyle değişir (malzemesi kalır); düz halde olmayan parça (kertik paneli, bölünmüş baza, yeniden
    // kurulmuş arkalık) gizlenir; yalnız düz halde olan parça geçici ağla çizilir. Hepsi kırpılır.
    snap.used = Date.now();
    this.tempMat = mk(true); installClip(this.tempMat, this.u);
    const one = (id: string, now: THREE.BufferGeometry | undefined, plain: THREE.BufferGeometry | null, root: THREE.Object3D | undefined, hideIfGone: boolean) => {
      if (!root) return;
      if (!plain) { if (hideIfGone) { root.visible = false; this.undo.push(() => { root.visible = true; }); } return; }
      if (plain === now) return;
      let color: THREE.Color | null = null;
      root.traverse(o => {
        const any = o as unknown as { isMesh?: boolean; isLine2?: boolean; isLineSegments2?: boolean; isLineSegments?: boolean; visible: boolean; geometry?: THREE.BufferGeometry; material?: { color?: THREE.Color } };
        if (any.isMesh && !any.isLine2 && !any.isLineSegments2) {
          if (any.geometry !== now) return;
          any.geometry = plain;
          this.undo.push(() => { if (any.geometry === plain) { const g = shapeById(id)?.geometry; if (g) any.geometry = g; } });
        } else if ((any.isLine2 || any.isLineSegments2 || any.isLineSegments) && any.visible) {
          color ??= any.material?.color?.clone() ?? null;
          any.visible = false; this.undo.push(() => { any.visible = true; });
        }
      });
      this.tempEdges(plain, color);
    };
    one(this.body.id, this.body.geometry, snap.body, roots.get(this.body.id), false);
    const live = new Set<string>();
    for (const p of panels) { live.add(p.id); one(p.id, p.geometry, snap.panels.get(p.id) ?? null, roots.get(p.id), true); }
    for (const [id, geo] of snap.panels) {
      if (live.has(id)) continue;
      const mesh = new THREE.Mesh(geo, this.tempMat);
      mesh.castShadow = mesh.receiveShadow = true; mesh.raycast = () => { /* seçilmez */ }; mesh.visible = !this.wire;
      this.group.add(mesh);
      this.tempEdges(geo, null);
    }
  }
  private tempEdges(geo: THREE.BufferGeometry, color: THREE.Color | null): void {
    const eg = edgeGeoOf(geo); if (!eg) return;
    const line = new THREE.LineSegments(eg, this.lineMat(color ?? this.edgeColor, true));
    line.raycast = () => { /* seçilmez */ }; line.renderOrder = 1;
    this.group.add(line);
  }
  /** Sürükleme bitti. `to`: bırakılan yer (vazgeçildiyse null). Kertik değişecekse önizleme gerçek eşitleme bitene kadar kalır. */
  end(to: LiveXf | null): void {
    _live = Math.max(0, _live - 1);
    if (this.done) return;
    if (!this.on || !to) { this.dispose(); return; }
    this.update(to);
    if (sameVoids(notchStateOf(shapeById(this.body.id)?.parameters).voids, this.voidsAt(to))) { this.dispose(); return; }
    this.waitPass = _pass + 1;
    _retained.add(this);
    this.timer = setTimeout(() => this.dispose(), 40000);   // emniyet: eşitleme hiç gelmezse
    requestNotchSync(0);
  }
  dispose(): void {
    if (this.done) return;
    this.done = true;
    _retained.delete(this);
    if (this.timer) clearTimeout(this.timer);
    for (const f of this.undo.reverse()) { try { f(); } catch { /* nesne sahneden kalkmış */ } }
    this.undo = [];
    this.group.removeFromParent();
    for (const m of this.own) m.dispose();
  }
}
/** Saklı düz hal var mı / güncel mi (canlı önizleme eski kertiği iyileştirebilecek mi) — tanılama ve sınama için. */
export const notchLiveInfo = (bodyId: string): { plain: boolean; fresh: boolean } => {
  const s = _plain.get(bodyId);
  return { plain: !!s, fresh: !!s?.stamp && s.stamp === structSig(bodyId) };
};
/** Modül sürüklenmeye başladı (ModuleTools.LiveMove): mekânda kolon / kiriş yoksa ve dolap kertikli değilse önizleme açılmaz. */
export function beginNotchLive(scene: THREE.Scene, bodyId: string): NotchLive | null {
  const st = useAppStore.getState(), body = shapeById(bodyId, st.shapes);
  if (!body || !_source || !isNotchBody(body, st.tempBodyId)) return null;
  const obstacles = _source();
  if (!obstacles.length && !notchStateOf(body.parameters).voids.length) return null;
  for (const p of [..._retained]) if (p.bodyId === bodyId) p.dispose();
  return new NotchLive(scene, body, obstacles);
}

/* ───────── SEÇENEKLER (kart) ───────── */
/** Kertiğin seçeneklerini değiştirir: pay gövde katısını da değiştirir (yeniden kesilir); ötekiler yalnız panelleri yeniden yerleştirir. */
export async function setNotchOpts(bodyId: string, id: string, patch: Partial<NotchOpts>): Promise<void> {
  const body = shapeById(bodyId); if (!body) return;
  const st = notchStateOf(body.parameters), cur = notchOptsOf(st, id);
  const next = mergeNotchOpts(cur, patch);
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
