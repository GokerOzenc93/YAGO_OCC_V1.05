/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   MODÜL ARAÇLARI — sahnedeki dolabın (modülün) taşıma · döndürme · noktadan noktaya · kopyalama araçları ve sağ tık menüsü.
   ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
   TAŞIMA (Move)        altı ok (modülün kendi eksenlerinde). OKA TIK → mesafe yazılır, gideceği yer akan hayalet çizgilerle görünür, Enter uygular.
                        OKU SÜRÜKLE → modül o eksende kayar; komşu modülün yüzüne / hizasına, duvara, zemine yakalanır.
                        ORTADAKİ DÜĞMEYİ SÜRÜKLE → katalogdan yerleşir gibi: imleci izler, duvara ve komşu dolaba yapışır (CatalogService.solvePose).
   DÖNDÜRME (Rotate)    eksen noktası (orta / köşe) → halka → açı; döneceği yer hayaletle ve açı dilimiyle görünür.
   NOKTADAN NOKTAYA     modülün bir noktası → gideceği nokta (nesne yakalama: Dim.scan); hayalet imleci izler, tık taşır.
   KOPYA                CatalogService.startCopyPlacing: kopyanın silüeti imlece gelir, tık yerleştirir.
   BASILI TUTUP TAŞIMA  araç seçmeden: seçili modüle basılı tut + sürükle (HoldMove · freeDrag); beklemeden sürüklemek görünümü döndürür.
   SEÇİLENİ SİL         araç çubuğundaki çöp kutusu + Delete tuşu (deleteTarget).
   SAĞ TIK MENÜSÜ       modül kipinde modülün üstünde, sürüklemeden sağ tık: imlecin çevresine dağılan yuvarlak düğmeler (ModuleRadialMenu — CadApp'te, tuvalin dışında).
   TEK YAZIM: modülün yeri / dönüşü yalnız `placeModule` → store.updateShape ile değişir (gövde + panelleri + yerleşmiş çekmece kasaları + grup
   üyeleri AYNI yazımda). Sürükleme sırasında sahne grupları canlı oynatılır (LiveMove); bırakınca da vazgeçince de gruplar depodaki dönüşüme
   geri alınır — yarım hareket sahnede kalmaz (eski TransformControls taşımasında sürükleme yarıda kesilince küp ve aksesuarları bir yerde,
   paneller başka yerde kalıyordu; bkz. Scene.ShapeWithTransform › KÖK NEDEN).
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
import * as THREE from 'three';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { holdOff, useTouch } from '../Input';
import { type RootState, useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei/web/Html';
import {
  type BendPoint, type BendStep, bendSteps, type PanelBend, type PanelSplit, type SplitAt, type SplitSpan, type VirtualFace, inFocus, sceneSwap, vfOfPanel,
  type AppState, type FacePickList, type SceneToolStatus, type Shape, Tool, ViewMode, childPanelsOf, facePickGeo, escapeOwners, moduleIds, panelOfVf, requestRebuild,
  rigidXformMap, rowVfId, shapeById, useAppStore, useFaceRolePicking, useSidebarNav, useStoreFields, focusBlurred, focusSoloed, leftInsetNow,
} from './store';
import { type ExtrudeStep, cloneJson, genId, largestFaceNormal, round1, splitRefCorners, type AxisDir, type AxisLetter, type Vec3, type PressAt, axisDirToVec, flatGroupOfFace, getFacesAndGroups, getShapeMatrix, groupIndexOfFace, listen, outlineGeometry, flatOutlineGeometry, pressStart, pressStill, uniqueMeshPoints } from './Geometry';
import {
  AXIS_DISPLAY, AXIS_RGB, EDGE_ANGLE_THRESHOLD, EX_TEXT, EdgeLines, GizmoDot, SCENE_EX, SceneAngleSector, SceneExArrow, SceneNumInput, ScenePanelGhost, SceneRotateRing,
  enterBodyEdit, gk, numOf, parseNonZero, pickPos, safeEdgePoints, worldPerPixel,
} from './Scene';
import { type IconName } from './Icons';
import { Icon, MONO_FONT, UI_FONT } from './Ui';
import { SnapGlyph, editBendLine } from './DraftView';
import { customPanelName, panelTypeOf, panelNameOf } from './ConnectorService';
import { type DoorRun, runAt, runNearest, runTo3, deleteDoorGroupWithMembers, doorGroupName } from './DoorService';
import { backGroupName, deleteBackGroupWithMembers } from './BackService';
import { type CornerJoint, cornerJointsOf, deletePanelGroupWithMembers, swapCornerJoint } from './PanelGroupService';
import { bodyFrontAxis, bodyRoleFaces, deletePlinthSetAndSync, finishPlinthEdit, isPlinthRow } from './PlinthService';
import { removeDrawerBay } from './DrawerService';
import { SNAP_LABEL, type Shape2, type SnapKind, enterKey, eraseSelection, useDraft } from './Draft';
import { type Cursor, dimActive, dimDelete, rctx, scan, useDim } from './Dim';
import { type WallFace, deleteItem, useSpace, wallSnapFaces } from './Space';
import { occludes, solidHit, useMats } from './MaterialService';
import { type ModBox, type Pose, bodyTransform, captureModule, rotXZ, sceneModBoxes, solvePose, startCopyPlacing, useCatalog, wrapPi } from './CatalogService';
import { type NotchLive, beginNotchLive } from './NotchService';
import { type BendPath, bendAtOf, bendFrameOf, bendPath, bendPolyline, bentVfOf, curvedRunOfVf, panelStepMatrix, runExtentOf, whenBodySettled } from './PanelEngine';

// ═════════════════════════════════════════════════ 1. DURUM · HESAP ═════════════════════════════════════════════════
type V = THREE.Vector3;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const t3 = (v: V): Vec3 => [v.x, v.y, v.z];
const clean = (n: number) => { const r = Math.round(n * 1e4) / 1e4; return Object.is(r, -0) ? 0 : r; };
const fmtMm = (v: number) => String(Math.round(v * 10) / 10);
const MOVE_DIRS: AxisDir[] = ['x+', 'x-', 'y+', 'y-', 'z+', 'z-'];
const ROT_LETTERS: AxisLetter[] = ['x', 'y', 'z'];
/** Süren sürükleme: eksen boyunca kaydırma ya da serbest (katalogdan yerleşir gibi) taşıma. */
interface ModDrag {
  kind: 'axis' | 'free'; axis: AxisDir | null; /** eksen boyunca gidilen yol (mm) */ dist: number;
  /** yakalandığı yer, cümle parçası olarak: "against a module", "on a wall" (durum çubuğu) */ snap: string | null; clash: boolean;
  /** serbest taşımada modülün o anki kutusu (kanonik çerçevede; bkz. CatalogService) */ pose: { o: Vec3; a: number; box: number[] } | null;
}
interface ModMenu { x: number; y: number; /** imlecin altındaki modül */ shapeId: string }
interface ModToolState {
  /** taşıma: mesafe bekleyen ok */ axis: AxisDir | null;
  /** döndürme: açı bekleyen halka · eksen noktası (dünya; null = modülün ortası) */ rotAxis: AxisLetter | null; pivot: Vec3 | null;
  drag: ModDrag | null;
  /** noktadan noktaya: alınan ilk nokta · imlecin altındaki nokta */ p2pFrom: Vec3 | null; p2pAt: { p: Vec3; kind: SnapKind | null } | null;
  menu: ModMenu | null;
  /** seçili modüle basılı tutuldu: sürüklenirse taşınacak (HoldMove) */ held: boolean;
}
const useModTool = create<ModToolState>(() => ({ axis: null, rotAxis: null, pivot: null, drag: null, p2pFrom: null, p2pAt: null, menu: null, held: false }));
const mset = useModTool.setState, mget = useModTool.getState;
const closeModMenu = () => { if (mget().menu) mset({ menu: null }); };

/** Depo başka bir sahne işindeyken (panel / raf / kapak yerleşimi, panel araçları, çekmece atölyesi …) modül araçları ve sağ tık menüsü beklemede. */
const appBusy = (a: AppState): boolean => !!(a.raycastMode || a.volumePickMode || a.doorPickMode || a.backPickMode || a.plinthPickMode || a.quickBodyMode || a.drawerEdit
  || a.drawerFit || a.hingeFit || a.liftFit || a.hangerFit || a.bayDraft || a.faceExtrudeMode || a.panelMoveMode || a.panelRotateMode || a.sceneExtrudePanelId
  || a.refIsolateId || a.doorRefPickGroupId || a.backRefPickGroupId || a.viewMode === ViewMode.RENDER);
type DraftBusy = Pick<ReturnType<typeof useDraft.getState>, 'cmd' | 'planePick' | 'isolate' | 'session' | 'bodyPreview' | 'catPlacing' | 'activePlane'>;
const draftBusy = (d: DraftBusy): boolean => !!(d.cmd || d.planePick || d.isolate || d.session || d.bodyPreview || d.catPlacing || d.activePlane !== 'ground');
const spaceBusy = (s: ReturnType<typeof useSpace.getState>): boolean => !!(s.tool || s.move || s.grab);
/** Sahne şu an başka bir komutta mı (olay işleyicilerinden: anlık okuma). */
function sceneBusyNow(): boolean {
  const d = useDraft.getState();
  return appBusy(useAppStore.getState()) || draftBusy(d) || dimActive() || (d.matOpen && !!useMats.getState().tool) || spaceBusy(useSpace.getState());
}
/** Aynısı bileşenler için (depolar değişince yeniden çizilir). */
function useSceneBusy(): boolean {
  const a = useAppStore(appBusy), d = useDraft(draftBusy), dim = useDim(s => !!s.cmd), mat = useDraft(s => s.matOpen), brush = useMats(s => !!s.tool), sp = useSpace(spaceBusy);
  return a || d || dim || (mat && brush) || sp;
}
/** Taşınabilir modül mü: gövde (panel değil), kasa gövdesi değil, katalogdan geçici açılmış değil, grubun referans kutusu değil. */
const isModule = (s: Shape | undefined | null, a: Pick<AppState, 'tempBodyId'>): s is Shape =>
  !!s && s.type !== 'panel' && !s.parameters?.drawerUnitId && !s.parameters?.drawerHost && !s.isReferenceBox && s.id !== a.tempBodyId && s.isolated !== false;
const partSelected = (a: AppState): boolean => a.selectedPanelRow !== null || !!a.selectedPanelGroupId || !!a.selectedDoorGroupId || !!a.selectedBackGroupId;
/** Araçların üzerinde çalıştığı modül: Modül kipinde seçili gövde (bir parçası seçili değilken). */
const toolModule = (a: AppState): Shape | null => {
  const s = a.selectedShapeId ? shapeById(a.selectedShapeId, a.shapes) : undefined;
  return isModule(s, a) && !a.panelSelectMode && !partSelected(a) ? s : null;
};

/* ───────── modülün kutusu · kenarları (depodan; sahne taranmaz) ───────── */
function geoBox(geo: THREE.BufferGeometry | undefined | null): THREE.Box3 | null {
  if (!geo?.getAttribute?.('position')) return null;
  if (!geo.boundingBox) geo.computeBoundingBox();
  return geo.boundingBox && !geo.boundingBox.isEmpty() ? geo.boundingBox : null;
}
/** Modülün GÖVDE-YEREL kutusu: gövdenin katısı + panelleri (panel geometrisi gövde-yereldir: kapaklar, taşmış paneller dahil). */
function moduleLocalBox(body: Shape, shapes: Shape[]): THREE.Box3 {
  const out = new THREE.Box3(), b = geoBox(body.geometry);
  if (b) out.union(b);
  for (const p of childPanelsOf(body.id, shapes)) { const pb = geoBox(p.geometry); if (pb) out.union(pb); }
  if (out.isEmpty()) out.set(V3(), V3(1, 1, 1));
  return out;
}
/** Kutunun 12 kenarı (`boxCorners` sırasındaki köşe çiftleri). */
const BOX_E = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
const boxCorners = (b: THREE.Box3, m: THREE.Matrix4): V[] =>
  Array.from({ length: 8 }, (_, i) => V3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m));
const _edges = new WeakMap<THREE.BufferGeometry, Vec3[]>();
const edgesOf = (geo: THREE.BufferGeometry | undefined | null): Vec3[] => {
  if (!geo) return [];
  let e = _edges.get(geo);
  if (!e) { e = safeEdgePoints(geo, EDGE_ANGLE_THRESHOLD) ?? []; _edges.set(geo, e); }
  return e;
};
/** Hayaletin çizgileri (gövde-yerel): gövde + panellerin BİÇİM kenarları (delik / kanal / bağlayıcı kesimleri çizilmez: hayalet sade kalsın).
 *  Çok kalabalık modülde yalnız gövde ve panel kutuları. */
function moduleEdges(body: Shape, shapes: Shape[]): Vec3[] {
  const panels = childPanelsOf(body.id, shapes), out: Vec3[] = [...edgesOf(body.geometry)];
  for (const p of panels) for (const q of edgesOf(outlineGeometry(p) ?? p.geometry)) out.push(q);
  if (out.length <= 9000) return out;
  const lite: Vec3[] = [...edgesOf(body.geometry)];
  const I = new THREE.Matrix4();
  for (const p of panels) { const b = geoBox(p.geometry); if (!b) continue; const c = boxCorners(b, I); for (const i of BOX_E) lite.push(t3(c[i])); }
  return lite;
}
interface ModFrame {
  M: THREE.Matrix4; inv: THREE.Matrix4; box: THREE.Box3; center: Vec3; size: V; base: number;
  /** yerel eksenlerin dünyadaki yönü */ axes: Record<AxisLetter, V>;
  arrows: Array<{ axis: AxisDir; origin: Vec3; normal: V; local: V }>; corners: V[];
}
function modFrame(body: Shape, shapes: Shape[]): ModFrame {
  const M = getShapeMatrix(body), box = moduleLocalBox(body, shapes), c = box.getCenter(V3()), sz = box.getSize(V3());
  const arrows = MOVE_DIRS.map(axis => {
    const local = axisDirToVec(axis), ext = Math.abs(local.x) * sz.x / 2 + Math.abs(local.y) * sz.y / 2 + Math.abs(local.z) * sz.z / 2;
    return { axis, local, origin: t3(c.clone().addScaledVector(local, ext).applyMatrix4(M)), normal: local.clone().transformDirection(M) };
  });
  const axes = Object.fromEntries(ROT_LETTERS.map(l => [l, axisDirToVec(`${l}+`).transformDirection(M)])) as Record<AxisLetter, V>;
  return { M, inv: M.clone().invert(), box, center: t3(c.clone().applyMatrix4(M)), size: sz, base: THREE.MathUtils.clamp(Math.max(sz.x, sz.y, sz.z) * 0.1, 40, 96), axes, arrows, corners: boxCorners(box, M) };
}

/* ───────── TEK YAZIM: modülün yeri / dönüşü ───────── */
/** Modülü yeni yerine / dönüşüne alır: gövde, panelleri, yerleşmiş çekmece kasaları ve grup üyeleri aynı depo yazımında (store.updateShape). */
function placeModule(id: string, to: { position: Vec3; rotation?: Vec3 }): boolean {
  const st = useAppStore.getState(), body = shapeById(id, st.shapes);
  if (!isModule(body, st)) return false;
  const position = to.position.map(clean) as Vec3, rotation = (to.rotation ?? body.rotation).map(clean) as Vec3;
  const same = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
  if (same(position, body.position) && same(rotation, body.rotation)) return false;
  st.updateShape(id, { position, rotation });
  return true;
}
function moveModuleBy(id: string, d: V): boolean {
  const body = shapeById(id);
  return !!body && placeModule(id, { position: [body.position[0] + d.x, body.position[1] + d.y, body.position[2] + d.z] });
}
/** Modülü dünyadaki bir eksen (nokta + yön) etrafında döndürür. Yalnız düşey eksende dönen gövdenin dönüşü yalın kalır ([0, açı, 0]). */
function rotateModuleAbout(id: string, pivot: V, axis: V, deg: number): boolean {
  const body = shapeById(id);
  if (!body) return false;
  const q = new THREE.Quaternion().setFromAxisAngle(axis.clone().normalize(), THREE.MathUtils.degToRad(deg));
  const pos = V3(...body.position).sub(pivot).applyQuaternion(q).add(pivot);
  const r0 = body.rotation;
  if (Math.abs(Math.abs(axis.y) - 1) < 1e-6 && Math.abs(r0[0]) < 1e-9 && Math.abs(r0[2]) < 1e-9)
    return placeModule(id, { position: t3(pos), rotation: [0, wrapPi(r0[1] + Math.sign(axis.y) * THREE.MathUtils.degToRad(deg)), 0] });
  const e = new THREE.Euler().setFromQuaternion(q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(r0[0], r0[1], r0[2], 'XYZ'))), 'XYZ');
  return placeModule(id, { position: t3(pos), rotation: [e.x, e.y, e.z] });
}

/* ───────── CANLI TAŞIMA: sürüklerken sahne grupları oynar, depo bırakınca yazılır ───────── */
type Xf = { position: Vec3; rotation: Vec3; scale: Vec3 };
class LiveMove {
  /** `mate`: aynı gruptaki (Ctrl+G) başka gövdenin şekli — depo ona farkı EKLER (store.updateShape), canlı gösterim de öyle. */
  private items: Array<{ id: string; init: Xf; obj: THREE.Object3D | null; mate: boolean }> = [];
  private from: Xf;
  private ids: string[];
  /** Kolon / kiriş kertiğinin canlı önizlemesi (NotchService): modül hareket ettikçe görüntüsü kertilir. */
  private notch: NotchLive | null = null;
  constructor(private scene: THREE.Scene, bodyId: string) {
    const st = useAppStore.getState(), body = shapeById(bodyId, st.shapes)!;
    this.from = { position: [...body.position] as Vec3, rotation: [...body.rotation] as Vec3, scale: [...body.scale] as Vec3 };
    const own = moduleIds(bodyId, st.shapes), mates = body.groupId ? st.shapes.filter(s => s.groupId === body.groupId && s.id !== bodyId).flatMap(s => [...moduleIds(s.id, st.shapes)]) : [];
    this.ids = [...own, ...mates.filter(id => !own.has(id))];
    for (const id of this.ids) {
      const host = this.hostOf(id);
      if (host) this.items.push({ id, init: { position: [...host.position] as Vec3, rotation: [...host.rotation] as Vec3, scale: [...host.scale] as Vec3 }, obj: null, mate: !own.has(id) });
    }
    try { this.notch = beginNotchLive(scene, bodyId); } catch (e) { console.warn('[YAGO][KERTİK] canlı önizleme açılamadı:', e); }
  }
  /** Sürükleme bitti: `to` = bırakılan yer (vazgeçildiyse null). */
  finish(to: { position: Vec3; rotation: Vec3 } | null): void {
    try { this.notch?.end(to); } catch (e) { console.warn('[YAGO][KERTİK] canlı önizleme kapatılamadı:', e); }
    this.notch = null;
  }
  /** Şeklin çizildiği dönüşüm: panel üst gövdesininkiyle çizilir. */
  private hostOf(id: string): Shape | undefined {
    const st = useAppStore.getState(), s = shapeById(id, st.shapes);
    return s?.type === 'panel' ? shapeById(String(s.parameters?.parentShapeId ?? ''), st.shapes) ?? s : s;
  }
  private objOf(it: { id: string; obj: THREE.Object3D | null }): THREE.Object3D | null {
    if (!it.obj || !it.obj.parent) it.obj = this.scene.getObjectByName(`shape-${it.id}`) ?? null;   // yeniden kurulan panelin grubu değişir
    return it.obj;
  }
  apply(to: { position: Vec3; rotation: Vec3 }): void {
    const carry = rigidXformMap(this.from, to), add = (a: Vec3, k: 'position' | 'rotation'): Vec3 => [a[0] + to[k][0] - this.from[k][0], a[1] + to[k][1] - this.from[k][1], a[2] + to[k][2] - this.from[k][2]];
    for (const it of this.items) {
      const g = this.objOf(it); if (!g) continue;
      const x = it.mate ? { position: add(it.init.position, 'position'), rotation: add(it.init.rotation, 'rotation') } : carry(it.init);
      g.position.set(...x.position); g.rotation.set(...x.rotation);
    }
    try { this.notch?.update(to); } catch (e) { console.warn('[YAGO][KERTİK] canlı önizleme:', e); this.notch?.dispose(); this.notch = null; }
  }
  /** Gruplar depodaki dönüşüme: bırakınca (yazımdan sonra) da vazgeçince de çağrılır — sahne her durumda depoyla aynı kalır. */
  sync(): void {
    for (const id of this.ids) {
      const host = this.hostOf(id), g = this.scene.getObjectByName(`shape-${id}`);
      if (!host || !g) continue;
      g.position.set(...host.position); g.rotation.set(...host.rotation); g.scale.set(...host.scale);
    }
  }
}

/* ───────── EKSEN BOYUNCA YAKALAMA ───────── */
/** Komşu dolaba yaslanma / hizalanma için yan uzaklık sınırı (mm). */
const ALIGN_REACH = 700;
interface SnapCand { t: number; label: string }
/** Modül `u` ekseninde kayarken yakalanacağı yerler (başlangıçtan mesafe): komşu modüle yaslanma, yüz hizası, duvar, zemin, başladığı yer. */
function axisSnapCands(body: Shape, f: ModFrame, u: V, shapes: Shape[]): SnapCand[] {
  const out: SnapCand[] = [{ t: 0, label: 'back where it started' }], st = useAppStore.getState();
  const helper = Math.abs(u.y) < 0.9 ? V3(0, 1, 0) : V3(1, 0, 0), v = V3().crossVectors(u, helper).normalize(), w = V3().crossVectors(u, v).normalize();
  const span = (pts: V[], d: V): [number, number] => { let a = Infinity, b = -Infinity; for (const p of pts) { const k = p.dot(d); if (k < a) a = k; if (k > b) b = k; } return [a, b]; };
  const [m0, m1] = span(f.corners, u), [v0, v1] = span(f.corners, v), [w0, w1] = span(f.corners, w);
  for (const s of shapes) {
    if (s.id === body.id || !isModule(s, st)) continue;
    const pts = boxCorners(moduleLocalBox(s, shapes), getShapeMatrix(s)), [o0, o1] = span(pts, u), [ov0, ov1] = span(pts, v), [ow0, ow1] = span(pts, w);
    const gv = Math.max(ov0 - v1, v0 - ov1), gw = Math.max(ow0 - w1, w0 - ow1);
    if (gv > ALIGN_REACH || gw > ALIGN_REACH) continue;
    if (gv < -1 && gw < -1) { out.push({ t: o0 - m1, label: 'against a module' }, { t: o1 - m0, label: 'against a module' }); }
    out.push({ t: o0 - m0, label: 'flush with a module' }, { t: o1 - m1, label: 'flush with a module' });
    if (gv >= -1 || gw >= -1) out.push({ t: o0 - m1, label: 'in line with a module' }, { t: o1 - m0, label: 'in line with a module' });
  }
  let minY = Infinity; for (const p of f.corners) if (p.y < minY) minY = p.y;
  if (Math.abs(u.y) > 0.9) {
    out.push({ t: -minY / u.y, label: 'on the floor' });
    const wb = useCatalog.getState().wallBase; if (wb > 0) out.push({ t: (wb - minY) / u.y, label: `at wall-cabinet height ${wb}` });
  } else {
    let faces: WallFace[] = []; try { faces = wallSnapFaces(); } catch { faces = []; }
    for (const face of faces) {
      const k = u.x * face.n[0] + u.z * face.n[1];
      if (Math.abs(k) < 0.35 || minY > face.h) continue;
      let smin = Infinity; for (const p of f.corners) smin = Math.min(smin, (p.x - face.a[0]) * face.n[0] + (p.z - face.a[1]) * face.n[1]);
      const t = -smin / k, L = Math.hypot(face.b[0] - face.a[0], face.b[1] - face.a[1]) || 1, dx = (face.b[0] - face.a[0]) / L, dz = (face.b[1] - face.a[1]) / L;
      let a0 = Infinity, a1 = -Infinity;
      for (const p of f.corners) { const al = (p.x + u.x * t - face.a[0]) * dx + (p.z + u.z * t - face.a[1]) * dz; if (al < a0) a0 = al; if (al > a1) a1 = al; }
      if (Math.min(a1, L) - Math.max(a0, 0) > 1) out.push({ t, label: 'against a wall' });
    }
  }
  return out;
}
/** Ham mesafe → yakalanmış mesafe. Yakalama yoksa tam milimetreye yuvarlanır. */
function snapAlong(raw: number, cands: SnapCand[], tol: number): { t: number; label: string | null } {
  let best: SnapCand | null = null, bd = tol;
  for (const c of cands) { const d = Math.abs(c.t - raw); if (d < bd) { bd = d; best = c; } }
  return best ? { t: best.t, label: best.label } : { t: Math.round(raw), label: null };
}
/** İmleç ışınına en yakın eksen noktası (eksen: `p` noktasından `u` yönünde): eksen parametresi. Eksen bakışa paralelse null. */
function axisParam(ray: THREE.Ray, p: V, u: V): number | null {
  const w0 = p.clone().sub(ray.origin), b = u.dot(ray.direction), d = u.dot(w0), e = ray.direction.dot(w0), den = 1 - b * b;
  return den < 0.015 ? null : (b * e - d) / den;
}

// ═════════════════════════════════════════════════ 2. SAHNE KATMANI ═════════════════════════════════════════════════
/** Durum çubuğu yönergesi. Boşken dokunmaz (başka aracın satırını silmez); satırı başka biri silerse (sağ tık menüsü kapandı) yeniden yazar. */
function useGuide(guide: SceneToolStatus | null) {
  const key = guide ? JSON.stringify(guide) : '', mine = useRef<SceneToolStatus | null>(null), empty = useAppStore(a => a.sceneExStatus === null);
  const drop = () => { const st = useAppStore.getState(); if (mine.current && st.sceneExStatus === mine.current) st.setSceneExStatus(null); mine.current = null; };
  useEffect(() => {
    if (!guide) { drop(); return; }
    if (mine.current && JSON.stringify(mine.current) === key && !empty) return;
    mine.current = guide; useAppStore.getState().setSceneExStatus(guide);
  }, [key, empty]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => drop, []);
}
type Three = RootState;
type OrbitLike = { enabled: boolean; mouseButtons?: { MIDDLE?: number } } | null;
const rayAt = (three: Three, x: number, y: number, rc: THREE.Raycaster): THREE.Ray => {
  const r = three.gl.domElement.getBoundingClientRect();
  rc.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), three.camera);
  return rc.ray;
};
let _dragEndAt = 0;
/** Sürükleme bıraktıktan hemen sonra gelen `click` ok seçimi sayılmasın. */
const justDragged = () => performance.now() - _dragEndAt < 320;

/** Sürüklemenin ortak iskeleti: 4 pikselden sonra başlar; her karede `step`; bırakınca yazılır, Esc / iptal eski yerine döndürür. Kamera
 *  denetimi basıldığı an kapanır (ok tutulurken görünüm dönmesin), bırakınca açılır. */
function runDrag(o: {
  get: () => Three; bodyId: string; x: number; y: number; root: THREE.Group | null;
  /** basılı tutarak taşıma: dokunmatikte sürükleme başlayana dek sağ tık menüsü (daha uzun basış) açılabilsin */ soft?: boolean; end?: () => void;
  /** olay zamanı (ms): sürükleme bundan ÖNCE başladıysa taşıma değildir, basış kameraya bırakılır. Sahne ağır çizilirken zamanlayıcı hareket olayından
   *  önce çalışabiliyor, hızlı kamera sürüklemesi dolabı kaydırıyordu */ since?: number;
  begin: () => boolean; step: (ray: THREE.Ray) => { to: { position: Vec3; rotation: Vec3 }; drag: ModDrag } | null;
}): void {
  const three = o.get(), controls = three.controls as unknown as OrbitLike, rc = new THREE.Raycaster();
  const body0 = shapeById(o.bodyId); if (!body0) return;
  const from = { position: [...body0.position] as Vec3, rotation: [...body0.rotation] as Vec3 };
  if (controls) controls.enabled = false;
  if (!o.soft) holdOff();   // dokunmatik: oku / düğmeyi tutup beklemek sağ tık değildir
  const slop = useTouch.getState().on ? 10 : 4;
  let started = false, raf = 0, last: { x: number; y: number } | null = null, live: LiveMove | null = null, to: { position: Vec3; rotation: Vec3 } | null = null, done = false;
  const frame = () => {
    raf = 0;
    if (!last || done || !live) return;
    const r = o.step(rayAt(o.get(), last.x, last.y, rc));
    if (!r) return;
    to = r.to;
    live.apply(to);
    // Oklar / orta düğme modülle birlikte gider (depo bırakınca yazılır: çerçeve başlangıçtaki yerde hesaplı).
    if (o.root) { o.root.matrix.copy(getShapeMatrix({ ...to, scale: [1, 1, 1] })).multiply(getShapeMatrix({ ...from, scale: [1, 1, 1] }).invert()); o.root.matrixWorldNeedsUpdate = true; }
    mset({ drag: r.drag });
    o.get().invalidate();
  };
  const end = (commit: boolean) => {
    if (done) return; done = true;
    off(); cancelAnimationFrame(raf);
    if (controls) controls.enabled = true;
    if (o.root) { o.root.matrix.identity(); o.root.matrixWorldNeedsUpdate = true; }
    if (started) {
      _dragEndAt = performance.now();
      if (commit && to) placeModule(o.bodyId, to);
      live?.finish(commit ? to : null);
      live?.sync();
      mset({ drag: null });
      o.get().invalidate();
    }
    o.end?.();
  };
  const off = listen(window, {
    pointermove: (e: PointerEvent) => {
      if (!started) {
        if (Math.hypot(e.clientX - o.x, e.clientY - o.y) < slop) return;
        if (o.since && e.timeStamp < o.since) { end(false); return; }
        if (!shapeById(o.bodyId) || !o.begin()) { end(false); return; }
        started = true; holdOff(); live = new LiveMove(o.get().scene, o.bodyId); mset({ axis: null });
      }
      last = { x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(frame);
    },
    pointerup: () => { if (raf) { cancelAnimationFrame(raf); frame(); } end(true); },
    pointercancel: () => end(false),
    blur: () => end(false),
    keydown: (e: KeyboardEvent) => { if (e.key === 'Escape' && started) { e.preventDefault(); e.stopImmediatePropagation(); end(false); } },
  }, true);
}

/** Taşıma oklarının grubu (Move aracı açıkken): sürüklerken modülle birlikte gider. */
const moveRoot: { current: THREE.Group | null } = { current: null };
/** SERBEST TAŞIMA — ortadaki düğme ve basılı tutup sürükleme: katalogdan yerleşir gibi imleci izler, duvara / komşu dolaba yapışır, yüksekliği korunur.
 *  `at`: modülün tutulan noktası (dünya); o nokta imlecin altında kalır. */
function freeDrag(get: () => Three, bodyId: string, x0: number, y0: number, at: V, opt: { soft?: boolean; end?: () => void; since?: number } = {}): void {
  const body = shapeById(bodyId); if (!body) return;
  let ctx: { cap: NonNullable<ReturnType<typeof captureModule>>; mods: ModBox[]; faces: WallFace[]; base: number; off: [number, number]; pose: Pose | null } | null = null;
  // Tutulan noktanın yüksekliğindeki yatay düzlemde yürünür. Karşıdan (yatay) bakışta o düzlem görünmez: bakışa dik düzlem → ekranda sağa / sola.
  let level = true, reach = Infinity; const face = V3();
  const project = (ray: THREE.Ray): { p: V; ray: { o: V; d: V } } | null => {
    if (!level) {
      const den = face.dot(ray.direction); if (Math.abs(den) < 1e-6) return null;
      const p = ray.origin.clone().addScaledVector(ray.direction, at.clone().sub(ray.origin).dot(face) / den);
      return { p, ray: { o: V3(p.x, 1, p.z), d: V3(0, -1, 0) } };
    }
    const t = (at.y - ray.origin.y) / ray.direction.y;
    if (!(t > 0) || t > reach) return null;   // ufkun üstü / çok uzak: son yer kalır
    const flip = ray.direction.y > 0 ? -1 : 1;   // aşağıdan yukarı bakış: yükseklik aynalanır (yatay yer aynıdır)
    return { p: ray.origin.clone().addScaledVector(ray.direction, t), ray: { o: V3(ray.origin.x, (ray.origin.y - at.y) * flip, ray.origin.z), d: V3(ray.direction.x, ray.direction.y * flip, ray.direction.z) } };
  };
  runDrag({
    get, bodyId, x: x0, y: y0, root: moveRoot.current, ...opt,
    begin: () => {
      const cap = captureModule(bodyId); if (!cap) return false;
      const r0 = rayAt(get(), x0, y0, new THREE.Raycaster());
      level = Math.abs(r0.direction.y) > 0.12;
      if (level) reach = 6 * Math.abs((at.y - r0.origin.y) / r0.direction.y); else { get().camera.getWorldDirection(face); face.y = 0; face.normalize(); }
      const g = project(r0); if (!g) return false;
      const [bx0, , bz0, bx1, , bz1] = cap.box, [rx, rz] = rotXZ(cap.yaw, (bx0 + bx1) / 2, (bz0 + bz1) / 2);
      let faces: WallFace[] = []; try { faces = wallSnapFaces(); } catch { faces = []; }
      // Tutulan nokta ile ayak izi ortası arasındaki fark korunur (modül zıplamaz).
      ctx = { cap, mods: sceneModBoxes().filter(m => m.id !== bodyId), faces, base: body.position[1] + cap.box[1], off: [body.position[0] + rx - g.p.x, body.position[2] + rz - g.p.z], pose: null };
      return true;
    },
    step: ray => {
      const g = ctx && project(ray); if (!ctx || !g) return null;
      const pose = solvePose({
        box: ctx.cap.box, placement: 'wall', wallBase: ctx.base, alpha: ctx.cap.yaw, faces: ctx.faces, mods: ctx.mods, stuck: ctx.pose?.wall ?? null,
        ro: [g.ray.o.x + ctx.off[0], g.ray.o.y, g.ray.o.z + ctx.off[1]], rd: t3(g.ray.d),
      });
      if (!pose) return null;
      ctx.pose = pose;
      const to = bodyTransform(pose, { yaw: ctx.cap.yaw }, { rotation: body.rotation });
      return {
        to, drag: { kind: 'free', axis: null, dist: Math.hypot(to.position[0] - body.position[0], to.position[2] - body.position[2]),
          snap: pose.wall && pose.mod ? 'on a wall, next to a module' : pose.wall ? 'on a wall' : pose.mod ? 'next to a module' : null, clash: pose.clash, pose: { o: pose.o, a: pose.a, box: ctx.cap.box } },
      };
    },
  });
}

/** Akan hayalet + hedef çizgisi için modülün çerçevesi ve kenarları. */
interface GizmoProps { body: Shape; f: ModFrame; edges: () => Vec3[] }
/** MODÜLÜN GİDECEĞİ YER (paneldeki hayaletin modül hali): şimdiki yerden hedefe AKAN yankılar modülün yalnız kutusudur (bütün panellerin
 *  kenarları akınca sahne karışıyordu); hedefte modülün bütün kenarları net çizilir. `demo`: değer yokken yalnız yön gösterimi (hedef yok). */
function ModuleGhost({ f, edges, demo, color, pose }: { f: ModFrame; edges: Vec3[]; demo: boolean; color: string; pose: (e: number, o: THREE.Object3D) => void }) {
  const target = useRef<THREE.Group>(null);
  const cube = useMemo(() => { const c = boxCorners(f.box, new THREE.Matrix4()); return BOX_E.map(i => t3(c[i])); }, [f]);
  useFrame(() => { if (target.current) pose(1, target.current); });
  return (
    <>
      <ScenePanelGhost matrix={f.M} edges={cube} demo color={color} pose={pose} />
      {!demo && edges.length > 1 && <group matrix={f.M} matrixAutoUpdate={false}><group ref={target}><EdgeLines points={edges} color={color} width={1.9} order={16} /></group></group>}
    </>
  );
}

/** Sürüklerken durum çubuğu: gidilen yol + neye yapıştığı. */
const dragGuide = (drag: ModDrag): SceneToolStatus => ({
  label: 'Move', type: null, steps: ['Drag', 'Release'], step: 0,
  text: `${drag.dist >= 0 ? '+' : '−'}${fmtMm(Math.abs(drag.dist))} mm · ` + (drag.clash ? 'it overlaps another module here' : drag.snap ? `snapped ${drag.snap}`
    : drag.kind === 'axis' ? `sliding along ${AXIS_DISPLAY[drag.axis ?? 'x+']} — it snaps to modules, walls and the floor` : 'following the pointer — near a wall or a module it snaps, as when it is placed'),
  keys: [gk('Release', 'place'), gk('Esc', 'cancel')],
});
/* ───────── BASILI TUTUP TAŞIMA ─────────
   Araç seçmeden: SEÇİLİ modüle sol tuşla `HOLD_MOVE_MS` basılı tutulur (kutusu turuncu yanar), sürüklenince katalogdan yerleşir gibi gider.
   Beklemeden sürüklemek eskisi gibi görünümü döndürür — kamera çevrilirken dolap yanlışlıkla kaymaz. */
const HOLD_MOVE_MS = 220;
function HoldMove({ f }: { f: ModFrame }) {
  const drag = useModTool(s => s.drag), pts = useMemo(() => BOX_E.map(i => t3(f.corners[i])), [f]);
  useGuide(drag ? dragGuide(drag) : { label: 'Move', type: null, text: 'Drag — it follows the pointer and snaps to walls and modules', calm: true, keys: [gk('Drag', 'move')] });
  if (!drag) return <EdgeLines points={pts} color={POSE_TONE.snap} width={2.2} order={16} />;
  return <><StartOutline f={f} />{drag.pose && <PoseOutline pose={drag.pose} tone={drag.clash ? 'clash' : drag.snap ? 'snap' : 'free'} />}</>;
}

/* ───────── TAŞIMA: oklar · mesafe girişi · eksen sürükleme · ortadaki serbest taşıma düğmesi ───────── */
function ModuleMoveGizmo({ body, f, edges }: GizmoProps) {
  const axis = useModTool(s => s.axis), drag = useModTool(s => s.drag);
  const get = useThree(s => s.get), root = moveRoot;
  const [hover, setHover] = useState<AxisDir | 'centre' | null>(null);
  const [entry, setEntry] = useState<{ key: string; text: string } | null>(null);
  const value = entry && entry.key === axis ? numOf(entry.text) : null, moving = value !== null && Math.abs(value) > 0.001;
  const lit = drag ? null : axis ?? (hover !== 'centre' ? hover : null), litArrow = lit ? f.arrows.find(a => a.axis === lit) ?? null : null;
  const ghostEdges = useMemo(() => (litArrow ? edges() : []), [litArrow, edges]);   // yalnız gerekince (ok vurgulu / seçili)
  // Önizleme: gövde-yerel öteleme. Değer yokken yalnız yön gösterimi.
  const shift = litArrow ? (axis && moving ? { d: litArrow.local.clone().multiplyScalar(value!), demo: false } : { d: litArrow.local.clone().multiplyScalar(f.base * 1.2), demo: true }) : null;

  const apply = (v: number) => {
    const a = f.arrows.find(x => x.axis === axis); if (!a) return;
    moveModuleBy(body.id, a.normal.clone().multiplyScalar(v));
    mset({ axis: null });
  };
  // OKU SÜRÜKLE: eksen boyunca, yakalayarak.
  const grabArrow = (a: ModFrame['arrows'][number], e: { nativeEvent: PointerEvent }) => {
    const three = get(), p = V3(...a.origin), u = a.normal.clone(), rc = new THREE.Raycaster();
    const s0 = axisParam(rayAt(three, e.nativeEvent.clientX, e.nativeEvent.clientY, rc), p, u);
    let cands: SnapCand[] = [];
    runDrag({
      get, bodyId: body.id, x: e.nativeEvent.clientX, y: e.nativeEvent.clientY, root: root.current,
      begin: () => { if (s0 === null) return false; cands = axisSnapCands(body, f, u, useAppStore.getState().shapes); return true; },
      step: ray => {
        const s = axisParam(ray, p, u); if (s === null || s0 === null) return null;
        const t3d = get(), tol = THREE.MathUtils.clamp(12 * worldPerPixel(t3d.camera, t3d.size.height, V3(...f.center)), 4, 80);
        const sn = snapAlong(s - s0, cands, tol);
        return {
          to: { position: [body.position[0] + u.x * sn.t, body.position[1] + u.y * sn.t, body.position[2] + u.z * sn.t], rotation: body.rotation },
          drag: { kind: 'axis', axis: a.axis, dist: sn.t, snap: sn.label, clash: false, pose: null },
        };
      },
    });
  };
  // ORTADAKİ DÜĞMEYİ SÜRÜKLE: katalogdan yerleşir gibi — imleci izler, duvara / komşu dolaba yapışır.
  const grabCentre = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    freeDrag(get, body.id, e.clientX, e.clientY, V3(...f.center));
  };

  const hovAxis = hover && hover !== 'centre' ? hover : null;
  useGuide(drag ? dragGuide(drag) : axis ? {
    label: 'Move', type: null, steps: ['Arrow', 'Distance'], step: 1, text: `Type the distance along ${AXIS_DISPLAY[axis]} · negative moves the other way`,
    keys: [gk('Enter', 'apply'), gk('Esc', 'back')],
  } : hover === 'centre' ? {
    label: 'Move', type: null, text: 'Hold and drag — the module follows the pointer and snaps to walls and modules, as when it is placed', calm: true, keys: [gk('Hold + drag', 'place again')],
  } : hovAxis ? {
    label: 'Move', type: null, text: `Move along ${AXIS_DISPLAY[hovAxis]} — click to type a distance · hold and drag to slide it with snapping`, calm: true,
    keys: [gk('Click', 'distance'), gk('Hold + drag', 'slide')],
  } : null);

  const free = drag?.kind === 'free' ? drag : null;
  return (
    <>
      <group ref={root} matrixAutoUpdate={false}>
        {!free && f.arrows.map((a, i) => {
          const isActive = a.axis === axis, dragged = drag?.kind === 'axis' && drag.axis === a.axis, letter = a.axis[0] as AxisLetter;
          if (drag && !dragged) return null;
          return (
            <SceneExArrow key={a.axis} origin={a.origin} normal={a.normal} rail={null} sign={isActive && value !== null && value < 0 ? -1 : 1} base={f.base}
              color={AXIS_RGB[letter].main} litColor={AXIS_RGB[letter].hover} lit={isActive || dragged || hover === a.axis} active={isActive || dragged} compact={false} calm phase={i * 1.1}
              tip={hover === a.axis && !isActive && !drag ? AXIS_DISPLAY[a.axis] : null}
              onPick={() => { if (!justDragged()) mset({ axis: isActive ? null : a.axis }); }} onGrab={e => grabArrow(a, e)}
              onHover={h => setHover(cur => (h ? a.axis : cur === a.axis ? null : cur))}>
              {dragged ? (
                <span style={{ ...EX_TEXT, fontSize: 13 }}>{drag!.dist >= 0 ? '+' : '−'}{fmtMm(Math.abs(drag!.dist))}<span style={{ fontSize: 10, fontWeight: 600, color: '#6b645c' }}> mm</span>
                  {drag!.snap && <span style={{ fontFamily: UI_FONT, fontSize: 10.5, fontWeight: 650, color: SCENE_EX.dyn.main }}> · snap</span>}</span>
              ) : isActive ? (
                <SceneNumInput key={a.axis} initial="" placeholder="0" unit="mm" color={AXIS_RGB[letter].main}
                  title={`Distance along ${AXIS_DISPLAY[a.axis]} (mm) — Enter applies, Esc cancels`} parse={parseNonZero}
                  onText={t => setEntry({ key: a.axis, text: t })} onApply={apply} onCancel={() => mset({ axis: null })} />
              ) : null}
            </SceneExArrow>
          );
        })}
        {(!drag || free) && (
          <Html position={f.center} center zIndexRange={[66, 56]} style={{ pointerEvents: 'none' }}>
            <button type="button" aria-label="Hold and drag to place the module again" data-mod-centre onPointerDown={grabCentre} onContextMenu={e => e.preventDefault()}
              onDoubleClick={() => enterBodyEdit(body.id)}
              onMouseEnter={() => setHover('centre')} onMouseLeave={() => setHover(cur => (cur === 'centre' ? null : cur))}
              style={{
                pointerEvents: 'auto', width: 28, height: 28, borderRadius: 14, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', outline: 'none',
                cursor: free ? 'grabbing' : 'grab', touchAction: 'none', color: hover === 'centre' || free ? '#c2410c' : '#44403c',
                background: hover === 'centre' || free ? '#ffffff' : 'rgba(255,253,249,0.94)', border: `1px solid ${hover === 'centre' || free ? '#ea580c' : 'rgba(60,50,40,0.2)'}`,
                boxShadow: hover === 'centre' || free ? '0 0 0 4px rgba(234,88,12,0.14),0 3px 9px -3px rgba(40,30,20,0.4)' : '0 1px 4px rgba(40,30,20,0.22),inset 0 1px 0 #fff',
                transform: `scale(${hover === 'centre' && !free ? 1.1 : 1})`, transition: 'transform .15s,border-color .15s,box-shadow .15s,background .15s,color .15s',
              }}>
              <Icon name="move" size={18} />
            </button>
          </Html>
        )}
      </group>
      {shift && <ModuleGhost f={f} edges={ghostEdges} demo={shift.demo} color={SCENE_EX.dyn.lit} pose={(e, o) => { o.position.copy(shift.d).multiplyScalar(e); }} />}
      {drag && <StartOutline f={f} />}
      {free?.pose && <PoseOutline pose={free.pose} tone={free.clash ? 'clash' : free.snap ? 'snap' : 'free'} />}
    </>
  );
}
/** Sürüklerken modülün BAŞLADIĞI yer: ince, soluk kutu (nereden geldiği kaybolmasın). */
function StartOutline({ f }: { f: ModFrame }) {
  const pts = useMemo(() => BOX_E.map(i => t3(f.corners[i])), [f]);
  return <EdgeLines points={pts} color="#a8a29e" width={1} order={14} />;
}
const POSE_TONE = { free: '#57534e', snap: '#ea580c', clash: '#dc2626' } as const;
/** Serbest taşımada modülün o anki kutusu — katalog silüetinin renkleri: serbest gri, yapışık turuncu, çakışma kırmızı. */
function PoseOutline({ pose, tone }: { pose: NonNullable<ModDrag['pose']>; tone: keyof typeof POSE_TONE }) {
  const pts = useMemo(() => {
    const b = pose.box, c = (i: number): Vec3 => [i & 1 ? b[3] : b[0], i & 2 ? b[4] : b[1], i & 4 ? b[5] : b[2]];
    return BOX_E.map(c);
  }, [pose.box]);
  return <group position={pose.o} rotation={[0, pose.a, 0]}><EdgeLines points={pts} color={POSE_TONE[tone]} width={tone === 'free' ? 1.3 : 2.2} order={16} /></group>;
}

/* ───────── DÖNDÜRME: eksen noktası → halka → açı ───────── */
function ModuleRotateGizmo({ body, f, edges }: GizmoProps) {
  const rotAxis = useModTool(s => s.rotAxis), pivotSel = useModTool(s => s.pivot);
  const pivot = pivotSel ?? f.center;
  const pivots = useMemo<Vec3[]>(() => [f.center, ...f.corners.map(t3)], [f]);
  const [hover, setHover] = useState<AxisLetter | null>(null);
  const [entry, setEntry] = useState<{ key: string; text: string } | null>(null);
  const entryKey = rotAxis ? `${rotAxis}|${pivot.join(',')}` : '';
  const value = entry && entry.key === entryKey ? numOf(entry.text) : null, turning = value !== null && Math.abs(value) > 0.001;
  const radius = THREE.MathUtils.clamp(Math.max(f.size.x, f.size.y, f.size.z) * 0.36, 90, 520);
  // Seçili nokta artık modülün bir noktası değilse (modül taşındı / ölçüsü değişti) ortaya dönülür.
  useEffect(() => {
    const p = mget().pivot;
    if (p && !pivots.some(q => Math.abs(q[0] - p[0]) < 0.5 && Math.abs(q[1] - p[1]) < 0.5 && Math.abs(q[2] - p[2]) < 0.5)) mset({ pivot: null, rotAxis: null });
  }, [pivots]);
  const litAxis = rotAxis ?? hover;
  const ghostEdges = useMemo(() => (litAxis ? edges() : []), [litAxis, edges]);
  const turn = litAxis ? (rotAxis && turning ? { deg: value!, demo: false, letter: rotAxis } : { deg: 24, demo: true, letter: litAxis }) : null;
  const pivotLocal = useMemo(() => V3(...pivot).applyMatrix4(f.inv), [pivot, f]);
  const tmpQ = useRef(new THREE.Quaternion()), tmpV = useRef(V3());
  const apply = (v: number) => { if (!rotAxis) return; rotateModuleAbout(body.id, V3(...pivot), f.axes[rotAxis], v); mset({ rotAxis: null, pivot: null }); };
  const same = (a: Vec3, b: Vec3) => Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5 && Math.abs(a[2] - b[2]) < 0.5;
  useGuide({
    label: 'Rotate', type: null, steps: ['Pivot', 'Axis', 'Angle'], step: rotAxis ? 2 : 1,
    text: rotAxis ? `Type the angle around ${rotAxis.toUpperCase()} in degrees · negative turns the other way`
      : 'Click a ring — the axis to turn around · click a corner to turn around it instead of the centre',
    note: !rotAxis && hover ? `Turn around ${hover.toUpperCase()}` : null,
    keys: rotAxis ? [gk('Enter', 'apply'), gk('Esc', 'back')] : [gk('Esc', 'close')], calm: !rotAxis,
  });
  return (
    <group>
      {pivots.map((p, i) => (
        <GizmoDot key={i} position={p} isSelected={same(p, pivot)} accent={i === 0 ? '#ea580c' : '#44403c'} onClick={() => mset({ pivot: i === 0 ? null : p, rotAxis: null })} />
      ))}
      {ROT_LETTERS.map((l, i) => (
        <SceneRotateRing key={l} center={pivot} normal={f.axes[l]} labelDir={f.axes[ROT_LETTERS[(i + 1) % 3]]} radius={radius} letter={l.toUpperCase()}
          color={AXIS_RGB[l].main} selected={rotAxis === l} dimmed={rotAxis !== null && rotAxis !== l} onPick={() => mset({ rotAxis: rotAxis === l ? null : l })}
          onHover={h => setHover(cur => (h ? l : cur === l ? null : cur))}>
          {rotAxis === l ? (
            <SceneNumInput key={entryKey} initial="" placeholder="90" unit="°" color={AXIS_RGB[l].main} title={`Angle around ${l.toUpperCase()} (degrees) — Enter applies, Esc cancels`}
              parse={parseNonZero} onText={t => setEntry({ key: entryKey, text: t })} onApply={apply} onCancel={() => mset({ rotAxis: null })} />
          ) : null}
        </SceneRotateRing>
      ))}
      {turn && (
        <>
          {!turn.demo && (
            <SceneAngleSector center={pivot} normal={f.axes[turn.letter]} radius={radius} deg={turn.deg} color={SCENE_EX.dyn.lit}
              toward={f.axes[ROT_LETTERS[(ROT_LETTERS.indexOf(turn.letter) + 1) % 3]]} fallback={f.axes[ROT_LETTERS[(ROT_LETTERS.indexOf(turn.letter) + 2) % 3]]} />
          )}
          <ModuleGhost f={f} edges={ghostEdges} demo={turn.demo} color={SCENE_EX.dyn.lit}
            pose={(e, o) => {
              const q = tmpQ.current.setFromAxisAngle(axisDirToVec(`${turn.letter}+`), (turn.deg * e * Math.PI) / 180);
              o.quaternion.copy(q);
              o.position.copy(pivotLocal).sub(tmpV.current.copy(pivotLocal).applyQuaternion(q));
            }} />
        </>
      )}
    </group>
  );
}

/* ───────── NOKTADAN NOKTAYA: modülün bir noktası → gideceği nokta ───────── */
const P2P_SNAPS: Record<SnapKind, boolean> = { endpoint: true, midpoint: true, center: true, quadrant: true, intersection: true, perpendicular: false, tangent: false, nearest: false };
function ModuleP2P({ body, f, edges }: GizmoProps) {
  const from = useModTool(s => s.p2pFrom), at = useModTool(s => s.p2pAt);
  const get = useThree(s => s.get), gl = useThree(s => s.gl), controls = useThree(s => s.controls) as unknown as OrbitLike;
  const live = useRef({ body }); live.current = { body };
  useEffect(() => { mset({ p2pFrom: null, p2pAt: null }); return () => mset({ p2pFrom: null, p2pAt: null }); }, [body.id]);
  // Sol TIK nokta seçer; sol tuş basılı sürüklenirse görünüm döner (Geometry › TIK ≠ SÜRÜKLEME). Orta tuşla döndürme alışkanlığı da durur.
  useEffect(() => {
    const mb = controls?.mouseButtons; if (!mb) return;
    const prev = mb.MIDDLE; mb.MIDDLE = THREE.MOUSE.ROTATE;
    return () => { mb.MIDDLE = prev; };
  }, [controls]);
  useEffect(() => {
    const el = gl.domElement, rc = new THREE.Raycaster();
    let raf = 0, lastEv: { x: number; y: number } | null = null, rightDown: { x: number; y: number } | null = null, swallow = false, press: PressAt | null = null;
    const prevCursor = el.style.cursor; el.style.cursor = 'crosshair';
    const solve = (x: number, y: number): { p: Vec3; kind: SnapKind | null } | null => {
      const three = get(), r = el.getBoundingClientRect(), ray = rayAt(three, x, y, rc).clone();
      const cur: Cursor = { x: x - r.left, y: y - r.top, ray, view: { cam: three.camera, w: r.width, h: r.height } };
      const st = useAppStore.getState(), R = rctx(st.shapes), own = moduleIds(live.current.body.id, st.shapes), src = mget().p2pFrom;
      const on = st.snapEnabled ? { ...(st.snapSettings as unknown as Record<SnapKind, boolean>), endpoint: true, midpoint: true } : P2P_SNAPS;
      // 1. nokta modülün kendi üstünden; 2. nokta modülün DIŞINDAN (modül taşınacağı için kendi noktaları hedef olamaz, önünü de kapatmaz).
      const sc = scan(cur, { ...R, srcs: R.srcs.filter(s => own.has(s.shape.id) === !src) }, on, src ? V3(...src) : null, null);
      if (sc.snap) return { p: t3(sc.snap.p), kind: sc.snap.kind };
      if (!src) return null;
      // Yakalanacak nokta yok: ilk noktanın yüksekliğindeki yatay düzlemde serbest nokta.
      const tt = Math.abs(ray.direction.y) > 1e-6 ? (src[1] - ray.origin.y) / ray.direction.y : NaN;
      return Number.isFinite(tt) && tt > 0 ? { p: t3(ray.origin.clone().addScaledVector(ray.direction, tt)), kind: null } : null;
    };
    const off = listen(window, {
      pointermove: (e: PointerEvent) => {
        if (e.target !== el) { if (mget().p2pAt) mset({ p2pAt: null }); return; }
        // Görünüm döndürülürken nokta aranmaz (işaret kalkar); bırakınca yeniden yakalanır.
        if (e.buttons !== 0 && !pressStill(press, e)) { lastEv = null; if (mget().p2pAt) mset({ p2pAt: null }); return; }
        lastEv = { x: e.clientX, y: e.clientY };
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (lastEv) mset({ p2pAt: solve(lastEv.x, lastEv.y) }); });
        if (e.buttons === 0) e.stopPropagation();   // gövde / panel vurguları tetiklenmesin
      },
      pointerdown: (e: PointerEvent) => {
        swallow = false; press = null;
        if (e.target !== el) return;
        if (e.button === 2) { rightDown = { x: e.clientX, y: e.clientY }; return; }
        if (e.button === 0) press = pressStart(e);   // tık mı sürükleme mi bırakınca belli olur
      },
      pointerup: (e: PointerEvent) => {
        if (e.button === 2 && rightDown) {   // sağ tık (sürüklemeden) = bir adım geri
          const still = Math.hypot(e.clientX - rightDown.x, e.clientY - rightDown.y) < 5; rightDown = null;
          if (still) { if (mget().p2pFrom) mset({ p2pFrom: null }); else useAppStore.getState().setActiveTool(Tool.SELECT); }
        }
        if (e.button !== 0) return;
        const still = pressStill(press, e); press = null;
        if (!still) return;                                 // sürüklendi: görünüm döndü, nokta seçilmez
        swallow = true;                                     // ardından gelen `click` gövdeye / panele ulaşmasın
        const hit = solve(e.clientX, e.clientY), src = mget().p2pFrom;
        if (!hit) return;
        if (!src) { mset({ p2pFrom: hit.p }); return; }
        moveModuleBy(live.current.body.id, V3(...hit.p).sub(V3(...src)));
        mset({ p2pFrom: null, p2pAt: null });
        useAppStore.getState().setActiveTool(Tool.SELECT);
      },
      click: (e: MouseEvent) => { if (swallow) { e.stopPropagation(); swallow = false; } },
    }, true);
    return () => { off(); cancelAnimationFrame(raf); el.style.cursor = prevCursor; };
  }, [gl, get]);

  const d = from && at ? V3(...at.p).sub(V3(...from)) : null;
  const ghostEdges = useMemo(() => (from ? edges() : []), [from, edges]);
  const local = useMemo(() => (d ? d.clone().transformDirection(f.inv).multiplyScalar(d.length()) : null), [d?.x, d?.y, d?.z, f]);   // eslint-disable-line react-hooks/exhaustive-deps
  useGuide({
    label: 'Point to point', type: null, steps: ['Point on the module', 'Target point'], step: from ? 1 : 0,
    text: !from ? (at?.kind ? `Click this ${SNAP_LABEL[at.kind].toLowerCase()} point of the module — it is the point that will be carried` : 'Click a point of the module — corners and edge middles are caught')
      : `${d ? `${fmtMm(d.length())} mm · ` : ''}${at?.kind ? `click this ${SNAP_LABEL[at.kind].toLowerCase()} point — the two points meet` : 'click where that point should go'}`,
    keys: [gk('Drag', 'turn the view'), gk(from ? 'Right-click' : 'Esc', from ? 'back' : 'close')],
  });
  return (
    <>
      {from && <GizmoDot position={from} isSelected accent={SCENE_EX.ref.main} onClick={() => mset({ p2pFrom: null })} />}
      {at && (
        <Html position={at.p} center zIndexRange={[45, 0]} style={{ pointerEvents: 'none' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, transform: 'translateY(9px)' }}>
            {at.kind ? <SnapGlyph kind={at.kind} /> : <span style={{ width: 7, height: 7, borderRadius: 4, background: SCENE_EX.ref.main, boxShadow: '0 0 0 2px #fffdf9' }} />}
            {at.kind && <span style={{ ...EX_TEXT, fontFamily: UI_FONT, fontSize: 9.5, fontWeight: 600 }}>{SNAP_LABEL[at.kind]}</span>}
          </div>
        </Html>
      )}
      {from && at && d && d.lengthSq() > 0.01 && (
        <>
          <EdgeLines points={[from, at.p]} color={SCENE_EX.ref.main} width={1.6} order={17} />
          <Html position={[(from[0] + at.p[0]) / 2, (from[1] + at.p[1]) / 2, (from[2] + at.p[2]) / 2]} center zIndexRange={[46, 0]} style={{ pointerEvents: 'none' }}>
            <span style={{ ...EX_TEXT, fontSize: 12, fontFamily: MONO_FONT, transform: 'translateY(-12px)', display: 'block' }}>{fmtMm(d.length())}</span>
          </Html>
          {local && <ModuleGhost f={f} edges={ghostEdges} demo={false} color={SCENE_EX.ref.lit} pose={(e, o) => { o.position.copy(local).multiplyScalar(e); }} />}
        </>
      )}
    </>
  );
}

/** İmlecin altındaki modül (sağ tık menüsü): ilk vurulan şeklin gövdesi — panel üst gövdesine, çekmece kasası dolabına çıkar. */
const moduleUnder = (three: Three, x: number, y: number): string | null => moduleHit(three, x, y)?.id ?? null;
function moduleHit(three: Three, x: number, y: number): { id: string; p: V } | null {
  const rc = new THREE.Raycaster(); rc.camera = three.camera;
  rc.ray.copy(rayAt(three, x, y, rc));
  const st = useAppStore.getState();
  for (const h of rc.intersectObjects(three.scene.children, true)) {
    let id: string | null = null;
    for (let o: THREE.Object3D | null = h.object; o; o = o.parent) { if (!o.visible) { id = null; break; } if (!id && o.name.startsWith('shape-')) id = o.name.slice(6); }
    if (!id) continue;
    let s = shapeById(id, st.shapes);
    if (s?.type === 'panel') s = shapeById(String(s.parameters?.parentShapeId ?? ''), st.shapes);
    const host = s?.parameters?.drawerHost as string | undefined;
    if (host) s = shapeById(host, st.shapes);
    return isModule(s, st) ? { id: s.id, p: h.point.clone() } : null;
  }
  return null;
}

/** YÜZE TIKLA → ROLÜNÜ SEÇ ("Face roles" açık + Parameters sayfası): imlecin altındaki gövde yüzü boyanır, tık o yüzün rol listesini açar; aynı yere
 *  yeniden tık bir arkadaki yüze geçer. Paneller, kapaklar ve gövdenin saydamlığı araya girmez: ışın doğrudan gövdenin kendi yüzlerine bakar. Sürükleme
 *  görünümü döndürür (Geometry › TIK ≠ SÜRÜKLEME). Kapalıyken / başka sayfada sahne her zamanki gibidir. */
export function FaceRolePick(): null {
  const gl = useThree(s => s.gl), get = useThree(s => s.get), on = useFaceRolePicking();
  useEffect(() => {
    if (!on) return;
    const el = gl.domElement, mesh = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    let press: PressAt | null = null, swallow = false, raf = 0, last: { x: number; y: number; gis: string; at: number } | null = null;
    /** Işının sırayla geçtiği yüzler (öndeki önce); gövde boşsa / başka komut sürüyorsa boş. */
    const under = (x: number, y: number): { id: string; gis: number[] } | null => {
      const st = useAppStore.getState(), body = shapeById(st.selectedShapeId, st.shapes);
      if (!body?.geometry || body.type === 'panel' || sceneBusyNow()) return null;
      const rc = new THREE.Raycaster(), three = get(); rc.camera = three.camera; rc.ray.copy(rayAt(three, x, y, rc));
      mesh.geometry = body.geometry; mesh.matrixWorld.copy(getShapeMatrix(body));
      const { groups } = getFacesAndGroups(body.geometry), known = new Set(bodyRoleFaces(body).map(f => f.gi)), gis: number[] = [];
      for (const h of rc.intersectObject(mesh, false)) {
        const own = groupIndexOfFace(groups, h.faceIndex ?? undefined), gi = known.has(own) ? own : flatGroupOfFace(groups, h.faceIndex ?? undefined);
        if (known.has(gi) && !gis.includes(gi)) gis.push(gi);
      }
      return gis.length ? { id: body.id, gis } : null;
    };
    const hover = (h: { shapeId: string; gi: number } | null) => {
      const st = useAppStore.getState(), c = st.faceRoleHover; if (st.faceRoleMenu || (c?.gi === h?.gi && c?.shapeId === h?.shapeId)) return;
      st.setFaceRoleHover(h); el.style.cursor = h ? 'pointer' : '';
    };
    const off = listen(window, {
      pointermove: (e: PointerEvent) => {
        if (e.target !== el) { if (last && !(e.target as Element | null)?.closest?.('[data-face-tag],[data-face-row],[data-face-role-menu]')) hover(null); el.style.cursor = ''; return; }
        if (e.buttons !== 0) return;
        const x = e.clientX, y = e.clientY; cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => { const u = under(x, y); hover(u && { shapeId: u.id, gi: u.gis[0] }); });
      },
      pointerdown: (e: PointerEvent) => {
        press = null; swallow = false;
        if (e.button !== 0 || e.target !== el || !e.isPrimary) return;
        const u = under(e.clientX, e.clientY); if (!u) return;
        // Önünde başka bir modül duruyorsa tık onundur (odakta flu / gizli komşular sayılmaz).
        const st = useAppStore.getState(), alone = st.focusId === u.id && (focusBlurred(st) || focusSoloed(st)), top = alone ? null : moduleHit(get(), e.clientX, e.clientY);
        if (top && top.id !== u.id) return;
        press = pressStart(e);
      },
      pointerup: (e: PointerEvent) => {
        const still = e.button === 0 && pressStill(press, e); press = null;
        if (!still) return;
        const u = under(e.clientX, e.clientY); if (!u) return;
        swallow = true;
        const gis = u.gis.join(), again = !!last && last.gis === gis && Math.hypot(e.clientX - last.x, e.clientY - last.y) <= 8, at = again ? (last!.at + 1) % u.gis.length : 0;
        last = { x: e.clientX, y: e.clientY, gis, at };
        // Liste imlecin sağ altında açılır: tıklanan yer boş kalır, aynı yere yeniden tıklanabilir.
        useAppStore.getState().setFaceRoleMenu({ shapeId: u.id, gi: u.gis[at], at: { left: e.clientX + 14, right: e.clientX + 14, top: e.clientY - 4, bottom: e.clientY + 4 } });
      },
      click: (e: MouseEvent) => { if (swallow && e.target === el) { swallow = false; e.preventDefault(); e.stopPropagation(); } },
      dblclick: (e: MouseEvent) => { if (e.target === el && last && Math.hypot(e.clientX - last.x, e.clientY - last.y) <= 8) { e.preventDefault(); e.stopPropagation(); } },
      pointercancel: () => { press = null; },
    }, true);
    return () => { off(); cancelAnimationFrame(raf); el.style.cursor = ''; (mesh.material as THREE.Material).dispose(); const st = useAppStore.getState(); if (st.faceRoleMenu) st.setFaceRoleMenu(null); else st.setFaceRoleHover(null); };
  }, [on, gl, get]);
  return null;
}
/** PANEL KİPİNDE SAĞ TIK = DÜZENLE: seçili (turuncu) parça imlecin altındaysa o,
 *  değilse en öndeki parça sol bardaki kartında açılır. Altta panel yoksa bir şey olmaz. */
function editPanelUnder(three: Three, x: number, y: number): void {
  const rc = new THREE.Raycaster(); rc.camera = three.camera;
  rc.ray.copy(rayAt(three, x, y, rc));
  const st = useAppStore.getState(), seen: Array<{ row: string; body: string }> = [];
  for (const h of rc.intersectObjects(three.scene.children, true)) {
    let id = '', shown = true;
    for (let o: THREE.Object3D | null = h.object; o; o = o.parent) { shown &&= o.visible; if (!id && o.name.startsWith('shape-')) id = o.name.slice(6); }
    const s = shown && id ? shapeById(id, st.shapes) : undefined, body = s?.type === 'panel' ? String(s.parameters?.parentShapeId ?? '') : '', vfId = s?.parameters?.virtualFaceId;
    // Listede satırı olmayan parça (çekmece kasasının içi) atlanır.
    if (body && st.virtualFaces.some(f => f.id === vfId && f.shapeId === body) && !shapeById(body, st.shapes)?.parameters?.drawerHost) seen.push({ row: `vf-${vfId}`, body });
  }
  const hit = seen.find(q => q.row === st.selectedPanelRow) ?? seen[0];
  if (!hit) return;
  if (st.selectedShapeId !== hit.body) st.selectShape(hit.body);
  const now = useAppStore.getState();
  if (now.selectedPanelRow !== hit.row || now.panelPick) now.setSelectedPanelRow(hit.row, hit.body);
  now.requestSidebarOpen();
}

/** Tuvalin içindeki katman (CadApp → <Scene>): seçili modülün aracı + sağ tık menüsünün açılışı + Esc. */
export function ModuleToolsLayer(): JSX.Element | null {
  const get = useThree(s => s.get), gl = useThree(s => s.gl);
  const body = useAppStore(toolModule);
  const tool = useAppStore(a => a.activeTool), shapes = useAppStore(a => a.shapes), busy = useSceneBusy();
  const on = !!body && !busy && (tool === Tool.MOVE || tool === Tool.ROTATE || tool === Tool.POINT_TO_POINT_MOVE);
  // Panellerin geometri kimlikleri: kutu ve hayalet çizgileri yalnız paneller değişince yeniden hesaplanır.
  const stamp = body ? childPanelsOf(body.id, shapes).map(p => p.geometry?.uuid ?? '').join(',') + (body.geometry?.uuid ?? '') : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const f = useMemo(() => (body ? modFrame(body, useAppStore.getState().shapes) : null), [body?.id, body?.position, body?.rotation, body?.scale, stamp]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const edges = useMemo(() => { let c: Vec3[] | null = null; return () => (c ??= body ? moduleEdges(body, useAppStore.getState().shapes) : []); }, [body?.id, stamp]);
  // Araç / modül değişince yarım kalan giriş bırakılır.
  useEffect(() => { mset({ axis: null, rotAxis: null, pivot: null }); }, [body?.id, tool, on]);

  // Basılı tutup taşıma: basış kamerayla ortaktır; süre dolana dek oynatılırsa görünüm döner, dolunca (kıpırdamadıysa) modül tutulur.
  const held = useModTool(s => s.held), dragging = useModTool(s => !!s.drag);
  useEffect(() => {
    const el = gl.domElement;
    let timer = 0, at: { x: number; y: number; slop: number; t: number } | null = null;
    const drop = () => { window.clearTimeout(timer); timer = 0; at = null; };
    const target = (): Shape | null => { const st = useAppStore.getState(); return (st.activeTool === Tool.SELECT || st.activeTool === Tool.MOVE) && !sceneBusyNow() && !mget().drag && !mget().menu ? toolModule(st) : null; };
    const grab = () => {
      const p = at, m = target(), three = get(), controls = three.controls as unknown as OrbitLike; drop();
      if (!p || !m || controls?.enabled === false) return;   // basışı başka bir tutamak (ok, ölçü …) aldı
      const hit = moduleHit(three, p.x, p.y); if (hit?.id !== m.id) return;
      const cursor = el.style.cursor; el.style.cursor = 'grabbing'; mset({ held: true });
      freeDrag(get, m.id, p.x, p.y, hit.p, { soft: true, since: p.t + HOLD_MOVE_MS, end: () => { el.style.cursor = cursor; mset({ held: false }); get().invalidate(); } });
      three.invalidate();
    };
    const off = listen(window, {
      pointerdown: (e: PointerEvent) => {
        drop();
        if (e.button !== 0 || e.target !== el || !e.isPrimary || e.shiftKey || e.ctrlKey || e.metaKey || !target()) return;
        at = { x: e.clientX, y: e.clientY, slop: e.pointerType === 'touch' ? 10 : 4, t: e.timeStamp };
        timer = window.setTimeout(grab, HOLD_MOVE_MS);
      },
      // Oynadı: süre (olayların kendi saatiyle) dolmuşsa tutulmuş sayılır — sahne ağır çizilirken zamanlayıcı gecikebilir —, dolmamışsa kamera sürüklemesidir.
      pointermove: (e: PointerEvent) => { if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > at.slop) { if (e.timeStamp - at.t >= HOLD_MOVE_MS) grab(); else drop(); } },
      pointerup: drop, pointercancel: drop, blur: drop,
    }, true);
    return () => { drop(); off(); };
  }, [gl, get]);

  // Delete tuşu: araç çubuğundaki düğmeyle aynı şeyi siler (çizim, ölçü ve mekân kendi tuşunu kendisi yer; delik düzenleyicisi açıkken sahneye dokunulmaz).
  useEffect(() => listen(window, {
    keydown: (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== 'Delete' || e.defaultPrevented || escapeOwners.size || (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable))) return;
      const d = deleteTarget(); if (d) { e.preventDefault(); d.run(); }
    },
  }), []);

  // Sağ tık (sürüklemeden) → menü. Sürükleme kaydırmadır (OrbitControls); başka bir komut sürerken sağ tık onundur — BASILDIĞI anda bakılır:
  // panel / raf / kapak yerleşimi sağ tuşa basınca onaylanıp kipten çıkar, bırakıldığında sahne artık boşta görünür (menü de açılıyordu).
  useEffect(() => {
    const el = gl.domElement;
    let down: { x: number; y: number } | null = null;
    // Noktadan noktaya sürerken sağ tık o aracın "geri"sidir.
    const taken = () => { const st = useAppStore.getState(); return sceneBusyNow() || !!mget().drag || (st.activeTool === Tool.POINT_TO_POINT_MOVE && !!toolModule(st)); };
    return listen(window, {
      pointerdown: (e: PointerEvent) => {
        if (mget().menu && !(e.target as HTMLElement | null)?.closest?.('[data-mod-menu]')) closeModMenu();
        down = e.button === 2 && e.target === el && !taken() ? { x: e.clientX, y: e.clientY } : null;
      },
      pointerup: (e: PointerEvent) => {
        const d = down; down = null;
        if (!d || e.button !== 2 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4 || taken()) return;
        const st = useAppStore.getState();
        if (st.panelSelectMode) { editPanelUnder(get(), e.clientX, e.clientY); return; }
        // Menü YALNIZ modül kipinde, bir modülün üstünde açılır.
        const id = moduleUnder(get(), e.clientX, e.clientY); if (!id) return;
        // Menünün hedefi seçilir (hangi dolap olduğu sahnede görünsün).
        if (st.selectedShapeId !== id) { st.selectShape(id); st.selectSecondaryShape(null); }
        mset({ menu: { x: e.clientX, y: e.clientY, shapeId: id }, axis: null, rotAxis: null });
      },
      wheel: () => closeModMenu(),
    }, true);
  }, [gl, get]);

  // Esc: menü → yarım giriş (ok / halka / ilk nokta) → döndürme ve noktadan noktaya aracından seçmeye dönüş. Sonrası sahnenin (seçimi bırakır).
  useEffect(() => listen(window, {
    keydown: (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const m = mget(), st = useAppStore.getState(), eat = () => { e.preventDefault(); e.stopPropagation(); };
      if (m.menu) { eat(); closeModMenu(); return; }
      if (!on) return;
      if (m.axis || m.rotAxis) { eat(); mset({ axis: null, rotAxis: null }); return; }
      if (m.p2pFrom) { eat(); mset({ p2pFrom: null }); return; }
      if (m.pivot) { eat(); mset({ pivot: null }); return; }
      if (st.activeTool === Tool.ROTATE || st.activeTool === Tool.POINT_TO_POINT_MOVE) { eat(); st.setActiveTool(Tool.SELECT); }
    },
  }, true), [on]);

  if (body && f && tool === Tool.SELECT && !busy && (held || dragging)) return <HoldMove f={f} />;
  if (!on || !body || !f) return null;
  const props: GizmoProps = { body, f, edges };
  return tool === Tool.ROTATE ? <ModuleRotateGizmo key={body.id} {...props} /> : tool === Tool.POINT_TO_POINT_MOVE ? <ModuleP2P key={body.id} {...props} /> : <ModuleMoveGizmo key={body.id} {...props} />;
}

// ═════════════════════════════════════════════════ 3. SAĞ TIK MENÜSÜ ═════════════════════════════════════════════════
/* İmlecin çevresine DAĞILAN yuvarlak düğmeler. Düğmeler tıklanan
   noktadan sırayla fırlar; adı düğmenin dış yanında durur (ikon tek başına anlaşılmıyor), üzerine gelinince açıklaması durum çubuğunda.
   Modülün üstünde: Move · Rotate · Turn 90° · Copy · Point to point · Edit · Delete. Ölçü araçları üst çubukta (menüden kalktı). */
interface MenuItem { id: string; label: string; icon: IconName; hint: string; tone?: 'danger'; /** iki basışta çalışır (geri alınamayan iş) */ confirm?: boolean; run: () => void }
function toModule(id: string, tool: Tool): void {
  const st = useAppStore.getState();
  if (st.panelSelectMode) st.setPanelSelectMode(false);
  if (useAppStore.getState().selectedShapeId !== id) st.selectShape(id);
  useAppStore.getState().setActiveTool(tool);
}
function menuItems(id: string): MenuItem[] {
  return [
    { id: 'move', label: 'Move', icon: 'move', hint: 'Move — click an arrow and type a distance, drag an arrow to slide, drag the centre to place it again', run: () => toModule(id, Tool.MOVE) },
    { id: 'rot', label: 'Rotate', icon: 'rotate', hint: 'Rotate — click a ring and type the angle', run: () => toModule(id, Tool.ROTATE) },
    { id: 'turn', label: 'Turn 90°', icon: 'draw-rotate', hint: 'Turn the module 90° around its own centre', run: () => {
      toModule(id, Tool.SELECT);
      const b = shapeById(id); if (b) rotateModuleAbout(id, V3(...modFrame(b, useAppStore.getState().shapes).center), V3(0, 1, 0), 90);
    } },
    { id: 'copy', label: 'Copy', icon: 'copy', hint: 'Copy — the copy follows the pointer, click to place it · Shift places more', run: () => { toModule(id, Tool.SELECT); startCopyPlacing(id); } },
    { id: 'p2p', label: 'Point to point', icon: 'move-p2p', hint: 'Point to point — click a point of the module, then the point it should go to', run: () => toModule(id, Tool.POINT_TO_POINT_MOVE) },
    { id: 'edit', label: 'Edit', icon: 'assembly', hint: 'Edit the panels of this module', run: () => enterBodyEdit(id) },
    { id: 'del', label: 'Delete', icon: 'delete', hint: 'Delete this module with everything in it — click twice', tone: 'danger', confirm: true, run: () => useAppStore.getState().deleteShape(id) },
  ];
}
const MENU_CSS = `
.mm-root{position:fixed;left:0;top:0;width:0;height:0;z-index:70;font-family:${UI_FONT};user-select:none}
.mm-hub{position:absolute;left:-5px;top:-5px;width:10px;height:10px;border-radius:50%;background:#ea580c;box-shadow:0 0 0 3px rgba(255,253,249,.95),0 0 0 4px rgba(234,88,12,.35);animation:mm-hub .32s cubic-bezier(.22,1,.36,1) both}
.mm-ring{position:absolute;border-radius:50%;border:1px solid rgba(120,100,80,.16);background:radial-gradient(closest-side,rgba(253,252,250,0) 62%,rgba(253,252,250,.55) 100%);pointer-events:none;animation:mm-ring .42s cubic-bezier(.22,1,.36,1) both}
.mm-it{position:absolute;left:0;top:0;width:0;height:0;animation:mm-pop .34s cubic-bezier(.2,1.25,.4,1) both;animation-delay:var(--d)}
.mm-btn{position:absolute;left:-22px;top:-22px;width:44px;height:44px;border-radius:50%;padding:0;display:flex;align-items:center;justify-content:center;cursor:pointer;outline:none;
  color:#292524;background:linear-gradient(180deg,#fffefb 0%,#f3efe8 100%);border:1px solid rgba(90,75,60,.22);
  box-shadow:0 6px 16px -6px rgba(40,30,20,.34),0 1px 2px rgba(40,30,20,.12),inset 0 1px 0 #fff;transition:transform .16s cubic-bezier(.2,1.3,.4,1),box-shadow .16s,border-color .16s,color .16s,background .16s}
.mm-btn:hover,.mm-btn:focus-visible{transform:scale(1.13);color:#c2410c;border-color:#ea580c;background:#fff;box-shadow:0 0 0 4px rgba(234,88,12,.14),0 8px 18px -6px rgba(40,30,20,.4),inset 0 1px 0 #fff}
.mm-btn:active{transform:scale(.96)}
.mm-btn.danger:hover,.mm-btn.danger:focus-visible{color:#b91c1c;border-color:#dc2626;box-shadow:0 0 0 4px rgba(220,38,38,.13),0 8px 18px -6px rgba(40,30,20,.4),inset 0 1px 0 #fff}
.mm-btn.armed,.mm-btn.armed:hover{color:#b91c1c;background:#fff1f1;border-color:#dc2626;box-shadow:0 0 0 5px rgba(220,38,38,.2),0 8px 18px -6px rgba(120,20,20,.45);animation:mm-arm 1s ease-in-out infinite}
.mm-lb{position:absolute;white-space:nowrap;font-size:10.5px;font-weight:620;letter-spacing:.045em;text-transform:uppercase;color:#44403c;pointer-events:none;
  text-shadow:0 0 3px #fdfcfa,0 0 3px #fdfcfa,0 0 6px #fdfcfa,0 0 9px #fdfcfa;transition:color .16s}
.mm-it:hover .mm-lb{color:#c2410c}
.mm-it.danger:hover .mm-lb,.mm-it.armed .mm-lb{color:#b91c1c}
@keyframes mm-pop{from{transform:translate(0,0) scale(.25);opacity:0}to{transform:translate(var(--x),var(--y)) scale(1);opacity:1}}
@keyframes mm-hub{from{transform:scale(0)}to{transform:scale(1)}}
@keyframes mm-ring{from{transform:scale(.3);opacity:0}to{transform:scale(1);opacity:1}}
@keyframes mm-arm{0%,100%{box-shadow:0 0 0 4px rgba(220,38,38,.22),0 8px 18px -6px rgba(120,20,20,.45)}50%{box-shadow:0 0 0 8px rgba(220,38,38,.1),0 8px 18px -6px rgba(120,20,20,.45)}}
@media (prefers-reduced-motion:reduce){.mm-it,.mm-hub,.mm-ring{animation-duration:.01s;animation-delay:0s}.mm-btn.armed{animation:none}}
`;
/** Sağ tık menüsü — tuvalin dışında, pencereye sabit (CadApp). */
export function ModuleRadialMenu(): JSX.Element | null {
  const menu = useModTool(s => s.menu);
  const [armed, setArmed] = useState<string | null>(null), [hint, setHint] = useState<string | null>(null);
  useEffect(() => { setArmed(null); setHint(null); }, [menu]);
  // Açıklama durum çubuğunda (sakin satır: komut rengi yok).
  useGuide(menu ? { label: 'Module', type: null, text: hint ?? 'Choose what to do', calm: true, keys: [gk('Esc', 'close')] } : null);
  useEffect(() => { if (!menu) return; return listen(window, { resize: closeModMenu, blur: closeModMenu }); }, [menu]);
  const items = useMemo(() => (menu ? menuItems(menu.shapeId) : []), [menu]);
  if (!menu || !items.length) return null;
  const n = items.length, R = n > 7 ? 92 : n > 5 ? 82 : 74, pad = R + 96;
  // Kenara yakın tıklamada menü içeri kayar (bütün düğmeler ekranda kalsın).
  const cx = Math.min(Math.max(menu.x, pad), Math.max(pad, window.innerWidth - pad)), cy = Math.min(Math.max(menu.y, R + 56), Math.max(R + 56, window.innerHeight - R - 84));
  const run = (it: MenuItem) => {
    if (it.confirm && armed !== it.id) { setArmed(it.id); setHint('Click again to delete — this cannot be undone'); return; }
    closeModMenu();
    it.run();
  };
  return (
    <div className="mm-root" data-mod-menu style={{ transform: `translate(${cx}px, ${cy}px)` }} onContextMenu={e => e.preventDefault()}>
      <style>{MENU_CSS}</style>
      <div className="mm-ring" style={{ left: -R, top: -R, width: R * 2, height: R * 2 }} />
      <div className="mm-hub" />
      {items.map((it, i) => {
        const a = -Math.PI / 2 + (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), x = c * R, y = s * R;
        // Ad düğmenin DIŞ yanında: sağdakilerde sağa, soldakilerde sola, üst / alttakilerde üstte / altta ortalı.
        const side = c > 0.34 ? 'r' : c < -0.34 ? 'l' : s < 0 ? 't' : 'b';
        const lb: React.CSSProperties = side === 'r' ? { left: 29, top: -7 } : side === 'l' ? { right: 29, top: -7 } : side === 't' ? { left: 0, bottom: 28, transform: 'translateX(-50%)' } : { left: 0, top: 28, transform: 'translateX(-50%)' };
        const on = armed === it.id;
        return (
          <div key={it.id} className={`mm-it${it.tone === 'danger' ? ' danger' : ''}${on ? ' armed' : ''}`} style={{ ['--x' as string]: `${x.toFixed(1)}px`, ['--y' as string]: `${y.toFixed(1)}px`, ['--d' as string]: `${i * 24}ms` }}>
            <button type="button" className={`mm-btn${it.tone === 'danger' ? ' danger' : ''}${on ? ' armed' : ''}`} data-mod-item={it.id} aria-label={it.label} onClick={() => run(it)}
              onMouseEnter={() => setHint(on ? 'Click again to delete — this cannot be undone' : it.hint)} onMouseLeave={() => setHint(null)}>
              <Icon name={it.icon} size={24} color="currentColor" />
            </button>
            <span className="mm-lb" style={lb}>{on ? 'Sure?' : it.label}</span>
          </div>
        );
      })}
    </div>
  );
}

// ═════════════════════════════════════════════════ SEÇİLENİ SİL ══════════════════════════════════════════════════════
/* (bazı tablet klavyelerinde Delete yok). Düğme ve Delete tuşu AYNI şeyi
   siler: gerçekten seçili olanı. Panel kipinde seçili PANEL silinir (eskiden Delete bütün dolabı siliyordu); hiçbir parça seçili değilse dolaba dokunulmaz. */
interface DelTarget { key: string; label: string; run: () => void }
function deleteTarget(): DelTarget | null {
  const st = useAppStore.getState(), d = useDraft.getState(), sp = useSpace.getState();
  const sketching = d.activePlane !== 'ground' || !!d.session;
  if (sketching || d.selection.length) return d.selection.length && !d.cmd ? { key: `sk:${d.selection.join()}`, label: d.selection.length > 1 ? `${d.selection.length} lines` : 'the line', run: () => { eraseSelection(); } } : null;
  if (sceneBusyNow()) return null;
  const sel = sp.sel; if (sel) return { key: `sp:${sel}`, label: 'the selected item', run: () => deleteItem(sel) };
  const dims = useDim.getState().selection; if (dims.length) return { key: `dim:${dims.join()}`, label: 'the dimension', run: () => { dimDelete(); } };
  const row = st.selectedPanelRow;
  const plinth: string | null = isPlinthRow(row) ? row : null;
  if (plinth) { const id = plinth.slice('plinth-'.length); return { key: plinth, label: 'the leg set', run: () => { finishPlinthEdit(); deletePlinthSetAndSync(id); } }; }
  const vf = typeof row === 'string' && row.startsWith('vf-') ? st.virtualFaces.find(f => f.id === row.slice(3)) : undefined;
  const pg = st.panelGroups.find(g => g.id === (vf?.groupId ?? (row === null ? st.selectedPanelGroupId : null))), dg = st.doorGroups.find(g => g.id === (vf?.doorGroupId ?? (row === null ? st.selectedDoorGroupId : null)));
  const bg = st.backGroups.find(g => g.id === (vf?.backGroupId ?? (row === null ? st.selectedBackGroupId : null)));
  const clear = () => { const a = useAppStore.getState(); a.setSelectedPanelRow(null); };
  // Grubun parçası tek başına silinmez (adet / bölme grubundur): grup bir bütün olarak gider; kaç parça gideceği yazılır.
  const many = (n: number, one: string, all: string) => (n > 1 ? `all ${n} ${all}` : one);
  const bay = st.doorGroups.find(g => g.bay && (g.id === dg?.id || (!!pg && (g.bay.partGroupIds ?? []).includes(pg.id))));
  if (bay) return { key: `g:${bay.id}`, label: 'the whole inner drawer box', run: () => { clear(); void removeDrawerBay(bay.id); } };
  if (pg) return { key: `g:${pg.id}`, label: many(pg.memberVfIds.length, pg.kind === 'shelf' ? 'the shelf' : 'the divider', pg.kind === 'shelf' ? 'shelves' : 'dividers'), run: () => { clear(); deletePanelGroupWithMembers(pg.id); } };
  if (dg) return { key: `g:${dg.id}`, label: many(dg.memberVfIds.length, 'the door', 'doors / drawers'), run: () => { clear(); deleteDoorGroupWithMembers(dg.id); } };
  if (bg) return { key: `g:${bg.id}`, label: many(bg.memberVfIds.length, 'the back panel', 'back panels'), run: () => { clear(); deleteBackGroupWithMembers(bg.id); } };
  if (vf) return { key: `vf:${vf.id}`, label: 'the panel', run: () => {
    const p = panelOfVf(vf.id), a = useAppStore.getState();
    clear(); if (p) a.deleteShape(p.id); a.deleteVirtualFace(vf.id);
    if (!p) void requestRebuild(vf.shapeId);   // panel silindiyse üretimi CadApp izleyicisi tetikler
  } };
  if (row !== null || st.panelSelectMode) return null;
  const id = st.selectedShapeId, b = shapeById(id);
  return id && b && b.type !== 'panel' && id !== st.tempBodyId ? { key: `m:${id}`, label: 'the module with everything in it', run: () => useAppStore.getState().deleteShape(id) } : null;
}
/** Araç çubuğundaki çöp kutusu: ilk basış sorar ("Sure?"), ikincisi siler — modül silmenin geri alması yok. */
export function DeleteButton(): JSX.Element {
  // Hedefi değiştirebilen durumlar (yalnız bunlar değişince yeniden çizilir).
  useAppStore(s => `${s.selectedShapeId}|${s.selectedPanelRow}|${s.selectedPanelGroupId}|${s.selectedDoorGroupId}|${s.selectedBackGroupId}|${s.panelSelectMode}|${s.tempBodyId}|${s.virtualFaces.length}`);
  useDraft(d => `${d.selection.join()}|${d.activePlane}|${!!d.session}`); useDim(d => d.selection.join()); useSpace(s => s.sel); useSceneBusy();
  const [armed, setArmed] = useState<string | null>(null), t = deleteTarget(), key = t?.key ?? null, sure = !!key && armed === key;
  useEffect(() => { if (!sure) return; const h = window.setTimeout(() => setArmed(null), 4000); return () => window.clearTimeout(h); }, [sure]);
  return (
    <button type="button" data-delete-selected data-armed={sure || undefined} disabled={!t} title={t ? (sure ? `Click again — deletes ${t.label}` : `Delete ${t.label} (Del)`) : 'Delete — select something first'}
      onClick={e => { e.currentTarget.blur(); if (!t) return; if (!sure) { setArmed(t.key); return; } setArmed(null); t.run(); }}
      style={{ height: 30, width: sure ? 'auto' : 30, padding: sure ? '0 9px' : 0, borderRadius: 6, border: 'none', outline: 'none', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        color: sure ? '#fff' : t ? '#b91c1c' : '#c4bfbb', background: sure ? '#dc2626' : 'transparent', cursor: t ? 'pointer' : 'not-allowed', whiteSpace: 'nowrap' }}>
      {sure ? <span style={{ fontSize: 12, fontWeight: 650 }}>Sure?</span> : <Icon name="delete" size={24} color="currentColor" muted={!t} />}
    </button>
  );
}

// ═════════════════════════════════════════════════ 4. TIKLANAN YERİN ALTINDAKİLER ═════════════════════════════════════════════════
/* Her aday DOLABIN GERÇEK GÖRÜNTÜSÜDÜR: sahnedeki geometri ve malzemeyle, o anki bakıştan çizilir (PieceShots), yalnız o parça turuncu; görünüm
   çevrildikçe resimler de döner. Önden arkaya dizilir, seçili olan turuncu çerçeveli. Şerit dolabın YANINDA durur (yer yoksa kenara yaslanır).
   Resme tık doğrudan seçer; seçilinin kalemi (ya da ona tık) kartını açar. */
const SHOT = { w: 124, h: 100, wS: 92, hS: 76, pad: 7, bg: '#f7f4ee', fill: '#d9430b', edge: '#8f340a', veil: 0.2, ms: 90 } as const;
type Rect4 = [number, number, number, number];
/** Şerit ↔ tuval: resimlerin çizileceği 2B tuvaller, dolabın ekrandaki sınırı, yerleştirme çağrısı. */
const strip: { cv: Map<string, HTMLCanvasElement>; dirty: boolean; kick: (() => void) | null; place: (() => void) | null; body: Rect4 | null; view: Rect4 | null } =
  { cv: new Map(), dirty: false, kick: null, place: null, body: null, view: null };

/** Dolabın ayrı küçük sahnesi: sahnedeki nesnelerin kopyaları (geometri / doku ORTAK, malzeme kopya) — asıl sahneye, gölgesine, seçim rengine dokunulmaz. */
interface Shots { key: unknown[]; base: THREE.Scene; hi: THREE.Scene; piece: Map<string, THREE.Object3D[]>; mats: THREE.Material[]; geos: THREE.BufferGeometry[]; lines: Array<{ resolution: { value: THREE.Vector2 } }>; pts: V[]; keep: HTMLCanvasElement }
/** Şeridin kaynağı: Sketch yüz seçimi sürüyorsa YÜZ adayları (panel yüzleri + referans kübün yüzleri), değilse Panel kipinde tıklanan yerin altındaki parçalar. */
type StripSrc = { shapeId: string; ids: string[]; at: number; p: Vec3; face: FacePickList | null };
const stripSrc = (st: AppState): StripSrc | null => (st.facePick ? { ...st.facePick, face: st.facePick } : st.panelPick?.open ? { ...st.panelPick, face: null } : null);
function buildShots(scene: THREE.Scene, bodyId: string, key: unknown[], faceIds: string[] | null): Shots {
  const base = new THREE.Scene(), hi = new THREE.Scene(), out: Shots = { key, base, hi, piece: new Map(), mats: [], geos: [], lines: [], pts: [], keep: document.createElement('canvas') };
  base.background = new THREE.Color(SHOT.bg);
  const shapes = useAppStore.getState().shapes, own = moduleIds(bodyId, shapes), seen = new Map<THREE.Material, THREE.Material>();
  const matOf = (m: THREE.Material, plain?: { color: string; emissive?: string; opacity?: number }) => {
    const had = plain ? undefined : seen.get(m); if (had) return had;
    const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey;
    if (plain) {
      const k = c as THREE.MeshLambertMaterial;
      k.color?.set(plain.color);
      if (plain.emissive && k.emissive) { k.emissive.set(plain.emissive); k.emissiveIntensity = 1; }
      if (plain.opacity !== undefined) { k.opacity = plain.opacity; k.transparent = plain.opacity < 1; k.depthWrite = plain.opacity >= 1; }
    } else seen.set(m, c);
    out.mats.push(c); fat(c);
    return c;
  };
  const fat = (m: THREE.Material) => { const u = (m as THREE.ShaderMaterial).uniforms; if (u?.resolution) out.lines.push(u as Shots['lines'][number]); };
  const put = (to: THREE.Scene, o: THREE.Object3D, mat: THREE.Material | THREE.Material[]) => {
    const c = o.clone(false) as THREE.Mesh;
    c.material = mat; c.castShadow = c.receiveShadow = false; c.userData = {}; c.matrixAutoUpdate = false; c.matrix.copy(o.matrixWorld); c.matrixWorld.copy(o.matrixWorld);
    to.add(c);
    return c;
  };
  scene.updateMatrixWorld();
  scene.traverse(o => {
    if (!(o as THREE.Light).isLight) return;
    for (const to of [base, hi]) { const l = o.clone(false) as THREE.Light; l.castShadow = false; l.matrixAutoUpdate = false; l.matrix.copy(o.matrixWorld); to.add(l); }
  });
  const orange = new THREE.MeshLambertMaterial({ color: SHOT.fill, emissive: '#1c0700', side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }); out.mats.push(orange);
  for (const id of own) {
    const root = scene.getObjectByName(`shape-${id}`); if (!root) continue;
    const s = shapeById(id, shapes), vf = s?.type === 'panel' && s.parameters?.parentShapeId === bodyId ? s.parameters.virtualFaceId as string | undefined : undefined;
    const walk = (o: THREE.Object3D) => {
      if (!o.visible || o.userData.pickThrough || (o !== root && o.name.startsWith('shape-'))) return;
      const m = o as THREE.Mesh, fatLine = !!(o as unknown as { isLineSegments2?: boolean }).isLineSegments2;
      if ((m.isMesh || (o as THREE.Line).isLine) && m.geometry && m.material) {
        const list = Array.isArray(m.material) ? m.material : [m.material];
        if (list.some(x => x.visible && x.colorWrite && !(x.transparent && x.opacity <= 0.02))) {
          put(base, o, Array.isArray(m.material) ? list.map(x => matOf(x)) : matOf(m.material, o.userData.plain));
          const b = m.isMesh && !fatLine ? geoBox(m.geometry) : null;
          if (b) for (const c of boxCorners(b, o.matrixWorld)) out.pts.push(c);
          // Turuncu parça: aynı geometri ve kenarları; resminde dolabın ÜSTÜNE çizilir (arkada kalsa da görünür).
          if (vf && o.userData.plain && !faceIds) {
            const h = put(hi, o, fatLine ? matOf(m.material as THREE.Material, { color: SHOT.edge }) : orange);
            h.visible = false; out.piece.set(vf, [...(out.piece.get(vf) ?? []), h]);
          }
        }
      }
      o.children.forEach(walk);
    };
    walk(root);
  }
  // Sketch yüz adayları: resimde YÜZ turuncu boyanır; gövde yüzünde kübün kenarları da çizilir (panelli gövdenin kübü sahnede görünmez —
  // resimde hangi yüz olduğu kübün telinden anlaşılır).
  if (faceIds) {
    const fill = new THREE.MeshBasicMaterial({ color: SHOT.fill, side: THREE.DoubleSide }), edge = new THREE.LineBasicMaterial({ color: SHOT.edge });
    out.mats.push(fill, edge);
    for (const id of faceIds) {
      const g = facePickGeo.get(id); if (!g) continue;
      const add = (o: THREE.Object3D) => { o.matrixAutoUpdate = false; o.matrix.copy(g.matrix); o.matrixWorld.copy(g.matrix); o.visible = false; hi.add(o); out.piece.set(id, [...(out.piece.get(id) ?? []), o]); };
      add(new THREE.Mesh(g.face, fill));
      if (g.cube) { const eg = new THREE.EdgesGeometry(g.cube, 15); out.geos.push(eg); add(new THREE.LineSegments(eg, edge)); }
      const b = geoBox(g.cube ?? g.face);
      if (b) for (const c of boxCorners(b, g.matrix)) out.pts.push(c);
    }
  }
  return out;
}
const dropShots = (s: Shots | null) => { s?.mats.forEach(m => m.dispose()); s?.geos.forEach(g => g.dispose()); };

/** Tuvalin içinde: tıklanan noktanın ve dolabın ekrandaki yerini izler, aday resimlerini çizer; boşluğa tıkta şerit kapanır. */
export function PanelPickWatch(): null {
  const gl = useThree(s => s.gl), invalidate = useThree(s => s.invalidate), open = useAppStore(s => !!s.facePick || !!s.panelPick?.open);
  const R = useRef<{ shots: Shots | null; cam: THREE.Camera; last: number; cost: number; seen: number[]; rest: number }>(null!);
  if (!R.current) { const cam = new THREE.Camera(); cam.matrixAutoUpdate = cam.matrixWorldAutoUpdate = false; R.current = { shots: null, cam, last: 0, cost: 0, seen: [], rest: 0 }; }
  useFrame(({ scene, camera }) => {
    const st = useAppStore.getState(), k = stripSrc(st), r = R.current; if (!k || !strip.cv.size) return;
    const key = [k.shapeId, st.shapes, st.viewMode, k.ids.join(), !!k.face];
    if (!r.shots || key.some((v, i) => v !== r.shots!.key[i])) { dropShots(r.shots); r.shots = buildShots(scene, k.shapeId, key, k.face ? k.ids : null); r.seen = []; }
    const S = r.shots, rc = gl.domElement.getBoundingClientRect(), now = [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements, rc.left, rc.top, rc.width, rc.height];
    const fresh = !r.seen.length, moved = now.some((v, i) => Math.abs(v - (r.seen[i] ?? 1e9)) > 1e-5);
    if (moved || strip.dirty) {
      r.seen = now;
      const px = (n: V): P2 => [rc.left + (n.x + 1) / 2 * rc.width, rc.top + (1 - n.y) / 2 * rc.height], v = V3();
      [pickPos.x, pickPos.y] = px(v.fromArray(k.p).project(camera));
      let near = false; const b: Rect4 = [Infinity, Infinity, -Infinity, -Infinity];
      for (const p of S.pts) {
        if (v.copy(p).applyMatrix4(camera.matrixWorldInverse).z > -1 && !(camera as THREE.OrthographicCamera).isOrthographicCamera) { near = true; break; }
        const [x, y] = px(v.applyMatrix4(camera.projectionMatrix)); b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
      }
      strip.view = [rc.left, rc.top, rc.right, rc.bottom]; strip.body = near ? strip.view : b;
      strip.dirty = true;
      // Şerit görünüm durunca yer değiştirir (çevirirken resimler oynar, şerit peşinden koşmaz).
      if (moved) { clearTimeout(r.rest); if (fresh) strip.place?.(); else r.rest = window.setTimeout(() => strip.place?.(), 170); }
    }
    if (!strip.dirty || !S.pts.length) return;
    const t = performance.now();
    if (t - r.last < Math.max(SHOT.ms, r.cost * 5)) { invalidate(); return; }
    strip.dirty = false; r.last = t;
    drawShots(gl, S, camera, r.cam);
    r.cost = performance.now() - t;
  });
  useEffect(() => {
    if (!open) return;
    const el = gl.domElement, r = R.current;
    let before = useAppStore.getState().panelPick, x = 0, y = 0;
    strip.kick = invalidate; r.seen = [];
    const off = listen(el, {
      // Boşluğa tık: basıştan sonra seçim değişmediyse şerit kapanır (sahne olayı aynı `click` içinde işlenir → bir an sonra bakılır). Sürükleme tık değildir.
      pointerdown: (e: PointerEvent) => { before = useAppStore.getState().panelPick; x = e.clientX; y = e.clientY; },
      click: (e: MouseEvent) => {
        if (Math.hypot(e.clientX - x, e.clientY - y) > 5) return;
        window.setTimeout(() => { const now = useAppStore.getState(); if (before && !now.facePick && now.panelPick === before) now.hidePanelPick(); }, 0);   // yüz adaylarını çizim katmanı yönetir
      },
    });
    return () => { off(); clearTimeout(r.rest); dropShots(r.shots); r.shots = null; strip.kick = null; strip.body = null; };
  }, [open, gl, invalidate]);
  return null;
}
type P2 = [number, number];
/** Aday resimleri: aynı kamera, görüntü dolaba kırpılmış. Ana tuvalin arka tamponuna çizilip 2B tuvallere kopyalanır; hemen ardından asıl sahne
 *  onun üstüne çizilir (aynı kare) → ekranda görünmez, renk ve kenar yumuşatma sahneninkiyle bire bir. */
function drawShots(gl: THREE.WebGLRenderer, S: Shots, camera: THREE.Camera, cam: THREE.Camera): void {
  const first = strip.cv.values().next().value; if (!first) return;
  const el = gl.domElement, w = first.clientWidth || SHOT.w, h = first.clientHeight || SHOT.h, q = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1)), W = Math.round(w * q), H = Math.round(h * q);
  if (el.width < W || el.height < H) return;
  // Kırpma: dolabın ekran sınırı resme oturur (izdüşümün x / y'si ölçeklenip kaydırılır → perspektif sahnedekiyle aynı kalır).
  let P = camera.projectionMatrix, V = camera.matrixWorldInverse, world = camera.matrixWorld;
  const v = V3(), b: Rect4 = [Infinity, Infinity, -Infinity, -Infinity], asp = el.width / el.height;
  const span2 = () => { b[0] = b[1] = Infinity; b[2] = b[3] = -Infinity; for (const p of S.pts) { v.copy(p).applyMatrix4(V).applyMatrix4(P); b[0] = Math.min(b[0], v.x * asp); b[2] = Math.max(b[2], v.x * asp); b[1] = Math.min(b[1], v.y); b[3] = Math.max(b[3], v.y); } };
  if (!(camera as THREE.OrthographicCamera).isOrthographicCamera && S.pts.some(p => v.copy(p).applyMatrix4(V).z > -1)) {
    // Kamera dolabın içinde / dibinde: aynı yönden, uzaktan paralel görünüş.
    const bs = new THREE.Box3().setFromPoints(S.pts).getBoundingSphere(new THREE.Sphere()), o = new THREE.OrthographicCamera(-bs.radius * asp, bs.radius * asp, bs.radius, -bs.radius, 1, bs.radius * 4);
    o.quaternion.setFromRotationMatrix(world); o.position.copy(bs.center).addScaledVector(V3(0, 0, 1).applyQuaternion(o.quaternion), bs.radius * 2); o.updateMatrixWorld();
    P = o.projectionMatrix; V = o.matrixWorldInverse; world = o.matrixWorld;
  }
  span2();
  const bw = Math.max(1e-6, b[2] - b[0]), bh = Math.max(1e-6, b[3] - b[1]), k = Math.min((w - SHOT.pad * 2) / bw, (h - SHOT.pad * 2) / bh) * 2;
  const sx = k * asp / w, sy = k / h, tx = -(b[0] + b[2]) / 2 * k / w, ty = -(b[1] + b[3]) / 2 * k / h;
  cam.matrixWorld.copy(world); cam.matrixWorldInverse.copy(V);
  cam.projectionMatrix.set(sx, 0, 0, tx, 0, sy, 0, ty, 0, 0, 1, 0, 0, 0, 0, 1).multiply(P); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  for (const u of S.lines) u.resolution.value.set(w, h);
  const pr = gl.getPixelRatio(), vp = gl.getViewport(new THREE.Vector4()), sc = gl.getScissor(new THREE.Vector4()), scOn = gl.getScissorTest(), auto = gl.autoClear, dirtyShadow = gl.shadowMap.needsUpdate, to = gl.getRenderTarget();
  const copy = (c: HTMLCanvasElement, alpha = 1) => { const g = c.getContext('2d')!; g.globalAlpha = alpha; g.drawImage(el, 0, el.height - H, W, H, 0, 0, W, H); g.globalAlpha = 1; };
  const fit = (c: HTMLCanvasElement) => { if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } };
  try {
    gl.shadowMap.needsUpdate = false; gl.setRenderTarget(null);
    gl.setViewport(0, 0, W / pr, H / pr); gl.setScissor(0, 0, W / pr, H / pr); gl.setScissorTest(true);
    let kept = false;
    for (const [id, c] of strip.cv) {
      fit(c);
      gl.autoClear = true; gl.render(S.base, cam);
      if (!kept) { fit(S.keep); copy(S.keep); kept = true; }
      const mine = S.piece.get(id) ?? [];
      mine.forEach(o => { o.visible = true; });
      gl.autoClear = false; gl.clearDepth(); gl.render(S.hi, cam);
      mine.forEach(o => { o.visible = false; });
      copy(c);
      // Öndekilerin ince izi turuncunun üstünde kalır: parçanın içeride mi önde mi olduğu anlaşılır.
      const g = c.getContext('2d')!; g.globalAlpha = SHOT.veil; g.drawImage(S.keep, 0, 0); g.globalAlpha = 1;
    }
  } finally {
    gl.autoClear = auto; gl.shadowMap.needsUpdate = dirtyShadow; gl.setRenderTarget(to); gl.setViewport(vp); gl.setScissor(sc); gl.setScissorTest(scOn);
  }
}
/** Parçanın listedeki adı (kapak / arkalık üyesi grubunun adını taşır). */
function pieceName(vfId: string): string {
  const st = useAppStore.getState(), vf = st.virtualFaces.find(f => f.id === vfId);
  const door = vf?.doorGroupId ? st.doorGroups.find(g => g.id === vf.doorGroupId) : undefined, back = vf?.backGroupId ? st.backGroups.find(g => g.id === vf.backGroupId) : undefined;
  return door ? doorGroupName(door) || 'Door' : back ? backGroupName(back) || 'Back' : panelNameOf(vf);
}
const STRIP_CSS = `
.pp-root{position:fixed;left:0;top:0;z-index:68;font-family:${UI_FONT};user-select:none;border-radius:18px;
  background:rgba(253,252,250,.97);border:1px solid rgba(90,75,60,.18);box-shadow:0 14px 34px -14px rgba(40,30,20,.45),0 2px 6px rgba(40,30,20,.1);animation:pp-in .2s cubic-bezier(.22,1,.36,1)}
.pp-root.go{transition:left .24s cubic-bezier(.22,1,.36,1),top .24s cubic-bezier(.22,1,.36,1)}
.pp-tiles{display:grid;gap:8px;overflow:auto;padding:9px}
.pp-tile{position:relative;padding:4px 4px 5px;border-radius:12px;border:1.5px solid #e3dcd1;background:${SHOT.bg};cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:3px;outline:none;transition:border-color .14s,box-shadow .14s}
.pp-tile canvas{display:block;border-radius:8px}
.pp-tile:hover,.pp-tile:focus-visible{border-color:#f59b5f}
.pp-tile.on{border-color:#ea580c;box-shadow:0 0 0 1.5px #ea580c}
.pp-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px;line-height:15px;height:15px;font-weight:600;color:#57534e}
.pp-tile.on .pp-name{color:#9a3412}
.pp-pen{position:absolute;right:-6px;top:-6px;width:24px;height:24px;border-radius:50%;background:#ea580c;color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 2px #fff,0 2px 5px rgba(120,50,10,.4)}
@keyframes pp-in{from{opacity:0;scale:.94}to{opacity:1;scale:1}}
@media (prefers-reduced-motion:reduce){.pp-root{animation:none}.pp-root.go{transition:none}}
`;
interface StripFit { x: number; y: number; cols: number; small: boolean; maxH: number; /** yer değiştirdi (kayarak gider; ilk belirişte kaymaz) */ go?: boolean }
/** Şeridin yeri: dolabın sağı → solu → üstü → altı; hiçbirine sığmazsa 3B alanın dolabı en az örten kenarı. Tıklanan noktayı örtmez; şimdiki yeri
 *  hâlâ uygunsa kıpırdamaz. */
function fitStrip(n: number, was: StripFit | null): StripFit | null {
  const V = strip.view, B = strip.body; if (!V || !B) return null;
  const L = Math.max(V[0], leftInsetNow() + 34) + 10, T = V[1] + 10, Rt = Math.min(V[2], window.innerWidth) - 10, Bt = Math.min(V[3], window.innerHeight) - 52, GAP = 26, GZ = 158;   // altta görünüm çubuğu, sağ altta gizmo
  const size = (cols: number, small: boolean): P2 => { const tw = (small ? SHOT.wS : SHOT.w) + 11, th = (small ? SHOT.hS : SHOT.h) + 30, rows = Math.ceil(n / cols); return [cols * tw + (cols - 1) * 8 + 20, rows * th + (rows - 1) * 8 + 20]; };
  const mid = (a: number, b: number, s: number, lo: number, hi: number) => Math.max(lo, Math.min((a + b) / 2 - s / 2, hi - s));
  const floor = (x: number, w: number) => (x + w > Rt - GZ ? Bt + 42 - GZ : Bt);
  const over = (x: number, y: number, w: number, h: number) => Math.max(0, Math.min(x + w, B[2]) - Math.max(x, B[0])) * Math.max(0, Math.min(y + h, B[3]) - Math.max(y, B[1]));
  const inside = (x: number, y: number, w: number, h: number) => x >= L - 1 && y >= T - 1 && x + w <= Rt + 1 && y + h <= floor(x, w) + 1;
  if (was && was.maxH === 0) { const [w, h] = size(was.cols, was.small); if (Math.ceil(n / was.cols) * was.cols - n < was.cols && was.cols <= n && inside(was.x, was.y, w, h) && over(was.x - 8, was.y - 8, w + 16, h + 16) === 0) return was; }
  for (const small of [false, true]) {
    for (const side of ['right', 'left', 'top', 'bottom'] as const) {
      const vert = side === 'right' || side === 'left';
      for (let i = 1; i <= n; i++) {
        const cols = vert ? i : n + 1 - i, [w, h] = size(cols, small);
        const x = side === 'right' ? B[2] + GAP : side === 'left' ? B[0] - GAP - w : mid(B[0], B[2], w, L, Rt), y = side === 'top' ? B[1] - GAP - h : side === 'bottom' ? B[3] + GAP : mid(B[1], B[3], h, T, floor(x, w));
        if (inside(x, y, w, h)) return { x, y, cols, small, maxH: 0 };
      }
    }
  }
  // Dolap 3B alanı dolduruyor: kenara yaslan.
  const all: Array<StripFit & { cost: number }> = [];
  for (let cols = 1; cols <= n; cols++) {
    const [w, h0] = size(cols, true); if (w > Rt - L && cols > 1) continue;
    for (const right of [true, false]) for (const top of [true, false]) {
      const x = right ? Rt - w : L, lim = floor(x, w) - T, h = Math.min(h0, lim), y = top ? T : floor(x, w) - h;
      const hit = pickPos.x > x - 14 && pickPos.x < x + w + 14 && pickPos.y > y - 14 && pickPos.y < y + h + 14;
      all.push({ x, y, cols, small: true, maxH: h0 > lim ? lim : 0, cost: over(x, y, w, h) + (hit ? 1e9 : 0) + (h0 > lim ? 1e6 : 0) });
    }
  }
  return all.sort((a, b) => a.cost - b.cost)[0] ?? null;
}
/** Dolabın yanındaki resim şeridi — tuvalin dışında, pencereye sabit (CadApp). Panel kipinde tıklanan yerin altındaki parçaları, Sketch yüz
 *  seçiminde ışının geçtiği yüzleri gösterir: resme tık o adayı seçer, seçili resme tık parçayı düzenlemeye açar / yüzü çizim düzlemi yapar. */
export function PanelPickStrip(): JSX.Element | null {
  const face = useAppStore(s => s.facePick), panel = useAppStore(s => (s.panelPick?.open && s.panelSelectMode ? s.panelPick : null)), busy = useSceneBusy();
  const pick = face ?? (busy ? null : panel);   // yüz seçimi kendisi bir sahne işidir; parça şeridi başka iş sürerken gizlenir
  const [fit, setFit] = useState<StripFit | null>(null), last = useRef<{ key: string; fit: StripFit | null }>({ key: '', fit: null });
  const on = !!pick, n = pick?.ids.length ?? 0, key = on ? `${face ? 'f' : 'p'}|${pick!.shapeId}|${n}` : '';
  useLayoutEffect(() => {
    if (!key) { last.current = { key: '', fit: null }; setFit(null); return; }
    const place = () => { const l = last.current, f = fitStrip(n, l.key === key ? l.fit : null); if (!f) return; last.current = { key, fit: f }; setFit(f === l.fit ? f : { ...f, go: !!l.fit }); };
    place(); strip.place = place;
    const off = listen(window, { resize: place });
    return () => { off(); strip.place = null; };
  }, [key, n]);
  // Resimler yeni tuvallere (yeni adaylar / boy değişimi) hemen çizilsin.
  const ids = pick?.ids.join() ?? '';
  useLayoutEffect(() => { if (on) { strip.dirty = true; strip.kick?.(); } }, [on, ids, fit?.small]);
  if (!on || !pick) return null;
  const st = useAppStore.getState(), w = fit?.small ? SHOT.wS : SHOT.w, h = fit?.small ? SHOT.hS : SHOT.h;
  const open = (id: string) => { if (face) enterKey(); else { st.setSelectedPanelRow(`vf-${id}`, pick.shapeId); st.requestSidebarOpen(); } };
  const choose = (i: number) => { if (face) st.setFacePick({ ...face, at: i }); else if (panel) st.pickPanel({ ...panel, at: i }); };
  return (
    <div className={`pp-root${fit?.go ? ' go' : ''}`} data-panel-pick={face ? 'face' : 'panel'} style={fit ? { left: fit.x, top: fit.y } : { visibility: 'hidden', animation: 'none' }} onContextMenu={e => e.preventDefault()} onMouseLeave={() => st.setPanelPickHover(null)}>
      <style>{STRIP_CSS}</style>
      <div className="pp-tiles" style={{ gridTemplateColumns: `repeat(${Math.min(n, fit?.cols ?? 1)}, auto)`, maxHeight: fit?.maxH || undefined }}>
        {pick.ids.map((id, i) => {
          const sel = i === pick.at, name = face ? face.names[i] : pieceName(id);
          return (
            <button key={id} type="button" className={`pp-tile${sel ? ' on' : ''}`} data-pick-tile={id} aria-pressed={sel} aria-label={sel ? `${face ? 'Draw on' : 'Open'} ${name}` : name}
              onMouseEnter={() => st.setPanelPickHover(sel ? null : id)}
              onClick={() => { if (sel) open(id); else choose(i); }}>
              <canvas ref={c => { if (c) strip.cv.set(id, c); else strip.cv.delete(id); }} style={{ width: w, height: h }} />
              <span className="pp-name" style={{ maxWidth: w }}>{name}</span>
              {sel && <span className="pp-pen" aria-hidden><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={face ? 3.2 : 2.6} strokeLinecap="round" strokeLinejoin="round">
                {face ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M4 20l1-5L16.5 3.5a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L9 19z" />}</svg></span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ═════════════════════════════════════════════════ PANEL BÖLME · BİRLEŞTİRME · BÜKME (Assembly rayı › Split · Union · Bend) ═════════════════════════════════════════════════
/* MODEL (store.VirtualFace.split):
     · Bölünen panelin her PARÇASI sıradan bir paneldir: kendi VF'si (→ listede kendi satırı, sıradaki yeri = basan / basılan), kendi adımları
       (sonradan kısaltılır / taşınır), kendi bandı ve bağlayıcısı. Parçalar yalnız `split.root`u paylaşır.
     · `split.spans`: parçanın payı. Kesim yeri GÖVDE YÜZÜNÜN o yöndeki ucundan mm olarak saklanır (SplitAt) — gövde ölçüsü değişince kesim o
       uca bağlı kalır, kalan öteki parçaya gider; parçaların sıradaki yeri farklı olsa da (biri yan paneli geçer, öteki ona dayanır) kesim
       çizgisi hepsinde aynı yerdedir. Araçta ölçü panelin GÖRÜNEN ucundan girilir, kayıt yüz ucuna çevrilir.
     · DÜZ panel: motor bölünmemiş bölgeyi çözer, parçanın payına kırpar (Geometry.applySplitSpans). EĞRİ (bükümlü) panel: bütün katı kesit
       çizgisinin YAY BOYUNA göre kesilir — ölçü açınım (kesim) ölçüsüdür, kesim yüzeye diktir (PanelEngine.curvedSplitPiece).
     · KENAR BANDI: ayrı kural yok — birleşim algısı (ConnectorService › 8) parçalar değiyorsa kenarı birleşim sayar (bant yok); parçalardan biri
       sonradan kısalırsa değme biter, kenar kendi rolünün bandını alır.
     · UNION: aynı panelden bölünmüş, bir kenarı boydan boya paylaşan iki parça tek parçaya döner (aradaki kesim silinir; son kesim de silinince
       panel bölünmemiş haline döner).
   ARAÇ (PanelSplitLayer, sahnede): Split — imleç panelin üstünde gezerken en yakın kenar "bölünecek kenar"dır; kesim çizgisi o kenara dik, imleçle
   birlikte kayar (bükümlü panelde yay boyunca). Tık çizgiyi tutar ve ölçü girişini açar (yakın uçtan; öteki ölçüye tık ucu değiştirir); Enter /
   ✓ / sağ tık böler. Union — bir parçaya, sonra yanındaki parçaya tık. */
// ── Hedef ve ölçüm ──
type Target = { panel: Shape; vf: VirtualFace; body: Shape };
/** Bölünebilir panel mi. Raf / dikme / kapak / arkalık üyeleri kendi gruplarının çözücüsüyle yaşar (kartlarında bölünürler). */
function splitTargetOf(shapeId: string): Target | { why: string } | null {
  const st = useAppStore.getState(), panel = shapeById(shapeId, st.shapes);
  if (!panel || panel.type !== 'panel') return null;
  const vf = vfOfPanel(panel, st.virtualFaces), body = shapeById(String(panel.parameters?.parentShapeId ?? ''), st.shapes);
  if (!vf || !body) return null;
  if (vf.interior || vf.doorGroupId || vf.backGroupId || vf.groupId) return { why: 'Shelves, dividers, doors and back panels are divided on their own card' };
  if (vf.notch || vf.slopedBack || vf.plinthId || vf.drawerPart || vf.railStrip) return { why: 'This panel follows its own rule and cannot be split here' };
  return { panel, vf, body };
}
/** Bükülebilir panel mi: gövde paneli, raf / dikme, kapak, arkalık, baza, kayıt — hepsi düz çözülür, katısı sonra bükülür (motor aynı yol).
 *  Kendi kuralıyla biçimlenenler (kolon / kiriş kertiği, eğimli arkalık, çekmece parçası) bükülmez. */
function bendTargetOf(shapeId: string): Target | { why: string } | null {
  const st = useAppStore.getState(), panel = shapeById(shapeId, st.shapes);
  if (!panel || panel.type !== 'panel') return null;
  const vf = vfOfPanel(panel, st.virtualFaces), body = shapeById(String(panel.parameters?.parentShapeId ?? ''), st.shapes);
  if (!vf || !body) return null;
  if (vf.notch || vf.slopedBack || vf.drawerPart) return { why: 'This panel follows its own rule and cannot be bent' };
  return { panel, vf, body };
}
/** Bölme çizgisinin durduğu yer. Ölçü ekseni: düz panelde `L` boyunca mm · 'arc' = kesit çizgisinde yay boyu · 'sweep' = süpürme ekseni.
 *  `r0 … r1` = panelin GÖRÜNEN ucu … ucu, `pos` = çizgi, `from` = ölçünün okunduğu uç. Hepsi gövde-yerel. */
interface Probe {
  panelId: string; vfId: string; bodyId: string; geo: THREE.BufferGeometry; kind: 'flat' | 'arc' | 'sweep';
  r0: number; r1: number; pos: number; from: 'lo' | 'hi';
  /** düz: ölçü yönü · çizgi yönü · kalınlık yönü; `cr` = çizgi yönünde panelin aralığı, `tr` = kalınlık aralığı */
  L?: THREE.Vector3; W?: THREE.Vector3; T?: THREE.Vector3;
  /** çizginin öbür iki eksendeki aralığı: düz → [W], [T] · arc → [süpürme], [yüzeyden uzaklık] · sweep → [yay], [yüzeyden uzaklık] */
  cr: [number, number]; tr: [number, number];
  /** bölünecek kenarın (imlece yakın) tarafı: `cr` içinde */ side: number;
  run?: DoorRun;
  /** SONRADAN BÜKÜLMÜŞ düz panel (VF.bend): çizgi düz izdüşümde durur, bükülmüş yüzeyde çizilir. `along` = ölçü ekseni büküm yönünde →
   *  ölçü AÇINIM (yay) boyudur. `y(u)` = dış yüzün o yerdeki kalkması, `s(u)` / `u(s)` = büküm yönündeki yer ↔ yay boyu; `sg` = ölçü (ya da
   *  çizgi) ekseninin büküm yönüne göre işareti. */
  bent?: { N: THREE.Vector3; along: boolean; sg: 1 | -1; y: (u: number) => number; s: (u: number) => number; u: (s: number) => number };
}
/** İki yer arasındaki ölçü: bükülmüş panelde büküm yönünde yay boyu, yoksa düz fark. */
const lenOf = (p: Probe, a: number, b: number): number => (p.bent?.along ? Math.abs(p.bent.s(p.bent.sg * b) - p.bent.s(p.bent.sg * a)) : Math.abs(b - a));
const distOf = (p: Probe): number => lenOf(p, p.from === 'lo' ? p.r0 : p.r1, p.pos);
const withDist = (p: Probe, d: number, from = p.from): Probe => {
  let pos = from === 'lo' ? p.r0 + d : p.r1 - d;
  if (p.bent?.along) { const m = p.bent, end = from === 'lo' ? p.r0 : p.r1, toward = (from === 'lo' ? 1 : -1) * m.sg; pos = m.sg * m.u(m.s(m.sg * end) + toward * d); }
  return { ...p, from, pos: Math.min(p.r1 - 0.5, Math.max(p.r0 + 0.5, pos)) };
};
/** Kesit çizgisinin örneklerinden yer ↔ kalkma ↔ yay boyu (u = büküm yönündeki mutlak yer). */
function bentMapOf(path: BendPath, X0: number): Pick<NonNullable<Probe['bent']>, 'y' | 's' | 'u'> {
  const pts = bendPolyline(path, 0, 3), us = pts.map(q => X0 + q.x), ys = pts.map(q => q.y), ss = [0];
  for (let i = 1; i < pts.length; i++) ss.push(ss[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const at = (xs: number[], vs: number[], x: number): number => {
    const n = xs.length; if (n < 2) return vs[0] ?? 0;
    let i = 1; while (i < n - 1 && xs[i] < x) i++;
    const d = xs[i] - xs[i - 1];
    return Math.abs(d) < 1e-9 ? vs[i] : vs[i - 1] + ((vs[i] - vs[i - 1]) * (x - xs[i - 1])) / d;   // uçların ötesinde teğet sürer
  };
  return { y: u => (u < us[0] || u > us[us.length - 1] ? at(us, ys, u) : at(us, ys, u)), s: u => at(us, ss, u), u: sv => at(ss, us, sv) };
}
const fmt = (v: number): string => String(round1(v));

interface FlatFrame { T: THREE.Vector3; D1: THREE.Vector3; D2: THREE.Vector3; edges: Array<[THREE.Vector3, THREE.Vector3]> }
const _flat = new WeakMap<THREE.BufferGeometry, FlatFrame | null>();
/** Düz panelin çerçevesi: kalınlık yönü + geniş yüzün dış kenarları + kenarların baskın yönü (D1) ve ona dik yön (D2). */
function flatFrameOf(geo: THREE.BufferGeometry): FlatFrame | null {
  if (_flat.has(geo)) return _flat.get(geo)!;
  let out: FlatFrame | null = null;
  try {
    const T = largestFaceNormal(geo)?.normalize();
    if (T) {
      const { faces, groups } = getFacesAndGroups(geo), once = new Map<string, [THREE.Vector3, THREE.Vector3] | null>();
      const k = (p: THREE.Vector3) => `${Math.round(p.x * 20)},${Math.round(p.y * 20)},${Math.round(p.z * 20)}`;
      for (const g of groups) {
        if (g.isCurved || g.normal.clone().normalize().dot(T) < 0.95) continue;
        for (const fi of g.faceIndices) for (let i = 0; i < 3; i++) {
          const a = faces[fi].vertices[i], b = faces[fi].vertices[(i + 1) % 3], ka = k(a), kb = k(b), key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
          once.set(key, once.has(key) ? null : [a, b]);
        }
      }
      const edges = [...once.values()].filter((e): e is [THREE.Vector3, THREE.Vector3] => !!e && e[0].distanceTo(e[1]) > 0.05);
      if (edges.length) {
        const u = (Math.abs(T.x) < 0.8 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).addScaledVector(T, -(Math.abs(T.x) < 0.8 ? T.x : T.y)).normalize();
        const v = new THREE.Vector3().crossVectors(T, u), bins = new Float64Array(180);
        const angOf = (e: [THREE.Vector3, THREE.Vector3]) => { const d = e[1].clone().sub(e[0]); return ((Math.atan2(d.dot(v), d.dot(u)) * 180) / Math.PI + 360) % 180; };
        for (const e of edges) bins[Math.round(angOf(e)) % 180] += e[0].distanceTo(e[1]);
        let best = 0;
        for (let i = 1; i < 180; i++) if (bins[i] + bins[(i + 1) % 180] + bins[(i + 179) % 180] > bins[best] + bins[(best + 1) % 180] + bins[(best + 179) % 180]) best = i;
        // ince ayar: o kovadaki kenarların boyla ağırlıklı açısı
        let sw = 0, sa = 0;
        for (const e of edges) { let d = angOf(e) - best; if (d > 90) d -= 180; if (d < -90) d += 180; if (Math.abs(d) <= 1.5) { const w = e[0].distanceTo(e[1]); sw += w; sa += d * w; } }
        const th = ((best + (sw ? sa / sw : 0)) * Math.PI) / 180;
        const D1 = u.clone().multiplyScalar(Math.cos(th)).addScaledVector(v, Math.sin(th)).normalize();
        out = { T, D1, D2: new THREE.Vector3().crossVectors(T, D1).normalize(), edges };
      }
    }
  } catch { out = null; }
  _flat.set(geo, out);
  return out;
}
function rangeAlong(geo: THREE.BufferGeometry, d: THREE.Vector3): [number, number] {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i) * d.x + pos.getY(i) * d.y + pos.getZ(i) * d.z; if (x < lo) lo = x; if (x > hi) hi = x; }
  return [lo, hi];
}
function segDist(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const ab = b.clone().sub(a), l2 = ab.lengthSq() || 1, t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / l2));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}
const _curve = new WeakMap<THREE.BufferGeometry, { run: DoorRun; ex: NonNullable<ReturnType<typeof runExtentOf>> } | null>();
function curveFrameOf(t: Target, geo: THREE.BufferGeometry) {
  if (_curve.has(geo)) return _curve.get(geo)!;
  let out: { run: DoorRun; ex: NonNullable<ReturnType<typeof runExtentOf>> } | null = null;
  try { const run = curvedRunOfVf(t.body, t.vf), ex = run ? runExtentOf(run, geo) : null; if (run && ex) out = { run, ex }; } catch { out = null; }
  _curve.set(geo, out);
  return out;
}
/** Eğri panelde kesimin ölçüldüğü aralık: kesit çizgisinin kendisi (yay 0 … L) · yüzün süpürme eksenindeki uçları. */
const curveRef = (run: DoorRun, k: 'arc' | 'sweep'): [number, number] => (k === 'arc' ? [0, run.L] : [run.w0, run.w1]);
/** İmlecin panelde durduğu yer (gövde-yerel `h`) → bölme çizgisi. Ölçü yakın uçtan, tam mm'ye yuvarlanır. */
function probeAt(t: Target, h: THREE.Vector3): Probe | { why: string } {
  const geo = flatOutlineGeometry(t.panel) ?? t.panel.geometry;
  if (!geo?.getAttribute('position')) return { why: 'This panel is still being built' };
  const base = { panelId: t.panel.id, vfId: t.vf.id, bodyId: t.body.id, geo };
  const snap = (p: Probe): Probe => { const from: 'lo' | 'hi' = p.pos - p.r0 <= p.r1 - p.pos ? 'lo' : 'hi'; return withDist(p, Math.max(1, Math.round(lenOf(p, from === 'lo' ? p.r0 : p.r1, p.pos))), from); };
  if (t.vf.curved) {
    if (panelStepMatrix(t.panel)) return { why: 'This bent panel was moved or turned — split it before moving it' };
    const cf = curveFrameOf(t, geo);
    if (!cf) return { why: 'The surface of this panel cannot be unrolled, so it cannot be split' };
    // Parçanın ucu bir önceki kesimse ölçü KESİMİN yerinden okunur (ağdan okunan uç yay kirişleri yüzünden onda birkaç mm oynar);
    // uç sonradan kısaltılmışsa (görünen uç kesimden uzakta) görünen uç geçerlidir.
    const exact = (k: 'arc' | 'sweep', r: [number, number]): [number, number] => {
      const sp = t.vf.split?.spans.find(x => x.dir === k), R = curveRef(cf.run, k);
      if (!sp) return r;
      const lo = sp.lo ? posOfAt(sp.lo, R) : r[0], hi = sp.hi ? posOfAt(sp.hi, R) : r[1];
      return [Math.abs(lo - r[0]) < 0.6 ? lo : r[0], Math.abs(hi - r[1]) < 0.6 ? hi : r[1]];
    };
    const run = cf.run, ex = { ...cf.ex, s: exact('arc', cf.ex.s), w: exact('sweep', cf.ex.w) };
    // Çevreyi saran yüzde DİKİŞİ aşan parça (alt kesim üst kesimden ileride): yay boyu dikişin ötesinde L eklenerek sürer (r0 … r1 kesintisiz).
    const arcSp = t.vf.split?.spans.find(x => x.dir === 'arc'), wrapLo = run.closed && arcSp?.lo && arcSp.hi ? posOfAt(arcSp.lo, [0, run.L]) : null;
    const wrapHi = wrapLo !== null ? posOfAt(arcSp!.hi!, [0, run.L]) : null, wrap = wrapLo !== null && wrapHi !== null && wrapLo > wrapHi + 0.5;
    if (wrap) ex.s = [wrapLo!, wrapHi! + run.L];
    else if (run.closed && arcSp) {
      // Dikişe değen parça: dikişteki ağ köşeleri yay boyunda 0 ile L arasında kararsızdır → uçlar kesimlerden, açık uç dikişten okunur.
      const seam = cf.ex.s[0] < run.L * 0.02 || cf.ex.s[1] > run.L * 0.98;
      ex.s = [arcSp.lo ? posOfAt(arcSp.lo, [0, run.L]) : seam ? 0 : cf.ex.s[0], arcSp.hi ? posOfAt(arcSp.hi, [0, run.L]) : seam ? run.L : cf.ex.s[1]];
    }
    const near = runNearest(run, [h.x, h.y, h.z]), sRaw = wrap && near.s < wrapLo! - 1e-6 ? near.s + run.L : near.s;
    const s = Math.min(ex.s[1], Math.max(ex.s[0], sRaw)), w = Math.min(ex.w[1], Math.max(ex.w[0], h.getComponent(run.e)));
    // Bölünecek kenar = imlece en yakın kenar: yay kenarı (üst / alt) → yay boyunca ölçü; düz uç kenarı → süpürme ekseninde ölçü.
    const arc = Math.min(w - ex.w[0], ex.w[1] - w) <= Math.min(s - ex.s[0], ex.s[1] - s);
    if (arc ? ex.s[1] - ex.s[0] < 4 : ex.w[1] - ex.w[0] < 4) return { why: 'This panel is too small to split' };
    return snap(arc
      ? { ...base, kind: 'arc', run, r0: ex.s[0], r1: ex.s[1], pos: s, from: 'lo', cr: ex.w, tr: ex.off, side: w - ex.w[0] <= ex.w[1] - w ? ex.w[0] : ex.w[1] }
      : { ...base, kind: 'sweep', run, r0: ex.w[0], r1: ex.w[1], pos: w, from: 'lo', cr: ex.s, tr: ex.off, side: s - ex.s[0] <= ex.s[1] - s ? ex.s[0] : ex.s[1] });
  }
  const fr = flatFrameOf(geo);
  if (!fr) return { why: 'This panel cannot be split' };
  let best = Infinity, dir = fr.D1;
  for (const [a, b] of fr.edges) { const d = segDist(h, a, b); if (d < best) { best = d; dir = b.clone().sub(a).normalize(); } }
  const L = Math.abs(dir.dot(fr.D1)) >= Math.abs(dir.dot(fr.D2)) ? fr.D1 : fr.D2, W = L === fr.D1 ? fr.D2 : fr.D1;
  const lr = rangeAlong(geo, L), cr = rangeAlong(geo, W), tr = rangeAlong(geo, fr.T), hw = h.dot(W);
  if (lr[1] - lr[0] < 4) return { why: 'This panel is too small to split' };
  // Bükülmüş panel: ayak izi (geo) düzdür → çizgi düz izdüşümde bulunur; ölçü büküm yönündeyse açınım boyudur, çizim bükülmüş yüzeyde.
  let bent: Probe['bent'];
  if (t.vf.bend) {
    const bf = bendFrameOf(t.vf, t.vf.bend.dir, geo, panelStepMatrix(t.panel)), path = bf ? bendPath(t.vf.bend, bf.X1 - bf.X0, bf.h1 - bf.h0) : null;
    if (!bf || !path || typeof path === 'string') return { why: 'This bent panel cannot be split right now' };
    const along = Math.abs(L.dot(bf.L)) > 0.9, sg: 1 | -1 = (along ? L : W).dot(bf.L) < 0 ? -1 : 1;
    bent = { N: bf.N, along, sg, ...bentMapOf(path, bf.X0) };
  }
  return snap({ ...base, kind: 'flat', L, W, T: fr.T, r0: lr[0], r1: lr[1], pos: Math.min(lr[1], Math.max(lr[0], h.dot(L))), from: 'lo', cr, tr, side: hw - cr[0] <= cr[1] - hw ? cr[0] : cr[1], bent });
}

/** Önizleme çizgileri (gövde-yerel, parça çiftleri): kesim çerçevesi · bölünecek kenarın ölçülen kısmı · kalanı; iki ölçünün yazı yerleri. */
function previewOf(p: Probe): { cut: Vec3[]; a: Vec3[]; b: Vec3[]; atA: Vec3; atB: Vec3; lenA: number; lenB: number } {
  const P = (x: number, c: number, t: number): Vec3 => {
    if (p.kind === 'flat') {
      const q = new THREE.Vector3().addScaledVector(p.L!, x).addScaledVector(p.W!, c).addScaledVector(p.T!, t);
      if (p.bent) q.addScaledVector(p.bent.N, p.bent.y(p.bent.sg * (p.bent.along ? x : c)));
      return [q.x, q.y, q.z];
    }
    const s0 = p.kind === 'arc' ? x : c, w = p.kind === 'arc' ? c : x, L = p.run!.L, s = p.run!.closed && (s0 < 0 || s0 > L) ? ((s0 % L) + L) % L : s0, at = runAt(p.run!, s);
    return runTo3(p.run!, { x: at.p.x + at.n.x * t, y: at.p.y + at.n.y * t }, w);
  };
  const pairs = (pts: Vec3[], close = false): Vec3[] => { const o: Vec3[] = []; for (let i = 0; i + 1 < pts.length; i++) o.push(pts[i], pts[i + 1]); if (close && pts.length > 2) o.push(pts[pts.length - 1], pts[0]); return o; };
  // eğri eksende (yay) örnekleme: 'arc'ta ölçü ekseni, 'sweep'te çizgi ekseni
  const steps = (a: number, b: number, curved: boolean): number[] => { const n = curved ? Math.max(8, Math.min(160, Math.ceil(Math.abs(b - a) / 12))) : 1; return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n); };
  const [c0, c1] = p.cr, [t0, t1] = p.tr, top = p.kind === 'flat' ? t1 : t1 + 0.4;
  const bx = !!p.bent?.along, bc = !!p.bent && !p.bent.along;   // bükülmüş düz panel: ölçü ekseni / çizgi ekseni eğri
  const cutLoop = [...steps(c0, c1, p.kind === 'sweep' || bc).map(c => P(p.pos, c, t1)), ...steps(c1, c0, p.kind === 'sweep' || bc).map(c => P(p.pos, c, t0))];
  const end = p.from === 'lo' ? p.r0 : p.r1, far = p.from === 'lo' ? p.r1 : p.r0, onEdge = (a: number, b: number) => pairs(steps(a, b, p.kind === 'arc' || bx).map(x => P(x, p.side, top)));
  const flatBack = p.kind === 'flat' ? (a: number, b: number) => pairs(steps(a, b, bx).map(x => P(x, p.side, t0))) : () => [] as Vec3[];
  return {
    cut: pairs(cutLoop, true), a: [...onEdge(end, p.pos), ...flatBack(end, p.pos)], b: [...onEdge(p.pos, far), ...flatBack(p.pos, far)],
    atA: P((end + p.pos) / 2, p.side, top), atB: P((p.pos + far) / 2, p.side, top), lenA: lenOf(p, end, p.pos), lenB: lenOf(p, p.pos, far),
  };
}

// ── Bölme ──
const sameDir = (a: SplitSpan['dir'], b: SplitSpan['dir']): boolean => (Array.isArray(a) && Array.isArray(b) ? a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > 0.999 : a === b);
const posOfAt = (a: SplitAt, r: [number, number]): number => (a.from === 'min' ? r[0] + a.at : r[1] - a.at);
type Side = 'lo' | 'hi' | null;
/** Extrude adımı bölme yönünde hangi uca bakıyor (o yönde değilse null). Düz: `Lc` = ölçü yönü (panelin şimdiki çerçevesinde). */
function stepSideFn(kind: Probe['kind'], Lc: THREE.Vector3 | null, run: DoorRun | null): (st: ExtrudeStep) => Side {
  return st => {
    const n = new THREE.Vector3(...st.faceNormal).normalize();
    let a = 0;
    if (kind === 'flat' && Lc) a = n.dot(Lc);
    else if (run && kind === 'sweep') a = n.getComponent(run.e);
    else if (run) {
      const s = runNearest(run, st.faceCenter).s, q0 = runAt(run, s - 1).p, q1 = runAt(run, s + 1).p, l = Math.hypot(q1.x - q0.x, q1.y - q0.y) || 1;
      const t3 = new THREE.Vector3(); t3.setComponent((run.e + 1) % 3, (q1.x - q0.x) / l); t3.setComponent((run.e + 2) % 3, (q1.y - q0.y) / l);
      a = n.dot(t3);
    }
    return a > 0.7 ? 'hi' : a < -0.7 ? 'lo' : null;
  };
}
/** Panelin extrude adımlarını iki parçaya dağıtır: bölme yönündeki uç adımı yalnız o ucun parçasına gider, öteki adımlar ikisine de. Bölme
 *  yönündeki SABİT ölçülü adım (panelin o eksendeki TOPLAM boyu) parçada anlamını yitirir → o uçtaki net farkı veren Dyn adımına çevrilir. */
function dealSteps(steps: ExtrudeStep[] | undefined, side: (st: ExtrudeStep) => Side, net: { lo: number; hi: number } | null): { lo: ExtrudeStep[]; hi: ExtrudeStep[] } {
  const out = { lo: [] as ExtrudeStep[], hi: [] as ExtrudeStep[] };
  if (!steps?.length) return out;
  const dyn = { lo: 0, hi: 0 }, fixedDone = { lo: false, hi: false };
  for (const st of steps) { const sd = side(st); if (sd && !st.isFixed && !st.refShapeId) dyn[sd] += st.resolvedValue ?? st.value ?? 0; }
  for (const st of steps) {
    const sd = side(st);
    if (!sd) { out.lo.push(st); out.hi.push({ ...cloneJson(st), id: genId('step') }); continue; }
    if (st.isFixed && !st.refShapeId) {
      if (fixedDone[sd]) continue;
      fixedDone[sd] = true;
      const amount = net ? net[sd] - dyn[sd] : st.resolvedValue ?? 0;
      if (Math.abs(amount) > 0.01) out[sd].push({ ...st, isFixed: false, value: round1(amount), resolvedValue: undefined });
      continue;
    }
    out[sd].push(st);
  }
  return out;
}
/** Çizgide böler: panel (alt uç tarafı) yerinde kalır, üst uç tarafı sıranın HEMEN ARDINA yeni panel olarak eklenir. Döner: hata metni ya da null. */
async function applySplit(p: Probe): Promise<string | null> {
  const st = useAppStore.getState(), panel = shapeById(p.panelId, st.shapes), vf = panel ? vfOfPanel(panel, st.virtualFaces) : undefined;
  if (!panel || !vf || flatOutlineGeometry(panel) !== p.geo && panel.geometry !== p.geo) return 'The panel changed — point at it again';
  const body = shapeById(p.bodyId, st.shapes);
  if (!body) return 'The panel changed — point at it again';
  let dir: SplitSpan['dir'], range: [number, number], pos: number, fromLo: boolean, side: (s: ExtrudeStep) => Side, net: { lo: number; hi: number } | null = null;
  const spans = vf.split?.spans ?? [];
  if (p.kind === 'flat') {
    // Çizgi panelin ADIMSIZ çerçevesine çevrilir (bölge orada çözülür); yön işareti sabitlenir (baskın bileşeni +).
    const M = panelStepMatrix(panel), Mi = M ? M.clone().invert() : null, at = (x: number) => { const q = new THREE.Vector3().addScaledVector(p.L!, x).addScaledVector(p.W!, (p.cr[0] + p.cr[1]) / 2).addScaledVector(p.T!, p.tr[0]); return Mi ? q.applyMatrix4(Mi) : q; };
    const L0 = Mi ? p.L!.clone().transformDirection(Mi) : p.L!.clone(), ax = [Math.abs(L0.x), Math.abs(L0.y), Math.abs(L0.z)], dom = ax.indexOf(Math.max(...ax));
    const sign = L0.getComponent(dom) < 0 ? -1 : 1, d0 = L0.clone().multiplyScalar(sign);
    dir = [d0.x, d0.y, d0.z];
    pos = at(p.pos).dot(d0); fromLo = (p.from === 'lo') === (sign > 0);
    const pr = vf.vertices.map(q => q[0] * d0.x + q[1] * d0.y + q[2] * d0.z), reg: [number, number] = [Math.min(...pr), Math.max(...pr)];
    if (pos < reg[0] + 1 || pos > reg[1] - 1) return 'The line is on a part that was lengthened afterwards — move it toward the middle';
    // Kesim gövde yüzünün kutusundan ölçülür (bkz. Geometry.applySplitSpans).
    const rr = splitRefCorners(vf).map(q => q.dot(d0));
    if (!rr.length) return 'This panel is still being built — try again in a moment';
    range = [Math.min(...rr), Math.max(...rr)];
    side = stepSideFn('flat', p.L!.clone().multiplyScalar(sign), null);
    // o uçtaki net fark = panelin görünen ucu − bölgenin ucu
    const v0 = at(p.r0).dot(d0), v1 = at(p.r1).dot(d0);
    net = { lo: reg[0] - Math.min(v0, v1), hi: Math.max(v0, v1) - reg[1] };
  } else {
    const L = p.run!.L;
    dir = p.kind; pos = p.kind === 'arc' && p.run!.closed && p.pos > L ? p.pos - L : p.pos; fromLo = p.from === 'lo';
    range = curveRef(p.run!, p.kind);
    side = stepSideFn(p.kind, null, p.run!);
  }
  const k = spans.findIndex(s => sameDir(s.dir, dir)), old: SplitSpan = k >= 0 ? spans[k] : { dir };
  // Kesim, ölçünün okunduğu uçla aynı gövde ucuna bağlanır (o uç bir önceki kesimse onun bağlı olduğu uca).
  const from: SplitAt['from'] = fromLo ? old.lo?.from ?? 'min' : old.hi?.from ?? 'max';
  const cut: SplitAt = { from, at: round1(from === 'min' ? pos - range[0] : range[1] - pos) };
  const lo: SplitSpan = { dir, ...(old.lo ? { lo: old.lo } : {}), hi: cut }, hi: SplitSpan = { dir, lo: cut, ...(old.hi ? { hi: old.hi } : {}) };
  const put = (s: SplitSpan) => (k >= 0 ? spans.map((x, i) => (i === k ? s : x)) : [...spans, s]);
  const root = vf.split?.root ?? vf.id, seed = vf.split?.seed ?? ([...vf.center] as Vec3);
  const regen = vf.splitRegen ?? { whole: vf.vertices.map(q => [...q] as Vec3), lines: [], ranges: [] };
  const splitLo: PanelSplit = { root, seed, spans: put(lo) }, splitHi: PanelSplit = { root, seed, spans: put(hi) };
  const prm = panel.parameters as Record<string, unknown>, ext = dealSteps(prm.extrudeSteps as ExtrudeStep[] | undefined, side, net), post = dealSteps(prm.postExtrudeSteps as ExtrudeStep[] | undefined, side, null);
  const twinVfId = genId('vf'), twinId = genId('panel-vf');
  // Hızlı gövde anahtarı (yeniden uygulamada aynı VF'yi bulur) yalnız ilk parçada kalır. ROL iki parçada da bölünmeden önceki roldür (bant ve
  // bağlayıcı kuralları role bakar; parçanın yeni yeri / ölçüsü otomatik rolü değiştirmesin); ad elle yazılmamışsa rolü izler.
  const role = panelTypeOf(vf, st) ?? undefined, named = customPanelName(vf);
  // BÜKÜLMÜŞ panel: parçalar aynı kesit çizgisini paylaşır → çizginin aralığı bölünmemiş panele bağlanır (`bend.of` = şimdiki uçların bölge
  // uçlarından taşması; parça kendi başına bükülmüşse eksi de olabilir). Parçaların ikisi de bükülmüş kalır.
  let bend = vf.bend;
  if (bend && !bend.of) {
    const M = panelStepMatrix(panel), Mi = M ? M.clone().invert() : null, d = new THREE.Vector3(...bend.dir).normalize();
    const act = uniqueMeshPoints(p.geo).map(q => (Mi ? q.clone().applyMatrix4(Mi) : q).dot(d)), reg = regen.whole.map(q => q[0] * d.x + q[1] * d.y + q[2] * d.z);
    if (act.length && reg.length) bend = { ...bend, of: { lo: round1(Math.min(...reg) - Math.min(...act)), hi: round1(Math.max(...act) - Math.max(...reg)) } };
  }
  const twinVf: VirtualFace = { ...cloneJson(vf), id: twinVfId, split: splitHi, splitRegen: cloneJson(regen), quickBody: undefined, hasPanel: true, panelType: role, description: named, ...(bend ? { bend: cloneJson(bend) } : {}) };
  const steps = (e: ExtrudeStep[], q: ExtrudeStep[]) => ({ extrudeSteps: e.length ? e : undefined, postExtrudeSteps: q.length ? q : undefined });
  const twin: Shape = {
    ...panel, id: twinId, replicadShape: undefined, ungroovedGeometry: undefined, shapedGeometry: undefined, holes: undefined,
    parameters: { ...cloneJson(prm), ...steps(ext.hi, post.hi), virtualFaceId: twinVfId, faceIndex: -(st.virtualFaces.length + 1) },
  } as Shape;
  sceneSwap.still.add(twinId);   // yeni doğmadı: giriş animasyonu oynamaz, parça yerinde belirir
  useAppStore.setState(s => ({
    virtualFaces: s.virtualFaces.flatMap(f => (f.id === vf.id ? [{ ...f, split: splitLo, splitRegen: f.splitRegen ?? regen, panelType: f.panelType ?? role, ...(bend ? { bend } : {}) }, twinVf] : [f])),
    shapes: [...s.shapes.map(x => (x.id === panel.id ? { ...x, parameters: { ...x.parameters, ...steps(ext.lo, post.lo) } } : x)), twin],
  }));
  // Üretimi panel kümesi izleyicisi ister (CadApp); burada bitmesi beklenir.
  await new Promise(r => setTimeout(r, 0));
  await whenBodySettled(body.id);
  return null;
}

// ── Birleştirme ──
const dirKey = (d: SplitSpan['dir']): string => (Array.isArray(d) ? d.map(x => x.toFixed(3)).join(',') : d);
/** Parçanın açıklıklarının çözülmüş yerleri (yön anahtarı → { lo, hi }); aralığı henüz yazılmamış açıklık ham değeriyle karşılaştırılır. */
function resolvedSpans(t: Target): Map<string, { span: SplitSpan; lo?: number; hi?: number }> {
  const out = new Map<string, { span: SplitSpan; lo?: number; hi?: number }>(), vf = t.vf;
  const ref = splitRefCorners(vf), run = vf.curved ? curvedRunOfVf(t.body, vf) : null;
  (vf.split?.spans ?? []).forEach(sp => {
    let r: [number, number] | undefined;
    if (Array.isArray(sp.dir)) { const d = new THREE.Vector3(...sp.dir), rr = ref.map(q => q.dot(d)); if (rr.length) r = [Math.min(...rr), Math.max(...rr)]; }
    else if (run) r = curveRef(run, sp.dir);
    const at = (a?: SplitAt) => (a ? (r && r[1] - r[0] > 1 ? posOfAt(a, r) : a.from === 'min' ? a.at : -a.at) : undefined);
    out.set(dirKey(sp.dir), { span: sp, lo: at(sp.lo), hi: at(sp.hi) });
  });
  return out;
}
const near = (x?: number, y?: number): boolean => (x === undefined || y === undefined ? x === y : Math.abs(x - y) < 0.6);
/** İki parça birleşebilir mi: aynı panelden bölünmüş ve TEK yönde, uç uca (birinin üst kesimi ötekinin alt kesimi); öteki yönlerde payları aynı. */
function unionPlan(a: Target, b: Target): { lo: Target; hi: Target; spans: SplitSpan[]; /** birleşimin yönü */ dir: SplitSpan['dir'] } | null {
  if (a.vf.id === b.vf.id || !a.vf.split || !b.vf.split || a.vf.split.root !== b.vf.split.root || a.body.id !== b.body.id) return null;
  // Bükülmüş parçalar ancak AYNI kesit çizgisini paylaşıyorsa birleşir (biri ayrıca bükülmüşse önce düzleştirilir).
  if (JSON.stringify(a.vf.bend ?? null) !== JSON.stringify(b.vf.bend ?? null)) return null;
  const A = resolvedSpans(a), B = resolvedSpans(b), keys = [...new Set([...A.keys(), ...B.keys()])];
  const diff = keys.filter(k => !(near(A.get(k)?.lo, B.get(k)?.lo) && near(A.get(k)?.hi, B.get(k)?.hi)));
  if (diff.length !== 1) return null;
  const k = diff[0], x = A.get(k), y = B.get(k);
  type Pick = { t: Target; s: NonNullable<typeof x>; o: typeof y; ot: Target };
  let lo: Pick | null = x?.hi !== undefined && near(x.hi, y?.lo) ? { t: a, s: x, o: y, ot: b } : y?.hi !== undefined && near(y.hi, x?.lo) ? { t: b, s: y, o: x, ot: a } : null;
  // ÇEVREYİ SARAN yüz: dikişte biten parça (üst ucu açık) ile dikişte başlayan parça (alt ucu açık) dikişin üstünden birleşir → dikişi aşan tek parça.
  const closed = k === 'arc' && !!curvedRunOfVf(a.body, a.vf)?.closed;
  if (!lo && closed && x && y) lo = x.lo !== undefined && x.hi === undefined && y.lo === undefined && y.hi !== undefined ? { t: a, s: x, o: y, ot: b }
    : y.lo !== undefined && y.hi === undefined && x.lo === undefined && x.hi !== undefined ? { t: b, s: y, o: x, ot: a } : null;
  if (!lo) return null;
  // Halkada alt ve üst kesim aynı yere geldiyse (son iki parça birleşti) parça bütün çevredir: kesim kalmaz.
  const ring = closed && lo.s.lo !== undefined && near(lo.s.lo, lo.o?.hi);
  const merged: SplitSpan = ring ? { dir: lo.s.span.dir } : { dir: lo.s.span.dir, ...(lo.s.span.lo ? { lo: lo.s.span.lo } : {}), ...(lo.o?.span.hi ? { hi: lo.o.span.hi } : {}) };
  const spans = (lo.t.vf.split!.spans).flatMap(sp => (dirKey(sp.dir) === k ? (merged.lo || merged.hi ? [merged] : []) : [sp]));
  return { lo: lo.t, hi: lo.ot, spans, dir: merged.dir };
}
/** Bu parçayla birleşebilecek parçalar (VF kimlikleri). */
function unionMatesOf(vfId: string): string[] {
  const st = useAppStore.getState(), vf = st.virtualFaces.find(f => f.id === vfId), me = vf ? targetOfVf(vf) : null;
  if (!vf?.split || !me) return [];
  return st.virtualFaces.filter(f => f.id !== vfId && f.shapeId === vf.shapeId && f.split?.root === vf.split!.root)
    .filter(f => { const t = targetOfVf(f); return !!t && !!unionPlan(me, t); }).map(f => f.id);
}
function targetOfVf(vf: VirtualFace): Target | null {
  const st = useAppStore.getState(), panel = st.shapes.find(s => s.type === 'panel' && s.parameters?.virtualFaceId === vf.id), body = shapeById(vf.shapeId, st.shapes);
  return panel && body ? { panel, vf, body } : null;
}
/** İki parçayı tek parça yapar: alt uç tarafındaki parça kalır (satırı, adı, sırası), öteki silinir. Birleşim ucundaki kısaltmalar düşer;
 *  silinen parçanın UZAK ucundaki adımları kalan parçaya geçer. Döner: hata metni ya da null. */
async function applyUnion(vfA: string, vfB: string): Promise<string | null> {
  const st = useAppStore.getState(), fa = st.virtualFaces.find(f => f.id === vfA), fb = st.virtualFaces.find(f => f.id === vfB);
  const a = fa ? targetOfVf(fa) : null, b = fb ? targetOfVf(fb) : null, plan = a && b ? unionPlan(a, b) : null;
  if (!plan) return 'These two pieces do not share a whole edge';
  const { lo, hi, spans, dir: jd } = plan;
  const kind: Probe['kind'] = Array.isArray(jd) ? 'flat' : jd, M = Array.isArray(jd) ? panelStepMatrix(lo.panel) : null;
  const Lc = Array.isArray(jd) ? (M ? new THREE.Vector3(...jd).transformDirection(M) : new THREE.Vector3(...jd)) : null;
  const run = Array.isArray(jd) ? null : curvedRunOfVf(lo.body, lo.vf), side = stepSideFn(kind, Lc, run);
  const join = (key: 'extrudeSteps' | 'postExtrudeSteps'): ExtrudeStep[] | undefined => {
    const mine = ((lo.panel.parameters as Record<string, ExtrudeStep[] | undefined>)[key] ?? []).filter(s => side(s) !== 'hi');
    const far = ((hi.panel.parameters as Record<string, ExtrudeStep[] | undefined>)[key] ?? []).filter(s => side(s) === 'hi');
    const all = [...mine, ...far];
    return all.length ? all : undefined;
  };
  const split: PanelSplit | undefined = spans.length ? { ...lo.vf.split!, spans } : undefined;
  useAppStore.setState(s => ({
    // son kesim de silindiyse bükümün aralığı yine panelin kendi boyudur (`of` düşer)
    virtualFaces: s.virtualFaces.filter(f => f.id !== hi.vf.id).map(f => (f.id === lo.vf.id ? { ...f, split, ...(split ? {} : { splitRegen: undefined, ...(f.bend?.of ? { bend: { ...f.bend, of: undefined } } : {}) }) } : f)),
    shapes: s.shapes.filter(x => x.id !== hi.panel.id).map(x => (x.id === lo.panel.id ? { ...x, parameters: { ...x.parameters, extrudeSteps: join('extrudeSteps'), postExtrudeSteps: join('postExtrudeSteps') } } : x)),
    selectedPanelRow: s.selectedPanelRow === `vf-${hi.vf.id}` ? null : s.selectedPanelRow,
  }));
  await new Promise(r => setTimeout(r, 0));
  await whenBodySettled(lo.body.id);
  return null;
}

// ── Sahne aracı ──
type Hit = { t: Target; h: THREE.Vector3 } | { why: string } | null;
/** Araç açıkken tuvalin fare olayları: üzerine gelme / tık (sürükleme değil) / sağ tık / tuşlar. Görünüm döndürme ve yakınlaştırma serbesttir;
 *  tık sahnenin kendi seçimine gitmez. `key` true dönerse tuş araca aittir. */
function usePanelPointer(h: { hover: (hit: Hit) => void; click: (hit: Hit) => void; context: () => boolean; key: (e: KeyboardEvent) => boolean;
  /** hangi panel hedef olabilir (verilmezse bölme kuralı) */ target?: (shapeId: string) => Target | { why: string } | null;
  /** her aramada: imleç ışını + altındaki her şey (Bend: çekme ölçüsü ve noktaya yakalanma) */ ray?: (rc: THREE.Raycaster, hits: THREE.Intersection[], camera: THREE.Camera, rect: DOMRect) => void }): void {
  const gl = useThree(s => s.gl), camera = useThree(s => s.camera), scene = useThree(s => s.scene);
  const live = useRef({ camera, scene, h }); live.current = { camera, scene, h };
  useEffect(() => {
    const el = gl.domElement, rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let raf = 0, last: PointerEvent | null = null, down: { x: number; y: number } | null = null, eatClick = false;
    const hitAt = (e: { clientX: number; clientY: number }): Hit => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, live.current.camera);
      const hits = rc.intersectObjects(live.current.scene.children, true);
      live.current.h.ray?.(rc, hits, live.current.camera, r);
      for (const x of hits) {
        if (!solidHit(x.object) || !inFocus(x.object)) continue;
        let id: string | null = null;
        for (let o: THREE.Object3D | null = x.object; o; o = o.parent) if (o.name?.startsWith('shape-')) { id = o.name.slice(6); break; }
        const t = id ? (live.current.h.target ?? splitTargetOf)(id) : null;
        if (t && 'why' in t) return t;
        if (t) return { t, h: x.point.clone().applyMatrix4(getShapeMatrix(t.body).invert()) };
        if (occludes(x.object)) return null;
      }
      return null;
    };
    const move = (e: PointerEvent) => {
      if (e.target !== el) { last = null; return; }
      last = e;
      if (e.buttons || raf) return;   // görünüm döndürülürken arama yok
      raf = requestAnimationFrame(() => { raf = 0; if (last) live.current.h.hover(hitAt(last)); });
    };
    const pdown = (e: PointerEvent) => { down = e.target === el && e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
    const pup = (e: PointerEvent) => {
      const d = down; down = null;
      if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
      eatClick = true; setTimeout(() => { eatClick = false; }, 400);
      live.current.h.click(hitAt(e));
    };
    const click = (e: MouseEvent) => { if (eatClick && e.target === el) { eatClick = false; e.stopPropagation(); e.preventDefault(); } };
    const dbl = (e: MouseEvent) => { if (e.target === el) { e.stopPropagation(); e.preventDefault(); } };
    const ctx = (e: MouseEvent) => { if (e.target === el && live.current.h.context()) { e.stopPropagation(); e.preventDefault(); } };
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (live.current.h.key(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    const L: Array<[string, EventListener]> = [['pointermove', move as EventListener], ['pointerdown', pdown as EventListener], ['pointerup', pup as EventListener],
      ['click', click as EventListener], ['dblclick', dbl as EventListener], ['contextmenu', ctx as EventListener], ['keydown', key as EventListener]];
    for (const [n, f] of L) window.addEventListener(n, f, true);
    escapeOwners.add('panel-split');
    return () => {
      for (const [n, f] of L) window.removeEventListener(n, f, true);
      cancelAnimationFrame(raf);
      escapeOwners.delete('panel-split');
      el.style.cursor = '';
      useAppStore.getState().setSceneExStatus(null);
    };
  }, [gl]);
}
const ORANGE = SCENE_EX.dyn.main, INK = '#44403c';
/** Gövdenin dönüşümüyle çizen grup (içerik gövde-yerel). */
function BodyFrame({ bodyId, children }: { bodyId: string; children: React.ReactNode }) {
  const body = useAppStore(s => s.shapes.find(x => x.id === bodyId));
  const m = useMemo(() => (body ? getShapeMatrix(body) : null), [body?.position, body?.rotation, body?.scale]);   // eslint-disable-line react-hooks/exhaustive-deps
  return m ? <group matrix={m} matrixAutoUpdate={false}>{children}</group> : null;
}
function PanelOutline({ geo, color, width }: { geo: THREE.BufferGeometry | undefined; color: string; width: number }) {
  const pts = useMemo(() => safeEdgePoints(geo, 15), [geo]);
  return pts ? <EdgeLines points={pts} color={color} width={width} order={1012} /> : null;
}
const LABEL: React.CSSProperties = { ...EX_TEXT, fontSize: 12.5, padding: '0 3px' };
const TOOL_BTN: React.CSSProperties = {
  pointerEvents: 'auto', width: 22, height: 22, borderRadius: 6, border: '1px solid #d6cfc4', background: '#fffdf9', color: INK, fontSize: 13, fontWeight: 700,
  lineHeight: '20px', padding: 0, cursor: 'pointer', boxShadow: '0 1px 2px rgba(41,37,36,0.12)',
};

function SplitTool() {
  const [hover, setHover] = useState<Probe | null>(null), [armed, setArmed] = useState<{ p: Probe; at: Vec3; n: number } | null>(null);
  const [note, setNote] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const gl = useThree(s => s.gl), invalidate = useThree(s => s.invalidate);
  const live = useRef({ armed, busy }); live.current = { armed, busy };
  const serial = useRef(0);
  const arm = (p: Probe) => { setArmed({ p, at: previewOf(p).atA, n: ++serial.current }); setHover(null); setNote(null); };
  const run = async (p: Probe) => {
    if (live.current.busy) return;
    setBusy(true); setNote('Splitting…');
    let err: string | null = null;
    try { err = await applySplit(p); } catch (e) { console.warn('[YAGO][BÖLME] bölünemedi:', e); err = 'Could not split this panel'; }
    setBusy(false); setArmed(null); setHover(null);
    setNote(err ?? '✓ Split — the two pieces are two rows in the list');
  };
  usePanelPointer({
    hover: hit => {
      if (live.current.busy || live.current.armed) return;
      const p = hit && 't' in hit ? probeAt(hit.t, hit.h) : hit;
      if (p && 'why' in p) { setHover(null); setNote(p.why); gl.domElement.style.cursor = 'not-allowed'; return; }
      setHover(p); gl.domElement.style.cursor = p ? 'crosshair' : '';
      if (p) setNote(null);
    },
    click: hit => {
      if (live.current.busy) return;
      const p = hit && 't' in hit ? probeAt(hit.t, hit.h) : hit;
      if (p && 'why' in p) { setNote(p.why); return; }
      if (p) arm(p); else setArmed(null);
    },
    context: () => { const a = live.current.armed; if (a) void run(a.p); return !!a; },
    key: e => {
      if (e.key === 'Escape') { if (live.current.armed) setArmed(null); else useAppStore.getState().setSplitTool(null); return true; }
      if (e.key === 'Enter' && live.current.armed) { void run(live.current.armed.p); return true; }
      return false;
    },
  });
  // Tutulan çizginin paneli yeniden üretildiyse (başka bir işlem) çizgi bırakılır.
  useEffect(() => useAppStore.subscribe(s => {
    const a = live.current.armed; if (!a || live.current.busy) return;
    const p = s.shapes.find(x => x.id === a.p.panelId);
    if (!p || (flatOutlineGeometry(p) !== a.p.geo && p.geometry !== a.p.geo)) setArmed(null);
  }), []);
  const shown = armed?.p ?? hover, pv = useMemo(() => (shown ? previewOf(shown) : null), [shown]);
  useEffect(() => {
    const kind = shown?.kind === 'arc' || shown?.bent?.along ? 'along the bend' : shown?.kind === 'sweep' || shown?.bent ? 'across the bend' : null;
    useAppStore.getState().setSceneExStatus({
      label: 'Split', type: null, steps: ['Edge', 'Size'], step: armed ? 1 : 0,
      text: armed ? 'Type the size and press Enter — click the other size to measure from that end' : 'Point at a panel near the edge to divide, then click',
      note: note ?? (shown && !armed ? `${fmt(distOf(shown))} mm${kind ? ` ${kind}` : ''}` : null),
      keys: armed ? [{ k: 'Enter', t: 'split' }, { k: 'Right-click', t: 'split' }, { k: 'Esc', t: 'back' }] : [{ k: 'Click', t: 'hold the line' }, { k: 'Esc', t: 'exit' }],
    });
    invalidate();
  }, [shown, armed, note, invalidate]);
  if (!shown || !pv) return null;
  const range = lenOf(shown, shown.r0, shown.r1), other: 'lo' | 'hi' = shown.from === 'lo' ? 'hi' : 'lo';
  return (
    <BodyFrame bodyId={shown.bodyId}>
      <PanelOutline geo={shown.geo} color={ORANGE} width={1.2} />
      <EdgeLines points={pv.b} color={INK} width={1.4} order={1013} />
      <EdgeLines points={pv.a} color={ORANGE} width={3.2} order={1014} />
      <EdgeLines points={pv.cut} color={ORANGE} width={armed ? 2.6 : 2} order={1015} />
      {!armed && <Html position={pv.atA} center zIndexRange={[60, 90]} style={{ pointerEvents: 'none' }}><span style={{ ...LABEL, color: ORANGE }}>{fmt(pv.lenA)}</span></Html>}
      <Html position={pv.atB} center zIndexRange={[60, 90]} style={{ pointerEvents: 'none' }}>
        <span style={{ ...LABEL, color: '#6b645c', pointerEvents: armed ? 'auto' : 'none', cursor: armed ? 'pointer' : 'default', textDecoration: armed ? 'underline dotted' : 'none' }}
          title="Measure from this end instead" data-split-other
          onPointerDown={e => e.stopPropagation()} onClick={() => { if (armed && !busy) { const p = withDist(armed.p, pv.lenB, other); setArmed({ p, at: previewOf(p).atA, n: ++serial.current }); } }}>{fmt(pv.lenB)}</span>
      </Html>
      {armed && (
        <Html key={armed.n} position={armed.at} center zIndexRange={[60, 90]} style={{ pointerEvents: 'none' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, opacity: busy ? 0.5 : 1 }} data-split-entry>
            <SceneNumInput initial={fmt(distOf(armed.p))} placeholder={fmt(distOf(armed.p))} unit="mm" color={ORANGE} title="Size of this piece (mm) — Enter splits, Esc lets the line go"
              parse={t => { const v = numOf(t); return { value: v, valid: v !== null && v >= 1 && v <= range - 1 }; }}
              onText={t => { const v = numOf(t); if (v !== null && v >= 1 && v <= range - 1) setArmed(a => (a ? { ...a, p: withDist(a.p, v) } : a)); }}
              onApply={v => { void run(withDist(armed.p, v)); }} onCancel={() => setArmed(null)} />
            <button type="button" style={{ ...TOOL_BTN, color: '#fffdf9', background: ORANGE, borderColor: ORANGE }} title="Split here" data-split-ok
              onPointerDown={e => e.stopPropagation()} onClick={() => { if (!busy) void run(armed.p); }}>✓</button>
            <button type="button" style={TOOL_BTN} title="Let the line go" data-split-cancel onPointerDown={e => e.stopPropagation()} onClick={() => setArmed(null)}>✕</button>
          </div>
        </Html>
      )}
    </BodyFrame>
  );
}

function UnionTool() {
  const [first, setFirst] = useState<string | null>(null), [hover, setHover] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const gl = useThree(s => s.gl), invalidate = useThree(s => s.invalidate);
  const vfs = useAppStore(s => s.virtualFaces), shapes = useAppStore(s => s.shapes);
  const mates = useMemo(() => (first ? unionMatesOf(first) : []), [first, vfs, shapes]);   // eslint-disable-line react-hooks/exhaustive-deps
  const live = useRef({ first, mates, busy }); live.current = { first, mates, busy };
  const pieceOf = (hit: Hit): { id: string } | { why: string } | null => {
    if (!hit) return null;
    if ('why' in hit) return hit;
    return hit.t.vf.split ? { id: hit.t.vf.id } : { why: 'This panel was not split — Union joins the pieces of a panel you split' };
  };
  usePanelPointer({
    hover: hit => {
      if (live.current.busy) return;
      const p = pieceOf(hit);
      if (p && 'why' in p) { setHover(null); setNote(p.why); gl.domElement.style.cursor = 'not-allowed'; return; }
      const f = live.current.first, ok = !!p && (!f || p.id === f || live.current.mates.includes(p.id));
      setHover(p && ok ? p.id : null); setNote(p && !ok ? 'This piece does not share a whole edge with the first one' : null);
      gl.domElement.style.cursor = p ? (ok ? 'pointer' : 'not-allowed') : '';
    },
    click: hit => {
      if (live.current.busy) return;
      const p = pieceOf(hit), f = live.current.first;
      if (!p) { setFirst(null); return; }
      if ('why' in p) { setNote(p.why); return; }
      if (!f || p.id === f || !live.current.mates.includes(p.id)) { setFirst(p.id === f ? null : p.id); setNote(null); return; }
      setBusy(true); setNote('Joining…');
      void applyUnion(f, p.id).catch(e => { console.warn('[YAGO][BÖLME] birleştirilemedi:', e); return 'Could not join these pieces'; })
        .then(err => { setBusy(false); setFirst(null); setHover(null); setNote(err ?? '✓ Joined — one row in the list'); });
    },
    context: () => false,
    key: e => {
      if (e.key !== 'Escape') return false;
      if (live.current.first) setFirst(null); else useAppStore.getState().setSplitTool(null);
      return true;
    },
  });
  // Seçili parça silindiyse / artık parça değilse seçim düşer.
  useEffect(() => { if (first && !vfs.some(f => f.id === first && f.split)) setFirst(null); }, [first, vfs]);
  useEffect(() => {
    useAppStore.getState().setSceneExStatus({
      label: 'Union', type: null, steps: ['First piece', 'Next piece'], step: first ? 1 : 0,
      text: first ? (mates.length ? 'Click the piece next to it' : 'No piece shares a whole edge with this one — click another piece') : 'Click one piece of a split panel',
      note, keys: [{ k: 'Click', t: first ? 'join' : 'choose' }, { k: 'Esc', t: first ? 'back' : 'exit' }],
    });
    invalidate();
  }, [first, mates, note, hover, invalidate]);
  const panelOf = (vfId: string) => shapes.find(s => s.type === 'panel' && s.parameters?.virtualFaceId === vfId);
  const ids = [...new Set([...(first ? [first, ...mates] : []), ...(hover ? [hover] : [])])];
  const bodyId = ids.length ? String(panelOf(ids[0])?.parameters?.parentShapeId ?? '') : '';
  if (!bodyId) return null;
  return (
    <BodyFrame bodyId={bodyId}>
      {ids.map(id => {
        const p = panelOf(id), main = id === first, hot = id === hover;
        return p ? <PanelOutline key={id} geo={outlineGeometry(p) ?? p.geometry} color={main || hot ? ORANGE : INK} width={main ? 3 : hot ? 2.6 : 1.6} /> : null;
      })}
    </BodyFrame>
  );
}

// ── Bükme ──
/* MODEL ve motor: store.PanelBend · PanelEngine › SONRADAN BÜKÜLEN DÜZ PANEL. ARAÇ (üç adım, aşağıda BendTool): önce panel seçilir; sonra o
   panelde imleç gezerken en yakın kenar büküm YÖNÜdür, büküm çizgisi o kenara dik, imleçle kayar (ortaya yaklaşınca ortaya oturur); tık çizgiyi
   tutar → imleç paneli ÇEKER (dış yüzün o noktadaki yeri): ölçü yazılır, ya da sahnede bir köşeye / kenar ortasına gelince oraya oturur; tık /
   Enter / sağ tık büker. Bükülmüş panelde her tutuş yeni bir REFERANS NOKTASIdır (büküm adımı). `Draw` paneli Sketch'te kenardan açar: çizilen
   tek sürekli çizgi panelin yeni hattıdır. `Flat` düzleştirir. */
interface BendAim {
  panelId: string; vfId: string; bodyId: string; geo: THREE.BufferGeometry; dir: Vec3; N: V; L: V; W: V;
  x0: number; x1: number; w0: number; w1: number; /** düz dış yüzün N'deki yeri · kalınlık */ h1: number; t: number;
  /** büküm noktası (L boyunca) · ortaya oturdu mu · ölçünün okunduğu uç · imlecin W'deki yeri */ pos: number; mid: boolean; from: 'lo' | 'hi'; wAt: number;
  had?: PanelBend;
  /** kayıtlı referans noktaları (büküm adımları) · imlecin oturduğu kayıtlı nokta (`base` sırası; yoksa yeni nokta) */ base: BendPoint[]; idx: number | null;
}
const aimLen = (a: BendAim): number => a.x1 - a.x0;
const aimDist = (a: BendAim): number => (a.from === 'lo' ? a.pos - a.x0 : a.x1 - a.pos);
const aimAt = (a: BendAim): Pick<BendPoint, 'from' | 'at'> => (a.mid ? { from: 'mid', at: 0 } : { from: a.from === 'lo' ? 'min' : 'max', at: round1(aimDist(a)) });
const aimWithDist = (a: BendAim, d: number, from = a.from): BendAim => ({ ...a, from, mid: false, pos: Math.min(a.x1 - 1, Math.max(a.x0 + 1, from === 'lo' ? a.x0 + d : a.x1 - d)) });
const aimPoint = (a: BendAim, x: number, y: number, w: number): Vec3 => t3(V3().addScaledVector(a.L, a.x0 + x).addScaledVector(a.N, a.h1 + y).addScaledVector(a.W, w));
const aimProbe = (a: BendAim): Probe => ({ panelId: a.panelId, vfId: a.vfId, bodyId: a.bodyId, geo: a.geo, kind: 'flat', L: a.L, W: a.W, T: a.N, r0: a.x0, r1: a.x1, pos: a.pos, from: a.from,
  cr: [a.w0, a.w1], tr: [a.h1 - a.t, a.h1], side: a.wAt - a.w0 <= a.w1 - a.wAt ? a.w0 : a.w1 });
/** Bükümün referans noktaları (adımları); eski tek noktalı kayıt (`at` + `pull`) tek nokta olarak. Çizimle bükülmüş panelde nokta yoktur. */
const bendPts = (b?: PanelBend): BendPoint[] => (!b || b.shapes?.length ? [] : b.pts ?? (b.pull !== undefined || b.at ? [{ from: b.at?.from ?? 'mid', at: b.at?.at ?? 0, pull: b.pull ?? 0 }] : []));
const ptX = (p: BendPoint, len: number): number => bendAtOf({ at: p }, len);
const _pathPts = new WeakMap<BendPath, Array<{ x: number; y: number }>>();
/** Kesit çizgisinin `u` yerindeki (panelin alt ucundan mm) dış yüz yüksekliği — düz panelden uzaklık. */
function pathYAt(path: BendPath | string | null | undefined, u: number): number {
  if (!path || typeof path === 'string') return 0;
  let pts = _pathPts.get(path);
  if (!pts) { pts = bendPolyline(path, 0, 4); _pathPts.set(path, pts); }
  if (pts.length < 2) return 0;
  let i = 1; while (i < pts.length - 1 && pts[i].x < u) i++;
  const a = pts[i - 1], b = pts[i], dx = b.x - a.x;
  return Math.abs(dx) < 1e-9 ? b.y : a.y + ((b.y - a.y) * (Math.min(b.x, Math.max(a.x, u)) - a.x)) / dx;
}
/** İmlecin panelde durduğu yer (gövde-yerel `h`) → büküm yönü ve büküm çizgisi. Bükülmüş panelde yön kayıtlıdır; imleç kayıtlı bir referans
 *  noktasının yakınındaysa ona oturur (`idx`: o adım değiştirilir), değilse yeni bir referans noktasıdır. */
function bendAimAt(t: Target, h: V): BendAim | { why: string } {
  if (t.vf.curved) return { why: 'This panel already follows a curved face' };
  const geo = flatOutlineGeometry(t.panel) ?? t.panel.geometry;
  if (!geo?.getAttribute('position')) return { why: 'This panel is still being built' };
  const M = panelStepMatrix(t.panel), had = t.vf.bend;
  let dir: Vec3;
  if (had) dir = had.dir;
  else {
    const fr = flatFrameOf(geo);
    if (!fr) return { why: 'This panel cannot be bent' };
    let best = Infinity, e = fr.D1;
    for (const [a, b] of fr.edges) { const d = segDist(h, a, b); if (d < best) { best = d; e = b.clone().sub(a).normalize(); } }
    // Yön panelin ADIMSIZ çerçevesinde saklanır, baskın bileşeni + (motor adımları kendisi uygular).
    const Lc = (Math.abs(e.dot(fr.D1)) >= Math.abs(e.dot(fr.D2)) ? fr.D1 : fr.D2).clone(), L0 = M ? Lc.transformDirection(M.clone().invert()) : Lc;
    const ax = [Math.abs(L0.x), Math.abs(L0.y), Math.abs(L0.z)], dom = ax.indexOf(Math.max(...ax));
    if (L0.getComponent(dom) < 0) L0.negate();
    dir = [clean(L0.x), clean(L0.y), clean(L0.z)];
  }
  const f = bendFrameOf(t.vf, dir, geo, M);
  if (!f || f.x1 - f.x0 < 20) return { why: 'This panel is too short to bend' };
  // Ölçüler düz ayak izinden (bükülmüş panelde de `geo` düzdür); kesit aralığı X0 … X1: bölünmüş bükülmüş parçada bölünmemiş panelin boyu.
  const h1 = f.h1, th = f.h1 - f.h0;
  f.x0 = f.X0; f.x1 = f.X1;
  const len = f.x1 - f.x0, mid0 = (f.x0 + f.x1) / 2, raw = Math.min(f.x1 - 1, Math.max(f.x0 + 1, h.dot(f.L)));
  const base = bendPts(had);
  let idx: number | null = null, near = Math.max(8, len * 0.02);
  for (let i = 0; i < base.length; i++) { const d = Math.abs(f.x0 + ptX(base[i], len) - raw); if (d < near) { near = d; idx = i; } }
  const on = idx !== null ? base[idx] : null;
  const mid = on ? on.from === 'mid' : Math.abs(raw - mid0) < Math.max(6, len * 0.03), from: 'lo' | 'hi' = on ? (on.from === 'max' ? 'hi' : 'lo') : raw <= mid0 ? 'lo' : 'hi';
  const a: BendAim = { panelId: t.panel.id, vfId: t.vf.id, bodyId: t.body.id, geo, dir, N: f.N, L: f.L, W: f.W, x0: f.x0, x1: f.x1, w0: f.w0, w1: f.w1, h1, t: th,
    pos: on ? f.x0 + ptX(on, len) : mid ? mid0 : raw, mid, from, wAt: Math.min(f.w1, Math.max(f.w0, h.dot(f.W))), had, base, idx };
  return on || mid ? a : aimWithDist(a, Math.max(1, Math.round(from === 'lo' ? raw - f.x0 : f.x1 - raw)), from);
}
/** Tutulan nokta `pull` kadar çekilince (null = o adım kalkar) panelin bükümü: öteki referans noktaları yerinde kalır. Hiçbir nokta düzden
 *  ayrılmıyorsa null (panel düz). */
function bendOf(a: BendAim, pull: number | null): PanelBend | null {
  const len = aimLen(a), u = a.pos - a.x0, rest = a.base.filter((_p, i) => i !== a.idx);
  const pts = pull === null ? rest : [...rest.filter(p => Math.abs(ptX(p, len) - u) >= 0.5), { ...aimAt(a), pull: round1(pull) }];
  pts.sort((p, q) => ptX(p, len) - ptX(q, len));
  return pts.some(p => Math.abs(p.pull) >= 0.05) ? { dir: a.dir, pts, ...(a.had?.of ? { of: a.had.of } : {}) } : null;
}
/** Bükülmüş panelin tel önizlemesi (gövde-yerel parça çiftleri): dış ve iç hat iki kenarda + aradaki çıtalar; `apex` = çekilen nokta. */
function bendWire(a: BendAim, path: BendPath): { lines: Vec3[]; edge: Vec3[] } {
  const outer = bendPolyline(path, 0, 10), inner = bendPolyline(path, a.t, 10), lines: Vec3[] = [], edge: Vec3[] = [];
  const run = (pts: Array<{ x: number; y: number }>, w: number, into: Vec3[]) => { for (let i = 0; i + 1 < pts.length; i++) into.push(aimPoint(a, pts[i].x, pts[i].y, w), aimPoint(a, pts[i + 1].x, pts[i + 1].y, w)); };
  for (const w of [a.w0, a.w1]) { run(outer, w, edge); run(inner, w, lines); }
  const rungs = Math.max(2, Math.min(14, Math.round(outer.length / 6)));
  for (let k = 0; k <= rungs; k++) {
    const i = Math.round((k * (outer.length - 1)) / rungs), p = outer[i], qn = inner[Math.min(inner.length - 1, i)];
    lines.push(aimPoint(a, p.x, p.y, a.w0), aimPoint(a, p.x, p.y, a.w1));
    for (const w of [a.w0, a.w1]) lines.push(aimPoint(a, p.x, p.y, w), aimPoint(a, qn.x, qn.y, w));
  }
  return { lines, edge };
}
/** Büker / büküm ölçüsünü değiştirir / düzleştirir (`bend` null). Panele `curved` da yazılır: komşuların bölgesi ilk üretimde doğru çözülsün. */
async function applyBend(a: Pick<BendAim, 'panelId' | 'vfId' | 'bodyId'>, bend: PanelBend | null): Promise<string | null> {
  const st = useAppStore.getState();
  const vf = st.virtualFaces.find(f => f.id === a.vfId);
  if (!shapeById(a.panelId, st.shapes) || !vf) return 'The panel changed — point at it again';
  // Bölünmüş bükülmüş panel (ortak kesit çizgisi, `bend.of`): büküm bütün parçalarında birlikte değişir / kalkar.
  const ids = new Set(vf.bend?.of && vf.split ? st.virtualFaces.filter(f => f.shapeId === vf.shapeId && f.split?.root === vf.split!.root && f.bend?.of).map(f => f.id) : [vf.id]);
  useAppStore.setState(s => ({
    virtualFaces: s.virtualFaces.map(f => (ids.has(f.id) ? { ...f, bend: bend ?? undefined } : f)),
    shapes: s.shapes.map(x => (x.type === 'panel' && ids.has(String(x.parameters?.virtualFaceId ?? '')) ? { ...x, parameters: { ...x.parameters, curved: bend ? true : undefined } } : x)),
  }));
  await requestRebuild(a.bodyId);
  await whenBodySettled(a.bodyId);
  return null;
}
/** Uniform ölçek (çizim, panelin boyu değiştiyse orantıyla açılır). */
function scaleShape2(s: Shape2, k: number): Shape2 {
  const p = (q: { x: number; y: number }) => ({ x: q.x * k, y: q.y * k });
  return s.t === 'line' ? { ...s, a: p(s.a), b: p(s.b) } : s.t === 'pline' ? { ...s, v: s.v.map(q => ({ ...q, ...p(q) })) }
    : s.t === 'ellipse' ? { ...s, c: p(s.c), mx: p(s.mx) } : { ...s, c: p(s.c), r: s.r * k };
}
/** Çizimi boyun ortasına göre aynalar (x → len − x): panel öbür kenarından görülürken çizim ekseni ters döner, kayıt hep alt uçtan ölçülür. */
function mirrorShape2(s: Shape2, len: number): Shape2 {
  const p = (q: { x: number; y: number }) => ({ x: len - q.x, y: q.y });
  if (s.t === 'line') return { ...s, a: p(s.a), b: p(s.b) };
  if (s.t === 'pline') return { ...s, v: s.v.map(q => ({ ...q, ...p(q), ...(q.b ? { b: -q.b } : {}) })) };
  if (s.t === 'arc') return { ...s, c: p(s.c), a0: Math.PI - s.a1, a1: Math.PI - s.a0 };
  if (s.t === 'ellipse') return { ...s, c: p(s.c), mx: { x: -s.mx.x, y: s.mx.y }, ...(s.a0 !== undefined && s.a1 !== undefined ? { a0: -s.a1, a1: -s.a0 } : {}) };
  return { ...s, c: p(s.c) };
}
/** 2. MOD — bükümü çizerek: panel Sketch'te kenardan (kesit) açılır — kameranın durduğu yandaki kenarından (`eye` = kamera, gövde-yerel).
 *  Araç kapanır (Sketch kendi fare olaylarını dinler). */
function beginBendDraw(a: BendAim, eye: V | null): string | null {
  const st = useAppStore.getState(), body = shapeById(a.bodyId, st.shapes), vf = st.virtualFaces.find(f => f.id === a.vfId);
  if (!body || !vf) return 'The panel changed — point at it again';
  const Mb = getShapeMatrix(body), len = aimLen(a), dirW = (v: V) => t3(v.clone().transformDirection(Mb));
  const had = a.had, path = had && !had.shapes?.length ? bendPath(had, len, a.t) : null;
  let shapes: Shape2[] = [{ t: 'line', a: { x: 0, y: 0 }, b: { x: len, y: 0 } }];
  if (had?.shapes?.length) shapes = had.shapes.map(s => scaleShape2(s, had.len && had.len > 1 ? len / had.len : 1));
  else if (path && typeof path !== 'string' && path.segs.length) {
    // noktalarla bükülmüş panel çizime tek çoklu çizgi olarak geçer: her yay bir köşe + bulge (ok ÷ yarım kiriş; saat yönünün tersi +)
    const v = path.segs.map(sg => {
      const ch = Math.hypot(sg.b.x - sg.a.x, sg.b.y - sg.a.y), r = sg.c ? Math.hypot(sg.a.x - sg.c.x, sg.a.y - sg.c.y) : 0, sag = sg.c ? r - Math.sqrt(Math.max(0, r * r - (ch * ch) / 4)) : 0;
      return { x: sg.a.x, y: sg.a.y, ...(sg.c && ch > 1e-6 && sag > 1e-9 ? { b: (sg.ccw ? 1 : -1) * (sag / (ch / 2)) } : {}) };
    });
    const e = path.segs[path.segs.length - 1].b;
    shapes = [{ t: 'pline', v: [...v, { x: e.x, y: e.y }] }];
  }
  const name = panelNameOf(vf), target = { panelId: a.panelId, vfId: a.vfId, bodyId: a.bodyId }, dir = a.dir, t = a.t, of = had?.of;
  // Bakış yanı: çizim düzleminin normali L × N = −W'dir (alt-W kenarından bakış). Kamera üst-W yanındaysa eksen ters çevrilir (u = −L, köşe
  // üst uçta) → panel görünen kenarından açılır; çizim açılırken / kaydedilirken aynalanır.
  const flip = !!eye && eye.dot(a.W) > (a.w0 + a.w1) / 2, wE = flip ? a.w1 : a.w0, conv = (list: Shape2[]) => (flip ? list.map(x => mirrorShape2(x, len)) : list);
  // AÇILIŞTAKİ ÇİZGİ yerinde bırakılıp yanına yenisi çizildiyse (kullanıcı eskisini silmeden uçtan uca yeni bir çizgi çizdi) eskisi sayılmaz:
  // çizim bütün olarak geçerli değilse açılıştaki şekiller çıkarılıp yeniden denenir.
  const norm = (x: unknown): string => JSON.stringify(x, (_k, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([p], [q]) => p.localeCompare(q))) : v));
  const start = new Set(conv(shapes).map(norm));
  const drawn = (list: Shape2[]): Shape2[] => {
    if (list.length < 2 || typeof bendPath({ dir, shapes: conv(list), len }, len, t) !== 'string') return list;
    const rest = list.filter(x => !start.has(norm(x)));
    return rest.length && rest.length < list.length ? rest : list;
  };
  useAppStore.getState().setSplitTool(null);
  const ok = editBendLine({
    panelId: a.panelId, name: `Bend · ${name}`, len, t,
    origin: t3(V3(...aimPoint(a, flip ? len : 0, 0, wE)).applyMatrix4(Mb)), u: dirW(flip ? a.L.clone().negate() : a.L), v: dirW(a.N), n: dirW(flip ? a.W : a.W.clone().negate()),
    center: V3(...aimPoint(a, len / 2, 0, wE)).applyMatrix4(Mb), shapes: conv(shapes),
    check: list => { const p = bendPath({ dir, shapes: conv(drawn(list)), len }, len, t); return typeof p === 'string' ? p : null; },
    apply: all => {
      const list = drawn(all);
      const flat = list.length === 1 && list[0].t === 'line' && Math.abs(list[0].a.y) < 0.05 && Math.abs(list[0].b.y) < 0.05;
      return applyBend(target, flat ? null : { dir, shapes: conv(list), len: round1(len), ...(of ? { of } : {}) });
    },
  });
  return ok ? null : 'Finish the drawing that is open first';
}

// ── BÜKÜM ADIMLARI — panelin adım
//    listesinde (Assembly › PanelSteps) her referans noktası bir satırdır: ölçüsü orada değişir, satır silinince o büküm kalkar. ──
function bendStepsOf(vf: VirtualFace | undefined | null): BendStep[] {
  const b = vf?.bend;
  if (!b) return [];
  if (b.shapes?.length) return [{ key: 'draw', at: '✎', pull: null, title: 'This panel follows a drawn line. Pencil: open the drawing. Bin: make the panel flat again.' }];
  return bendPts(b).map((p, i) => ({ key: String(i), at: p.from === 'mid' ? 'mid' : fmt(p.at), pull: p.pull,
    title: `Bend point ${p.from === 'mid' ? 'in the middle of the panel' : `${fmt(p.at)} mm from the ${p.from === 'min' ? 'near' : 'far'} end`}: ${fmt(p.pull)} mm away from the flat panel (plus = outward). Pencil: change the size. Bin: remove this bend.` }));
}
/** Seçili panelin çerçevesi, imleç olmadan (panelin ortasından). */
function bendAimOfPanel(panelId: string): BendAim | null {
  const t = bendTargetOf(panelId);
  if (!t || 'why' in t) return null;
  const geo = flatOutlineGeometry(t.panel) ?? t.panel.geometry;
  if (!geo?.getAttribute('position')) return null;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const a = bendAimAt(t, geo.boundingBox!.getCenter(V3()));
  return 'why' in a ? null : a;
}
/** Adımın ölçüsünü değiştirir (`pull` null = adımı siler; çizimle bükülmüş panelde silmek düzleştirir). Dönen metin = neden olmadı. */
async function setBendStep(panelId: string, key: string, pull: number | null): Promise<string | null> {
  const a = bendAimOfPanel(panelId);
  if (!a?.had) return 'The panel changed';
  let next: PanelBend | null = null;
  if (key !== 'draw') {
    const i = Number(key);
    if (!(i >= 0 && i < a.base.length)) return 'The panel changed';
    const pts = a.base.map((p, j) => (j === i ? (pull === null ? null : { ...p, pull: round1(pull) }) : p)).filter((p): p is BendPoint => !!p);
    next = pts.some(p => Math.abs(p.pull) >= 0.05) ? { dir: a.dir, pts, ...(a.had.of ? { of: a.had.of } : {}) } : null;
    if (next) { const p = bendPath(next, aimLen(a), a.t); if (typeof p === 'string') return p; }
  } else if (pull !== null) return null;
  try { return await applyBend(a, next); } catch (e) { console.warn('[YAGO][BÜKME] büküm adımı uygulanamadı:', panelId, e); return 'Could not bend this panel'; }
}
/** Adım listesinden: çizimle bükülmüş panelin çizimini açar. */
function openBendDrawing(panelId: string): string | null {
  const a = bendAimOfPanel(panelId);
  return a ? beginBendDraw(a, null) : 'The panel changed';
}
bendSteps.of = bendStepsOf; bendSteps.set = setBendStep; bendSteps.draw = openBendDrawing;   // Assembly › PanelSteps buradan çağırır (store.bendSteps)

const GREEN = '#16a34a';
const BEND_IN: React.CSSProperties = { ...EX_TEXT, width: '5.2ch', fontSize: 13, textAlign: 'right', border: 'none', borderBottom: `1.5px solid ${SCENE_EX.dyn.main}`, background: 'transparent', outline: 'none', padding: '0 1px', pointerEvents: 'auto' };
const BEND_BTN: React.CSSProperties = { ...TOOL_BTN, width: 'auto', padding: '0 7px', fontSize: 11.5, fontWeight: 600, fontFamily: UI_FONT };
const _snapPts = new WeakMap<THREE.BufferGeometry, V[]>();
/** Yakalanacak noktalar (nesne-yerel): keskin kenarların uçları ve ortaları. */
function snapPointsOf(geo: THREE.BufferGeometry): V[] {
  let pts = _snapPts.get(geo);
  if (!pts) {
    pts = [];
    const ep = safeEdgePoints(geo, 15) ?? [], seen = new Set<string>();
    const put = (x: number, y: number, z: number) => { const k = `${Math.round(x * 4)},${Math.round(y * 4)},${Math.round(z * 4)}`; if (!seen.has(k)) { seen.add(k); pts!.push(V3(x, y, z)); } };
    if (ep.length <= 6000) for (let i = 0; i + 1 < ep.length; i += 2) { const a = ep[i], b = ep[i + 1]; put(a[0], a[1], a[2]); put(b[0], b[1], b[2]); put((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); }
    _snapPts.set(geo, pts);
  }
  return pts;
}

/** Ölçü kutusu. Metni KENDİ durumunda tutar: sahnedeki Html ayrı bir React köküdür, araçtaki durum oraya gecikmeli döner — metin araçta dursaydı
 *  hızlı yazılan rakamlar kayboluyordu. `follow`: kutu yazılana dek dışarıdaki ölçüyü izler (imleç çekerken); ilk tuş hepsinin yerine yazılır. */
function BendField({ shown, follow, color, line, name, title, auto, onText, onEnter, onEsc }: {
  shown: string; follow: boolean; color: string; line: string; name: string; title: string; auto?: boolean; onText: (t: string) => void; /** kutudaki metinle (araç onu henüz öğrenmemiş olabilir) */ onEnter: (t: string) => void; onEsc: () => void;
}) {
  const [text, setText] = useState(shown), dirty = useRef(false);   // dirty: yazılmaya başlandı (araç bunu bir kare sonra öğrenir)
  useEffect(() => { if (follow && !dirty.current) setText(shown); }, [shown, follow]);
  return (
    <input autoFocus={auto} type="text" inputMode="decimal" spellCheck={false} value={text} title={title} style={{ ...BEND_IN, color, borderBottomColor: line }} {...{ [`data-bend-${name}`]: '' }}
      onFocus={e => e.currentTarget.select()} onChange={e => { dirty.current = true; setText(e.target.value); onText(e.target.value); }}
      onKeyDown={e => { e.stopPropagation(); if (follow && !dirty.current && e.key.length === 1) e.currentTarget.select(); if (e.key === 'Enter') onEnter(e.currentTarget.value); if (e.key === 'Escape') onEsc(); }} />
  );
}
type BendSel = { panelId: string; vfId: string; bodyId: string };
const bendSelOf = (t: Target): BendSel => ({ panelId: t.panel.id, vfId: t.vf.id, bodyId: t.body.id });
/* ARAÇ — ÜÇ ADIM:
     1) PANEL: imlecin altındaki panel çerçevelenir, tık onu seçer (Panel kipinde seçili panel varsa araç onunla açılır).
     2) YER: büküm çizgisi yalnız seçili panelin üstünde imleci izler (önünde başka panel olsa da); kayıtlı bir büküm noktasına yaklaşınca ona
        oturur. Tık o yeri tutar. Bükülmüş panelde yeni yer = yeni referans (panel öncekilerden de geçer), kayıtlı yer = o adımın ölçüsü.
     3) ÇEK: imleç / ölçü / sahnede bir nokta. Ölçü her zaman DÜZ panelden uzaklıktır. Bükünce araç panelde kalır: yeni bir yer seçilebilir. */
function BendTool() {
  const [sel, setSel] = useState<BendSel | null>(() => {
    const st = useAppStore.getState(), row = st.splitSeed, vfId = row?.startsWith('vf-') ? row.slice(3) : null;
    const p = vfId ? st.shapes.find(x => x.type === 'panel' && x.parameters?.virtualFaceId === vfId) : null, t = p ? bendTargetOf(p.id) : null;
    return t && !('why' in t) && !t.vf.curved ? bendSelOf(t) : null;
  });
  const [over, setOver] = useState<Target | null>(null), [hover, setHover] = useState<BendAim | null>(null);
  const [armed, setArmed] = useState<{ a: BendAim; pull: number; /** ölçü yazıldı: imleç artık çekmez */ typed: boolean; snap: Vec3 | null; n: number } | null>(null);
  const [note, setNote] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const gl = useThree(s => s.gl), invalidate = useThree(s => s.invalidate), scene = useThree(s => s.scene), camera = useThree(s => s.camera);
  const live = useRef({ sel, armed, busy }); live.current = { sel, armed, busy };
  const serial = useRef(0), snapList = useRef<{ n: number; pts: V[] } | null>(null), pick = useRef<BendAim | { why: string } | null>(null);
  const selPanel = useAppStore(s => (sel ? s.shapes.find(x => x.id === sel.panelId) : undefined)), selVf = useAppStore(s => (sel ? s.virtualFaces.find(f => f.id === sel.vfId) : undefined));
  useEffect(() => { if (sel && (!selPanel || !selVf)) { setSel(null); setHover(null); setArmed(null); } }, [sel, selPanel, selVf]);
  const pathOf = (a: BendAim, pull: number) => { const b = bendOf(a, pull); return b ? bendPath(b, aimLen(a), a.t) : null; };
  const run = async (a: BendAim, bend: PanelBend | null) => {
    if (live.current.busy) return;
    if (bend) { const p = bendPath(bend, aimLen(a), a.t); if (typeof p === 'string') { setNote(p); return; } if (!p) bend = null; }
    if (!bend && !a.had) { setNote('Pull the point out first — or type a size'); return; }
    setBusy(true); setNote(bend ? 'Bending…' : 'Straightening…');
    let err: string | null = null;
    try { err = await applyBend(a, bend); } catch (e) { console.warn('[YAGO][BÜKME] bükülemedi:', e); err = 'Could not bend this panel'; }
    setBusy(false); setArmed(null); setHover(null);
    setNote(err ?? (bend ? '✓ Bent — click another place on the panel to bend it there too' : '✓ Flat again'));
  };
  // Dokunmatikte imleç gezmez: çekme ölçüsü tıklanan yerden o anda okunur (`ray` tıktan hemen önce çalışır) ve bu tıkla uygulanır.
  const lastPull = useRef<{ n: number; pull: number } | null>(null);
  const apply = (typedPull?: number | null, typedAt?: number | null) => {
    const m = live.current.armed; if (!m) return;
    const lp = lastPull.current, pull = typedPull ?? (!m.typed && lp && lp.n === m.n ? lp.pull : m.pull);
    const a = typedAt != null && typedAt >= 1 && typedAt <= aimLen(m.a) - 1 ? aimWithDist(m.a, typedAt) : m.a;
    void run(a, bendOf(a, pull));
  };
  const eye = (bodyId: string): V | null => { const b = shapeById(bodyId); return b ? camera.position.clone().applyMatrix4(getShapeMatrix(b).invert()) : null; };
  usePanelPointer({
    target: bendTargetOf,
    ray: (rc, hits, camera, rect) => {
      const m = live.current.armed, s = live.current.sel;
      // 2. ADIM: seçili panelin üstündeki yer — önünde başka panel (kapak) olsa da seçili panelin kendi yüzeyinden okunur.
      pick.current = null;
      if (s && !m && !live.current.busy) {
        const t = bendTargetOf(s.panelId);
        if (t && !('why' in t)) for (const x of hits) {
          let id: string | null = null;
          for (let o: THREE.Object3D | null = x.object; o; o = o.parent) if (o.name?.startsWith('shape-')) { id = o.name.slice(6); break; }
          if (id !== s.panelId || !solidHit(x.object)) continue;
          pick.current = bendAimAt(t, x.point.clone().applyMatrix4(getShapeMatrix(t.body).invert()));
          break;
        }
      }
      if (!m || m.typed || live.current.busy) return;
      const a = m.a, body = shapeById(a.bodyId);
      if (!body) return;
      const inv = getShapeMatrix(body).invert(), px = (v: V) => { const q = v.clone().project(camera); return { x: (q.x + 1) * rect.width / 2, y: (1 - q.y) * rect.height / 2 }; };
      // 1) sahnede bir noktaya yakalanma: görünen katıların köşeleri / kenar ortaları, imlece 12 px içinde en yakını (liste tutuşta bir kez kurulur)
      if (snapList.current?.n !== m.n) {
        const pts: V[] = [];
        scene.traverse(o => {
          const geo = (o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined) : undefined;
          if (!geo?.getAttribute?.('position') || !solidHit(o) || !inFocus(o)) return;
          let id: string | null = null;
          for (let q: THREE.Object3D | null = o; q; q = q.parent) { if (!q.visible) return; if (!id && q.name?.startsWith('shape-')) id = q.name.slice(6); }
          if (!id || id === a.panelId) return;
          o.updateWorldMatrix(true, false);
          for (const q of snapPointsOf(geo)) pts.push(q.clone().applyMatrix4(o.matrixWorld));
        });
        // + referans küplerin köşeleri (küp sahnede tel olarak durur, katı sayılmaz)
        for (const sh of useAppStore.getState().shapes) {
          if (sh.type !== 'box' || !sh.geometry) continue;
          const Ms = getShapeMatrix(sh);
          for (const q of snapPointsOf(sh.geometry)) pts.push(q.clone().applyMatrix4(Ms));
        }
        snapList.current = { n: m.n, pts };
      }
      const at = px(rc.ray.origin.clone().add(rc.ray.direction));   // imlecin ekrandaki yeri
      let snap: V | null = null, best = 12;
      for (const w of snapList.current.pts) { const sp = px(w), d = Math.hypot(sp.x - at.x, sp.y - at.y); if (d < best) { best = d; snap = w; } }
      let pull: number | null = null;
      if (snap) {
        // dışarıdaki noktaya panelin DIŞ yüzü, içerideki noktaya İÇ yüzü değer
        const sd = snap.clone().applyMatrix4(inv).dot(a.N) - a.h1;
        pull = sd > 0 ? sd : sd < -a.t ? sd + a.t : 0;
      } else {
        // 2) serbest çekme: imleç ışınının, büküm noktasından geçen N doğrusuna en yakın yeri (tam mm; düz panelden ölçülür)
        const o = rc.ray.origin.clone().applyMatrix4(inv), d = rc.ray.direction.clone().transformDirection(inv), P0 = V3(...aimPoint(a, a.pos - a.x0, 0, a.wAt));
        const w = P0.clone().sub(o), b = a.N.dot(d), den = 1 - b * b;
        if (den > 1e-3) pull = Math.round((b * d.dot(w) - a.N.dot(w)) / den);
      }
      if (pull === null) return;
      const pl = round1(pull), sp = snap ? t3(snap.clone().applyMatrix4(inv)) : null;
      lastPull.current = { n: m.n, pull: pl };
      if (pl !== m.pull || !!sp !== !!m.snap) setArmed({ ...m, pull: pl, snap: sp });
    },
    hover: hit => {
      if (live.current.busy || live.current.armed) return;
      if (!live.current.sel) {
        // 1. ADIM: bükülecek panel
        const t = hit && 't' in hit ? hit.t : null, why = hit && 'why' in hit ? hit.why : t?.vf.curved ? 'This panel already follows a curved face' : null;
        setOver(why ? null : t); gl.domElement.style.cursor = why ? 'not-allowed' : t ? 'pointer' : '';
        if (why) setNote(why); else if (t) setNote(null);
        return;
      }
      const p = pick.current;
      if (p && 'why' in p) { setHover(null); setNote(p.why); gl.domElement.style.cursor = 'not-allowed'; return; }
      setHover(p); gl.domElement.style.cursor = p ? 'crosshair' : '';
      if (p) setNote(null);
    },
    click: hit => {
      if (live.current.busy) return;
      if (live.current.armed) { apply(); return; }
      const t = hit && 't' in hit ? hit.t : null, s = live.current.sel;
      if (!s) {
        if (hit && 'why' in hit) { setNote(hit.why); return; }
        if (t?.vf.curved) { setNote('This panel already follows a curved face'); return; }
        // Bükülmüş panelin üstüne yaslanan panel onun bombesini izler (PanelEngine.bentVfOf): ayrıca bükülürse tabanından ayrılır / içine girer.
        if (t && !t.vf.bend && bentVfOf(t.vf)?.bend) { setNote('This panel lies on a bent panel and follows it — bend that panel instead'); return; }
        if (t) { setSel(bendSelOf(t)); setOver(null); setHover(null); setNote(null); }
        return;
      }
      const p = pick.current;
      if (!p) {   // seçili panelin dışına tık: başka bir panele tıklandıysa o seçilir
        if (t && t.panel.id !== s.panelId && !t.vf.curved) { setSel(bendSelOf(t)); setHover(null); setNote(null); }
        return;
      }
      if ('why' in p) { setNote(p.why); return; }
      if (p.had?.shapes?.length) { setNote('This panel follows a drawn line — Draw changes it, Flat makes it flat again'); return; }
      const on = p.idx !== null ? p.base[p.idx] : null;
      setArmed({ a: p, pull: on ? on.pull : round1(pathYAt(p.had ? bendPath(p.had, aimLen(p), p.t) : null, p.pos - p.x0)), typed: !!on, snap: null, n: ++serial.current });
      setHover(null); setNote(null);
    },
    context: () => { if (live.current.armed) apply(); return !!live.current.armed; },
    key: e => {
      if (e.key === 'Escape') {
        if (live.current.armed) setArmed(null);
        else if (live.current.sel) { setSel(null); setHover(null); setNote(null); }
        else useAppStore.getState().setSplitTool(null);
        return true;
      }
      if (e.key === 'Enter' && live.current.armed) { apply(); return true; }
      return false;
    },
  });
  // Tutulan panel yeniden üretildiyse (başka bir işlem) bırakılır.
  useEffect(() => useAppStore.subscribe(s => {
    const m = live.current.armed; if (!m || live.current.busy) return;
    const p = s.shapes.find(x => x.id === m.a.panelId);
    if (!p || (flatOutlineGeometry(p) !== m.a.geo && p.geometry !== m.a.geo)) setArmed(null);
  }), []);
  // Seçili panel bükülmüşse imleç üstünde değilken de çerçevesi (referans noktaları görünsün).
  const idle = useMemo(() => (sel && selPanel && selVf?.bend ? bendAimOfPanel(sel.panelId) : null), [sel, selPanel, selVf]);
  const shown = armed?.a ?? hover ?? idle, aimed = armed?.a ?? hover;
  const pv = useMemo(() => (hover && !armed && !hover.had ? previewOf(aimProbe(hover)) : null), [hover, armed]);
  const path = useMemo(() => (armed ? pathOf(armed.a, armed.pull) : shown?.had ? bendPath(shown.had, aimLen(shown), shown.t) : null), [armed, shown]);
  const wire = useMemo(() => (shown && path && typeof path !== 'string' ? bendWire(shown, path) : null), [shown, path]);
  const bad = typeof path === 'string' ? path : null, drawn = !!selVf?.bend?.shapes?.length, bent = !!selVf?.bend;
  // Kayıtlı referans noktaları: bükülmüş yüzeyde panelin eni boyunca ince çizgi (tutulan nokta ayrı, kalın çizilir).
  const marks = useMemo(() => {
    if (!shown) return [] as Vec3[];
    const len = aimLen(shown), out: Vec3[] = [];
    shown.base.forEach((p, i) => { if (armed && i === armed.a.idx) return; const x = ptX(p, len), y = pathYAt(path, x); out.push(aimPoint(shown, x, y, shown.w0), aimPoint(shown, x, y, shown.w1)); });
    return out;
  }, [shown, armed, path]);
  useEffect(() => {
    const r = path && typeof path !== 'string' && path.r ? ` · R ${Math.round(path.r)}` : '', un = path && typeof path !== 'string' ? ` · unrolled ${fmt(path.arc)}` : '';
    useAppStore.getState().setSceneExStatus({
      label: 'Bend', type: null, steps: ['Panel', 'Place', 'Pull'], step: armed ? 2 : sel ? 1 : 0,
      text: armed ? 'Move the pointer to pull the panel, type the size, or click a corner in the scene — then click to bend'
        : !sel ? 'Click the panel you want to bend'
          : drawn ? 'This panel follows a drawn line — Draw changes it, Flat makes it flat again'
            : bent ? 'Click a place on the panel to bend it there too — or click a bend line to change its size'
              : 'Point at the panel near the edge it should bend along, then click the place to bend',
      note: note ?? bad ?? (armed ? `${armed.snap ? 'On the point · ' : ''}${fmt(armed.pull)} mm from flat${r}${un}`
        : hover ? (hover.idx !== null ? `Bend point · ${fmt(hover.base[hover.idx].pull)} mm — click to change` : hover.mid ? 'Middle' : `${fmt(aimDist(hover))} mm from the end`)
          : sel && bent && !drawn ? `${shown?.base.length ?? 0} bend point${(shown?.base.length ?? 0) === 1 ? '' : 's'}${un}` : null),
      keys: armed ? [{ k: 'Click', t: 'bend' }, { k: 'Enter', t: 'bend' }, { k: 'Esc', t: 'back' }]
        : sel ? [{ k: 'Click', t: 'hold the place' }, { k: 'Esc', t: 'another panel' }] : [{ k: 'Click', t: 'choose the panel' }, { k: 'Esc', t: 'exit' }],
    });
    invalidate();
  }, [sel, hover, shown, armed, note, bad, path, drawn, bent, invalidate]);
  // 1. ADIM: imlecin altındaki panel çerçevelenir.
  if (!sel) return over ? <BodyFrame bodyId={over.body.id}><PanelOutline geo={over.panel.geometry} color={ORANGE} width={2.2} /></BodyFrame> : null;
  if (!selPanel) return null;
  const a = shown, num = (t: string): number | null => numOf(t);
  const u = aimed ? aimed.pos - aimed.x0 : 0, yNow = armed ? armed.pull : aimed ? pathYAt(path, u) : 0;
  const tip = aimed ? aimPoint(aimed, u, yNow, aimed.wAt) : null, root = aimed ? aimPoint(aimed, u, 0, aimed.wAt) : null;
  const cross = aimed && !pv ? [aimPoint(aimed, u, yNow, aimed.w0), aimPoint(aimed, u, yNow, aimed.w1)] : null;
  // Seçili panelin üst ortası (gövde-yerel): Draw / Flat düğmeleri oraya asılır.
  const box = (() => { const g = selPanel.geometry as THREE.BufferGeometry | undefined; if (!g?.getAttribute?.('position')) return null; if (!g.boundingBox) g.computeBoundingBox(); return g.boundingBox; })();
  const barAt: Vec3 | null = box ? [(box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2] : null;
  const onExisting = armed && armed.a.idx !== null;
  return (
    <BodyFrame bodyId={sel.bodyId}>
      {a ? <PanelOutline geo={a.geo} color={wire ? INK : ORANGE} width={wire ? 1 : 1.6} /> : <PanelOutline geo={selPanel.geometry} color={ORANGE} width={1.6} />}
      {wire && <EdgeLines points={wire.lines} color={ORANGE} width={1.2} order={1013} />}
      {wire && <EdgeLines points={wire.edge} color={ORANGE} width={3} order={1014} />}
      {marks.length > 0 && <EdgeLines points={marks} color={INK} width={2} order={1015} />}
      {pv && <EdgeLines points={pv.b} color={INK} width={1.4} order={1013} />}
      {pv && <EdgeLines points={pv.a} color={ORANGE} width={3.2} order={1014} />}
      {pv && <EdgeLines points={pv.cut} color={ORANGE} width={2} order={1015} />}
      {cross && <EdgeLines points={cross} color={hover && hover.idx !== null ? GREEN : ORANGE} width={armed ? 2.4 : 2.8} order={1016} />}
      {armed && root && tip && Math.abs(yNow) > 0.5 && <EdgeLines points={[root, tip]} color={armed.snap ? GREEN : ORANGE} width={2} order={1016} />}
      {armed?.snap && <Html position={armed.snap} center zIndexRange={[60, 90]} style={{ pointerEvents: 'none' }}><div style={{ width: 11, height: 11, border: `2px solid ${GREEN}`, background: 'rgba(255,255,255,0.7)' }} data-bend-snap /></Html>}
      {pv && hover && <Html position={pv.atA} center zIndexRange={[60, 90]} style={{ pointerEvents: 'none' }}><span style={{ ...LABEL, color: ORANGE }}>{hover.mid ? 'middle' : fmt(pv.lenA)}</span></Html>}
      {pv && hover && !hover.mid && <Html position={pv.atB} center zIndexRange={[60, 90]} style={{ pointerEvents: 'none' }}><span style={{ ...LABEL, color: '#6b645c' }}>{fmt(pv.lenB)}</span></Html>}
      {!armed && hover && cross && tip && <Html position={tip} center zIndexRange={[60, 90]} style={{ pointerEvents: 'none', transform: 'translate(0, -16px)' }}>
        <span style={{ ...LABEL, color: hover.idx !== null ? GREEN : ORANGE }} data-bend-place>{hover.idx !== null ? `${fmt(hover.base[hover.idx].pull)} mm` : hover.mid ? 'middle' : fmt(aimDist(hover))}</span></Html>}
      {!armed && bent && barAt && (
        <Html position={barAt} center zIndexRange={[60, 90]} style={{ pointerEvents: 'none', transform: 'translate(0, -26px)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, opacity: busy ? 0.5 : 1, whiteSpace: 'nowrap' }} data-bend-bar onPointerDown={e => e.stopPropagation()} onContextMenu={e => e.preventDefault()}>
            <button type="button" style={BEND_BTN} title="Draw the bend with Sketch — the panel opens from its edge" data-bend-draw onClick={() => { if (busy) return; const b = bendAimOfPanel(sel.panelId), err = b ? beginBendDraw(b, eye(sel.bodyId)) : 'The panel changed'; if (err) setNote(err); }}>✎ Draw</button>
            <button type="button" style={BEND_BTN} title="Make this panel flat again" data-bend-flat onClick={() => { const b = bendAimOfPanel(sel.panelId); if (b && !busy) void run(b, null); }}>Flat</button>
          </div>
        </Html>
      )}
      {armed && tip && (
        <Html key={armed.n} position={tip} center zIndexRange={[60, 90]} style={{ pointerEvents: 'none', transform: 'translate(0, -30px)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, opacity: busy ? 0.5 : 1, whiteSpace: 'nowrap' }} data-bend-entry onPointerDown={e => e.stopPropagation()} onContextMenu={e => e.preventDefault()}>
            <span style={{ ...LABEL, color: '#6b645c', fontSize: 11 }}>at</span>
            <BendField shown={armed.a.mid ? fmt(aimLen(armed.a) / 2) : fmt(aimDist(armed.a))} follow={false} color="#57534e" line="#a8a29e" name="at" title="Place of the bend point from the end of the panel (mm)"
              onText={tx => { const v = num(tx); if (v !== null && v >= 1 && v <= aimLen(armed.a) - 1) setArmed(m => (m ? { ...m, a: aimWithDist(m.a, v) } : m)); }} onEnter={tx => apply(undefined, num(tx))} onEsc={() => setArmed(null)} />
            <span style={{ ...LABEL, color: ORANGE, fontSize: 11 }}>pull</span>
            <BendField auto shown={fmt(armed.pull)} follow={!armed.typed} color={bad ? '#dc2626' : SCENE_EX.dyn.main} line={SCENE_EX.dyn.main} name="pull"
              title="How far this point is from the flat panel (mm) — plus is outward, minus is into the cabinet. Enter bends, Esc lets go"
              onText={tx => { const v = num(tx); setArmed(m => (m ? { ...m, typed: true, snap: null, pull: v ?? m.pull } : m)); }} onEnter={tx => apply(num(tx))} onEsc={() => setArmed(null)} />
            <span style={{ ...LABEL, color: '#6b645c', fontSize: 11 }}>mm</span>
            <button type="button" style={{ ...TOOL_BTN, color: '#fffdf9', background: ORANGE, borderColor: ORANGE }} title="Bend" data-bend-ok onClick={() => { if (!busy) apply(); }}>✓</button>
            <button type="button" style={TOOL_BTN} title="Let the place go" data-bend-cancel onClick={() => setArmed(null)}>✕</button>
            {onExisting && <button type="button" style={BEND_BTN} title="Remove this bend point — the panel keeps its other bends" data-bend-remove onClick={() => { if (!busy) void run(armed.a, bendOf(armed.a, null)); }}>Remove</button>}
            {!bent && <button type="button" style={BEND_BTN} title="Draw the bend with Sketch — the panel opens from its edge" data-bend-draw onClick={() => { if (busy) return; const err = beginBendDraw(armed.a, eye(armed.a.bodyId)); if (err) setNote(err); }}>✎ Draw</button>}
          </div>
        </Html>
      )}
    </BodyFrame>
  );
}

/** Sahne katmanı (CadApp, tuvalin içinde): araç kapalıyken hiçbir şey çizmez, dinlemez. */
export function PanelSplitLayer(): React.ReactElement | null {
  const tool = useAppStore(s => s.splitTool);
  return tool === 'split' ? <SplitTool /> : tool === 'union' ? <UnionTool /> : tool === 'bend' ? <BendTool /> : null;
}

// ═════════════════════════════════════════════════ KÖŞE DÜĞMELERİ (Assembly rayı › Join; Edit › Assembly açıkken sahnede) ═════════════════════════════════════════════════
/* İki panelin buluştuğu her köşede bir düğme: üstünde köşenin resmi (turuncu = geçen parça). Tık → öteki parça geçer; sırayı ve uçları
   PanelGroupService › KÖŞE DEĞİŞTİRME hesaplar. Yazı yok: köşe düğmede, sahnede (yeni geçen panel yanıp söner, köşeye doğru uzar) ve parça
   listesinde (yer değiştiren satırlar kayar, ok ve turuncu çerçeveyle işaretlenir) görünür. */
const CORNER_BTN: React.CSSProperties = {
  position: 'relative', width: 42, height: 42, padding: 0, borderRadius: 12, borderWidth: 1.5, borderStyle: 'solid', borderColor: '#e9c9a6', background: '#fffdf9', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
  boxShadow: '0 2px 8px -2px rgba(40,30,20,0.45)', transition: 'transform 140ms ease, border-color 140ms ease, background 140ms ease, opacity 200ms ease',
};
type P2D = { x: number; y: number };
/** Köşenin resmi: dolaba önden bakılan yönde iki parça; geçen turuncu ve boydan boya. Durum değişince parçalar yerine kayar. */
function CornerGlyph({ pass, butt }: { pass: P2D; butt: P2D }) {
  const S = 28, T = 9, right = pass.x + butt.x > 0, top = pass.y + butt.y > 0, flat = Math.abs(pass.x) > 0.5, move = { transition: 'all 320ms cubic-bezier(.3,.8,.3,1)' };
  const tone = (on: boolean) => ({ fill: on ? '#f97316' : '#eee6d9', stroke: on ? '#9a3412' : '#8d8171', strokeWidth: 1.2 });
  const c = (S - T) / 2, ax = right ? c : T + c, ay = top ? T + c : c;
  return (
    <svg viewBox="-1 -1 30 30" width={32} height={32} aria-hidden>
      <rect style={move} x={flat || right ? 0 : T} y={top ? 0 : S - T} width={flat ? S : S - T} height={T} rx={1} {...tone(flat)} />
      <rect style={move} x={right ? S - T : 0} y={flat && top ? T : 0} width={T} height={flat ? S - T : S} rx={1} {...tone(!flat)} />
      {/* boş köşede "yer değiştir" okları */}
      <g transform={`translate(${ax} ${ay})`} fill="none" stroke="#44403c" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
        <path d="M-5.6 -1.2A5.8 5.8 0 0 1 5 -3M5.4 -6.2V-2.7H1.9" /><path d="M5.6 1.2A5.8 5.8 0 0 1 -5 3M-5.4 6.2V2.7H-1.9" />
      </g>
    </svg>
  );
}
/** Değişen köşe sahnede: geçen panel turuncu, dayanan kahverengi yanıp söner; geçen parçanın ucu köşeye doğru dolar. */
function CornerFlash({ joint, geos, onEnd }: { joint: CornerJoint; geos: Array<{ geo: THREE.BufferGeometry; pass: boolean }>; onEnd: () => void }) {
  const invalidate = useThree(s => s.invalidate), t0 = useRef(performance.now()), block = useRef<THREE.Mesh>(null), mats = useRef<THREE.MeshBasicMaterial[]>([]);
  const { min, max } = joint.box, k = joint.passDir.findIndex(v => Math.abs(v) > 0.5);
  useFrame(() => {
    const t = (performance.now() - t0.current) / 1700;
    if (t >= 1) { onEnd(); return; }
    const grow = Math.max(0.02, 1 - (1 - Math.min(1, t * 3.4)) ** 3), size = [0, 1, 2].map(i => max[i] - min[i]), c = [0, 1, 2].map(i => (min[i] + max[i]) / 2);
    c[k] -= joint.passDir[k] * size[k] * (1 - grow) / 2; size[k] *= grow;
    block.current?.position.set(c[0], c[1], c[2]); block.current?.scale.set(size[0], size[1], size[2]);
    const fade = Math.min(1, (1 - t) * 2.2);
    mats.current.forEach((m, i) => { if (m) m.opacity = fade * (i === geos.length ? 0.95 : (geos[i].pass ? 0.5 : 0.3) * (0.65 + 0.35 * Math.cos(t * Math.PI * 6))); });
    invalidate();
  });
  const mat = (i: number, color: string, depthTest: boolean) => <meshBasicMaterial ref={m => { if (m) mats.current[i] = m; }} color={color} transparent opacity={0} depthTest={depthTest} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-3} />;
  return <>
    {geos.map((g, i) => <mesh key={i} geometry={g.geo} raycast={() => null} renderOrder={1010}>{mat(i, g.pass ? ORANGE : '#78716c', true)}</mesh>)}
    <mesh ref={block} raycast={() => null} renderOrder={1011}><boxGeometry />{mat(geos.length, ORANGE, false)}</mesh>
  </>;
}
type RowSpot = { el: HTMLElement; top: number };
/** Parça listesindeki satırların yerleri (kaydırmadan bağımsız). */
function rowSpots(): Map<string, RowSpot> {
  const out = new Map<string, RowSpot>();
  for (const el of document.querySelectorAll<HTMLElement>('[data-row-card]')) {
    let y = el.getBoundingClientRect().top;
    for (let p = el.parentElement; p; p = p.parentElement) y += p.scrollTop;
    out.set(el.dataset.rowCard!, { el, top: y });
  }
  return out;
}
/** Satırlar eski yerlerinden yeni yerlerine kayar; köşenin iki paneli çerçeve + yön okuyla işaretlenir. */
function slideRows(was: Map<string, RowSpot>, pass: string[], butt: string[]): void {
  const now = rowSpots(), first = now.get(pass[0]) ?? now.get(butt[0]);
  first?.el.scrollIntoView({ block: 'nearest' });
  for (const [key, { el, top }] of now) {
    const old = was.get(key), dy = old ? old.top - top : 0, mine = pass.includes(key) || butt.includes(key);
    if (Math.abs(dy) > 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 750, easing: 'cubic-bezier(.3,.9,.3,1)' });
    if (!mine) continue;
    const over = pass.includes(key), tone = over ? '#ea580c' : '#8d8171', mark = document.createElement('div');
    mark.setAttribute('aria-hidden', 'true'); mark.dataset.rowSwapped = over ? 'pass' : 'butt';
    mark.style.cssText = `position:absolute;inset:0;border-radius:inherit;border:2px solid ${tone};background:${over ? 'rgba(249,115,22,.16)' : 'rgba(141,129,113,.12)'};pointer-events:none;z-index:3;display:flex;align-items:center;padding-left:39px`;
    if (Math.abs(dy) > 1) mark.innerHTML = `<span style="width:22px;height:22px;border-radius:11px;background:${tone};color:#fff;font:700 14px/22px ${UI_FONT};text-align:center">${dy > 0 ? '↑' : '↓'}</span>`;
    el.append(mark);
    mark.animate([{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 0.45, offset: 0.25 }, { opacity: 1, offset: 0.42 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 4200, fill: 'both' }).onfinish = () => mark.remove();
  }
}
const nextFrames = () => new Promise<void>(r => { const t = setTimeout(r, 200); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); r(); })); });

/** Köşe düğmeleri katmanı (CadApp, tuvalin içinde). Panel / raf / dikme satırı açıksa yalnız onun köşeleri; başka bir kart ya da araç açıksa hiçbiri. */
export function CornerSwapLayer(): React.ReactElement | null {
  const s = useStoreFields('selectedShapeId', 'shapes', 'virtualFaces', 'selectedPanelRow', 'selectedPanelGroupId', 'selectedDoorGroupId', 'selectedBackGroupId', 'splitTool', 'joinMode', 'engineBusy');
  const open = useSidebarNav(n => n.visible && n.tab === 'assembly'), busy = useSceneBusy();
  const [turn, setTurn] = useState<CornerJoint | null>(null), [fail, setFail] = useState<string | null>(null), [flash, setFlash] = useState<{ joint: CornerJoint; n: number } | null>(null), [hot, setHot] = useState<string | null>(null);
  const body = shapeById(s.selectedShapeId, s.shapes), id = body && body.type !== 'panel' ? body.id : null, row = s.selectedPanelRow === null ? null : rowVfId(s.selectedPanelRow);
  const on = s.joinMode && !!id && open && !busy && !s.splitTool && !s.selectedDoorGroupId && !s.selectedBackGroupId && (s.selectedPanelRow === null || !!row);
  const shown = useRef<CornerJoint[]>([]);
  const joints = useMemo(() => {
    if (!on) return [];
    if (turn) return shown.current;   // değişirken ara geçişler gösterilmez
    const ofGroup = s.selectedPanelGroupId ? new Set(s.virtualFaces.filter(f => f.groupId === s.selectedPanelGroupId).map(f => f.id)) : null;
    return (shown.current = cornerJointsOf(id, s).filter(j => { const ids = [...j.pass, ...j.butt]; return row ? ids.includes(row) : !ofGroup || ids.some(x => ofGroup.has(x)); }));
  }, [on, id, turn, row, s.shapes, s.virtualFaces, s.selectedPanelGroupId]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!hot) return;
    const say = useAppStore.getState().setSceneExStatus;
    say({ label: 'Corner', type: null, steps: ['Click the picture'], step: 0, text: 'Click — the orange panel passes at this corner, the other one ends at it', keys: [], calm: true });
    return () => say(null);
  }, [hot]);
  useEffect(() => { if (fail === null) return; const t = setTimeout(() => setFail(null), 2600); return () => clearTimeout(t); }, [fail]);
  if (!on && !flash) return null;
  if (!id) return null;
  const facing = bodyFrontAxis(body).facing, fa = 'xyz'.indexOf(facing[0]), fs = facing[1] === '-' ? -1 : 1;
  const F = V3().setComponent(fa, fs), R = V3(0, 1, 0).cross(F);
  /** Resmin düzlemi: birleşim derinlik boyuncaysa önden, dikeyse üstten (arka yukarıda), enineyse sağdan bakılır. */
  const flatten = (d: Vec3, along: number): P2D => { const v = V3(...d); return along === fa ? { x: v.dot(R), y: v.y } : along === 1 ? { x: v.dot(R), y: -v.dot(F) } : { x: -v.dot(F), y: v.y }; };
  const panelsOf = (ids: string[], pass: boolean) => ids.flatMap(v => { const geo = outlineGeometry(panelOfVf(v, s.shapes)); return geo ? [{ geo, pass }] : []; });
  const rowKey = (v: string) => { const g = s.virtualFaces.find(f => f.id === v)?.groupId; return g ? `grp-${g}` : v; };
  const swap = async (j: CornerJoint) => {
    if (turn || s.engineBusy) return;
    setTurn(j); setFail(null); setHot(null);
    const was = rowSpots(), pass = j.butt.map(rowKey), butt = j.pass.map(rowKey);
    let ok = false;
    try { ok = await swapCornerJoint(id, j, async () => { await nextFrames(); slideRows(was, pass, butt); }); } catch (e) { console.error('[YAGO][KÖŞE] değiştirilemedi:', e); }
    if (ok) setFlash({ joint: { ...j, pass: j.butt, butt: j.pass, passDir: j.buttDir, buttDir: j.passDir }, n: Date.now() }); else setFail(j.key);
    setTurn(null);
  };
  const hotJoint = !turn && joints.find(j => j.key === hot);
  return (
    <BodyFrame bodyId={id}>
      {flash && <CornerFlash key={flash.n} joint={flash.joint} geos={[...panelsOf(flash.joint.pass, true), ...panelsOf(flash.joint.butt, false)]} onEnd={() => setFlash(null)} />}
      {/* üzerine gelince: hangi iki panel (turuncu = tıklanınca geçecek olan) */}
      {hotJoint && [...panelsOf(hotJoint.pass, false), ...panelsOf(hotJoint.butt, true)].map((g, i) => <PanelOutline key={i} geo={g.geo} color={g.pass ? ORANGE : '#8d8171'} width={g.pass ? 2.4 : 1.6} />)}
      {joints.map(j => {
        const along = [0, 1, 2].find(k => !j.passDir[k] && !j.buttDir[k])!, turning = turn?.key === j.key;
        const at = [0, 1, 2].map(k => (k === along && k === fa ? (fs > 0 ? j.box.max[k] : j.box.min[k]) : (j.box.min[k] + j.box.max[k]) / 2)) as Vec3;
        const a = flatten(j.passDir, along), b = flatten(j.buttDir, along), out = { x: a.x + b.x, y: a.y + b.y };
        return (
          <Html key={j.key} position={at} center zIndexRange={[24, 20]}>
            <div style={{ transform: `translate(${out.x * 25}px, ${-out.y * 25}px)` }}>
              <button type="button" data-corner-swap={j.key} aria-label="Change which panel passes at this corner" title={turn ? undefined : 'Click — the other panel passes'} disabled={!!turn}
                onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); void swap(j); }} onPointerEnter={e => { if (e.pointerType !== 'touch') setHot(j.key); }} onPointerLeave={() => setHot(null)}
                style={{ ...CORNER_BTN, ...(turning || hot === j.key ? { transform: 'scale(1.12)', borderColor: ORANGE, background: '#fff4ec' } : {}), ...(fail === j.key ? { borderColor: '#dc2626' } : {}), opacity: turn && !turning ? 0.45 : 1 }}>
                <CornerGlyph pass={turning ? b : a} butt={turning ? a : b} />
              </button>
              {fail === j.key && <div style={{ ...LABEL, position: 'absolute', top: 46, left: '50%', transform: 'translateX(-50%)', whiteSpace: 'nowrap', color: '#b91c1c', background: '#fffdf9', borderRadius: 6, padding: '3px 7px', fontSize: 11.5 }}>This corner stays as it is</div>}
            </div>
          </Html>
        );
      })}
    </BodyFrame>
  );
}
