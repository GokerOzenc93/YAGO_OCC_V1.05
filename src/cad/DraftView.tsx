import * as THREE from 'three';
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { openKeys, sendKey, useTouch } from '../Input';
import { Line } from '@react-three/drei/core/Line';
import { Html } from '@react-three/drei/web/Html';
import { useThree, useFrame } from '@react-three/fiber';
import {
  useAppStore, OrthoMode, SnapType, type Shape, type SketchFeature, childPanelsOf, facePickGeo, moduleIds, focusBlurred, focusSoloed, requestRebuild, shapeById,
  vfOfPanel, useChrome, PANEL_W, PANEL_SLIDE, useLeftInset, leftInsetNow, leftVisualInset, playPanelEntrance,
} from './store';
import {
  createFaceHighlightGeometry, sketchFrameGeometry, genId, getFacesAndGroups, getShapeMatrix, groupIndexOfFace, placeSketchShapes,
  rebuildBodySolid, setSketchSuppressed, sketchFrameOf, sketchVarsOf, SKETCH_HIDDEN_VARS, fitDrivenBody, shiftBodyLocal, type SketchFrame, type Vec3, toVector3, listen,
  type PressAt, pressStart, pressStill,
} from './Geometry';
import { panelStepRotation, whenRebuildIdle } from './PanelEngine';
import { panelNameOf } from './ConnectorService';
import {
  type DraftIsolate, type SceneSnap, type SketchApply, type DraftPlane, type DraftFace, type BindDefault, type CircleS, type SketchBind, type Entity, type Geo, type GeoStyle, type LineS, type P2, type ProfileLoop, type Shape2, type SnapKind, type V3, GROUND_PLANE, SNAP_KINDS,
  SNAP_LABEL, activatePlane, cancelCommand, closestOn, commandActive, commandById, deg, dist, enterKey, fmt, loadEntities, moveShape, pointerClick, pointerLeave,
  pointerMove, profileLoops, selectEntity, setAids, setApply, setBodyPreview, setExtraSnap, setIsolate, setPanelOpen, setPlaneCandidate, setPlaneConfirm, setPlaneNeeded, setPlanePick, setSession,
  startCommand, stripEnt, takeEntities, tessellate, useDraft, chainLines,
  autoKind, bindCoord, bindText, bindsOf, ctrlPoints, withCtrl, evalExpr, movePointsTo, paramTargets, parseBind, pointAt, prefsOf, ptKey,
  segmentAt, selectPoints, setCircleRadius, setFace, setPHover, setPointPrefs, setRefEdges, togglePoint, convertSelection, resolveParam, setAround, setMake, setRefLine, wantsPoint,
  pinKey, resolveDims, segMid, segValue, segsOf, setPin, setSegDim, solveDimsX, splitSegKey,
} from './Draft';
import {
  type ArrowKind, type Cursor, type Dim, type DimStyle, type Preview, type RCtx, beginDimDrag, dimActive, dimCenter, dimDelete, dimEnter, dimHover, dimOutside,
  dimPointerClick, dimPointerLeave, dimPointerMove, dragDimTo, drawDim, endDimDrag, rctx, scan, srcOfMesh, type Src, selectDim, setDimStyle, setStyleOpen, useDim, wppAt,
} from './Dim';
import { formShopOpen } from './DoorForms';
import { type PrismCut, cutMeshByPrisms, initMeshCut } from './CutWorker';
import { type IconName } from './Icons';
import { Icon } from './Ui';

/* 2B ÇİZİM GÖRÜNÜMÜ — Draft.ts çekirdeğinin sahne katmanı (DraftLayer) ve sağdaki Sketch paneli. Dosyanın sonunda 3B ölçülendirme görünümü (DimLayer).
   Fare (komut etkinken): sol tık nokta / nesne, sağ tık (sürüklemeden) Enter, sağ sürükle kaydır, tekerlek yakınlaş. */

// ═════════════════════════════════════════════════ 0. DUVAR · KOLON · KİRİŞ · TEZGAH ÜZERİNE ÇİZİM ═════════════════════════════════════════════════
/* Adım, gövde / paneldekiyle AYNI biçimdedir (`SketchFeature`: yüz yönü + yüz çerçevesinde nesneler + bağlar) ve nesnenin kendisinde durur
   (`SpaceWall.sk` …) → geri alma, kayıt ve kopyalama ayrıca iş istemez. Yüz çerçevesi her üretimde nesnenin KESİLMEMİŞ ağından okunur: duvar
   uzayınca / taşınınca çizim bağlı olduğu kenara göre yerini korur. Katı burada ağ çekirdeğiyle kesilir (CutWorker.cutMeshByPrisms, birkaç ms).
   Space nesnelerini `setSpaceHosts` ile verir (NotchService'teki kaynak düzeni) → çizim katmanı Space'i içe aktarmaz. */
type SpaceHostKind = 'wall' | 'col' | 'beam' | 'top';
/** Üzerine çizilebilen mekân nesnesi. Yerel eksenler: X nesne boyunca, Y yukarı, Z yana; `m` yerel → dünya. */
export interface SpaceHost {
  id: string; kind: SpaceHostKind; m: THREE.Matrix4;
  /** boşluksuz, kesilmemiş ağ (yüz çerçevesi bundan) */ whole: THREE.BufferGeometry;
  /** sahnede görünen ağ: boşluklar + adımlar uygulanmış */ geo: THREE.BufferGeometry;
  feats: SketchFeature[]; errors: Record<string, string>;
  /** formül değişkenleri: L boy · H yükseklik · T kalınlık */ vars: Record<string, number>;
}
interface Source { list: () => SpaceHost[]; one: (id: string) => SpaceHost | null; write: (id: string, next: (old: SketchFeature[]) => SketchFeature[]) => void; hide: (featureId: string | null) => void }
let source: Source | null = null;
export function setSpaceHosts(s: Source): void { source = s; }
function spaceHosts(): SpaceHost[] { return source?.list() ?? []; }
function spaceHost(id: string | undefined | null): SpaceHost | null { return id ? source?.one(id) ?? null : null; }
/** Nesnenin adımlarını yazar (geri alınabilir). */
function writeSpaceSteps(id: string, next: (old: SketchFeature[]) => SketchFeature[]): void { source?.write(id, next); }
/** Düzenlenen adım çizilmez (nesne o adım olmadan görünür). */
function hideSpaceStep(featureId: string | null): void { source?.hide(featureId); }
/** Mekânın çizimi ilgilendiren sürümü: duvar / kolon / kiriş / boşluk ya da adım değişince artar (Space bildirir). */
let rev = 0;
const listeners = new Set<() => void>();
export function spaceChanged(): void { rev++; listeners.forEach(f => f()); }
function useSpaceRev(): number { return useSyncExternalStore(f => { listeners.add(f); return () => { listeners.delete(f); }; }, () => rev); }
function hostName(k: SpaceHostKind): string { return k === 'wall' ? 'Wall' : k === 'col' ? 'Column' : k === 'top' ? 'Worktop' : 'Beam'; }

// ── DUVAR BLOĞU PLANI ──
/** Birbirine bağlı duvarların tümü, üstten tek seçim: üst yüzleri ve dış hattı (dünya koordinatında). */
interface WallBlock { id: string; ids: string[]; top: THREE.BufferGeometry; wire: THREE.BufferGeometry; center: THREE.Vector3; size: number }
/** Bloğun plan çizimi (Space verir): çizgiler duvarların İÇ YÜZÜDÜR, düzlem koordinatı = plan. `live` her değişiklikte duvarları çizime göre yeniden
 *  kurar (döner: duvar sayısı + başka duvara dayandığı için yeri düzelen çizgi uçları); `close(false)` başlangıca döner. */
interface WallPlan {
  block: (wallId: string) => WallBlock | null; open: (ids: string[]) => Shape2[];
  live: (ents: Entity[]) => { n: number; fix: { id: string; i: number; p: P2 }[] };
  /** Mekânın içi çizginin solunda mı (+1) sağında mı (−1). */ side: (seg: string) => 1 | -1;
  /** kenar anahtarı verilirse yalnız o duvar */ info: (seg: string | null) => { n: number; t: number | null; h: number | null };
  patch: (seg: string | null, p: { t?: number; h?: number }) => void; changed: () => boolean; close: (save: boolean) => void;
}
let planSource: WallPlan | null = null;
export function setWallPlan(p: WallPlan): void { planSource = p; }
function wallPlan(): WallPlan { return planSource!; }
// ── TEZGAHIN HATTI ──
/** Tezgahın dış hattı ve delikleri çizim olarak açılır (Worktop.topParts), her değişiklikte tezgah sahnede yeniden kurulur; Update tek geri alma adımıdır. */
interface TopPlan {
  /** üst yüzü (seçim adayı) */ face: (id: string) => { y: number; center: THREE.Vector3; size: number; geo: THREE.BufferGeometry; wire: THREE.BufferGeometry } | null;
  open: (id: string) => Shape2[];
  /** parça sayısı (0: kapalı hat yok, tezgah son hâlinde kalır) */ live: (shapes: Shape2[]) => number; has: () => boolean;
  info: () => { t: number; top: number; area: number }; patch: (p: { t?: number; top?: number }) => void; changed: () => boolean; close: (save: boolean) => void;
}
let topSource: TopPlan | null = null;
export function setTopPlan(p: TopPlan): void { topSource = p; }
function topPlan(): TopPlan { return topSource!; }

/** Yüzde çözülmüş adım: düzlem (x, y, dışa normal) → nesne yereli, kapalı döngüler, kesim derinliği. */
export interface SolvedStep { f: SketchFeature; fr: SketchFrame; cut: PrismCut }
const frameMatrix = (fr: SketchFrame) => new THREE.Matrix4().makeBasis(fr.u, fr.v, fr.n).setPosition(fr.o);
function solveStep(f: SketchFeature, whole: THREE.BufferGeometry, vars: Record<string, number>): SolvedStep | string {
  try {
    const fr = sketchFrameOf(whole, f.n, f.u, f.inset);
    if (!fr) return 'Face not found';
    const { loops } = profileLoops(placeSketchShapes(f, fr.w, fr.h, vars), 0.05, Math.PI / 36);
    if (!loops.length) return 'No closed profile';
    const through = f.op === 'shape' || f.depth == null || !(f.depth > 0);
    return { f, fr, cut: { op: f.op, loops: loops.map(l => ({ pts: l.pts, depth: l.depth })), m: frameMatrix(fr), depth: through ? fr.through + 1 : Math.min(f.depth as number, fr.through + 1) } };
  } catch (e) { return (e as Error)?.message || 'The drawing could not be solved'; }
}
/** Boşlukları ve adımları uygular. Çekirdek hazır değilse null. */
export function cutHost(whole: THREE.BufferGeometry, boxes: { min: Vec3; max: Vec3 }[], feats: SketchFeature[], vars: Record<string, number>):
  { geo: THREE.BufferGeometry; steps: SolvedStep[]; errors: Record<string, string> } | null {
  const errors: Record<string, string> = {}, steps: SolvedStep[] = [];
  for (const f of feats) { const s = solveStep(f, whole, vars); if (typeof s === 'string') errors[f.id] = s; else steps.push(s); }
  const r = cutMeshByPrisms(whole, boxes, steps.map(s => s.cut));
  if (!r) return null;
  for (const i of r.bad) errors[steps[i].f.id] = steps[i].f.op === 'shape' ? 'Profile does not overlap the face' : 'Nothing left after the cut';
  return { geo: r.geo, steps: steps.filter((_, i) => !r.bad.includes(i)), errors };
}

// ── KENAR ÇİZGİLERİ ──
/* Mekânın dış hattı birleşik kütleden çıkar (Space.featureLines: duvar–kolon dikişi yok). Kesilen nesnede o hattın kesilip GİDEN parçaları silinir,
   kesimin kendi kenarları eklenir. */
type Seg3 = [THREE.Vector3, THREE.Vector3];
const loopHit = (p: P2, a: P2, b: P2): number => {   // p'nin a–b parçasına uzaklığı
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
};
const insidePoly = (p: P2, poly: P2[]): boolean => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; }
  return c;
};
/** Nokta profilin dolu bölgesinde mi (içindeki en derin döngünün derinliği çift). */
const inRegion = (p: P2, loops: PrismCut['loops']): boolean => { let d = -1; for (const l of loops) if (l.depth > d && insidePoly(p, l.pts)) d = l.depth; return d >= 0 && d % 2 === 0; };
/** Parçaların (nesne yerelinde) kesimden sonra KALAN kısımları. `core`: nesnenin iç noktası — çizgi malzemenin kenarında olduğundan yoklama
 *  noktası içeriye doğru kıl payı kaydırılır (profil yüzün kenarına yaslandığında çizgi tam sınırda kalırdı). */
export function trimSegs(segs: Seg3[], steps: SolvedStep[], core: THREE.Vector3): Seg3[] {
  let cur = segs;
  for (const { cut } of steps) {
    const inv = cut.m.clone().invert(), c = core.clone().applyMatrix4(inv), next: Seg3[] = [];
    for (const [a, b] of cur) {
      const A = a.clone().applyMatrix4(inv), B = b.clone().applyMatrix4(inv), D = B.clone().sub(A), ts = [0, 1];
      for (const l of cut.loops) for (let i = 0; i < l.pts.length; i++) {
        const p = l.pts[i], q = l.pts[(i + 1) % l.pts.length], ex = q.x - p.x, ey = q.y - p.y, k = D.x * ey - D.y * ex;
        if (Math.abs(k) < 1e-9) { for (const v of [p, q]) { const l2 = D.x * D.x + D.y * D.y; if (l2 > 1e-9 && loopHit(v, A, B) < 0.05) ts.push(((v.x - A.x) * D.x + (v.y - A.y) * D.y) / l2); } continue; }
        const t = ((p.x - A.x) * ey - (p.y - A.y) * ex) / k, u = ((p.x - A.x) * D.y - (p.y - A.y) * D.x) / k;
        if (t > 0 && t < 1 && u >= -1e-6 && u <= 1 + 1e-6) ts.push(t);
      }
      if (Math.abs(D.z) > 1e-6) ts.push((-cut.depth - A.z) / D.z);
      const cutAt = [...new Set(ts.filter(t => t >= 0 && t <= 1))].sort((x, y) => x - y);
      let from: number | null = null;
      const put = (t0: number, t1: number) => { if (t1 - t0 > 1e-6) next.push([a.clone().lerp(b, t0), a.clone().lerp(b, t1)]); };
      for (let i = 0; i + 1 < cutAt.length; i++) {
        if (cutAt[i + 1] - cutAt[i] < 1e-7) continue;
        const m = A.clone().addScaledVector(D, (cutAt[i] + cutAt[i + 1]) / 2);
        for (const k of ['x', 'y', 'z'] as const) m[k] += Math.sign(c[k] - m[k]) * Math.min(0.3, Math.abs(c[k] - m[k]));
        const hit = m.z > -cut.depth && inRegion(m, cut.loops), gone = cut.op === 'shape' ? !hit : hit;
        if (gone) { if (from !== null) { put(from, cutAt[i]); from = null; } } else if (from === null) from = cutAt[i];
      }
      if (from !== null) put(from, cutAt[cutAt.length - 1]);
    }
    cur = next;
  }
  return cur;
}
/** Kesimin açtığı yeni kenarlar: sonuç ağının kenarlarından, bir adımın sınırında olanlar (nesne yerelinde). */
export function cutEdges(geo: THREE.BufferGeometry, steps: SolvedStep[]): Seg3[] {
  if (!steps.length) return [];
  const eg = new THREE.EdgesGeometry(geo, 15), pos = eg.getAttribute('position'), out: Seg3[] = [], invs = steps.map(s => s.cut.m.clone().invert()), q = new THREE.Vector3();
  for (let i = 0; i + 1 < pos.count; i += 2) {
    const a = new THREE.Vector3().fromBufferAttribute(pos, i), b = new THREE.Vector3().fromBufferAttribute(pos, i + 1);
    if (a.distanceToSquared(b) < 1e-6) continue;
    const on = steps.some((s, k) => {
      q.copy(a).lerp(b, 0.5).applyMatrix4(invs[k]);
      return q.z < 0.3 && q.z > -s.cut.depth - 0.3 && s.cut.loops.some(l => l.pts.some((p, j) => loopHit(q, p, l.pts[(j + 1) % l.pts.length]) < 0.2));
    });
    if (on) out.push([a, b]);
  }
  eg.dispose();
  return out;
}

// ── DUVAR BÖLÜNÜNCE / BİRLEŞİNCE ──
const boxOf = (ss: Shape2[]) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const s of ss) for (const p of tessellate(s)) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); } return { x0, y0, x1, y1 }; };
type Rest = Pick<SpaceHost, 'm' | 'whole' | 'vars'>;
/** Adımları eski nesneden yenisine taşır: çizim dünyada yerinde kalır; yeni nesnenin yüzüne hiç değmeyen adım ona geçmez. `grow`: birleşme — yalnız
 *  bir parçaya verilmiş "Shape", öteki parçayı silmesin diye o yüz dikdörtgeninde bir kesime çevrilir. */
export function carrySteps(feats: SketchFeature[], from: Rest, to: Rest, newId: () => string, grow = false): SketchFeature[] {
  const out: SketchFeature[] = [];
  for (const f of feats) {
    const a = sketchFrameOf(from.whole, f.n, f.u, f.inset), b = sketchFrameOf(to.whole, f.n, f.u, f.inset);
    if (!a || !b) continue;
    let shapes: Shape2[];
    try { shapes = placeSketchShapes(f, a.w, a.h, from.vars); } catch { shapes = f.shapes; }
    const d = a.o.clone().applyMatrix4(from.m).applyMatrix4(to.m.clone().invert()).sub(b.o), by = { x: Math.round(d.dot(b.u) * 1000) / 1000, y: Math.round(d.dot(b.v) * 1000) / 1000 };
    const moved = shapes.map(s => moveShape(s, by)), bb = boxOf(moved);
    if (bb.x1 < 0.5 || bb.x0 > b.w - 0.5 || bb.y1 < 0.5 || bb.y0 > b.h - 0.5) continue;
    const all = grow && f.op === 'shape' ? [{ t: 'pline', closed: true, v: [[by.x, by.y], [by.x + a.w, by.y], [by.x + a.w, by.y + a.h], [by.x, by.y + a.h]].map(([x, y]) => ({ x, y })) } as Shape2, ...moved] : moved;
    const { guides, gpts: _g, fit: _f, ...rest } = f; void _g; void _f;
    const same = all.length === f.shapes.length;
    out.push({
      ...rest, id: newId(), op: same ? f.op : 'cut', shapes: all, mode: 'points', baseSize: [b.w, b.h],
      pts: all.map((s, i) => bindsOf(s, same ? prefsOf(f.pts?.[i]) : undefined, b.w, b.h, ['A', 'A'], to.vars)),
      ...(same ? {} : { dims: undefined, angs: undefined, radii: undefined, pin: undefined }), ...(guides?.length ? { guides: guides.map(s => moveShape(s, by)) } : {}),
    });
  }
  return out;
}

// ═════════════════════════════════════════════════ 1. DÜZLEM · KAMERA ═════════════════════════════════════════════════
const LIFT = 0.3;        // mm — çizgiler yüzeyle çakışıp titremesin
/** Sağ alttaki görünüm küpü kendi tıklamalarını alır (çizim ve ölçü katmanı oraya dokunmaz). */
const overViewCube = (el: HTMLElement, e: MouseEvent) => { const r = el.getBoundingClientRect(); return Math.hypot(e.clientX - (r.right - 125), e.clientY - (r.bottom - 155)) < 80; };
const PICK_PX = 9;       // seçim / yakalama açıklığı (piksel)
/* ÇİZGİ DİLİ:
   yüzün KENDİ kenarı KIRMIZI · REFERANS çizgi çok saydam gri (yalnız yakalanır, sonuca girmez) · ÇİZİLEN çizgi mürekkep mavisi ve daha kalın · seçili turuncu · imlecin altındaki yeşil · kırpılacak parça siyah kesikli (kırmızı kenarın üstünde de okunur). */
const COL = { face: '#dc2626', floor: '#57534e', guide: '#6b7280', ink: '#1d4ed8', sel: '#ea580c', hi: '#0f766e', ghost: '#ea580c', rubber: '#8a8580', del: '#111827', track: '#0f766e', axisX: '#b91c1c', axisY: '#15803d', hover: '#c2410c', result: '#0f766e' };
const LW = { guide: 1.7, face: 2.2, ink: 2.8, sel: 3.4, hi: 3.6 };
const UI_FONT = "'Inter','SF Pro Text',system-ui,sans-serif";
const MONO_FONT = "'SF Mono','Fira Code','Cascadia Code',monospace";

/** Panel geometrisi üst gövdenin yerel koordinatlarındadır → panelin dünyası = gövdenin matrisi. */
function hostMatrix(shape: Shape, shapes: Shape[]): THREE.Matrix4 {
  const pid = shape.type === 'panel' ? shape.parameters?.parentShapeId : undefined;
  return getShapeMatrix((pid && shapes.find(s => s.id === pid)) || shape);
}
const lastPlaneMatrix = new Map<string, THREE.Matrix4>();   // gövde silinirse çizim son bilinen yerinde kalır
function planeMatrix(pl: DraftPlane, shapes: Shape[]): THREE.Matrix4 {
  const local = new THREE.Matrix4().makeBasis(new THREE.Vector3(...pl.u), new THREE.Vector3(...pl.v), new THREE.Vector3(...pl.n)).setPosition(...pl.origin);
  if (pl.spaceId) {   // duvar / kolon / kiriş yüzü
    const h = spaceHost(pl.spaceId);
    if (!h) return lastPlaneMatrix.get(pl.id) ?? local;
    const w = h.m.clone().multiply(local);
    lastPlaneMatrix.set(pl.id, w);
    return w;
  }
  if (pl.kind === 'ground' || !pl.shapeId) return local;
  const shape = shapes.find(s => s.id === pl.shapeId);
  if (!shape) return lastPlaneMatrix.get(pl.id) ?? local;
  const m = hostMatrix(shape, shapes).multiply(local);
  lastPlaneMatrix.set(pl.id, m);
  return m;
}
function worldPerPixel(camera: THREE.Camera, viewportHeight: number, worldPos: THREE.Vector3): number {
  const persp = camera as THREE.PerspectiveCamera;
  if (persp.isPerspectiveCamera) return (2 * Math.tan(((persp.fov * Math.PI) / 180) / 2) * persp.position.distanceTo(worldPos)) / Math.max(viewportHeight, 1);
  const ortho = camera as THREE.OrthographicCamera;
  return (ortho.top - ortho.bottom) / (ortho.zoom || 1) / Math.max(viewportHeight, 1);
}
/** Işının düzlemle kesişimi → düzlem 2B koordinatı. */
function rayOnPlane(ray: THREE.Ray, m: THREE.Matrix4, inv: THREE.Matrix4): { p: P2; world: THREE.Vector3; t: number } | null {
  const o = ray.origin.clone().applyMatrix4(inv), d = ray.origin.clone().add(ray.direction).applyMatrix4(inv).sub(o);
  if (Math.abs(d.z) < 1e-9) return null;
  const t = -o.z / d.z;
  if (t < 0) return null;
  const x = o.x + d.x * t, y = o.y + d.y * t;
  return { p: { x, y }, world: new THREE.Vector3(x, y, 0).applyMatrix4(m), t };
}
const edgeCache = new WeakMap<THREE.BufferGeometry, Float32Array>();
/** Etkin düzleme düşen gövde/panel kenarları — yalnız yakalama kaynağı (uç · orta · kesişim · dik). */
function planeEdges(inv: THREE.Matrix4, list: Shape[], shapes: Shape[]): LineS[] {
  return list.flatMap(s => (s.geometry?.getAttribute?.('position') ? meshEdges(s.geometry, new THREE.Matrix4().multiplyMatrices(inv, hostMatrix(s, shapes))) : []));
}
/** Ağın çizim düzlemine düşen kenarları; m: ağ → düzlem koordinatı. */
function meshEdges(g: THREE.BufferGeometry, m: THREE.Matrix4): LineS[] {
  const out: LineS[] = [], a = new THREE.Vector3(), b = new THREE.Vector3();
  let e = edgeCache.get(g);
  if (!e) { const eg = new THREE.EdgesGeometry(g, 15); e = new Float32Array(eg.getAttribute('position').array); eg.dispose(); edgeCache.set(g, e); }
  for (let i = 0; i + 5 < e.length; i += 6) {
    a.set(e[i], e[i + 1], e[i + 2]).applyMatrix4(m); b.set(e[i + 3], e[i + 4], e[i + 5]).applyMatrix4(m);
    if (Math.abs(a.z) < 0.6 && Math.abs(b.z) < 0.6) out.push({ t: 'line', a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } });
  }
  return out;
}
/** Yüz adayı: çizim düzlemi + hedef + vurgu geometrisi (gövde-yerel) + kamera hedefi. */
type FacePick = {
  plane: Omit<DraftPlane, 'id'>; shapeId: string; kind: 'panel' | 'body' | 'space'; bodyId: string; label: string; key: string;
  center: THREE.Vector3; normal: THREE.Vector3; up: THREE.Vector3; extent: number; highlight: THREE.BufferGeometry; hostM: THREE.Matrix4;
  /** tıklanan nokta (dünya) */ at: THREE.Vector3; /** duvar bloğunun tamamı (plan düzenlemesi) */ walls?: string[]; /** tezgahın hattı */ top?: string; /** gövde yüzü: gövdenin (referans kübün) geometrisi — aday resminde kenarları çizilir */ cube?: THREE.BufferGeometry;
};
/** Gövde yüzünün adı: yerel normali eksene bakıyorsa yönüyle ("Body · left"); +X sağ, +Y üst, +Z ön. */
const bodyFaceName = (n: THREE.Vector3) => {
  const side = n.x > 0.9 ? 'right' : n.x < -0.9 ? 'left' : n.y > 0.9 ? 'top' : n.y < -0.9 ? 'bottom' : n.z > 0.9 ? 'front' : n.z < -0.9 ? 'back' : null;
  return side ? `Body · ${side}` : 'Body';
};
const isPanel = (s: Shape) => s.type === 'panel';
const bodyIdOf = (s: Shape): string => (isPanel(s) ? (s.parameters?.parentShapeId as string) || s.id : s.id);
/** Çizilen (tıklanabilir) geometri: panelde kendi mesh'i, gövdede vertex düzenlemeleri uygulanmış mesh. */
/** İzolasyonda yalnız görünen şekiller: hedef panel (+ gövdesi) ya da hedef gövde. */
const visibleShapes = (shapes: Shape[], iso: DraftIsolate | null) =>
  (iso ? shapes.filter(s => s.id === iso.targetId) : shapes);
/** Gövde adımı düzenlenirken çizim katmanının gördüğü şekiller: gövde ADIMSIZ önizleme katısıyla, panelleri yok (sahnede de gizli). */
const withBodyPreview = (shapes: Shape[], pv: { shapeId: string; geometry: object } | null): Shape[] => (!pv ? shapes
  : shapes.filter(s => !(isPanel(s) && s.parameters?.parentShapeId === pv.shapeId)).map(s => (s.id === pv.shapeId ? { ...s, geometry: pv.geometry as THREE.BufferGeometry } : s)));
/** Tıklanan yüzden aday: X sağa, Y yukarı (yatay yüzde arkaya), orijin sol-alt köşe; panelde kesilmemiş mesh'ten. */
function facePickOf(shape: Shape, hit: THREE.Intersection, shapes: Shape[]): FacePick | null {
  const panel = isPanel(shape);
  return pickOn(hit, {
    id: shape.id, kind: panel ? 'panel' : 'body', bodyId: bodyIdOf(shape), hostM: hostMatrix(shape, shapes), frame: (panel ? sketchFrameGeometry(shape) : null) ?? (hit.object as THREE.Mesh).geometry,
    ref: { shapeId: shape.id }, label: n => (panel ? panelNameOf(vfOfPanel(shape)) : bodyFaceName(n)), cube: panel ? undefined : (hit.object as THREE.Mesh).geometry,
  });
}
/** Duvar / kolon / kiriş yüzü: X nesne boyunca, Y yukarı, Z yana (DraftView). */
function spacePickOf(h: SpaceHost, hit: THREE.Intersection): FacePick | null {
  const side = (n: THREE.Vector3) => (n.y > 0.7 ? 'top' : n.y < -0.7 ? 'bottom' : Math.abs(n.x) > 0.7 ? 'end' : 'side');
  return pickOn(hit, { id: h.id, kind: 'space', bodyId: h.id, hostM: h.m, frame: h.whole, ref: { spaceId: h.id }, label: n => `${hostName(h.kind)} · ${side(n)}`, cube: h.geo });
}
const PLAN_PLANE = { kind: 'face' as const, free: 'ground' as const, origin: [0, 0, 0] as V3, u: [1, 0, 0] as V3, v: [0, 0, -1] as V3, n: [0, 1, 0] as V3 };
/** Duvarın ÜSTÜNE tıklandı: birbirine bağlı duvarların tümü tek aday. */
function wallsPickOf(id: string, at: THREE.Vector3): FacePick | null {
  const b = wallPlan().block(id);
  return b && { plane: { ...PLAN_PLANE, label: 'Walls' }, shapeId: b.id, kind: 'space', bodyId: b.id, label: b.ids.length > 1 ? 'All walls' : 'Wall plan', key: `@walls|${b.id}`, center: b.center, normal: new THREE.Vector3(0, 1, 0), up: new THREE.Vector3(0, 0, -1),
    extent: b.size * 0.95, highlight: b.top, hostM: new THREE.Matrix4(), at: at.clone(), cube: b.wire, walls: b.ids };
}
/** Tezgahın ÜSTÜNE tıklandı: ilk aday hattının tamamıdır (noktaları, kırpma, delik); aynı yere yeniden tıklanınca yüz (cep) gelir. */
function topPickOf(id: string, at: THREE.Vector3): FacePick | null {
  const b = topPlan().face(id);
  return b && { plane: topPlane(b.y), shapeId: id, kind: 'space', bodyId: id, label: 'Worktop shape', key: `@top|${id}`, center: b.center, normal: new THREE.Vector3(0, 1, 0), up: new THREE.Vector3(0, 0, -1),
    extent: b.size * 0.95, highlight: b.geo, hostM: new THREE.Matrix4(), at: at.clone(), cube: b.wire, top: id };
}
const topPlane = (y: number) => ({ ...PLAN_PLANE, origin: [0, y, 0] as V3, label: 'Worktop' });
/** SERBEST ÇİZİMİN DÜZLEMİ: adı sorulmaz, bakıştan bulunur — tam karşıdan (ön, arka, yan)
 *  bakılıyorsa görülen cephe, bütün öteki bakışlarda zemin. Hep dünya sıfırından geçer: yarım kalan çizim aynı düzlemde bulunur. */
function freePlane(): Omit<DraftPlane, 'id'> {
  const pose = sceneApi.pose?.(), d = pose ? pose.pos.clone().sub(pose.target).normalize() : new THREE.Vector3(0, 1, 0), base = { ...PLAN_PLANE, label: 'Free drawing' };
  if (Math.abs(d.y) > 0.26 || Math.max(Math.abs(d.x), Math.abs(d.z)) < 0.94) return base;
  const n: V3 = Math.abs(d.z) > Math.abs(d.x) ? [0, 0, Math.sign(d.z)] : [Math.sign(d.x), 0, 0];
  return { ...base, free: 'view', u: [n[2], 0, n[0] ? -n[0] : 0], v: [0, 1, 0], n };
}
/** Serbest çizim / duvara çizim yapılabilir mi: çekmece atölyesinde ve katalog modülü düzenlenirken sahneye başka gövde eklenmez. */
const roomOpen = () => { const a = useAppStore.getState(); return !a.drawerEdit && !a.tempBodyId && !formShopOpen(); };
type PickHost = { id: string; kind: 'panel' | 'body' | 'space'; bodyId: string; hostM: THREE.Matrix4; frame: THREE.BufferGeometry; ref: { shapeId?: string; spaceId?: string }; label: (n: THREE.Vector3) => string; cube?: THREE.BufferGeometry };
function pickOn(hit: THREE.Intersection, host: PickHost): FacePick | null {
  const geo = (hit.object as THREE.Mesh).geometry;
  const { faces, groups } = getFacesAndGroups(geo);
  const gi = groupIndexOfFace(groups, hit.faceIndex ?? undefined);
  if (!hit.face || gi < 0 || groups[gi].isCurved) return null;
  const hostM = host.hostM, hostInv = hostM.clone().invert();
  const nL = hit.face.normal.clone();
  (['x', 'y', 'z'] as const).forEach(k => { if (Math.abs(nL[k]) < 1e-6) nL[k] = 0; });
  nL.normalize();
  const nW = nL.clone().transformDirection(hostM);
  let vW = Math.abs(nW.y) > 0.9 ? new THREE.Vector3(0, 0, nW.y > 0 ? -1 : 1) : new THREE.Vector3(0, 1, 0);
  const uW = new THREE.Vector3().crossVectors(vW, nW).normalize();
  vW = new THREE.Vector3().crossVectors(nW, uW).normalize();
  const uL = uW.clone().transformDirection(hostInv), vL = vW.clone().transformDirection(hostInv), pL = hit.point.clone().applyMatrix4(hostInv);
  const pos = host.frame.getAttribute('position'), q = new THREE.Vector3();
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    q.fromBufferAttribute(pos as THREE.BufferAttribute, i).sub(pL);
    if (Math.abs(q.dot(nL)) > 0.5) continue;
    const u = q.dot(uL), v = q.dot(vL);
    u0 = Math.min(u0, u); v0 = Math.min(v0, v); u1 = Math.max(u1, u); v1 = Math.max(v1, v);
  }
  if (!isFinite(u0)) { u0 = v0 = u1 = v1 = 0; }
  const origin = pL.clone().addScaledVector(uL, u0).addScaledVector(vL, v0);
  const center = pL.clone().addScaledVector(uL, (u0 + u1) / 2).addScaledVector(vL, (v0 + v1) / 2).applyMatrix4(hostM);
  const label = host.label(nL);
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  return {
    plane: { kind: 'face', ...host.ref, origin: origin.toArray() as V3, u: uL.toArray() as V3, v: vL.toArray() as V3, n: nL.toArray() as V3, label },
    shapeId: host.id, kind: host.kind, bodyId: host.bodyId, label,
    key: `${host.id}|${r3(nL.x)},${r3(nL.y)},${r3(nL.z)}|${Math.round(pL.dot(nL) * 10)}`,
    center, normal: nW, up: vW, extent: Math.max(u1 - u0, v1 - v0, 100), highlight: createFaceHighlightGeometry(faces, groups[gi].faceIndices), hostM,
    at: hit.point.clone(), cube: host.cube,
  };
}
/** Şeklin ANA yüzü: en geniş düz yüz (eşit iki geniş yüzden kameraya bakan). Panel satırındaki Sketch aracı seçime bununla başlar. */
function mainFacePick(shape: Shape, shapes: Shape[], camPos: THREE.Vector3 | null): FacePick | null {
  const geo = shape.geometry;
  if (!geo?.getAttribute?.('position')) return null;
  const { faces, groups } = getFacesAndGroups(geo), hostM = hostMatrix(shape, shapes);
  let best = -1, bestScore = -Infinity;
  groups.forEach((g, i) => {
    if (g.isCurved || !g.faceIndices.length) return;
    const area = g.faceIndices.reduce((a, fi) => a + (faces[fi]?.area ?? 0), 0);
    const toCam = camPos ? g.normal.clone().transformDirection(hostM).dot(camPos.clone().sub(g.center.clone().applyMatrix4(hostM))) : 0;
    const score = area * (toCam > 0 ? 1.001 : 1);
    if (score > bestScore) { bestScore = score; best = i; }
  });
  const f = best >= 0 ? faces[groups[best].faceIndices[0]] : undefined;
  if (!f) return null;
  // facePickOf vuruştan yalnız geometriyi, üçgen indeksini, yerel normali ve dünya noktasını okur.
  const hit = { object: new THREE.Mesh(geo), faceIndex: f.faceIndex, face: { normal: groups[best].normal.clone().normalize() }, point: f.center.clone().applyMatrix4(hostM) };
  return facePickOf(shape, hit as unknown as THREE.Intersection, shapes);
}
/** Işının geçtiği yüz adayları, değme sırasıyla: ilk değilen modülün panel yüzleri önden arkaya, sonra gövdesinin — referans kübün — yüzleri (panel
 *  olsa da kübün yüzüne çizilebilir) ve ışının geçtiği duvar / kolon / kirişlerin yüzleri (en çok 3 nesne). `only`: yalnız o şekil. */
function faceCandidates(ray: THREE.Ray, shapes: Shape[], iso: DraftIsolate | null, only?: string | null, max = 8): FacePick[] {
  const byMesh = new Map<THREE.Object3D, Shape | SpaceHost>(), room = !only && !iso && roomOpen();
  const put = (g: THREE.BufferGeometry, m: THREE.Matrix4, of: Shape | SpaceHost) => { const mesh = new THREE.Mesh(g); mesh.matrixAutoUpdate = false; mesh.matrixWorld.copy(m); byMesh.set(mesh, of); };
  for (const s of visibleShapes(shapes, iso)) if ((!only || s.id === only) && s.geometry?.getAttribute?.('position')) put(s.geometry, hostMatrix(s, shapes), s);
  if (room) for (const h of spaceHosts()) put(h.geo, h.m, h);
  const all = new THREE.Raycaster(ray.origin, ray.direction).intersectObjects([...byMesh.keys()], false).filter(h => h.face);
  const of = (h: THREE.Intersection) => byMesh.get(h.object)!, isHost = (x: Shape | SpaceHost): x is SpaceHost => 'whole' in x, keyOf = (x: Shape | SpaceHost) => (isHost(x) ? `@${x.id}` : bodyIdOf(x));
  const groups: string[] = [];
  for (const h of all) { const x = of(h), k = keyOf(x); if (!groups.includes(k) && (isHost(x) ? groups.filter(g => g[0] === '@').length < 3 : !groups.some(g => g[0] !== '@'))) groups.push(k); }
  const out: FacePick[] = [], seen = new Set<string>();
  for (const k of groups) {
    const own = all.filter(h => keyOf(of(h)) === k), solo = (h: THREE.Intersection) => { const x = of(h); return !isHost(x) && isPanel(x); };
    for (const hit of [...own.filter(solo), ...own.filter(h => !solo(h))]) {
      const x = of(hit), pick = isHost(x) ? spacePickOf(x, hit) : facePickOf(x, hit, shapes);
      if (!pick || seen.has(pick.key)) continue;
      if (!out.length && isHost(x) && x.kind === 'wall' && pick.normal.y > 0.7) { const all = wallsPickOf(x.id, hit.point); if (all) { out.push(all); if (out.length >= max) return out; } }
      if (!out.length && isHost(x) && x.kind === 'top' && pick.normal.y > 0.7) { const all = topPickOf(x.id, hit.point); if (all) { out.push(all); if (out.length >= max) return out; } }
      seen.add(pick.key); out.push(pick);
      if (out.length >= max) return out;
    }
  }
  return out;
}
/** Kamerayı düzleme karşıdan getirir: hedef yüz merkezi, bakış yüz normali boyunca, yüz ekrana sığar. */
type OrbitLike = { target: THREE.Vector3; enableDamping: boolean; update: () => void } | null | undefined;
let flyGen = 0, flyDamping: boolean | null = null;   // üst üste binen uçuşlarda yalnız sonuncusu sürer; sönümleme ilk uçuştan önceki değere döner
/** Tuvalin kayma bittiğindeki GÖRÜNEN genişliği. Sol şerit kayarken tuval tam genişlikte kalır ve sahne projeksiyon kaydırmasıyla görünen
 *  alana ortalanır (Scene.CameraController) → odak tuvalin ortasında kalır (kaydırma yok); sığdırma, kayma sonundaki genişliğe göre. */
function viewInset(canvas: HTMLElement): { shiftPx: number; visW: number } {
  const vp = canvas.closest('[data-yago-viewport]'), par = vp?.parentElement;
  if (!vp || !par) return { shiftPx: 0, visW: canvas.getBoundingClientRect().width };
  const v = vp.getBoundingClientRect(), p = par.getBoundingClientRect();
  if (useAppStore.getState().drawerEdit) return { shiftPx: 0, visW: Math.max(160, v.width) };   // çekmece sahnesi: tuvalin tamamı görünür
  return { shiftPx: 0, visW: Math.max(160, v.right - (p.left + leftInsetNow())) };
}
function flyTo(camera: THREE.Camera, controls: OrbitLike, focus: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3, extent: number, viewH: number,
  exact?: { dist: number; zoom: number } | null, view?: { shiftPx: number; visW: number }, done?: () => void) {
  if (!controls?.target) return;
  const persp = camera as THREE.PerspectiveCamera, ortho = camera as THREE.OrthographicCamera;
  const startT = controls.target.clone(), startDir = camera.position.clone().sub(startT), startDist = startDir.length() || 1;
  startDir.normalize();
  const endDir = dir.clone().normalize(), endUp = up.clone().normalize(), startUp = camera.up.clone();
  const fit = view ? Math.min(1, Math.max(0.3, view.visW / viewH)) : 1, tanHalf = persp.isPerspectiveCamera ? Math.tan((persp.fov * Math.PI / 180) / 2) : 0;
  const endDist = exact ? exact.dist : persp.isPerspectiveCamera ? Math.max(250, (extent * 0.8) / tanHalf / fit) : startDist;
  const startZoom = ortho.zoom, endZoom = exact ? exact.zoom : ortho.isOrthographicCamera ? (viewH / (extent * 1.6)) * fit : startZoom;
  // Odak noktası görünen bölgenin ortasına: kamera hedefi ekranda `shiftPx` kadar sola kayar.
  const target = focus.clone();
  if (view?.shiftPx) {
    const wpp = persp.isPerspectiveCamera ? (2 * endDist * tanHalf) / viewH : (ortho.top - ortho.bottom) / endZoom / viewH;
    target.addScaledVector(new THREE.Vector3().crossVectors(endUp, endDir).normalize(), -view.shiftPx * wpp);
  }
  const full = new THREE.Quaternion().setFromUnitVectors(startDir, endDir), ident = new THREE.Quaternion(), step = new THREE.Quaternion();
  const curDir = new THREE.Vector3(), curT = new THREE.Vector3();
  const gen = ++flyGen;
  if (flyDamping === null) flyDamping = controls.enableDamping;
  controls.enableDamping = false;
  const t0 = performance.now(), dur = 420;
  const tick = () => {
    if (gen !== flyGen) return;
    const raw = Math.min((performance.now() - t0) / dur, 1), e = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
    step.copy(ident).slerp(full, e);
    curDir.copy(startDir).applyQuaternion(step);
    curT.copy(startT).lerp(target, e);
    camera.position.copy(curT).addScaledVector(raw < 1 ? curDir : endDir, startDist + (endDist - startDist) * e);
    camera.up.copy(startUp).lerp(endUp, e).normalize();
    if (raw >= 1) camera.up.copy(endUp);
    controls.target.copy(curT);
    camera.lookAt(curT);
    if (ortho.isOrthographicCamera) { ortho.zoom = startZoom + (endZoom - startZoom) * e; ortho.updateProjectionMatrix(); }
    controls.update();
    if (raw < 1) requestAnimationFrame(tick); else { controls.enableDamping = flyDamping ?? controls.enableDamping; flyDamping = null; done?.(); }
  };
  tick();
}
/** Yüze / düzleme KARŞIDAN bakış bittiğinde: perspektifteyse ortografiğe geçilir (Scene.CameraController — çerçeve korunur). */
const toOrtho = () => { void (window as any).__cameraAuto?.('ortho'); };
/** Şeritteki "View plane" düğmesi — sahne katmanı kaydolur. */
let viewPlaneFn: (() => void) | null = null;
/** Ölçü atanınca çizim görünümün dışına taştıysa kamera çizime yeniden oturur (sahne katmanı kaydolur). */
let revealFn: (() => void) | null = null;

// ═════════════════════════════════════════════════ 2. SAHNE KATMANI ═══════════════════════════════════════════════════
const ptsCache = new WeakMap<object, [number, number, number][]>();
const ptsOf = (s: Shape2 | Geo): [number, number, number][] => {
  let p = ptsCache.get(s);
  if (!p) { p = tessellate(s).map(q => [q.x, q.y, 0] as [number, number, number]); ptsCache.set(s, p); }
  return p;
};
type DLineProps = { s: Shape2 | Geo; color: string; width: number; dash?: number; order: number; depth: boolean; opacity?: number };
const DLine: React.FC<DLineProps> = React.memo(({ s, color, width, dash, order, depth, opacity = 1 }) => {
  const pts = ptsOf(s);
  if (pts.length < 2) return null;
  return <Line points={pts} color={color} lineWidth={width} dashed={!!dash} dashSize={dash ? dash * 1.5 : 1} gapSize={dash ?? 0} depthTest={depth} depthWrite={false}
    renderOrder={order} transparent opacity={opacity} />;
});
const GEO_STYLE: Record<GeoStyle, { color: string; width: number; dash: number }> = {
  ghost: { color: COL.ghost, width: 2.4, dash: 0 }, rubber: { color: COL.rubber, width: 1, dash: 4 }, hi: { color: COL.hi, width: 3.4, dash: 0 },
  del: { color: COL.del, width: 3.4, dash: 4 }, track: { color: COL.track, width: 1, dash: 2.5 },
};
const xfOf = (m: THREE.Matrix4) => {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  m.decompose(p, q, s);
  return { position: p, quaternion: q, scale: s };
};
// ── KÖKEN: yüzün kendi kenarı mı, çizilen çizgi mi ──
/* Köken nesnede saklanmaz, geometriden okunur: parça yüzün (panelin / gövdenin) kendi kenarının ÜSTÜNDEYSE yüz kenarıdır. Böylece çizime katılıp
   kırpılan kenar da, düzenlemeye açılan eski adımın yüz sınırında kalan parçaları da doğru renkte görünür. */
const NO_LINES: LineS[] = [];
/** Çerçeveli düzlemin yüz kenarları (dört kenar; aynı ölçüde aynı dizi → referans kenarlar boşuna yenilenmez). */
let _frameLines: { w: number; h: number; lines: LineS[] } | null = null;
function frameLines(w: number, h: number): LineS[] {
  if (_frameLines?.w !== w || _frameLines.h !== h) {
    const c = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
    _frameLines = { w, h, lines: c.map((a, i) => ({ t: 'line' as const, a, b: c[(i + 1) % 4] })) };
  }
  return _frameLines.lines;
}
const distToLine = (p: P2, l: LineS) => {
  const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, len2 = dx * dx + dy * dy, t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((p.x - l.a.x) * dx + (p.y - l.a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (l.a.x + dx * t), p.y - (l.a.y + dy * t));
};
function onFaceEdge(s: Shape2, lines: LineS[]): boolean {
  if (!lines.length) return false;
  const straight = s.t === 'line' || (s.t === 'pline' && s.v.length === 2 && !s.v[0].b), pts = tessellate(s, Math.PI / 12);
  if (pts.length < 2) return false;
  const a = pts[0], b = pts[pts.length - 1], at = (t: number): P2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  // Düz parça: üç iç noktası · eğri parça: örnek noktaları (yüzün eğri sınırı ağda kırık çizgidir → tolerans geniş).
  const test = straight ? [at(0.08), at(0.5), at(0.92)] : pts, tol = straight ? 0.12 : 0.8;
  return test.every(q => lines.some(l => distToLine(q, l) <= tol));
}
type PlineV = { x: number; y: number; b?: number };
type Part = { s: Shape2 | Entity; face: boolean };
const partsCache = new WeakMap<Entity, { lines: LineS[]; parts: Part[] }>();
/** Nesnenin çizilecek parçaları, kökenleriyle: polyline kenar kenar sınıflanır, aynı kökenli ardışık kenarlar tek parça olur. */
function partsOf(e: Entity, lines: LineS[]): Part[] {
  const hit = partsCache.get(e);
  if (hit && hit.lines === lines) return hit.parts;
  let parts: Part[];
  if (e.ref) parts = [{ s: e, face: true }];
  else if (e.t !== 'pline') parts = [{ s: e, face: onFaceEdge(e, lines) }];
  else {
    const n = e.v.length, m = e.closed ? n : n - 1, runs: { v: PlineV[]; face: boolean }[] = [];
    for (let j = 0; j < m; j++) {
      const p0 = e.v[j], p1 = e.v[(j + 1) % n];
      if (Math.abs(p0.x - p1.x) < 1e-9 && Math.abs(p0.y - p1.y) < 1e-9) continue;
      const face = onFaceEdge({ t: 'pline', v: [p0, { x: p1.x, y: p1.y }] }, lines), last = runs[runs.length - 1];
      if (last && last.face === face) { last.v[last.v.length - 1] = p0; last.v.push({ x: p1.x, y: p1.y }); }
      else runs.push({ v: [p0, { x: p1.x, y: p1.y }], face });
    }
    parts = runs.length === 1 ? [{ s: e, face: runs[0].face }] : runs.map(r => ({ s: { t: 'pline', v: r.v } as Shape2, face: r.face }));
  }
  partsCache.set(e, { lines, parts });
  return parts;
}
/** Bir düzlemin kalıcı nesneleri. `faceLines`: etkin yüzün kendi kenarları (köken rengi bunlardan okunur). */
const PlaneEntities: React.FC<{ matrix: THREE.Matrix4; ents: Entity[]; faceLines: LineS[]; selection: Set<string>; hoverId: string | null; /** serbest düzlem / duvar yüzü: önündeki nesne çizgiyi örtmez */ over?: boolean; dim?: boolean }> =
  React.memo(({ matrix, ents, faceLines, selection, hoverId, over, dim }) => {
    const xf = useMemo(() => xfOf(matrix), [matrix]);
    // Çizime katılmamış yüz kenarları (panelde delik ağızları dahil yüzlerce olabilir) tek çizim çağrısında.
    const refPts = useMemo(() => ents.flatMap(e => (e.ref && e.t === 'line' && !selection.has(e.id) && hoverId !== e.id
      ? [[e.a.x, e.a.y, 0], [e.b.x, e.b.y, 0]] as [number, number, number][] : [])), [ents, selection, hoverId]);
    return (
      <group position={xf.position} quaternion={xf.quaternion} scale={xf.scale}>
        <group position={[0, 0, LIFT]}>
          {refPts.length > 0 && <Line points={refPts} segments color={COL.face} lineWidth={LW.face} depthWrite={false} renderOrder={19} transparent />}
          {ents.flatMap(e => {
            const sel = selection.has(e.id), hov = hoverId === e.id;
            if (sel || hov) return [<DLine key={e.id} s={e} color={sel ? COL.sel : COL.hi} width={sel ? LW.sel : LW.hi} order={21} depth={!over} />];
            if (e.ref && e.t === 'line') return [];
            if (e.cl) return [<DLine key={e.id} s={e} color={COL.guide} width={LW.guide} order={18} depth={!over} opacity={0.36} />];
            return partsOf(e, faceLines).map((q, i) => <DLine key={`${e.id}:${i}`} s={q.s} color={q.face ? COL.face : COL.ink} width={q.face ? LW.face : LW.ink} order={q.face ? 19 : 20} depth={!over} opacity={dim ? 0.45 : 1} />);
          })}
        </group>
      </group>
    );
  });
// ── SONUÇ ÖNİZLEMESİ: yüze uygulanınca ne olacağı TARANARAK gösterilir ──
/* KALAN şekil yeşil eğik tarama · KESİLİP GİDEN kırmızı ters tarama · CEP kehribar çapraz tarama + derinliği. Bölgeler üretimin kuralıyla bulunur
   (Geometry.applySketchFeatures: Shape = yüz ∩ profil · Cut = yüz − profil; iç içe döngüde tek sıra ada / delik, aynı sıradakiler birleşir):
   döngüler dışbükey parçalara ayrılır, parçalar birbirine kırpılır — şablon tamponu gerekmez (odak geçişinin hedeflerinde şablon yok). */
type Poly = { p: number[]; b: [number, number, number, number] };   // dışbükey, saat yönünün tersine: x0,y0,x1,y1,…
const polyOf = (raw: number[]): Poly | null => {
  // Üst üste düşen ardışık köşeler atılır: sıfır boylu kenar "her nokta hem içte hem dışta" demektir → kırpma parçaları çoğaltırdı.
  let p: number[] = [];
  for (let i = 0, m = raw.length; i < m; i += 2) {
    const j = (i + m - 2) % m;
    if (Math.abs(raw[i] - raw[j]) > 1e-7 || Math.abs(raw[i + 1] - raw[j + 1]) > 1e-7) p.push(raw[i], raw[i + 1]);
  }
  const n = p.length;
  if (n < 6) return null;
  let a = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    a += p[i] * p[j + 1] - p[j] * p[i + 1];
    if (p[i] < x0) x0 = p[i];
    if (p[i] > x1) x1 = p[i];
    if (p[i + 1] < y0) y0 = p[i + 1];
    if (p[i + 1] > y1) y1 = p[i + 1];
  }
  if (Math.abs(a) < 1e-4) return null;
  if (a < 0) { const r: number[] = []; for (let i = n - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]); p = r; }
  return { p, b: [x0, y0, x1, y1] };
};
/** Dışbükey çokgenin a→b doğrusunun solunda (keep = 1) / sağında (keep = -1) kalan parçası. */
function clipHalf(p: number[], ax: number, ay: number, bx: number, by: number, keep: number): number[] {
  const out: number[] = [], n = p.length, dx = bx - ax, dy = by - ay;
  let px = p[n - 2], py = p[n - 1], ps = (dx * (py - ay) - dy * (px - ax)) * keep;
  for (let i = 0; i < n; i += 2) {
    const qx = p[i], qy = p[i + 1], qs = (dx * (qy - ay) - dy * (qx - ax)) * keep;
    if ((ps >= 0) !== (qs >= 0)) { const t = ps / (ps - qs); out.push(px + (qx - px) * t, py + (qy - py) * t); }
    if (qs >= 0) out.push(qx, qy);
    px = qx; py = qy; ps = qs;
  }
  return out;
}
const apart = (a: Poly, b: Poly) => a.b[2] <= b.b[0] || b.b[2] <= a.b[0] || a.b[3] <= b.b[1] || b.b[3] <= a.b[1];
function polyAnd(a: Poly, b: Poly): Poly | null {
  if (apart(a, b)) return null;
  let r = a.p;
  for (let i = 0, n = b.p.length; i < n && r.length >= 6; i += 2) r = clipHalf(r, b.p[i], b.p[i + 1], b.p[(i + 2) % n], b.p[(i + 3) % n], 1);
  return polyOf(r);
}
/** a − b: b'nin her kenarının dışında kalan dilimler (dışbükey). Kesişmiyorlarsa a bölünmeden döner. */
function polyMinus(a: Poly, b: Poly): Poly[] {
  if (!polyAnd(a, b)) return [a];
  const out: Poly[] = [];
  let rest = a.p;
  for (let i = 0, n = b.p.length; i < n && rest.length >= 6; i += 2) {
    const ax = b.p[i], ay = b.p[i + 1], bx = b.p[(i + 2) % n], by = b.p[(i + 3) % n], piece = polyOf(clipHalf(rest, ax, ay, bx, by, -1));
    if (piece) out.push(piece);
    rest = clipHalf(rest, ax, ay, bx, by, 1);
  }
  return out;
}
const soupAnd = (A: Poly[], B: Poly[]) => A.flatMap(a => B.flatMap(b => polyAnd(a, b) ?? []));
const soupMinus = (A: Poly[], B: Poly[]) => A.flatMap(a => B.reduce<Poly[]>((ps, b) => ps.flatMap(q => polyMinus(q, b)), [a]));
/** Kapalı döngü → dışbükey parçalar (döngü dışbükeyse kendisi, değilse üçgenleri). */
function loopPolys(pts: P2[]): Poly[] {
  let sign = 0, convex = pts.length >= 3;
  for (let i = 0, n = pts.length; i < n && convex; i++) {
    const a = pts[i], b = pts[(i + 1) % n], c = pts[(i + 2) % n], z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-9) continue;
    if (!sign) sign = Math.sign(z); else if (Math.sign(z) !== sign) convex = false;
  }
  if (convex) { const q = polyOf(pts.flatMap(v => [v.x, v.y])); return q ? [q] : []; }
  return THREE.ShapeUtils.triangulateShape(pts.map(v => new THREE.Vector2(v.x, v.y)), []).flatMap(f => polyOf(f.flatMap(i => [pts[i].x, pts[i].y])) ?? []);
}
/** Döngülerin doldurduğu bölge, örtüşmeyen dışbükey parçalar olarak (döngüler derinlik sırasıyla: çift derinlik eklenir, tek derinlik çıkarılır). */
function soupOf(loops: ProfileLoop[]): Poly[] {
  let out: Poly[] = [];
  for (const l of loops) { const ps = loopPolys(l.pts); out = l.depth % 2 ? soupMinus(out, ps) : [...out, ...soupMinus(ps, out)]; }
  return out;
}
function soupGeometry(soup: Poly[]): THREE.BufferGeometry | null {
  if (!soup.length) return null;
  const pos: number[] = [];
  for (const { p } of soup) for (let i = 2; i + 3 < p.length; i += 2) pos.push(p[0], p[1], 0, p[i], p[i + 1], 0, p[i + 2], p[i + 3], 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}
/** Tarama dili — sahnedeki önizleme ile Sketch panelindeki Shape · Cut · Pocket düğmelerinin örnekleri aynı değerleri kullanır. */
const HATCH = {
  stay: { color: '#0f766e', mode: 0, gap: 8, width: 1.5, line: 0.78, tint: 0.12 },
  gone: { color: '#dc2626', mode: 1, gap: 8, width: 1.4, line: 0.72, tint: 0.1 },
  /** Shape'te şeklin DIŞINDA kalan (atılan) kısım: aynı kırmızı ters tarama, ama soluk ve seyrek — göz kalan şekle gitsin. */
  rest: { color: '#dc2626', mode: 1, gap: 11, width: 1.1, line: 0.34, tint: 0.035 },
  pocket: { color: '#b45309', mode: 2, gap: 9, width: 1.3, line: 0.78, tint: 0.14 },
} as const;
type HatchKind = keyof typeof HATCH;
const hatchMats = new Map<HatchKind, THREE.ShaderMaterial>();
/** Tarama malzemesi: çizgiler EKRAN pikselinde (yakınlaşınca sıklaşmaz, perspektifte eğrilmez); kip 0 = / · 1 = \ · 2 = çapraz. */
function hatchMaterial(kind: HatchKind, dpr: number): THREE.ShaderMaterial {
  let m = hatchMats.get(kind);
  if (!m) {
    const h = HATCH[kind];
    m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { uColor: { value: new THREE.Color(h.color) }, uMode: { value: h.mode }, uGap: { value: h.gap }, uWidth: { value: h.width }, uLine: { value: h.line }, uTint: { value: h.tint }, uRatio: { value: 1 } },
      vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uColor; uniform float uMode, uGap, uWidth, uLine, uTint, uRatio;
        float band(float v){ float d = abs(mod(v, uGap) - uGap * 0.5) * 0.7071; return 1.0 - smoothstep(uWidth * 0.5 - 0.5, uWidth * 0.5 + 0.5, d); }
        void main(){
          vec2 p = gl_FragCoord.xy / uRatio;
          float a = band(p.x - p.y), b = band(p.x + p.y);
          gl_FragColor = vec4(uColor, mix(uTint, uLine, uMode < 0.5 ? a : uMode < 1.5 ? b : max(a, b)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    hatchMats.set(kind, m);
  }
  m.uniforms.uRatio.value = dpr;
  return m;
}
/** Yüzün kendi dolu bölgesi (dış çevre − delikler); çevre kapanmıyorsa null (o zaman yalnız profil taranır). Çok delikli yüzde delikler
 *  hesaba katılmaz (tarama delik ağızlarını da örter — önizleme hızlı kalsın). */
function faceSoup(lines: LineS[]): Poly[] | null {
  if (!lines.length) return null;
  const loops = profileLoops(chainLines(lines)).loops, soup = soupOf(loops.length > 60 ? loops.filter(l => l.depth === 0) : loops);
  return soup.length ? soup : null;
}
const ResultPreview: React.FC<{ ents: Entity[]; faceLines: LineS[]; apply: SketchApply }> = ({ ents, faceLines, apply }) => {
  const dpr = useThree(s => s.viewport.dpr);
  const face = useMemo(() => faceSoup(faceLines), [faceLines]);
  const profile = useMemo(() => profileLoops(ents.map(stripEnt), 0.05, Math.PI / 90).loops, [ents]);
  const body = apply.op === 'body', shaped = body || apply.op === 'shape', pocket = !shaped && !apply.through;
  const geo = useMemo(() => {
    if (!profile.length) return null;
    const P = soupOf(profile), hit = face && !body ? soupAnd(face, P) : P;
    // Cebin derinlik etiketi taranan bölgenin İÇİNDE dursun: en büyük dışbükey parçanın ortası (döngünün ortası bir adaya düşebilir).
    let big: Poly | null = null, bigA = 0;
    for (const q of hit) { const a = (q.b[2] - q.b[0]) * (q.b[3] - q.b[1]); if (a > bigA) { bigA = a; big = q; } }
    let x = 0, y = 0;
    if (big) { for (let i = 0; i < big.p.length; i += 2) { x += big.p[i]; y += big.p[i + 1]; } x /= big.p.length / 2; y /= big.p.length / 2; }
    return { hit: soupGeometry(hit), rest: shaped && !body && face ? soupGeometry(soupMinus(face, P)) : null, at: big ? { x, y } : null };
  }, [profile, face, shaped, body]);
  useEffect(() => () => { geo?.hit?.dispose(); geo?.rest?.dispose(); }, [geo]);
  const tagAt = pocket ? geo?.at ?? null : null;
  if (!geo) return null;
  return (
    <group position={[0, 0, LIFT / 2]}>
      {geo.rest && <mesh geometry={geo.rest} material={hatchMaterial('rest', dpr)} renderOrder={11} />}
      {geo.hit && <mesh geometry={geo.hit} material={hatchMaterial(shaped ? 'stay' : pocket ? 'pocket' : 'gone', dpr)} renderOrder={12} />}
      {tagAt && (
        <Html position={[tagAt.x, tagAt.y, 0]} center zIndexRange={[40, 0]} style={{ pointerEvents: 'none' }}>
          {/* biraz aşağıda: dairenin merkez tutamağını örtmesin */}
          <span data-sketch-pocket style={{ ...TAG, display: 'block', transform: 'translateY(17px)', color: '#92400e', background: 'rgba(255,251,235,0.96)', boxShadow: '0 0 0 1px rgba(180,83,9,0.45)' }}>↧ {fmt(apply.depth, 1)} mm</span>
        </Html>
      )}
    </group>
  );
};
/** Çizimden doğacak gövdenin teli: profilin öteki ucu + köşe dikmeleri (görünüm çevrilince yükseklik / derinlik okunur). */
const BodyGhost: React.FC<{ ents: Entity[]; depth: number }> = ({ ents, depth }) => {
  const pts = useMemo(() => profileLoops(ents.map(stripEnt)).loops.flatMap(l => {
    const out: [number, number, number][] = [], n = l.pts.length;
    l.pts.forEach((p, i) => { const q = l.pts[(i + 1) % n]; out.push([p.x, p.y, depth], [q.x, q.y, depth]); });
    [l.start, ...l.segs.map(g => g.to)].slice(0, 40).forEach(p => out.push([p.x, p.y, 0], [p.x, p.y, depth]));
    return out;
  }), [ents, depth]);
  return pts.length ? <Line points={pts} segments color={COL.result} lineWidth={1.3} transparent opacity={0.55} depthTest={false} depthWrite={false} renderOrder={17} /> : null;
};
/** Düzlem orijininde X/Y ekseni işareti (ekranda sabit boy). */
const UcsIcon: React.FC<{ matrix: THREE.Matrix4 }> = ({ matrix }) => {
  const ref = useRef<THREE.Group>(null);
  const { camera, size } = useThree();
  const xf = useMemo(() => xfOf(matrix), [matrix]);
  useFrame(() => { if (ref.current) ref.current.scale.setScalar(worldPerPixel(camera, size.height, xf.position) * 46); });
  const label: React.CSSProperties = { fontFamily: MONO_FONT, fontSize: 10, fontWeight: 700, pointerEvents: 'none', userSelect: 'none' };
  return (
    <group position={xf.position} quaternion={xf.quaternion}>
      <group ref={ref} position={[0, 0, LIFT]}>
        {/* transparent: saydam kuyrukta çizilsin ki renderOrder nesne çizgilerinin üstüne çıkarsın */}
        <Line points={[[0, 0, 0], [1, 0, 0]]} color={COL.axisX} lineWidth={2} depthTest={false} depthWrite={false} transparent renderOrder={40} />
        <Line points={[[0, 0, 0], [0, 1, 0]]} color={COL.axisY} lineWidth={2} depthTest={false} depthWrite={false} transparent renderOrder={40} />
        <Html position={[1.22, 0, 0]} center zIndexRange={[20, 0]} style={{ ...label, color: COL.axisX }}>X</Html>
        <Html position={[0, 1.22, 0]} center zIndexRange={[20, 0]} style={{ ...label, color: COL.axisY }}>Y</Html>
      </group>
    </group>
  );
};
/** Nesne yakalama işareti — standart CAD şekilleri, Icons.ts › GRID_20. */
export const SnapGlyph: React.FC<{ kind: SnapKind; size?: number; color?: string }> = ({ kind, size = 20, color = COL.hi }) => (
  <Icon name={`snap-${kind}` as IconName} size={size} color={color} stroke={(1.9 * size) / 20} />
);
export const TIP_BOX: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '3px 6px', borderRadius: 6, background: 'rgba(253,252,250,0.96)', border: '1px solid rgba(60,50,40,0.18)',
  boxShadow: '0 4px 14px -4px rgba(40,30,20,0.28)', fontFamily: UI_FONT, fontSize: 11, color: '#44403c', whiteSpace: 'nowrap', userSelect: 'none',
};
export const tipField = (active: boolean, locked: boolean): React.CSSProperties => ({
  minWidth: 46, padding: '1px 5px', borderRadius: 4, fontFamily: MONO_FONT, fontSize: 11, fontWeight: 600, textAlign: 'right',
  background: active ? '#fff7ed' : '#f4f2ee', color: locked ? '#c2410c' : '#1c1917', boxShadow: active ? 'inset 0 0 0 1px rgba(234,88,12,0.55)' : 'inset 0 0 0 1px rgba(60,50,40,0.12)',
});
/** İmleç yanında dinamik giriş: istem + (taban nokta varsa) uzunluk / açı alanları; yazılan değer etkin alanda görünür. */
const DynTip: React.FC = () => {
  const cmd = useDraft(s => s.cmd), cursor = useDraft(s => s.cursor), dyn = useDraft(s => s.dyn), typed = useDraft(s => s.typed);
  if (!cmd || !cursor) return null;
  const text = cmd.prompt.replace(/^.*? {2}/, ''), base = cursor.base;
  const polarFields = !!base && !cmd.num && cmd.kind === 'point';
  const len = base ? dist(base, cursor.p) : 0, ang = base ? ((deg(Math.atan2(cursor.p.y - base.y, cursor.p.x - base.x)) % 360) + 360) % 360 : 0;
  return (
    <div style={TIP_BOX} className="yago-tip" onClick={openKeys}>
      <span style={{ color: '#706b65' }}>{text}{cmd.def ? ` <${cmd.def}>` : ''}</span>
      {polarFields ? (
        <>
          <span style={tipField(dyn.field === 'len', dyn.len !== null)}>{dyn.field === 'len' && typed ? typed : fmt(dyn.len ?? len, 2)}</span>
          <span style={tipField(dyn.field === 'ang', dyn.ang !== null)}>{dyn.field === 'ang' && typed ? typed : `${fmt(dyn.ang ?? ang, 1)}°`}</span>
        </>
      ) : typed ? <span style={tipField(true, false)}>{typed}</span>
        : base && cmd.num ? <span style={tipField(false, false)}>{fmt(len, 2)}</span>
          : cmd.kind === 'point' ? <span style={{ fontFamily: MONO_FONT, color: '#1c1917' }}>{fmt(cursor.p.x, 1)}, {fmt(cursor.p.y, 1)}</span> : null}
    </div>
  );
};
// ── YÜZ OTURUMU: aday → onay → izolasyon; çizim adımı yaz / düzenle / sil ──
/* Çizim adımı hedefin `parameters.sketchFeatures` listesine yazılır; katıya Geometry.applySketchFeatures uygular.
   Düzenleme: adımın nesneleri geçici düzleme yüklenir, adım bastırılır, kaydedince geri yazılır. */
export type CamPose = { pos: THREE.Vector3; target: THREE.Vector3; up: THREE.Vector3; zoom: number; ortho: boolean };
const sceneApi: {
  fly: ((center: THREE.Vector3, normal: THREE.Vector3, up: THREE.Vector3, extent: number) => void) | null;
  pose: (() => CamPose | null) | null; restore: ((p: CamPose) => void) | null; /** ekranda görünen boy (flyTo'nun `extent` biriminde) */ seen: (() => number) | null;
} = { fly: null, pose: null, restore: null, seen: null };
let savedPose: CamPose | null = null;      // yüze geçmeden önceki kamera — yüzden çıkınca geri gelir
let applyBeforeEdit: SketchApply | null = null;   // adım düzenlenirken panel o adımın ayarlarını gösterir; bitince öncekiler döner
const keepPose = () => { if (!savedPose) savedPose = sceneApi.pose?.() ?? null; };
/** Yüzden çıkış: zemin düzlemi, izolasyon kalkar, kamera yüze geçmeden önceki yerine döner. */
function leaveFace() {
  activatePlane('ground'); setIsolate(null);
  if (savedPose) { sceneApi.restore?.(savedPose); savedPose = null; }
}
let pickOnly: string | null = null;        // yüz seçimi yalnız bu şekilde (panel satırındaki Sketch aracı)
let prePick = false;                       // Sketch aracı paneli seçim için tek başına karşıya aldı (onaylanmazsa geri alınır)
let candidate: FacePick | null = null;     // onay bekleyen aday (depoda yalnız etiketi durur)
// TIKLANAN YERİN ALTINDAKİ YÜZLER: resimleri dolabın yanındaki şeritte (ModuleTools.PanelPickStrip — Panel kipindeki "arkadaki parça" şeridinin
// aynısı). Aynı yere tıklamaya devam etmek ya da bir resme tıklamak adayı değiştirir; seçili resme tık / sağ tık / Enter onaylar.
let pickList: FacePick[] = [];
let pickSpot: { x: number; y: number; idx: number; keys: string } | null = null;
const candLabel = (list: FacePick[], i: number) => (list.length > 1 ? `${list[i].label} (${i + 1}/${list.length})` : list[i].label);
/** Adayları şeride verir ve `at`inciyi vurgular. Boş liste: şerit kapanır (vurgulu aday yerinde kalır). */
function showCandidates(list: FacePick[], at: number) {
  pickList = list; facePickGeo.clear();
  if (!list.length) { useAppStore.getState().setFacePick(null); return; }
  for (const c of list) facePickGeo.set(c.key, { face: c.highlight, matrix: c.hostM, cube: c.cube });
  candidate = list[at]; setPlaneCandidate({ label: candLabel(list, at) });
  useAppStore.getState().setFacePick({ shapeId: list.find(c => c.kind === 'panel' || c.kind === 'body')?.bodyId ?? '@none', ids: list.map(c => c.key), names: list.map(c => c.label), at, p: arr3(list[0].at) });
}
const clearCandidates = () => { pickSpot = null; if (pickList.length || useAppStore.getState().facePick) showCandidates([], 0); };
/** Şeritte başka resme tıklandı → o yüz aday olur (aynı yere tıklamaya devam edilirse sıra oradan sürer). Sahne katmanı depoya bununla abone olur. */
function followStripPick(st: { facePick: { ids: string[]; at: number } | null }, prev: { facePick: unknown }) {
  const k = st.facePick, c = k && k !== prev.facePick ? pickList[k.at] : undefined;
  if (!k || !c || c === candidate || c.key !== k.ids[k.at]) return;
  candidate = c;
  if (pickSpot) pickSpot.idx = k.at;
  setPlaneCandidate({ label: candLabel(pickList, k.at) });
}
const arr3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];
export const sketchFeaturesOf = (s: Shape | undefined | null): SketchFeature[] => (s?.parameters?.sketchFeatures as SketchFeature[] | undefined) ?? [];
/** Etkin yüz düzleminin hedefi (panel / gövde). */
function faceTarget(): { plane: DraftPlane; shape: Shape; kind: 'panel' | 'body'; bodyId: string } | null {
  const st = useDraft.getState(), plane = st.planes.find(p => p.id === st.activePlane);
  const shape = plane?.kind === 'face' ? shapeById(plane.shapeId) : undefined;
  return plane && shape ? { plane, shape, kind: isPanel(shape) ? 'panel' : 'body', bodyId: bodyIdOf(shape) } : null;
}
/** Etkin düzlem bir duvar / kolon / kiriş yüzüyse o nesne. */
function spaceTarget(): { plane: DraftPlane; host: SpaceHost } | null {
  const st = useDraft.getState(), plane = st.planes.find(p => p.id === st.activePlane), host = spaceHost(plane?.spaceId);
  return plane && host ? { plane, host } : null;
}
/** Etkin düzlem serbestse (zemin / bakılan cephe) o düzlem. */
function freeTarget(): DraftPlane | null {
  const st = useDraft.getState(), plane = st.planes.find(p => p.id === st.activePlane);
  return plane?.free && !plane.frame ? plane : null;   // çerçeveli düzlem (kapak formu atölyesi) sahibinindir: küp kurulmaz
}
/** Çizim sürerken sahnenin gerisi — modül düzenlemesindeki Focus / Isolate düğmelerinin çizimdeki karşılığı (Scene.FocusControl, F9 / Shift+F9). */
export function setSketchAround(mode: 'full' | 'focus' | 'solo') {
  const t = faceTarget();
  setIsolate(t && mode === 'solo' ? { targetId: t.shape.id, bodyId: t.bodyId, kind: t.kind } : null);
  setAround(mode);
}
/** Çizim geçişi (Scene.MainPass): sahnenin gerisi flu / gizli mi, hangi modül keskin kalır, odak noktası nerede. Çizim yoksa null. */
export function sketchScene(): { blur: boolean; solo: boolean; own: Set<string>; at: THREE.Vector3; host: string | null } | null {
  const d = useDraft.getState();
  if (d.activePlane === GROUND_PLANE.id || useAppStore.getState().drawerEdit) return null;
  const t = faceTarget(), pl = d.planes.find(p => p.id === d.activePlane);
  if (pl?.frame) return null;   // çerçeveli düzlem (kapak formu atölyesi): sahne zaten atölyenin
  return { blur: d.around === 'focus', solo: d.around === 'solo', own: t ? moduleIds(t.bodyId) : new Set(), host: d.session?.walls ? '@walls' : d.session?.top ? d.session.targetId : pl?.spaceId ?? null,
    at: pl ? new THREE.Vector3().setFromMatrixPosition(planeMatrix(pl, useAppStore.getState().shapes)) : new THREE.Vector3() };
}
/** Onaylanmadan biten Sketch aracı seçimi: ön izolasyon kalkar, kamera eski yerine döner (`stay`: yüz kipinde kalınacak — kamera dönmez). */
function dropPrePick(stay = false) {
  if (!prePick) return;
  prePick = false; pickOnly = null; candidate = null;
  setIsolate(null);
  if (!stay && savedPose) { sceneApi.restore?.(savedPose); savedPose = null; }
}
/** Yüz seçimini başlatır. `onlyShapeId` (panel satırındaki Sketch): panel tek başına gösterilir, ana yüzü aday olarak vurgulanır. */
export function beginFacePick(onlyShapeId: string | null = null) {
  if (useDraft.getState().session) return;   // düzenleme oturumu sürerken yüz değiştirilmez
  dropPrePick(true); clearCandidates();
  pickOnly = onlyShapeId; candidate = null;
  setIsolate(null); setPanelOpen(true); setPlanePick(true);
  (document.activeElement as HTMLElement | null)?.blur?.();   // odak düğmede kalırsa Enter onay yerine düğmeyi yeniden tetikler
  const only = onlyShapeId ? shapeById(onlyShapeId) : undefined;
  const c = only ? mainFacePick(only, useAppStore.getState().shapes, sceneApi.pose?.()?.pos ?? null) : null;
  if (!c) return;
  candidate = c; setPlaneCandidate({ label: c.label });
  keepPose(); prePick = true;
  setIsolate({ targetId: c.shapeId, bodyId: c.bodyId, kind: c.kind === 'panel' ? 'panel' : 'body' });
  sceneApi.fly?.(c.center, c.normal, c.up, c.extent);
}
function cancelFacePick(stay = false) { dropPrePick(stay); pickOnly = null; candidate = null; setPlanePick(false); }
/** Etkin yüzün hedefindeki, O YÜZE yazılmış çizim adımları (aynı dışa normal + aynı derinlik). */
async function faceSteps(): Promise<SketchFeature[]> {
  const sp = spaceTarget();
  if (sp) {
    const ses = useDraft.getState().session, cur = ses ? sp.host.feats.find(f => f.id === ses.featureId) : undefined, r = cur ?? frameOfMesh(sp.host.whole, sp.plane);
    return r ? sp.host.feats.filter(f => toVector3(f.n).dot(toVector3(r.n)) > 0.999 && Math.abs((f.inset || 0) - (r.inset || 0)) < 0.5) : [];
  }
  const ft = faceTarget();
  if (!ft) return [];
  const st = useDraft.getState(), feats = sketchFeaturesOf(ft.shape);
  if (!feats.length) return [];
  // Düzenleme oturumunun düzlemi adımın kendi çerçevesidir → aynı yüzün adımları o adımın yönüyle süzülür.
  const cur = st.session ? feats.find(f => f.id === st.session!.featureId) : undefined;
  const ref = cur ? { n: cur.n, inset: cur.inset } : await frameOfPlane(ft.shape, ft.plane).catch(() => null);
  if (!ref) return [];
  return feats.filter(f => toVector3(f.n).dot(toVector3(ref.n)) > 0.999 && Math.abs((f.inset || 0) - (ref.inset || 0)) < 0.5);
}
/** Vurgulanan adayı çizim düzlemi yapar (kamera karşıdan, hedef dışı paneller gizli). Yüzde adım varsa sonuncusu düzenlemeye açılır;
 *  bekleyen serbest çizim varsa dokunulmaz. */
function confirmFacePick() {
  const c = candidate;
  if (!c) return;
  candidate = null; pickOnly = null; prePick = false;
  clearCandidates();
  keepPose();
  // Çizilen yerin dışında kalan seçili modülün konturu çizimin üstünde durmasın.
  const app = useAppStore.getState();
  if (app.selectedShapeId && !app.focusId && (c.kind === 'space' || !moduleIds(c.bodyId).has(app.selectedShapeId))) app.selectShape(null);
  if (c.walls) { editWalls(c); return; }
  if (c.top) { editTopOutline(c.top); return; }
  const planeId = activatePlane(c.plane);
  // Panel / gövde yüzü tek başına açılır (eskisi gibi); duvarda ve serbest düzlemde sahne yerinde kalır — öteki nesnelerin noktaları yakalanır.
  if (c.kind === 'panel' || c.kind === 'body') { setIsolate({ targetId: c.shapeId, bodyId: c.bodyId, kind: c.kind }); setAround('solo'); if (useDraft.getState().apply.op === 'body') setApply({ op: 'cut' }); }
  else { setIsolate(null); setAround('full'); }
  sceneApi.fly?.(c.center, c.normal, c.up, c.extent);
  void (async () => {
    const st = useDraft.getState();
    if (st.session || st.entities.some(e => e.plane === planeId && !e.ref)) return;
    const on = await faceSteps();
    const now = useDraft.getState();
    if (!on.length || now.session || now.activePlane !== planeId || now.planePick || commandActive()) return;   // araç başladıysa yeni çizimdir
    await (c.kind === 'space' ? editSpaceSketch : editSketch)(c.shapeId, on[on.length - 1].id);
  })();
}
setPlaneConfirm(confirmFacePick);
// Yer seçilmeden çizim aracına basıldı: vurgulu yüz varsa ona, yoksa referanssız (serbest) çizilir — araç hemen başlar.
setPlaneNeeded(draw => {
  if (formShopOpen()) return;   // kapak formu atölyesi: çizim yalnız atölyenin açtığı düzlemde (gizli sahnede yüz seçilmez, serbest çizim başlamaz)
  if (draw && candidate) confirmFacePick();
  else if (draw && roomOpen()) beginFree();
  else if (!useDraft.getState().planePick) beginFacePick();
});
function toggleIsolate() {
  setSketchAround(useDraft.getState().around === 'solo' ? 'full' : 'solo');
}
/** REFERANSSIZ çizime başlar ("Free" düğmesi · boş yere tık · yer seçmeden çizim aracı); sonucu yalnız referans küptür (MakeBody). `planeId`:
 *  yarım kalmış çizimin düzlemi. */
function beginFree(planeId?: string) {
  if (useDraft.getState().session || !roomOpen()) return;
  dropPrePick(true); clearCandidates(); candidate = null; pickOnly = null;
  const pose = sceneApi.pose?.() ?? null, pl = useDraft.getState().planes.find(p => p.id === planeId) ?? freePlane(), app = useAppStore.getState();
  keepPose();
  if (app.selectedShapeId && !app.focusId) app.selectShape(null);
  const id = activatePlane(pl), st = useDraft.getState();
  setIsolate(null); setAround('full'); setPanelOpen(true);
  // Kamera: yarım çizim varsa ona, yoksa zaten bakılan yere; görünen alan yaklaşık korunur (sahnedekiler gözden kaybolmasın).
  const n = toVector3(pl.n), up = toVector3(pl.v), u = toVector3(pl.u), box = new THREE.Box2(), sight = pose && new THREE.Ray(pose.pos, pose.target.clone().sub(pose.pos).normalize());
  for (const e of st.entities) if (e.plane === id) for (const q of tessellate(e)) box.expandByPoint(new THREE.Vector2(q.x, q.y));
  let at = sight?.intersectPlane(new THREE.Plane(n, 0), new THREE.Vector3()) ?? null, extent = Math.min(8000, Math.max(2600, sceneApi.seen?.() ?? 0));
  if (!at || at.length() > 60000) at = pl.free === 'ground' ? new THREE.Vector3() : new THREE.Vector3(0, 1200, 0);
  if (!box.isEmpty()) { const c = box.getCenter(new THREE.Vector2()), s = box.getSize(new THREE.Vector2()); at = u.multiplyScalar(c.x).addScaledVector(up, c.y); extent = Math.max(1200, s.x, s.y); }
  sceneApi.fly?.(at, n, up, extent);
}
/** Zemine dön: oturum varsa kaydedilmeden kapanır, izolasyon kalkar, kamera eski yerine döner. */
export async function exitFace() {
  cancelFacePick();
  if (useDraft.getState().session) await finishSketchEdit(false); else leaveFace();
}
// İzolasyon — tek kural: yalnız yüz seçimi / yüz düzlemi / adım oturumu sürerken; hiçbiri yoksa hangi yoldan çıkılırsa çıkılsın kalkar
// ve kamera geri döner. Drawing paneli kapanınca yüzden çıkılır; açılınca (yüz yoksa) doğrudan yüz seçimi başlar.
useDraft.subscribe((st, prev) => {
  // `ground` düzlemi "çizim yok" demektir (serbest zemin çizimi kendi düzleminde durur): önceki sürümden / geri almadan kalan nesne atılır.
  if (st.entities !== prev.entities && st.entities.some(e => e.plane === GROUND_PLANE.id)) takeEntities(GROUND_PLANE.id);
  if (st.session?.walls && st.session === prev.session && st.entities !== prev.entities && !planRaf) planRaf = requestAnimationFrame(syncWalls);
  if (st.session?.top && st.session === prev.session && st.entities !== prev.entities && !planRaf) planRaf = requestAnimationFrame(syncTop);
  if (!prev.panelOpen && st.panelOpen) queueMicrotask(() => {
    const now = useDraft.getState();   // Sketch aracı (beginFacePick) paneli kendisi açar → seçim zaten sürüyorsa dokunulmaz
    if (now.panelOpen && !now.planePick && !now.session && now.activePlane === GROUND_PLANE.id) beginFacePick();
  });
  if (st.isolate && !st.planePick && !st.session && st.activePlane === GROUND_PLANE.id) {
    setIsolate(null);
    if (savedPose) { const p = savedPose; savedPose = null; sceneApi.restore?.(p); }
  }
  if (prev.panelOpen && !st.panelOpen && (st.activePlane !== GROUND_PLANE.id || st.planePick || st.session)) void exitFace();
  // Oturum düzleminden çıkıldıysa oturum da kapanır (yoksa izolasyon ve bastırılmış adım asılı kalırdı).
  else if (st.session && st.session === prev.session && prev.activePlane === st.session.planeId && st.activePlane !== st.session.planeId) void finishSketchEdit(false);
});
/** Hedefin çizim adımları UYGULANMAMIŞ mesh'i (yüz çerçevesinin okunduğu): panelde ayak izi mesh'i, gövdede adımsız katı. */
const uncutCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();   // gövde mesh'i → adımsız mesh'i (gövde yeniden kurulunca düşer)
async function uncutMeshOf(target: Shape): Promise<THREE.BufferGeometry> {
  if (isPanel(target)) return sketchFrameGeometry(target) ?? target.geometry;
  if (!sketchFeaturesOf(target).length) return target.geometry;
  const hit = uncutCache.get(target.geometry);
  if (hit) return hit;
  const g = (await rebuildBodySolid({ parameters: target.parameters }, undefined, false)).geometry;
  uncutCache.set(target.geometry, g);
  return g;
}
/** Düzlemin yüz çerçevesi: yüz ölçüsü, adımda saklanacak (dönüş öncesi) yönler + inset, ve düzlem → çerçeve ötelemesi (dx, dy). */
async function frameOfPlane(target: Shape, plane: Pick<DraftPlane, 'origin' | 'u' | 'n'>):
  Promise<{ fr: SketchFrame; n: V3; u: V3; inset: number; dx: number; dy: number } | null> {
  return frameOfMesh(await uncutMeshOf(target), plane, stepRotationOf(target));
}
function frameOfMesh(mesh: THREE.BufferGeometry, plane: Pick<DraftPlane, 'origin' | 'u' | 'n'>, q = new THREE.Quaternion()):
  { fr: SketchFrame; n: V3; u: V3; inset: number; dx: number; dy: number } | null {
  const qi = q.clone().invert();
  // Yüz yönleri dönüş ÖNCESİ saklanır → panele sonradan eklenen / yeniden çözülen dönüş çizimi birlikte taşır.
  const n = arr3(toVector3(plane.n).applyQuaternion(qi)), u = arr3(toVector3(plane.u).applyQuaternion(qi));
  const f0 = sketchFrameOf(mesh, n, u, 0, q);
  if (!f0) return null;
  const depthIn = f0.o.clone().sub(toVector3(plane.origin)).dot(f0.n), inset = depthIn > 0.05 ? depthIn : 0;
  const fr = sketchFrameOf(mesh, n, u, inset, q)!;
  const d = toVector3(plane.origin).sub(fr.o);
  return { fr, n, u, inset, dx: d.dot(fr.u), dy: d.dot(fr.v) };
}
/** Hedefin formül değişkenleri: gövde ölçüleri + gövdenin özel parametreleri (panelde üst gövdeninkiler). */
const varsOfTarget = (target: Shape): Record<string, number> => sketchVarsOf(shapeById(bodyIdOf(target))?.parameters);
let faceTick = 0;
/** Etkin yüzün çerçevesini depoya yazar (Parametric kip: bağ değerleri, formül değişkenleri, önizleme bunu okur). Yüz yoksa temizler. */
async function syncFace() {
  const tick = ++faceTick, ft = faceTarget(), sp = ft ? null : spaceTarget(), fp = ft || sp ? null : freeTarget();
  // Çerçeveli düzlem: yüz ölçüsü ve değişkenler düzlemin kendisinde (sahibi günceller — Draft.setPlaneFrame).
  const framed = ft || sp || fp ? undefined : useDraft.getState().planes.find(p => p.id === useDraft.getState().activePlane && !!p.frame);
  if (framed?.frame) {
    const next: DraftFace = { planeId: framed.id, dx: 0, dy: 0, w: framed.frame.w, h: framed.frame.h, vars: framed.frame.vars };
    if (JSON.stringify(next) !== JSON.stringify(useDraft.getState().face)) { setFace(next); resolveDims(); }
    return;
  }
  if (!ft && !sp && !fp) { if (useDraft.getState().face) setFace(null); return; }
  // Serbest düzlemde bağlanacak kenar yoktur: çerçeve boştur, kenar ölçüleri ve noktalar yine çalışır.
  if (fp) { if (useDraft.getState().face?.planeId !== fp.id) { setFace({ planeId: fp.id, dx: 0, dy: 0, w: 0, h: 0, vars: {}, free: true }); resolveDims(); } return; }
  const r = ft ? await frameOfPlane(ft.shape, ft.plane).catch(() => null) : frameOfMesh(sp!.host.whole, sp!.plane);
  if (tick !== faceTick) return;
  const r6 = (x: number) => Math.round(x * 1e6) / 1e6 || 0;   // kayan nokta gürültüsü depoyu boşuna yenilemesin
  const next: DraftFace | null = r ? (() => {
    const w = r6(r.fr.w), h = r6(r.fr.h);
    return { planeId: (ft ?? sp)!.plane.id, dx: r6(r.dx), dy: r6(r.dy), w, h, vars: ft ? varsOfTarget(ft.shape) : sp!.host.vars };
  })() : null;
  if (JSON.stringify(next) === JSON.stringify(useDraft.getState().face)) return;
  setFace(next);
  resolveDims();   // parametre değeri değiştiyse açık çizimdeki ölçülü kenarlar yeni değeri alır
}
const CROSS_MSG = 'The outline crosses itself with these dimensions — change one before applying.';
/** Bağsız nokta en yakın kenarına bağlanır (tam ortadaysa ortaya). */
const AUTO_BIND: [BindDefault, BindDefault] = ['A', 'A'];
/** Çizimden adımın geometri alanları: her kontrol noktası kendi bağıyla (+ yarıçap formülü, kenar ölçüleri, sabit nokta). */
export function sketchPayload(ents: Entity[], w: number, h: number, dx: number, dy: number, vars: Record<string, number>):
  Pick<SketchFeature, 'anchor' | 'stretch' | 'baseSize' | 'shapes' | 'mode' | 'pts' | 'radii' | 'dims' | 'pin' | 'angs'> {
  const v = vars, shapes = ents.map(e => moveShape(stripEnt(e), { x: dx, y: dy }));
  const radii = ents.map(e => { if (e.t !== 'circle' || !e.re) return null; const r = evalExpr(e.re, v); return r !== null && Math.abs(r - e.r) < 0.02 ? e.re : null; });
  // Kenar ölçüleri (çözülebilen ifadeler) + sabit nokta: üretimde nokta bağlarından sonra uygulanır.
  const dims = ents.map(e => { const d = segsOf(e).map((_, k) => { const x = e.sd?.[k]; return x && evalExpr(x, v) !== null ? x : null; }); return d.some(Boolean) ? d : null; });
  const pinI = ents.findIndex(e => e.fx !== undefined && e.fx < ctrlPoints(e).length);
  const angs = ents.map(e => (dims.some(Boolean) && e.sa?.some(x => x != null) ? segsOf(e).map((_, k) => e.sa?.[k] ?? null) : null));
  return {
    anchor: [0, 0], stretch: [false, false], baseSize: [w, h], shapes, mode: 'points',
    pts: shapes.map((sh, i) => bindsOf(sh, ents[i].pb, w, h, AUTO_BIND, vars)), ...(radii.some(Boolean) ? { radii } : {}),
    ...(dims.some(Boolean) ? { dims } : {}), ...(pinI >= 0 ? { pin: [pinI, ents[pinI].fx!] as [number, number] } : {}),
    ...(angs.some(Boolean) ? { angs } : {}),
  };
}
/** Referans çizgiler adımla birlikte saklanır (katıyı etkilemez); kendi en yakın kenarlarına bağlanırlar. */
export function guidePayload(ents: Entity[], w: number, h: number, dx: number, dy: number, vars: Record<string, number>): Pick<SketchFeature, 'guides' | 'gpts'> {
  const g = ents.filter(e => e.cl).map(e => moveShape(stripEnt(e), { x: dx, y: dy }));
  return g.length ? { guides: g, gpts: g.map(x => bindsOf(x, undefined, w, h, AUTO_BIND, vars)) } : { guides: undefined, gpts: undefined };
}
export function loadGuides(f: SketchFeature, w: number, h: number, planeId: string, vars: Record<string, number>) {
  if (!f.guides?.length) return;
  let g = f.guides;
  try { if (f.gpts) g = resolveParam(f.guides, f.gpts, undefined, w, h, vars); } catch { /* saklı hâliyle */ }
  loadEntities(g, planeId, undefined, undefined, undefined, undefined, undefined, true);
}
/** Uygulanan nesneleri düzlemden alır; çizimden başka nesne kalmadıysa referans çizgiler de gider (adımda saklandılar). */
function takeApplied(planeId: string, use: Entity[]) {
  const ids = new Set(use.map(e => e.id)), on = useDraft.getState().entities.filter(e => e.plane === planeId && !e.ref);
  takeEntities(planeId, on.every(e => e.cl || ids.has(e.id)) ? on.map(e => e.id) : [...ids]);
  setRefLine(false);
}
const stepRotationOf = (target: Shape) => (isPanel(target) ? panelStepRotation(target) : new THREE.Quaternion());
/** Gövde şekle uyar: tam dış yüze çizilen Shape profili kutudan taşıyor / küçük kalıyorsa gövdenin o iki ölçüsü profilin dış kutusu olur,
 *  gövde ötelenir (şekil dünyada yerinde kalır). 0,01 mm dışa yuvarlanır (yay tepesinde ince düz yüz doğmasın).
 *  Formüle bağlı nokta varsa yapılmaz (formüller kutudan ölçülür). Döner: (yeni) çerçeve + öteleme; gövde uyarlanamıyorsa null.
 *  Profil kutuya zaten oturuyorsa çerçeve aynen döner — ölçülü profilde adım `fit` işaretlenir (Geometry.fitDrivenBody). */
function fitBodyToProfile(target: Shape, fr: SketchFrame, ents: Entity[], dx: number, dy: number): { w: number; h: number; dx: number; dy: number } | null {
  if (isPanel(target)) return null;
  if (ents.some(e => (e.t === 'circle' && !!e.re) || e.pb?.some(b => b?.x?.k === 'F' || b?.y?.k === 'F'))) return null;
  const P = target.parameters as { width?: number; height?: number; depth?: number };
  const dims = [Number(P.width), Number(P.height), Number(P.depth)];
  if (dims.some(d => !Number.isFinite(d))) return null;
  const axisOf = (v: THREE.Vector3) => { const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)], i = a.indexOf(Math.max(...a)); return a[i] > 0.9999 ? { i, s: Math.sign(v.getComponent(i)) } : null; };
  const U = axisOf(fr.u), V = axisOf(fr.v);
  if (!U || !V || U.i === V.i) return null;
  if (Math.abs(fr.w - dims[U.i]) > 0.05 || Math.abs(fr.h - dims[V.i]) > 0.05) return null;   // gövdenin tam dış yüzü değil (basamak / iç yüz)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of ents) for (const p of tessellate(e, Math.PI / 720)) { x0 = Math.min(x0, p.x + dx); y0 = Math.min(y0, p.y + dy); x1 = Math.max(x1, p.x + dx); y1 = Math.max(y1, p.y + dy); }
  if (!(x1 - x0 > 1) || !(y1 - y0 > 1)) return null;
  const lo = (v: number) => Math.floor(v * 100 + 1e-6) / 100, up = (v: number) => Math.ceil(v * 100 - 1e-6) / 100;
  const ox = lo(x0), oy = lo(y0), w = up(x1 - ox), h = up(y1 - oy);
  if (Math.abs(ox) < 0.011 && Math.abs(oy) < 0.011 && Math.abs(w - fr.w) < 0.011 && Math.abs(h - fr.h) < 0.011) return { w: fr.w, h: fr.h, dx, dy };
  // Çerçevenin 0 noktası yüzün (u, v) en küçük köşesidir; u / v gövde ekseninin tersine bakıyorsa kutu öbür uçtan ölçülür.
  const shift = new THREE.Vector3();
  shift.setComponent(U.i, U.s > 0 ? ox : fr.w - (ox + w));
  shift.setComponent(V.i, shift.getComponent(V.i) + (V.s > 0 ? oy : fr.h - (oy + h)));
  const size = [...dims]; size[U.i] = w; size[V.i] = h;
  const pos = arr3(shift.clone().applyMatrix4(hostMatrix(target, useAppStore.getState().shapes)));
  // Gövde + kendi panelleri taşınır (updateShape grubun öbür üyelerini de ötelerdi — şekil yerinde kaldığı için onlar oynamamalı).
  useAppStore.setState(st => ({
    shapes: st.shapes.map(x => (x.id === target.id ? { ...x, position: pos, parameters: { ...x.parameters, width: size[0], height: size[1], depth: size[2] } }
      : x.type === 'panel' && x.parameters?.parentShapeId === target.id ? { ...x, position: [...pos] as V3 } : x)),
  }));
  // Gövdenin çizim düzlemleri gövde-yereldir: gövde ötelenince dünyada yerlerinde kalsınlar (yüzde bekleyen öbür çizimler kaymasın).
  useDraft.setState(st => ({
    planes: st.planes.map(pl => (pl.kind === 'face' && pl.shapeId === target.id ? { ...pl, origin: arr3(toVector3(pl.origin).sub(shift)) } : pl)),
  }));
  return { w, h, dx: dx - ox, dy: dy - oy };
}
/** Ölçülü profil gövdeyi sürüyorsa adım yazıldıktan sonra gövde + adım durulur: profil W / H / D kullanıyorsa ve gövde uyarlanırken o ölçü
 *  değiştiyse profil yeni değerle yeniden çözülür (Parameters'tan değer değişince çalışan yolun aynısı). */
function settleDrivenBody(id: string) {
  const s = shapeById(id);
  if (!s || isPanel(s)) return;
  const d = fitDrivenBody(s.parameters);
  if (!d?.changed) return;
  const dims = [Number(s.parameters.width), Number(s.parameters.height), Number(s.parameters.depth)];
  dims[d.axes[0]] = d.size[0]; dims[d.axes[1]] = d.size[1];
  useAppStore.getState().updateShape(id, { parameters: { ...s.parameters, width: dims[0], height: dims[1], depth: dims[2], sketchFeatures: d.features } });
  shiftBodyLocal(id, d.shift);
}
/** Hedef katıyı yeniden üretir: panelde motor (yalnız o panel değişti), gövdede katı + panelleri. */
async function rebuildTarget(id: string) {
  const s = shapeById(id);
  if (!s) return;
  const bodyId = bodyIdOf(s);
  if (isPanel(s)) { await requestRebuild(bodyId, { changedPanelId: s.id }); await whenRebuildIdle(bodyId); return; }
  const r = await rebuildBodySolid({ parameters: s.parameters });
  const now = shapeById(id);
  if (!now) return;
  useAppStore.getState().updateShape(id, {
    geometry: r.geometry, replicadShape: r.replicadShape, parameters: { ...now.parameters, sketchErrors: r.sketchErrors },
  });
  if (childPanelsOf(id).length) { await requestRebuild(id); await whenRebuildIdle(id); }
}
const writeFeatures = (targetId: string, next: (old: SketchFeature[]) => SketchFeature[]) => {
  const t = shapeById(targetId);
  if (t) useAppStore.getState().updateShape(targetId, { parameters: { ...t.parameters, sketchFeatures: next(sketchFeaturesOf(t)) } });
};
/** Uygulanacak nesneler: seçilenler KENDİ BAŞINA kapalı profil veriyorsa yalnız onlar, değilse yüzdeki bütün çizim — kenara ölçü vermek için
 *  yapılan seçim (tek kenar) uygulamayı ve sonuç taramasını daraltmaz. Adım düzenlenirken hep bütün çizim. */
function applySet(all: Entity[], selected: (id: string) => boolean, session: boolean): Entity[] {
  const ents = all.some(e => e.cl) ? all.filter(e => !e.cl) : all;   // referans çizgi profile girmez
  const picked = session ? [] : ents.filter(e => selected(e.id));
  return picked.length && picked.length < ents.length && profileLoops(picked).loops.length ? picked : ents;
}
/** Etkin yüzdeki çizimi (seçim kapalı profilse yalnız onu — applySet) adım olarak yazar; oturum açıksa adımı kaydeder. Hata metni döner. */
async function applySketch(): Promise<string | null> {
  if (useDraft.getState().session) return finishSketchEdit(true);
  const dimErr = resolveDims();   // ölçülü kenarlar güncel parametrelerle çözülmüş olmalı; çözülemiyorsa / çevre kendini kesiyorsa adım yazılmaz
  if (dimErr) return dimErr;
  if (useDraft.getState().dimCross) return CROSS_MSG;
  const st = useDraft.getState();
  const ft = faceTarget(), sp = ft ? null : spaceTarget(), fp = ft || sp ? null : freeTarget(), on = (ft ?? sp)?.plane ?? fp;
  if (!on) return 'Pick a face first.';
  const ents = st.entities.filter(e => e.plane === on.id && !e.ref), use = applySet(ents, id => st.selection.includes(id), false);
  if (!profileLoops(use).loops.length) return 'Draw a closed profile first.';
  cancelCommand();
  if (fp || (sp && st.apply.op === 'body')) return makeBodies(on, ents, use);
  if (sp) return applyToSpace(sp.host.id, sp.plane, ents, use);
  if (!ft) return null;
  await whenRebuildIdle(ft.bodyId);
  const target = shapeById(ft.shape.id);
  if (!target) return 'The face no longer exists.';
  const a = st.apply, r = await frameOfPlane(target, ft.plane);
  if (!r) return 'The face could not be resolved.';
  const op = a.op === 'shape' ? 'shape' : 'cut', pocket = op === 'cut' && !a.through, label = op === 'shape' ? 'Shape' : pocket ? 'Pocket' : 'Cut';
  const fit = op === 'shape' && ft.kind === 'body' && r.inset < 0.05 ? fitBodyToProfile(target, r.fr, use, r.dx, r.dy) : null;
  const g = fit ?? { w: r.fr.w, h: r.fr.h, dx: r.dx, dy: r.dy };
  const host = fit ? shapeById(target.id) ?? target : target;   // uyarlamadan sonra güncel ölçüler (formül değişkenleri W / H / D)
  const payload = sketchPayload(use, g.w, g.h, g.dx, g.dy, varsOfTarget(host));
  const feature: SketchFeature = {
    id: genId('sk'), name: `${label} ${sketchFeaturesOf(target).filter(f => f.op === op && (op === 'shape' || (f.depth != null) === pocket)).length + 1}`, timestamp: Date.now(),
    op, depth: op === 'shape' || a.through ? null : Math.max(0.1, a.depth), n: r.n, u: r.u, inset: r.inset,
    ...payload, ...guidePayload(ents, g.w, g.h, g.dx, g.dy, varsOfTarget(host)), ...(fit && payload.dims ? { fit: true } : {}),   // ölçülü profil gövdeyi sürer: parametre değişince gövde profile uyar
  };
  writeFeatures(target.id, old => [...old, feature]);
  takeApplied(ft.plane.id, use);
  if (feature.fit) settleDrivenBody(target.id);
  await rebuildTarget(target.id);
  const err = shapeById(target.id)?.parameters?.sketchErrors?.[feature.id] as string | undefined;
  return err ? `Step added, but it could not be applied: ${err}` : null;
}
// ── ÇİZİMDEN GÖVDE (REFERANS KÜP) ──
/** Ayrı duran dış çevrelerin her biri kendi gövdesi olur; iç çevreler (boşluklar) içinde durdukları çevreyle kalır. */
function bodyGroups(use: Entity[]): Entity[][] {
  const outer = profileLoops(use.map(stripEnt)).loops.filter(l => l.depth === 0);
  if (outer.length < 2) return [use];
  const near = (p: P2, poly: P2[]) => poly.some((a, i) => distToLine(p, { t: 'line', a, b: poly[(i + 1) % poly.length] }) < 0.1);
  const inside = (p: P2, poly: P2[]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };
  // Birbirine giren çevreler tek gövdedir.
  const head = outer.map((_, i) => i), root = (i: number): number => (head[i] === i ? i : root(head[i]));
  outer.forEach((a, i) => outer.forEach((b, j) => { if (j > i && (a.pts.some(p => inside(p, b.pts)) || b.pts.some(p => inside(p, a.pts)))) head[root(j)] = root(i); }));
  const by = new Map<number, Entity[]>();
  for (const e of use) {
    const t = tessellate(e), p = t.length > 1 ? { x: (t[0].x + t[1].x) / 2, y: (t[0].y + t[1].y) / 2 } : t[0], i = p ? outer.findIndex(l => near(p, l.pts) || inside(p, l.pts)) : -1;
    if (i >= 0) by.set(root(i), [...(by.get(root(i)) ?? []), e]);
  }
  return [...by.values()];
}
/** Gövdenin uzanacağı boy ve yön (düzlemin dışa normali boyunca, işaretli): zeminde yukarı · cephede çizimin arkasına · duvarda odaya. */
function bodyDepth(pl: DraftPlane, make = useDraft.getState().make): number {
  const up = pl.free === 'ground' || Math.abs(pl.n[1]) > 0.7, size = Math.max(1, up ? make.h : make.d), away = pl.free === 'view';
  return size * (away !== make.flip ? -1 : 1);
}
/** Çizilen profil(ler)den gövde kurar. Dikdörtgen profil düz küptür; başka biçim, küpün o yüzüne yazılmış parametrik bir Shape adımıdır (sonradan
 *  düzenlenir, ölçülü kenarlar gövdeyi sürer). Eksene hizalı serbest düzlemde gövde döndürülmez; duvar yüzünde önü odaya bakar. */
async function makeBodies(pl: DraftPlane, all: Entity[], use: Entity[]): Promise<string | null> {
  if (!roomOpen()) return 'Finish editing the catalogue module first.';
  const M = planeMatrix(pl, useAppStore.getState().shapes), X = new THREE.Vector3(), Y = new THREE.Vector3(), N = new THREE.Vector3(), O = new THREE.Vector3().setFromMatrixPosition(M);
  M.extractBasis(X, Y, N);
  const clean = (v: THREE.Vector3) => { v.normalize(); for (const k of ['x', 'y', 'z'] as const) if (Math.abs(v[k]) < 1e-6) v[k] = 0; return v; };
  [X, Y, N].forEach(clean);
  const yaw = pl.spaceId && Math.abs(N.y) < 0.7 ? Math.atan2(N.x, N.z) : 0, R = new THREE.Matrix4().makeRotationY(yaw), Ri = R.clone().invert(), D = bodyDepth(pl);
  const up = (v: number) => Math.ceil(v * 100 - 1e-4) / 100, made: string[] = [];
  let bad: string | null = null;
  const groups = bodyGroups(use);
  for (const [gi, ents] of groups.entries()) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const e of ents) for (const p of tessellate(e, Math.PI / 720)) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const ox = x0, oy = y0, w = up(x1 - ox), h = up(y1 - oy);   // yeni gövde: köşe tam çizildiği yerde, ölçü 0,01 mm dışa yuvarlanır
    if (!(w > 1) || !(h > 1)) { bad = 'The profile is too thin to make a cube.'; continue; }
    const box = new THREE.Box3(), z = [Math.min(0, D), Math.max(0, D)];
    for (const a of [ox, ox + w]) for (const b of [oy, oy + h]) for (const c of z) box.expandByPoint(O.clone().addScaledVector(X, a).addScaledVector(Y, b).addScaledVector(N, c).applyMatrix4(Ri));
    const size = box.getSize(new THREE.Vector3()), r2 = (v: number) => Math.round(v * 100) / 100, W = r2(size.x), H = r2(size.y), Dp = r2(size.z);
    const loops = profileLoops(ents.map(stripEnt)).loops, P0 = loops[0]?.pts ?? [], area = Math.abs(P0.reduce((a, p, i) => { const q = P0[(i + 1) % P0.length]; return a + p.x * q.y - p.y * q.x; }, 0)) / 2;
    const plain = loops.length === 1 && Math.abs(area - w * h) < Math.max(0.5, w * h * 1e-5);
    const params: Record<string, unknown> = { width: W, height: H, depth: Dp };
    if (!plain) {
      const vars = sketchVarsOf(params), payload = sketchPayload(ents, w, h, -ox, -oy, vars);
      params.sketchFeatures = [{
        id: genId('sk'), name: 'Shape 1', timestamp: Date.now(), op: 'shape', depth: null, n: arr3(clean(N.clone().applyMatrix4(Ri))), u: arr3(clean(X.clone().applyMatrix4(Ri))), inset: 0,
        ...payload, ...guidePayload(all, w, h, -ox, -oy, vars), ...(payload.dims ? { fit: true } : {}),
      } satisfies SketchFeature];
    }
    const solid = await rebuildBodySolid({ parameters: params }), id = `box-${Date.now()}${gi ? `-${gi}` : ''}`, err = Object.values(solid.sketchErrors ?? {})[0];
    if (err) { bad = err; continue; }
    useAppStore.getState().addShape({
      id, type: 'box', geometry: solid.geometry, replicadShape: solid.replicadShape, position: arr3(box.min.clone().applyMatrix4(R)).map(r2) as V3, rotation: [0, Math.abs(yaw) < 1e-9 ? 0 : yaw, 0], scale: [1, 1, 1],
      color: '#2563eb', parameters: params,
    } as Shape);
    made.push(id);
  }
  if (!made.length) return bad ?? 'Draw a closed profile first.';
  takeApplied(pl.id, use);
  leaveFace();
  useAppStore.getState().selectShape(made[made.length - 1]);
  return bad;
}
// ── DUVAR · KOLON · KİRİŞ ADIMLARI (DraftView) ──
async function applyToSpace(id: string, pl: DraftPlane, all: Entity[], use: Entity[]): Promise<string | null> {
  if (!(await initMeshCut())) return 'The cutting engine could not be loaded — reload the page and try again.';
  const h = spaceHost(id), r = h ? frameOfMesh(h.whole, pl) : null;
  if (!h || !r) return 'The face could not be resolved.';
  const a = useDraft.getState().apply, op = a.op === 'shape' ? 'shape' as const : 'cut' as const, pocket = op === 'cut' && !a.through, label = op === 'shape' ? 'Shape' : pocket ? 'Pocket' : 'Cut';
  const nth = Math.max(0, ...h.feats.map(f => (f.name.startsWith(label) ? Number(f.name.slice(label.length)) || 0 : 0))) + 1;
  const feature: SketchFeature = {
    id: genId('sk'), name: `${label} ${nth}`, timestamp: Date.now(), op, depth: op === 'shape' || a.through ? null : Math.max(0.1, a.depth), n: r.n, u: r.u, inset: r.inset,
    ...sketchPayload(use, r.fr.w, r.fr.h, r.dx, r.dy, h.vars), ...guidePayload(all, r.fr.w, r.fr.h, r.dx, r.dy, h.vars),
  };
  writeSpaceSteps(id, old => [...old, feature]);
  takeApplied(pl.id, use);
  const err = spaceHost(id)?.errors[feature.id];
  return err ? `Step added, but it could not be applied: ${err}` : null;
}
/** Duvar / kolon / kirişteki adımı düzenlemeye açar: nesne o adım olmadan görünür, çizimi yüzüne yüklenir. */
export async function editSpaceSketch(id: string, featureId: string) {
  if (useDraft.getState().session?.featureId === featureId) return;
  if (useDraft.getState().session) await finishSketchEdit(false, true);
  await initMeshCut();
  const h = spaceHost(id), f = h?.feats.find(x => x.id === featureId), fr = h && f ? sketchFrameOf(h.whole, f.n, f.u, f.inset) : null;
  if (!h || !f || !fr) return;
  cancelCommand(); cancelFacePick(true); hideSpaceStep(featureId);
  const planeId = activatePlane({ kind: 'face', spaceId: id, origin: arr3(fr.o), u: arr3(fr.u), v: arr3(fr.v), n: arr3(fr.n), label: hostName(h.kind) }, true);
  let loaded = f.shapes;
  try { loaded = placeSketchShapes(f, fr.w, fr.h, h.vars); } catch { /* bozuk formül: saklı nesneler düzenlenir */ }
  loadEntities(loaded, planeId, f.pts?.map(prefsOf), f.radii, f.dims, f.pin, f.angs);
  loadGuides(f, fr.w, fr.h, planeId, h.vars);
  sessionBase = sessionKey(planeId);
  if (!applyBeforeEdit) applyBeforeEdit = { ...useDraft.getState().apply };
  setApply({ op: f.op, through: f.depth == null, ...(f.depth != null ? { depth: f.depth } : {}) });
  sessionApply = JSON.stringify(useDraft.getState().apply);
  setSession({ targetId: id, featureId, name: f.name, planeId, space: true });
  setIsolate(null); setPanelOpen(true); keepPose();
  sceneApi.fly?.(fr.o.clone().addScaledVector(fr.u, fr.w / 2).addScaledVector(fr.v, fr.h / 2).applyMatrix4(h.m), fr.n.clone().transformDirection(h.m), fr.v.clone().transformDirection(h.m), Math.max(fr.w, fr.h, 100));
}
// ── DUVAR BLOĞUNUN PLANI (Space.planLive) ──
/* Duvarların iç yüz çizgileri çizim olarak yüklenir; nokta / kenar sürükleme, ölçü yazma ve bütün araçlar onlarda çalışır. Duvarlar her
   değişiklikte sahnede hemen yeniden kurulur; Update tek geri alma adımı yazar, Cancel başlangıca döner. */
let planRaf = 0;
function syncWalls() {
  cancelAnimationFrame(planRaf); planRaf = 0;
  const st = useDraft.getState(), ses = st.session;
  if (!ses?.walls) return;
  const { fix } = wallPlan().live(st.entities.filter(e => e.plane === ses.planeId && !e.ref));
  // Başka duvara dayanan uç, dayandığı duvar kayınca onun yüzüne gelir.
  if (fix.length) useDraft.setState(q => ({ entities: q.entities.map(e => {
    const f = fix.filter(x => x.id === e.id);
    if (!f.length) return e;
    const cp = ctrlPoints(e); for (const x of f) if (cp[x.i]) cp[x.i] = { x: x.p.x, y: x.p.y };
    return { ...e, ...withCtrl(stripEnt(e), cp) } as Entity;
  }) }));
}
function editWalls(c: FacePick) {
  setPlanePick(false);
  const planeId = activatePlane(c.plane, true), shapes = wallPlan().open(c.walls!);
  useDraft.setState({ undoStack: [], redoStack: [] });
  loadEntities(shapes, planeId);
  setSession({ targetId: c.shapeId, featureId: '', name: 'Walls', planeId, walls: true });
  syncWalls();
  sessionBase = sessionKey(planeId);
  setIsolate(null); setAround('full'); setPanelOpen(true);
  sceneApi.fly?.(c.center, c.normal, c.up, c.extent);
}
function finishWalls(save: boolean): string | null {
  const ses = useDraft.getState().session!;
  cancelCommand();
  if (save) { syncWalls(); if (!useDraft.getState().entities.some(e => e.plane === ses.planeId && !e.ref && !e.cl)) return 'Draw at least one wall line.'; }
  cancelAnimationFrame(planRaf); planRaf = 0;
  wallPlan().close(save && sessionDirty());
  setSession(null); takeEntities(ses.planeId); leaveFace();
  return null;
}
// ── TEZGAHIN HATTI (Space.setTopPlan) ──
/* Duvar planıyla aynı düzen: hat kendi üst yüzünde çizim olarak açılır, tezgah her değişiklikte sahnede yeniden kurulur. */
function syncTop(): number {
  cancelAnimationFrame(planRaf); planRaf = 0;
  const st = useDraft.getState(), ses = st.session;
  return ses?.top ? topPlan().live(st.entities.filter(e => e.plane === ses.planeId && !e.ref && !e.cl).map(stripEnt)) : 0;
}
export function editTopOutline(id: string) {
  if (useDraft.getState().session) return;
  const f = topPlan().face(id);
  if (!f) return;
  cancelCommand(); cancelFacePick(true); keepPose();
  const planeId = activatePlane(topPlane(f.y), true), shapes = topPlan().open(id);
  f.geo.dispose(); f.wire.dispose();
  useDraft.setState({ undoStack: [], redoStack: [] });
  loadEntities(shapes, planeId);
  sessionBase = sessionKey(planeId);
  setSession({ targetId: id, featureId: '', name: 'Worktop', planeId, top: true });
  setIsolate(null); setAround('full'); setPanelOpen(true);
  sceneApi.fly?.(f.center, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), f.size * 1.15);
}
function finishTopOutline(save: boolean): string | null {
  const ses = useDraft.getState().session!;
  cancelCommand();
  if (save && !syncTop()) return 'The outline is open — close it before updating.';
  cancelAnimationFrame(planRaf); planRaf = 0;
  topPlan().close(save && sessionDirty());
  setSession(null); takeEntities(ses.planeId); leaveFace();
  return null;
}
// ── PANELİN BÜKÜM ÇİZGİSİ (ModuleTools › Panel bükme › Draw) ──
/* Tezgah hattıyla aynı düzen: panel KENARDAN (kesit) açılır — x = panel boyunca,
   y = dış yüzden dışa. Panelin düz kesiti referans çizgi olarak durur (yakalanır, sonuca girmez); çizilen TEK sürekli çizgi panelin dış yüzünün
   yeni hattıdır (uçlara varmıyorsa ucundan teğet sürer). Update paneli büker; düz tek çizgi paneli düzleştirir. Sahibi ModuleTools'tur. */
interface BendDraw {
  panelId: string; name: string; len: number; t: number; origin: V3; u: V3; v: V3; n: V3; center: THREE.Vector3; shapes: Shape2[];
  /** çizim bükülebilir mi (neden metni / null) */ check: (shapes: Shape2[]) => string | null; apply: (shapes: Shape2[]) => Promise<string | null>;
}
let bendDraw: BendDraw | null = null;
export function editBendLine(b: BendDraw): boolean {
  if (useDraft.getState().session) return false;
  cancelCommand(); cancelFacePick(true); keepPose();
  const planeId = activatePlane({ kind: 'face', free: 'view', origin: b.origin, u: b.u, v: b.v, n: b.n, label: 'Bend' }, true);
  useDraft.setState({ undoStack: [], redoStack: [] });
  loadEntities([{ t: 'pline', v: [{ x: 0, y: 0 }, { x: b.len, y: 0 }, { x: b.len, y: -b.t }, { x: 0, y: -b.t }], closed: true }], planeId, undefined, undefined, undefined, null, null, true);
  loadEntities(b.shapes, planeId);
  bendDraw = b; sessionBase = sessionKey(planeId);
  setSession({ targetId: b.panelId, featureId: '', name: b.name, planeId, bend: true });
  setIsolate(null); setAround('full'); setPanelOpen(true);
  // Sahne DİK kalsın (dolap yan yatmasın): bakış yatay ise yukarısı dünyanın yukarısıdır; panel üstten / alttan görülüyorsa çizimin Y'si.
  const n = new THREE.Vector3(...b.n), up = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y);
  sceneApi.fly?.(b.center, n, up.lengthSq() > 0.05 ? up.normalize() : new THREE.Vector3(...b.v), Math.max(b.len, 200) * 1.1);
  return true;
}
const bendShapes = (): Shape2[] => { const st = useDraft.getState(), ses = st.session; return ses ? st.entities.filter(e => e.plane === ses.planeId && !e.ref && !e.cl).map(stripEnt) : []; };
async function finishBendLine(save: boolean): Promise<string | null> {
  const ses = useDraft.getState().session!, b = bendDraw;
  cancelCommand();
  const shapes = save && b ? bendShapes() : [], err = save && b ? b.check(shapes) : null;
  if (err) return err;
  setSession(null); takeEntities(ses.planeId); leaveFace(); bendDraw = null;
  return save && b ? b.apply(shapes) : null;
}
function finishSpaceEdit(save: boolean, stay: boolean): string | null {
  const st = useDraft.getState(), ses = st.session!, h = spaceHost(ses.targetId), f = h?.feats.find(x => x.id === ses.featureId);
  cancelCommand();
  if (save && !sessionDirty() && JSON.stringify(st.apply) === sessionApply) save = false;
  if (save && h && f) {
    const all = st.entities.filter(e => e.plane === ses.planeId && !e.ref), ents = all.filter(e => !e.cl), pl = st.planes.find(q => q.id === ses.planeId), r = pl ? frameOfMesh(h.whole, pl) : null;
    if (!profileLoops(ents).loops.length) return 'The step needs at least one closed profile.';
    if (!r) return 'The face could not be resolved.';
    const a = st.apply, op = a.op === 'shape' ? 'shape' as const : 'cut' as const;
    const next: SketchFeature = {
      id: f.id, name: f.name, timestamp: f.timestamp, n: r.n, u: r.u, inset: r.inset, op, depth: op === 'shape' || a.through ? null : Math.max(0.1, a.depth),
      ...sketchPayload(ents, r.fr.w, r.fr.h, r.dx, r.dy, h.vars), ...guidePayload(all, r.fr.w, r.fr.h, r.dx, r.dy, h.vars),
    };
    hideSpaceStep(null);
    writeSpaceSteps(h.id, old => old.map(x => (x.id === f.id ? next : x)));
  }
  closeSpaceSession(stay);
  return null;
}
function closeSpaceSession(stay: boolean) {
  const ses = useDraft.getState().session;
  if (ses) takeEntities(ses.planeId);
  hideSpaceStep(null); setSession(null);
  if (!stay && applyBeforeEdit) { setApply(applyBeforeEdit); applyBeforeEdit = null; }
  if (!stay) leaveFace();
}
/** Açık adımı siler (duvar / kolon / kirişte; geri alınabilir). */
function deleteSpaceSketch() {
  const ses = useDraft.getState().session;
  if (!ses?.space) return;
  const { targetId, featureId } = ses;
  closeSpaceSession(false);
  writeSpaceSteps(targetId, old => old.filter(x => x.id !== featureId));
}
// Açık adımın çizimi yüklendiği andan beri değişti mi (boşta Esc kaydedilmemiş emeği silmesin diye sorulur).
let sessionBase = '';
let sessionApply = '';   // oturum açılırken uygulama ayarları (değişmediyse "Update" hiçbir şeyi yeniden üretmez)
// Gövde adımı önizlemesi: adımsız katı. `src` = kurulduğu andaki depo geometrisi (gövde oturum sürerken değişirse yeniden kurulur).
let previewSrc: { shapeId: string; featureId: string; geometry: THREE.BufferGeometry | undefined; tick: number } | null = null;
let previewTick = 0;
function dropBodyPreview() {
  previewSrc = null; previewTick++;
  const pv = useDraft.getState().bodyPreview;
  if (pv) { setBodyPreview(null); (pv.geometry as THREE.BufferGeometry).dispose?.(); }
}
async function refreshBodyPreview(shapeId: string, featureId: string): Promise<boolean> {
  const s = shapeById(shapeId);
  if (!s) return false;
  const tick = ++previewTick;
  previewSrc = { shapeId, featureId, geometry: s.geometry, tick };
  try {
    const feats = sketchFeaturesOf(s).filter(x => x.id !== featureId);
    const r = await rebuildBodySolid({ parameters: { ...s.parameters, sketchFeatures: feats } });
    try { (r.replicadShape as { delete?: () => void } | undefined)?.delete?.(); } catch { /* yalnız mesh gerekli */ }
    if (tick !== previewTick) { r.geometry.dispose(); return false; }
    const old = useDraft.getState().bodyPreview;
    setBodyPreview({ shapeId, geometry: r.geometry });
    if (old) (old.geometry as THREE.BufferGeometry).dispose?.();
    return true;
  } catch (e) {
    console.error('[YAGO][ÇİZİM] adımsız gövde önizlemesi kurulamadı:', e);
    if (tick === previewTick) previewSrc = null;
    return false;
  }
}
const sessionKey = (planeId: string) => JSON.stringify(useDraft.getState().entities.filter(e => e.plane === planeId && !e.ref));
export const sessionDirty = () => { const ses = useDraft.getState().session; return !!ses && (sessionKey(ses.planeId) !== sessionBase || (!!ses.walls && wallPlan().changed()) || (!!ses.top && topPlan().changed())); };
/** Adımı düzenlemeye açar: yüz düzlemi + izolasyon, adım bastırılır (katı adımsız), nesneleri oturum düzlemine yüklenir. */
export async function editSketch(targetId: string, featureId: string) {
  if (useDraft.getState().session?.featureId === featureId) return;   // zaten açık — süren düzenleme korunur
  if (useDraft.getState().session) await finishSketchEdit(false, true);
  const first = shapeById(targetId), f = sketchFeaturesOf(first).find(x => x.id === featureId);
  if (!first || !f) return;
  cancelCommand(); cancelFacePick(true);
  const bodyId = bodyIdOf(first), kind = isPanel(first) ? 'panel' as const : 'body' as const;
  await whenRebuildIdle(bodyId);
  // PANEL adımı: adım bastırılır, yalnız o panel adımsız yeniden üretilir (komşular tepki vermez).
  // GÖVDE adımı: depoya DOKUNULMAZ — adımsız katı yalnız önizleme olarak kurulur. Eskiden gövde depoda adımsız yeniden üretiliyor,
  // tüm paneller o geçici katıya göre çözülüyordu: yüzü kalmayan paneller kayboluyor, vazgeçince de eski yerlerine aynen dönmüyordu.
  if (kind === 'panel') { setSketchSuppressed(featureId); await rebuildTarget(targetId); }
  else if (!(await refreshBodyPreview(targetId, featureId))) return;
  const target = shapeById(targetId);
  const fr = target ? sketchFrameOf(await uncutMeshOf(target), f.n, f.u, f.inset, stepRotationOf(target)) : null;
  if (!target || !fr) {
    if (kind === 'panel') { setSketchSuppressed(null); await rebuildTarget(targetId); } else dropBodyPreview();
    return;
  }
  const name = isPanel(target) ? panelNameOf(vfOfPanel(target)) : 'Body';
  const planeId = activatePlane({ kind: 'face', shapeId: targetId, origin: arr3(fr.o), u: arr3(fr.u), v: arr3(fr.v), n: arr3(fr.n), label: name }, true);
  // Nesneler o anki yüz ölçüsünde çözülür ve nokta bağ tercihleriyle yüklenir (formül çözülemezse saklı hâliyle). Eski tek çapalı adımın
  // bağı yoktur: noktaları en yakın kenarlarına bağlanır, kaydedilince adım parametrik olur.
  const param = f.mode === 'points' && !!f.pts;
  let loaded = f.shapes;
  try { loaded = placeSketchShapes(f, fr.w, fr.h, varsOfTarget(target)); } catch { /* bozuk formül: saklı nesneler düzenlenir */ }
  loadEntities(loaded, planeId, param ? f.pts!.map(prefsOf) : undefined, param ? f.radii : undefined, param ? f.dims : undefined, param ? f.pin : undefined,
    param ? f.angs : undefined);
  loadGuides(f, fr.w, fr.h, planeId, varsOfTarget(target));
  sessionBase = sessionKey(planeId);
  if (!applyBeforeEdit) applyBeforeEdit = { ...useDraft.getState().apply };
  setApply({ op: f.op, through: f.depth == null, ...(f.depth != null ? { depth: f.depth } : {}) });
  sessionApply = JSON.stringify(useDraft.getState().apply);
  setSession({ targetId, featureId, name: f.name, planeId });
  setIsolate({ targetId, bodyId, kind }); setAround('solo'); setPanelOpen(true);
  keepPose();
  const hostM = hostMatrix(target, useAppStore.getState().shapes);
  sceneApi.fly?.(fr.o.clone().addScaledVector(fr.u, fr.w / 2).addScaledVector(fr.v, fr.h / 2).applyMatrix4(hostM),
    fr.n.clone().transformDirection(hostM), fr.v.clone().transformDirection(hostM), Math.max(fr.w, fr.h, 100));
}
/** Oturumu kapatır. save: düzlemdeki tüm nesneler adıma geri yazılır. Bitince yüzden çıkılır; `stay`: başka adıma geçerken yüzde kal. */
async function finishSketchEdit(save: boolean, stay = false): Promise<string | null> {
  if (save && useDraft.getState().session) { const dimErr = resolveDims(); if (dimErr) return dimErr; if (useDraft.getState().dimCross) return CROSS_MSG; }
  const st = useDraft.getState(), ses = st.session;
  if (!ses) return null;
  if (ses.walls) return finishWalls(save);
  if (ses.top) return finishTopOutline(save);
  if (ses.bend) return finishBendLine(save);
  if (ses.space) return finishSpaceEdit(save, stay);
  const target = shapeById(ses.targetId), f = sketchFeaturesOf(target).find(x => x.id === ses.featureId);
  cancelCommand();
  const onBody = !!target && !isPanel(target);
  // Hiçbir şey değişmediyse (çizim + uygulama ayarları yüklendiği gibi) kaydetmek = vazgeçmek: adım yeniden yazılmaz, paneller üretilmez.
  if (save && !sessionDirty() && JSON.stringify(st.apply) === sessionApply) save = false;
  let wrote = false;
  if (save && target && f) {
    const all = st.entities.filter(e => e.plane === ses.planeId && !e.ref), ents = all.filter(e => !e.cl);
    if (!profileLoops(ents).loops.length) return 'The step needs at least one closed profile.';
    const fr = sketchFrameOf(await uncutMeshOf(target), f.n, f.u, f.inset, stepRotationOf(target));
    if (!fr) return 'The face could not be resolved.';
    const a = st.apply, op = a.op === 'shape' ? 'shape' as const : 'cut' as const;
    // Oturum düzleminin orijini yüz çerçevesinin orijinidir (dx = dy = 0); oturum sürerken gövde ölçüsü değiştiyse (parametre → ölçülü
    // profil) çerçeve kaymış olabilir → öteleme düzlemden okunur. Kip değişmişse eski kipin alanları adımdan düşer.
    const { mode: _m, pts: _p, radii: _r, dims: _d, pin: _pn, fit: _f, angs: _a, ...kept } = f;
    void _m; void _p; void _r; void _d; void _pn; void _f; void _a;
    const pl = st.planes.find(q => q.id === ses.planeId), off = pl ? toVector3(pl.origin).sub(fr.o) : new THREE.Vector3();
    const dx0 = Math.round(off.dot(fr.u) * 1e6) / 1e6 || 0, dy0 = Math.round(off.dot(fr.v) * 1e6) / 1e6 || 0;
    const fit = op === 'shape' && !isPanel(target) && (f.inset || 0) < 0.05 ? fitBodyToProfile(target, fr, ents, dx0, dy0) : null;
    const g = fit ?? { w: fr.w, h: fr.h, dx: dx0, dy: dy0 };
    const payload = sketchPayload(ents, g.w, g.h, g.dx, g.dy, varsOfTarget(fit ? shapeById(target.id) ?? target : target));
    const next: SketchFeature = {
      ...kept, op, depth: op === 'shape' || a.through ? null : Math.max(0.1, a.depth), ...payload, ...guidePayload(all, g.w, g.h, g.dx, g.dy, varsOfTarget(target)), ...(fit && payload.dims ? { fit: true } : {}),
    };
    writeFeatures(target.id, old => old.map(x => (x.id === f.id ? next : x)));
    if (next.fit) settleDrivenBody(target.id);
    wrote = true;
  }
  takeEntities(ses.planeId);
  setSketchSuppressed(null); setSession(null); dropBodyPreview();
  if (!stay && applyBeforeEdit) { setApply(applyBeforeEdit); applyBeforeEdit = null; }
  // Gövde: yalnız adım gerçekten yazıldıysa gövde + paneller yeniden üretilir; vazgeçilince depo hiç değişmediği için paneller olduğu gibi kalır.
  // Panel: adım bastırılarak üretilmişti → her durumda geri üretilir.
  if (target && (wrote || !onBody)) await rebuildTarget(target.id);
  if (!stay) leaveFace();
  else {
    // Yüzde kalınıyor: yüzün kendi düzlemine dönülür (bekleyen serbest çizim yeniden görünsün).
    const now = useDraft.getState(), pl = now.planes.find(q => q.id === ses.planeId);
    if (pl && now.activePlane === pl.id && !now.session) { const { id: _id, ...rest } = pl; void _id; activatePlane(rest); }
  }
  return null;
}
export async function deleteSketch(targetId: string, featureId: string) {
  if (useDraft.getState().session?.featureId === featureId) await finishSketchEdit(false);
  const t = shapeById(targetId);
  if (!t) return;
  await whenRebuildIdle(bodyIdOf(t));
  writeFeatures(targetId, old => old.filter(x => x.id !== featureId));
  await rebuildTarget(targetId);
}

// ── PARAMETRIC KİP: nokta tutamakları, bağ işaretleri, seçili noktaların kılavuzları, sanal ölçü önizlemesi ──
const pt = (x: number, y: number): P2 => ({ x, y });
type PInfo = { key: string; id: string; p: P2; bx: SketchBind; by: SketchBind; circle: boolean };
/** Etkin yüzdeki tüm kontrol noktaları, GEÇERLİ bağlarıyla (nokta tercihi → yoksa varsayılan; değer çizimdeki koordinattan). */
function paramPoints(ents: Entity[], face: DraftFace): PInfo[] {
  const d = { x: face.dx, y: face.dy }, out: PInfo[] = [];
  for (const e of ents) {
    const b = bindsOf(moveShape(stripEnt(e), d), e.pb, face.w, face.h, AUTO_BIND, face.vars);
    ctrlPoints(e).forEach((p, i) => out.push({ key: ptKey(e.id, i), id: e.id, p, bx: b[i].x, by: b[i].y, circle: e.t === 'circle' }));
  }
  return out;
}
type EdgeKind = 'L' | 'C' | 'R';
/** İmlecin altındaki YÜZ REFERANSI: kenar (sol / sağ → X, alt / üst → Y) ya da orta çizgi; köşede ve tam ortada ikisi birden. */
function faceRefAt(p: P2, tol: number, f: DraftFace): { x?: EdgeKind; y?: EdgeKind } | null {
  if (f.free) return null;
  const fx = p.x + f.dx, fy = p.y + f.dy, t = tol * 1.2;
  if (fx < -t || fx > f.w + t || fy < -t || fy > f.h + t) return null;
  const near = (v: number, size: number): EdgeKind | undefined => (Math.abs(v) <= t ? 'L' : Math.abs(v - size) <= t ? 'R' : Math.abs(v - size / 2) <= t ? 'C' : undefined);
  const x = near(fx, f.w), y = near(fy, f.h);
  return x || y ? { x, y } : null;
}
const refKey = (r: { x?: EdgeKind; y?: EdgeKind }) => [r.x && `x${r.x}`, r.y && `y${r.y}`].filter(Boolean).join(' ');
/** Seçili (yoksa tüm) noktaları en yakın kenarlarına bağlar (tam ortadaysa ortaya). */
function autoBind() {
  const st = useDraft.getState(), f = st.face;
  if (!f || f.planeId !== st.activePlane) return;
  const tg = new Set(paramTargets(st));
  for (const axis of ['x', 'y'] as const) {
    const size = axis === 'x' ? f.w : f.h, off = axis === 'x' ? f.dx : f.dy, by: Record<EdgeKind, string[]> = { L: [], R: [], C: [] };
    for (const e of st.entities) {
      if (e.plane !== st.activePlane || e.ref) continue;
      ctrlPoints(e).forEach((q, i) => { const k = ptKey(e.id, i); if (!tg.size || tg.has(k)) by[autoKind((axis === 'x' ? q.x : q.y) + off, size)].push(k); });
    }
    for (const k of ['L', 'R', 'C'] as const) if (by[k].length) setPointPrefs(by[k], axis, { k });
  }
}
/** Ekrandaki ölçü etiketi: tıklanınca yerinde düzenlenir (Enter uygular, Esc vazgeçer; onCommit false → kırmızı).
 *  Durum burada: Html ayrı DOM kökünde, R3F ağacında dursaydı her tuşta sıfırlanırdı. */
type DimProps = { text: string; edit: string; color: string; title: string; onCommit: (t: string) => boolean; solid?: boolean };
/** Açık ölçü alanına metin ekleyen işlev (Drawing panelindeki parametre listesi kullanır); alan kapalıyken null. */
let dimInsert: ((txt: string) => void) | null = null;
const DimField: React.FC<DimProps> = ({ text, edit, color, title, onCommit, solid }) => {
  const [val, setVal] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const editing = val !== null;
  useEffect(() => {
    if (!editing) return;
    const ins = (txt: string) => {
      const el = inputRef.current;
      if (!el) return;
      const a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a, next = el.value.slice(0, a) + txt + el.value.slice(b);
      setVal(next); setBad(false);
      requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + txt.length, a + txt.length); });
    };
    dimInsert = ins;
    return () => { if (dimInsert === ins) dimInsert = null; };
  }, [editing]);
  if (val === null) return (
    <button type="button" title={title} aria-label={`Dimension ${text}`} onClick={() => { setVal(edit); setBad(false); }}
      style={{ ...TAG, pointerEvents: 'auto', cursor: 'text', border: 'none', color: solid ? '#fff' : color, boxShadow: `0 0 0 1px ${color}66`,
        ...(solid ? { background: color, padding: '1px 6px', boxShadow: '0 1px 3px rgba(30,40,80,0.28)' } : {}) }}>{text}</button>
  );
  return (
    <input ref={inputRef} autoFocus value={val} spellCheck={false} aria-label="Dimension value" onFocus={e => e.target.select()}
      onChange={e => { setVal(e.target.value); setBad(false); }} onBlur={() => setVal(null)}
      onKeyDown={e => { if (e.key === 'Enter') { if (onCommit(val)) setVal(null); else setBad(true); } else if (e.key === 'Escape') setVal(null); }}
      style={{
        width: Math.max(52, val.length * 7 + 18), height: 21, padding: '0 5px', borderRadius: 5, border: 'none', outline: 'none', textAlign: 'center',
        font: `600 11px ${MONO_FONT}`, color: '#1c1917', background: '#fff', boxShadow: bad ? '0 0 0 1.5px #dc2626' : '0 0 0 1.5px #ea580c, 0 3px 10px -3px rgba(40,30,20,0.35)',
      }} />
  );
};
const DimTag: React.FC<DimProps & { at: P2 }> = ({ at, ...rest }) => (
  <Html position={[at.x, at.y, 0]} center zIndexRange={[44, 0]}><DimField {...rest} /></Html>
);
const BIND_COL = { edge: '#0f766e', ratio: '#7c3aed', formula: '#2563eb' };
const bindCol = (b: SketchBind) => (b.k === 'F' ? BIND_COL.formula : b.k === 'P' ? BIND_COL.ratio : BIND_COL.edge);
const TAG: React.CSSProperties = {
  padding: '0 4px', borderRadius: 4, background: 'rgba(253,252,250,0.95)', fontFamily: MONO_FONT, fontSize: 10, fontWeight: 600, lineHeight: '15px',
  whiteSpace: 'nowrap', pointerEvents: 'none', userSelect: 'none',
};
/** Kenarın tasarım yönünden sapması (radyan); tasarım yönü yoksa 0. Etikette yalnız gözle görülür dönüş (≈ 0,1°) turuncu gösterilir. */
const bentBy = (ref: number | null | undefined, a: P2, b: P2) => {
  if (ref == null) return 0;
  const d = Math.atan2(b.y - a.y, b.x - a.x) - ref;
  return Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
};
/** Parametric sahne katmanı: her noktada kare tutamak; seçili noktalarda bağlı kenara kesikli kılavuz + değer. */
const ParamOverlay: React.FC<{ ents: Entity[]; face: DraftFace; targets: Set<string>; wpp: number; pseg: string | null; hseg: string | null; /** duvar planı: bütün boylar hep yazılı, etiket mekânın içinde */ walls: boolean; /** tezgah hattı: bütün boylar yazılı */ all?: boolean }> =
  ({ ents, face, targets, wpp, pseg, hseg, walls, all }) => {
    // Kenar ölçüleri: ölçülü her kenarda etiket ("W1 = 900"), seçili kenarda ölçüsüzse o anki boyu — tıklanıp sayı / parametre yazılır.
    const segTags = useMemo(() => {
      const out: { key: string; id: string; j: number; at: P2; text: string; edit: string; driven: boolean; bad: boolean; bent: boolean }[] = [];
      let cx = 0, cy = 0, n = 0;
      for (const e of ents) for (const p of ctrlPoints(e)) { cx += p.x; cy += p.y; n++; }
      if (!n) return out;
      cx /= n; cy /= n;
      for (const e of ents) {
        const cp = ctrlPoints(e);
        segsOf(e).forEach((sg, j) => {
          const key = ptKey(e.id, j), expr = e.sd?.[j];
          if (!expr && pseg !== key && !walls && !all) return;
          const a = cp[sg.a], b = cp[sg.b], len = dist(a, b);
          if (len < 1e-6 || ((walls || all) && pseg !== key && len < 60 * wpp)) return;
          const val = segValue(a, b, sg.sw), m = segMid(a, b, sg.sw), nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
          const side = walls ? wallPlan().side(key) : (m.x - cx) * nx + (m.y - cy) * ny >= 0 ? 1 : -1;   // etiket çizimin DIŞ yanında (duvarda mekânın içinde)
          const want = expr ? evalExpr(expr, face.vars) : null, plain = !!expr && /^\d+(?:[.,]\d+)?$/.test(expr.trim());
          const text = `${expr && !plain ? `${expr} = ` : ''}${sg.sw ? 'R ' : ''}${fmt(val, 1)}`;   // yayda ölçü yarıçaptır: "R1 = R 80"
          const off = (Math.abs(nx) * (text.length * 3.4 + 9) + Math.abs(ny) * 11 + 6) * wpp;
          out.push({ key, id: e.id, j, at: pt(m.x + nx * side * off, m.y + ny * side * off), text, edit: expr ?? fmt(val, 2), driven: !!expr,
            bad: !!expr && (want === null || Math.abs(want - val) > 0.02), bent: !!expr && bentBy(e.sa?.[j], a, b) > 0.0017 });
        });
      }
      return out;
    }, [ents, pseg, face, wpp, walls, all]);
    /** Kenara ölçü yazıldı: boş = ölçü kalkar (kenar serbest) · sayı = sabit boy · ad / ifade = parametreye bağlı. */
    const editSeg = (id: string, j: number, raw: string): boolean => {
      const t = raw.trim();
      if (!t) return !setSegDim(id, j, null);
      const v = evalExpr(t, face.vars);
      if (v === null || !(v > 0) || (walls ? !setWallRun(id, j, v) : setSegDim(id, j, t))) return false;
      revealFn?.();
      return true;
    };
    // Sabit nokta(lar): ölçü değişince çizimin yerinde kalan köşesi (işaretlenen nokta; yoksa çözücünün seçtiği köşe).
    const anchorGeo = useMemo(() => {
      const pinI = ents.findIndex(e => e.fx !== undefined), pts: P2[] = [];
      if (ents.some(e => e.sd?.some(Boolean))) {
        try { pts.push(...solveDimsX(ents.map(stripEnt), ents.map(e => e.sd), pinI >= 0 ? [pinI, ents[pinI].fx!] : null, face.vars, pt(-face.dx, -face.dy), ents.map(e => e.sa)).anchors); } catch { /* hata panelde yazılı */ }
      }
      const pinP = pinI >= 0 ? ctrlPoints(ents[pinI])[ents[pinI].fx!] : undefined;
      if (pinP && !pts.some(q => dist(q, pinP) < 0.05)) pts.push(pinP);
      const b = new THREE.BufferGeometry();
      b.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap(q => [q.x, q.y, 0]), 3));
      return b;
    }, [ents, face]);
    useEffect(() => () => { anchorGeo.dispose(); }, [anchorGeo]);
    const infos = useMemo(() => paramPoints(ents, face), [ents, face]);
    const geo = useMemo(() => {
      const all: number[] = [], sel: number[] = [];
      for (const i of infos) (targets.has(i.key) ? sel : all).push(i.p.x, i.p.y, 0);
      const mk = (a: number[]) => { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); return b; };
      return { all: mk(all), sel: mk(sel) };
    }, [infos, targets]);
    useEffect(() => () => { geo.all.dispose(); geo.sel.dispose(); }, [geo]);
    // Seçili noktaların kılavuzları: aynı bağı paylaşanlara tek ölçü (eksen başına en çok 3).
    const guides = useMemo(() => {
      const out: { key: string; info: PInfo; axis: 'x' | 'y'; line: LineS | null; at: P2; text: string; edit: string; color: string }[] = [];
      const x0 = -face.dx, y0 = -face.dy;
      for (const horiz of [true, false]) {
        if (pseg || face.free) break;   // kenar seçiliyken yalnız kenarın boy etiketi (yüz kenarına mesafeler tutamak seçiminde)
        const seen = new Set<string>();
        for (const i of infos) {
          if (!targets.has(i.key)) continue;
          const b = horiz ? i.bx : i.by, sig = bindText(b, horiz ? 'W' : 'H');
          if (seen.has(sig) || seen.size >= 3) continue;
          seen.add(sig);
          const key = `${i.key}${horiz ? 'x' : 'y'}`, axis = horiz ? 'x' as const : 'y' as const, color = bindCol(b);
          // Etiketler örtüşmesin: değer kılavuzun yüze bakan yanında, formül noktanın altında / üstünde.
          const inY = i.p.y + face.dy < face.h / 2 ? 1 : -1, inX = i.p.x + face.dx < face.w / 2 ? 1 : -1;
          if (b.k === 'F') { out.push({ key, info: i, axis, line: null, at: pt(i.p.x, i.p.y + (horiz ? -17 : 17) * wpp), text: `${horiz ? 'X' : 'Y'} = ${b.e}`, edit: b.e, color }); continue; }
          const size = horiz ? face.w : face.h, o = horiz ? x0 : y0, at = horiz ? i.p.x : i.p.y, ref = b.k === 'R' ? o + size : b.k === 'C' ? o + size / 2 : o;
          const text = b.k === 'P' ? `${fmt(b.v * 100, 1)}%` : b.k === 'C' && Math.abs(b.v) < 0.005 ? 'centre' : fmt(Math.abs(b.v), 1);
          const line: LineS = horiz ? { t: 'line', a: pt(ref, i.p.y), b: pt(at, i.p.y) } : { t: 'line', a: pt(i.p.x, ref), b: pt(i.p.x, at) };
          out.push({ key, info: i, axis, line, at: horiz ? pt((ref + at) / 2, i.p.y + inY * 13 * wpp) : pt(i.p.x + inX * 26 * wpp, (ref + at) / 2), text, edit: b.k === 'P' ? `${fmt(b.v * 100, 2)}%` : fmt(Math.abs(b.v), 2), color });
        }
      }
      return out;
    }, [infos, targets, face, wpp, pseg]);
    /** Ölçü yazıldı: sayı = mesafe · "25%" = oran · başka metin = formül. Aynı bağı paylaşan seçili noktalar birlikte taşınır. */
    const editDim = (i: PInfo, axis: 'x' | 'y', raw: string): boolean => {
      const X = axis === 'x', S = X ? 'W' as const : 'H' as const, b = X ? i.bx : i.by, size = X ? face.w : face.h, off = X ? face.dx : face.dy;
      const keys = infos.filter(q => targets.has(q.key) && bindText(X ? q.bx : q.by, S) === bindText(b, S)).map(q => q.key);
      const t = raw.trim(), num = /^\d+(?:[.,]\d+)?$/.test(t) ? parseFloat(t.replace(',', '.')) : null, pct = /^(\d+(?:[.,]\d+)?)\s*%$/.exec(t);
      if (pct || (num !== null && b.k === 'P')) { movePointsTo(keys, axis, (size * (pct ? parseFloat(pct[1].replace(',', '.')) : num!)) / 100 - off, { k: 'P' }); return true; }
      if (num !== null && b.k !== 'F') {
        movePointsTo(keys, axis, (b.k === 'L' ? num : b.k === 'R' ? size - num : size / 2 + (b.v < 0 ? -num : num)) - off, { k: b.k });
        return true;
      }
      const nb = parseBind(t, S, face.vars), at = nb ? bindCoord(nb, size, face.vars) : null;
      if (!nb || at === null) return false;
      movePointsTo(keys, axis, at - off, nb.k === 'F' ? { k: 'F', e: nb.e } : { k: nb.k });
      return true;
    };
    // Seçili dairelerin yarıçap etiketi (sayı ya da formül yazılabilir).
    const radii = useMemo(() => [...new Set(infos.filter(i => i.circle && targets.has(i.key)).map(i => i.id))].slice(0, 3)
      .map(id => ents.find(e => e.id === id)).filter((e): e is Entity & CircleS => e?.t === 'circle'), [infos, targets, ents]);
    const editRadius = (id: string, raw: string): boolean => {
      const v = evalExpr(raw, face.vars);
      if (v === null || v <= 0) return false;
      setCircleRadius([id], v, /^\s*\d+(?:[.,]\d+)?\s*$/.test(raw) ? null : raw.trim());
      return true;
    };
    // Yüz referansları — yalnız TUTAMAK (nokta) seçiliyken: dört kenar; orta çizgiler yalnız üzerine gelince ya da nokta ona bağlıyken çizilir
    // (yüzün ortasındaki kesik "+" kalktı). Kenar seçiliyken hiçbiri çizilmez: ekranda yalnız çizim ve ölçüleri kalır.
    const hover = useDraft(st => st.phover);
    const refs = useMemo(() => {
      const sel = infos.filter(i => targets.has(i.key));
      if (!sel.length || pseg || face.free) return [];
      const kx = sel.every(i => i.bx.k === sel[0].bx.k) ? sel[0].bx.k : null, ky = sel.every(i => i.by.k === sel[0].by.k) ? sel[0].by.k : null;
      const x0 = -face.dx, y0 = -face.dy, w = face.w, h = face.h, ln = (ax: number, ay: number, bx: number, by: number): LineS => ({ t: 'line', a: pt(ax, ay), b: pt(bx, by) });
      return [
        { id: 'xL', s: ln(x0, y0, x0, y0 + h), on: kx === 'L', mid: false }, { id: 'xC', s: ln(x0 + w / 2, y0, x0 + w / 2, y0 + h), on: kx === 'C', mid: true },
        { id: 'xR', s: ln(x0 + w, y0, x0 + w, y0 + h), on: kx === 'R', mid: false }, { id: 'yL', s: ln(x0, y0, x0 + w, y0), on: ky === 'L', mid: false },
        { id: 'yC', s: ln(x0, y0 + h / 2, x0 + w, y0 + h / 2), on: ky === 'C', mid: true }, { id: 'yR', s: ln(x0, y0 + h, x0 + w, y0 + h), on: ky === 'R', mid: false },
      ];
    }, [infos, targets, face, pseg]);
    // Seçili kenar düz turuncu, imlecin altındaki kenar yeşil: polyline'ın tamamı değil yalnız o kenar.
    const marks = useMemo(() => {
      const of = (key: string | null) => {
        if (!key) return null;
        const [id, j] = splitSegKey(key), e = ents.find(x => x.id === id);
        return e ? segShapeOf(e, j) : null;
      };
      return { sel: of(pseg), hov: hseg && hseg !== pseg ? of(hseg) : null };
    }, [ents, pseg, hseg]);
    return (
      <>
        <points geometry={anchorGeo} renderOrder={1094}><pointsMaterial size={19} sizeAttenuation={false} color="#2563eb" depthTest={false} depthWrite={false} transparent /></points>
        <points geometry={anchorGeo} renderOrder={1095}><pointsMaterial size={14} sizeAttenuation={false} color="#fdfcfa" depthTest={false} depthWrite={false} transparent /></points>
        <points geometry={geo.all} renderOrder={1096}><pointsMaterial size={10} sizeAttenuation={false} color="#fdfcfa" depthTest={false} depthWrite={false} transparent /></points>
        <points geometry={geo.all} renderOrder={1097}><pointsMaterial size={6} sizeAttenuation={false} color="#292524" depthTest={false} depthWrite={false} transparent /></points>
        <points geometry={geo.sel} renderOrder={1098}><pointsMaterial size={13} sizeAttenuation={false} color="#fdfcfa" depthTest={false} depthWrite={false} transparent /></points>
        <points geometry={geo.sel} renderOrder={1099}><pointsMaterial size={9} sizeAttenuation={false} color="#ea580c" depthTest={false} depthWrite={false} transparent /></points>
        {marks.hov && <DLine s={marks.hov} color={COL.hi} width={4} order={1091} depth={false} opacity={0.9} />}
        {marks.sel && <DLine s={marks.sel} color={COL.sel} width={4.4} order={1092} depth={false} />}
        {refs.map(r => {
          const hot = !!hover && hover.split(' ').includes(r.id);
          if (r.mid && !hot && !r.on) return null;
          // Noktanın bağlı olduğu yüz kenarı kalın yeşil (turuncu yalnız SEÇİM rengidir — yüz kenarı seçili çizgi sanılmasın).
          return <DLine key={r.id} s={r.s} color="#0f766e" width={hot ? 4 : r.on ? 2.6 : 1.2} order={1093} depth={false} opacity={hot || r.on ? 0.95 : 0.4} />;
        })}
        {guides.map(gd => (
          <React.Fragment key={gd.key}>
            {gd.line && <DLine s={gd.line} color={gd.color} width={1} order={1094} depth={false} opacity={0.9} />}
            <DimTag at={gd.at} text={gd.text} edit={gd.edit} color={gd.color} title="Click to type a value" onCommit={t => editDim(gd.info, gd.axis, t)} />
          </React.Fragment>
        ))}
        {segTags.map(sg => (
          <DimTag key={`s${sg.key}`} at={sg.at} text={sg.text} edit={sg.edit} solid={sg.driven}
            color={sg.bad ? '#dc2626' : sg.bent ? '#b45309' : sg.driven ? BIND_COL.formula : '#57534e'}
            title={sg.bent ? 'Dimension — this edge was turned so every dimension fits; it straightens when the values agree'
              : sg.driven ? 'Dimension — click to change; clear it to free the edge' : 'Click to type a length or a parameter (W1, W1-D2 …)'}
            onCommit={t => editSeg(sg.id, sg.j, t)} />
        ))}
        {radii.map(c => (
          <DimTag key={`r${c.id}`} at={pt(c.c.x + c.r * 0.71 + 16 * wpp, c.c.y + c.r * 0.71 + 10 * wpp)} text={`R ${c.re ?? fmt(c.r, 1)}`} edit={c.re ?? fmt(c.r, 2)}
            color={c.re ? BIND_COL.formula : BIND_COL.edge} title="Click to type the radius" onCommit={t => editRadius(c.id, t)} />
        ))}
      </>
    );
  };

/** Yüz vurgusu — hover: imlecin altındaki (soluk) · peek: şeritte resminin üzerine gelinen · pick: seçili aday. */
const GLOW = { hover: 0.13, peek: 0.24, pick: 0.36 };
const FaceGlow: React.FC<{ pick: FacePick; tone: keyof typeof GLOW }> = ({ pick, tone }) => {
  const xf = useMemo(() => xfOf(pick.hostM), [pick]);
  const edges = useMemo(() => new THREE.EdgesGeometry(pick.highlight, 1), [pick]);
  // Gövde yüzü adayında REFERANS KÜBÜN teli de çizilir: panelli gövdenin kübü sahnede görünmez, yüzün kübe ait olduğu buradan anlaşılır.
  const cube = useMemo(() => (pick.cube && tone !== 'hover' ? new THREE.EdgesGeometry(pick.cube, 15) : null), [pick, tone]);
  useEffect(() => () => { edges.dispose(); }, [edges]);
  useEffect(() => () => { cube?.dispose(); }, [cube]);
  return (
    <group position={xf.position} quaternion={xf.quaternion} scale={xf.scale}>
      <mesh geometry={pick.highlight} renderOrder={900}>
        <meshBasicMaterial color="#ea580c" transparent opacity={GLOW[tone]} depthTest={false} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      {cube && <lineSegments geometry={cube} renderOrder={901}><lineBasicMaterial color="#c2410c" depthTest={false} transparent opacity={0.75} /></lineSegments>}
      {tone !== 'hover' && <lineSegments geometry={edges} renderOrder={901}><lineBasicMaterial color="#c2410c" depthTest={false} transparent /></lineSegments>}
    </group>
  );
};

const PICKBOX_CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15"><rect x="3.5" y="3.5" width="8" height="8" fill="none" stroke="#1c1917" stroke-width="1.2"/></svg>')}") 7 7, crosshair`;
const IDENT = new THREE.Matrix4();
const NO_SEL = new Set<string>();
/** Ön / yan görünüşte zemin (y = 0). */
const FLOOR_LINE: LineS = { t: 'line', a: { x: -20000, y: 0 }, b: { x: 20000, y: 0 } };
const BODY_APPLY: SketchApply = { op: 'body', through: true, depth: 0 };
/** Bir kenarın çizilebilir biçimi (sıra = segsOf): polyline'da yalnız o kenar, doğru / yayda nesnenin kendisi. */
function segShapeOf(e: Entity, j: number): Shape2 | null {
  const sg = segsOf(e)[j];
  if (!sg) return null;
  if (e.t !== 'pline') return stripEnt(e);
  const a = e.v[sg.a], b = e.v[sg.b];
  return { t: 'pline', v: [{ x: a.x, y: a.y, ...(a.b ? { b: a.b } : {}) }, { x: b.x, y: b.y }] };
}

// ── Sürükleme hesabı ──
/** Birlikte kayan kenarlar (tutulan + aynı doğruda devam edenler) ve uçları; her uçta köşenin üstünde kalacağı komşu doğru. */
type DragRun = { o: P2; n: P2; pts: Set<string>; ends: { p: P2; keys: string[]; dir: P2 | null }[] };
const DEG10 = 0.17;
function dragRun(ents: Entity[], id: string, j: number): DragRun | null {
  type Ed = { e: string; j: number; a: P2; b: P2; ka: string; kb: string; d: P2; round: boolean };
  const eds: Ed[] = ents.flatMap(e => { const cp = ctrlPoints(e); return segsOf(e).map((g, k) => { const a = cp[g.a], b = cp[g.b], l = dist(a, b) || 1; return { e: e.id, j: k, a, b, ka: ptKey(e.id, g.a), kb: ptKey(e.id, g.b), d: pt((b.x - a.x) / l, (b.y - a.y) / l), round: !!g.sw }; }); });
  const s0 = eds.find(x => x.e === id && x.j === j);
  if (!s0 || s0.round || dist(s0.a, s0.b) < 1) return null;
  const n = pt(-s0.d.y, s0.d.x), off = (p: P2) => (p.x - s0.a.x) * n.x + (p.y - s0.a.y) * n.y, run = [s0];
  // Aradaki dayanan duvarın kalınlığı kadar boşluk (T) aynı kenarı bölmez.
  for (let k = 0; k < run.length; k++) for (const x of eds) if (!run.includes(x) && !x.round && Math.abs(off(x.a)) < 0.5 && Math.abs(off(x.b)) < 0.5 && Math.min(dist(x.a, run[k].a), dist(x.a, run[k].b), dist(x.b, run[k].a), dist(x.b, run[k].b)) < 700) run.push(x);
  const pts = new Set(run.flatMap(x => [x.ka, x.kb])), ends: DragRun['ends'] = [];
  for (const p of run.flatMap(x => [x.a, x.b])) {
    if (ends.some(q => dist(q.p, p) < 0.05)) continue;
    const meet = eds.filter(x => !run.includes(x) && (dist(x.a, p) < 0.05 || dist(x.b, p) < 0.05)), keys = ents.flatMap(e => ctrlPoints(e).flatMap((q, i) => (dist(q, p) < 0.05 ? [ptKey(e.id, i)] : [])));
    keys.forEach(k => pts.add(k));
    ends.push({ p, keys, dir: meet.find(x => !x.round && Math.abs(x.d.x * n.x + x.d.y * n.y) > DEG10)?.d ?? null });
  }
  return { o: s0.a, n, pts, ends };
}
/** Duvar boyu yazıldı: serbest ucu (yoksa sonu) duvar doğrultusunda gider; o uçtaki duvar dönmez, kendine paralel kayar. Yazılan boy kilit değildir. */
function setWallRun(id: string, j: number, v: number): boolean {
  const st = useDraft.getState(), on = st.entities.filter(e => e.plane === st.activePlane && !e.ref && !e.cl), e = on.find(x => x.id === id), g = e && segsOf(e)[j];
  if (!e || !g || g.sw) return false;
  const cp = ctrlPoints(e), at = (p: P2) => on.flatMap(x => segsOf(x).flatMap((s, k) => { const c = ctrlPoints(x); return !(x.id === id && k === j) && (dist(c[s.a], p) < 0.05 || dist(c[s.b], p) < 0.05) ? [{ id: x.id, k }] : []; }));
  const back = !at(cp[g.a]).length && at(cp[g.b]).length > 0, from = back ? cp[g.b] : cp[g.a], to = back ? cp[g.a] : cp[g.b], L = dist(from, to), d = v - L;
  if (L < 1e-6) return false;
  const u = pt((to.x - from.x) / L, (to.y - from.y) / L), goal = pt(to.x + u.x * d, to.y + u.y * d), run = at(to).map(x => dragRun(on, x.id, x.k)).find(r => r && Math.abs(u.x * r.n.x + u.y * r.n.y) > DEG10) ?? null;
  const pts = new Set(on.flatMap(x => ctrlPoints(x).flatMap((p, i) => (dist(p, to) < 0.05 ? [ptKey(x.id, i)] : []))));
  useDraft.setState({ entities: dragMove(st.entities, st.activePlane, { from: to, run, pts, at: to }, goal, 0, true, true), undoStack: [...st.undoStack.slice(-49), st.entities], redoStack: [] });
  return true;
}
function dragMove(base: Entity[], plane: string, g: { from: P2; run: DragRun | null; pts: Set<string>; at: P2 }, to: P2, tol: number, fine: boolean, /** tam değer: yuvarlama ve hiza yok */ exact = false): Entity[] {
  const on = base.filter(e => e.plane === plane && !e.ref), step = (v: number) => (exact ? v : fine ? Math.round(v) : Math.round(v / 10) * 10), move = new Map<string, P2>();
  const moving = g.run?.pts ?? g.pts, rest = on.flatMap(e => ctrlPoints(e).flatMap((p, i) => (moving.has(ptKey(e.id, i)) ? [] : [p])));
  /** `v`ye tolerans içinde en yakın değer. */
  const near = (v: number, vals: number[]) => { let b: number | null = null; for (const x of vals) if (Math.abs(x - v) <= tol && (b === null || Math.abs(x - v) < Math.abs(b - v))) b = x; return b; };
  if (g.run) {
    const { o, n, ends } = g.run, along = (p: P2) => (p.x - o.x) * n.x + (p.y - o.y) * n.y, raw = (to.x - g.from.x) * n.x + (to.y - g.from.y) * n.y;
    const d = fine ? step(raw) : near(raw, [0, ...rest.map(along)]) ?? step(raw);
    for (const q of ends) { const k = q.dir ? d / (q.dir.x * n.x + q.dir.y * n.y) : 0, p = q.dir ? pt(q.p.x + q.dir.x * k, q.p.y + q.dir.y * k) : pt(q.p.x + n.x * d, q.p.y + n.y * d); q.keys.forEach(x => move.set(x, p)); }
  } else {
    const q = pt(g.at.x + to.x - g.from.x, g.at.y + to.y - g.from.y);
    // Hiza: kendi eski yeri ve komşu uçlar (düz duvar düz kalsın), sonra öteki noktalar; hizalı eksende öteki koordinat o noktadan 10 mm adımla.
    const next = on.flatMap(e => { const cp = ctrlPoints(e); return segsOf(e).flatMap(s => { const a = moving.has(ptKey(e.id, s.a)), b = moving.has(ptKey(e.id, s.b)); return a !== b ? [cp[a ? s.b : s.a]] : []; }); });
    const hit = fine ? undefined : rest.find(p => dist(p, q) <= tol), pickX = near(q.x, next.map(p => p.x)) ?? near(q.x, [g.at.x, ...rest.map(p => p.x)]), pickY = near(q.y, next.map(p => p.y)) ?? near(q.y, [g.at.y, ...rest.map(p => p.y)]);
    const from = (v: number, axis: 'x' | 'y') => { const r = next.find(p => Math.abs((axis === 'x' ? p.y - (pickY ?? NaN) : p.x - (pickX ?? NaN))) < 0.01); return r ? r[axis] + step(v - r[axis]) : step(v); };
    const p = hit ?? (fine ? pt(step(q.x), step(q.y)) : pt(pickX ?? from(q.x, 'x'), pickY ?? from(q.y, 'y'))), d = pt(p.x - g.at.x, p.y - g.at.y);
    for (const e of on) ctrlPoints(e).forEach((c, i) => { const k = ptKey(e.id, i); if (g.pts.has(k)) move.set(k, pt(c.x + d.x, c.y + d.y)); });
  }
  return base.map(e => {
    const cp = ctrlPoints(e);
    if (e.plane !== plane || e.ref || !cp.some((_, i) => move.has(ptKey(e.id, i)))) return e;
    const out = { ...e, ...withCtrl(stripEnt(e), cp.map((p, i) => move.get(ptKey(e.id, i)) ?? p)) } as Entity;
    delete out.sd; delete out.sa;   // elle taşınan çizimde yazılı ölçü kalmaz
    return out;
  });
}

export const DraftLayer: React.FC = () => {
  const camera = useThree(s => s.camera), gl = useThree(s => s.gl), size = useThree(s => s.size), controls = useThree(s => s.controls) as unknown as OrbitLike;
  const shapes = useAppStore(s => s.shapes), ortho = useAppStore(s => s.orthoMode), snapSettings = useAppStore(s => s.snapSettings);
  const bodyPreview = useDraft(s => s.bodyPreview);
  const drawShapes = useMemo(() => withBodyPreview(shapes, bodyPreview), [shapes, bodyPreview]);   // yakalama / referans kenarları sahnede görünenden okunur
  const snapOn = useAppStore(s => s.snapEnabled);
  const planes = useDraft(s => s.planes), activeId = useDraft(s => s.activePlane), entities = useDraft(s => s.entities), selection = useDraft(s => s.selection);
  const hoverId = useDraft(s => s.hoverId), preview = useDraft(s => s.preview), cursor = useDraft(s => s.cursor), cmd = useDraft(s => s.cmd);
  const planePick = useDraft(s => s.planePick), dynOn = useDraft(s => s.aids.dyn), iso = useDraft(s => s.isolate), candTick = useDraft(s => s.planeCandidate);
  const face = useDraft(s => s.face), apply = useDraft(s => s.apply), psel = useDraft(s => s.psel), pseg = useDraft(s => s.pseg), inSession = useDraft(s => !!s.session), wallsOn = useDraft(s => !!s.session?.walls), topOn = useDraft(s => !!s.session?.top);
  const around = useDraft(s => s.around), make = useDraft(s => s.make), refLine = useDraft(s => s.refLine), panelOpen = useDraft(s => s.panelOpen), hostRev = useSpaceRev();
  const tilePeek = useAppStore(s => s.panelPickHover);   // aday şeridinde üzerine gelinen resim
  const [wpp, setWpp] = useState(1);
  const [hoverFace, setHoverFace] = useState<FacePick | null>(null);
  const [hseg, setHseg] = useState<string | null>(null);   // Parametric kip: imlecin altındaki kenar ("nesneId:kenar")
  // Etkin yüzün çerçevesi (ölçü + formül değişkenleri) depoda güncel tutulur: düzlem ya da hedefin geometrisi değişince yeniden okunur.
  useEffect(() => { void syncFace(); }, [activeId, planes, shapes, hostRev]);
  const cand = planePick && candTick ? candidate : null;
  useEffect(() => useAppStore.subscribe(followStripPick), []);
  useEffect(() => { if (!planePick) { setHoverFace(null); dropPrePick(); clearCandidates(); } }, [planePick]);   // Esc / komut başlatma seçimi kapatırsa ön izolasyon ve aday şeridi de kalkar
  // Hedef (panel / gövde) silinirse düzenleme oturumu, izolasyon ve o yüzün düzlemi düşer.
  useEffect(() => {
    const st = useDraft.getState(), gone = (id: string) => !shapes.some(s => s.id === id);
    if (st.session?.bend && gone(st.session.targetId)) void finishBendLine(false);
    else if (st.session && !st.session.space && !st.session.walls && !st.session.top && gone(st.session.targetId)) {
      takeEntities(st.session.planeId); setSketchSuppressed(null); setSession(null); dropBodyPreview();
      if (applyBeforeEdit) { setApply(applyBeforeEdit); applyBeforeEdit = null; }
    } else if (previewSrc && st.session?.targetId === previewSrc.shapeId) {
      // Oturum sürerken gövde başka yoldan değiştiyse (ölçü, başka adım) önizleme yeni gövdeden yeniden kurulur.
      const cur = shapes.find(s => s.id === previewSrc!.shapeId);
      if (cur && cur.geometry !== previewSrc.geometry) void refreshBodyPreview(previewSrc.shapeId, previewSrc.featureId);
    }
    if (st.isolate && gone(st.isolate.targetId)) setIsolate(null);
    const pl = st.planes.find(p => p.id === st.activePlane);
    if (pl?.kind === 'face' && pl.shapeId && gone(pl.shapeId)) leaveFace();
  }, [shapes]);
  // Duvar / kolon / kiriş silinirse (ya da geri alınırsa) üzerindeki çizim oturumu ve düzlemi düşer.
  useEffect(() => {
    const st = useDraft.getState(), pl = st.planes.find(p => p.id === st.activePlane);
    if (st.session?.space && !spaceHost(st.session.targetId)?.feats.some(f => f.id === st.session!.featureId)) closeSpaceSession(false);
    else if (st.session?.top && !topPlan().has()) finishTopOutline(false);
    else if (pl?.spaceId && !spaceHost(pl.spaceId)) leaveFace();
  }, [hostRev]);

  const matrices = useMemo(() => new Map(planes.map(p => [p.id, planeMatrix(p, shapes)])), [planes, shapes, hostRev]);   // eslint-disable-line react-hooks/exhaustive-deps
  const activeM = matrices.get(activeId) ?? IDENT;
  const activeInv = useMemo(() => activeM.clone().invert(), [activeM]);
  const activeXf = useMemo(() => xfOf(activeM), [activeM]);
  const selSet = useMemo(() => new Set(selection), [selection]);
  const byPlane = useMemo(() => {
    const m = new Map<string, Entity[]>();
    for (const e of entities) { const l = m.get(e.plane); if (l) l.push(e); else m.set(e.plane, [e]); }
    return m;
  }, [entities]);

  // Ortho ve nesne yakalama uygulama geneli ayardır (store) — çizim sürücüsüne yansıtılır.
  useEffect(() => { setAids({ ortho: ortho === OrthoMode.ON, osnap: snapOn, snaps: snapSettings as unknown as Record<SnapKind, boolean> }); }, [ortho, snapOn, snapSettings]);
  const busy = !!cmd;
  // Yakalama kaynağı yalnız GÖRÜNEN şekillerin kenarlarıdır (izolasyonda hedef panel / gövde).
  const activePl = planes.find(q => q.id === activeId), standing = !!activePl?.free && activePl.free === 'view' && !activePl.frame;
  // Çizimin gerisi gizliyken (Isolate) sahnenin nesneleri yakalanmaz; ön / yan görünüşte zemin çizgisi de yakalanır.
  useEffect(() => {
    const alone = around === 'solo' && !iso, hosts = alone || iso ? [] : spaceHosts();
    setExtraSnap(!busy || activePl?.frame ? [] : [...(alone ? [] : planeEdges(activeInv, visibleShapes(drawShapes, iso), drawShapes)), ...hosts.flatMap(h => meshEdges(h.geo, activeInv.clone().multiply(h.m))), ...(standing ? [FLOOR_LINE] : [])]);
  }, [busy, activeInv, drawShapes, iso, around, standing, hostRev, activePl?.frame]);
  // Etkin yüzün sahibinin o düzlemdeki KENDİ kenarları: referans kenar olarak seçilebilir (setRefEdges — değiştirilemez, adıma girmez),
  // çizgilerin köken rengi ve sonuç taramasındaki yüz bölgesi de bunlardan okunur.
  const faceLines = useMemo(() => {
    const pl = planes.find(q => q.id === activeId), sp = spaceHost(pl?.spaceId);
    if (pl?.frame) return frameLines(pl.frame.w, pl.frame.h);
    if (sp) return meshEdges(sp.geo, activeInv.clone().multiply(sp.m));
    const host = pl?.kind === 'face' ? drawShapes.find(x => x.id === pl.shapeId) : undefined;
    return host ? planeEdges(activeInv, [host], drawShapes) : NO_LINES;
  }, [activeId, planes, activeInv, drawShapes, hostRev]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setRefEdges(faceLines === NO_LINES ? null : activeId, faceLines); }, [activeId, faceLines, entities]);   // entities: çizime katılan / silinen kenar için referanslar yeniden süzülür
  const kind = cmd?.kind ?? null;
  useEffect(() => {
    gl.domElement.style.cursor = planePick ? 'copy' : kind ? (kind === 'pick' ? PICKBOX_CURSOR : 'crosshair') : hseg ? 'pointer' : '';
    return () => { gl.domElement.style.cursor = ''; };
  }, [gl, planePick, kind, hseg]);

  const live = useRef({ camera, size, controls, shapes, matrices, activeM, activeInv, hostRev });
  live.current = { camera, size, controls, shapes, matrices, activeM, activeInv, hostRev };
  useEffect(() => {
    viewPlaneFn = () => {
      const L = live.current, st = useDraft.getState(), pl = st.planes.find(p => p.id === st.activePlane) ?? GROUND_PLANE;
      // Düzlem matrisinin sütunları: X, Y (yukarı) ve normal — dünya koordinatında.
      const n = new THREE.Vector3(0, 0, 1).transformDirection(L.activeM), up = new THREE.Vector3(0, 1, 0).transformDirection(L.activeM);
      const on = st.entities.filter(e => e.plane === pl.id);
      let target: THREE.Vector3, extent = 1200;
      if (on.length) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const e of on) for (const p of tessellate(e)) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
        target = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, 0).applyMatrix4(L.activeM); extent = Math.max(x1 - x0, y1 - y0, 200);
      } else {
        // Çizim yoksa: bakılan nokta düzleme izdüşürülür, uzaklık korunur.
        const t = L.controls?.target.clone() ?? new THREE.Vector3();
        const loc = t.clone().applyMatrix4(L.activeInv); loc.z = 0;
        target = loc.applyMatrix4(L.activeM);
        extent = Math.max(200, L.camera.position.distanceTo(t) * 0.5);
      }
      flyTo(L.camera, L.controls, target, n, up, extent, L.size.height, null, viewInset(gl.domElement), toOrtho);
    };
    revealFn = () => {
      const L = live.current, st = useDraft.getState(), q = new THREE.Vector3();
      let out = false, any = false;
      for (const e of st.entities) {
        if (e.plane !== st.activePlane || e.ref) continue;
        for (const p of ctrlPoints(e)) { any = true; q.set(p.x, p.y, 0).applyMatrix4(L.activeM).project(L.camera); if (Math.abs(q.x) > 0.97 || Math.abs(q.y) > 0.97) out = true; }
      }
      if (any && out) viewPlaneFn?.();
    };
    sceneApi.fly = (c, n, up, extent) => { const L = live.current; flyTo(L.camera, L.controls, c, n, up, extent, L.size.height, null, viewInset(gl.domElement), toOrtho); };
    sceneApi.pose = () => {
      const L = live.current;
      return L.controls?.target ? { pos: L.camera.position.clone(), target: L.controls.target.clone(), up: L.camera.up.clone(), zoom: (L.camera as THREE.OrthographicCamera).zoom ?? 1, ortho: !!(L.camera as THREE.OrthographicCamera).isOrthographicCamera } : null;
    };
    sceneApi.seen = () => { const L = live.current; return L.controls?.target ? (worldPerPixel(L.camera, L.size.height, L.controls.target) * L.size.height) / 1.6 : 0; };
    // Yüzden çıkış: otomatik ortografiğe girildiyse önce perspektife dönülür (kamera nesnesi değişir → iki kare beklenir), sonra eski yere.
    sceneApi.restore = p => {
      const go = () => { const L = live.current; flyTo(L.camera, L.controls, p.target, p.pos.clone().sub(p.target), p.up, 0, L.size.height, { dist: p.pos.distanceTo(p.target), zoom: p.zoom }); };
      const sw = p.ortho ? undefined : (window as any).__cameraAuto?.('persp') as Promise<void> | undefined;   // zaten ortografikse (üstten görünüş) öyle kalır
      if (sw) void sw.then(() => requestAnimationFrame(() => requestAnimationFrame(go))); else go();
    };
    return () => { viewPlaneFn = null; revealFn = null; sceneApi.fly = null; sceneApi.pose = null; sceneApi.restore = null; sceneApi.seen = null; };
  }, []);

  // Fare: pencere düzeyinde yakalama aşaması — komut etkinken tıklama gövde/panel işleyicilerine ve yörünge kontrolüne ULAŞMAZ.
  useEffect(() => {
    const el = gl.domElement, rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let rightDown: { x: number; y: number } | null = null, swallow = false, inside = false;
    const rayOf = (e: MouseEvent) => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, live.current.camera);
      return rc.ray;
    };
    const inViewCube = (e: MouseEvent) => overViewCube(el, e);
    const tolAt = (world: THREE.Vector3) => PICK_PX * worldPerPixel(live.current.camera, live.current.size.height, world);
    const onActive = (e: MouseEvent) => {
      const L = live.current, h = rayOnPlane(rayOf(e), L.activeM, L.activeInv);
      return h ? { p: h.p, tol: tolAt(h.world) * (useTouch.getState().on ? 1.7 : 1), world: h.world } : null;   // parmak ucu fareden kalındır
    };
    /** Boşta tıklama: hangi düzlemde olursa olsun imlecin altındaki çizim nesnesi. */
    const pickAny = (e: MouseEvent): string | null => {
      const L = live.current, st = useDraft.getState(), ray = rayOf(e);
      let best: string | null = null, bt = Infinity;
      for (const pl of st.planes) {
        if (pl.id !== st.activePlane) continue;   // yalnız etkin yüzün çizimi seçilir (gizli yüzler, zemin)
        const m = L.matrices.get(pl.id), on = st.entities.filter(x => x.plane === pl.id);
        if (!m || !on.length) continue;
        const h = rayOnPlane(ray, m, m.clone().invert());
        if (!h || h.t >= bt) continue;
        const tol = tolAt(h.world);
        let hit: string | null = null, bd = tol;
        for (const x of on) { const d = closestOn(x, h.p).d; if (d <= bd) { bd = d; hit = x.id; } }
        if (hit) { best = hit; bt = h.t; }
      }
      return best;
    };
    /** Komut nokta beklerken imlecin altındaki SAHNE noktası (modül, panel, duvar, kolon, kiriş köşesi / ortası / merkezi) düzleme izdüşürülür. */
    let srcs: { rev: number; list: Src[] } | null = null;
    const sceneSnap = (e: MouseEvent): SceneSnap | null => {
      const st = useDraft.getState();
      if (!wantsPoint() || (st.around === 'solo' && !st.isolate) || st.planes.some(p => p.id === st.activePlane && !!p.frame)) return null;
      const L = live.current, r = el.getBoundingClientRect(), ray = rayOf(e).clone(), R = rctx();
      if (!srcs || srcs.rev !== L.hostRev) srcs = { rev: L.hostRev, list: spaceHosts().map(h => srcOfMesh(h.id, h.geo, h.m)) };
      const hit = scan({ x: e.clientX - r.left, y: e.clientY - r.top, ray, view: { cam: L.camera, w: r.width, h: r.height } }, st.isolate ? R : { ...R, srcs: [...R.srcs, ...srcs.list] }, st.aids.snaps, null, 'line');
      const on = (p: THREE.Vector3): P2 => { const q = p.clone().applyMatrix4(L.activeInv); return { x: q.x, y: q.y }; };
      const c = hit.curve?.c, a = c?.t === 'l' ? on(c.a) : null, b = c?.t === 'l' ? on(c.b) : null;
      return { hit: hit.snap ? { p: on(hit.snap.p), kind: hit.snap.kind, at: arr3(hit.snap.p) } : null, lines: a && b && dist(a, b) > 0.05 ? [{ t: 'line', a, b }] : [] };
    };
    /** Serbest düzlem ya da duvar / kolon / kiriş yüzü: tık sahnedeki modülleri seçmez, çizime aittir. */
    const lone = (st: ReturnType<typeof useDraft.getState>) => { const pl = st.planes.find(p => p.id === st.activePlane); return !!st.panelOpen && !!(pl?.free || pl?.spaceId); };
    const stop = (e: Event) => { e.stopPropagation(); };
    const onMove = (e: PointerEvent) => {
      if (drag && (drag.on || !pressStill(press, e))) { if (!drag.on) { drag.on = true; setHseg(null); setPHover(null); } dragTo(e); stop(e); return; }
      if (e.target !== el) { if (inside) { inside = false; pointerLeave(); setHseg(null); } return; }
      const st = useDraft.getState();
      // Yüz seçimi: imlecin altındaki yüz hafifçe vurgulanır (tıklanınca aday olur).
      if (st.planePick) {
        if (e.buttons !== 0) return;
        const c = inViewCube(e) ? null : faceCandidates(rayOf(e), live.current.shapes, st.isolate, pickOnly, 1)[0] ?? null;
        setHoverFace(prev => (prev?.key === c?.key ? prev : c));
        if (!inViewCube(e)) stop(e);
        return;
      }
      // Drawing paneli kapalıyken çizim nesneleri imlece tepki vermez.
      if (!st.cmd && (!st.entities.length || !st.panelOpen)) { if (st.hoverId) pointerLeave(); return; }
      const h = onActive(e);
      if (!h) return;
      // Seçim varken imlecin altındaki yüz referansı (kenar / orta çizgi) vurgulanır.
      // Kenar seçiliyken yüz referansları kapalıdır (görünmeyen çizgiye bağlanılmasın).
      if (!st.cmd && st.face?.planeId === st.activePlane && e.buttons === 0) {
        const overPt = pointAt(h.p, h.tol), sg = overPt ? null : segmentAt(h.p, h.tol);
        const hs = sg && sg.j >= 0 ? ptKey(sg.id, sg.j) : null;
        setHseg(prev => (prev === hs ? prev : hs));
        const r = paramTargets(st).length && !st.pseg && !overPt && !sg ? faceRefAt(h.p, h.tol, st.face) : null;
        setPHover(r ? refKey(r) : null);
      } else if (e.buttons === 0) setHseg(prev => (prev === null ? prev : null));
      inside = true;
      const w = tolAt(h.world) / PICK_PX;
      setWpp(prev => (Math.abs(w - prev) / prev > 0.12 ? w : prev));
      pointerMove(h.p, h.tol, e.shiftKey, e.ctrlKey || e.metaKey, e.buttons === 0 ? sceneSnap(e) : null);
      if (st.cmd && e.buttons === 0 && !inViewCube(e)) stop(e);   // komut sırasında gövde hover efektleri tetiklenmesin
    };
    /* TIK ≠ SÜRÜKLEME (Geometry): sol tuş basılınca yalnız yer tutulur; oynamadan bırakılırsa `onTap` (yüz adayı · komut noktası · seçim), sürüklenirse
       görünüm döner. Basış sahne nesnelerine gitmez: komutta / yüz seçiminde hep, boştayken yalnız imlecin altında çizim nesnesi varsa. */
    let press: PressAt | null = null;
    /* NOKTA / KENAR SÜRÜKLEME — referanssız çizimde ve duvar planında (yüzde noktalar kenara bağlıdır, orada ölçüyle taşınır): nokta serbest gider,
       komşu noktalarla hizada ve 10 mm adımla durur (Shift: 1 mm, hizasız); kenar kendine dik kayar, komşu kenarlar doğrultusunu korur. */
    let drag: { from: P2; base: Entity[]; run: DragRun | null; pts: Set<string>; at: P2; on: boolean } | null = null;
    const dragStart = (h: { p: P2; tol: number }): boolean => {
      const st = useDraft.getState();
      if (!st.face?.free || st.face.planeId !== st.activePlane) return false;
      const key = pointAt(h.p, h.tol), sg = key ? null : segmentAt(h.p, h.tol), on = st.entities.filter(x => x.plane === st.activePlane && !x.ref && !x.cl);
      if (key) {
        const [id, i] = splitSegKey(key), e = on.find(x => x.id === id), at = e && ctrlPoints(e)[i];
        if (!at) return false;
        // Aynı yerdeki uçlar birlikte gider; seçili noktalardan biri tutulduysa seçilenlerin tümü.
        const pts = new Set(st.psel.includes(key) ? st.psel : [key]);
        for (const x of on) ctrlPoints(x).forEach((p, k) => { if (dist(p, at) < 0.05) pts.add(ptKey(x.id, k)); });
        drag = { from: h.p, base: st.entities, run: null, pts, at, on: false };
      } else if (sg && sg.j >= 0) {
        const run = dragRun(on, sg.id, sg.j);
        if (!run) return false;
        drag = { from: h.p, base: st.entities, run, pts: new Set(), at: h.p, on: false };
      }
      return !!drag;
    };
    const dragTo = (e: PointerEvent) => {
      const h = drag && onActive(e);
      if (drag && h) useDraft.setState({ entities: dragMove(drag.base, useDraft.getState().activePlane, drag, h.p, h.tol, e.shiftKey) });
    };
    const dragEnd = (keep: boolean) => {
      if (!drag) return;
      const { base } = drag; drag = null;
      if (keep) useDraft.setState(s => ({ undoStack: [...s.undoStack.slice(-49), base], redoStack: [] })); else useDraft.setState({ entities: base });
    };
    const onDown = (e: PointerEvent) => {
      if (drag?.on) dragEnd(false);
      drag = null;
      swallow = false; press = null;
      if (e.target !== el || inViewCube(e)) return;
      if (e.button === 2) { rightDown = { x: e.clientX, y: e.clientY }; return; }
      if (e.button !== 0) return;
      const st = useDraft.getState();
      if (st.planePick || commandActive()) { press = pressStart(e); return; }
      const grab = st.panelOpen ? onActive(e) : null;
      if (grab && dragStart(grab)) { press = pressStart(e); stop(e); return; }   // tutamak basışı kamerayı döndürmez
      if (lone(st)) { press = pressStart(e); return; }
      if (!st.entities.length || !st.panelOpen) return;
      const pts = st.face?.planeId === st.activePlane, h = pts ? onActive(e) : null;
      const over = pts ? !!h && (!!pointAt(h.p, h.tol) || !!segmentAt(h.p, h.tol) || (paramTargets(st).length > 0 && !st.pseg && !!st.face && !!faceRefAt(h.p, h.tol, st.face))) : !!pickAny(e);
      press = pressStart(e, over);
    };
    /** Sürüklenmeden bırakılan sol tık. Dönen: tık bu katmanda tüketildi (ardından gelen `click` yutulur). */
    const onTap = (e: PointerEvent): boolean => {
      const st = useDraft.getState();
      // Yüz seçimi: tık, altındaki yüzleri dolabın yanındaki şeritte resimleriyle gösterir ve en öndekini vurgular; aynı noktaya yeniden tık
      // (ya da bir resme tık) sonraki yüze geçer. Onay: seçili resme tık / sağ tık / Enter / ✓. Boşluğa tık şeridi kapatır.
      if (st.planePick) {
        const list = faceCandidates(rayOf(e), live.current.shapes, st.isolate, pickOnly);
        if (!list.length && !candidate && !pickOnly && roomOpen()) { beginFree(); return true; }   // hiçbir şey seçili değilken boş yere tık = referanssız çizim
        if (!list.length && !pickOnly) { candidate = null; setPlaneCandidate(null); }   // boş yere tık seçimi bırakır (ikincisi serbest çizim)
        if (!list.length) { clearCandidates(); return true; }
        const keys = list.map(c => c.key).join('|');
        const again = !!pickSpot && pickSpot.keys === keys && Math.hypot(e.clientX - pickSpot.x, e.clientY - pickSpot.y) < 12;
        const idx = again ? (pickSpot!.idx + 1) % list.length : 0;
        pickSpot = { x: e.clientX, y: e.clientY, idx, keys };
        showCandidates(list, idx);
        return true;
      }
      if (commandActive()) {
        const h = onActive(e);
        // Parmak: ölçü yazılıysa dokunulan yer YÖNDÜR, nokta yazılan uzaklığa konur (farede: imleçle yön göster, Enter).
        if (h && e.pointerType === 'touch' && st.typed && st.cursor?.base) { pointerMove(h.p, h.tol, e.shiftKey, false, sceneSnap(e)); sendKey('Enter'); return true; }
        if (h) pointerClick(h.p, h.tol, e.shiftKey, e.ctrlKey || e.metaKey, sceneSnap(e));
        return true;
      }
      if (!st.entities.length || !st.panelOpen) return lone(st);
      // Tutamak = o nokta · çizim kenarı = iki ucu (Shift / Ctrl ekler) · seçim varken yüz kenarı / orta çizgisi = bağla · boşluk = seçimi bırak.
      if (st.face?.planeId === st.activePlane) {
        const h = onActive(e), add = e.shiftKey || e.ctrlKey || e.metaKey;
        if (h) {
          const key = pointAt(h.p, h.tol);
          if (key) { togglePoint(key, add); return true; }
          const seg = segmentAt(h.p, h.tol);
          if (seg) { selectPoints(seg.keys, seg.id, add, seg.j); return true; }
          const tg = paramTargets(st), r = tg.length && !st.pseg ? faceRefAt(h.p, h.tol, st.face) : null;
          if (r) {
            if (r.x) setPointPrefs(tg, 'x', { k: r.x });
            if (r.y) setPointPrefs(tg, 'y', { k: r.y });
            return true;
          }
        }
        if (st.selection.length || st.psel.length) selectEntity(null);
        return lone(st);
      }
      const id = pickAny(e);
      if (id) { selectEntity(id, e.shiftKey); return true; }
      if (st.selection.length) selectEntity(null);
      return lone(st);
    };
    const onUp = (e: PointerEvent) => {
      if (e.button === 0 && drag) { const on = drag.on; if (on) { dragEnd(Math.abs(e.clientX) < 90000); press = null; swallow = true; stop(e); return; } drag = null; }   // uzağa düşen bırakış: parmak hareketi iptal edildi (Input)
      if (e.button === 0) { const still = pressStill(press, e); press = null; if (still && onTap(e)) swallow = true; }
      if (e.button === 2 && rightDown) {
        const still = Math.hypot(e.clientX - rightDown.x, e.clientY - rightDown.y) < 5;
        rightDown = null;
        if (still && (commandActive() || useDraft.getState().planePick)) enterKey();
      }
    };
    const onClick = (e: MouseEvent) => { if (swallow) { stop(e); swallow = false; } };
    return listen(window, { pointermove: onMove, pointerdown: onDown, pointerup: onUp, click: onClick }, true);
  }, [gl]);

  // Ortografik görünümde ölçek imleçten bağımsızdır: yakınlaştırma / kamera uçuşu bitince etiket aralıkları fare oynamadan da güncellenir.
  const zoomSeen = useRef(0);
  useFrame(() => {
    const o = camera as THREE.OrthographicCamera;
    if (!o.isOrthographicCamera || o.zoom === zoomSeen.current) return;
    zoomSeen.current = o.zoom;
    const w = worldPerPixel(camera, size.height, activeXf.position);
    setWpp(prev => (Math.abs(w - prev) / prev > 0.12 ? w : prev));
  });
  const toWorld = (p: P2) => new THREE.Vector3(p.x, p.y, 0).applyMatrix4(activeM);
  const activeEnts = useMemo(() => (byPlane.get(activeId) ?? []).filter(e => !e.ref), [byPlane, activeId]);
  const solidEnts = useMemo(() => (activeEnts.some(e => e.cl) ? activeEnts.filter(e => !e.cl) : activeEnts), [activeEnts]);
  const clSel = useMemo(() => new Set(activeEnts.filter(e => e.cl && selSet.has(e.id)).map(e => e.id)), [activeEnts, selSet]);
  const paramFace = face && face.planeId === activeId && activeEnts.length ? face : null;
  // Sonuç taraması uygulanacak nesneleri gösterir (applySketch ile aynı kural: applySet).
  const resultEnts = useMemo(() => applySet(activeEnts, id => selSet.has(id), inSession), [activeEnts, selSet, inSession]);
  const peek = planePick && tilePeek ? pickList.find(c => c.key === tilePeek) ?? null : null;
  const targets = useMemo(() => new Set(paramFace ? paramTargets({ entities, activePlane: activeId, psel, selection }) : []), [paramFace, entities, activeId, psel, selection]);
  // Komut yokken nesne bütün olarak vurgulanmaz: seçim ve imleç KENAR düzeyindedir (ParamOverlay çizer).
  const edgeMode = !!paramFace && !busy;
  const showUcs = activeId !== GROUND_PLANE.id && !planePick;   // zeminde / yüz seçerken eksen işareti yok (panel kapanınca yüzden çıkılır → kalkar)
  const track = cursor?.track, trackLen = wpp * 6000;
  return (
    <>
      {planes.map(pl => {
        const m = matrices.get(pl.id), ents = byPlane.get(pl.id);
        if (iso && pl.kind === 'face' && pl.shapeId !== iso.targetId) return null;   // izolasyonda gizlenen şeklin yüzündeki çizim de gizlenir
        // Yüzden çıkınca o yüzde kalan (uygulanmamış) çizim sahnede durmaz, tıklamayı da çalmaz; aynı yüze girince geri gelir.
        // Serbest çizim (zemin / görünüş) ise yarım kaldıysa Sketch paneli açıkken soluk görünür — panelden yeniden açılır.
        const off = pl.kind === 'face' && pl.id !== activeId;
        if (off && !(pl.free && !pl.frame && panelOpen && activeId === GROUND_PLANE.id)) return null;
        return m && ents?.length ? <PlaneEntities key={pl.id} matrix={m} ents={ents} faceLines={pl.id === activeId ? faceLines : NO_LINES} over={!!pl.free || !!pl.spaceId} dim={off}
          selection={off ? NO_SEL : edgeMode ? clSel : selSet} hoverId={off || (edgeMode && !ents.some(e => e.cl && e.id === hoverId)) ? null : hoverId} /> : null;
      })}
      {showUcs && !wallsOn && <UcsIcon matrix={activeM} />}
      {standing && (
        <group position={activeXf.position} quaternion={activeXf.quaternion}><DLine s={FLOOR_LINE} color={COL.floor} width={1.2} order={16} depth={false} opacity={0.45} /></group>
      )}
      {showUcs && resultEnts.length > 0 && !wallsOn && !topOn && !activePl?.frame && (
        <group position={activeXf.position} quaternion={activeXf.quaternion} scale={activeXf.scale}>
          <ResultPreview ents={resultEnts} faceLines={faceLines} apply={activePl?.free ? BODY_APPLY : apply} />
          {activePl && (activePl.free || (activePl.spaceId && apply.op === 'body')) && <BodyGhost ents={resultEnts} depth={bodyDepth(activePl, make)} />}
        </group>
      )}
      {/* Komut sürerken (trim, ofset…) tutamaklar ve bağ çizgileri GİZLİDİR — yalnız çizim ve panel kenarları görünür. */}
      {paramFace && !planePick && !busy && (
        <group position={activeXf.position} quaternion={activeXf.quaternion} scale={activeXf.scale}>
          <group position={[0, 0, LIFT]}>
            <ParamOverlay ents={solidEnts} face={paramFace} targets={targets} wpp={wpp} pseg={pseg} hseg={hseg} walls={wallsOn} all={topOn} />
          </group>
        </group>
      )}
      {planePick && hoverFace && hoverFace.key !== cand?.key && hoverFace.key !== peek?.key && <FaceGlow pick={hoverFace} tone="hover" />}
      {peek && peek.key !== cand?.key && <FaceGlow pick={peek} tone="peek" />}
      {cand && <FaceGlow pick={cand} tone="pick" />}
      {busy && (
        <group position={activeXf.position} quaternion={activeXf.quaternion} scale={activeXf.scale}>
          <group position={[0, 0, LIFT]}>
            {track && <DLine s={{ t: 'line', a: track.from, b: { x: track.from.x + Math.cos(track.ang) * trackLen, y: track.from.y + Math.sin(track.ang) * trackLen } }}
              color={COL.track} width={1} dash={wpp * 2.5} order={1001} depth={false} opacity={0.75} />}
            {preview.map((g, i) => {
              if (g.t === 'box') {
                const w = g.b.x - g.a.x, h = g.b.y - g.a.y;
                return (
                  <group key={i}>
                    <mesh position={[g.a.x + w / 2, g.a.y + h / 2, 0]} renderOrder={1000}>
                      <planeGeometry args={[Math.abs(w) || 1e-6, Math.abs(h) || 1e-6]} />
                      <meshBasicMaterial color={g.crossing ? '#16a34a' : '#2563eb'} transparent opacity={0.1} depthTest={false} depthWrite={false} side={THREE.DoubleSide} />
                    </mesh>
                    <DLine s={g} color={g.crossing ? '#15803d' : '#1d4ed8'} width={1.2} dash={g.crossing ? wpp * 4 : 0} order={1002} depth={false} />
                  </group>
                );
              }
              const st = GEO_STYLE[g.style ?? 'ghost'], guide = refLine && (g.style ?? 'ghost') === 'ghost' && commandById(cmd?.id ?? '')?.group === 'draw';
              return <DLine key={i} s={g} color={guide ? COL.guide : st.color} width={st.width} dash={st.dash * wpp} order={1002} depth={false} />;
            })}
          </group>
        </group>
      )}
      {/* Düzlemin dışındaki bir nesneden yakalanan nokta: işaret nesnenin üstünde, kesikli çizgi düzleme indiği yeri gösterir. */}
      {busy && cursor?.at && toWorld(cursor.p).distanceTo(toVector3(cursor.at)) > 1 && (
        <Line points={[cursor.at, arr3(toWorld(cursor.p))]} color={COL.track} lineWidth={1.4} dashed dashSize={wpp * 5} gapSize={wpp * 4} depthTest={false} depthWrite={false} transparent renderOrder={1003} />
      )}
      {busy && cursor?.snap && (
        <Html position={cursor.at ? toVector3(cursor.at) : toWorld(cursor.snap.p)} center zIndexRange={[45, 0]} style={{ pointerEvents: 'none' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, transform: 'translateY(9px)' }}>
            <SnapGlyph kind={cursor.snap.kind} />
            <span style={{ ...TIP_BOX, padding: '1px 5px', fontSize: 9.5, color: COL.hi, fontWeight: 600 }}>{SNAP_LABEL[cursor.snap.kind]}</span>
          </div>
        </Html>
      )}
      {busy && dynOn && cursor && (
        <Html position={toWorld(cursor.p)} zIndexRange={[46, 0]} style={{ pointerEvents: 'none', transform: 'translate(20px, 18px)' }}><DynTip /></Html>
      )}
    </>
  );
};

// ═════════════════════════════════════════════════ 3. DRAWING PANELİ ══════════════════════════════════════════════════
/** Panel ikonları Icons.ts'ten: komut kimliği → ikon adı (LINE → draw-line, ARC_SCE → draw-arc-sce). */
const DICON_ALIAS: Record<string, IconName> = { look: 'eye', check: 'check', close: 'close', caret: 'caret', ortho: 'ortho', polar: 'polar' };
const DIcon: React.FC<{ name: string; size?: number }> = ({ name, size = 26 }) => (
  <Icon name={DICON_ALIAS[name] ?? (`draw-${name.toLowerCase().replace(/_/g, '-')}` as IconName)} size={size} />
);
// ── Sol yuva: Edit (kenar çubuğu) · Space · Sketch ──
/* Yandan açılan bütün paneller SOLDA, tek yuvada: sol kenardaki dikey sekme şeridinden (SideTabs) açılır, aynı anda biri açıktır.
   Sketch ve Space paneli (Space.tsx) aynı stilleri (PANEL_CSS) ve bölüm yapısını (Section) paylaşır; genişlikler ve kayma store.ts'te (sol yuva). */
export const P = {
  bg: '#f8f6f2', head: '#fcfbf9', border: '#d9d3ca', soft: '#e4dfd7', group: 'rgba(60,50,40,0.14)',
  ink: '#1c1917', body: '#44403c', mute: '#78716c', faint: '#9c9590', accent: '#ea580c',
};
export const PANEL_CSS = `
  .dp-root{font-family:${UI_FONT};color:${P.ink};user-select:none}
  .dp-scroll::-webkit-scrollbar{width:10px}
  .dp-scroll::-webkit-scrollbar-thumb{background:rgba(60,50,40,0.18);border-radius:99px;border:2.5px solid transparent;background-clip:padding-box}
  /* YUVA STANDARDI: sol yuvadaki paneller (Space · Sketch · Materials · Catalog) Edit kenar çubuğunun diliyle konuşur — üstte EYLEM ÇUBUĞU
     (şeftali kutuda simge + BÜYÜK HARF ad, sağda düğmeler), altında BAŞLIK BANTLARI (orta ton bant, solda çizgi), bantların altında yumuşak
     hücreler. Değerler Ui.tsx'teki .yago-actbar / .yago-cmd-group-head / .yago-cell ile aynıdır. */
  .yd-bar{display:flex;align-items:center;gap:6px;min-height:44px;padding:6px 6px 6px 10px;box-sizing:border-box;background:#fbfaf7;
    border-bottom:1px solid rgba(60,50,40,0.10);flex-shrink:0;position:relative;z-index:3}
  .yd-title{flex:1;min-width:0;display:flex;align-items:center;gap:8px;animation:ydTitleIn .32s cubic-bezier(.2,.75,.25,1) backwards}
  .yd-ico{width:28px;height:28px;flex-shrink:0;border-radius:8px;display:flex;align-items:center;justify-content:center;background:#fff4ec;color:#c2410c;
    box-shadow:inset 0 0 0 1px rgba(234,88,12,.2)}
  .yd-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:700 11.5px ${UI_FONT};letter-spacing:.09em;text-transform:uppercase;color:#1c1917}
  .yd-note{flex-shrink:0;font:500 10.5px ${MONO_FONT};color:#a39b91;white-space:nowrap}
  .yd-acts{display:flex;align-items:center;gap:4px;flex-shrink:0;animation:ydActsIn .32s .06s cubic-bezier(.2,.75,.25,1) backwards}
  @keyframes ydTitleIn{from{opacity:0;transform:translateX(-10px)}to{opacity:1;transform:none}}
  @keyframes ydActsIn{from{opacity:0;transform:translateX(8px)}to{opacity:1;transform:none}}
  .yd-ib{width:30px;height:30px;flex-shrink:0;display:flex;align-items:center;justify-content:center;border:none;border-radius:7px;background:transparent;color:${P.mute};
    cursor:pointer;outline:none;padding:0;transition:background .12s,color .12s,box-shadow .12s}
  .yd-ib:hover:not(:disabled){background:#fff;box-shadow:0 0 0 1px #e3ddd4,0 1px 2px rgba(40,30,20,.08);color:${P.ink}}
  .yd-ib.on{background:#ffeddf;color:#c2410c;box-shadow:0 0 0 1.5px #ef8f50}
  .yd-ib:disabled{opacity:.4;cursor:default}
  .yd-btn{height:30px;padding:0 13px;border-radius:7px;border:none;outline:none;display:inline-flex;align-items:center;justify-content:center;gap:5px;
    font:600 11.5px ${UI_FONT};letter-spacing:.01em;white-space:nowrap;flex-shrink:0;cursor:pointer;transition:background .12s,color .12s,box-shadow .12s}
  .yd-btn:active:not(:disabled){transform:scale(.97)}
  .yd-btn.pri{background:#6b6258;color:#fff;box-shadow:0 1px 2px rgba(40,30,20,.14)}
  .yd-btn.pri:hover:not(:disabled){background:#5c544b}
  .yd-btn.pri:disabled{background:#ebe6df;color:#aaa298;box-shadow:none;cursor:not-allowed}
  .yd-btn.sec{padding:0 10px;background:#fff;color:#57534e;box-shadow:0 0 0 1px #e3ddd4}
  .yd-btn.sec:hover:not(:disabled){background:#faf8f5;color:#1c1917;box-shadow:0 0 0 1px #c9c1b5}
  .yd-btn.sec:disabled{opacity:.5;cursor:not-allowed}
  .yd-btn.del:hover:not(:disabled){color:#b91c1c;background:#fef4f2;box-shadow:0 0 0 1px #f1c7bd}
  .yd-grp{padding:12px 10px 0}
  .yd-grp:last-child{padding-bottom:14px}
  .yd-band{display:flex;align-items:center;gap:8px;min-width:0;min-height:26px;padding:2px 4px 2px 10px;border-radius:6px;background:#e3dacd;box-shadow:inset 3px 0 0 #8f8578;
    user-select:none}
  .yd-band-t{min-width:0;display:flex;align-items:center;gap:6px;border:none;background:transparent;padding:0;outline:none;cursor:default;
    font:700 10.5px ${UI_FONT};letter-spacing:.1em;text-transform:uppercase;color:#3a342e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  button.yd-band-t{cursor:pointer;height:22px}
  .yd-band-n{flex-shrink:0;font:500 10px ${MONO_FONT};color:#7a7065}
  .yd-band-c{flex-shrink:0;display:flex;color:#8f8578;transition:transform .18s}
  .yd-band-c.shut{transform:rotate(-90deg)}
  .yd-band .yd-ib{width:22px;height:22px;border-radius:5px;color:#6b6258}
  .yd-band .yd-ib:hover:not(:disabled){background:rgba(255,255,255,.75);box-shadow:none;color:#1c1917}
  .yd-body{padding:7px 0 2px}
  .yd-cell{display:flex;align-items:center;gap:5px;min-width:0;height:30px;padding:0 7px 0 8px;box-sizing:border-box;border-radius:7px;background:#fdfcfa;box-shadow:0 0 0 1px #ebe5dc;
    transition:box-shadow .14s,background .14s}
  .yd-cell:hover{background:#fff;box-shadow:0 0 0 1px #d9d1c5}
  .yd-cell:focus-within{background:#fff;box-shadow:0 0 0 1px rgba(234,88,12,.55),0 0 0 3px rgba(234,88,12,.10)}
  .yd-lab{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:500 10.5px ${UI_FONT};letter-spacing:.04em;text-transform:uppercase;color:#8a8279}
  /* Sayı girişi değerinin eni kadar yer tutar (genişlik bileşenden gelir); etiket kalan yeri alır, sığmazsa o kısalır — değer hep tam görünür. */
  .yd-cell input,.yd-cell select{flex:0 0 auto;min-width:0;width:5ch;border:none;outline:none;background:transparent;padding:0;text-align:right;font:600 12px ${MONO_FONT};color:#3a352f}
  .yd-cell input.txt,.yd-cell select{flex:1 1 0;width:0;font:600 12px ${UI_FONT};text-align:left}
  .yd-cell.txt .yd-lab{flex:0 0 auto}
  .yd-band .dp-x{width:22px;height:22px;border-radius:5px;color:#6b6258}
  .yd-band .dp-x:hover{background:rgba(255,255,255,.75);color:#1c1917}
  .yd-cell select{appearance:none;cursor:pointer;text-overflow:ellipsis}
  .yd-unit{flex-shrink:0;font:500 10.5px ${UI_FONT};color:#a39b91}
  @media (prefers-reduced-motion: reduce){.yd-title,.yd-acts{animation:none}}
  .dp-flow{display:flex;flex-wrap:wrap;gap:12px 8px}
  .dp-blk{display:flex;flex-direction:column;gap:5px}
  .dp-cap{font:600 9.5px ${UI_FONT};letter-spacing:0.08em;text-transform:uppercase;color:${P.faint};padding-left:2px}
  .dp-card{display:grid;gap:1px;padding:2px;background:linear-gradient(180deg,#fdfcfa 0%,#f6f3ed 100%);border:1px solid ${P.group};border-radius:8px;
    box-shadow:0 1.5px 3px rgba(40,30,20,0.09),0 0.5px 1px rgba(40,30,20,0.05),0 0 0 0.5px rgba(60,50,40,0.07),inset 0 0.5px 0 rgba(255,255,255,0.95)}
  .dp-btn{position:relative;display:flex;align-items:center;justify-content:center;gap:6px;width:30px;height:30px;padding:0;border:none;border-radius:6px;
    background:transparent;color:#292524;cursor:pointer;outline:none;flex-shrink:0;font:500 12px ${UI_FONT};
    transition:background .1s,color .1s,box-shadow .1s,transform .1s}
  .dp-btn:hover{background:rgba(0,0,0,0.05);color:${P.ink};transform:scale(1.06)}
  .dp-btn:active{transform:scale(0.95)}
  .dp-btn.on{background:rgba(234,88,12,0.08);color:${P.accent};box-shadow:0 0 0 1px rgba(234,88,12,0.28);transform:none}
  .dp-btn.txt{width:auto;flex:1;padding:0 8px}
  .dp-btn.lg{width:36px;height:36px;border-radius:7px}
  .dp-btn.fam:not(.on){box-shadow:inset 0 -2px 0 ${P.accent}}
  .dp-btn.txt:hover{transform:none}
  .dp-btn:focus-visible{box-shadow:0 0 0 2px rgba(234,88,12,0.45)}
  .dp-chips{display:grid;grid-template-columns:1fr 1fr;gap:5px}
  .dp-chip{display:flex;align-items:center;gap:7px;height:30px;padding:0 8px;border:none;border-radius:7px;background:#f3f0ea;box-shadow:0 0 0 1px #e6e1d9;
    color:${P.mute};font:500 11.5px ${UI_FONT};cursor:pointer;outline:none;text-align:left;white-space:nowrap;overflow:hidden;
    transition:box-shadow .12s,background .12s,color .12s,opacity .12s}
  .dp-chip:hover{box-shadow:0 0 0 1px #cfc7bc;color:${P.ink}}
  .dp-chip svg{color:#57534e}
  .dp-chip.on{background:#ffeddf;color:#c2410c;font-weight:600;box-shadow:0 0 0 1.5px #ef8f50}
  .dp-chip.on svg{color:#c2410c}
  .dp-chip.dim{opacity:0.45}
  .dp-chip.wide{grid-column:span 2}
  .dp-chip kbd{margin-left:auto;font:500 9.5px ${MONO_FONT};color:${P.faint};background:rgba(60,50,40,0.06);padding:1px 4px;border-radius:3px}
  .dp-chip.on kbd{color:#c2410c;background:rgba(234,88,12,0.07)}
  .dp-steps{display:flex;gap:3px}
  .dp-step{flex:1;min-width:0;height:24px;padding:0;border:none;border-radius:5px;background:#f3f0ea;box-shadow:0 0 0 1px #e6e1d9;font:500 10.5px ${MONO_FONT};color:${P.mute};
    cursor:pointer;outline:none;transition:box-shadow .12s,background .12s,color .12s}
  .dp-step:hover{box-shadow:0 0 0 1px #cfc7bc;color:${P.ink}}
  .dp-step.on{background:#ffeddf;color:#c2410c;font-weight:600;box-shadow:0 0 0 1.5px #ef8f50}
  .dp-switch{position:relative;width:30px;height:17px;border:none;border-radius:99px;background:#d6d1c8;cursor:pointer;outline:none;flex-shrink:0;
    transition:background .15s;box-shadow:inset 0 1px 2px rgba(40,30,20,0.12)}
  .dp-switch::after{content:'';position:absolute;top:2px;left:2px;width:13px;height:13px;border-radius:50%;background:#fff;
    box-shadow:0 1px 2px rgba(40,30,20,0.25);transition:transform .15s}
  .dp-switch.on{background:${P.accent}}
  .dp-switch.on::after{transform:translateX(13px)}
  .dp-btn:disabled{opacity:0.4;cursor:not-allowed}
  .dp-note{margin-top:8px;padding:9px 10px;border-radius:8px;background:#fff;box-shadow:0 0 0 1px rgba(234,88,12,0.28)}
  .dp-seg{display:flex;gap:1px;padding:2px;background:#efebe4;border-radius:8px;box-shadow:inset 0 0 0 1px rgba(60,50,40,0.08)}
  .dp-seg button{flex:1;display:flex;align-items:center;justify-content:center;gap:6px;height:26px;border:none;border-radius:6px;background:transparent;color:${P.mute};
    font:500 11.5px ${UI_FONT};cursor:pointer;outline:none;white-space:nowrap;transition:background .12s,color .12s,box-shadow .12s}
  .dp-seg.four button{gap:4px;padding:0 3px;font-size:11px;letter-spacing:-.01em}
  .dp-seg button:hover{color:${P.ink}}
  .dp-seg button.on{background:#fff4ec;color:#c2410c;font-weight:700;box-shadow:0 0 0 1.5px #ef8f50,0 1px 3px rgba(194,65,12,0.18)}
  .dp-seg button.on svg{color:#c2410c}
  .dp-primary{flex:1;display:flex;align-items:center;justify-content:center;gap:6px;height:30px;border:none;border-radius:7px;cursor:pointer;outline:none;
    background:linear-gradient(180deg,#f97316 0%,#ea580c 100%);color:#fff;font:600 12px ${UI_FONT};
    box-shadow:0 1px 2px rgba(234,88,12,0.35),0 0 0 0.5px rgba(154,52,18,0.4),inset 0 1px 0 rgba(255,255,255,0.25);transition:filter .12s,transform .08s}
  .dp-primary:hover{filter:brightness(1.06)}
  .dp-primary:active{transform:translateY(0.5px)}
  .dp-primary:disabled{background:#e7e2da;color:#a8a29e;box-shadow:inset 0 0 0 0.5px rgba(60,50,40,0.1);cursor:not-allowed;filter:none}
  .dp-ghost{height:30px;padding:0 11px;border:none;border-radius:7px;background:#fff;box-shadow:0 0 0 1px #e3ddd4;color:${P.body};font:500 12px ${UI_FONT};
    cursor:pointer;outline:none;transition:box-shadow .12s,color .12s}
  .dp-ghost:hover{box-shadow:0 0 0 1px #cfc7bc;color:${P.ink}}
  .dp-ghost:disabled{opacity:0.5;cursor:not-allowed}
  .dp-chip:disabled{opacity:0.4;cursor:not-allowed}
  .dp-x{width:30px;height:30px;display:flex;align-items:center;justify-content:center;border:none;border-radius:6px;background:transparent;color:${P.mute};
    cursor:pointer;outline:none;transition:background .1s,color .1s}
  .dp-x:hover{background:rgba(60,50,40,0.06);color:${P.ink}}
  .dp-tab{position:absolute;top:50%;left:-26px;width:26px;height:118px;padding:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;
    background:${P.bg};border:1px solid ${P.group};border-right:none;border-radius:11px 0 0 11px;cursor:pointer;outline:none;
    transform:translateY(-50%);transition:transform .22s cubic-bezier(0.4,0,0.2,1),box-shadow .22s,background .15s;
    box-shadow:-2px 1px 8px rgba(40,30,20,0.09),-0.5px 0 1px rgba(40,30,20,0.05),inset 0 0.5px 0 rgba(255,255,255,0.95)}
  .dp-tab span{writing-mode:vertical-rl;font:600 10px ${UI_FONT};letter-spacing:0.2em;text-transform:uppercase;color:${P.body};transition:color .15s}
  .dp-tab i{width:5px;height:5px;border-radius:50%;background:${P.accent};box-shadow:0 0 0 3px rgba(234,88,12,0.15)}
  .dp-tab:hover{box-shadow:-4px 3px 16px rgba(40,30,20,0.16),-1.5px 0 4px rgba(40,30,20,0.10),inset 0 0.5px 0 rgba(255,255,255,0.95)}
  .dp-tab:hover span{color:${P.accent}}
  .dp-tab.shut:hover{transform:translateY(-50%) translateX(-3px)}
  .dp-tab.open{background:#fff;border-color:${P.border}}
  .dp-tab.open span{color:${P.accent}}
  .dp-tab.open::before{content:'';position:absolute;left:-1px;top:18px;bottom:18px;width:2px;border-radius:2px;background:linear-gradient(180deg,transparent,#f97316 50%,transparent)}
`;
type Block = { label: string; prefix?: string; ids: string[] };
const DRAW_BLOCKS: Block[] = [
  { label: 'Lines', ids: ['LINE', 'PLINE'] },
  { label: 'Rectangle', ids: ['RECT', 'RECT_ROT', 'RECT_CEN'] },
  { label: 'Circle', prefix: 'Circle', ids: ['CIRCLE', 'CIRCLE_CD', 'CIRCLE_2P', 'CIRCLE_3P', 'CIRCLE_TTR', 'CIRCLE_TTT'] },
  { label: 'Polygon', ids: ['POLY', 'POLY_C', 'POLY_E'] },
  { label: 'Ellipse', prefix: 'Ellipse', ids: ['ELLIPSE', 'ELLIPSE_AXIS', 'ELLIPSE_ARC'] },
  { label: 'Arc', prefix: 'Arc', ids: ['ARC_3P', 'ARC_SCE', 'ARC_SCA', 'ARC_SCL', 'ARC_SEA', 'ARC_SED', 'ARC_SER', 'ARC_CSE', 'ARC_CSA', 'ARC_CSL', 'ARC_CONT'] },
];
const MODIFY_BLOCKS: Block[] = [
  { label: 'Transform', ids: ['MOVE', 'COPY', 'ROTATE', 'SCALE', 'MIRROR', 'STRETCH'] },
  { label: 'Edit', ids: ['TRIM', 'EXTEND', 'OFFSET', 'FILLET', 'CHAMFER'] },
  { label: 'Join / split', ids: ['JOIN', 'EXPLODE', 'ERASE'] },
  { label: 'Array', ids: ['ARRAYRECT', 'ARRAYPATH', 'ARRAYPOLAR'] },
];
const aliasOf = (id: string) => commandById(id)?.aliases[0] ?? id;
const POLAR_STEPS = [90, 45, 30, 22.5, 15, 10, 5];
type Hint = { title: string; key?: string } | null;

/** BAŞLIK BANDI + altındaki seçenekler (Edit kenar çubuğundaki CmdGroup'un yuva karşılığı). Banda tıklamak bölümü katlar / açar; `count` adın
 *  yanında küçük sayı, `right` bandın sağ ucundaki küçük düğmeler. */
export const Section: React.FC<{ title: string; right?: React.ReactNode; closed?: boolean; count?: React.ReactNode; children: React.ReactNode }> = ({ title, right, closed, count, children }) => {
  const [open, setOpen] = useState(!closed);
  return (
    <section className="yd-grp" data-dock-group={title}>
      <div className="yd-band">
        <button type="button" className="yd-band-t" onClick={() => setOpen(!open)} aria-expanded={open}>{title}</button>
        {count != null && <span className="yd-band-n">{count}</span>}
        <span style={{ flex: 1, alignSelf: 'stretch', cursor: 'pointer' }} onClick={() => setOpen(!open)} />
        {right}
        {!open && <span className="yd-band-c shut" aria-hidden><DIcon name="caret" size={14} /></span>}
      </div>
      {open && <div className="yd-body">{children}</div>}
    </section>
  );
};
/** EYLEM ÇUBUĞU: yuva panelinin en üstü — etkin aracın simgesi + adı (BÜYÜK HARF), sağda varsa düğmeler ve paneli kapatan ✕.
 *  Ad değişince (başka araç) başlık soldan kayarak gelir. */
export const DockBar: React.FC<{ icon: React.ReactNode; name: string; note?: React.ReactNode; title?: string; onClose?: () => void; children?: React.ReactNode }> =
  ({ icon, name, note, title, onClose, children }) => (
    <div className="yd-bar" data-dock-bar={name}>
      <span key={name} className="yd-title" title={title}>
        <span className="yd-ico">{icon}</span><span className="yd-name">{name}</span>{note != null && note !== '' && <span className="yd-note">{note}</span>}
      </span>
      <span className="yd-acts">
        {children}
        {onClose && <button type="button" className="yd-ib" onClick={onClose} aria-label="Close" title="Close the panel"><Icon name="close" size={18} /></button>}
      </span>
    </div>
  );

/** Tarama örneği: sahnedeki sonuç önizlemesiyle aynı renk ve desen (/ kalan · \\ kesilen · çapraz cep) — düğme ile sahne birbirini anlatır. */
const HatchSwatch: React.FC<{ kind: 'stay' | 'gone' | 'pocket'; size?: number }> = ({ kind, size = 20 }) => {
  const c = HATCH[kind].color, fwd = kind !== 'gone', back = kind !== 'stay';
  return (
    <svg width={size} height={size * 0.8} viewBox="0 0 20 16" aria-hidden style={{ flexShrink: 0 }}>
      <rect x="1" y="1" width="18" height="14" rx="2.5" fill={c} fillOpacity="0.1" stroke={c} strokeWidth="1.4" />
      <g stroke={c} strokeWidth="1.25" strokeLinecap="round">
        {fwd && <path d="M3 8.5 9 2.5M3 14 14.5 2.5M8.5 14 17 5.5M14 14 17 11" />}
        {back && <path d="M17 8.5 11 2.5M17 14 5.5 2.5M11.5 14 3 5.5M6 14 3 11" />}
      </g>
    </svg>
  );
};
/** Küçük küp (duvar yüzündeki "Cube" seçeneği). */
const CubeMark: React.FC<{ size: number }> = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" strokeLinejoin="round" aria-hidden style={{ flexShrink: 0 }}>
    <path d="M4 8h11v10H4zM4 8l5-4.5h11L15 8M20 3.5v10L15 18" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
export type TipFn = (title: string, key?: string) => { onMouseEnter: () => void; onMouseLeave: () => void };
/** ÇERÇEVELİ DÜZLEMİN SAHİBİ (kapak formu atölyesi): Sketch panelinde "Draw on" ve "Apply" bloklarının yerine sahibin kendi bloğu çizilir. */
let framePanel: React.ComponentType<{ tip: TipFn }> | null = null;
export function setFramePanel(c: React.ComponentType<{ tip: TipFn }> | null): void { framePanel = c; }
/** Parametre adını açık ölçü alanına yazar; alan yoksa SEÇİLİ KENARA atar. Hata / yönerge metni döner. */
export function putVarOnEdge(name: string): string | null {
  if (dimInsert) { dimInsert(name); return null; }
  const sg = useDraft.getState().pseg;
  if (!sg) return 'Click a line of the drawing first, then the name.';
  const [id, j] = splitSegKey(sg), err = setSegDim(id, j, name);
  if (!err) revealFn?.();
  return err;
}
/** Sahne kamerası (çizim katmanının uçuşu): verilen yüze karşıdan bakar · çizime bakar. */
export const sketchCamera = {
  fly: (center: THREE.Vector3, normal: THREE.Vector3, up: THREE.Vector3, extent: number) => { sceneApi.fly?.(center, normal, up, extent); },
  look: () => { viewPlaneFn?.(); }, pose: () => sceneApi.pose?.() ?? null, restore: (p: CamPose) => { sceneApi.restore?.(p); },
};
/** Çizimden doğacak küpün boyu (zeminde yükseklik, görünüşte / duvarda derinlik) ve yönü. */
const MakeRow: React.FC<{ plane: DraftPlane; tip: TipFn }> = ({ plane, tip }) => {
  const make = useDraft(s => s.make), up = plane.free === 'ground' || Math.abs(plane.n[1]) > 0.7, val = up ? make.h : make.d;
  const [str, setStr] = useState(String(val));
  useEffect(() => { setStr(String(val)); }, [val]);
  const commit = () => { const v = parseFloat(str.replace(',', '.')); if (isFinite(v) && v >= 1) setMake(up ? { h: Math.round(v * 100) / 100 } : { d: Math.round(v * 100) / 100 }); else setStr(String(val)); };
  const what = up ? 'Height' : 'Depth';
  return (
    <div style={{ display: 'flex', gap: 6 }}>
      <label className="yd-cell" style={{ flex: 1 }} {...tip(up ? 'How tall the cube is' : 'How deep the cube is')}>
        <span className="yd-lab">{what}</span>
        <input type="text" inputMode="decimal" value={str} spellCheck={false} aria-label={what} data-make-size="" style={{ width: `${Math.max(3, str.length)}ch` }}
          onChange={e => setStr(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        <span className="yd-unit">mm</span>
      </label>
      <button className={`dp-chip${make.flip ? ' on' : ''}`} aria-pressed={make.flip} onClick={() => setMake({ flip: !make.flip })} {...tip('Flip — the cube grows to the other side of the drawing')}>Flip</button>
    </div>
  );
};
/** Serbest düzlemdeki çizimden referans küp (gövde). */
const MakeBody: React.FC<{ tip: TipFn }> = ({ tip }) => {
  const entities = useDraft(s => s.entities), selection = useDraft(s => s.selection), activePlane = useDraft(s => s.activePlane), plane = useDraft(s => s.planes.find(p => p.id === s.activePlane));
  const dimErr = useDraft(s => s.dimErr), dimCross = useDraft(s => s.dimCross);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { setMsg(null); }, [activePlane, entities]);
  const loops = useMemo(() => {
    const all = profileLoops(applySet(entities.filter(e => e.plane === activePlane && !e.ref), id => selection.includes(id), false)).loops;
    return all.filter(l => l.depth === 0).length;
  }, [entities, selection, activePlane]);
  if (!plane?.free) return null;
  const go = async () => {
    if (busy) return;
    setBusy(true); setMsg(null);
    try { setMsg(await applySketch()); } catch (e) { setMsg(`Failed: ${(e as Error)?.message ?? e}`); } finally { setBusy(false); }
  };
  const warn = msg ?? dimErr ?? (dimCross ? CROSS_MSG : null);
  return (
    <Section title="Make cube" right={<span style={{ fontSize: 10.5, fontWeight: 500, color: loops ? '#0f766e' : P.faint }}>{loops} profile{loops === 1 ? '' : 's'}</span>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <MakeRow plane={plane} tip={tip} />
        <button className="dp-primary" style={{ flex: 'none' }} disabled={busy || !loops} onClick={() => { void go(); }} data-make-body=""
          {...tip(loops ? 'Turn the closed profile into a reference cube — a rectangle gives a plain cube, any other outline a shaped one' : 'Draw a closed profile first')}>
          <DIcon name="check" size={17} />{busy ? 'Working…' : loops > 1 ? `Make ${loops} cubes` : 'Make cube'}
        </button>
        {warn && <div style={{ fontSize: 11, lineHeight: 1.35, color: '#b91c1c' }}>{warn}</div>}
      </div>
    </Section>
  );
};
/** Duvar bloğunun planı: seçili kenarın (yoksa bütün duvarların) kalınlığı ve yüksekliği + Update / Cancel. */
const WallsEdit: React.FC<{ tip: TipFn }> = ({ tip }) => {
  const pseg = useDraft(s => s.pseg), entities = useDraft(s => s.entities), planeId = useDraft(s => s.session?.planeId), rev = useSpaceRev();
  const [msg, setMsg] = useState<string | null>(null), info = useMemo(() => wallPlan().info(pseg), [pseg, rev, entities]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setMsg(null); }, [entities]);
  const finish = async (save: boolean) => { try { setMsg(await finishSketchEdit(save)); } catch (e) { setMsg(`Failed: ${(e as Error)?.message ?? e}`); } };
  const cell = (label: string, val: number | null, min: number, put: (v: number) => void, hint: string) => (
    <label key={`${label}|${pseg}|${val}`} className="yd-cell" style={{ flex: 1, minWidth: 0 }} {...tip(hint)}>
      <span className="yd-lab">{label}</span>
      <input type="text" inputMode="decimal" defaultValue={val === null ? '' : fmt(val, 1)} placeholder="mixed" spellCheck={false} aria-label={label} style={{ width: '5ch' }}
        onBlur={e => { const v = parseFloat(e.target.value.replace(',', '.')); if (v >= min && v <= 20000 && v !== val) { put(v); syncWalls(); } else e.target.value = val === null ? '' : fmt(val, 1); }}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
    </label>
  );
  const which = pseg ? 'this wall' : 'all walls', any = entities.some(e => e.plane === planeId && !e.ref && !e.cl);
  return (
    <Section title={pseg ? 'Selected wall' : 'All walls'} right={<span style={{ fontSize: 10.5, fontWeight: 500, color: P.faint }}>{info.n} wall{info.n === 1 ? '' : 's'}</span>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-walls-edit="">
        <div style={{ display: 'flex', gap: 6 }}>
          {cell('Thick', info.t, 10, t => wallPlan().patch(pseg, { t }), `Thickness of ${which} — the inside of the room stays where it is`)}
          {cell('Height', info.h, 100, h => wallPlan().patch(pseg, { h }), `Height of ${which}`)}
        </div>
        <div style={{ display: 'flex', gap: 5 }}>
          <button className="dp-primary" disabled={!any} data-walls-save="" onClick={() => { void finish(true); }} {...tip('Keep the walls as drawn')}><DIcon name="check" size={17} />Update walls</button>
          <button className="dp-ghost" onClick={() => { void finish(false); }} {...tip('Put the walls back as they were')}>Cancel</button>
        </div>
        {msg && <div style={{ fontSize: 11, lineHeight: 1.35, color: '#b91c1c' }}>{msg}</div>}
      </div>
    </Section>
  );
};
/** Tezgahın hattı: kalınlık, üst kot, alan + Update / Cancel. */
const TopEdit: React.FC<{ tip: TipFn }> = ({ tip }) => {
  const entities = useDraft(s => s.entities), planeId = useDraft(s => s.session?.planeId), rev = useSpaceRev(), [msg, setMsg] = useState<string | null>(null);
  const info = useMemo(() => topPlan().info(), [rev, entities]);   // eslint-disable-line react-hooks/exhaustive-deps
  const { loops, open } = useMemo(() => { const r = profileLoops(entities.filter(e => e.plane === planeId && !e.ref && !e.cl)); return { loops: r.loops, open: r.open }; }, [entities, planeId]);
  useEffect(() => { setMsg(null); }, [entities]);
  const finish = async (save: boolean) => { try { setMsg(await finishSketchEdit(save)); } catch (e) { setMsg(`Failed: ${(e as Error)?.message ?? e}`); } };
  const cell = (label: string, val: number, min: number, put: (v: number) => void, hint: string) => (
    <label key={`${label}|${val}`} className="yd-cell" style={{ flex: 1, minWidth: 0 }} {...tip(hint)}>
      <span className="yd-lab">{label}</span>
      <input type="text" inputMode="decimal" defaultValue={fmt(val, 1)} spellCheck={false} aria-label={label} style={{ width: '5ch' }}
        onBlur={e => { const v = parseFloat(e.target.value.replace(',', '.')); if (v >= min && v <= 20000 && v !== val) put(v); else e.target.value = fmt(val, 1); }}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
    </label>
  );
  const outer = loops.filter(l => !(l.depth % 2)).length, holes = loops.length - outer;
  return (
    <Section title="Worktop shape" right={<span style={{ fontSize: 10.5, fontWeight: 500, color: P.faint }}>{(info.area / 1e6).toFixed(2)} m²{outer > 1 ? ` · ${outer} pieces` : ''}{holes ? ` · ${holes} opening${holes > 1 ? 's' : ''}` : ''}</span>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-top-edit="">
        <div style={{ display: 'flex', gap: 6 }}>
          {cell('Thick', info.t, 2, t => topPlan().patch({ t }), 'Thickness — it grows upward, the cabinets stay under it')}
          {cell('Top', info.top, 10, top => topPlan().patch({ top }), 'Upper face from the floor')}
        </div>
        <div style={{ fontSize: 11, lineHeight: 1.4, color: P.faint }}>Drag a point or an edge, or click a length and type. A closed shape inside becomes an opening.</div>
        <div style={{ display: 'flex', gap: 5 }}>
          <button className="dp-primary" disabled={!loops.length} data-top-save="" onClick={() => { void finish(true); }} {...tip('Keep the worktop as drawn')}><DIcon name="check" size={17} />Update worktop</button>
          <button className="dp-ghost" onClick={() => { void finish(false); }} {...tip('Put the worktop back as it was')}>Cancel</button>
        </div>
        {!msg && open > 0 && <div style={{ fontSize: 11, lineHeight: 1.35, color: '#b45309' }}>{loops.length ? 'Loose lines are left out of the worktop.' : 'The outline is open — the worktop waits until it closes.'}</div>}
        {msg && <div style={{ fontSize: 11, lineHeight: 1.35, color: '#b91c1c' }}>{msg}</div>}
      </div>
    </Section>
  );
};
/** Panelin büküm çizgisi: çizimin bükülebilir olup olmadığı + Update / Cancel. */
const BendEdit: React.FC<{ tip: TipFn }> = ({ tip }) => {
  const entities = useDraft(s => s.entities), [msg, setMsg] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const why = useMemo(() => (bendDraw ? bendDraw.check(bendShapes()) : null), [entities]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setMsg(null); }, [entities]);
  const finish = async (save: boolean) => { setBusy(true); try { setMsg(await finishSketchEdit(save)); } catch (e) { setMsg(`Failed: ${(e as Error)?.message ?? e}`); } setBusy(false); };
  return (
    <Section title="Bend line">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-bend-edit="">
        <div style={{ fontSize: 11, lineHeight: 1.4, color: P.faint }}>You are looking at the panel from its edge. Draw one line from end to end — lines and arcs — the panel follows it. The grey box is the flat panel; you do not need to erase the line that is already there.</div>
        <div style={{ display: 'flex', gap: 5 }}>
          <button className="dp-primary" disabled={busy || !!why} data-bend-save="" onClick={() => { void finish(true); }} {...tip('Bend the panel along this line')}><DIcon name="check" size={17} />Bend panel</button>
          <button className="dp-ghost" disabled={busy} onClick={() => { void finish(false); }} {...tip('Leave the panel as it was')}>Cancel</button>
        </div>
        {(msg ?? why) && <div style={{ fontSize: 11, lineHeight: 1.35, color: msg ? '#b91c1c' : '#b45309' }}>{msg ?? why}</div>}
      </div>
    </Section>
  );
};
/** Yüze uygula: kapalı profiller adım olur (Cut / Shape); oturumda aynı blok adımın ayarlarını gösterir. */
const FaceApply: React.FC<{ tip: TipFn }> = ({ tip }) => {
  const apply = useDraft(s => s.apply), session = useDraft(s => s.session), activePlane = useDraft(s => s.activePlane);
  const entities = useDraft(s => s.entities), selection = useDraft(s => s.selection);
  const hostRev = useSpaceRev();
  const shapesNow = useAppStore(s => s.shapes);   // hedef silinir / değişirse blok yenilensin
  const faceVars = useDraft(s => s.face?.vars ?? null);
  const pseg = useDraft(s => s.pseg), dimErr = useDraft(s => s.dimErr), dimTilt = useDraft(s => s.dimTilt), dimCross = useDraft(s => s.dimCross), pin = useDraft(s => pinKey(s)), onePt = useDraft(s => (!s.pseg && s.psel.length === 1 ? s.psel[0] : null));
  const [showVars, setShowVars] = useState(true);
  // Bu yüze yazılmış adımlar: yüze girince sonuncusu kendiliğinden açılır; birden çoksa buradan geçilir, "New" yeni adım başlatır.
  const [steps, setSteps] = useState<SketchFeature[]>([]);
  useEffect(() => { let live = true; void faceSteps().then(x => { if (live) setSteps(x); }); return () => { live = false; }; }, [activePlane, session?.featureId, shapesNow, hostRev]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [depthStr, setDepthStr] = useState(String(apply.depth));
  useEffect(() => { setDepthStr(String(apply.depth)); }, [apply.depth]);
  useEffect(() => { setMsg(null); }, [activePlane, session?.featureId]);
  const stats = useMemo(() => {
    const on = entities.filter(e => e.plane === activePlane && !e.ref), r = profileLoops(applySet(on, id => selection.includes(id), !!session));
    return { loops: r.loops.length, open: r.open, count: on.length };
  }, [entities, selection, activePlane, session]);
  const nSel = useDraft(st => paramTargets(st).length);
  const ft = faceTarget(), sp = ft ? null : spaceTarget();
  if (!ft && !sp) return null;
  const targetId = ft?.shape.id ?? sp!.host.id, noun = sp ? hostName(sp.host.kind).toLowerCase() : ft!.kind === 'body' ? 'body' : 'panel';
  const cube = !!sp && !session && apply.op === 'body', shaped = apply.op === 'shape', pocket = !cube && !shaped && !apply.through;
  const sw = sp && !session ? 15 : 20;   // dört seçenekte örnekler küçülür
  const commitDepth = () => { const v = parseFloat(depthStr.replace(',', '.')); if (isFinite(v) && v > 0) setApply({ depth: Math.round(v * 100) / 100 }); else setDepthStr(String(apply.depth)); };
  const go = async () => {
    if (busy) return;
    setBusy(true); setMsg(null);
    try {
      const wasEdit = !!session, err = await applySketch();
      setMsg(err ? { text: err, ok: false } : null);   // başarı ayrıca yazılmaz: sonuç sahnede ve Assembly'de görünür
      void wasEdit;
    } catch (e) { setMsg({ text: `Failed: ${(e as Error)?.message ?? e}`, ok: false }); }
    finally { setBusy(false); }
  };
  const cancelEdit = async () => { if (busy) return; setBusy(true); try { await finishSketchEdit(false); } finally { setBusy(false); } };
  /** Başka adıma / yeni adıma geçiş: açık adım önce kaydedilir (kapalı profil yoksa uyarıp yerinde kalır), yüzde kalınır. */
  const switchStep = async (id: string | null) => {
    if (busy || (id && session?.featureId === id) || (!id && !session)) return;
    setBusy(true); setMsg(null);
    try {
      if (session) { const err = await finishSketchEdit(true, true); if (err) { setMsg({ text: err, ok: false }); return; } }
      if (id) await (sp ? editSpaceSketch : editSketch)(targetId, id);
    } catch (e) { setMsg({ text: `Failed: ${(e as Error)?.message ?? e}`, ok: false }); }
    finally { setBusy(false); }
  };
  // Parametre listesi: tıklanan ad açık ölçü alanına imleç yerinden yazılır. Önce özel parametreler, sonra ölçüler.
  const BUILTIN = sp ? ['L', 'H', 'T'] : ['W', 'H', 'D'];
  const varList = faceVars ? [...Object.keys(faceVars).filter(k => !BUILTIN.includes(k) && !SKETCH_HIDDEN_VARS.includes(k)), ...BUILTIN.filter(k => k in faceVars)] : [];
  // Açık ölçü alanı varsa ad oraya yazılır; yoksa SEÇİLİ KENARA doğrudan atanır (kenara tık → parametreye tık).
  const pickVar = (name: string) => {
    if (dimInsert) { dimInsert(name); setMsg(null); return; }
    const sg = useDraft.getState().pseg;
    if (!sg) { setMsg({ text: 'Click an edge of the drawing first, then pick the parameter.', ok: true }); return; }
    const [id, j] = splitSegKey(sg), err = setSegDim(id, j, name);
    setMsg(err ? { text: err, ok: false } : null);
    if (!err) revealFn?.();
  };
  return (
    <Section title={session ? `Edit · ${session.name}` : `Apply to ${noun}`}
      right={<span style={{ fontSize: 10.5, fontWeight: 500, color: stats.loops ? '#0f766e' : P.faint }}>{stats.loops} profile{stats.loops === 1 ? '' : 's'}</span>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {steps.length > 0 && (
          <div className="dp-steps" role="tablist" aria-label="Steps on this face" style={{ flexWrap: 'wrap' }}>
            {steps.map(f => (
              <button key={f.id} role="tab" aria-selected={session?.featureId === f.id} className={`dp-step${session?.featureId === f.id ? ' on' : ''}`} disabled={busy}
                style={{ padding: '0 8px', width: 'auto', flex: 'none' }} onClick={() => { void switchStep(f.id); }} {...tip(`Edit ${f.name} — its drawing is loaded on the face`)}>{f.name}</button>
            ))}
            <button role="tab" aria-selected={!session} className={`dp-step${!session ? ' on' : ''}`} disabled={busy} style={{ padding: '0 8px', width: 'auto', flex: 'none' }}
              onClick={() => { void switchStep(null); }} {...tip('Start another step on this face')}>+ New</button>
          </div>
        )}
        {/* NE OLACAK: üç seçenek tek sırada; her düğmenin örneği sahnedeki taramanın aynısıdır (kalan şekil · kesilip giden · cep). */}
        <div className={`dp-seg${sp && !session ? ' four' : ''}`} role="radiogroup" aria-label="What happens to the drawn profile">
          <button role="radio" aria-checked={shaped} className={shaped ? 'on' : ''} onClick={() => setApply({ op: 'shape' })}
            {...tip(`Shape — the ${noun} keeps only the green hatched outline; the faint red part is removed`)}><HatchSwatch kind="stay" size={sw} />Shape</button>
          <button role="radio" aria-checked={!cube && !shaped && !pocket} className={!cube && !shaped && !pocket ? 'on' : ''} onClick={() => setApply({ op: 'cut', through: true })}
            {...tip(`Cut — the red hatched profile is cut right through the ${noun}`)}><HatchSwatch kind="gone" size={sw} />Cut</button>
          <button role="radio" aria-checked={pocket} className={pocket ? 'on' : ''} onClick={() => setApply({ op: 'cut', through: false })}
            {...tip('Pocket — the cross-hatched profile is sunk to a set depth from the face')}><HatchSwatch kind="pocket" size={sw} />Pocket</button>
          {sp && !session && (
            <button role="radio" aria-checked={cube} className={cube ? 'on' : ''} onClick={() => setApply({ op: 'body' })}
              {...tip(`Cube — the ${noun} stays as it is; the profile becomes a reference cube standing against it`)}><CubeMark size={15} />Cube</button>
          )}
        </div>
        {cube && sp && <MakeRow plane={sp.plane} tip={tip} />}
        {pocket && (
          <label className="yd-cell" {...tip('Pocket depth from the face')}>
            <span className="yd-lab">Pocket depth</span>
            <input type="text" inputMode="decimal" value={depthStr} spellCheck={false} aria-label="Pocket depth" style={{ width: `${Math.max(3, depthStr.length)}ch` }}
              onChange={e => setDepthStr(e.target.value)} onBlur={commitDepth} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
            <span className="yd-unit">mm</span>
          </label>
        )}
        {/* Düzenleme EKRANDA yapılır: nokta / kenar seç → yüzün kenarını göster → ölçüye tıklayıp yaz. Panelde yalnız Pin · Parameters · Auto. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ flex: '1 1 70px', minWidth: 0, fontSize: 11, color: nSel ? P.ink : P.faint, fontWeight: nSel ? 600 : 400, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {pseg ? '1 edge' : nSel ? `${nSel} selected` : 'Pick edge'}</span>
          {(onePt || pin) && (
            <button className={`dp-chip${pin && (!onePt || onePt === pin) ? ' on' : ''}`} style={{ height: 26, padding: '0 9px', gap: 5 }} aria-pressed={!!pin && (!onePt || onePt === pin)} aria-label="Pin"
              onClick={() => setPin(onePt && onePt !== pin ? onePt : null)}
              {...tip(onePt && onePt !== pin ? 'Pin — this point stays put; the drawing grows away from it when a dimension changes' : 'Pinned point — click to release (the corner nearest the face origin is used)')}>
              Pin
            </button>
          )}
          <button className={`dp-chip${showVars ? ' on' : ''}`} style={{ height: 26, padding: '0 9px', gap: 5 }} aria-pressed={showVars} aria-label="Parameters"
            onMouseDown={e => e.preventDefault()} onClick={() => setShowVars(v => !v)}
            {...tip('Parameters — click an edge of the drawing, then pick the parameter that drives its length')}>
            <span style={{ fontFamily: MONO_FONT, fontWeight: 700, color: '#a8a29e' }}>ƒ</span>Parameters
          </button>
          <button className="dp-chip" style={{ height: 26, padding: '0 9px', gap: 5 }} disabled={!stats.count} onClick={autoBind}
            {...tip(nSel ? 'Auto — tie the selected points to their nearest edges' : 'Auto — tie every point to its nearest edges')}>
            <DIcon name="auto" size={17} />Auto
          </button>
        </div>
        {showVars && (
          <div role="listbox" aria-label="Parameter list" style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {varList.map(k => (
              <button key={k} role="option" aria-selected={false} className="dp-chip" style={{ height: 24, padding: '0 7px', gap: 5, fontFamily: MONO_FONT, fontSize: 11 }}
                onMouseDown={e => e.preventDefault()} onClick={() => pickVar(k)} {...tip(`${k} = ${fmt(faceVars![k], 2)}`)}>
                <b style={{ color: P.ink }}>{k}</b><span style={{ color: P.faint }}>{fmt(faceVars![k], 1)}</span>
              </button>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', gap: 5, marginTop: 2 }}>
          <button className="dp-primary" disabled={busy || !stats.loops} onClick={() => { void go(); }} {...tip(stats.loops ? '' : 'Draw a closed profile on the face first')}>
            <DIcon name="check" size={17} />{busy ? 'Working…' : cube ? 'Make cube' : `${session ? 'Update' : 'Apply'} ${shaped ? 'shape' : pocket ? 'pocket' : 'cut'}`}
          </button>
          {session && <button className="dp-ghost" disabled={busy} onClick={() => { void cancelEdit(); }}>Cancel</button>}
          {session?.space && <button className="dp-ghost" disabled={busy} aria-label="Delete step" onClick={deleteSpaceSketch} {...tip(`Delete ${session.name} from the ${noun}`)}><Icon name="delete" size={16} /></button>}
        </div>
        {dimErr && dimErr !== msg?.text && <div style={{ fontSize: 11, lineHeight: 1.35, color: '#b91c1c' }}>{dimErr}</div>}
        {!dimErr && dimCross && msg?.text !== CROSS_MSG && <div style={{ fontSize: 11, lineHeight: 1.35, color: '#b91c1c' }}>{CROSS_MSG}</div>}
        {!dimErr && !dimCross && dimTilt && (
          <div style={{ fontSize: 11, lineHeight: 1.35, color: '#b45309' }}>
            The dimensions don't agree with square corners — the amber edges were turned so every value fits.
          </div>
        )}
        {msg && <div style={{ fontSize: 11, lineHeight: 1.35, color: msg.ok ? P.mute : '#b91c1c' }}>{msg.text}</div>}
      </div>
    </Section>
  );
};

export const DrawingPanel: React.FC = () => {
  const open = useDraft(s => s.panelOpen), cmd = useDraft(s => s.cmd), aids = useDraft(s => s.aids);
  // Yuvayı Space paneliyle paylaşır: o açıkken bu panelin kökü de içeri kayar (sekmesi onun kenarında durur), gövdesi gizlenir.
  const other = useDraft(s => s.spaceOpen), shown = useDraft(s => s.panelOpen || (!s.spaceOpen && s.dockLast === 'sketch'));
  const activePlane = useDraft(s => s.activePlane), planePick = useDraft(s => s.planePick);
  const planeLabel = useDraft(s => (s.activePlane === GROUND_PLANE.id ? '' : s.planes.find(p => p.id === s.activePlane)?.label ?? 'Face'));
  const candLabel = useDraft(s => s.planeCandidate?.label ?? null), around = useDraft(s => s.around), session = useDraft(s => s.session);
  const planes = useDraft(s => s.planes), entities = useDraft(s => s.entities), selection = useDraft(s => s.selection), refLine = useDraft(s => s.refLine), room = useAppStore(s => !s.drawerEdit && !s.tempBodyId);
  const framed = !!planes.find(p => p.id === activePlane)?.frame, Host = framed ? framePanel : null, free = !framed && !!planes.find(p => p.id === activePlane)?.free;
  // Yarım kalmış serbest çizimler: ada tık yeniden açar.
  const waiting = planes.filter(p => p.free && !p.frame && p.id !== activePlane).map(p => ({ p, n: entities.filter(e => e.plane === p.id).length })).filter(x => x.n);
  const picked = selection.map(id => entities.find(e => e.id === id)).filter((e): e is Entity => !!e && !e.ref), toRef = picked.some(e => !e.cl);
  const stage = useAppStore(s => (s.drawerEdit ? s.drawerStage : null));   // çekmece kasası arayüzü: panel arayüzün içinde durur
  const chromeBottom = useChrome().bottom;   // alt şeritler (telefonda ince)
  // Çekmece arayüzünde panel kılavuz sütununun YERİNE açılır: çizim bitince / vazgeçilince (yüz seçimi yok, oturum yok) kendiliğinden kapanır.
  const idle = useDraft(s => s.panelOpen && !s.planePick && !s.session && !s.isolate && s.activePlane === GROUND_PLANE.id);
  const inDrawer = !!stage;
  useEffect(() => {
    if (!inDrawer || !idle) return;
    const t = setTimeout(() => {
      const d = useDraft.getState();
      if (d.panelOpen && !d.planePick && !d.session && !d.isolate && d.activePlane === GROUND_PLANE.id) setPanelOpen(false);
    }, 200);
    return () => clearTimeout(t);
  }, [inDrawer, idle]);
  // AÇILIŞ GÖSTERİSİ (store.playPanelEntrance): panel açılırken içerik rastgele bir gösteriyle gelir (çekmece arayüzünde değil).
  const rootRef = useRef<HTMLDivElement>(null), wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current && !inDrawer) playPanelEntrance(rootRef.current);
    wasOpen.current = open;
  }, [open, inDrawer]);
  const ortho = useAppStore(s => s.orthoMode) === OrthoMode.ON, toggleOrtho = useAppStore(s => s.toggleOrthoMode);
  const snapOn = useAppStore(s => s.snapEnabled), setSnapOn = useAppStore(s => s.setSnapEnabled);
  const snapSettings = useAppStore(s => s.snapSettings), toggleSnap = useAppStore(s => s.toggleSnapSetting);
  const [hint, setHint] = useState<Hint>(null);
  // Açıklama alttaki şeritte, gerekirse birkaç satır. Şerit büyüyüp düğmenin altına girerse fare şeride geçer: yazı kapanmaz (titreme olmaz),
  // düğmeden çıkınca kısa gecikmeyle kapanır.
  const hintOff = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepHint = () => { if (hintOff.current) { clearTimeout(hintOff.current); hintOff.current = null; } };
  const dropHint = () => { keepHint(); hintOff.current = setTimeout(() => { hintOff.current = null; setHint(null); }, 90); };
  useEffect(() => keepHint, []);
  const tip = (title: string, key?: string) => ({ onMouseEnter: () => { keepHint(); setHint({ title, key }); }, onMouseLeave: dropHint });
  // Odak düğmede kalmasın: sonraki Enter / Boşluk komut satırına gitsin, düğmeyi yeniden tetiklemesin.
  const run = (id: string) => { (document.activeElement as HTMLElement | null)?.blur?.(); startCommand(id); };
  // Araçlar kategoriye göre; her aile (dikdörtgen, çokgen, daire, elips, yay) tek düğme, son yöntemi başlatır, öteki yöntemler altta.
  const [fam, setFam] = useState<string | null>(null);
  const [last, setLast] = useState<Record<string, string>>({});
  const titleOf = (b: Block | null, id: string) => { const def = commandById(id)!; return b?.prefix ? `${b.prefix} · ${def.label}` : def.label; };
  const tool = (id: string, b: Block | null, big: boolean, onPick?: () => void) => (
    <button key={id} className={`dp-btn${big ? ' lg' : ''}${cmd?.id === id ? ' on' : ''}`} onClick={() => { onPick?.(); run(id); }} aria-label={titleOf(b, id)} {...tip(titleOf(b, id), aliasOf(id))}>
      <DIcon name={id} size={big ? 32 : 26} />
    </button>
  );
  const group = (label: string, kids: React.ReactNode, n: number) => (
    <div key={label} className="dp-blk">
      <span className="dp-cap">{label}</span>
      <div className="dp-card" style={{ gridTemplateColumns: `repeat(${n}, 36px)` }}>{kids}</div>
    </div>
  );
  const family = (b: Block) => {
    const id = last[b.label] ?? b.ids[0], on = !!cmd && b.ids.includes(cmd.id);
    return (
      <button key={b.label} className={`dp-btn lg${on ? ' on' : ''}${fam === b.label ? ' fam' : ''}`} aria-label={titleOf(b, id)} aria-expanded={fam === b.label}
        onClick={() => { setFam(b.label); run(id); }} {...tip(`${titleOf(b, id)}  ·  ${b.ids.length} methods`, aliasOf(id))}>
        <DIcon name={id} size={32} />
      </button>
    );
  };
  const blk = (label: string) => DRAW_BLOCKS.find(b => b.label === label)!;
  const openFam = DRAW_BLOCKS.find(b => b.label === fam && b.ids.length > 2) ?? null;
  const drawTools = (
    <>
      <div className="dp-flow">
        {group('Lines', blk('Lines').ids.map(id => tool(id, blk('Lines'), true, () => setFam(null))), 2)}
        {group('Curves', [family(blk('Arc')), family(blk('Circle')), family(blk('Ellipse'))], 3)}
        {group('Shapes', [family(blk('Rectangle')), family(blk('Polygon'))], 2)}
      </div>
      {openFam && (
        <div className="dp-blk" style={{ marginTop: 9 }}>
          <span className="dp-cap">{openFam.label} methods</span>
          <div className="dp-card" style={{ gridTemplateColumns: `repeat(${Math.min(openFam.ids.length, 6)}, 36px)` }}>
            {openFam.ids.map(id => tool(id, openFam, true, () => setLast(l => ({ ...l, [openFam.label]: id }))))}
          </div>
        </div>
      )}
    </>
  );
  const modifyTools = <div className="dp-flow">{MODIFY_BLOCKS.map(b => group(b.label, b.ids.map(id => tool(id, b, true)), b.ids.length))}</div>;
  const onFace = activePlane !== GROUND_PLANE.id;
  const readout = hint
    ? <><span style={{ flex: 1, minWidth: 0, color: P.ink, fontWeight: 600, overflowWrap: 'anywhere' }}>{hint.title}</span>
      {hint.key && <kbd style={{ flexShrink: 0, font: `500 10px/16px ${MONO_FONT}`, color: '#c2410c', background: 'rgba(234,88,12,0.08)', padding: '0 5px', borderRadius: 4 }}>{hint.key}</kbd>}</>
    : cmd
      ? <><i style={{ width: 6, height: 6, margin: '5px 0', borderRadius: '50%', background: P.accent, flexShrink: 0 }} />
        <span style={{ flexShrink: 0, color: '#c2410c', fontWeight: 600, fontFamily: MONO_FONT, fontSize: 10.5 }}>{cmd.id.replace('_', ' ')}</span>
        <span style={{ flex: 1, minWidth: 0, color: P.mute, overflowWrap: 'anywhere' }}>{cmd.prompt.replace(/^.*? {2}/, '')}</span></>
      : null;

  return (
    <div ref={rootRef} className="dp-root" style={stage ? {
      // Çekmece kasası arayüzü: çizim paneli arayüzün İÇİNDE, sahnenin yanındaki ayar sütununun yerine açılır (kapalıyken görünmez).
      position: 'absolute', left: stage.gx, top: stage.gy, height: stage.gh, width: stage.gw, zIndex: 42, display: open ? undefined : 'none',
    } : {
      position: 'absolute', top: 0, left: 0, bottom: chromeBottom, width: PANEL_W, zIndex: open ? 36 : 35, pointerEvents: 'none',
      transform: open || other ? 'translateX(0)' : `translateX(-${PANEL_W}px)`, transition: `transform ${PANEL_SLIDE}`,
    }}>
      <style>{PANEL_CSS}</style>
      {/* Açma sekmesi sol sekme şeridinde (SideTabs). */}
      <div style={{
        display: 'flex', flexDirection: 'column', height: '100%', background: P.bg, borderRight: stage ? undefined : `1px solid ${P.border}`,
        borderLeft: stage ? `1px solid ${P.border}` : undefined,
        visibility: stage || shown ? 'visible' : 'hidden', pointerEvents: 'auto',
        boxShadow: open && !stage ? '4px 0 18px -8px rgba(40,30,20,0.12),1px 0 2px rgba(40,30,20,0.06)' : 'none',
      }}>
        <DockBar icon={<DIcon name="drawing" size={18} />} name="Sketch" note={planeLabel} onClose={() => setPanelOpen(false)} />
        <div className="dp-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}>
          {/* NEREYE çizilecek: bir yüz seçilir (tık → vurgu → onay) ya da referanssız çizilir ("Free" · boş yere tık · doğrudan çizim aracı). Zemin mi
              cephe mi olduğu sorulmaz (freePlane). */}
          {Host && <Host tip={tip} />}
          {!Host && <Section title="Draw on">
            <div style={{ display: 'flex', gap: 6 }}>
              <div className="dp-seg" role="group" aria-label="Draw on" style={{ flex: 1 }}>
                <button className={planePick || (onFace && !free) || session?.walls || session?.top ? 'on' : ''} disabled={!!session} onClick={() => { if (!planePick) beginFacePick(); }}
                  {...tip(session ? 'Finish editing the step first' : 'Pick what to draw on — a face of a module, panel, wall, column, beam or worktop')}>
                  <DIcon name="face" size={20} />Face</button>
                {room && (
                  <button data-free="" className={free && !planePick && !session ? 'on' : ''} disabled={!!session} onClick={() => beginFree()}
                    {...tip(session ? 'Finish editing the step first' : 'Draw without a reference — the drawing becomes a new reference cube')}>
                    <DIcon name="drawing" size={20} />Free</button>
                )}
              </div>
              {onFace && !planePick && (
                <div className="dp-card" style={{ display: 'flex' }}>
                  <button className="dp-btn" onClick={() => viewPlaneFn?.()} aria-label="Look at drawing" {...tip('Look straight at the drawing')}><DIcon name="look" /></button>
                  <button className={`dp-btn${around === 'solo' ? ' on' : ''}`} aria-pressed={around === 'solo'} aria-label="Isolate" onClick={toggleIsolate}
                    {...tip(around === 'solo' ? 'Isolated — click to bring the rest of the scene back' : 'Isolate — hide everything except this drawing', '⇧F9')}><DIcon name="solo" /></button>
                  <button className="dp-btn" aria-label="Leave drawing" onClick={() => {
                    if (sessionDirty()) useDraft.setState(s => ({ log: [...s.log.slice(-59), 'Unsaved changes on this step — Update or Cancel first.'] }));
                    else void exitFace();
                  }} {...tip('Leave the drawing', 'Esc')}><DIcon name="close" size={20} /></button>
                </div>
              )}
            </div>
            {!session && waiting.length > 0 && (
              <div className="dp-steps" aria-label="Unfinished drawings" style={{ flexWrap: 'wrap', marginTop: 6 }}>
                {waiting.map(({ p, n }) => (
                  <button key={p.id} className="dp-step" style={{ padding: '0 8px', width: 'auto', flex: 'none' }} onClick={() => beginFree(p.id)}
                    {...tip(`Unfinished free drawing, ${n} line${n === 1 ? '' : 's'} — go on with it`)}>Unfinished · {n}</button>
                ))}
              </div>
            )}
            {planePick && candLabel ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 7 }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 11.5, fontWeight: 600, color: P.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {candLabel}
                </span>
                <button className="dp-primary" style={{ flex: 'none', padding: '0 11px' }} onClick={confirmFacePick}
                  {...tip('Confirm the highlighted face — click the same spot again for the face behind', 'Enter')}>
                  <DIcon name="check" size={17} />Confirm
                </button>
                <button className="dp-ghost" style={{ padding: '0 9px' }} onClick={() => cancelFacePick()}>Cancel</button>
              </div>
            ) : planePick || !onFace ? (
              <div style={{ marginTop: 7, fontSize: 11.5, color: P.faint }}>{planePick ? 'Pick a face' : 'Press Face to pick a face'}{room ? ' — or just start drawing.' : '.'}</div>
            ) : (
              /* Çizgi dili: yüzün kendi kenarı ↔ çizilen çizgi (sahnedeki renk ve kalınlıkla aynı). */
              <div data-sketch-legend style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8, paddingLeft: 2, fontSize: 11, color: P.mute, whiteSpace: 'nowrap' }}>
                {!free && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 20, height: 3, borderRadius: 2, background: COL.face }} />Face edge</span>}
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 20, height: 4, borderRadius: 2, background: COL.ink }} />Line</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 20, height: 3, borderRadius: 2, background: COL.guide, opacity: 0.4 }} />Reference</span>
              </div>
            )}
          </Section>}
          {!Host && onFace && !planePick && (session?.walls ? <WallsEdit tip={tip} /> : session?.top ? <TopEdit tip={tip} /> : session?.bend ? <BendEdit tip={tip} /> : free ? <MakeBody tip={tip} /> : <FaceApply tip={tip} />)}
          <Section title="Draw">
            {/* Çizilecek nesnenin türü: normal çizgi · referans çizgi (bütün araçlar referans çizer; sonuca girmez, yalnız yakalanır). */}
            <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
              <div className="dp-seg" role="radiogroup" aria-label="Line type" style={{ flex: 1 }}>
                <button role="radio" aria-checked={!refLine} className={refLine ? '' : 'on'} onClick={() => setRefLine(false)} {...tip('Line — it belongs to the profile')}>
                  <i style={{ width: 18, height: 3.5, borderRadius: 2, background: COL.ink }} />Line</button>
                <button role="radio" aria-checked={refLine} data-ref-line="" className={refLine ? 'on' : ''} onClick={() => setRefLine(true)}
                  {...tip('Reference — every tool draws faint grey helper lines: they never change the result, you only snap to them')}>
                  <i style={{ width: 18, height: 3, borderRadius: 2, background: COL.guide, opacity: 0.45 }} />Reference</button>
              </div>
              {picked.length > 0 && !cmd && (
                <button className="dp-chip" data-convert="" onClick={() => convertSelection(toRef)} {...tip(toRef ? 'Turn the selected lines into reference lines' : 'Turn the selected reference lines into normal lines')}>
                  {toRef ? '→ Ref' : '→ Line'}</button>
              )}
            </div>
            {drawTools}
          </Section>
          <Section title="Modify">{modifyTools}</Section>
          <Section title="Object snap" closed
            right={<button className={`dp-switch${snapOn ? ' on' : ''}`} onClick={() => setSnapOn(!snapOn)} aria-pressed={snapOn} aria-label="Object snap"
              {...tip(`Object snap ${snapOn ? 'on' : 'off'}`, 'F3')} />}>
            <div className="dp-chips">
              {SNAP_KINDS.map(k => {
                const on = !!snapSettings[k as unknown as SnapType];
                return (
                  <button key={k} className={`dp-chip${on ? ' on' : ''}${snapOn ? '' : ' dim'}`} onClick={() => toggleSnap(k as unknown as SnapType)} aria-pressed={on}>
                    <SnapGlyph kind={k} size={18} color="currentColor" />{SNAP_LABEL[k]}
                  </button>
                );
              })}
            </div>
          </Section>
          <Section title="Drafting aids" closed>
            <div className="dp-chips">
              <button className={`dp-chip${ortho ? ' on' : ''}`} onClick={toggleOrtho} aria-pressed={ortho} {...tip('Ortho — lock to horizontal / vertical', 'F8')}>
                <DIcon name="ortho" size={18} />Ortho<kbd>F8</kbd>
              </button>
              <button className={`dp-chip${aids.polar ? ' on' : ''}`} onClick={() => setAids({ polar: !aids.polar })} aria-pressed={aids.polar}
                {...tip(`Polar tracking every ${aids.polarStep}°`, 'F10')}>
                <DIcon name="polar" size={18} />Polar<kbd>F10</kbd>
              </button>
              <button className={`dp-chip wide${aids.dyn ? ' on' : ''}`} onClick={() => setAids({ dyn: !aids.dyn })} aria-pressed={aids.dyn}
                {...tip('Dynamic input — prompt and length / angle next to the cursor', 'Tab')}>
                <DIcon name="dyn" size={18} />Dynamic input<kbd>Tab</kbd>
              </button>
            </div>
            <div className="dp-cap" style={{ margin: '12px 0 5px' }}>Polar angle</div>
            <div className="dp-steps">
              {POLAR_STEPS.map(a => (
                <button key={a} className={`dp-step${aids.polarStep === a && aids.polar ? ' on' : ''}`} onClick={() => setAids({ polarStep: a, polar: true })}
                  {...tip(`Track every ${a}°`)}>{a}°</button>
              ))}
            </div>
          </Section>
        </div>
        <div data-dp-readout onMouseEnter={() => { if (hint) keepHint(); }} onMouseLeave={dropHint} style={{
          display: 'flex', alignItems: 'flex-start', gap: 7, minHeight: 34, padding: '9px 14px', boxSizing: 'border-box', borderTop: `1px solid ${P.soft}`,
          background: P.head, fontSize: 11.5, lineHeight: '16px', flexShrink: 0,
        }}>{readout}</div>
      </div>
    </div>
  );
};

/** 3B görünüm sarmalayıcısı: sol yuva (Edit şeridi · Space · Sketch) açılırken tuval TAM genişlikte kalır — sahne yuvanın kayan kenarıyla
 *  birlikte süzülerek görünen alana ortalanır (Scene.CameraController) — kenar hedefe varınca ya da kımıldamaz olunca daralır; kapanırken hemen
 *  genişler (açılan alan kayan panelin altında kalır). Daralma anı süreye değil kenarın GERÇEK yerine bağlı (yavaş karede erken daralıp boşluk açmaz). */
export const DraftViewport: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const target = useLeftInset(), vw = useChrome().w;
  const [left, setLeft] = useState(target);
  const leftRef = useRef(left);
  useEffect(() => { leftRef.current = left; }, [left]);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (target <= leftRef.current) { setLeft(target); return; }
    let raf = 0, last = NaN, still = 0;
    const tick = () => {
      const par = boxRef.current?.parentElement, r = par ? leftVisualInset(par.getBoundingClientRect()) : null;
      if (r === null) { setLeft(target); return; }
      still = Math.abs(r - last) < 0.3 ? still + 1 : 0;
      last = r;
      if (r >= target - 0.5 || still >= 12) setLeft(target); else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  // ÇEKMECE KASASI: tuval ana ekrandan alınır, çekmece arayüzünün içindeki sahne yuvasına oturur (yuva ölçülene dek görünmez). Tuval
  // yeniden kurulmaz — yalnız yeri ve boyu değişir; arayüz (kenar çubuğu) z-40'ta olduğundan tuval onun üstünde durur.
  const win = useAppStore(st => !!st.drawerEdit), stage = useAppStore(st => st.drawerStage);
  const style: React.CSSProperties = !win ? { position: 'absolute', top: 0, left: Math.max(0, Math.min(left, vw - 12)), bottom: 0, right: 0 }
    : stage ? { position: 'absolute', left: stage.x, top: stage.y, width: stage.w, height: stage.h, zIndex: 41, borderRadius: 9, overflow: 'hidden' }
      : { position: 'absolute', left: 0, top: 0, width: 480, height: 360, visibility: 'hidden' };
  return <div ref={boxRef} data-yago-viewport="" style={style}>{children}</div>;
};

/** Durum çubuğu parçası: etkin düzlem, çizim nesnesi sayısı ve imleç koordinatı. */
export const DraftStatus: React.FC = () => {
  const label = useDraft(s => (s.activePlane === GROUND_PLANE.id ? null : s.planes.find(p => p.id === s.activePlane)?.label ?? 'Face'));
  const count = useDraft(s => s.entities.reduce((n, e) => n + (e.ref || e.plane !== s.activePlane ? 0 : 1), 0));
  const selected = useDraft(s => s.selection.length), x = useDraft(s => (s.cursor && s.cmd ? Math.round(s.cursor.p.x * 10) / 10 : null));
  const y = useDraft(s => (s.cursor && s.cmd ? Math.round(s.cursor.p.y * 10) / 10 : null));
  if (label === null) return null;   // çizim yalnız yüzde
  const cap: React.CSSProperties = { color: '#9c9590', fontSize: '10.5px', fontWeight: 420, letterSpacing: '0.05em', textTransform: 'uppercase' };
  const val: React.CSSProperties = { color: '#44403c', fontSize: '11px', fontWeight: 500, fontFamily: MONO_FONT };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, paddingLeft: 10, borderLeft: '1px solid rgba(60,50,40,0.14)' }}>
      <span style={cap}>Sketch</span><span style={val}>{label} · {count}{selected ? ` (${selected} sel)` : ''}</span>
      {x !== null && y !== null && <span style={{ ...val, color: '#0f766e' }}>X {x.toFixed(1)}  Y {y.toFixed(1)}</span>}
    </div>
  );
};

// ═════════════════════════════════════════════════ 3B ÖLÇÜLENDİRME (Dim.ts çekirdeğinin sahne katmanı) ═════════════════════════════════════════════════
/* 3B ÖLÇÜLENDİRME GÖRÜNÜMÜ — Dim.ts çekirdeğinin sahne katmanı (DimLayer, Canvas içinde): ölçüler, önizleme, yakalama işareti, stil penceresi.
   Araç düğmeleri üst araç çubuğunda, yakalama düğmeleri durum çubuğunun sağındadır (ikisi de Ui.tsx; komut satırı kaldırıldı, yankısı durum çubuğunda).
   Fare (komut etkinken): sol TIK nokta / nesne (basılı sürükle = döndür; bkz. Geometry › TIK ≠ SÜRÜKLEME), sağ tık (sürüklemeden) Enter, sağ sürükle kaydır, tekerlek yakınlaş.
   Boştayken: ölçünün çizgisine / okuna / yazısına tık = seç (Shift ekler), sürükle = ölçü çizgisini taşı, Delete ya da yazının yanındaki × = sil. */

type V = THREE.Vector3;
const HALO = '0 0 2px #fffdf9,0 0 2px #fffdf9,0 0 3px #fffdf9,0 0 5px #fffdf9,0 0 7px #fffdf9';
const ORDER = 1100;
const pts3 = (l: V[]) => l.map(p => [p.x, p.y, p.z] as [number, number, number]);

// ═════════════════════════════════════════════════ ÖLÇÜ · 1. SAHNE KATMANI ═══════════════════════════════════════════════════
/** Verilen noktada bir pikselin mm karşılığı; %8'den çok değişince yeniden çizdirir (yakınlaşınca boşluklar piksel olarak aynı kalsın). */
function useWpp(at: V): number {
  const camera = useThree(s => s.camera), size = useThree(s => s.size);
  const [w, setW] = useState(() => wppAt({ cam: camera, w: size.width, h: size.height }, at));
  useFrame(() => { const n = wppAt({ cam: camera, w: size.width, h: size.height }, at); if (Math.abs(n - w) > w * 0.08) setW(n); });
  return w;
}
const CIRCLE: [number, number, number][] = Array.from({ length: 17 }, (_, i) => [0.24 * Math.cos((i / 16) * Math.PI * 2), 0.24 * Math.sin((i / 16) * Math.PI * 2), 0]);
const ARROW_PTS: Record<ArrowKind, [number, number, number][]> = {
  open: [[1, 0.3, 0], [0, 0, 0], [1, -0.3, 0]],
  closed: [[0, 0, 0], [1, 0.2, 0], [1, -0.2, 0], [0, 0, 0]],
  tick: [[0.55, -0.55, 0], [-0.55, 0.55, 0]],
  dot: CIRCLE,
};
const TRI_GEO = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, -0.2, 0, 1, 0.2, 0], 3)); return g; })();
const DOT_GEO = new THREE.CircleGeometry(0.24, 16);
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _s = new THREE.Vector3();
/** Ok ucu: ekranda sabit boy, her karede kameraya dönük düzleme yatırılır. dir = okun gösterdiği yön. */
const Arrow: React.FC<{ tip: V; dir: V; px: number; kind: ArrowKind; color: string }> = ({ tip, dir, px, kind, color }) => {
  const ref = useRef<THREE.Group>(null);
  const camera = useThree(s => s.camera), size = useThree(s => s.size);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const s = wppAt({ cam: camera, w: size.width, h: size.height }, tip) * px;
    _x.copy(dir).negate().normalize();
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) _z.copy(camera.position).sub(tip); else camera.getWorldDirection(_z).negate();
    _y.crossVectors(_z, _x);
    if (_y.lengthSq() < 1e-10) _y.set(0, 1, 0).cross(_x);
    _y.normalize(); _z.crossVectors(_x, _y);
    g.matrix.makeBasis(_x, _y, _z).scale(_s.set(s, s, s)).setPosition(tip);
    g.matrixWorldNeedsUpdate = true;
  });
  return (
    <group ref={ref} matrixAutoUpdate={false}>
      <Line points={ARROW_PTS[kind]} color={color} lineWidth={1.25} depthTest={false} depthWrite={false} transparent renderOrder={ORDER + 1} />
      {(kind === 'closed' || kind === 'dot') && (
        <mesh geometry={kind === 'closed' ? TRI_GEO : DOT_GEO} renderOrder={ORDER + 1}>
          <meshBasicMaterial color={color} side={THREE.DoubleSide} depthTest={false} depthWrite={false} transparent />
        </mesh>
      )}
    </group>
  );
};
let pendingDrag: { id: string; x: number; y: number } | null = null;
type ItemProps = { d: Dim; R: RCtx; st: DimStyle; color: string; width?: number; selected?: boolean };
const DEL_BTN: React.CSSProperties = {
  width: 16, height: 16, borderRadius: 8, border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  background: '#ea580c', color: '#fffdf9', fontSize: 12, lineHeight: 1, fontWeight: 700, boxShadow: '0 1px 4px rgba(124,45,18,0.4)', pointerEvents: 'auto',
};
/** Tek ölçü: ince çizgiler, açık ok uçları, kutusuz beyaz haleli yazı. Tıklama / sürükleme sahne düzeyinde ele alınır (çizgi, ok ve yazı aynı davranır);
 *  seçiliyken yazının yanında tek tıkla silen × çıkar. */
const DimItem: React.FC<ItemProps> = React.memo(({ d, R, st, color, width = 1, selected = false }) => {
  const center = useMemo(() => dimCenter(d, R), [d, R]);
  const wpp = useWpp(center);
  const dr = useMemo(() => drawDim(d, R, wpp, st), [d, R, wpp, st]);
  if (!dr) return null;
  return (
    <>
      {dr.lines.map((l, i) => l.length > 1 && (
        <Line key={`${i}:${l.length}`} points={pts3(l)} color={color} lineWidth={width} depthTest={false} depthWrite={false} transparent renderOrder={ORDER} />
      ))}
      {dr.arrows.map((a, i) => <Arrow key={i} tip={a.tip} dir={a.dir} px={st.arrow} kind={st.arrowKind} color={color} />)}
      {(dr.text || selected) && (
        <Html position={dr.at} center zIndexRange={[38, 0]} style={{ pointerEvents: 'none' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, pointerEvents: 'none' }}>
            {dr.text && (
              <div style={{
                fontFamily: MONO_FONT, fontSize: st.text, fontWeight: 620, color, textShadow: HALO, whiteSpace: 'nowrap', userSelect: 'none', lineHeight: 1,
                padding: '2px 3px', borderRadius: 3, boxShadow: selected ? `0 0 0 1px ${COL.sel}` : 'none', background: selected ? 'rgba(255,247,237,0.92)' : 'transparent',
              }}>{dr.text}</div>
            )}
            {selected && (
              <button style={DEL_BTN} title="Remove this dimension (Delete)" aria-label="Remove dimension"
                onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); selectDim(d.id); dimDelete(); }}>×</button>
            )}
          </div>
        </Html>
      )}
    </>
  );
});
DimItem.displayName = 'DimItem';
const NOTE: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 2, padding: '4px 7px', borderRadius: 6, background: 'rgba(253,252,250,0.96)', border: '1px solid rgba(60,50,40,0.18)',
  boxShadow: '0 4px 14px -4px rgba(40,30,20,0.28)', fontFamily: MONO_FONT, fontSize: 11, fontWeight: 600, color: '#1c1917', whiteSpace: 'nowrap', userSelect: 'none',
};
/** Geçici çizim: hayalet ölçüler, lastik çizgi, vurgulanan kenar, alan dolgusu, imleç yanında okuma. */
const PreviewLayer: React.FC<{ pv: Preview; R: RCtx; st: DimStyle; color: string; dashed: boolean; wpp: number }> = ({ pv, R, st, color, dashed, wpp }) => {
  const fill = useMemo(() => {
    if (!pv.fill || pv.fill.length < 3) return null;
    const pos: number[] = [];
    for (let i = 1; i + 1 < pv.fill.length; i++) for (const p of [pv.fill[0], pv.fill[i], pv.fill[i + 1]]) pos.push(p.x, p.y, p.z);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }, [pv.fill]);
  useEffect(() => () => { fill?.dispose(); }, [fill]);
  return (
    <>
      {fill && <mesh geometry={fill} renderOrder={ORDER - 2}><meshBasicMaterial color={color} transparent opacity={0.14} side={THREE.DoubleSide} depthTest={false} depthWrite={false} /></mesh>}
      {pv.hi?.map((l, i) => l.length > 1 && <Line key={`h${i}:${l.length}`} points={pts3(l)} color={COL.hi} lineWidth={2.8} depthTest={false} depthWrite={false} transparent renderOrder={ORDER - 1} />)}
      {pv.lines?.map((l, i) => l.length > 1 && (
        <Line key={`l${i}:${l.length}`} points={pts3(l)} color={dashed ? COL.rubber : color} lineWidth={dashed ? 1 : 1.4} dashed={dashed} dashSize={wpp * 6} gapSize={wpp * 4}
          depthTest={false} depthWrite={false} transparent renderOrder={ORDER} />
      ))}
      {pv.dims?.map(d => <DimItem key={d.id} d={d} R={R} st={st} color={color} width={1.3} />)}
      {pv.note?.length && pv.at ? (
        <Html position={pv.at} zIndexRange={[46, 0]} style={{ pointerEvents: 'none', transform: 'translate(18px, 16px)' }}>
          <div style={NOTE}>{pv.note.map((t, i) => <span key={i} style={i ? { fontWeight: 500, color: '#57534e' } : undefined}>{t}</span>)}</div>
        </Html>
      ) : null}
    </>
  );
};
const CROSS_CURSOR = 'crosshair';
const PICK_CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15"><rect x="3.5" y="3.5" width="8" height="8" fill="none" stroke="#1c1917" stroke-width="1.2"/></svg>')}") 7 7, crosshair`;

export const DimLayer: React.FC = () => {
  const camera = useThree(s => s.camera), gl = useThree(s => s.gl), controls = useThree(s => s.controls) as unknown as { mouseButtons?: { MIDDLE?: number } } | null;
  const shapes = useAppStore(s => s.shapes), iso = useDraft(s => s.isolate);
  const dims = useDim(s => s.dims), selection = useDim(s => s.selection), visible = useDim(s => s.visible), st = useDim(s => s.style);
  const cmd = useDim(s => s.cmd), cursor = useDim(s => s.cursor), preview = useDim(s => s.preview), result = useDim(s => s.result);
  const hoverId = useDim(s => s.hoverId), styleOpen = useDim(s => s.styleOpen);
  const focus = useAppStore(s => (focusBlurred(s) || focusSoloed(s) ? s.focusId : null)), own = useMemo(() => (focus ? moduleIds(focus, shapes) : null), [focus, shapes]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const R = useMemo(() => rctx(shapes), [shapes, iso, focus]);
  const active = !!cmd, kind = cmd?.kind ?? null;
  const live = useRef({ camera });
  live.current = { camera };

  useEffect(() => {
    gl.domElement.style.cursor = !active ? (hoverId ? 'pointer' : '') : kind === 'pick' ? PICK_CURSOR : CROSS_CURSOR;
    return () => { gl.domElement.style.cursor = ''; };
  }, [gl, active, kind, hoverId]);
  // Komut sürerken sol TIK nokta seçer; sol tuş basılı sürüklenirse görünüm döner (Geometry › TIK ≠ SÜRÜKLEME). Orta tuşla döndürme alışkanlığı da durur.
  useEffect(() => {
    const mb = controls?.mouseButtons;
    if (!active || !mb) return;
    const prev = mb.MIDDLE;
    mb.MIDDLE = THREE.MOUSE.ROTATE;
    return () => { mb.MIDDLE = prev; };
  }, [active, controls]);

  // Fare: pencere düzeyinde yakalama aşaması — komut etkinken tıklama gövde / panel işleyicilerine ULAŞMAZ.
  useEffect(() => {
    const el = gl.domElement, rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let rightDown: { x: number; y: number } | null = null, swallow = false, press: PressAt | null = null, downEaten = false;
    const cursorOf = (e: MouseEvent): Cursor => {
      const r = el.getBoundingClientRect(), cam = live.current.camera;
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, cam);
      return { x: e.clientX - r.left, y: e.clientY - r.top, ray: rc.ray.clone(), view: { cam, w: r.width, h: r.height } };
    };
    const inViewCube = (e: MouseEvent) => overViewCube(el, e);
    const onMove = (e: PointerEvent) => {
      // Ölçüden (çizgi / ok / yazı) sürükleme: 4 pikseli geçince başlar.
      if (pendingDrag && !useDim.getState().dragId && Math.hypot(e.clientX - pendingDrag.x, e.clientY - pendingDrag.y) > 4) beginDimDrag(pendingDrag.id);
      if (useDim.getState().dragId) { dragDimTo(cursorOf(e)); e.stopPropagation(); return; }
      // Boştayken: imlecin altındaki ölçü (tıklanabilir olduğu imleçten ve durum çubuğundan anlaşılır).
      if (!dimActive()) { dimHover(e.target === el && e.buttons === 0 && !inViewCube(e) ? cursorOf(e) : null); return; }
      if (e.target !== el) { dimPointerLeave(); return; }
      dimPointerMove(cursorOf(e));
      if (e.buttons === 0 && !inViewCube(e)) e.stopPropagation();   // komut sırasında gövde hover efektleri tetiklenmesin
    };
    const onDown = (e: PointerEvent) => {
      swallow = false; downEaten = false; press = null;
      if (!dimActive()) {
        // Ölçüye basış = seç + sürüklemeye hazır (Shift ekler / çıkarır); gövdeye ve kameraya geçmez. Boş yere TIK seçimi bırakır (sürükleme = döndürme).
        if (e.button !== 0 || e.target !== el || inViewCube(e)) return;
        const id = dimHover(cursorOf(e));
        if (id) { selectDim(id, e.shiftKey); pendingDrag = { id, x: e.clientX, y: e.clientY }; swallow = true; downEaten = true; e.stopPropagation(); }
        else if (useDim.getState().selection.length) press = pressStart(e, false);
        return;
      }
      if (e.target !== el || inViewCube(e)) return;
      if (e.button === 2) { rightDown = { x: e.clientX, y: e.clientY }; return; }
      if (e.button === 0) press = pressStart(e);   // nokta bırakınca seçilir; sürükleme görünümü döndürür
    };
    const onUp = (e: PointerEvent) => {
      pendingDrag = null;
      if (e.button === 0 && press) {
        const still = pressStill(press, e); press = null;
        if (still) { if (dimActive()) { dimPointerClick(cursorOf(e)); swallow = true; } else selectDim(null); }
      }
      if (useDim.getState().dragId) { endDimDrag(); e.stopPropagation(); }
      if (e.button === 2 && rightDown) {
        const still = Math.hypot(e.clientX - rightDown.x, e.clientY - rightDown.y) < 5;
        rightDown = null;
        if (still && dimActive()) dimEnter();
      }
      if (downEaten && e.button === 0) { e.stopPropagation(); downEaten = false; }
    };
    const onClick = (e: MouseEvent) => { if (swallow) { e.stopPropagation(); swallow = false; } };
    return listen(window, { pointermove: onMove, pointerdown: onDown, pointerup: onUp, click: onClick }, true);
  }, [gl]);

  const selSet = useMemo(() => new Set(selection), [selection]);
  return (
    <>
      {visible && dims.map(d => {
        if (own && dimOutside(d, own)) return null;   // odakta yalnız o modülün ölçüleri
        const sel = selSet.has(d.id), hov = !active && hoverId === d.id;
        return <DimItem key={d.id} d={d} R={R} st={st} color={sel ? COL.sel : hov ? COL.hover : st.color} width={sel || hov ? 1.7 : 1} selected={sel && !active} />;
      })}
      {result && !active && <PreviewLayer pv={result} R={R} st={st} color={COL.result} dashed={false} wpp={1} />}
      {active && preview && <PreviewLayer pv={preview} R={R} st={st} color={COL.ghost} dashed wpp={cursor?.wpp ?? 1} />}
      {active && cursor?.snap && (
        <Html position={cursor.p} center zIndexRange={[45, 0]} style={{ pointerEvents: 'none' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, transform: 'translateY(9px)' }}>
            <SnapGlyph kind={cursor.snap} />
            <span style={{ ...NOTE, padding: '1px 5px', fontFamily: UI_FONT, fontSize: 9.5, color: COL.hi }}>{SNAP_LABEL[cursor.snap]}</span>
          </div>
        </Html>
      )}
      {styleOpen && <Html fullscreen zIndexRange={[60, 0]} style={{ pointerEvents: 'none' }}><StylePanel /></Html>}
    </>
  );
};

// ═════════════════════════════════════════════════ 2. STİL PENCERESİ ══════════════════════════════════════════════════
const ARROWS: ArrowKind[] = ['open', 'closed', 'tick', 'dot'];
const INKS = ['#1c1917', '#1f5578', '#b91c1c', '#0f766e'];
const POP: React.CSSProperties = {
  position: 'absolute', top: 12, left: '50%', transform: 'translateX(-50%)', width: 236, padding: '10px 12px 12px', background: '#fff', border: '1px solid #e4dfd7',
  borderRadius: 10, boxShadow: '0 12px 36px -4px rgba(40,30,20,0.14),0 4px 12px -2px rgba(40,30,20,0.06)', display: 'flex', flexDirection: 'column', gap: 9,
  fontFamily: UI_FONT, pointerEvents: 'auto',
};
const POP_LABEL: React.CSSProperties = { fontSize: 9.5, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#8a8378', marginBottom: 4 };
function Choice<X extends string | number>({ title, value, options, show, onPick }: { title: string; value: X; options: X[]; show: (x: X) => React.ReactNode; onPick: (x: X) => void }) {
  return (
    <div>
      <div style={POP_LABEL}>{title}</div>
      <div style={{ display: 'flex', gap: 3 }}>
        {options.map(x => {
          const on = x === value;
          return (
            <button key={String(x)} onClick={() => onPick(x)} aria-pressed={on}
              style={{
                flex: 1, height: 24, borderRadius: 5, border: 'none', cursor: 'pointer', fontFamily: MONO_FONT, fontSize: 11, fontWeight: on ? 650 : 500, outline: 'none',
                color: on ? '#c2410c' : '#57534e', background: on ? '#fff1e6' : '#f4f2ee', boxShadow: on ? 'inset 0 0 0 1px rgba(234,88,12,0.4)' : 'inset 0 0 0 1px rgba(60,50,40,0.08)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>{show(x)}</button>
          );
        })}
      </div>
    </div>
  );
}
/** Ölçü stili (DIMSTYLE ya da Measure › Dimension Style): ondalık, yazı boyu, ok ucu, renk — tüm ölçülere birden uygulanır. */
const StylePanel: React.FC = () => {
  const st = useDim(s => s.style);
  const zeros = (n: number) => (n ? `0.${'0'.repeat(n)}` : '0');
  return (
    <div style={POP} role="dialog" aria-label="Dimension style" onPointerDown={e => e.stopPropagation()}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 12, fontWeight: 650, color: '#1c1917' }}>Dimension style</span>
        <button onClick={() => setStyleOpen(false)} aria-label="Close" title="Close (Esc)"
          style={{ width: 20, height: 20, border: 'none', borderRadius: 5, background: 'transparent', color: '#8a8378', cursor: 'pointer', fontSize: 15, lineHeight: 1 }}>×</button>
      </div>
      <Choice title="Decimals" value={st.prec} options={[0, 1, 2, 3]} show={zeros} onPick={prec => setDimStyle({ prec })} />
      <Choice title="Angle decimals" value={st.aprec} options={[0, 1, 2]} show={n => `${zeros(n)}°`} onPick={aprec => setDimStyle({ aprec })} />
      <Choice title="Text size" value={st.text} options={[10, 11, 12, 13, 14, 16]} show={n => n} onPick={text => setDimStyle({ text })} />
      <Choice title="Arrowheads" value={st.arrowKind} options={ARROWS} onPick={arrowKind => setDimStyle({ arrowKind })}
        show={k => (
          <svg width={26} height={12} viewBox="0 0 26 12" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 6h20" />
            {k === 'open' && <path d="M8 3 3 6l5 3" />}
            {k === 'closed' && <path d="M8 3.6 3 6l5 2.4z" fill="currentColor" />}
            {k === 'tick' && <path d="M1 9 6 3" />}
            {k === 'dot' && <circle cx="3.6" cy="6" r="1.9" fill="currentColor" />}
          </svg>
        )} />
      <Choice title="Color" value={st.color} options={INKS} onPick={color => setDimStyle({ color })}
        show={c => <span style={{ width: 12, height: 12, borderRadius: 6, background: c, display: 'block' }} />} />
    </div>
  );
};
