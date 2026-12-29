/* KAPAK FORMLARI — ARAYÜZ (motor + kütüphane: DoorForms.ts).
   KATALOG   Sol yuvanın "Door forms" sekmesi: üstte başlıklar (kategori), altında küçük resimli kutucuklar, en altta NEREYE (tıklanan · modül · alt ·
             üst · hepsi). Çift tık formu o kapsama koyar; "tıklanan"da form ele alınır, sahnede tıklanan kapağa yerleşir (FormPaintLayer).
   ATÖLYE    New / Edit ana sahneyi atölyeye çevirir (Goker, 28 Ara 2026: "soldaki menübarda bir sahne değil ana sahneyi kullanalım … edit veya yeni
             dediğimde sahne değişsin"): kullanıcının sahnesi depoda aynen durur, yalnız çizilmez (Scene); atölye kendi katmanını çizer (FormShopLayer).
             Çizim, Sketch'in araçlarıyla ÇERÇEVELİ düzlemde yapılır (Draft.DraftPlane.frame): noktalar temsili panelin kenarlarına / formüle bağlanır,
             kenarlara ölçü / parametre verilir → form her kapak ölçüsünde yeniden çözülür. Çizilen her şey ANINDA panelde görünür (canlı eşitleme);
             ayrıca "uygula" yoktur. Bir çizime birden çok kesim bağlanır; her kesim çizimin istediği çizgilerinde gider (JobList). Bıçak kesiti de aynı yolla, kendi kutusunda çizilir; yanında dönmüş hali durur.
   Yazı az, resim çok (Goker: "en cahil ve ekrandan bir şey okumayı sevmeyen birisi için"): her seçenek bir resimdir, sonucu sahne gösterir. */
import * as THREE from 'three';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { Line } from '@react-three/drei/core/Line';
import { Check, ChevronDown, ChevronUp, Copy, MousePointerClick, Pause, Pencil, Play, Plus, Repeat2, SkipBack, Trash2, X } from 'lucide-react';
import { type SketchFeature, CHROME_H, FRM_W, PANEL_SLIDE, ViewMode, inFocus, kickFrames, playPanelEntrance, sceneSwap, slowDevice, useAppStore, useChrome, useLeftInset } from './store';
import { type Entity, type Shape2, GROUND_PLANE, activatePlane, cancelCommand, closestOn, evalExpr, loadEntities, prefsOf, setFrmOpen, setPanelOpen, setPlaneFrame, stripEnt, takeEntities, tessellate, useDraft } from './Draft';
import { genId, placeSketchShapes } from './Geometry';
import { type CamPose, type TipFn, DockBar, PANEL_CSS, Section, exitFace, guidePayload, loadGuides, putVarOnEdge, setFramePanel, sketchCamera, sketchPayload } from './DraftView';
import { occludes, solidHit } from './MaterialService';
import {
  type CutterLut, type DoorForm, type Field, type FormCutter, type FormEdit, type FormMode, type FormOp, type FormParam, type FormScope, type FormSolve,
  FORM_LINE, FORM_MODES, FORM_MODE_LABEL, FORM_MODE_SUB, FORM_SCOPES, FORM_SCOPE_LABEL, FORM_SCOPE_SUB,
  addToDrawing, advanceField, applyForm, buildForm, cellOf, cutterLut, cutterVars, deleteCutter, deleteForm, drawOwner, duplicateForm, fieldMesh, formCats, formShopHooks, formTargetOfShape, formTargets, formThumb,
  formUseCount, formVars, formsUsingCutter, meshGeometry, moveOp, newCutter, newField, newForm, newOp, opSketch, putForm, removeOp, sameDrawing, saveCutter, saveForm, setFormPaint, sketchLineIds, solveForm, surfaceRadius, useForms,
} from './DoorForms';

const UI_FONT = "'Inter','SF Pro Text',system-ui,sans-serif";
const fget = useForms.getState, fset = useForms.setState;
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const fmt = (n: number) => String(Math.round(n * 100) / 100);

// ═════════════════════════════════════════ 1. ATÖLYE DURUMU ═════════════════════════════════════════
const patchEdit = (p: Partial<FormEdit>) => fset(s => (s.edit ? { edit: { ...s.edit, ...p } } : s));
const patchForm = (p: Partial<DoorForm>) => fset(s => (s.edit ? { edit: { ...s.edit, form: { ...s.edit.form, ...p }, dirty: true } } : s));
const patchOp = (id: string, p: Partial<FormOp>) => { const e = fget().edit; if (e) patchForm({ ops: e.form.ops.map(o => (o.id === id ? { ...o, ...p } : o)) }); };
const patchKnife = (p: Partial<FormCutter>) => fset(s => (s.edit?.knife ? { edit: { ...s.edit, knife: { ...s.edit.knife, ...p, updatedAt: Date.now() } } } : s));
/** Atölyenin sonuç bilgisi (katman yazar, panel okur): işlem hataları · süre · üçgen · takım yolu boyu. */
const shopInfo = { errors: {} as Record<string, string>, ms: 0, tris: 0, length: 0, listeners: new Set<() => void>() };
const useShopInfo = () => { const [, tick] = useState(0); useEffect(() => { const f = () => tick(n => n + 1); shopInfo.listeners.add(f); return () => { shopInfo.listeners.delete(f); }; }, []); return shopInfo; };
const status = (text: string | null, label = 'Door form') => useAppStore.getState().setSceneExStatus(text ? { label, type: null, text, calm: true } : null);

// ── Kamera: sonuç görünüşü (perspektif, çaprazdan) · çizim (karşıdan, ortografik — Sketch'in uçuşu) ──
let worldPose: CamPose | null = null, worldView: ViewMode | null = null;
const viewPose = (w: number, h: number): CamPose => {
  const target = new THREE.Vector3(0, h / 2, 0), d = Math.max(w, h) * 1.75 + 260;
  return { pos: target.clone().add(new THREE.Vector3(0.42, 0.2, 1).normalize().multiplyScalar(d)), target, up: new THREE.Vector3(0, 1, 0), zoom: 1, ortho: false };
};
const lookAtResult = () => { const e = fget().edit; if (e) sketchCamera.restore(viewPose(e.form.w, e.form.h)); };
const lookAtDrawing = (w: number, h: number, cx = 0) => sketchCamera.fly(new THREE.Vector3(cx, h / 2, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), Math.max(w, h, 40) * 1.12);
/** Bıçak sahnesi: kutu + dönmüş bıçak + örnek kesim yan yana (KnifeStage ile aynı ölçüler) → hepsi görünsün. */
const lookAtKnife = (w: number, h: number) => { const R = w / 2, gap = Math.max(10, w * 0.3), end = w / 2 + gap + 2 * R + gap + Math.max(40, R * 5); lookAtDrawing((end + w / 2) * 0.62, Math.max(h, 30), (end - w / 2) / 2); };

// ── Canlı çizim düzlemi (işlem çizimi ya da bıçak kesiti) ──
/** Açık düzlem: yüz ölçüsü + değişkenler (nokta bağları ve formüller bunlarla çözülür), vazgeçilirse dönülecek çizim. */
let live: {
  planeId: string; kind: 'op' | 'knife'; w: number; h: number; vars: Record<string, number>; backup: SketchFeature | null;
  /** işlem çiziminde vazgeçince dönülecek hâl: bütün kesimler + sayılar + eldeki kesim */ undo: { ops: FormOp[]; params: FormParam[]; opId: string } | null;
  /** düzlemdeki nesne → çizgi kimliği (yüklenen çizgi saklı kimliğini korur; yeni çizilenin kimliği nesneninkidir) */ tags: Map<string, string>;
  /** bu oturumda görülen bütün çizgilerin son biçimi: kaybolan çizginin yerine gelen parça (kırpma, birleştirme, köşe) onun kesimlerini alır */ seen: Map<string, Shape2>;
} | null = null;
let syncTimer = 0;
/** Düzlemdeki çizim → adım (nokta bağları + kenar ölçüleri + referans çizgiler). Çizim yoksa null. */
const lineOf = (entId: string) => live?.tags.get(entId) ?? entId;
const planeLines = (): Entity[] => (live ? useDraft.getState().entities.filter(e => e.plane === live!.planeId && !e.ref && !e.cl) : []);
function readPlane(): SketchFeature | null {
  if (!live) return null;
  const ents = useDraft.getState().entities.filter(e => e.plane === live!.planeId && !e.ref), solid = planeLines();
  if (!solid.length) return null;
  return {
    ...(live.kind === 'op' ? { ids: solid.map(e => lineOf(e.id)) } : {}),
    id: genId('sk'), name: 'Drawing', timestamp: Date.now(), op: 'cut', depth: null, n: [0, 0, 1], u: [1, 0, 0], inset: 0,
    ...sketchPayload(solid, live.w, live.h, 0, 0, live.vars), ...guidePayload(ents, live.w, live.h, 0, 0, live.vars),
  };
}
const sameSketch = (a: SketchFeature | null, b: SketchFeature | null) => {
  const k = (f: SketchFeature | null) => (f ? JSON.stringify([f.shapes, f.pts, f.radii, f.dims, f.pin, f.angs, f.guides, f.baseSize, sketchLineIds(f)]) : '');
  return k(a) === k(b);
};
/** Çizgileri seçilmiş kesimler: kaybolan çizgisinin yerine onun üstünde duran yeni parçalar geldiyse (kırpıldı, bölündü, birleşti, köşesi yuvarlandı)
 *  kesim onlarda sürer. Kaybolan kimlik oturum boyunca kalır (geri alınca çizgi kesimiyle döner); çizim kapanırken ayıklanır. */
function followLines(ops: FormOp[]): FormOp[] {
  if (!live) return ops;
  const now = planeLines(), ids = new Set(now.map(e => lineOf(e.id))), fresh = now.filter(e => !live!.seen.has(lineOf(e.id)));
  const next = !fresh.length ? ops : ops.map(o => {
    const gone = (o.lines ?? []).filter(id => !ids.has(id)).map(id => live!.seen.get(id)).filter((x): x is Shape2 => !!x);
    if (!gone.length) return o;
    const add = fresh.filter(e => {
      const p = tessellate(stripEnt(e)), q = p.flatMap((a, i) => (i ? [{ x: (p[i - 1].x + a.x) / 2, y: (p[i - 1].y + a.y) / 2 }] : []));   // parçaların ortası
      return q.length > 0 && q.filter(a => gone.some(g => closestOn(g, a).d < 0.1)).length >= q.length * 0.5;
    }).map(e => lineOf(e.id));
    return add.length ? { ...o, lines: [...o.lines!, ...add] } : o;
  });
  for (const e of now) live.seen.set(lineOf(e.id), stripEnt(e));
  return next;
}
/** Düzlemdeki çizimi taslağa yazar (değiştiyse). */
function syncPlane(): void {
  window.clearTimeout(syncTimer); syncTimer = 0;
  const e = fget().edit; if (!live || !e) return;
  const sk = readPlane();
  if (live.kind === 'knife') { if (e.knife && !sameSketch(e.knife.sk, sk)) patchKnife({ sk }); }
  else {
    const op = e.form.ops.find(o => o.id === e.opId); if (!op) return;
    const own = drawOwner(e.form.ops, op), group = new Set(sameDrawing(e.form.ops, op).map(o => o.id)), was = e.form.ops.filter(o => group.has(o.id)), moved = followLines(was);
    if (sameSketch(own.sk, sk) && moved.every((o, i) => o === was[i])) return;
    const by = new Map(moved.map(o => [o.id, o]));
    patchForm({ ops: e.form.ops.map(o => { const n = by.get(o.id) ?? o; return n.id === own.id ? { ...n, sk } : n; }) });
  }
}
const scheduleSync = () => { if (!syncTimer) syncTimer = window.setTimeout(syncPlane, 90); };
function loadPlane(sk: SketchFeature | null, planeId: string, w: number, h: number, vars: Record<string, number>): void {
  if (!sk?.shapes.length) return;
  const param = sk.mode === 'points' && !!sk.pts;
  let shapes = sk.shapes;
  try { shapes = placeSketchShapes(sk, w, h, vars); } catch { /* bozuk formül: saklı hâliyle düzenlenir */ }
  const made = loadEntities(shapes, planeId, param ? sk.pts!.map(prefsOf) : undefined, param ? sk.radii : undefined, param ? sk.dims : undefined, param ? sk.pin : undefined, param ? sk.angs : undefined);
  if (live?.kind === 'op' && live.planeId === planeId) { const ids = sketchLineIds(sk); made.forEach((e, i) => { live!.tags.set(e.id, ids[i]); live!.seen.set(ids[i], stripEnt(e)); }); }
  loadGuides(sk, w, h, planeId, vars);
}
function openPlane(kind: 'op' | 'knife', w: number, h: number, vars: Record<string, number>, sk: SketchFeature | null, label: string, undo: NonNullable<typeof live>['undo'] = null): void {
  cancelCommand();
  const planeId = activatePlane({ kind: 'face', free: 'view', origin: [-w / 2, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1], label, frame: { w, h, vars }, host: 'form' }, true);
  live = { planeId, kind, w, h, vars, backup: sk ? clone(sk) : null, undo, tags: new Map(), seen: new Map() };
  loadPlane(sk, planeId, w, h, vars);
  patchEdit({ planeId, stage: kind === 'knife' ? 'knife' : 'draw', sim: null, playing: false });
  setPanelOpen(true);
  if (kind === 'knife') lookAtKnife(w, h); else lookAtDrawing(w, h);
}
/** Yüz ölçüsü / değişkenler değişti (bıçak kutusu büyüdü, parametre değişti): çizim ESKİ değerlerle adıma çevrilir, YENİ değerlerle yeniden yüklenir —
 *  bağlı noktalar ve formüllü kenarlar yeni değerlere gider. */
function reframe(w: number, h: number, vars: Record<string, number>): void {
  if (!live) return;
  const sk = readPlane(), id = live.planeId;
  takeEntities(id);
  live = { ...live, w, h, vars };
  setPlaneFrame(id, { w, h, vars });
  loadPlane(sk, id, w, h, vars);
  useDraft.setState({ planes: useDraft.getState().planes.map(p => (p.id === id ? { ...p, origin: [-w / 2, 0, 0] } : p)) });
  scheduleSync();
}
/** Parametreler değişti. Var olan adların değeri aynıysa (yeni parametre açıldı, henüz kullanılmıyor) çizime dokunulmaz — seçili çizgi seçili kalır,
 *  yalnız düzlemin değişkenleri yenilenir; bir değer değiştiyse / bir ad kalktıysa çizim yeni değerlerle yeniden çözülür (reframe). */
function revars(w: number, h: number, vars: Record<string, number>): void {
  if (!live) return;
  if (w === live.w && h === live.h && Object.keys(live.vars).every(k => vars[k] === live!.vars[k])) { live = { ...live, vars }; setPlaneFrame(live.planeId, { w, h, vars }); return; }
  reframe(w, h, vars);
}
/** Çizim kapanırken: artık çizimde olmayan çizgilerin kimlikleri kesimlerden düşer. */
function pruneLines(): void {
  const e = fget().edit, op = e?.form.ops.find(o => o.id === e.opId); if (!e || !op || live?.kind !== 'op') return;
  const sk = opSketch(e.form.ops, op), ids = new Set(sk ? sketchLineIds(sk) : []), group = new Set(sameDrawing(e.form.ops, op).map(o => o.id));
  if (e.form.ops.some(o => group.has(o.id) && o.lines?.some(l => !ids.has(l)))) patchForm({ ops: e.form.ops.map(o => (group.has(o.id) && o.lines ? { ...o, lines: o.lines.filter(l => ids.has(l)) } : o)) });
}
/** Çizimi kapatır. `keep` değilse başlangıçtaki çizime dönülür. Sonuç görünüşüne geçilir. */
function closePlane(keep: boolean): void {
  const L = live; if (!L) return;
  if (keep) { syncPlane(); pruneLines(); } else { window.clearTimeout(syncTimer); syncTimer = 0; }
  live = null;
  cancelCommand();
  takeEntities(L.planeId);
  if (useDraft.getState().activePlane === L.planeId) activatePlane('ground');
  useDraft.setState(s => ({ planes: s.planes.filter(p => !p.frame) }));
  const e = fget().edit;
  if (e && !keep) { if (L.kind === 'knife') { if (e.knife) patchKnife({ sk: L.backup }); } else if (L.undo) { patchForm({ ops: L.undo.ops, params: L.undo.params }); patchEdit({ opId: L.undo.opId }); } }
}
// Düzlemden başka yoldan çıkıldıysa (Sketch paneli kapatıldı, Esc): çizim tutulur, sonuç görünüşüne dönülür.
useDraft.subscribe((s, p) => {
  if (!live) return;
  if (s.activePlane !== live.planeId) { const k = live.kind; if (k === 'knife') void finishKnife(true); else finishDraw(true); return; }
  if (s.entities !== p.entities) scheduleSync();
});

// ── İşlem çizimi ──
export function beginDraw(opId: string): void {
  const e = fget().edit; if (!e || live) return;
  const op = e.form.ops.find(o => o.id === opId); if (!op) return;
  patchEdit({ opId, back: op.face === 'back' });
  openPlane('op', e.form.w, e.form.h, formVars(e.form, e.form.w, e.form.h, e.form.t), opSketch(e.form.ops, op), 'Door', { ops: e.form.ops, params: e.form.params, opId });
  status('Draw where the knife goes — every line is cut as you draw it. Click a line to give it a size or its own cut.', 'Draw');
}
/** YÜZ (Goker, 29 Ara 2026: "ön tarafına bir model, arka tarafına başka bir model yapabileyim"): çizim kapağın hangi yüzündeyse o çizimin bütün
 *  kesimleri oradadır. Arka yüz seçilince atölyede kapak döner: çizim kapağa arkadan bakarak çizilir. */
function setFace(opId: string, back: boolean): void {
  if (live) syncPlane();
  const e = fget().edit, op = e?.form.ops.find(o => o.id === opId); if (!e || !op) return;
  const ids = new Set(sameDrawing(e.form.ops, op).map(o => o.id));
  patchForm({ ops: e.form.ops.map(o => { if (!ids.has(o.id)) return o; const n = { ...o }; if (back) n.face = 'back'; else delete n.face; return n; }) });
  patchEdit({ back });
}
const FacePick: React.FC<{ op: FormOp }> = ({ op }) => (
  <div>
    <div className="fm-cap">Face</div>
    <div className="fm-two" role="radiogroup" aria-label="Which face of the door this cut is on">
      <button type="button" role="radio" aria-checked={op.face !== 'back'} className={`fm-opt${op.face !== 'back' ? ' on' : ''}`} data-form-face="front" title="The front of the door" onClick={() => setFace(op.id, false)}>Front</button>
      <button type="button" role="radio" aria-checked={op.face === 'back'} className={`fm-opt${op.face === 'back' ? ' on' : ''}`} data-form-face="back" title="The back of the door — drawn looking at the door from behind; the depth is measured from the back" onClick={() => setFace(op.id, true)}>Back</button>
    </div>
  </div>
);
/** Aynı çizgilere bir kesim daha (kendi bıçağı ve derinliğiyle). Çizerken çizgi seçiliyse yalnız onlarda, değilse eldeki kesimin çizgilerinde başlar. */
function addCutHere(opId: string, lines?: string[]): void {
  syncPlane();
  const e = fget().edit, op = e?.form.ops.find(o => o.id === opId); if (!e || !op) return;
  const c = newOp(op.cutterId, 'center'), on = lines?.length ? lines : op.lines;
  patchForm({ ops: addToDrawing(e.form.ops, op, { ...c, depth: op.depth, ...(on ? { lines: [...on] } : {}), ...(op.face ? { face: op.face } : {}) }) });
  patchEdit({ opId: c.id });
}
/** Kesimi siler; çizerken elde aynı çizimin başka bir kesimi kalır. */
function dropCut(opId: string): void {
  syncPlane();
  const e = fget().edit, op = e?.form.ops.find(o => o.id === opId); if (!e || !op) return;
  const rest = sameDrawing(e.form.ops, op).filter(o => o.id !== opId);
  if (live && !rest.length) return;
  patchForm({ ops: removeOp(e.form.ops, opId) });
  if (e.opId === opId) patchEdit({ opId: live ? rest[0].id : null });
}
export function finishDraw(keep: boolean): void {
  if (!live || live.kind !== 'op') return;
  closePlane(keep);
  patchEdit({ stage: 'view', planeId: null });
  setFrmOpen(true);
  lookAtResult();
  status('Turn the door to look at it · press Play to watch the knife');
}
// ── Bıçak ──
export function beginKnife(cutter: FormCutter | null): void {
  const e = fget().edit; if (!e || live) return;
  const knife = cutter ? clone(cutter) : newCutter();
  patchEdit({ knife, knifeFresh: !cutter });
  openPlane('knife', knife.w, knife.h, cutterVars(knife), knife.sk, 'Knife');
  status('Draw the outline of the knife: the dashed line is its centre, the bottom is its tip.', 'Knife');
}
/** `keep`: bıçak kütüphaneye yazılır (yeni bıçak seçili işleme takılır). */
export async function finishKnife(keep: boolean): Promise<void> {
  if (!live || live.kind !== 'knife') return;
  closePlane(keep);
  const e = fget().edit, k = e?.knife;
  if (e && k && keep && k.sk) {
    await saveCutter({ ...k, name: k.name.trim() || 'Knife' });
    if (e.knifeFresh && e.opId) patchOp(e.opId, { cutterId: k.id });
  }
  patchEdit({ stage: 'view', planeId: null, knife: null, knifeFresh: false });
  setFrmOpen(true);
  lookAtResult();
  status('Turn the door to look at it · press Play to watch the knife');
}

// ── Atölyeyi aç / kapat ──
/** Sahne atölyeye çevrilir: açık araçlar kapanır, seçim bırakılır (gizli sahnede bir şey silinmesin), kamera kapağa gider. */
export async function openFormShop(formId: string | null, cat = ''): Promise<void> {
  if (fget().edit) return;
  const src = formId ? fget().forms.find(f => f.id === formId) : undefined;
  if (formId && !src) return;
  cancelCommand(); setFormPaint(null);
  const d = useDraft.getState();
  if (d.isolate || d.session || d.planePick || d.activePlane !== GROUND_PLANE.id) await exitFace();
  const st = useAppStore.getState();
  if (st.sidebarInset > 0) st.requestSidebarClose();
  worldPose = sketchCamera.pose(); worldView = st.viewMode;
  useAppStore.setState({
    selectedShapeId: null, secondarySelectedShapeId: null, selectedPanelRow: null, selectedPanelRowParentId: null, selectedPanelGroupId: null, selectedDoorGroupId: null,
    selectedBackGroupId: null, panelSelectMode: false, focusId: null, raycastMode: false, quickBodyMode: false, doorPickMode: false, backPickMode: false, plinthPickMode: false,
    volumePickMode: null, faceExtrudeMode: false, panelMoveMode: false, panelRotateMode: false, sceneExtrudePanelId: null,
    ...(st.viewMode === ViewMode.RENDER || st.viewMode === ViewMode.XRAY || st.viewMode === ViewMode.WIREFRAME ? { viewMode: ViewMode.SOLID } : {}),
  });
  const form = src ? clone(src) : newForm(cat);
  fset({ edit: { form, fresh: !src, opId: form.ops[0]?.id ?? null, stage: 'view', knife: null, knifeFresh: false, planeId: null, sim: null, playing: false, dirty: false } });
  setFrmOpen(true);
  requestAnimationFrame(() => requestAnimationFrame(lookAtResult));
  status('Turn the door to look at it · press Play to watch the knife');
}
export async function closeFormShop(save: boolean): Promise<void> {
  const e = fget().edit; if (!e) return;
  if (live) { if (live.kind === 'knife') await finishKnife(save); else finishDraw(true); }
  const cur = fget().edit;
  if (save && cur) await saveForm({ ...cur.form, name: cur.form.name.trim() || 'Door form', cat: cur.form.cat.trim() });
  // Kullanıcının sahnesi geri gelir: paneller yeni doğmadı → giriş animasyonu oynamaz.
  for (const p of useAppStore.getState().shapes) if (p.type === 'panel') sceneSwap.still.add(p.id);
  fset({ edit: null });
  status(null);
  if (worldView && useAppStore.getState().viewMode !== worldView) useAppStore.setState({ viewMode: worldView });
  if (worldPose) sketchCamera.restore(worldPose);
  worldPose = null; worldView = null;
  setFrmOpen(true);
  kickFrames();
}
formShopHooks.close = () => closeFormShop(false);

// ═════════════════════════════════════════ 2. RESİMLER ═════════════════════════════════════════
const ART = { ink: '#44403c', soft: '#a8a096', acc: '#ea580c', fill: '#f3ede3' };
/** NASIL: her seçenek bir resim — çizgi (koyu) ve bıçağın bıraktığı iz (turuncu). */
const ModeArt: React.FC<{ mode: FormMode; size?: number }> = ({ mode, size = 34 }) => (
  <svg width={size} height={size * 0.82} viewBox="0 0 34 28" fill="none" aria-hidden>
    {mode === 'center' && <><path d="M4 21C11 21 12 7 30 7" stroke={ART.acc} strokeWidth="6.5" strokeLinecap="round" opacity=".28" /><path d="M4 21C11 21 12 7 30 7" stroke={ART.ink} strokeWidth="1.5" strokeLinecap="round" /></>}
    {mode === 'in' && <><rect x="8.2" y="7.2" width="17.6" height="13.6" rx="1" stroke={ART.acc} strokeWidth="4.4" opacity=".28" /><rect x="6" y="5" width="22" height="18" rx="1" stroke={ART.ink} strokeWidth="1.5" /></>}
    {mode === 'out' && <><rect x="5.8" y="4.8" width="22.4" height="18.4" rx="3" stroke={ART.acc} strokeWidth="4.4" opacity=".28" /><rect x="8" y="7" width="18" height="14" rx="1" stroke={ART.ink} strokeWidth="1.5" /></>}
    {mode === 'sharp' && <><path d="M8.2 7.2h17.6v13.6H8.2z" stroke={ART.acc} strokeWidth="4.4" opacity=".28" strokeLinejoin="miter" /><path d="M6 5l4.4 4.4M28 5l-4.4 4.4M28 23l-4.4-4.4M6 23l4.4-4.4" stroke={ART.acc} strokeWidth="1.6" strokeLinecap="round" /><rect x="6" y="5" width="22" height="18" stroke={ART.ink} strokeWidth="1.5" /></>}
    {mode === 'pocket' && <><rect x="6" y="5" width="22" height="18" rx="1" fill={ART.acc} opacity=".2" /><path d="M9 9h16M9 12.6h16M9 16.2h16M9 19.8h16" stroke={ART.acc} strokeWidth="1.3" strokeLinecap="round" /><rect x="6" y="5" width="22" height="18" rx="1" stroke={ART.ink} strokeWidth="1.5" /></>}
  </svg>
);
/** Bıçağın kesit silüeti (izinden). */
const KnifeArt: React.FC<{ cutter: FormCutter | undefined; size?: number }> = ({ cutter, size = 34 }) => {
  const lut = cutter ? cutterLut(cutter) : 'none';
  if (typeof lut === 'string') return <svg width={size} height={size} viewBox="0 0 34 34" fill="none" aria-hidden><rect x="11" y="5" width="12" height="24" rx="2" stroke={ART.soft} strokeWidth="1.4" strokeDasharray="3 2.5" /></svg>;
  const pts = lut.prof.filter(([, z]) => z <= lut.top + 0.5), H = lut.top + Math.max(4, lut.r * 0.5), k = 28 / Math.max(2 * lut.r, H), cx = 17, by = 31;
  const right = pts.map(([r, z]) => `${(cx + r * k).toFixed(1)} ${(by - z * k).toFixed(1)}`), left = [...pts].reverse().map(([r, z]) => `${(cx - r * k).toFixed(1)} ${(by - z * k).toFixed(1)}`);
  const sh = Math.max(1.6, Math.min(lut.r * 0.5, 6) * k), top = by - lut.top * k;
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" fill="none" aria-hidden>
      <rect x={cx - sh} y={Math.max(1, top - 8)} width={sh * 2} height={Math.min(9, top)} fill="#d6d3cd" stroke={ART.ink} strokeWidth="1" />
      <path d={`M${right.join('L')}L${left.join('L')}Z`} fill="#c7ccd3" stroke={ART.ink} strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
};
/** KESİT (Goker, 28 Ara 2026: "çizim sırasında bıçağı da seçebileyim … o çizgiden bıçağın ne şekil vereceğini o an görmeliyim"): seçili bıçağın o derinlikte
 *  panelde bırakacağı biçim, yandan — levha, kanal, kanalın içinde bıçak, çizginin bıçağa göre yeri (mavi). Bıçak / derinlik / nasıl değiştikçe anında değişir. */
const CutSection: React.FC<{ cutter: FormCutter | undefined; depth: number | null; t: number; mode: FormMode }> = ({ cutter, depth, t, mode }) => {
  const lut = cutter ? cutterLut(cutter) : 'Pick a knife';
  if (typeof lut === 'string' || depth === null || !(depth > 0.01)) {
    return <div className="fm-sec" data-form-section="" style={{ height: 64, display: 'flex', alignItems: 'center', justifyContent: 'center', font: `500 11px ${UI_FONT}`, color: '#a8a29e' }}>{typeof lut === 'string' ? lut : 'Give a depth'}</div>;
  }
  // görünen pencere: kanalın çevresi — levhanın tamamı değil (kanalın altında biraz malzeme; levha daha kalınsa aşağıda kesilir)
  const d = Math.min(depth, t), rs = Math.max(0.05, surfaceRadius(lut, d)), half = Math.max(9, rs * 1.5 + 3), up = Math.max(3.5, Math.min(lut.top - d + 2, half * 0.42)), tv = Math.min(t, d + Math.max(2.5, half * 0.22)), H = up + tv + 1.9 * ((2 * half) / 262) * 6, px = (2 * half) / 262;
  const h = (r: number) => { const f = Math.min(r, lut.r) / lut.dr, k = Math.min(f | 0, lut.h.length - 2); return lut.h[k] + (lut.h[k + 1] - lut.h[k]) * (f - k); };
  // kanal: yüzeyden (y = 0) aşağı d − h(|r|); boydan boya kesimde levhanın altında biter
  // (kenarı dik bıçakta iki uçta dik duvar). Taramada boşaltılan alan sağa doğru sürer: kesit çizginin bulunduğu kenarı gösterir.
  const n = 72, cut: string[] = [`${-rs} 0`], pocket = mode === 'pocket', floor = Math.min(t, d);
  for (let i = 0; i <= (pocket ? n / 2 : n); i++) { const r = -rs + (2 * rs * i) / n; cut.push(`${r.toFixed(2)} ${Math.min(t, Math.max(0, d - h(Math.abs(r)))).toFixed(2)}`); }
  cut.push(pocket ? `${half} ${floor}` : `${rs} 0`);
  // bıçak: torna kesitinin görünen kısmı (ucu kanalın dibinde); pencerenin üstünden taşan kenar tam pencerede kesilir
  const prof: [number, number][] = [], zTop = d + up;
  for (const [i, [r, z]] of lut.prof.entries()) {
    if (z <= zTop) { prof.push([r, z]); continue; }
    if (i > 0) { const [r0, z0] = lut.prof[i - 1]; prof.push([r0 + (r - r0) * (zTop - z0) / (z - z0), zTop]); }
    break;
  }
  const right = prof.map(([r, z]) => `${r.toFixed(2)} ${(d - z).toFixed(2)}`), left = [...prof].reverse().map(([r, z]) => `${(-r).toFixed(2)} ${(d - z).toFixed(2)}`);
  const top = prof.length ? d - prof[prof.length - 1][1] : -up, rTop = prof.length ? prof[prof.length - 1][0] : lut.r;
  const lineX = mode === 'center' ? 0 : mode === 'out' ? rs : -rs, fs = 10.5 * px;
  return (
    <div className="fm-sec" data-form-section="" title="Side view: what this knife leaves in the door at this depth">
      <svg width="100%" viewBox={`${-half} ${-up} ${2 * half} ${H}`} style={{ display: 'block' }} aria-hidden>
        <path d={`M${-half} 0L${cut.join('L')}${pocket ? '' : `L${half} 0`}V${tv}H${-half}Z`} fill="#eadfc8" />
        {tv >= t - 1e-6 && <path d={`M${-half} ${t}H${half}`} stroke="#cdbfa6" strokeWidth={1.4 * px} />}
        <path d={`M${-half} 0H${-rs}${pocket ? '' : `M${rs} 0H${half}`}`} stroke="#cdbfa6" strokeWidth={1.4 * px} />
        <path d={`M${cut.join('L')}`} fill="none" stroke="#b08a54" strokeWidth={1.3 * px} strokeLinejoin="round" />
        {prof.length > 1 && <path d={`M${right.join('L')}${top > -up + 0.01 ? '' : `L${rTop.toFixed(2)} ${-up}L${(-rTop).toFixed(2)} ${-up}`}L${left.join('L')}Z`} fill="#c9ced6" fillOpacity=".5" stroke="#7b838f" strokeWidth={1 * px} strokeLinejoin="round" />}
        <path d={`M${lineX} ${-up * 0.62}V${-0.4}`} stroke="#1d4ed8" strokeWidth={1.3 * px} strokeDasharray={`${2.4 * px} ${2 * px}`} />
        <path d={`M${lineX - 2.6 * px} ${-up * 0.62 - 4 * px}h${5.2 * px}l${-2.6 * px} ${4 * px}z`} fill="#1d4ed8" />
        <path d={`M${half - 5 * px} 0V${Math.min(t, d)}`} stroke="#78716c" strokeWidth={0.9 * px} />
        <path d={`M${half - 7.5 * px} 0h${5 * px}M${half - 7.5 * px} ${Math.min(t, d)}h${5 * px}`} stroke="#78716c" strokeWidth={0.9 * px} />
        <text x={half - 9 * px} y={Math.min(t, d) / 2 + fs * 0.35} textAnchor="end" fontSize={fs} fontFamily="'SF Mono','Fira Code',monospace" fontWeight="600" fill="#57534e">{fmt(d)}</text>
        <text x={0} y={-up + H - 2.6 * px} textAnchor="middle" fontSize={fs} fontFamily="'SF Mono','Fira Code',monospace" fontWeight="600" fill="#8a8279">{pocket ? 'cleared inside the line' : `${fmt(2 * rs)} wide`}{depth >= t - 1e-6 ? ' · through' : ''}</text>
      </svg>
    </div>
  );
};
const ScopeArt: React.FC<{ scope: FormScope }> = ({ scope }) => {
  const box = (x: number, y: number, w: number, h: number, on: boolean) => <rect key={`${x}${y}`} x={x} y={y} width={w} height={h} rx="0.8" fill={on ? '#ffd9bd' : 'none'} stroke={on ? ART.acc : ART.soft} strokeWidth="1.2" />;
  return (
    <svg width="30" height="24" viewBox="0 0 30 24" fill="none" aria-hidden>
      {scope === 'click' ? <>{box(4, 3, 9, 18, false)}{box(15, 3, 9, 18, true)}<path d="M19 10l1.2 8 2-2.4 2.6 3.6 1.4-1-2.6-3.6 3-.6z" fill="#fff" stroke={ART.ink} strokeWidth="1" strokeLinejoin="round" /></>
        : scope === 'module' ? <>{box(8, 3, 7, 18, true)}{box(15, 3, 7, 18, true)}</>
          : <>{[2, 11, 20].map(x => box(x, 2, 8, 7, scope !== 'base'))}{[2, 11, 20].map(x => box(x, 13, 8, 9, scope !== 'wall'))}</>}
    </svg>
  );
};

// ═════════════════════════════════════════ 3. ORTAK PARÇALAR ═════════════════════════════════════════
const SHOP_CSS = `
  .fm-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
  .fm-tile{position:relative;display:flex;flex-direction:column;align-items:stretch;gap:4px;padding:5px 5px 6px;border:none;border-radius:9px;background:#fdfcfa;box-shadow:0 0 0 1px #e8e2d8;cursor:pointer;outline:none;
    transition:box-shadow .14s,transform .14s,background .14s}
  .fm-tile:hover{box-shadow:0 0 0 1px #cfc6b9,0 4px 10px -6px rgba(40,30,20,.3);transform:translateY(-1px)}
  .fm-tile.on{background:#fff;box-shadow:0 0 0 1.6px #ef8f50,0 4px 12px -6px rgba(194,65,12,.35)}
  .fm-tile.armed{box-shadow:0 0 0 2px #ea580c,0 0 0 5px rgba(234,88,12,.14)}
  .fm-pic{height:118px;border-radius:6px;background:#efeae1;display:flex;align-items:center;justify-content:center;overflow:hidden}
  .fm-pic img{max-width:100%;max-height:100%;display:block;box-shadow:0 2px 6px -2px rgba(40,30,20,.35)}
  .fm-name{font:600 11px ${UI_FONT};color:#292524;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .fm-n{position:absolute;top:8px;right:8px;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:#44403c;color:#fff;font:600 9.5px/16px ${UI_FONT};text-align:center}
  .fm-cats{display:flex;flex-wrap:wrap;gap:4px}
  .fm-cat{height:26px;padding:0 10px;border:none;border-radius:13px;background:#efebe4;color:#57534e;font:600 11px ${UI_FONT};cursor:pointer;outline:none;transition:background .12s,color .12s,box-shadow .12s}
  .fm-cat:hover{background:#e6e0d6;color:#1c1917}
  .fm-cat.on{background:#fff4ec;color:#c2410c;box-shadow:0 0 0 1.5px #ef8f50}
  .fm-opts{display:grid;gap:4px}
  .fm-opt{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:0;height:52px;padding:2px;border:none;border-radius:8px;background:#f6f3ee;box-shadow:0 0 0 1px #e6e1d9;
    cursor:pointer;outline:none;color:#78716c;font:600 9.5px ${UI_FONT};letter-spacing:.01em;white-space:nowrap;transition:background .12s,box-shadow .12s,color .12s,transform .1s}
  .fm-opt:hover{box-shadow:0 0 0 1px #cfc7bc;color:#1c1917}
  .fm-opt:active{transform:scale(.97)}
  .fm-opt.on{background:#fff;color:#c2410c;box-shadow:0 0 0 1.6px #ef8f50,0 2px 6px -3px rgba(194,65,12,.4)}
  .fm-op{border-radius:10px;background:#fdfcfa;box-shadow:0 0 0 1px #e8e2d8;overflow:hidden;transition:box-shadow .14s}
  .fm-op.on{background:#fff;box-shadow:0 0 0 1.6px #ef8f50}
  .fm-op.bad{box-shadow:0 0 0 1.4px #f1b3a8}
  .fm-op-head{display:flex;align-items:center;gap:7px;width:100%;height:46px;padding:0 6px 0 7px;border:none;background:transparent;cursor:pointer;outline:none;text-align:left}
  .fm-op-num{width:20px;height:20px;flex-shrink:0;border-radius:50%;background:#e9e3d9;color:#57534e;font:700 10.5px/20px ${UI_FONT};text-align:center}
  .fm-op.on .fm-op-num{background:#ea580c;color:#fff}
  .fm-op-t{flex:1;min-width:0;font:600 11.5px ${UI_FONT};color:#292524;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .fm-op-d{flex-shrink:0;font:600 11px 'SF Mono','Fira Code',monospace;color:#78716c}
  .fm-op-body{padding:2px 8px 9px;display:flex;flex-direction:column;gap:8px}
  .fm-cap{font:600 9.5px ${UI_FONT};letter-spacing:.08em;text-transform:uppercase;color:#9c9590;padding-left:2px;margin-bottom:4px}
  .fm-err{font:500 11px/1.35 ${UI_FONT};color:#b91c1c}
  .fm-row{display:flex;gap:5px;align-items:center}
  .fm-big{flex:1 1 auto;min-height:38px;display:flex;align-items:center;justify-content:center;gap:7px;height:38px;border:none;border-radius:9px;cursor:pointer;outline:none;font:700 12.5px ${UI_FONT};
    background:linear-gradient(180deg,#f97316 0%,#ea580c 100%);color:#fff;box-shadow:0 1px 2px rgba(234,88,12,.35),inset 0 1px 0 rgba(255,255,255,.25);transition:filter .12s,transform .08s}
  .fm-big:hover{filter:brightness(1.06)}.fm-big:active{transform:translateY(.5px)}
  .fm-big.calm{background:#fff;color:#44403c;box-shadow:0 0 0 1px #ddd6cc}
  .fm-big:disabled{background:#e7e2da;color:#a8a29e;box-shadow:none;cursor:not-allowed;filter:none}
  .fm-chip{height:24px;padding:0 9px;border:none;border-radius:6px;background:#f1eee8;box-shadow:0 0 0 1px #e3ddd3;color:#44403c;font:600 11px 'SF Mono','Fira Code',monospace;cursor:pointer;outline:none}
  .fm-chip:hover{background:#fff4ec;color:#c2410c;box-shadow:0 0 0 1px #ef8f50}
  .fm-sim{position:absolute;bottom:14px;display:flex;align-items:center;gap:9px;height:46px;padding:0 14px 0 8px;border-radius:23px;background:rgba(255,254,251,.96);
    box-shadow:0 0 0 1px #ddd6cc,0 8px 22px -10px rgba(40,30,20,.35);z-index:30;font-family:${UI_FONT};transition:left ${PANEL_SLIDE}}
  .fm-play{width:34px;height:34px;border:none;border-radius:50%;background:linear-gradient(180deg,#f97316,#ea580c);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;outline:none;
    box-shadow:0 1px 3px rgba(234,88,12,.4)}
  .fm-play:hover{filter:brightness(1.07)}
  .fm-sim input[type=range]{width:260px;accent-color:#ea580c;cursor:pointer}
  .fm-grp{display:flex;flex-direction:column;gap:5px;padding:5px;border-radius:13px;background:#efeae1;box-shadow:0 0 0 1px #e3dcd0}
  .fm-job{display:flex;align-items:center;gap:6px;height:38px;padding:0 4px 0 7px;border-radius:9px;background:#fdfcfa;box-shadow:0 0 0 1px #e8e2d8;cursor:pointer;outline:none;transition:box-shadow .12s,background .12s}
  .fm-job:hover{box-shadow:0 0 0 1px #cfc6b9}
  .fm-job.on{background:#fff;box-shadow:0 0 0 1.6px #ef8f50}
  .fm-job.on .fm-op-num{background:#ea580c;color:#fff}
  .fm-job.hit .fm-op-num{box-shadow:0 0 0 2px #fff,0 0 0 3.5px #1d4ed8}
  .fm-back{margin-left:6px;padding:1px 5px;border-radius:5px;background:#e7e0d5;font:600 9px ${UI_FONT};letter-spacing:.04em;text-transform:uppercase;color:#78716c}
  .fm-job-l{flex-shrink:0;font:500 10px ${UI_FONT};color:#9c9590}
  .fm-two{display:grid;grid-template-columns:1fr 1fr;gap:4px}
  .fm-two .fm-opt{height:32px;font-size:11px}
  .fm-sec{border-radius:9px;background:#fbf9f5;box-shadow:0 0 0 1px #e8e2d8;padding:5px 5px 3px;overflow:hidden}
  .fm-veil{position:fixed;left:0;right:0;z-index:48;display:flex;align-items:center;gap:10px;padding:0 16px;background:rgba(248,246,242,.93);backdrop-filter:blur(3px);border-bottom:1px solid #e3ddd4;font-family:${UI_FONT}}
`;
/** Değer hücresi (etiket · giriş · birim): Enter / odaktan çıkınca yazar. */
const Cell: React.FC<{ label: string; value: string; onCommit: (v: string) => void; unit?: string; text?: boolean; title?: string; data?: string; width?: number; list?: string }> =
  ({ label, value, onCommit, unit, text, title, data, width, list }) => {
    const [str, setStr] = useState(value);
    useEffect(() => { setStr(value); }, [value]);
    return (
      <label className={`yd-cell${text ? ' txt' : ''}`} style={{ flex: 1, minWidth: 0, minHeight: 30 }} title={title}>
        <span className="yd-lab">{label}</span>
        <input type="text" className={text ? 'txt' : undefined} inputMode={text ? undefined : 'decimal'} value={str} spellCheck={false} aria-label={label} data-form-cell={data} list={list}
          style={text ? undefined : { width: `${Math.max(width ?? 3, str.length) + 0.4}ch` }} onChange={e => setStr(e.target.value)} onFocus={e => e.target.select()}
          onBlur={() => { if (str !== value) onCommit(str); }} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setStr(value); (e.target as HTMLInputElement).blur(); } }} />
        {unit && <span className="yd-unit">{unit}</span>}
      </label>
    );
  };
const mm = (text: string, cur: number, lo: number, hi: number): number => { const v = parseFloat(text.replace(',', '.')); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v * 10) / 10)) : cur; };
/** PARAMETRELER: ad = değer (sayı ya da formül). Çizimde bir çizgiye tıklayıp adı seçince o çizginin ölçüsü olur. */
const ParamList: React.FC<{ params: FormParam[]; vars: Record<string, number>; onChange: (next: FormParam[]) => void; base: string[] }> = ({ params, vars, onChange, base }) => {
  const add = () => { let n = params.length + 1; const names = new Set([...params.map(p => p.name), ...base]); while (names.has(`P${n}`)) n++; onChange([...params, { id: genId('fp'), name: `P${n}`, expr: '10' }]); };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }} data-form-params="">
      {params.map(p => (
        <div key={p.id} className="fm-row">
          <label className="yd-cell txt" style={{ flex: '0 0 74px', minHeight: 30 }} title="Name — use it in a size or in another number">
            <input className="txt" value={p.name} spellCheck={false} aria-label="Name" onChange={e => onChange(params.map(q => (q.id === p.id ? { ...q, name: e.target.value.replace(/[^\wÀ-ɏ]/g, '') } : q)))} onKeyDown={e => e.stopPropagation()} />
          </label>
          <Cell label="=" text value={p.expr} title="A number, or a formula with W, H and the names above — e.g. min(60, W/4)" onCommit={v => onChange(params.map(q => (q.id === p.id ? { ...q, expr: v.trim() || '0' } : q)))} />
          <span style={{ flex: '0 0 46px', textAlign: 'right', font: "600 11px 'SF Mono','Fira Code',monospace", color: evalExpr(p.expr, vars) === null ? '#b91c1c' : '#78716c' }}>{evalExpr(p.expr, vars) === null ? '?' : fmt(vars[p.name] ?? 0)}</span>
          <button type="button" className="yd-ib" style={{ width: 24, height: 24 }} title="Remove" aria-label="Remove" onClick={() => onChange(params.filter(q => q.id !== p.id))}><X size={13} /></button>
        </div>
      ))}
      <button type="button" className="dp-ghost" style={{ height: 26, alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 5 }} onClick={add} data-form-param-add=""><Plus size={13} />Number</button>
    </div>
  );
};
/** Çizimde: bir çizgiye tıkla, sonra adı seç → çizginin ölçüsü o ad olur (ölçü kutusu açıksa imlecin yerine yazılır). */
const VarChips: React.FC<{ names: string[] }> = ({ names }) => {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (!msg) return; const t = window.setTimeout(() => setMsg(null), 2600); return () => window.clearTimeout(t); }, [msg]);
  return (
    <div>
      <div className="fm-cap">Size of the picked line</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>{names.map(n => <button key={n} type="button" className="fm-chip" data-form-var={n} title={`Click a line of the drawing, then ${n}`} onClick={() => setMsg(putVarOnEdge(n))}>{n}</button>)}</div>
      {msg && <div className="fm-err" style={{ marginTop: 5 }}>{msg}</div>}
    </div>
  );
};
const ModePick: React.FC<{ value: FormMode; onPick: (m: FormMode) => void }> = ({ value, onPick }) => (
  <div className="fm-opts" style={{ gridTemplateColumns: 'repeat(5,1fr)' }} role="radiogroup" aria-label="How the knife follows the drawing">
    {FORM_MODES.map(m => (
      <button key={m} type="button" role="radio" aria-checked={value === m} className={`fm-opt${value === m ? ' on' : ''}`} data-form-mode={m} title={`${FORM_MODE_LABEL[m]} — ${FORM_MODE_SUB[m]}`} onClick={() => onPick(m)}>
        <ModeArt mode={m} size={30} /><span>{m === 'center' ? 'On line' : m === 'sharp' ? 'Sharp' : m === 'pocket' ? 'Clear' : FORM_MODE_LABEL[m]}</span>
      </button>
    ))}
  </div>
);
const KnifePick: React.FC<{ value: string; onPick: (id: string) => void; edit?: boolean }> = ({ value, onPick, edit }) => {
  const cutters = useForms(s => s.cutters);
  return (
    <div className="fm-opts" style={{ gridTemplateColumns: 'repeat(5,1fr)' }} role="radiogroup" aria-label="Knife">
      {cutters.map(c => (
        <button key={c.id} type="button" role="radio" aria-checked={value === c.id} className={`fm-opt${value === c.id ? ' on' : ''}`} data-form-knife={c.id} title={c.name}
          onClick={() => onPick(c.id)} onDoubleClick={() => { if (edit) beginKnife(c); }}>
          <KnifeArt cutter={c} size={30} /><span style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name}</span>
        </button>
      ))}
      {edit && <button type="button" className="fm-opt" data-form-knife-new="" title="Draw a new knife" onClick={() => beginKnife(null)}><Plus size={18} /><span>New</span></button>}
    </div>
  );
};

// ═════════════════════════════════════════ 4. SKETCH PANELİNDEKİ BLOKLAR (çizim sürerken) ═════════════════════════════════════════
/** İşlem çiziliyor (Goker, 28 Ara 2026: "çizim sırasında bıçağı da seçebileyim … ne şekil vereceğini o an görmeliyim, ayrıca parametre de açabileyim"):
 *  bıçak (seçilir) · kesit (o bıçağın o derinlikte bıraktığı biçim) · nasıl · derinlik — değiştikçe sahnedeki sonuç da değişir — + parametreler (burada
 *  açılır / değiştirilir: çizim yeni değerlerle yeniden çözülür) + parametre adları (seçili çizgiye ölçü) + Bitti. */
/** ÇİZİMİN KESİMLERİ (Goker, 28 Ara 2026: "bir ofsetim var diyelim, o ofsete hem tarama işlemi hem çizgi merkezinden git diyebileyim, ayrı bıçakla ayrı
 *  derinliklerde"): her satır bir kesim (nasıl · bıçak · kaç çizgi · derinlik). Tık → altta o düzenlenir, çizgileri sahnede turuncu durur; numarası mavi
 *  çerçeveli satırlar seçili çizgide giden kesimlerdir. Altta: yeni kesim · eldeki kesimin çizgileri (hepsi / yalnız seçilenler). */
const JobList: React.FC<{ form: DoorForm; op: FormOp; cutters: FormCutter[]; vars: Record<string, number>; errors: Record<string, string> }> = ({ form, op, cutters, vars, errors }) => {
  const selection = useDraft(s => s.selection), entities = useDraft(s => s.entities), [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { setMsg(null); }, [selection, op.id]);
  const drawn = useMemo(() => planeLines().map(x => lineOf(x.id)), [entities]);   // eslint-disable-line react-hooks/exhaustive-deps
  const picked = selection.map(lineOf).filter(id => drawn.includes(id)), jobs = sameDrawing(form.ops, op);
  const count = (o: FormOp) => (o.lines ? o.lines.filter(id => drawn.includes(id)).length : drawn.length), words = (n: number) => `${n} line${n === 1 ? '' : 's'}`;
  const only = () => { if (!picked.length) { setMsg('Click a line of the drawing first — Shift + click adds more.'); return; } syncPlane(); patchOp(op.id, { lines: picked }); };
  return (
    <div data-form-jobs="">
      <div className="fm-cap">Cuts on this drawing</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {jobs.map(o => {
          const c = cutters.find(x => x.id === o.cutterId), d = evalExpr(o.depth, vars), hit = picked.length > 0 && picked.every(id => !o.lines || o.lines.includes(id));
          return (
            <div key={o.id} role="button" tabIndex={0} aria-pressed={o.id === op.id} className={`fm-job${o.id === op.id ? ' on' : ''}${hit ? ' hit' : ''}`} data-form-job={o.id}
              title={`${FORM_MODE_LABEL[o.mode]} · ${c?.name ?? 'No knife'}${errors[o.id] ? ` — ${errors[o.id]}` : hit ? ' — runs on the picked line' : ''}`}
              onClick={() => patchEdit({ opId: o.id })} onKeyDown={ev => { if (ev.target === ev.currentTarget && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); ev.stopPropagation(); patchEdit({ opId: o.id }); } }}>
              <span className="fm-op-num">{form.ops.indexOf(o) + 1}</span>
              <ModeArt mode={o.mode} size={26} /><KnifeArt cutter={c} size={24} />
              <span className="fm-op-t">{c?.name ?? 'No knife'}</span>
              <span className="fm-job-l" style={errors[o.id] && drawn.length ? { color: '#b91c1c' } : undefined}>{o.lines ? words(count(o)) : 'all lines'}</span>
              <span className="fm-op-d">{d === null ? '?' : fmt(d)}</span>
              {jobs.length > 1 && <button type="button" className="yd-ib" style={{ width: 24, height: 24 }} title="Delete this cut" aria-label="Delete this cut" data-form-job-del="" onClick={ev => { ev.stopPropagation(); dropCut(o.id); }}><X size={13} /></button>}
            </div>
          );
        })}
        <button type="button" className="dp-ghost" style={{ height: 28, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }} data-form-job-add=""
          title="One more cut on the same lines, with its own knife and depth" onClick={() => addCutHere(op.id, picked)}><Plus size={13} />{picked.length ? `Cut on the picked line${picked.length === 1 ? '' : 's'}` : 'Cut on the same lines'}</button>
      </div>
      <div className="fm-cap" style={{ marginTop: 9 }}>Cut {form.ops.indexOf(op) + 1} runs on</div>
      <div className="fm-two" role="radiogroup" aria-label="Which lines this cut runs on">
        <button type="button" role="radio" aria-checked={!op.lines} className={`fm-opt${op.lines ? '' : ' on'}`} data-form-lines="all" title="Every line of the drawing, also the ones you draw later" onClick={() => { const n = { ...op }; delete n.lines; patchForm({ ops: form.ops.map(o => (o.id === op.id ? n : o)) }); setMsg(null); }}>All lines</button>
        <button type="button" role="radio" aria-checked={!!op.lines} className={`fm-opt${op.lines ? ' on' : ''}`} data-form-lines="picked" title="Only the lines you have clicked in the drawing" onClick={only}>{op.lines && count(op) ? `Only ${words(count(op))}` : 'Only the picked'}</button>
      </div>
      {op.lines && picked.length > 0 && (picked.length !== count(op) || picked.some(id => !op.lines!.includes(id))) && (
        <div style={{ marginTop: 5, font: `500 10.5px ${UI_FONT}`, color: '#9c9590' }}>Press “{count(op) ? `Only ${words(count(op))}` : 'Only the picked'}” to move it to the picked line{picked.length === 1 ? '' : 's'}.</div>
      )}
      {msg && <div className="fm-err" style={{ marginTop: 5 }}>{msg}</div>}
    </div>
  );
};
const DrawHost: React.FC<{ tip: TipFn }> = () => {
  const e = useForms(s => s.edit), cutters = useForms(s => s.cutters), info = useShopInfo();
  if (!e) return null;
  if (e.stage === 'knife' && e.knife) return <KnifeHost knife={e.knife} fresh={e.knifeFresh} />;
  const op = e.form.ops.find(o => o.id === e.opId), i = op ? e.form.ops.indexOf(op) : -1;
  if (!op) return null;
  const { form } = e, vars = formVars(form, form.w, form.h, form.t), err = info.errors[op.id], cutter = cutters.find(c => c.id === op.cutterId);
  /** Parametre açıldı / değişti: çizim eski değerlerle adıma çevrilir, yeni değerlerle yeniden yüklenir (bağlı noktalar ve formüllü kenarlar yerine gider). */
  const setParams = (params: FormParam[]) => { patchForm({ params }); revars(form.w, form.h, formVars({ params }, form.w, form.h, form.t)); };
  return (
    <Section title={`Cut ${i + 1}`}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }} data-form-draw="">
        <div className="fm-row">
          <button type="button" className="fm-big" data-form-done="" onClick={() => finishDraw(true)}><Check size={17} strokeWidth={2.6} />Done</button>
          <button type="button" className="fm-big calm" style={{ flex: '0 0 76px' }} onClick={() => finishDraw(false)} title="Put the drawing, its cuts and the numbers back as they were">Cancel</button>
        </div>
        <JobList form={form} op={op} cutters={cutters} vars={vars} errors={info.errors} />
        <FacePick op={op} />
        <div><div className="fm-cap">Knife</div><KnifePick value={op.cutterId} onPick={id => patchOp(op.id, { cutterId: id })} /></div>
        <CutSection cutter={cutter} depth={evalExpr(op.depth, vars)} t={form.t} mode={op.mode} />
        <div><div className="fm-cap">How</div><ModePick value={op.mode} onPick={m => patchOp(op.id, { mode: m })} /></div>
        <div className="fm-row">
          <Cell label="Deep" value={op.depth} unit="mm" data="depth" title="How deep the tip of the knife goes — a number or a formula (T = thickness)" onCommit={v => patchOp(op.id, { depth: v.trim() || '0' })} />
          {op.mode === 'pocket' && <Cell label="Step" value={String(op.step ?? 45)} unit="%" data="step" title="Distance between two passes, in percent of the knife's width" onCommit={v => patchOp(op.id, { step: mm(v, op.step ?? 45, 5, 100) })} />}
        </div>
        {err && opSketch(form.ops, op) && <div className="fm-err">{err}</div>}
        <div>
          <div className="fm-cap">Numbers</div>
          <ParamList params={form.params} vars={vars} base={['W', 'H', 'T']} onChange={setParams} />
        </div>
        <VarChips names={['W', 'H', 'T', ...form.params.map(p => p.name).filter(Boolean)]} />
        <div style={{ font: `500 10.5px ${UI_FONT}`, color: '#9c9590' }}>{fmt(vars.W)} × {fmt(vars.H)} mm</div>
      </div>
    </Section>
  );
};
/** Hazır başlangıç kesitleri (bıçak kutusunun ölçüsüne oturur; sonra istenildiği gibi değiştirilir). */
const KNIFE_STARTS: Array<{ k: string; name: string; from: string }> = [
  { k: 'v', name: 'V', from: 'knife-std-v90' }, { k: 'flat', name: 'Flat', from: 'knife-std-flat' }, { k: 'ball', name: 'Ball', from: 'knife-std-ball' },
  { k: 'round', name: 'Round', from: 'knife-std-round' }, { k: 'ogee', name: 'Classic', from: 'knife-std-ogee' },
];
const KnifeHost: React.FC<{ knife: FormCutter; fresh: boolean }> = ({ knife, fresh }) => {
  const cutters = useForms(s => s.cutters), lut = cutterLut(knife), vars = cutterVars(knife), used = fresh ? 0 : formsUsingCutter(knife.id).length;
  const setFrame = (p: Partial<FormCutter>) => { const next = { ...knife, ...p }; patchKnife(p); reframe(next.w, next.h, cutterVars(next)); };
  /** Hazır kesit: o bıçağın çizimi ve parametreleri alınır, kutu onun ölçüsüne gelir. */
  const start = (fromId: string) => {
    const src = cutters.find(c => c.id === fromId) ?? fget().cutters.find(c => c.id === fromId); if (!src?.sk || !live) return;
    const next = { ...knife, w: src.w, h: src.h, params: clone(src.params), sk: clone(src.sk) };
    takeEntities(live.planeId);
    patchKnife({ w: next.w, h: next.h, params: next.params, sk: next.sk });
    live = { ...live, w: next.w, h: next.h, vars: cutterVars(next) };
    setPlaneFrame(live.planeId, { w: live.w, h: live.h, vars: live.vars });
    useDraft.setState({ planes: useDraft.getState().planes.map(p => (p.id === live!.planeId ? { ...p, origin: [-next.w / 2, 0, 0] } : p)) });
    loadPlane(next.sk, live.planeId, live.w, live.h, live.vars);
    lookAtKnife(next.w, next.h);
  };
  return (
    <Section title="Knife">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }} data-form-knife-edit="">
        <div className="fm-row">
          <button type="button" className="fm-big" data-form-done="" disabled={!knife.sk || typeof lut === 'string'} onClick={() => { void finishKnife(true); }}><Check size={17} strokeWidth={2.6} />Done</button>
          <button type="button" className="fm-big calm" style={{ flex: '0 0 76px' }} onClick={() => { void finishKnife(false); }}>Cancel</button>
        </div>
        {typeof lut === 'string' && <div className="fm-err">{lut}</div>}
        {used > 0 && <div style={{ font: `500 10.5px ${UI_FONT}`, color: '#9c9590' }}>Used by {used} door form{used === 1 ? '' : 's'} — they change with it.</div>}
        {!fresh && used === 0 && <button type="button" className="yd-btn sec del" style={{ alignSelf: 'flex-start' }} data-form-knife-del="" title="No door form uses this knife"
          onClick={() => { const id = knife.id; void finishKnife(false).then(() => deleteCutter(id)); }}><Trash2 size={13} />Delete this knife</button>}
        <Cell label="Name" text value={knife.name} data="knife-name" onCommit={v => patchKnife({ name: v })} />
        <div className="fm-row">
          <Cell label="Wide" value={fmt(knife.w)} unit="mm" data="knife-w" title="Diameter of the knife — the width of its box" onCommit={v => setFrame({ w: mm(v, knife.w, 2, 160) })} />
          <Cell label="Tall" value={fmt(knife.h)} unit="mm" data="knife-h" title="Height of the knife — the height of its box" onCommit={v => setFrame({ h: mm(v, knife.h, 2, 160) })} />
        </div>
        <div>
          <div className="fm-cap">Start from</div>
          <div className="fm-opts" style={{ gridTemplateColumns: 'repeat(5,1fr)' }}>
            {KNIFE_STARTS.map(s => <button key={s.k} type="button" className="fm-opt" data-knife-start={s.k} title={`Start from a ready ${s.name} knife, then change it`} onClick={() => start(s.from)}><KnifeArt cutter={cutters.find(c => c.id === s.from)} size={28} /><span>{s.name}</span></button>)}
          </div>
        </div>
        <div>
          <div className="fm-cap">Numbers</div>
          <ParamList params={knife.params} vars={vars} base={['W', 'H']} onChange={params => { const next = { ...knife, params }; patchKnife({ params }); revars(next.w, next.h, cutterVars(next)); }} />
        </div>
        <VarChips names={['W', 'H', ...knife.params.map(p => p.name).filter(Boolean)]} />
      </div>
    </Section>
  );
};
setFramePanel(DrawHost);

// ═════════════════════════════════════════ 5. SOL YUVA: KATALOG / ATÖLYE ═════════════════════════════════════════
const SCOPE_KEY = 'yago.form.scope';
const readScope = (): FormScope => { try { const v = localStorage.getItem(SCOPE_KEY) as FormScope | null; return v && FORM_SCOPES.includes(v) ? v : 'click'; } catch { return 'click'; } };
const FORM_ICON = <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden><path d="M3 2.4h10v11.2H3z" /><path d="M5.4 4.8h5.2v6.4H5.4z" /></svg>;

/** Atölye paneli: ad · kategori · temsili ölçü · işlemler (kart kart) · parametreler. */
const ShopPanel: React.FC<{ edit: FormEdit }> = ({ edit }) => {
  const { form } = edit, cutters = useForms(s => s.cutters), cats = formCats(useForms(s => s.forms)), info = useShopInfo();
  const [ask, setAsk] = useState(false);
  const vars = formVars(form, form.w, form.h, form.t);
  const addOp = () => { const op = newOp(form.ops[form.ops.length - 1]?.cutterId ?? cutters[0]?.id ?? ''); patchForm({ ops: [...form.ops, op] }); patchEdit({ opId: op.id }); beginDraw(op.id); };
  const move = (id: string, d: -1 | 1) => patchForm({ ops: moveOp(form.ops, id, d) });
  // Çizim çizim: aynı çizimi paylaşan kesimler bir çerçevede durur.
  const groups: FormOp[][] = [];
  for (const o of form.ops) if (!groups.some(g => g.includes(o))) groups.push(sameDrawing(form.ops, o));
  const close = () => { if (edit.dirty) setAsk(true); else void closeFormShop(false); };
  return (
    <>
      <DockBar icon={FORM_ICON} name="Door form" note={info.ms ? `${Math.round(info.ms)} ms` : undefined} title="Door form workshop — what you draw is cut into the door at once">
        <button type="button" className="yd-btn pri" data-form-save="" onClick={() => { void closeFormShop(true); }} title="Save the door form to the catalog"><Check size={14} strokeWidth={2.6} />Save</button>
        <button type="button" className="yd-ib" data-form-close="" onClick={close} aria-label="Close" title="Close the workshop"><X size={17} /></button>
      </DockBar>
      {ask && (
        <div style={{ padding: '9px 10px', background: '#fff7f0', borderBottom: '1px solid #f3d5bf', display: 'flex', alignItems: 'center', gap: 6 }} data-form-ask="">
          <span style={{ flex: 1, font: `600 11.5px ${UI_FONT}`, color: '#9a3412' }}>Not saved</span>
          <button type="button" className="yd-btn pri" onClick={() => { void closeFormShop(true); }}>Save</button>
          <button type="button" className="yd-btn sec" onClick={() => { void closeFormShop(false); }}>Discard</button>
          <button type="button" className="yd-ib" onClick={() => setAsk(false)} aria-label="Stay"><X size={15} /></button>
        </div>
      )}
      <div className="dp-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}>
        <div className="yd-grp" style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <Cell label="Name" text value={form.name} data="name" onCommit={v => patchForm({ name: v })} />
          <Cell label="Heading" text value={form.cat} data="cat" list="fm-cats" title="The heading it is listed under in the catalog" onCommit={v => patchForm({ cat: v })} />
          <datalist id="fm-cats">{cats.map(c => <option key={c} value={c} />)}</datalist>
        </div>
        <Section title="Sample door">
          <div className="fm-row">
            <Cell label="W" value={fmt(form.w)} unit="mm" data="w" title="Width of the sample door — try other sizes: the form follows" onCommit={v => { patchForm({ w: mm(v, form.w, 60, 3000) }); lookAtResult(); }} />
            <Cell label="H" value={fmt(form.h)} unit="mm" data="h" title="Height of the sample door" onCommit={v => { patchForm({ h: mm(v, form.h, 60, 3000) }); lookAtResult(); }} />
            <Cell label="T" value={fmt(form.t)} unit="mm" data="t" title="Thickness of the door — a cut as deep as this (or deeper) goes through: the door is open there" onCommit={v => patchForm({ t: mm(v, form.t, 3, 80) })} />
          </div>
          <button type="button" className="dp-ghost" style={{ height: 28, marginTop: 6, width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }} data-form-turn="" aria-pressed={!!edit.back}
            title="Turn the door over to look at its other face" onClick={() => patchEdit({ back: !edit.back })}><Repeat2 size={13} />{edit.back ? 'Showing the back — turn to the front' : 'Turn over (show the back)'}</button>
        </Section>
        <Section title="Cuts" count={form.ops.length || undefined}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-form-ops="">
            {groups.map(g => {
              const cards = g.map(op => {
              const i = form.ops.indexOf(op), sk = opSketch(form.ops, op);
              const on = op.id === edit.opId, err = info.errors[op.id], cutter = cutters.find(c => c.id === op.cutterId);
              return (
                <div key={op.id} className={`fm-op${on ? ' on' : ''}${err ? ' bad' : ''}`} data-form-op={op.id}>
                  <button type="button" className="fm-op-head" aria-expanded={on} onClick={() => patchEdit(on ? { opId: null } : { opId: op.id, back: op.face === 'back' })}>
                    <span className="fm-op-num">{i + 1}</span>
                    <ModeArt mode={op.mode} size={30} /><KnifeArt cutter={cutter} size={28} />
                    <span className="fm-op-t">{cutter?.name ?? 'No knife'}{op.face === 'back' && <span className="fm-back" title="On the back of the door">back</span>}</span>
                    <span className="fm-op-d">{evalExpr(op.depth, vars) === null ? '?' : `${fmt(evalExpr(op.depth, vars) ?? 0)} mm`}</span>
                  </button>
                  {on && (
                    <div className="fm-op-body">
                      {err && <div className="fm-err" data-form-op-err="">{err}</div>}
                      <button type="button" className={`fm-big${sk ? ' calm' : ''}`} data-form-draw-btn="" onClick={() => beginDraw(op.id)}><Pencil size={15} />{sk ? 'Change the drawing' : 'Draw'}</button>
                      {sk && <button type="button" className="dp-ghost" style={{ height: 28, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }} data-form-same-lines="" title="One more cut on the same drawing, with its own knife and depth" onClick={() => addCutHere(op.id)}><Plus size={13} />Cut on the same lines</button>}
                      <FacePick op={op} />
                      <div><div className="fm-cap">How</div><ModePick value={op.mode} onPick={m => patchOp(op.id, { mode: m })} /></div>
                      <div><div className="fm-cap">Knife</div><KnifePick value={op.cutterId} onPick={id => patchOp(op.id, { cutterId: id })} edit /></div>
                      <CutSection cutter={cutter} depth={evalExpr(op.depth, vars)} t={form.t} mode={op.mode} />
                      <div className="fm-row">
                        <Cell label="Deep" value={op.depth} unit="mm" data="depth" title="How deep the tip of the knife goes — a number or a formula (T = thickness)" onCommit={v => patchOp(op.id, { depth: v.trim() || '0' })} />
                        {op.mode === 'pocket' && <Cell label="Step" value={String(op.step ?? 45)} unit="%" data="step" title="Distance between two passes, in percent of the knife's width" onCommit={v => patchOp(op.id, { step: mm(v, op.step ?? 45, 5, 100) })} />}
                      </div>
                      <div className="fm-row" style={{ justifyContent: 'flex-end', gap: 2 }}>
                        {cutter && <button type="button" className="yd-btn sec" style={{ marginRight: 'auto' }} data-form-knife-open="" title="Change the shape of this knife" onClick={() => beginKnife(cutter)}><Pencil size={12} />Knife</button>}
                        <button type="button" className="yd-ib" title="Earlier" aria-label="Earlier" disabled={i === 0} onClick={() => move(op.id, -1)}><ChevronUp size={15} /></button>
                        <button type="button" className="yd-ib" title="Later" aria-label="Later" disabled={i === form.ops.length - 1} onClick={() => move(op.id, 1)}><ChevronDown size={15} /></button>
                        <button type="button" className="yd-ib" title="Copy this cut with a drawing of its own" aria-label="Copy" onClick={() => { const c: FormOp = { ...clone(op), id: genId('fop'), sk: sk ? clone(sk) : null }, at = form.ops.indexOf(g[g.length - 1]) + 1; delete c.from; patchForm({ ops: [...form.ops.slice(0, at), c, ...form.ops.slice(at)] }); patchEdit({ opId: c.id }); }}><Copy size={14} /></button>
                        <button type="button" className="yd-ib" title="Delete this cut" aria-label="Delete" data-form-op-del="" onClick={() => dropCut(op.id)}><Trash2 size={14} /></button>
                      </div>
                    </div>
                  )}
                </div>
              );
              });
              return g.length > 1 ? <div key={g[0].id} className="fm-grp" data-form-group={g.length} title="These cuts share one drawing">{cards}</div> : cards;
            })}
            <button type="button" className={`fm-big${form.ops.length ? ' calm' : ''}`} data-form-op-add="" title="A new drawing with a cut of its own" onClick={addOp} disabled={!cutters.length}><Plus size={16} />{form.ops.length ? 'Cut on new lines' : 'Cut'}</button>
          </div>
        </Section>
        <Section title="Numbers" closed={!form.params.length}>
          <ParamList params={form.params} vars={vars} base={['W', 'H', 'T']} onChange={params => patchForm({ params })} />
        </Section>
      </div>
    </>
  );
};
/** Katalog: başlıklar · kutucuklar · seçili form (düzenle / kopyala / sil) · nereye. */
const CatalogPanel: React.FC = () => {
  const forms = useForms(s => s.forms), paint = useForms(s => s.paint), loaded = useForms(s => s.loaded);
  useForms(s => s.thumbVer);
  const shapes = useAppStore(s => s.shapes);
  useAppStore(s => s.selectedShapeId);
  const [cat, setCat] = useState<string | null>(null), [sel, setSel] = useState<string | null | undefined>(undefined), [scope, setScopeState] = useState<FormScope>(readScope), [done, setDone] = useState<string | null>(null);
  useEffect(() => { if (!done) return; const t = window.setTimeout(() => setDone(null), 1600); return () => window.clearTimeout(t); }, [done]);
  const cats = formCats(forms), shown = cat ? forms.filter(f => f.cat === cat) : forms, cur = sel ? forms.find(f => f.id === sel) ?? null : null;
  const moduleN = formTargets('module').length, byClick = scope === 'click' || (scope === 'module' && !moduleN);
  const setScope = (s: FormScope) => { setFormPaint(null); setScopeState(s); try { localStorage.setItem(SCOPE_KEY, s); } catch { /* yok */ } };
  /** YERLEŞTİR (çift tık · "Put on"): tıklamalı kapsamda form ele alınır, öbürlerinde hemen yerleşir. */
  const put = (id: string | null) => {
    setSel(id);
    if (byClick) { setFormPaint({ id, scope: scope === 'module' ? 'module' : 'click' }); return; }
    setFormPaint(null);
    const n = applyForm(scope, id);
    setDone(`✓ ${n} front${n === 1 ? '' : 's'}`);
  };
  const pick = (id: string | null) => { setSel(id); if (paint) setFormPaint({ ...paint, id }); };
  const tile = (f: DoorForm | null) => {
    const id = f?.id ?? null, on = sel !== undefined && sel === id, armed = !!paint && paint.id === id, n = f ? formUseCount(f.id, shapes) : 0, pic = f ? formThumb(f) : null;
    return (
      <button key={id ?? 'none'} type="button" className={`fm-tile${on ? ' on' : ''}${armed ? ' armed' : ''}`} data-form-tile={id ?? 'none'} aria-pressed={on} onClick={() => pick(id)} onDoubleClick={() => put(id)}
        title={f ? `${f.name}${n ? ` · on ${n} front${n === 1 ? '' : 's'}` : ''}\nDouble-click to put it on: ${FORM_SCOPE_LABEL[scope]}` : 'Plain — double-click to take the form off'}>
        <span className="fm-pic">{f ? (pic ? <img src={pic} alt="" draggable={false} /> : null) : <svg width="52" height="84" viewBox="0 0 52 84" aria-hidden><rect x="1" y="1" width="50" height="82" rx="1.5" fill="#f6f1e8" stroke="#cfc7bb" strokeWidth="1.2" /></svg>}</span>
        <span className="fm-name">{f ? f.name : 'Plain'}</span>
        {armed ? <span className="fm-n" style={{ background: '#ea580c' }}><MousePointerClick size={10} strokeWidth={2.6} style={{ verticalAlign: '-1px' }} /></span> : n > 0 ? <span className="fm-n">{n}</span> : null}
      </button>
    );
  };
  return (
    <>
      <DockBar icon={FORM_ICON} name="Door forms" note={loaded ? forms.length : '…'} title="Pick a door form, then put it on the fronts" onClose={() => setFrmOpen(false)}>
        <button type="button" className="yd-btn pri" data-form-new="" onClick={() => { void openFormShop(null, cat ?? ''); }} title="Design a new door form — the scene becomes the workshop"><Plus size={14} strokeWidth={2.6} />New</button>
      </DockBar>
      {cats.length > 0 && (
        <div className="fm-cats" style={{ padding: '9px 10px 0' }} role="tablist" aria-label="Headings">
          <button type="button" role="tab" aria-selected={cat === null} className={`fm-cat${cat === null ? ' on' : ''}`} onClick={() => setCat(null)}>All</button>
          {cats.map(c => <button key={c} type="button" role="tab" aria-selected={cat === c} className={`fm-cat${cat === c ? ' on' : ''}`} data-form-cat={c} onClick={() => setCat(c)}>{c}</button>)}
        </div>
      )}
      <div className="dp-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', padding: '10px 10px 12px' }}>
        <div className="fm-grid" data-form-grid="">{tile(null)}{shown.map(tile)}</div>
      </div>
      <div style={{ flexShrink: 0, borderTop: '1px solid #e3dcd1', background: '#f6f3ee', padding: '8px 9px 10px', display: 'flex', flexDirection: 'column', gap: 7 }} data-form-put="">
        {cur && (
          <div className="fm-row">
            <span style={{ flex: 1, minWidth: 0, font: `600 12.5px ${UI_FONT}`, color: '#292524', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{cur.name}</span>
            <button type="button" className="yd-btn sec" data-form-edit="" title="Change this door form — the scene becomes the workshop" onClick={() => { void openFormShop(cur.id); }}><Pencil size={13} strokeWidth={2.2} />Edit</button>
            <button type="button" className="yd-ib" title="Copy" aria-label="Copy" onClick={() => { void duplicateForm(cur.id); }}><Copy size={14} /></button>
            <button type="button" className="yd-ib" title="Delete — fronts that carry it become plain" aria-label="Delete" data-form-del="" onClick={() => { setFormPaint(null); void deleteForm(cur.id); setSel(undefined); }}><Trash2 size={14} /></button>
          </div>
        )}
        <div className="fm-opts" style={{ gridTemplateColumns: 'repeat(5,1fr)' }} role="radiogroup" aria-label="Put on">
          {FORM_SCOPES.map(sc => (
            <button key={sc} type="button" role="radio" aria-checked={scope === sc} className={`fm-opt${scope === sc ? ' on' : ''}`} data-form-scope={sc} title={`${FORM_SCOPE_LABEL[sc]} — ${FORM_SCOPE_SUB[sc]}`} onClick={() => setScope(sc)}>
              <ScopeArt scope={sc} /><span>{FORM_SCOPE_LABEL[sc]}</span>
            </button>
          ))}
        </div>
        {paint ? (
          <div className="fm-row" style={{ height: 38, padding: '0 5px 0 11px', borderRadius: 9, background: '#fff4ea', boxShadow: '0 0 0 1.5px #ea580c', color: '#9a3412', font: `600 12px ${UI_FONT}` }} data-form-armed="">
            <MousePointerClick size={15} /><span style={{ flex: 1 }}>{paint.scope === 'module' ? 'Click a module' : 'Click the fronts'}</span>
            <button type="button" className="yd-btn pri" style={{ background: '#ea580c' }} onClick={() => setFormPaint(null)}>Stop</button>
          </div>
        ) : (
          <button type="button" className="fm-big" data-form-put-btn="" disabled={sel === undefined} onClick={() => put(sel ?? null)}>
            {done ?? (byClick ? <><MousePointerClick size={15} />Put on — click in the scene</> : <><Check size={16} strokeWidth={2.6} />Put on</>)}
          </button>
        )}
      </div>
    </>
  );
};
/** Sol yuvadaki "Door forms" paneli: katalog; atölye açıkken atölyenin paneli. */
export const FormsDock: React.FC = () => {
  const open = useDraft(s => s.frmOpen), drawer = useAppStore(s => !!s.drawerEdit), chromeBottom = useChrome().bottom, edit = useForms(s => s.edit);
  const rootRef = useRef<HTMLDivElement>(null), was = useRef(open);
  useEffect(() => { if (open && !was.current) playPanelEntrance(rootRef.current); if (!open) setFormPaint(null); was.current = open; }, [open]);
  useEffect(() => { if (drawer && open) setFrmOpen(false); }, [drawer, open]);
  // Esc: önce elde tutulan formu bırak.
  const armed = useForms(s => !!s.paint);
  useEffect(() => {
    if (!armed) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== 'Escape' || (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA'))) return;
      setFormPaint(null); e.stopImmediatePropagation(); e.preventDefault();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [armed]);
  if (drawer) return null;
  return (
    <div ref={rootRef} className="dp-root" data-forms-dock="" style={{
      position: 'absolute', top: 0, left: 0, bottom: chromeBottom, width: FRM_W, zIndex: open ? 36 : 34, pointerEvents: 'none',
      transform: open ? 'translateX(0)' : `translateX(-${FRM_W}px)`, transition: `transform ${PANEL_SLIDE}`,
    }}>
      <style>{PANEL_CSS}{SHOP_CSS}</style>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#f8f6f2', borderRight: '1px solid #d9d3ca', visibility: open ? 'visible' : 'hidden', pointerEvents: 'auto',
        boxShadow: open ? '4px 0 18px -8px rgba(40,30,20,0.12),1px 0 2px rgba(40,30,20,0.06)' : 'none' }}>
        {edit ? <ShopPanel edit={edit} /> : <CatalogPanel />}
      </div>
    </div>
  );
};

// ═════════════════════════════════════════ 6. ATÖLYE: SAHNENİN ÜSTÜNDEKİLER (simülasyon çubuğu, araç çubuğu perdesi) ═════════════════════════════════════════
/** Simülasyon: oynat / durdur · başa al · sürgü. Oynarken bıçak takım yolunda ilerler, panel kesildikçe biçim alır. */
export const FormShopChrome: React.FC = () => {
  const edit = useForms(s => s.edit), inset = useLeftInset(), chrome = useChrome(), info = useShopInfo();
  const playing = !!edit?.playing, stage = edit?.stage;
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now();
    const secs = Math.max(5, Math.min(22, shopInfo.length / 520));
    const tick = (now: number) => {
      const e = fget().edit; if (!e?.playing) return;
      const t = Math.min(1, (e.sim ?? 0) + (now - last) / 1000 / secs); last = now;
      patchEdit(t >= 1 ? { sim: 1, playing: false } : { sim: t });
      kickFrames(200);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  if (!edit) return null;
  const sim = edit.sim, canPlay = stage === 'view' && edit.form.ops.some(o => o.sk) && info.length > 0;
  return (
    <>
      <style>{SHOP_CSS}</style>
      {/* Üst araç çubuğu atölyede kullanılmaz (gizli sahneye gövde eklenmesin, kayıt açılmasın): yerine atölyenin adı durur. */}
      {!chrome.phone && (
        <div className="fm-veil" style={{ top: CHROME_H.header, height: chrome.top - CHROME_H.header }} data-form-veil="">
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#ea580c', boxShadow: '0 0 0 4px rgba(234,88,12,.16)' }} />
          <span style={{ font: `700 12px ${UI_FONT}`, letterSpacing: '.09em', textTransform: 'uppercase', color: '#1c1917' }}>Door form workshop</span>
          <span style={{ font: `500 12px ${UI_FONT}`, color: '#78716c' }}>{edit.form.name}</span>
          <span style={{ marginLeft: 'auto', font: `500 11.5px ${UI_FONT}`, color: '#9c9590' }}>Your scene is waiting — it comes back when you close the workshop</span>
        </div>
      )}
      {stage === 'view' && (
        <div className="fm-sim" style={{ left: `calc(${inset}px + (100% - ${inset}px) / 2)`, transform: 'translateX(-50%)', opacity: canPlay ? 1 : 0.45, pointerEvents: canPlay ? 'auto' : 'none' }} data-form-sim="">
          <button type="button" className="fm-play" data-form-play="" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Watch the knife cut the door'}
            onClick={() => patchEdit(playing ? { playing: false } : { playing: true, sim: sim === null || sim >= 1 ? 0 : sim })}>{playing ? <Pause size={16} fill="#fff" /> : <Play size={16} fill="#fff" style={{ marginLeft: 2 }} />}</button>
          <input type="range" min={0} max={1000} value={Math.round((sim ?? 1) * 1000)} aria-label="Simulation" data-form-sim-slider=""
            onChange={e => { patchEdit({ sim: Number(e.target.value) / 1000, playing: false }); kickFrames(200); }} />
          <button type="button" className="yd-ib" title="Show the finished door" aria-label="Finished door" disabled={sim === null} onClick={() => { patchEdit({ sim: null, playing: false }); kickFrames(200); }}><SkipBack size={15} style={{ transform: 'scaleX(-1)' }} /></button>
        </div>
      )}
    </>
  );
};

// ═════════════════════════════════════════ 7. ATÖLYE: SAHNE KATMANI (tuvalin içinde) ═════════════════════════════════════════
/** Bıçak modeli: çelik görünüşü köşe renklerine işlenir (sahnenin düz ışığında beyaz bir leke olmasın). */
function steel(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.computeVertexNormals();
  const n = g.getAttribute('normal') as THREE.BufferAttribute, col = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const x = n.getX(i), y = n.getY(i), z = n.getZ(i), lam = Math.max(0, x * -0.47 + y * 0.57 + z * 0.67), rim = Math.max(0, x * 0.7 + z * 0.5 - y * 0.2);
    const k = 0.3 + 0.5 * lam + 0.5 * Math.pow(lam, 12) + 0.16 * Math.pow(rim, 3);
    col[i * 3] = Math.min(1, 0.70 * k); col[i * 3 + 1] = Math.min(1, 0.73 * k); col[i * 3 + 2] = Math.min(1, 0.78 * k);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
// Yüzey derinlikte çok az geri itilir: tam üstündeki detay çizgileri derinlik sınamasından geçer.
const BAKED = <meshBasicMaterial vertexColors toneMapped={false} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} />;
const useGeo = (g: THREE.BufferGeometry | null) => { useEffect(() => () => { (g?.userData.lines as THREE.BufferGeometry | undefined)?.dispose(); g?.dispose(); }, [g]); return g; };
/** Ağın detay çizgileri (kırıklar, duvar kenarları): tek piksel, belli belirsiz. */
const DetailLines: React.FC<{ geo: THREE.BufferGeometry | null; position?: [number, number, number]; rotation?: [number, number, number] }> = ({ geo, position, rotation }) => {
  const lines = geo?.userData.lines as THREE.BufferGeometry | undefined;
  if (!lines?.getAttribute('position')?.count) return null;
  return <lineSegments geometry={lines} position={position} rotation={rotation} renderOrder={2}><lineBasicMaterial color={FORM_LINE.dark} transparent opacity={FORM_LINE.opacity} depthWrite={false} toneMapped={false} /></lineSegments>;
};
/** Torna: bıçağın kesitinden dönmüş model (eksen +z: panele dik). */
function knifeGeometry(lut: CutterLut): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(lut.prof.map(([r, z]) => new THREE.Vector2(Math.max(0, r), z)), 40);
  g.rotateX(Math.PI / 2);
  return steel(g);
}
const liftLine = (a: Float32Array, dx: number, z: number): [number, number, number][] => { const o: [number, number, number][] = []; for (let i = 0; i + 1 < a.length; i += 2) o.push([a[i] + dx, a[i + 1], z]); return o; };
/** Temsili panel: sonuç (ya da simülasyonun o anı) + işlemlerin çizgileri + seçili işlemin takım yolu + bıçak. */
const PanelStage: React.FC<{ edit: FormEdit; cutters: FormCutter[] }> = ({ edit, cutters }) => {
  const { form, sim, stage, opId } = edit, invalidate = useThree(s => s.invalidate);
  const key = useMemo(() => JSON.stringify([form.w, form.h, form.t, form.params, form.ops]) + cutters.map(c => `${c.id}${c.updatedAt}`).join(), [form, cutters]);
  // Sonuç: çizim sürerken hızlı (sahne inceliğinde), dururken ince.
  const build = useMemo(() => buildForm(form, form.w, form.h, form.t, cutters, stage === 'draw' ? 'scene' : 'fine', slowDevice()), [key, stage]);   // eslint-disable-line react-hooks/exhaustive-deps
  const geo = useGeo(useMemo(() => meshGeometry(build.mesh, form.t), [build]));   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    Object.assign(shopInfo, { errors: build.solve.errors, ms: build.ms, tris: build.mesh.tris, length: build.solve.length });
    shopInfo.listeners.forEach(f => f());
    invalidate();
  }, [build, invalidate]);
  // Simülasyon: aynı takım yolu, kaba alanda adım adım (geri sarılırsa baştan). Sona gelince (%100) kaba alan değil İNCE sonuç gösterilir.
  const simRef = useRef<{ key: string; solve: FormSolve; field: Field; done: number } | null>(null), simOn = sim !== null && sim < 1;
  const simNow = useMemo(() => {
    if (sim === null || sim >= 1) { simRef.current = null; return null; }
    let S = simRef.current;
    if (!S || S.key !== key) S = simRef.current = { key, solve: solveForm(form, form.w, form.h, form.t, cutters), field: newField(form.w, form.h, form.t, cellOf(form.w, form.h, 'sim', slowDevice())), done: 0 };
    const upto = S.solve.length * sim, tool = advanceField(S.field, S.solve, S.done, upto);
    S.done = upto;
    return { geo: meshGeometry(fieldMesh(S.field, 0.05), form.t), tool };
  }, [sim, key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const simGeo = useGeo(simNow?.geo ?? null);
  const toolGeo = useGeo(useMemo(() => (simNow?.tool ? knifeGeometry(simNow.tool.lut) : null), [simNow?.tool?.lut]));   // eslint-disable-line react-hooks/exhaustive-deps
  const dx = -form.w / 2, lines = build.solve.lines, cur = form.ops.find(o => o.id === opId), drawing = new Set(cur ? sameDrawing(form.ops, cur).map(o => o.id) : []);
  // HANGİ YÜZ ÖNDE: çizerken eldeki kesimin yüzü · simülasyonda bıçağın o an çalıştığı yüz · dururken seçilen ("Turn over" / arka yüzün kesimi seçilince).
  // Arka yüz öndeyken kapak düşey ekseninde döner ve arka yüzü çizim düzlemine (z = 0) gelir: arka yüzün çizimi kapağa arkadan bakarak çizilir.
  const showBack = stage === 'draw' ? cur?.face === 'back' : simOn && simNow?.tool ? !!simNow.tool.back : !!edit.back;
  const isBack = (id: string) => form.ops.find(o => o.id === id)?.face === 'back';
  // geçişler ön yüzün çerçevesindedir: arka yüz öndeyken x aynalanır (kapak dönmüştür)
  const paths = useMemo(() => (opId && stage === 'view' && !simOn ? build.solve.passes.filter(p => p.opId === opId && !!p.back === showBack).slice(0, 700).map(p => { const o: [number, number, number][] = []; for (let i = 0; i < p.pts.length; i += 3) o.push([(showBack ? form.w - p.pts[i] : p.pts[i]) + dx, p.pts[i + 1], 0.5]); return o; }) : []), [build, opId, stage, simOn, dx, showBack, form.w]);
  return (
    <group name="form-shop">
      <group position={showBack ? [0, 0, -form.t] : [0, 0, 0]} rotation={showBack ? [0, Math.PI, 0] : [0, 0, 0]}>
        <mesh geometry={simGeo ?? geo!} position={[dx, 0, 0]} castShadow>{BAKED}</mesh>
        <DetailLines geo={simGeo ?? geo} position={[dx, 0, 0]} />
      </group>
      {/* Çizerken: eldeki kesimin gittiği çizgiler turuncu bir kuşakla belli olur; aynı çizimin öbür kesimlerinin çizgisi zaten çizimdedir. */}
      {stage === 'draw' && opId && (lines[opId] ?? []).map((a, i) => <Line key={`on-${i}`} points={liftLine(a, dx, 0.3)} color="#ea580c" lineWidth={9} transparent opacity={0.26} depthWrite={false} />)}
      {!simOn && form.ops.map(op => ((stage === 'draw' && drawing.has(op.id)) || isBack(op.id) !== showBack ? null : (lines[op.id] ?? []).map((a, i) => (
        <Line key={`${op.id}-${i}`} points={liftLine(a, dx, op.id === opId ? 0.5 : 0.35)} color={op.id === opId ? '#1d4ed8' : '#8a8279'} lineWidth={op.id === opId ? 1.6 : 1} transparent opacity={stage === 'draw' ? 0.4 : op.id === opId ? 0.85 : 0.35} />
      ))))}
      {paths.map((p, i) => <Line key={i} points={p} color="#ea580c" lineWidth={1} transparent opacity={0.5} dashed dashSize={4} gapSize={3} />)}
      {simNow?.tool && toolGeo && (
        <mesh geometry={toolGeo} position={[(simNow.tool.back ? form.w - simNow.tool.x : simNow.tool.x) + dx, simNow.tool.y, simNow.tool.z]} castShadow>{BAKED}</mesh>
      )}
    </group>
  );
};
/** Bıçak: kutusunun (çizim düzlemi) yanında dönmüş hali + eksen çizgisi + örnek kesim (bir parça levhada bıraktığı iz). */
const KnifeStage: React.FC<{ knife: FormCutter }> = ({ knife }) => {
  const lut = cutterLut(knife), ok = typeof lut !== 'string' ? lut : null, invalidate = useThree(s => s.invalidate);
  const geo = useGeo(useMemo(() => (ok ? steel(new THREE.LatheGeometry(ok.prof.map(([r, z]) => new THREE.Vector2(Math.max(0, r), z)), 48)) : null), [ok]));
  // Örnek kesim: bıçağın boyunun yarısından biraz fazlası gömülüp düz bir çizgide yürümüş hali — karşıdan bakınca kanalın kesiti görünür.
  const S = useMemo(() => (ok ? { w: Math.max(40, ok.r * 5), h: Math.max(60, ok.r * 7), t: Math.max(12, ok.top * 0.75 + 4), depth: Math.min(Math.max(12, ok.top * 0.75 + 4) - 3, ok.top * 0.6) } : null), [ok]);
  const sample = useGeo(useMemo(() => {
    if (!ok || !S) return null;
    const f = newField(S.w, S.h, S.t, Math.max(0.25, ok.r / 40)), len = S.h + 2 * ok.r;
    advanceField(f, { passes: [{ opId: 's', lut: ok, pts: new Float32Array([S.w / 2, -ok.r, -S.depth, S.w / 2, S.h + ok.r, -S.depth]), len }], lines: {}, errors: {}, length: len }, 0, Infinity);
    return meshGeometry(fieldMesh(f, 0.01));
  }, [ok, S]));
  useEffect(() => { invalidate(); }, [geo, sample, invalidate]);
  const R = ok?.r ?? knife.w / 2, gap = Math.max(10, knife.w * 0.3), x1 = knife.w / 2 + gap + R;
  return (
    <group name="form-knife">
      <Line points={[[0, -knife.h * 0.12, 0.2], [0, knife.h * 1.12, 0.2]]} color="#0f766e" lineWidth={1.4} dashed dashSize={Math.max(1, knife.h * 0.06)} gapSize={Math.max(0.6, knife.h * 0.035)} />
      {geo && <mesh geometry={geo} position={[x1, 0, 0]} castShadow>{BAKED}</mesh>}
      {/* levha yere yatık: ön yüzü yukarı bakar, kanal kameraya doğru uzanır */}
      {sample && S && (
        <>
          <mesh geometry={sample} position={[x1 + R + gap, S.t, S.h / 2]} rotation={[-Math.PI / 2, 0, 0]} castShadow>{BAKED}</mesh>
          <DetailLines geo={sample} position={[x1 + R + gap, S.t, S.h / 2]} rotation={[-Math.PI / 2, 0, 0]} />
        </>
      )}
    </group>
  );
};
export function FormShopLayer(): React.ReactElement | null {
  const edit = useForms(s => s.edit), cutters = useForms(s => s.cutters);
  if (!edit) return null;
  return edit.stage === 'knife' && edit.knife ? <KnifeStage knife={edit.knife} /> : <PanelStage edit={edit} cutters={cutters} />;
}

// ═════════════════════════════════════════ 8. SAHNEDE TIKLAYARAK YERLEŞTİRME ═════════════════════════════════════════
/** Elde form varken: sahnede tıklanan kapağa (ya da "module"de tıklanan modülün bütün önlerine) yerleşir. Esc bırakır (FormsDock). */
export function FormPaintLayer(): null {
  const gl = useThree(s => s.gl), camera = useThree(s => s.camera), scene = useThree(s => s.scene);
  const paint = useForms(s => s.paint);
  const liveRef = useRef({ camera, scene }); liveRef.current = { camera, scene };
  useEffect(() => {
    if (!paint) return;
    const el = gl.domElement, rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
    type Hit = { panelId: string | null; bodyId: string };
    let raf = 0, last: PointerEvent | null = null, down: { x: number; y: number } | null = null, hover: Hit | null = null, eatClick = false, said: string | null = null;
    const hitAt = (e: { clientX: number; clientY: number }): Hit | null => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, liveRef.current.camera);
      for (const h of rc.intersectObjects(liveRef.current.scene.children, true)) {
        if (!solidHit(h.object) || !inFocus(h.object)) continue;
        let id: string | null = null;
        for (let o: THREE.Object3D | null = h.object; o; o = o.parent) if (o.name?.startsWith('shape-')) { id = o.name.slice(6); break; }
        const t = id ? formTargetOfShape(id) : null;
        if (t && (paint.scope === 'module' || t.panel)) return { panelId: t.panel?.id ?? null, bodyId: t.bodyId };
        if (occludes(h.object)) return null;   // form almayan katı (yan panel …) arkasındaki kapağı örter
      }
      return null;
    };
    const name = paint.id ? fget().forms.find(f => f.id === paint.id)?.name ?? 'Door form' : 'Plain';
    const say = () => useAppStore.getState().setSceneExStatus({
      label: `${name} · ${paint.scope === 'module' ? 'Module' : 'Fronts'}`, type: null,
      text: paint.scope === 'module' ? 'Click a module to put the form on all its fronts' : paint.id ? 'Click a front to put the form on' : 'Click a front to make it plain',
      note: said, keys: [{ k: 'Click', t: 'apply' }, { k: 'Esc', t: 'stop' }],
    });
    const refresh = () => { el.style.cursor = hover ? 'pointer' : ''; say(); };
    const move = (e: PointerEvent) => {
      if (e.target !== el) { if (hover) { hover = null; refresh(); } return; }
      last = e;
      if (e.buttons || raf) return;
      raf = requestAnimationFrame(() => { raf = 0; if (!last) return; const t = hitAt(last), k = (x: Hit | null) => (x ? `${x.bodyId}|${x.panelId}` : ''); if (k(t) !== k(hover)) { hover = t; said = null; refresh(); } });
    };
    const pdown = (e: PointerEvent) => { down = e.target === el && e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
    const pup = (e: PointerEvent) => {
      const d = down; down = null;
      if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
      const t = hitAt(e); if (!t) return;
      eatClick = true; setTimeout(() => { eatClick = false; }, 400);
      const n = paint.scope === 'module' ? applyForm('module', paint.id, t.bodyId) : t.panelId ? putForm([t.panelId], paint.id) : 0;
      said = `✓ ${paint.scope === 'module' ? `${n} front${n === 1 ? '' : 's'}` : paint.id ? name : 'plain'}`;
      say(); kickFrames();
    };
    const click = (e: MouseEvent) => { if (eatClick && e.target === el) { eatClick = false; e.stopPropagation(); e.preventDefault(); } };
    const eat = (e: MouseEvent) => { if (e.target === el && hitAt(e)) { e.stopPropagation(); e.preventDefault(); } };
    const L: Array<[string, EventListener]> = [['pointermove', move as EventListener], ['pointerdown', pdown as EventListener], ['pointerup', pup as EventListener], ['click', click as EventListener], ['dblclick', eat as EventListener]];
    for (const [n, f] of L) window.addEventListener(n, f, true);
    refresh();
    return () => { for (const [n, f] of L) window.removeEventListener(n, f, true); cancelAnimationFrame(raf); el.style.cursor = ''; useAppStore.getState().setSceneExStatus(null); };
  }, [paint, gl]);
  return null;
}
