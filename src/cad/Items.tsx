/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   SAHNE AKSESUARLARI — sol yuvadaki "Accessories" paneli (Catalog · Handles'ın yanında) + sahnedeki yerleştirme / seçme katmanı.
   Veri, yuva çözümü, seçme hesabı ve kesiciler: ItemService.ts.
   ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
   PANEL   1 BAŞLIKLAR   kullanıcının kategorileri (çip: tık = aç · çift tık = ad · + = yeni).
           2 PARÇALAR    satırda dört kutucuk: parçanın kendi ağından çizilmiş küçük resim + adı. Tek tık = seç · çift tık = yerleştir.
           3 ALT BÖLÜM   sahnede bir parça seçiliyse ONUN kartı (yer · ölçü · hangi eksende büyür · çevir · DEĞİŞTİR · sil); değilse katalogda
                         seçili parçanın döndürülebilir önizlemesi + Place · Edit · kopya · sil.
           DÜZENLEYİCİ   New / Edit: ad · başlık · YERLEŞİM MODU (yedi resimli kart) · model dosyası (DWG · DXF · STL · STEP · OBJ …; askı
                         borusunda sol / sağ uç parçaları) + duruş · ölçü · eksen kuralları · delikler · cepler. Önizlemede delikler turuncu nokta.
   SAHNE   Çift tıklanan parçanın hayaleti imlece gelir, moduna göre yapışır:
             hacim / askı borusu  imlecin altındaki dolabın serbest hacmi (Tab = sıradaki hacim) — kapak kapalı olsa da
             yüzey                 seçilen yüz: tıkladığım panel yüzü · dolabın altı · hacmin tavanı / tabanı / solu / sağı / arkası
             çekmece               tıklanan çekmecenin kasasının içi
             modül                 zemin; duvara ve komşu dolaba yapışır (katalogdaki modül gibi)
             tezgâh                imlecin altındaki dolabın üstü (yan yana dolaplarda kesintisiz)
             duvar                 duvar yüzü, verilen yerden yükseklikte
           Tık = yerleştir · Shift + tık = art arda · R = çevir · Esc = vazgeç.
           Panel açıkken sahnedeki parçaya tık = seç (kartı altta açılır). Kendi gövdesiyle gelen parça (modül / tezgâh / duvar) modül gibi seçilir.
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei/web/Html';
import { AlertCircle, Archive, Check, Copy, CookingPot, Flower2, LampCeiling, Loader2, Pencil, Plus, RefreshCw, Repeat, RotateCw, Search, Sofa, Trash2, Upload, X } from 'lucide-react';
import { ACC_W, type CavityBox, PANEL_SLIDE, type SceneToolStatus, type Shape, ViewMode, onEngineIdle, playPanelEntrance, shapeById, useAppStore, useChrome } from './store';
import { setAccOpen, useDraft } from './Draft';
import { DockBar, P, PANEL_CSS, Section } from './DraftView';
import { MONO_FONT, UI_FONT } from './Ui';
import { type AxisDir, type Vec3, getShapeMatrix } from './Geometry';
import { ACCESSORY_ACCEPT, UNIT_FACTOR, decorThumbUrl, importAccessoryFile, onAccessoryGeometry, updateAccessoryModel } from './AccessoryService';
import { DimLabel, type OpeningFace, openingFaces, wallSnapFaces, worktopBoxes } from './Space';
import { type ModBox, rotXZ, sceneModBoxes, solvePose } from './CatalogService';
import {
  FACE_SIDES, FACE_SIDE_LABEL, ITEM_MODES, ITEM_MODE_LABEL, ITEM_MODE_SUB, SIDE_LABEL, type FaceSide, type ItemCut, type ItemFit, type ItemFits, type ItemHole, type ItemHost, type ItemMode, type ItemPend,
  type ItemPart, type ItemSlot, type PlacedItem, type SceneItem, addItemCat, bodyItemsOf, bodyRay, cancelItemPlacing, cavityHost, defaultFits, deleteItem, deleteItemCat, dropItemModels, duplicateItem,
  ITEM_GROUPS, type ItemGroup, SHELF_FITS, canSwapItem, confirmItemPend, fitSpan, groupOfCat, setFitSpan, setItemPend, solveCeilingPose, standOnItem, isGenModel, isItemBody, isReadyModel, itemCatOf, itemNaturalSize, itemParts, newItem, ownMode, patchPlaced, pickCavityAt, pickDrawerAt, pickPanelFaceAt, pickPlacedAt, pickShelfAt, placeHostedItem, placeOwnItem, rayBox, refitBodyItems, removePlaced,
  renameItemCat, resizeOwnItem, rotateItemPlacing, saveItem, setItemSide, sideAxes, slotOf, solveInSlot, solveItem, solveTopPose, axisEnds, sortedItemCats, startItemPlacing, swapPlaced, underHost, useItems, hostBodies,
} from './ItemService';
import { bodyLocalBox } from './PanelGroupService';
import { getSharedPreviewRenderer } from './PanelSchematics';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// Yerleştirme sürerken öteki sahne araçları (modül araçları, mekân, komut satırı) beklesin: katalogla aynı bayrak.
useItems.subscribe((s, o) => { if (!!s.placing !== !!o.placing) useDraft.setState({ catPlacing: !!s.placing }); });

const EASE = 'cubic-bezier(.22,1,.36,1)';
const COLS = 4, PAD = 10, GAP = 6, TILE = Math.floor((ACC_W - 2 * PAD - (COLS - 1) * GAP) / COLS);
const CSS = `
.it-root{--line:#ebe5dc}
.it-chips{flex-shrink:0;display:flex;flex-wrap:wrap;gap:5px;max-height:26%;overflow-y:auto;padding:10px ${PAD}px;border-bottom:1px solid rgba(60,50,40,.10)}
.it-chip{box-sizing:border-box;height:26px;max-width:100%;padding:0 10px;display:inline-flex;align-items:center;gap:6px;border:none;border-radius:99px;outline:none;cursor:pointer;
  background:#fdfcfa;box-shadow:0 0 0 1px var(--line);font:550 11.5px ${UI_FONT};color:#57534e;white-space:nowrap;transition:background .14s,box-shadow .14s,color .14s}
.it-chip > span{overflow:hidden;text-overflow:ellipsis}
.it-chip i{font:500 10px ${MONO_FONT};font-style:normal;color:#a39b91}
.it-chip:hover{background:#fff;box-shadow:0 0 0 1px #d9d1c5;color:#1c1917}
.it-chip.on{background:#ffeddf;color:#c2410c;font-weight:650;box-shadow:0 0 0 1.5px #ef8f50}
.it-groups{flex-shrink:0;display:grid;grid-template-columns:repeat(5,1fr);gap:5px;padding:10px ${PAD}px 0}
.it-group{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;height:46px;min-width:0;border:none;border-radius:9px;outline:none;cursor:pointer;background:#fdfcfa;box-shadow:0 0 0 1px var(--line);font:600 10px ${UI_FONT};color:#6b645b;transition:background .14s,box-shadow .14s,color .14s}
.it-group:hover{background:#fff;box-shadow:0 0 0 1px #d9d1c5;color:#1c1917}
.it-group.on{background:#ffeddf;color:#c2410c;font-weight:700;box-shadow:0 0 0 1.5px #ef8f50}
.it-find{display:flex;align-items:center;gap:5px;height:24px;width:112px;padding:0 8px;border-radius:99px;background:#fdfcfa;box-shadow:0 0 0 1px var(--line);color:#a39b91}
.it-find:focus-within{box-shadow:0 0 0 1.5px #ef8f50;color:#c2410c}
.it-find input{flex:1;min-width:0;border:none;outline:none;background:transparent;font:550 11px ${UI_FONT};color:#1c1917;padding:0}
.it-pend{display:flex;flex-direction:column;gap:6px;padding:9px;border-radius:9px;background:#fffaf5;box-shadow:0 0 0 1.5px #ef8f50}
.it-pend > b{font:650 11.5px ${UI_FONT};color:#9a3412}
.it-ok{display:flex;gap:5px;pointer-events:auto}
.it-ok button{display:flex;align-items:center;gap:5px;height:30px;padding:0 12px;border:none;border-radius:99px;cursor:pointer;font:700 12px ${UI_FONT};white-space:nowrap;background:#fff;color:#57534e;box-shadow:0 0 0 1px rgba(60,50,40,.16),0 6px 16px -6px rgba(40,30,20,.4)}
.it-ok button.pri{background:#ea580c;color:#fff;box-shadow:0 6px 16px -6px rgba(194,65,12,.8)}
.it-ok button.pri:hover{background:#c2410c}
.it-chip.on i{color:#c2410c;opacity:.75}
.it-chip input{width:120px;height:20px;border:none;outline:none;background:transparent;font:650 11.5px ${UI_FONT};color:#1c1917;padding:0}
.it-chip.add{background:transparent;box-shadow:inset 0 0 0 1px #d9d1c5;color:#8a8279;padding:0 8px}
.it-chip.add:hover{box-shadow:inset 0 0 0 1px #ea580c;color:#c2410c;background:#fffaf6}
.it-cap{flex-shrink:0;display:flex;align-items:center;gap:7px;min-height:28px;padding:4px ${PAD}px 0 ${PAD + 2}px}
.it-cap b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:700 10.5px ${UI_FONT};letter-spacing:.1em;text-transform:uppercase;color:#57514b}
.it-cap i{font:500 10px ${MONO_FONT};font-style:normal;color:#a39b91}
.it-cap .yd-ib{width:24px;height:24px;border-radius:6px}
.it-swap{flex-shrink:0;margin:8px ${PAD}px 0;padding:7px 9px;border-radius:8px;background:#fff4ea;box-shadow:0 0 0 1.5px #ea580c;color:#9a3412;font:600 11.5px ${UI_FONT};display:flex;align-items:center;gap:7px}
.it-swap button{margin-left:auto;height:24px;padding:0 9px;border:none;border-radius:6px;background:#fff;color:#9a3412;cursor:pointer;font:600 11px ${UI_FONT};box-shadow:0 0 0 1px #f0b88f}
.it-list{flex:1 1 0;min-height:${TILE + 34}px;overflow-y:auto;overflow-x:hidden;padding:4px ${PAD}px 12px}
.it-grid{display:grid;grid-template-columns:repeat(${COLS},${TILE}px);justify-content:space-between;row-gap:8px}
@keyframes itIn{0%{opacity:0;transform:translateY(8px) scale(.94)}100%{opacity:1;transform:none}}
.it-tile{display:flex;flex-direction:column;align-items:center;gap:3px;width:${TILE}px;padding:0;border:none;background:transparent;outline:none;cursor:pointer;animation:itIn .36s var(--d,0ms) ${EASE} backwards}
.it-th{position:relative;width:${TILE}px;height:${TILE}px;border-radius:8px;overflow:hidden;background:#fdfcfa;box-shadow:0 0 0 1px var(--line);transition:box-shadow .14s,background .14s,transform .22s ${EASE}}
.it-th img{position:absolute;inset:0;width:100%;height:100%;display:block}
.it-th .tag{position:absolute;left:4px;top:4px;height:14px;padding:0 5px;border-radius:99px;background:rgba(87,83,78,.82);color:#fff;font:700 8px ${UI_FONT};letter-spacing:.05em;text-transform:uppercase;display:flex;align-items:center}
.it-name{width:100%;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;text-align:center;font:550 10px ${UI_FONT};line-height:12px;color:#57534e;min-height:24px}
.it-tile:hover .it-th{background:#fff;box-shadow:0 0 0 1px #cfc6b9,0 6px 12px -8px rgba(40,30,20,.45);transform:translateY(-1px)}
.it-tile:hover .it-name{color:#1c1917}
.it-tile.sel .it-th{background:#fff7ef;box-shadow:0 0 0 1.5px #ef8f50,0 6px 14px -9px rgba(194,65,12,.55)}
.it-tile.sel .it-name{color:#c2410c;font-weight:700}
.it-tile.dim{opacity:.35;cursor:default}
.it-empty{padding:22px 8px;text-align:center;font:500 11.5px ${UI_FONT};color:#a39b91}
.it-foot{flex:0 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:10px ${PAD}px 10px;border-top:1px solid rgba(60,50,40,.12);background:#fbfaf7;display:flex;flex-direction:column;gap:7px}
.it-foot > *{flex-shrink:0}
.it-foot .yd-band small{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:550 11px ${UI_FONT};color:#5c544b}
.it-stage{position:relative;height:clamp(96px,19vh,190px);border-radius:9px;overflow:hidden;background:radial-gradient(120% 90% at 50% 38%,#ffffff 0%,#f6f2ec 62%,#efeae2 100%);box-shadow:inset 0 0 0 1px var(--line)}
.it-stage canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab;touch-action:none}
.it-stage .msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:500 11.5px ${UI_FONT};color:#a39b91;pointer-events:none}
.it-credit{font:500 9.5px ${UI_FONT};color:#8a8279;line-height:1.35}
.it-dim{position:absolute;left:7px;bottom:7px;height:20px;padding:0 8px;border-radius:99px;display:flex;align-items:center;background:rgba(255,255,255,.92);box-shadow:0 0 0 1px rgba(60,50,40,.09);font:600 10px ${MONO_FONT};color:#44403c;pointer-events:none}
.it-row{display:flex;align-items:center;gap:6px;min-width:0}
.it-row .yd-cell{flex:1}
.it-page{flex:1 1 0;min-height:120px;overflow-y:auto;overflow-x:hidden;padding-bottom:14px}
.it-modes{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.it-mode{display:flex;align-items:center;gap:8px;min-width:0;height:50px;padding:0 8px 0 6px;border:none;border-radius:9px;background:#fff;box-shadow:0 0 0 1px #e3ddd4;cursor:pointer;outline:none;text-align:left;transition:box-shadow .14s,background .14s}
.it-mode:hover{box-shadow:0 0 0 1px #c4bcb0}
.it-mode.on{background:#fffaf5;box-shadow:0 0 0 2px #ea580c}
.it-mode svg{flex-shrink:0;width:44px;height:34px;fill:none;stroke:#57534e;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.it-mode.on svg{stroke:#9a3412}
.it-mode svg .hot{stroke:#ea580c;fill:#ffd9bf}
.it-mode b{display:block;font:650 11.5px ${UI_FONT};color:#292524;line-height:13px}
.it-mode small{display:block;font:500 9.5px ${UI_FONT};color:#8a8279;line-height:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.it-mode span{min-width:0}
.it-file{display:flex;align-items:center;gap:7px;min-width:0;height:34px;padding:0 6px 0 9px;border-radius:8px;background:#fdfcfa;box-shadow:0 0 0 1px var(--line)}
.it-file.drop{box-shadow:0 0 0 1.5px #ea580c;background:#fff7ef}
.it-file b{flex-shrink:0;font:600 9.5px ${UI_FONT};letter-spacing:.06em;text-transform:uppercase;color:#8a8279;width:54px}
.it-file span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:550 11.5px ${UI_FONT};color:#3a352f}
.it-file span.none{color:#a39b91;font-weight:500}
.it-axis{display:grid;grid-template-columns:52px 1fr;gap:5px 6px;align-items:center;padding:5px 0}
.it-axis + .it-axis{border-top:1px dashed #e6e0d6}
.it-axis > b{font:650 10.5px ${UI_FONT};letter-spacing:.06em;text-transform:uppercase;color:#57514b}
.it-axis .cells{grid-column:2;display:flex;gap:5px;min-width:0}
.it-axis .cells .yd-cell{flex:1}
.it-axis .dp-seg button{height:24px;font-size:11px;padding:0 4px}
.it-hrow{display:grid;gap:4px;align-items:center;padding:2px 0}
.it-hrow select,.it-hrow input{box-sizing:border-box;width:100%;min-width:0;height:26px;border:none;outline:none;border-radius:6px;background:#fdfcfa;box-shadow:0 0 0 1px var(--line);padding:0 5px;font:600 11.5px ${MONO_FONT};color:#3a352f;text-align:right}
.it-hrow select{font-family:${UI_FONT};text-align:left;cursor:pointer}
.it-hrow input:focus,.it-hrow select:focus{box-shadow:0 0 0 1px rgba(234,88,12,.55),0 0 0 3px rgba(234,88,12,.10)}
.it-hrow.head span{font:600 9px ${UI_FONT};letter-spacing:.06em;text-transform:uppercase;color:#8a8279;text-align:right;padding-right:4px}
.it-hrow.head span:first-child{text-align:left;padding-left:2px}
.it-both{display:flex;align-items:center;justify-content:center;height:26px;border:none;border-radius:6px;background:#f3f0ea;box-shadow:0 0 0 1px #e6e1d9;color:#8a8279;font:700 10px ${UI_FONT};cursor:pointer}
.it-both.on{background:#ffeddf;color:#c2410c;box-shadow:0 0 0 1.5px #ef8f50}
.it-err{flex-shrink:0;margin:8px ${PAD}px 0;padding:7px 9px;border-radius:8px;background:#fef4f2;box-shadow:inset 0 0 0 1px #f6cfc8;font:500 11px ${UI_FONT};color:#991b1b;display:flex;gap:7px;align-items:flex-start;line-height:1.4}
.it-err button{margin-left:auto;border:none;background:transparent;color:#991b1b;cursor:pointer;padding:0;display:flex}
.it-spin{animation:itSpin .8s linear infinite}
@keyframes itSpin{to{transform:rotate(360deg)}}
.it-sides{display:grid;grid-template-columns:1fr 1fr;gap:5px}
.it-sides .dp-chip.wide{grid-column:span 2}
@media (prefers-reduced-motion: reduce){.it-tile{animation:none}}
`;
const fmt = (n: number) => String(Math.round(n * 10) / 10);
const sizeTxt = (s: Vec3) => s.map(fmt).join(' × ');
const ACC_ICON = (
  <svg width="17" height="17" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M2.6 13.4h10.8" /><path d="M4.2 13.4V8.6h7.6v4.8" /><path d="M6.4 8.6V6.2a1.6 1.6 0 0 1 3.2 0v2.4" /><circle cx="8" cy="3.2" r="1" />
  </svg>
);
/** Modun küçük resmi: dolap çizgisi + turuncu parça. */
function ModeArt({ mode }: { mode: ItemMode }) {
  const cab = <path d="M6 5h32v25H6z" />;
  return (
    <svg viewBox="0 0 44 34" aria-hidden>
      {mode === 'volume' && <>{cab}<path className="hot" d="M15 19h14v11H15z" /></>}
      {mode === 'bar' && <>{cab}<path className="hot" d="M6 11h32" strokeWidth={3} /><path d="M17 12v5M24 12v5" /></>}
      {mode === 'face' && <>{cab}<path className="hot" d="M12 5.8h20v2.6H12z" /><path d="M16 12l-2 5M22 12v6M28 12l2 5" strokeWidth={1} /></>}
      {mode === 'drawer' && <><path d="M5 10v18h34V10" /><path d="M3 10h4M37 10h4" /><path className="hot" d="M10 20h24v6H10z" /><path d="M18 20v6M26 20v6" strokeWidth={1} /></>}
      {mode === 'module' && <><path d="M2 31h40" /><path d="M4 31V16h13v15" /><path className="hot" d="M19 31V9h12v22" /><path d="M33 31V16h8" /></>}
      {mode === 'top' && <><path d="M2 31h40" /><path d="M5 31V17h34v14" /><path d="M22 17v14" /><path className="hot" d="M11 17v-7h8v7z" /></>}
      {mode === 'ceiling' && <><path d="M4 4h36" strokeWidth={2.4} /><path d="M22 5v9" /><path className="hot" d="M13 23c0-6 4-9 9-9s9 3 9 9z" /><path d="M22 25v2M15 26l-1 2M29 26l1 2" strokeWidth={1} /></>}
      {mode === 'wall' && <><path d="M8 3v28" strokeWidth={2.4} /><path d="M2 31h40" /><path className="hot" d="M9.4 9h12v10h-12z" /><path d="M28 31V19M26 21l2-2 2 2M26 29l2 2 2-2" strokeWidth={1} /></>}
    </svg>
  );
}

// ═════════════════════════════════════════ RESSAM (parçanın kendi ağından 2B görünüş: kutucuk resmi + döndürülebilir önizleme) ═════════════════════════════════════════
type Proj = (p: Vec3) => [number, number];
const _p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3();
/** Parçaları ressam sıralamasıyla tuvale çizer (W × H aygıt pikseli). `tight`: görünüşe tam sığdır; değilse saran küreye göre (döndürürken ölçek
 *  oynamaz). Döner: parça çerçevesindeki noktayı tuvale düşüren işlev (delik işaretleri için). */
function paintParts(ctx: CanvasRenderingContext2D, W: number, H: number, parts: ItemPart[], az: number, el: number, tight: boolean): Proj | null {
  const a = az * Math.PI / 180, b = el * Math.PI / 180, R = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), V = new THREE.Vector3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b));
  const U = new THREE.Vector3().crossVectors(V, R), Lg = new THREE.Vector3().copy(V).addScaledVector(U, 0.7).addScaledVector(R, -0.35).normalize();
  const total = parts.reduce((n, p) => n + Math.floor((p.geo.getIndex()?.count ?? p.geo.getAttribute('position').count) / 3), 0), step = Math.max(1, Math.ceil(total / 24000));
  const tris: number[][] = [], rgb = [178, 181, 186];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, rad = 0;
  for (const part of parts) {
    const pos = part.geo.getAttribute('position') as THREE.BufferAttribute, idx = part.geo.getIndex(), n = Math.floor((idx ? idx.count : pos.count) / 3);
    for (let t = 0; t < n; t += step) {
      for (let k = 0; k < 3; k++) { _p[k].fromBufferAttribute(pos, idx ? idx.getX(t * 3 + k) : t * 3 + k).applyMatrix4(part.m); rad = Math.max(rad, _p[k].length()); }
      const nn = _e1.subVectors(_p[1], _p[0]).cross(_e2.subVectors(_p[2], _p[0]));
      if (nn.lengthSq() < 1e-12) continue;
      nn.normalize(); if (nn.dot(V) < 0) nn.negate();
      const q = _p.map(v => [v.dot(R), v.dot(U)]);
      for (const [x, y] of q) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      tris.push([q[0][0], q[0][1], q[1][0], q[1][1], q[2][0], q[2][1], (_p[0].dot(V) + _p[1].dot(V) + _p[2].dot(V)) / 3, 0.44 + 0.56 * Math.max(0, nn.dot(Lg))]);
    }
  }
  ctx.clearRect(0, 0, W, H);
  if (!tris.length) return null;
  const pad = Math.max(6, Math.min(W, H) * 0.1);
  const s = tight ? Math.min((W - 2 * pad) / Math.max(1e-3, x1 - x0), (H - 2 * pad) / Math.max(1e-3, y1 - y0)) : (Math.min(W, H) / 2 - pad) / Math.max(1e-3, rad);
  const cx = tight ? (x0 + x1) / 2 : 0, cy = tight ? (y0 + y1) / 2 : 0, X = (x: number) => W / 2 + (x - cx) * s, Y = (y: number) => H / 2 - (y - cy) * s;
  tris.sort((m, n) => m[6] - n[6]);
  ctx.lineWidth = 0.7; ctx.lineJoin = 'round';
  for (const t of tris) {
    const c = `rgb(${Math.round(rgb[0] * t[7] + 28)},${Math.round(rgb[1] * t[7] + 28)},${Math.round(rgb[2] * t[7] + 30)})`;
    ctx.fillStyle = c; ctx.strokeStyle = c;
    ctx.beginPath(); ctx.moveTo(X(t[0]), Y(t[1])); ctx.lineTo(X(t[2]), Y(t[3])); ctx.lineTo(X(t[4]), Y(t[5])); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  return p => { const v = _e1.set(p[0], p[1], p[2]); return [X(v.dot(R)), Y(v.dot(U))]; };
}
/** KENDİ MALZEMELİ model: aynı görünüş (aynı açı, aynı ölçek) paylaşılan ekran-dışı WebGL çizicisiyle çizilip tuvale aktarılır. */
let _lookEnv: { r: THREE.WebGLRenderer; env: THREE.Texture } | null = null;
function renderParts(ctx: CanvasRenderingContext2D, W: number, H: number, parts: ItemPart[], az: number, el: number, tight: boolean): Proj | null {
  const r = getSharedPreviewRenderer(); if (!r) return null;
  if (!_lookEnv || _lookEnv.r !== r) { const pm = new THREE.PMREMGenerator(r); _lookEnv = { r, env: pm.fromScene(new RoomEnvironment(r), 0.04).texture }; pm.dispose(); }
  const a = az * Math.PI / 180, b = el * Math.PI / 180, V = new THREE.Vector3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)), R = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), U = new THREE.Vector3().crossVectors(V, R);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, rad = 0;
  for (const part of parts) {
    if (!part.geo.boundingBox) part.geo.computeBoundingBox();
    const bx = part.geo.boundingBox!;
    for (let i = 0; i < 8; i++) {
      const v = _e1.set(i & 1 ? bx.max.x : bx.min.x, i & 2 ? bx.max.y : bx.min.y, i & 4 ? bx.max.z : bx.min.z).applyMatrix4(part.m), x = v.dot(R), y = v.dot(U);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); rad = Math.max(rad, v.length());
    }
  }
  if (!(rad > 0)) return null;
  const pad = Math.max(6, Math.min(W, H) * 0.08), s = tight ? Math.min((W - 2 * pad) / Math.max(1e-3, x1 - x0), (H - 2 * pad) / Math.max(1e-3, y1 - y0)) : (Math.min(W, H) / 2 - pad) / rad;
  const cx = tight ? (x0 + x1) / 2 : 0, cy = tight ? (y0 + y1) / 2 : 0;
  const cam = new THREE.OrthographicCamera(-W / 2 / s, W / 2 / s, H / 2 / s, -H / 2 / s, 0, rad * 8);
  cam.up.copy(U); cam.position.copy(R).multiplyScalar(cx).addScaledVector(U, cy).addScaledVector(V, rad * 4); cam.lookAt(new THREE.Vector3().copy(cam.position).sub(V)); cam.updateMatrixWorld();
  const sc = new THREE.Scene(), plain = new THREE.MeshStandardMaterial({ color: '#b8bcc2', roughness: 0.5, metalness: 0.25, side: THREE.DoubleSide }), key = new THREE.DirectionalLight('#ffffff', 1.6);
  sc.environment = _lookEnv.env; key.position.copy(V).addScaledVector(U, 0.8).addScaledVector(R, -0.5); sc.add(key, new THREE.AmbientLight('#ffffff', 0.35));
  for (const part of parts) { const m = new THREE.Mesh(part.geo, part.mats ?? plain); m.matrixAutoUpdate = false; m.matrix.copy(part.m); m.frustumCulled = false; sc.add(m); }
  // Çizici ortaktır (malzeme resimleri, panel önizlemesi): ayarları iş bitince eski hâline döner.
  const was = { size: r.getSize(new THREE.Vector2()), pr: r.getPixelRatio(), tm: r.toneMapping, ex: r.toneMappingExposure, ac: r.autoClear };
  try {
    r.setPixelRatio(1); r.setSize(W, H, false); r.setRenderTarget(null); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1; r.autoClear = true; r.setClearColor(0x000000, 0);
    r.render(sc, cam);
    ctx.clearRect(0, 0, W, H); ctx.drawImage(r.domElement, 0, 0, W, H);
  } finally { r.setPixelRatio(was.pr); r.setSize(was.size.x, was.size.y, false); r.toneMapping = was.tm; r.toneMappingExposure = was.ex; r.autoClear = was.ac; plain.dispose(); }
  return p => { const v = _e1.set(p[0], p[1], p[2]); return [W / 2 + (v.dot(R) - cx) * s, H / 2 - (v.dot(U) - cy) * s]; };
}
/** Parçanın görünüşü: kendi malzemesi varsa gerçek çizim, yoksa (ya da WebGL yoksa) ressam. */
const drawParts = (ctx: CanvasRenderingContext2D, W: number, H: number, parts: ItemPart[], az: number, el: number, tight: boolean): Proj | null =>
  (parts.some(p => p.mats) ? renderParts(ctx, W, H, parts, az, el, tight) : null) ?? paintParts(ctx, W, H, parts, az, el, tight);
const VIEW = { az: 32, el: 22 };
/** Tavandaki parçaya aşağıdan bakılır. */
const elOf = (d: SceneItem): number => (d.mode === 'ceiling' ? -14 : VIEW.el);
const _thumbs = new Map<string, string>();
const shapeKey = (d: SceneItem) => JSON.stringify([d.modelId, d.leftId, d.rightId, d.turn, d.rep, d.size, d.mode]);
/** Kutucuk resmi (parça başına bir kez çizilir; model yükleniyorsa null → hazır olunca yeniden denenir). */
function itemThumbUrl(d: SceneItem): string | null {
  const key = shapeKey(d), hit = _thumbs.get(key);
  if (hit) return hit;
  const ready = d.turn.some(Boolean) ? null : decorThumbUrl(d.modelId); if (ready !== null) return ready ?? null;
  const parts = itemParts(d, d.size);
  if (!parts || typeof document === 'undefined') return null;
  const px = TILE * 2, cv = document.createElement('canvas'); cv.width = cv.height = px;
  const ctx = cv.getContext('2d'); if (!ctx) return null;
  if (!drawParts(ctx, px, px, parts, VIEW.az, elOf(d), true)) return null;
  const url = cv.toDataURL('image/png');
  if (_thumbs.size > 600) _thumbs.clear();
  _thumbs.set(key, url);
  return url;
}
/** Döndürülebilir önizleme: sürükle = çevir · çift tık = ilk açı. Delikler turuncu nokta (delme yönünde kısa çizgiyle), cepler çerçeve. */
function ItemStage({ def, marks, tick }: { def: SceneItem; marks?: boolean; tick: number }) {
  const ref = useRef<HTMLCanvasElement>(null), view = useRef({ ...VIEW, el: elOf(def) }), drag = useRef<{ x: number; y: number } | null>(null), raf = useRef(0), cur = useRef(def);
  const [ok, setOk] = useState(true);
  cur.current = def;
  const paint = () => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const c = ref.current; if (!c || c.clientWidth < 2) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr), d = cur.current;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const ctx = c.getContext('2d'), parts = itemParts(d, d.size); if (!ctx) return;
      const proj = parts ? drawParts(ctx, w, h, parts, view.current.az, view.current.el, false) : null;
      setOk(!!proj);
      if (!proj || !marks) return;
      const at = (side: AxisDir, u: number, v: number, out = 0): Vec3 => { const ax = sideAxes(side), p: Vec3 = [0, 0, 0]; p[ax.a] = ax.s * (d.size[ax.a] / 2 + out); p[ax.u] = u; p[ax.v] = v; return p; };
      const both = (side: AxisDir, on?: boolean): AxisDir[] => (on ? [side, `${side[0]}${side[1] === '+' ? '-' : '+'}` as AxisDir] : [side]);
      ctx.lineWidth = 1.4 * dpr;
      for (const c2 of d.cuts) for (const sd of both(c2.side, c2.both)) {
        const pts = c2.shape === 'circle' ? Array.from({ length: 24 }, (_, i) => [Math.cos(i / 24 * Math.PI * 2) * c2.w / 2, Math.sin(i / 24 * Math.PI * 2) * c2.w / 2]) : [[-c2.w / 2, -c2.h / 2], [c2.w / 2, -c2.h / 2], [c2.w / 2, c2.h / 2], [-c2.w / 2, c2.h / 2]];
        ctx.strokeStyle = '#0f766e'; ctx.beginPath();
        pts.forEach(([du, dv], i) => { const [x, y] = proj(at(sd, c2.u + du, c2.v + dv)); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        ctx.closePath(); ctx.stroke();
      }
      for (const hl of d.holes) for (const sd of both(hl.side, hl.both)) {
        const [x, y] = proj(at(sd, hl.u, hl.v)), [x2, y2] = proj(at(sd, hl.u, hl.v, Math.max(14, hl.depth || 18)));
        ctx.strokeStyle = '#ea580c'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.fillStyle = '#ea580c'; ctx.beginPath(); ctx.arc(x, y, 3.2 * dpr, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1 * dpr; ctx.stroke(); ctx.lineWidth = 1.4 * dpr;
      }
    });
  };
  useEffect(() => { paint(); });
  useEffect(() => { void tick; }, [tick]);
  useEffect(() => { const c = ref.current; if (!c) return; const ro = new ResizeObserver(paint); ro.observe(c); return () => { ro.disconnect(); cancelAnimationFrame(raf.current); raf.current = 0; }; }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <canvas ref={ref} data-touch-pad data-item-stage={def.id} title="Drag to turn · double-click to reset"
        onPointerDown={e => { if (e.button !== 0) return; drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={e => { const d = drag.current; if (!d) return; view.current = { az: view.current.az - (e.clientX - d.x) * 0.6, el: Math.max(-80, Math.min(88, view.current.el + (e.clientY - d.y) * 0.45)) }; drag.current = { x: e.clientX, y: e.clientY }; paint(); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onDoubleClick={e => { e.stopPropagation(); view.current = { ...VIEW }; paint(); }} />
      {!ok && <span className="msg">Loading the model…</span>}
    </>
  );
}

// ═════════════════════════════════════════ KÜÇÜK PARÇALAR (sayı hücresi · eksen kuralları · delik / cep satırları) ═════════════════════════════════════════
function Num({ value, onCommit, min = -1e5, max = 1e5, w = 44, title, data, disabled }: { value: number; onCommit: (v: number) => void; min?: number; max?: number; w?: number | string; title?: string; data?: string; disabled?: boolean }) {
  const [t, setT] = useState<string | null>(null);
  const commit = () => { if (t == null) return; const v = Number(t.replace(',', '.')); setT(null); if (t.trim() && Number.isFinite(v)) onCommit(Math.min(max, Math.max(min, Math.round(v * 10) / 10))); };
  return <input value={t ?? fmt(value)} inputMode="decimal" spellCheck={false} disabled={disabled} title={title} data-item-num={data} style={{ width: w }} onChange={e => setT(e.target.value)} onFocus={e => e.target.select()} onBlur={commit}
    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setT(null); } }} />;
}
const Cell = ({ label, unit = 'mm', title, children }: { label: string; unit?: string | null; title?: string; children: React.ReactNode }) =>
  <label className="yd-cell" title={title}><span className="yd-lab">{label}</span>{children}{unit && <span className="yd-unit">{unit}</span>}</label>;
const AXIS_NAME: Record<'in' | 'on', [string, string, string]> = { in: ['Width', 'Height', 'Depth'], on: ['Along', 'Stand-out', 'Across'] };
const AT_NAME: Record<'in' | 'on', Array<[string, string, string]>> = {
  in: [['Left', 'Centre', 'Right'], ['Bottom', 'Centre', 'Top'], ['Back', 'Centre', 'Front']],
  on: [['Start', 'Centre', 'End'], ['On it', 'Centre', 'Far'], ['Start', 'Centre', 'End']],
};
/** EKSEN KURALLARI: her eksen ya ALANI DOLDURUR (iki yandan pay) ya da SABİT ölçüdedir (hangi uca · ne kadar mesafe). */
function FitRows({ fits, size, mode, onFit, onSize, id, ends }: { fits: ItemFits; size: Vec3; mode: ItemMode; onFit: (i: number, p: Partial<ItemFit>) => void; onSize: (i: number, v: number) => void; id: string;
  /** yerleşmiş parçada eksenlerin gerçek uçları (sol / sağ · alt / üst · arka / ön) */ ends?: Array<[string, string]> }) {
  const k = mode === 'face' ? 'on' : 'in';
  return (
    <div data-item-fits={id}>
      {[0, 1, 2].map(i => {
        const f = fits[i], e = ends?.[i], names: [string, string, string] = e ? [k === 'on' && i === 1 ? 'On it' : e[0], 'Centre', k === 'on' && i === 1 ? 'Far' : e[1]] : AT_NAME[k][i];
        return (
          <div key={i} className="it-axis" data-item-axis={i}>
            <b>{AXIS_NAME[k][i]}</b>
            <div className="dp-seg" role="radiogroup">
              <button type="button" role="radio" aria-checked={f.grow} className={f.grow ? 'on' : ''} onClick={() => onFit(i, { grow: true })} title="It grows and shrinks with the space it sits in" data-fit="grow">Fills the space</button>
              <button type="button" role="radio" aria-checked={!f.grow} className={f.grow ? '' : 'on'} onClick={() => onFit(i, { grow: false })} title="It keeps its own size" data-fit="fixed">Fixed size</button>
            </div>
            {f.grow ? (
              <div className="cells">
                <Cell label="Gap" title="Space left on both ends (mm)"><Num value={f.gap} min={0} max={2000} onCommit={v => onFit(i, { gap: v })} /></Cell>
                <Cell label="Shift" title="Moves it off the middle (mm)"><Num value={f.off} onCommit={v => onFit(i, { off: v })} /></Cell>
              </div>
            ) : <>
              <span />
              <div className="dp-seg" role="radiogroup" data-item-at={i}>
                {([-1, 0, 1] as const).map((a, n) => <button key={a} type="button" role="radio" aria-checked={f.at === a} className={f.at === a ? 'on' : ''} onClick={() => onFit(i, { at: a })}>{names[n]}</button>)}
              </div>
              <div className="cells">
                <Cell label="Size"><Num value={size[i]} min={1} max={20000} onCommit={v => onSize(i, v)} /></Cell>
                <Cell label={f.at === 0 ? 'Shift' : 'Offset'} title={f.at === 0 ? 'Moves it off the middle (mm)' : `Distance from the ${names[f.at < 0 ? 0 : 2].toLowerCase()} (mm)`}><Num value={f.off} onCommit={v => onFit(i, { off: v })} /></Cell>
              </div>
            </>}
          </div>
        );
      })}
    </div>
  );
}
const SIDE_OPTS: AxisDir[] = ['x-', 'x+', 'y-', 'y+', 'z-', 'z+'];
const SideSelect = ({ value, onChange }: { value: AxisDir; onChange: (s: AxisDir) => void }) =>
  <select value={value} onChange={e => onChange(e.target.value as AxisDir)} title="Which side of the accessory it leaves from — it goes into the panel that side touches">{SIDE_OPTS.map(s => <option key={s} value={s}>{SIDE_LABEL[s]}</option>)}</select>;
const uvTitle = (side: AxisDir, which: 'u' | 'v') => {
  const ax = sideAxes(side), name = ['width', 'height', 'depth'][which === 'u' ? ax.u : ax.v];
  return `From the middle of that side, along the ${name} (mm)`;
};
function HoleRows({ holes, onChange }: { holes: ItemHole[]; onChange: (l: ItemHole[]) => void }) {
  const set = (i: number, p: Partial<ItemHole>) => onChange(holes.map((h, k) => (k === i ? { ...h, ...p } : h)));
  const cols = { gridTemplateColumns: '70px repeat(4,minmax(0,1fr)) 30px 26px' };
  return (
    <div data-item-holes="">
      {holes.length > 0 && <div className="it-hrow head" style={cols}><span>Side</span><span>Across</span><span>Up</span><span>Ø</span><span title="0 = right through the panel">Depth</span><span title="Also on the opposite side">Both</span><span /></div>}
      {holes.map((h, i) => (
        <div key={h.id} className="it-hrow" style={cols} data-item-hole={i + 1}>
          <SideSelect value={h.side} onChange={side => set(i, { side })} />
          <Num value={h.u} w="100%" title={uvTitle(h.side, 'u')} onCommit={u => set(i, { u })} /><Num value={h.v} w="100%" title={uvTitle(h.side, 'v')} onCommit={v => set(i, { v })} />
          <Num value={h.d} w="100%" min={0.5} max={200} title="Diameter (mm)" onCommit={d => set(i, { d })} /><Num value={h.depth} w="100%" min={0} max={200} title="Depth (mm) — 0 = right through the panel it touches" onCommit={depth => set(i, { depth })} />
          <button type="button" className={`it-both${h.both ? ' on' : ''}`} aria-pressed={!!h.both} onClick={() => set(i, { both: !h.both })} title="Also on the opposite side (mirrored) — for the two ends of a rail">2×</button>
          <button type="button" className="yd-ib" style={{ width: 26, height: 26 }} onClick={() => onChange(holes.filter((_, k) => k !== i))} title="Remove this hole"><Trash2 size={12} strokeWidth={2} /></button>
        </div>
      ))}
      <button type="button" className="yd-btn sec" style={{ marginTop: 5, height: 26 }} data-item-addhole="" onClick={() => { const l = holes[holes.length - 1]; onChange([...holes, { id: `ih-${Date.now().toString(36)}-${holes.length}`, side: l?.side ?? 'x-', u: 0, v: 0, d: l?.d ?? 5, depth: l?.depth ?? 12 }]); }}>
        <Plus size={13} strokeWidth={2.2} />Add a hole</button>
    </div>
  );
}
function CutRows({ cuts, onChange }: { cuts: ItemCut[]; onChange: (l: ItemCut[]) => void }) {
  const set = (i: number, p: Partial<ItemCut>) => onChange(cuts.map((c, k) => (k === i ? { ...c, ...p } : c)));
  const cols = { gridTemplateColumns: '58px 62px repeat(5,minmax(0,1fr)) 26px' };
  return (
    <div data-item-cuts="">
      {cuts.length > 0 && <div className="it-hrow head" style={cols}><span>Side</span><span style={{ textAlign: 'left' }}>Shape</span><span>Across</span><span>Up</span><span>W / Ø</span><span>H</span><span title="0 = right through the panel">Depth</span><span /></div>}
      {cuts.map((c, i) => (
        <div key={c.id} className="it-hrow" style={cols} data-item-cut={i + 1}>
          <SideSelect value={c.side} onChange={side => set(i, { side })} />
          <select value={c.shape} onChange={e => set(i, { shape: e.target.value as ItemCut['shape'] })}><option value="rect">Rectangle</option><option value="circle">Circle</option></select>
          <Num value={c.u} w="100%" title={uvTitle(c.side, 'u')} onCommit={u => set(i, { u })} /><Num value={c.v} w="100%" title={uvTitle(c.side, 'v')} onCommit={v => set(i, { v })} />
          <Num value={c.w} w="100%" min={1} max={5000} title={c.shape === 'circle' ? 'Diameter (mm)' : 'Width (mm)'} onCommit={w => set(i, { w })} />
          <Num value={c.h} w="100%" min={1} max={5000} disabled={c.shape === 'circle'} title="Height (mm)" onCommit={h => set(i, { h })} />
          <Num value={c.depth} w="100%" min={0} max={200} title="Depth (mm) — 0 = right through the panel it touches" onCommit={depth => set(i, { depth })} />
          <button type="button" className="yd-ib" style={{ width: 26, height: 26 }} onClick={() => onChange(cuts.filter((_, k) => k !== i))} title="Remove this shape"><Trash2 size={12} strokeWidth={2} /></button>
        </div>
      ))}
      <button type="button" className="yd-btn sec" style={{ marginTop: 5, height: 26 }} data-item-addcut="" onClick={() => onChange([...cuts, { id: `ic-${Date.now().toString(36)}-${cuts.length}`, side: cuts[cuts.length - 1]?.side ?? 'z-', shape: 'rect', u: 0, v: 0, w: 60, h: 60, depth: 12 }])}>
        <Plus size={13} strokeWidth={2.2} />Add a shape</button>
    </div>
  );
}
/** Model dosyası yuvası: tıkla ya da dosyayı üstüne bırak. */
function FileSlot({ label, modelId, onModel, hint }: { label: string; modelId: string | null | undefined; onModel: (id: string | null) => void; hint: string }) {
  const model = useAppStore(s => (modelId ? s.accessoryModels.find(m => m.id === modelId) ?? null : null));
  const ready = isReadyModel(modelId);
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [over, setOver] = useState(false), inp = useRef<HTMLInputElement>(null);
  const take = async (f: File | undefined | null) => {
    if (!f || busy) return;
    setBusy(true); setErr(null);
    try { onModel((await importAccessoryFile(f)).id); } catch (e) { setErr((e as Error)?.message || 'The file could not be read'); } finally { setBusy(false); }
  };
  return (
    <>
      <div className={`it-file${over ? ' drop' : ''}`} data-item-file={label} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files?.[0]); }}>
        <b>{label}</b>
        <span className={model || ready ? undefined : 'none'} title={model ? `${model.source ?? model.fileName}${model.note ? ` — ${model.note}` : ''}` : ready ? 'Comes with Yago' : hint}>{busy ? 'Reading the file…' : model ? (model.source ?? model.fileName) : ready ? 'Ready model' : hint}</span>
        {busy && <Loader2 size={14} strokeWidth={2.2} className="it-spin" style={{ color: P.accent }} />}
        {model && !busy && <select value={model.unit} title="Unit of the file" style={{ border: 'none', background: 'transparent', font: `600 11px ${UI_FONT}`, color: '#57534e', cursor: 'pointer', outline: 'none' }}
          onChange={e => void updateAccessoryModel(model.id, { unit: e.target.value as keyof typeof UNIT_FACTOR })}>{Object.keys(UNIT_FACTOR).map(u => <option key={u} value={u}>{u}</option>)}</select>}
        {(model || ready) && !busy && <button type="button" className="yd-ib" style={{ width: 26, height: 26 }} onClick={() => onModel(null)} title="Take the file off"><X size={13} strokeWidth={2.2} /></button>}
        <button type="button" className="yd-btn sec" style={{ height: 26, padding: '0 8px' }} disabled={busy} onClick={() => inp.current?.click()} title="GLB · FBX come with their own colours and materials · DWG · DXF · STL · STEP · OBJ …"><Upload size={12} strokeWidth={2.2} />{model || ready ? 'Change' : 'File'}</button>
        <input ref={inp} type="file" accept={ACCESSORY_ACCEPT} style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void take(f); }} />
      </div>
      {err && <div className="it-err" role="alert" style={{ margin: '5px 0 0' }}><AlertCircle size={13} strokeWidth={2.2} /><span>{err}</span><button onClick={() => setErr(null)} aria-label="Dismiss"><X size={13} strokeWidth={2.2} /></button></div>}
    </>
  );
}

/** Ankastre payı hücreleri (yalnız hacim modu). */
const LIP_ROWS: Array<['x' | 'z' | 'b' | 't', string, string]> = [
  ['x', 'Front · sides', 'Built-in appliance: how much its front is wider than its body on each side — that part covers the edges of the cabinet (mm)'],
  ['z', 'Sticks out', 'How much of its depth stays in front of the cabinet, handle included (mm)'],
  ['b', 'Front · below', 'How much its front hangs below its body (mm)'], ['t', 'Front · above', 'How much its front rises above its body (mm)'],
];
// ═════════════════════════════════════════ DÜZENLEYİCİ (New / Edit) ═════════════════════════════════════════
function ItemEditor({ draft, setDraft, tick }: { draft: SceneItem; setDraft: (d: SceneItem) => void; tick: number }) {
  const cats = useItems(s => s.cats), set = (p: Partial<SceneItem>) => setDraft({ ...draft, ...p });
  const natural = itemNaturalSize(draft), own = ownMode(draft.mode), bar = draft.mode === 'bar';
  // Model gelince / dönünce ölçü modelden alınır (kullanıcı sonra değiştirebilir).
  const key = `${draft.modelId}|${draft.leftId}|${draft.rightId}|${draft.turn.join(',')}|${natural?.join(',')}`, last = useRef(key);
  useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    if (natural) setDraft({ ...draft, size: natural });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const setMode = (mode: ItemMode) => { if (mode !== draft.mode) setDraft({ ...draft, mode, fit: defaultFits(mode), elev: mode === 'wall' ? (draft.elev || 1200) : draft.elev, rep: mode === 'bar' && !draft.modelId ? 'cylX' : draft.rep }); };
  const turn = (i: number) => set({ turn: draft.turn.map((v, k) => (k === i ? (v + 1) % 4 : v)) as Vec3 });
  const setSize = (i: number, v: number) => set({ size: draft.size.map((x, k) => (k === i ? v : x)) as Vec3 });
  return (
    <div className="it-page dp-scroll" data-item-editor={draft.id}>
      <div style={{ padding: `10px ${PAD}px 0` }}>
        <div className="it-stage"><ItemStage def={draft} marks tick={tick} /><span className="it-dim">{sizeTxt(draft.size)} mm</span></div>
      </div>
      <Section title="Accessory">
        <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 6 }}>
          <label className="yd-cell txt"><span className="yd-lab">Name</span><input className="txt" autoFocus value={draft.name} maxLength={60} spellCheck={false} data-item-name="" onChange={e => set({ name: e.target.value })} onFocus={e => e.target.select()} /></label>
          <label className="yd-cell txt" title="Heading it is listed under"><span className="yd-lab">Heading</span>
            <select value={itemCatOf(draft, cats)} onChange={e => set({ cat: e.target.value })} data-item-cat="">{sortedItemCats(cats).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        </div>
      </Section>
      <Section title="Where does it go">
        <div className="it-modes" role="radiogroup" data-item-modes={draft.mode}>
          {ITEM_MODES.map(m => (
            <button key={m} type="button" role="radio" aria-checked={draft.mode === m} className={`it-mode${draft.mode === m ? ' on' : ''}`} onClick={() => setMode(m)} data-item-mode={m} title={`${ITEM_MODE_LABEL[m]} — ${ITEM_MODE_SUB[m]}`}>
              <ModeArt mode={m} /><span><b>{ITEM_MODE_LABEL[m]}</b><small>{ITEM_MODE_SUB[m]}</small></span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Model">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <FileSlot label={bar ? 'Middle' : 'File'} modelId={draft.modelId} onModel={id => set({ modelId: id })} hint={bar ? 'the part that stretches — DWG · GLB · STL …' : 'no file — a plain shape · DWG · GLB · STL …'} />
          {bar && <FileSlot label="Left end" modelId={draft.leftId} onModel={id => set({ leftId: id })} hint="end piece on the left — optional" />}
          {bar && <FileSlot label="Right end" modelId={draft.rightId} onModel={id => set({ rightId: id })} hint={draft.leftId ? 'empty = the left end, mirrored' : 'end piece on the right — optional'} />}
          <div className="it-row">
            {isGenModel(draft.modelId) ? <span className="it-credit" style={{ padding: '2px' }}>Built to its size — change the size and its compartments, ribs or frame are laid out again</span> : draft.modelId ? <>
              <span className="yd-lab" style={{ flex: 'none' }}>Turn it</span>
              {(['X', 'Y', 'Z'] as const).map((l, i) => <button key={l} type="button" className="dp-chip" style={{ flex: 1, justifyContent: 'center' }} onClick={() => turn(i)} title={`Quarter turn around ${l} — until it stands the way it will be fitted`} data-item-turn={l}><RotateCw size={13} strokeWidth={2} />{l}</button>)}
            </> : (
              <label className="yd-cell txt" style={{ flex: 1 }} title="Shape shown while there is no model file"><span className="yd-lab">Plain shape</span>
                <select value={draft.rep} onChange={e => set({ rep: e.target.value as SceneItem['rep'] })}><option value="box">Box</option><option value="cylX">Tube — lying</option><option value="cylY">Disc — flat</option><option value="cylZ">Disc — facing you</option></select></label>
            )}
          </div>
        </div>
      </Section>
      <Section title="Size">
        <div className="it-row" data-item-size="">
          <Cell label="W" title="Width, left to right (mm)"><Num value={draft.size[0]} min={1} max={20000} data="W" onCommit={v => setSize(0, v)} /></Cell>
          <Cell label="H" title={draft.mode === 'face' ? 'How far it stands out of the surface (mm)' : 'Height (mm)'}><Num value={draft.size[1]} min={1} max={20000} data="H" onCommit={v => setSize(1, v)} /></Cell>
          <Cell label="D" title="Depth, back to front (mm)"><Num value={draft.size[2]} min={1} max={20000} data="D" onCommit={v => setSize(2, v)} /></Cell>
          {natural && natural.some((v, i) => Math.abs(v - draft.size[i]) > 0.05) && <button type="button" className="yd-ib" onClick={() => set({ size: natural })} title={`Back to the size of the model: ${sizeTxt(natural)}`}><RefreshCw size={13} strokeWidth={2} /></button>}
        </div>
        {draft.mode === 'volume' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 6 }} data-item-lip="">
            {LIP_ROWS.map(([k, label, title]) => <Cell key={k} label={label} title={title}><Num value={draft.lip?.[k] ?? 0} min={0} max={300} data={`lip-${k}`} onCommit={v => set({ lip: { ...(draft.lip ?? { x: 0, b: 0, t: 0, z: 0 }), [k]: v } })} /></Cell>)}
          </div>
        )}
        {draft.mode === 'wall' && <div className="it-row" style={{ marginTop: 6 }}><Cell label="From the floor" title="Height of its bottom above the floor when it is placed (mm)"><Num value={draft.elev} min={0} max={6000} data="elev" onCommit={elev => set({ elev })} /></Cell></div>}
      </Section>
      {!own && (
        <Section title="How it sits in its place">
          <FitRows id={draft.id} fits={draft.fit} size={draft.size} mode={draft.mode} onSize={setSize} onFit={(i, p) => set({ fit: draft.fit.map((f, k) => (k === i ? { ...f, ...p } : f)) as ItemFits })} />
        </Section>
      )}
      <Section title="Holes" count={draft.holes.length || undefined}>
        <HoleRows holes={draft.holes} onChange={holes => set({ holes })} />
      </Section>
      <Section title="Cut-out shapes" count={draft.cuts.length || undefined}>
        <CutRows cuts={draft.cuts} onChange={cuts => set({ cuts })} />
      </Section>
    </div>
  );
}

// ═════════════════════════════════════════ YERLEŞMİŞ PARÇANIN KARTI ═════════════════════════════════════════
function PlacedCard({ body, it, swapping, onSwap }: { body: Shape; it: PlacedItem; swapping: boolean; onSwap: (on: boolean) => void }) {
  const own = it.host.kind === 'own', fits = it.fit ?? it.def.fit, lib = useItems(s => s.list.find(x => x.id === it.itemId) ?? null), [sure, setSure] = useState(false);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 3200); return () => clearTimeout(t); }, [sure]);
  const patch = (fn: (p: PlacedItem) => PlacedItem) => patchPlaced(body.id, it.id, fn), sol = own ? null : solveItem(body, it);
  const h = it.host, where = h.kind === 'own' ? (it.def.mode === 'wall' ? 'on the wall' : it.def.mode === 'ceiling' ? 'on the ceiling' : it.def.mode === 'top' ? 'on the worktop' : 'on the floor') : h.kind === 'drawer' ? 'in a drawer' : h.side === 'under' ? 'under the cabinet' : h.side ? 'on a surface' : 'in a cabinet';
  const stale = !!lib && (lib.updatedAt ?? lib.createdAt) !== (it.def.updatedAt ?? it.def.createdAt);
  return (
    <div data-item-placed={it.id} style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      <div className="yd-band">
        <span className="yd-band-t" style={{ flexShrink: 0 }}>In the scene</span><small title={it.def.name}>{it.def.name} · {where}</small>
        <span style={{ flex: 1 }} />
        <button type="button" className="yd-btn sec del" style={{ height: 22, padding: '0 8px', fontSize: 11, ...(sure ? { color: '#b91c1c', background: '#fef4f2', boxShadow: '0 0 0 1px #f1c7bd' } : {}) }} data-item-remove=""
          onClick={() => (sure ? removePlaced(body.id, it.id) : setSure(true))} title="Take it out of the scene"><Trash2 size={11} strokeWidth={2.2} />{sure ? 'Sure?' : 'Remove'}</button>
      </div>
      <div className="it-row">
        <button type="button" className={`dp-chip${swapping ? ' on' : ''}`} style={{ flex: 1.4 }} aria-pressed={swapping} onClick={() => onSwap(!swapping)} data-item-swap="" title="Put another accessory in its place — then click it in the list above"><Repeat size={14} strokeWidth={2} />Replace it</button>
        <button type="button" className="dp-chip" style={{ flex: 1 }} data-item-spin="" title="Quarter turn"
          onClick={() => { if (own) useAppStore.getState().updateShape(body.id, { rotation: [body.rotation[0], body.rotation[1] + Math.PI / 2, body.rotation[2]] }); else patch(p => ({ ...p, spin: ((p.spin ?? 0) + 1) % 4 })); }}><RotateCw size={14} strokeWidth={2} />Turn 90°</button>
        {stale && lib && <button type="button" className="yd-ib" data-item-refresh="" onClick={() => void swapPlaced(body.id, it.id, lib)} title="The catalog entry has changed since — bring this one up to date"><RefreshCw size={14} strokeWidth={2} /></button>}
      </div>
      {own ? (
        <>
          <div className="it-row" data-item-ownsize="">
            {(['W', 'H', 'D'] as const).map((l, i) => <Cell key={l} label={l}><Num value={Number(body.parameters?.[['width', 'height', 'depth'][i]]) || it.def.size[i]} min={1} max={20000} data={`own${l}`}
              onCommit={v => { const s = [0, 1, 2].map(k => Number(body.parameters?.[['width', 'height', 'depth'][k]]) || it.def.size[k]) as Vec3; s[i] = v; void resizeOwnItem(body.id, s); }} /></Cell>)}
          </div>
          <div className="it-row">
            <Cell label="From the floor" title="Height of its bottom above the floor (mm)"><Num value={body.position[1]} min={-1000} max={6000} data="ownElev" onCommit={v => useAppStore.getState().updateShape(body.id, { position: [body.position[0], v, body.position[2]] })} /></Cell>
          </div>
        </>
      ) : (
        <FitRows id={it.id} fits={fits} size={it.def.size} mode={it.def.mode} ends={sol ? sol.f.map(d => axisEnds(body, d)) : undefined}
          onFit={(i, p) => patch(q => ({ ...q, fit: (q.fit ?? q.def.fit).map((f, k) => (k === i ? { ...f, ...p } : f)) as ItemFits }))}
          onSize={(i, v) => patch(q => ({ ...q, def: { ...q.def, size: q.def.size.map((x, k) => (k === i ? v : x)) as Vec3 } }))} />
      )}
    </div>
  );
}

// ═════════════════════════════════════════ PANEL ═════════════════════════════════════════
function RenameInput({ value, onDone }: { value: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(value);
  return <input autoFocus value={v} maxLength={40} spellCheck={false} onChange={e => setV(e.target.value)} onClick={e => e.stopPropagation()} onFocus={e => e.target.select()} onBlur={() => onDone(v)}
    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); onDone(null); } }} />;
}
const GROUP_ICON: Record<ItemGroup, typeof Sofa> = { cabinet: Archive, kitchen: CookingPot, furniture: Sofa, decor: Flower2, room: LampCeiling };
/** Onay bekleyen yüzey parçasının ölçüleri (sahnedeki etiketlerle aynı): kenarlara uzaklık + boy → Place. */
function PendCard({ item, pend }: { item: SceneItem; pend: ItemPend }) {
  const body = useAppStore(s => shapeById(pend.shapeId, s.shapes) ?? null); if (!body) return null;
  const def = { ...item, size: pend.size }, slot = { box: pend.host.box, f: pend.host.f }, sol = solveInSlot(def, slot, pend.fit, pend.spin);
  const set = (i: number, k: 'a' | 'len' | 'b', v: number) => { const r = setFitSpan(def, slot, pend.fit, pend.spin, i, k, v); setItemPend({ ...pend, ...r }); };
  const long = canResizeLong(item);
  return (
    <div className="it-pend" data-item-pend="">
      <b>Set the distances, then Place</b>
      {[0, 2].map(i => { const e = axisEnds(body, sol.f[i]), s = fitSpan(def, slot, pend.fit, pend.spin, i); return (
        <div key={i} className="it-row">
          <Cell label={e[0]} unit={long ? null : 'mm'} title={`Distance from the ${e[0].toLowerCase()} edge (mm)`}><Num value={s.a} min={0} max={20000} data={`pend${i}a`} onCommit={v => set(i, 'a', v)} /></Cell>
          {long && <Cell label={i ? 'Width' : 'Length'} unit={null}><Num value={s.len} min={1} max={20000} w={34} data={`pend${i}len`} onCommit={v => set(i, 'len', v)} /></Cell>}
          <Cell label={e[1]} unit={long ? null : 'mm'} title={`Distance from the ${e[1].toLowerCase()} edge (mm)`}><Num value={s.b} min={0} max={20000} data={`pend${i}b`} onCommit={v => set(i, 'b', v)} /></Cell>
        </div>); })}
      {long && <div className="dp-seg" role="radiogroup">
        <button type="button" role="radio" aria-checked={pend.fit[0].grow} className={pend.fit[0].grow ? 'on' : ''} onClick={() => { const s = fitSpan(def, slot, pend.fit, pend.spin, 0); setItemPend({ ...pend, fit: [{ grow: true, at: 0, gap: Math.max(0, (s.a + s.b) / 2), off: (s.a - s.b) / 2 }, pend.fit[1], pend.fit[2]] }); }} title="It grows and shrinks with the panel; the end distances stay">Grows with the panel</button>
        <button type="button" role="radio" aria-checked={!pend.fit[0].grow} className={pend.fit[0].grow ? '' : 'on'} onClick={() => { const s = fitSpan(def, slot, pend.fit, pend.spin, 0); setItemPend({ ...pend, size: [s.len, pend.size[1], pend.size[2]], fit: [{ grow: false, at: -1, gap: 0, off: s.a }, pend.fit[1], pend.fit[2]] }); }} title="Its length stays as it is">Fixed length</button>
      </div>}
      <div className="it-row">
        <button type="button" className="yd-btn sec" style={{ flex: 1, justifyContent: 'center' }} onClick={() => setItemPend(null)} data-item-pend-back=""><X size={13} strokeWidth={2.4} />Pick again</button>
        <button type="button" className="yd-btn pri" style={{ flex: 1.4, justifyContent: 'center' }} onClick={() => confirmItemPend()} data-item-pend-ok=""><Check size={14} strokeWidth={2.6} />Place</button>
      </div>
    </div>
  );
}
export const ItemsDock: React.FC = () => {
  const open = useDraft(s => s.accOpen), drawer = useAppStore(s => !!s.drawerEdit), chromeBottom = useChrome().bottom;
  const { loaded, cats, list, openCat, selId, placing, picked, side, elev, err } = useItems();
  // Sahnede seçili parça: kendi gövdesiyle gelen (modül olarak seçili) ya da dolabın içinde tıklanan.
  const selBody = useAppStore(s => { const b = shapeById(s.selectedShapeId, s.shapes); return b && isItemBody(b) ? b : null; });
  const hostBody = useAppStore(s => (picked ? shapeById(picked.shapeId, s.shapes) ?? null : null));
  const [draft, setDraft] = useState<SceneItem | null>(null), [renCat, setRenCat] = useState<string | null>(null), [sure, setSure] = useState(false), [swap, setSwap] = useState(false), [tick, setTick] = useState(0), [saving, setSaving] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null), was = useRef(open), orig = useRef<Array<string | null | undefined>>([]);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 3200); return () => clearTimeout(t); }, [sure]);
  const modelsOf = (d: SceneItem | null) => (d ? [d.modelId, d.leftId, d.rightId] : []);
  const closeDraft = async (keep: SceneItem | null) => { const d = draft; setDraft(null); await dropItemModels([...modelsOf(d), ...orig.current].filter(id => !modelsOf(keep).includes(id))); };
  useEffect(() => {
    if (open && !was.current) playPanelEntrance(rootRef.current);
    if (!open && was.current) { cancelItemPlacing(); setSwap(false); setRenCat(null); useItems.setState({ picked: null }); if (draft) void closeDraft(null); }
    was.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => { if (drawer && open) setAccOpen(false); }, [drawer, open]);
  const target = hostBody && picked ? { body: hostBody, it: bodyItemsOf(hostBody).find(p => p.id === picked.id) ?? null } : selBody ? { body: selBody, it: bodyItemsOf(selBody)[0] ?? null } : null;
  useEffect(() => { if (picked && !target?.it) useItems.setState({ picked: null }); }, [picked, target?.it]);
  useEffect(() => { if (!target?.it && swap) setSwap(false); }, [target?.it, swap]);
  const [find, setFind] = useState(''), group = groupOfCat(cats.find(c => c.id === openCat)), q = find.trim().toLowerCase();
  const all = useMemo(() => sortedItemCats(cats), [cats]), sc = useMemo(() => all.filter(c => groupOfCat(c) === group), [all, group]);
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const it of list) { const c = itemCatOf(it, cats); m.set(c, (m.get(c) ?? 0) + 1); } return m; }, [list, cats]);
  const shown = useMemo(() => list.filter(x => (q ? q.split(/\s+/).every(w => `${x.name} ${cats.find(c => c.id === x.cat)?.name ?? ''}`.toLowerCase().includes(w)) : itemCatOf(x, cats) === openCat)).sort((a, b) => a.createdAt - b.createdAt).slice(0, 240), [list, cats, openCat, q]);
  if (drawer) return null;

  const sel = list.find(x => x.id === selId) ?? null, cur = cats.find(c => c.id === openCat) ?? null, pm = placing?.item ?? null;
  const edit = (d: SceneItem) => { cancelItemPlacing(); setSwap(false); orig.current = modelsOf(list.find(x => x.id === d.id) ?? null); setDraft(d); };
  const save = async () => {
    if (!draft || saving) return;
    setSaving(true);
    try { const kept = await saveItem({ ...draft, name: draft.name.trim() || ITEM_MODE_LABEL[draft.mode] }); await closeDraft(kept); } finally { setSaving(false); }
  };
  const pick = (it: SceneItem) => {
    const t = target;
    if (swap && t?.it) { if (canSwapItem(t.it, it)) { setSwap(false); void swapPlaced(t.body.id, t.it.id, it); } return; }
    useItems.setState({ selId: it.id });
  };
  const barName = draft ? (list.some(x => x.id === draft.id) ? 'Edit accessory' : 'New accessory') : pm ? 'Place' : 'Accessories';

  return (
    <div ref={rootRef} className="dp-root it-root" data-items-panel="" style={{
      position: 'absolute', top: 0, left: 0, bottom: chromeBottom, width: ACC_W, zIndex: open ? 37 : 34, pointerEvents: 'none',
      transform: open ? 'translateX(0)' : `translateX(-${ACC_W}px)`, transition: `transform ${PANEL_SLIDE}`,
    }}>
      <style>{PANEL_CSS}{CSS}</style>
      <div style={{
        position: 'relative', display: 'flex', flexDirection: 'column', height: '100%', background: P.bg, borderRight: `1px solid ${P.border}`, pointerEvents: 'auto',
        boxShadow: open ? '4px 0 18px -8px rgba(40,30,20,0.12),1px 0 2px rgba(40,30,20,0.06)' : 'none', visibility: open ? 'visible' : 'hidden', transition: open ? undefined : 'visibility 0s linear 0.72s',
      }}>
        <DockBar icon={ACC_ICON} name={barName} note={draft ? null : pm ? pm.name : loaded ? list.length : '…'} title="Click an accessory to see it below · double-click to place it" onClose={draft || pm ? undefined : () => setAccOpen(false)}>
          {(placing?.busy || saving) && <Loader2 size={15} strokeWidth={2.2} className="it-spin" style={{ color: P.accent, margin: '0 4px' }} />}
          {draft ? <>
            <button className="yd-btn sec" onClick={() => void closeDraft(list.find(x => x.id === draft.id) ?? null)} disabled={saving} title="Close without saving" data-item-cancel=""><X size={13} strokeWidth={2.4} />Cancel</button>
            <button className="yd-btn pri" onClick={() => void save()} disabled={saving} title="Save it to the catalog" data-item-save=""><Check size={14} strokeWidth={2.6} />Save</button>
          </> : pm ? <button className="yd-btn sec" onClick={cancelItemPlacing} title="Stop placing (Esc)" data-item-stop=""><X size={13} strokeWidth={2.4} />Cancel</button>
            : <button className="yd-btn sec" onClick={() => edit(newItem('volume', cats.some(c => c.id === openCat) ? openCat! : (sc[0]?.id ?? '')))} disabled={!loaded} title="New accessory — from a DWG / STL file or a plain shape" data-item-new=""><Plus size={13} strokeWidth={2.4} />New</button>}
        </DockBar>
        {err && <div className="it-err" role="alert"><AlertCircle size={13} strokeWidth={2.2} /><span>{err}</span><button onClick={() => useItems.setState({ err: null })} aria-label="Dismiss"><X size={13} strokeWidth={2.2} /></button></div>}

        {draft ? <ItemEditor draft={draft} setDraft={setDraft} tick={tick} /> : !loaded ? <div className="it-empty" style={{ flex: 1 }}>Loading…</div> : (
          <>
            {/* Yerleştirirken: çevir + (duvarda) yerden yükseklik + (yüzeyde) hangi yüz. Yönerge durum çubuğunda. */}
            {pm && (
              <div style={{ padding: `10px ${PAD}px 0`, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 6 }} data-item-placing={pm.mode}>
                <div className="it-row">
                  <button className="dp-chip" style={{ flex: 1 }} onClick={rotateItemPlacing} disabled={placing?.busy} title="Quarter turn (R)"><RotateCw size={14} strokeWidth={2} />Turn 90°<kbd>R</kbd></button>
                  {pm.mode === 'ceiling' && <Cell label="Ceiling height" title="Height of the ceiling above the floor"><Num value={elev} min={500} max={9000} data="placeCeil" onCommit={v => useItems.setState({ elev: v })} /></Cell>}
                  {pm.mode === 'wall' && <Cell label="From the floor" title="Height of its bottom above the floor"><Num value={elev} min={0} max={6000} data="placeElev" onCommit={v => useItems.setState({ elev: v })} /></Cell>}
                </div>
                {placing?.pend && <PendCard item={pm} pend={placing.pend} />}
                {pm.mode === 'face' && !placing?.pend && (
                  <div className="it-sides" role="radiogroup" data-item-sides={side}>
                    {FACE_SIDES.map(s => <button key={s} type="button" role="radio" aria-checked={side === s} className={`dp-chip${side === s ? ' on' : ''}${s === 'pick' ? ' wide' : ''}`} onClick={() => setItemSide(s as FaceSide)} data-item-side={s}>{FACE_SIDE_LABEL[s]}</button>)}
                  </div>
                )}
              </div>
            )}
            <div className="it-groups" role="tablist" style={pm ? { opacity: 0.5, pointerEvents: 'none' } : undefined}>
              {ITEM_GROUPS.map(([id, name]) => { const I = GROUP_ICON[id], first = all.find(c => groupOfCat(c) === id); return (
                <button key={id} type="button" role="tab" aria-selected={group === id && !q} className={`it-group${group === id && !q ? ' on' : ''}`} data-item-group={id} onClick={() => { setFind(''); if (first) useItems.setState({ openCat: first.id }); }} disabled={!first}><I size={17} strokeWidth={1.7} />{name}</button>); })}
            </div>
            <div className="it-chips dp-scroll" data-item-heads="" style={pm ? { opacity: 0.5, pointerEvents: 'none' } : undefined}>
              {sc.map(c => {
                const on = c.id === openCat && !q, ren = renCat === c.id;
                return (
                  <div key={c.id} role="button" tabIndex={0} className={`it-chip${on ? ' on' : ''}`} aria-pressed={on} data-item-head={c.id} title={ren ? undefined : `${c.name} · double-click to rename`}
                    onClick={() => { if (!ren) { setFind(''); useItems.setState({ openCat: c.id }); } }} onDoubleClick={() => setRenCat(c.id)} onKeyDown={e => { if (!ren && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); useItems.setState({ openCat: c.id }); } }}>
                    {ren ? <RenameInput value={c.name} onDone={v => { if (v != null) renameItemCat(c.id, v); setRenCat(null); }} /> : <><span>{c.name}</span><i>{counts.get(c.id) ?? 0}</i></>}
                  </div>
                );
              })}
              <button type="button" className="it-chip add" onClick={() => { const c = addItemCat(); setRenCat(c.id); }} title="New heading" data-item-addhead=""><Plus size={12} strokeWidth={2.4} /></button>
            </div>
            {swap && target?.it && <div className="it-swap" data-item-swapping=""><Repeat size={14} strokeWidth={2.2} /><span>Click the accessory that replaces “{target.it.def.name}”</span><button onClick={() => setSwap(false)}>Cancel</button></div>}
            <div className="it-cap" style={pm ? { opacity: 0.5, pointerEvents: 'none' } : undefined}>
              <b>{q ? 'Found' : cur?.name ?? ''}</b><i>{shown.length}</i><span style={{ flex: 1 }} />
              <label className="it-find"><Search size={12} strokeWidth={2.2} /><input value={find} onChange={e => setFind(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setFind(''); } }} placeholder="Search" spellCheck={false} data-item-find="" /></label>
              {cur && !q && <button className="yd-ib" onClick={() => setRenCat(cur.id)} title="Rename the heading"><Pencil size={12} strokeWidth={2} /></button>}
              {cur && !q && !shown.length && cats.length > 1 && <button className="yd-ib" onClick={() => deleteItemCat(cur.id)} title="Delete the heading"><Trash2 size={12} strokeWidth={2} /></button>}
            </div>
            <div className="it-list dp-scroll" style={pm ? { opacity: 0.5, pointerEvents: 'none' } : undefined}>
              {shown.length ? (
                <div className="it-grid" data-item-grid="">
                  {shown.map((it, i) => {
                    const url = itemThumbUrl(it), dim = swap && !!target?.it && !canSwapItem(target.it, it);
                    return (
                      <div key={it.id} role="button" tabIndex={0} className={`it-tile${it.id === selId && !swap ? ' sel' : ''}${dim ? ' dim' : ''}`} style={{ ['--d' as string]: `${Math.min(i, 20) * 16}ms` }} data-item={it.id} aria-pressed={it.id === selId}
                        title={`${it.name} — ${ITEM_MODE_LABEL[it.mode].toLowerCase()} · ${sizeTxt(it.size)} mm${swap ? '' : '\nDouble-click to place it'}`}
                        onClick={() => pick(it)} onDoubleClick={() => { if (!swap) startItemPlacing(it.id); }}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (swap) pick(it); else startItemPlacing(it.id); } else if (e.key === ' ') { e.preventDefault(); pick(it); } }}>
                        <span className="it-th">{url ? <img src={url} alt="" draggable={false} /> : null}</span>
                        <span className="it-name">{it.name}</span>
                      </div>
                    );
                  })}
                </div>
              ) : <div className="it-empty">{q ? 'Nothing found' : 'Nothing here yet — “New” adds an accessory'}</div>}
            </div>
            <div className="it-foot dp-scroll" data-item-foot={target?.it ? 'placed' : 'catalog'} style={pm ? { opacity: 0.55, pointerEvents: 'none' } : undefined}>
              {target?.it ? <PlacedCard key={target.it.id} body={target.body} it={target.it} swapping={swap} onSwap={setSwap} /> : <>
                <div className="yd-band">
                  <span className="yd-band-t">{sel ? sel.name : 'Preview'}</span>{sel && <small>{ITEM_MODE_LABEL[sel.mode]}</small>}
                  <span style={{ flex: 1 }} />
                  {sel && <>
                    <button className="yd-ib" onClick={() => void duplicateItem(sel.id)} title="Make a copy" data-item-copy=""><Copy size={13} strokeWidth={2} /></button>
                    <button className="yd-ib" onClick={() => (sure ? (setSure(false), void deleteItem(sel.id)) : setSure(true))} title={sure ? 'Click again to delete it from the catalog' : 'Delete from the catalog'} data-item-delete=""
                      style={sure ? { color: '#b91c1c', background: '#fef4f2' } : undefined}><Trash2 size={13} strokeWidth={2} /></button>
                    <button className="yd-btn sec" style={{ height: 22, padding: '0 8px', fontSize: 11 }} onClick={() => edit(JSON.parse(JSON.stringify(sel)) as SceneItem)} title="Model, size, how it sits, holes" data-item-edit=""><Pencil size={11} strokeWidth={2.2} />Edit</button>
                  </>}
                </div>
                <div className="it-stage">
                  {sel ? <ItemStage key={sel.id} def={sel} marks tick={tick} /> : <span className="msg">Select an accessory</span>}
                  {sel && <span className="it-dim">{sizeTxt(sel.size)} mm</span>}
                  {sel && <button className="yd-btn pri" style={{ position: 'absolute', right: 7, bottom: 7 }} onClick={() => startItemPlacing(sel.id)} title="Place it in the scene — or double-click it in the list" data-item-place={sel.id}><Check size={14} strokeWidth={2.6} />Place</button>}
                </div>
                {sel?.credit && <div className="it-credit" title={sel.credit}>{sel.credit}</div>}
              </>}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

// ═════════════════════════════════════════ SAHNE (gövdenin içindeki parçaları Scene.BodyItems çizer — gövdenin grubunda, gövdeyle birlikte taşınır) ═════════════════════════════════════════
const noRaycast = () => null;
const BOX_E = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
function boxEdges(b: CavityBox): THREE.BufferGeometry {
  const c = (i: number): Vec3 => [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]], g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(BOX_E.flatMap(c), 3));
  return g;
}
function BoxWire({ box, color, opacity = 1 }: { box: CavityBox; color: string; opacity?: number }) {
  const key = [...box.min, ...box.max].map(v => Math.round(v * 10)).join(','), geo = useMemo(() => boxEdges(box), [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geo.dispose(), [geo]);
  return <lineSegments geometry={geo} raycast={noRaycast} renderOrder={42}><lineBasicMaterial color={color} transparent opacity={opacity} depthTest={false} toneMapped={false} /></lineSegments>;
}
// ═════════════════════════════════════════ SAHNE: yerleştirme · seçme · hacim eşitleme ═════════════════════════════════════════
type Tone = 'free' | 'snap' | 'bad';
const TONE: Record<Tone, { line: string; fill: string }> = { free: { line: '#57534e', fill: '#e9e2d6' }, snap: { line: '#ea580c', fill: '#fdd2b3' }, bad: { line: '#dc2626', fill: '#fecaca' } };
interface Ghost { def: SceneItem; size: Vec3; m: THREE.Matrix4; tone: Tone; /** yüzey parçası: kenarlara ölçüler */ dims?: FaceDimsProps; /** yuvanın çerçevesi (dolabın dünyadaki matrisi + gövde-yerel kutu) */ frame?: { m: THREE.Matrix4; box: CavityBox } }
type Target =
  | { kind: 'own'; o: Vec3; a: number; wall: string | null; text: string; clash: boolean; /** pencereye göre alınan ölçü (perde) */ size?: Vec3 }
  | { kind: 'host'; shapeId: string; host: ItemHost; fit?: ItemFits; text: string; bad: string | null };
/** Sahne başka bir işte mi (panel / raf / kapak yerleşimi, panel araçları, çekmece atölyesi, çizim, render kipi …): aksesuar seçimi bekler. */
function sceneBusy(): boolean {
  const a = useAppStore.getState(), d = useDraft.getState();
  return !!(a.raycastMode || a.volumePickMode || a.doorPickMode || a.backPickMode || a.plinthPickMode || a.quickBodyMode || a.drawerEdit || a.drawerFit || a.hingeFit || a.liftFit || a.hangerFit || a.bayDraft
    || a.faceExtrudeMode || a.panelMoveMode || a.panelRotateMode || a.sceneExtrudePanelId || a.refIsolateId || a.viewMode === ViewMode.RENDER || d.cmd || d.planePick || d.isolate || d.session || d.catPlacing);
}
/** Yüzeyde imlecin değdiği noktaya göre kural: düzlem eksenlerinde (X · Z) sabit ölçülü parça tıklanan yere gelir (ortaya 12 mm kala ortaya
 *  yakalanır, yüzeyden taşmaz); Y yüzeye oturur. */
function fitAtPoint(def: SceneItem, slot: ItemSlot, spin: number, at: Vec3 | null): ItemFits {
  const base = solveInSlot(def, slot, undefined, spin), out = def.fit.map(f => ({ ...f })) as ItemFits;
  if (!at) return out;
  for (const i of [0, 2]) {
    if (out[i].grow) continue;
    const d = base.f[i], a = d[0] === 'x' ? 0 : d[0] === 'y' ? 1 : 2, s = d[1] === '+' ? 1 : -1, lo = s > 0 ? slot.box.min[a] : -slot.box.max[a], hi = s > 0 ? slot.box.max[a] : -slot.box.min[a];
    const room = Math.max(0, (hi - lo - def.size[i]) / 2), off = Math.max(-room, Math.min(room, s * at[a] - (lo + hi) / 2));
    out[i] = { ...out[i], at: 0, off: Math.abs(off) < (def.size[i] > 250 ? 40 : 12) ? 0 : Math.round(off) };
  }
  return out;
}
/** Boyu yazılabilen parça mı (LED, temsili kutu); spot / ocak gibi hazır ölçülü olanın yalnız yeri değişir. */
const canResizeLong = (d: SceneItem): boolean => d.fit[0].grow || (!!d.modelId?.startsWith('gen:led')) || (!d.modelId && !d.cuts.length);
/** Yüzey yuvasının çerçevesi: yalnız yüzün dikdörtgeni çizilir (yuvanın dışarı doğru 400 mm'lik kutusu değil). */
function flatSlot(slot: ItemSlot): CavityBox {
  const d = slot.f[1], a = d[0] === 'x' ? 0 : d[0] === 'y' ? 1 : 2, min = [...slot.box.min] as Vec3, max = [...slot.box.max] as Vec3;
  if (max[a] - min[a] === 400) { if (d[1] === '+') max[a] = min[a]; else min[a] = max[a]; }
  return { min, max };
}
interface FaceDimsProps { body: Shape; def: SceneItem; slot: ItemSlot; fit: ItemFits; spin: number }
/** YÜZEYDEKİ PARÇANIN ÖLÇÜLERİ: dört kenara uzaklık + boy, sahnede; etikete tıkla → yaz. */
function FaceDims({ body, def, slot, fit, spin, onSet }: FaceDimsProps & { onSet?: (i: number, k: 'a' | 'len' | 'b', v: number) => void }) {
  const sol = solveInSlot(def, slot, fit, spin), f = sol.f, X = fitSpan(def, slot, fit, spin, 0), Z = fitSpan(def, slot, fit, spin, 2), Y = fitSpan(def, slot, fit, spin, 1), M = getShapeMatrix(body), y = Y.lo + Y.a + Math.max(2, Y.len + 1);
  const at = (x: number, z: number): THREE.Vector3 => { const p = new THREE.Vector3(); [x, y, z].forEach((v, i) => p.setComponent(f[i][0] === 'x' ? 0 : f[i][0] === 'y' ? 1 : 2, v * (f[i][1] === '+' ? 1 : -1))); return p.applyMatrix4(M); };
  const x0 = X.lo + X.a, x1 = x0 + X.len, zc = Z.lo + Z.a + Z.len / 2, z0 = Z.lo + Z.a, z1 = z0 + Z.len, xq = X.len > 150 ? x0 + X.len * 0.26 : x0 + X.len / 2, tk = 9;
  const runs: Array<[THREE.Vector3, THREE.Vector3]> = [[at(X.lo, zc), at(x0, zc)], [at(x1, zc), at(X.lo + X.room, zc)], [at(xq, Z.lo), at(xq, z0)], [at(xq, z1), at(xq, Z.lo + Z.room)],
    ...[X.lo, x0, x1, X.lo + X.room].map(x => [at(x, zc - tk), at(x, zc + tk)] as [THREE.Vector3, THREE.Vector3]), ...[Z.lo, z0, z1, Z.lo + Z.room].map(z => [at(xq - tk, z), at(xq + tk, z)] as [THREE.Vector3, THREE.Vector3])];
  const key = runs.flat().map(p => p.toArray().map(v => Math.round(v * 10)).join(',')).join(';'), geo = useMemo(() => new THREE.BufferGeometry().setFromPoints(runs.flat()), [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geo.dispose(), [geo]);
  const ex = axisEnds(body, f[0]), ez = axisEnds(body, f[2]), mid = (p: THREE.Vector3, q: THREE.Vector3) => p.clone().add(q).multiplyScalar(0.5), tag = (s: string) => `From the ${s.toLowerCase()} edge${onSet ? ' — click to type' : ''}`;
  const lab = (k: string, i: number, w: 'a' | 'len' | 'b', v: number, p: THREE.Vector3, title: string, pre?: string) => (v > 0.5 || onSet) && <DimLabel key={k} at={p} text={fmt(v)} tone={w === 'len' ? 'ink' : 'accent'} pre={pre} zero title={title} onCommit={onSet ? n => onSet(i, w, n) : undefined} />;
  return (
    <group name="item-dims">
      <lineSegments geometry={geo} raycast={noRaycast} renderOrder={1100}><lineBasicMaterial color="#ea580c" depthTest={false} transparent toneMapped={false} /></lineSegments>
      {lab('xa', 0, 'a', X.a, mid(...runs[0]), tag(ex[0]))}{lab('xb', 0, 'b', X.b, mid(...runs[1]), tag(ex[1]))}
      {lab('za', 2, 'a', Z.a, mid(...runs[2]), tag(ez[0]))}{lab('zb', 2, 'b', Z.b, mid(...runs[3]), tag(ez[1]))}
      {canResizeLong(def) && lab('xl', 0, 'len', X.len, at(x0 + X.len * 0.62, zc), 'Length', '↔')}
    </group>
  );
}
/** Tuvalin içinde (R3F): yerleştirme sürerken hayaleti çizer, imleci izler, tıklamayla parçayı kurar; panel açıkken sahnedeki parçayı seçtirir;
 *  dolap değişince hacme yerleşmiş parçaların yuvasını yeniden bulur. */
export function ItemSceneLayer(): JSX.Element | null {
  const gl = useThree(s => s.gl), camera = useThree(s => s.camera), invalidate = useThree(s => s.invalidate);
  const live = useRef({ camera }); live.current = { camera };
  const item = useItems(s => s.placing?.item ?? null), pend = useItems(s => s.placing?.pend ?? null), [ghost, setGhost] = useState<Ghost | null>(null);
  // Yerleşmiş yüzey parçası seçiliyken ölçüleri yine sahneden değişir.
  const picked = useItems(s => s.picked), pickBody = useAppStore(s => (picked ? shapeById(picked.shapeId, s.shapes) ?? null : null)), pickIt = pickBody && picked && !item ? bodyItemsOf(pickBody).find(p => p.id === picked.id) ?? null : null;
  const lastPtr = useRef<{ clientX: number; clientY: number } | null>(null);

  // (1) DOLAP DEĞİŞİNCE: hacme yerleşmiş parçaların yuvası yeniden bulunur (motor durunca; panelsiz gövdede ölçü değişince).
  useEffect(() => {
    let t = 0;
    const run = () => {
      t = 0;
      const st = useAppStore.getState();
      if (st.engineBusy) { t = window.setTimeout(run, 400); return; }
      for (const b of st.shapes) if (b.type !== 'panel' && bodyItemsOf(b).some(p => p.host.kind === 'slot')) { try { refitBodyItems(b.id); } catch (e) { console.warn('[YAGO][AKSESUAR] hacim yeniden bulunamadı:', e); } }
    };
    const poke = () => { if (!t) t = window.setTimeout(run, 260); };
    const seen = new Map<string, unknown>();
    const u1 = onEngineIdle(poke), u2 = useAppStore.subscribe((s, p) => {
      if (s.shapes === p.shapes) return;
      for (const b of s.shapes) if (b.type !== 'panel' && bodyItemsOf(b).length && seen.get(b.id) !== b.geometry) { seen.set(b.id, b.geometry); poke(); }
    });
    // Seçim tektir: bir modül seçilince dolabın içindeki parçanın seçimi bırakılır.
    const u3 = useAppStore.subscribe((s, p) => { if (s.selectedShapeId && s.selectedShapeId !== p.selectedShapeId && useItems.getState().picked) useItems.setState({ picked: null }); });
    return () => { u1(); u2(); u3(); window.clearTimeout(t); };
  }, []);

  // (2) SEÇME: Accessories paneli açıkken sahnedeki (dolabın içindeki) parçaya tık = seç. Boşa tık seçimi bırakır.
  const placingOn = !!item;
  useEffect(() => {
    if (placingOn) return;
    const el = gl.domElement, rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let down: { x: number; y: number } | null = null, eat = false;
    const pdown = (e: PointerEvent) => { down = e.target === el && e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
    const pup = (e: PointerEvent) => {
      const d = down; down = null;
      if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 || !useDraft.getState().accOpen || sceneBusy()) return;
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, live.current.camera);
      const hit = pickPlacedAt(rc.ray.origin.toArray() as Vec3, rc.ray.direction.toArray() as Vec3), cur = useItems.getState().picked;
      if (hit) { useItems.setState({ picked: hit }); useAppStore.getState().selectShape(null); eat = true; setTimeout(() => { eat = false; }, 400); invalidate(); }
      else if (cur) { useItems.setState({ picked: null }); invalidate(); }
    };
    const click = (e: MouseEvent) => { if (eat && e.target === el) { eat = false; e.stopPropagation(); e.preventDefault(); } };
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null, p = useItems.getState().picked;
      if (!p || e.key !== 'Delete' || !useDraft.getState().accOpen || (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable))) return;
      e.preventDefault(); e.stopImmediatePropagation(); removePlaced(p.shapeId, p.id);
    };
    const L: Array<[string, EventListener]> = [['pointerdown', pdown as EventListener], ['pointerup', pup as EventListener], ['click', click as EventListener], ['keydown', key as EventListener]];
    for (const [n, f] of L) window.addEventListener(n, f, true);
    return () => { for (const [n, f] of L) window.removeEventListener(n, f, true); };
  }, [placingOn, gl, invalidate]);

  // (3) YERLEŞTİRME
  useEffect(() => { if (!placingOn) { lastPtr.current = null; setGhost(null); } }, [placingOn]);
  useEffect(() => {
    if (!item) return;
    const el = gl.domElement, rc = new THREE.Raycaster(), ndc = new THREE.Vector2(), own = ownMode(item.mode);
    const faces = item.mode === 'top' || item.mode === 'ceiling' ? [] : own ? wallSnapFaces() : [], openings: OpeningFace[] = item.dress ? openingFaces() : [];
    if (item.mode === 'ceiling' && useItems.getState().elev < 500) useItems.setState({ elev: Math.round(wallSnapFaces().reduce((m, f) => Math.max(m, f.h), 0)) || 2700 });
    let mods: ModBox[] = item.mode === 'top' ? [...sceneModBoxes('stand'), ...worktopBoxes()] : item.mode === 'ceiling' ? sceneModBoxes('stand') : own && item.mode === 'module' && !item.free && item.size[1] > 20 ? sceneModBoxes() : [];   // mobilya ve halı hiçbir dolaba yapışmaz
    let target: Target | null = null, lastEv = lastPtr.current, raf = 0, down: { x: number; y: number } | null = null, eatClick = false, alive = true, cav = 0, cavKey = '';
    let ghostSize: Vec3 | null = null;
    const status = () => {
      const s = useItems.getState(), p = s.placing; if (!p) return;
      const idle: Record<ItemMode, string> = {
        volume: 'Move over a cabinet — it goes into the space under the pointer', bar: 'Move over a cabinet — it goes between the two sides', drawer: 'Click a drawer — it goes inside the drawer box',
        face: s.side === 'pick' ? 'Click the panel face it sits on' : s.side === 'under' ? 'Move over a cabinet — it goes under it' : `Move over a cabinet — ${FACE_SIDE_LABEL[s.side].toLowerCase()}`,
        module: 'Click on the floor · near a wall or a cabinet it snaps', top: 'Move over a cabinet — it stands on top, or on an open shelf', wall: item.dress ? 'Move over a window — it takes the size of the window' : `Click on a wall · ${fmt(s.elev)} mm above the floor`, ceiling: 'Move over the floor or a table — it hangs from the ceiling above that point',
      };
      const st: SceneToolStatus = {
        label: `Place · ${item.name}`, type: null, note: sizeTxt(ghostSize ?? item.size),
        text: p.busy ? 'Placing…' : p.pend ? 'Click a number to change it · then Place' : !target ? idle[item.mode] : target.kind === 'own' ? (target.clash ? 'It overlaps something here' : target.text) : target.bad ?? target.text,
        keys: p.pend ? [{ k: 'Enter', t: 'place' }, { k: 'R', t: 'turn' }, { k: 'Esc', t: 'pick again' }] : [{ k: 'Click', t: item.mode === 'face' ? 'put it here' : 'place' }, { k: 'Shift', t: 'place more' }, { k: 'R', t: 'turn' }, ...(item.mode === 'volume' || item.mode === 'bar' ? [{ k: 'Tab', t: 'next space' }] : []), { k: 'Esc', t: 'cancel' }],
      };
      useAppStore.getState().setSceneExStatus(st);
    };
    const show = (g: Ghost | null) => { ghostSize = g?.size ?? null; setGhost(g); invalidate(); };
    /** Dolabın içindeki hedef: yuva + (varsa) tıklanan noktaya göre kural → çözüm, sığma denetimi, hayalet. */
    const hosted = (body: Shape, host: ItemHost, text: string, fit?: ItemFits) => {
      const s = useItems.getState(), slot = host.kind === 'slot' ? { box: host.box, f: host.f } : slotOf(body, { id: '', itemId: '', def: item, host }), M = getShapeMatrix(body);
      if (!slot) { target = { kind: 'host', shapeId: body.id, host, text, bad: 'This drawer has no box yet — fit the drawer first' }; show(null); return; }
      const sol = solveInSlot(item, slot, fit, s.spin), fits = fit ?? item.fit;
      let bad: string | null = null;
      for (let i = 0; i < 3; i++) {
        const d = sol.f[i], a = d[0] === 'x' ? 0 : d[0] === 'y' ? 1 : 2, room = slot.box.max[a] - slot.box.min[a];
        if (host.kind === 'slot' && host.side && i === 1) continue;   // yüzeyde dışarı doğru yer aranmaz
        if (fits[i].grow ? room - 2 * fits[i].gap < 1 : sol.inner[i] > room + 0.5) bad = 'It does not fit into this space';
      }
      target = { kind: 'host', shapeId: body.id, host, fit, text, bad };
      show({ def: item, size: sol.size, m: M.clone().multiply(sol.m), tone: bad ? 'bad' : 'snap', frame: { m: M, box: flatSlot(slot) }, ...(host.kind === 'slot' && host.side ? { dims: { body, def: item, slot, fit: fits, spin: s.spin } } : {}) });
    };
    /** Onay bekleyen parça: silüeti ve ölçüleri yerinde durur, imleci izlemez. */
    const showPend = (d: ItemPend) => {
      const body = shapeById(d.shapeId); if (!body) { cancelItemPlacing(); return; }
      const def = { ...item, size: d.size }, slot = { box: d.host.box, f: d.host.f }, sol = solveInSlot(def, slot, d.fit, d.spin), M = getShapeMatrix(body);
      show({ def, size: sol.size, m: M.clone().multiply(sol.m), tone: 'snap', frame: { m: M, box: flatSlot(slot) }, dims: { body, def, slot, fit: d.fit, spin: d.spin } });
    };
    const solve = (again = false) => {
      const s = useItems.getState(), p = s.placing; if (!p || p.busy || !alive) return;
      if (p.pend && !again) { showPend(p.pend); status(); return; }
      if (!lastEv) return;
      const r = el.getBoundingClientRect();
      ndc.set(((lastEv.clientX - r.left) / r.width) * 2 - 1, -((lastEv.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, live.current.camera);
      const ro = rc.ray.origin.toArray() as Vec3, rd = rc.ray.direction.toArray() as Vec3, st = useAppStore.getState();
      const none = () => { target = null; show(null); };
      if (item.mode === 'module' || item.mode === 'wall') {
        const wall = item.mode === 'wall';
        // PERDE: imlecin altındaki pencere (kapı) → ölçüsü ondan; yere inen perde yanlardan ve üstten taşar.
        let win: { o: OpeningFace; t: number } | null = null;
        for (const o of openings) {
          const den = rd[0] * o.n[0] + rd[2] * o.n[1]; if (den > -1e-6) continue;
          const t = ((o.c[0] - ro[0]) * o.n[0] + (o.c[1] - ro[2]) * o.n[1]) / den, along = (ro[0] + rd[0] * t - o.c[0]) * o.n[1] - (ro[2] + rd[2] * t - o.c[1]) * o.n[0], y = ro[1] + rd[1] * t;
          if (t > 0 && (!win || t < win.t) && Math.abs(along) < o.w / 2 + 120 && y > o.sill - 250 && y < o.sill + o.h + 300) win = { o, t };
        }
        if (win && item.dress) {
          const { o } = win, d = item.dress, D = item.size[2], y0 = d.floor ? 10 : Math.max(0, o.sill - 20), y1 = Math.min(o.sill + o.h + d.top, o.wallH - 5), size: Vec3 = [Math.round(o.w + 2 * d.x), Math.round(y1 - y0), D], a = Math.atan2(o.n[0], o.n[1]), [rx, rz] = rotXZ(a, size[0] / 2, D / 2);
          const pos: Vec3 = [o.c[0] + o.n[0] * D / 2 - rx, y0, o.c[1] + o.n[1] * D / 2 - rz];
          target = { kind: 'own', o: pos, a, wall: null, clash: false, size, text: `On this ${o.kind} · ${size[0]} × ${size[1]} mm · click to place it` };
          show({ def: item, size, tone: 'snap', m: new THREE.Matrix4().makeRotationY(a).setPosition(...pos).multiply(new THREE.Matrix4().makeTranslation(size[0] / 2, size[1] / 2, D / 2)) });
          status(); return;
        }
        const pose = solvePose({ box: [0, 0, 0, ...item.size], placement: wall ? 'wall' : 'base', wallBase: s.elev, alpha: s.alpha, faces, mods: wall ? [] : mods, stuck: target?.kind === 'own' ? target.wall : null, ro, rd });
        if (!pose) { status(); return; }
        target = { kind: 'own', o: pose.o, a: pose.a, wall: pose.wall, clash: pose.clash,
          text: wall ? (pose.wall ? `On the wall · ${fmt(s.elev)} mm above the floor — slide along it` : 'No wall here — it will hang free') : pose.wall && pose.mod ? 'On the wall, next to a cabinet' : pose.wall ? 'Snapped to the wall' : pose.mod ? 'Snapped to the side of a cabinet' : 'On the floor · click to place it' };
        show({ def: item, size: item.size, tone: pose.clash ? 'bad' : pose.wall || pose.mod ? 'snap' : 'free',
          m: new THREE.Matrix4().makeRotationY(pose.a).setPosition(pose.o[0], pose.o[1], pose.o[2]).multiply(new THREE.Matrix4().makeTranslation(item.size[0] / 2, item.size[1] / 2, item.size[2] / 2)) });
      } else if (item.mode === 'ceiling') {
        const pose = solveCeilingPose(ro, rd, mods, item.size, s.alpha, s.elev);
        if (!pose) none();
        else {
          target = { kind: 'own', o: pose.o, a: pose.a, wall: null, clash: false, text: pose.mod ? 'Centred above this one · click to place it' : 'On the ceiling · click to place it' };
          const [cx, cz] = rotXZ(pose.a, item.size[0] / 2, item.size[2] / 2), px = pose.o[0] + cx, pz = pose.o[2] + cz;
          show({ def: item, size: item.size, tone: pose.mod ? 'snap' : 'free', m: new THREE.Matrix4().makeRotationY(pose.a).setPosition(...pose.o).multiply(new THREE.Matrix4().makeTranslation(item.size[0] / 2, item.size[1] / 2, item.size[2] / 2)), frame: { m: new THREE.Matrix4(), box: { min: [px, 0, pz], max: [px, s.elev, pz] } } });
        }
      } else if (item.mode === 'top') {
        let pose = solveTopPose(ro, rd, mods, item.size, s.alpha);
        // Masa · sehpa · koltuk: kutusunun değil, imlecin değdiği gerçek yüzeyin üstü.
        if (pose && isItemBody(shapeById(pose.mod, st.shapes))) { const q = standOnItem(pose.mod, ro, rd) ?? standOnItem(pose.mod, [pose.o[0] + rotXZ(pose.a, item.size[0] / 2, item.size[2] / 2)[0], 6000, pose.o[2] + rotXZ(pose.a, item.size[0] / 2, item.size[2] / 2)[1]], [0, -1, 0]); if (q) { const [cx, cz] = rotXZ(pose.a, item.size[0] / 2, item.size[2] / 2); pose = { ...pose, direct: true, o: [q[0] - cx, q[1], q[2] - cz] }; } }
        const shelf = pose?.direct ? null : pickShelfAt(ro, rd, st), body = shelf ? shapeById(shelf.shapeId, st.shapes) : null;
        if (shelf && body && (!pose || pose.mod === shelf.shapeId)) { const host = cavityHost(body, shelf.box); hosted(body, host, 'On the shelf · click to place it', fitAtPoint({ ...item, fit: SHELF_FITS }, host, s.spin, shelf.at)); }
        else if (!pose) none();
        else {
          target = { kind: 'own', o: pose.o, a: pose.a, wall: null, clash: false, text: 'It stands here · click to place it' };
          show({ def: item, size: item.size, tone: 'snap', m: new THREE.Matrix4().makeRotationY(pose.a).setPosition(pose.o[0], pose.o[1], pose.o[2]).multiply(new THREE.Matrix4().makeTranslation(item.size[0] / 2, item.size[1] / 2, item.size[2] / 2)) });
        }
      } else if (item.mode === 'drawer') {
        const hit = pickDrawerAt(ro, rd, st), body = hit ? shapeById(hit.shapeId, st.shapes) : null;
        if (!hit || !body) none();
        else if (!hit.ok) { target = { kind: 'host', shapeId: body.id, host: { kind: 'drawer', groupId: hit.groupId, leafId: hit.leafId }, text: '', bad: 'This drawer has no box yet — fit the drawer first' }; show(null); }
        else hosted(body, { kind: 'drawer', groupId: hit.groupId, leafId: hit.leafId }, `Inside drawer ${hit.label}`);
      } else if (item.mode === 'face' && s.side === 'pick') {
        const hit = pickPanelFaceAt(ro, rd, item.fit[0].grow, st), body = hit ? shapeById(hit.shapeId, st.shapes) : null;
        if (!hit || !body) none(); else hosted(body, hit.host, `On the ${hit.label}`, fitAtPoint(item, hit.host, s.spin, hit.at));
      } else if (item.mode === 'face' && s.side === 'under') {
        let best: { body: Shape; t: number; at: Vec3 | null } | null = null;
        for (const body of hostBodies(st)) {
          const bb = bodyLocalBox(body); if (!bb) continue;
          const ray = bodyRay(body, ro, rd), h = rayBox(ray.o, ray.d, { min: [bb.min[0], bb.min[1] - 400, bb.min[2]], max: bb.max });
          if (!h || (best && h.t >= best.t)) continue;
          const tp = Math.abs(ray.d[1]) > 1e-6 ? (bb.min[1] - ray.o[1]) / ray.d[1] : -1;
          best = { body, t: h.t, at: tp > 0 && ray.d[1] > 0.05 ? [ray.o[0] + ray.d[0] * tp, bb.min[1], ray.o[2] + ray.d[2] * tp] : null };   // alttan bakılıyorsa imleci izler, değilse kayıttaki yerine oturur
        }
        const host = best ? underHost(best.body) : null;
        if (!best || !host) none(); else hosted(best.body, host, 'Under the cabinet', fitAtPoint(item, host, s.spin, best.at));
      } else {
        const hit = pickCavityAt(ro, rd, st), body = hit ? shapeById(hit.shapeId, st.shapes) : null;
        if (!hit || !body) { none(); cavKey = ''; }
        else {
          const key = `${hit.shapeId}|${hit.cands.map(c => c.key).join(';')}`;
          if (key !== cavKey) { cavKey = key; cav = 0; }
          const c = hit.cands[cav % hit.cands.length], n = hit.cands.length, nth = n > 1 ? ` · space ${cav % n + 1} of ${n}` : '';
          if (item.mode === 'face') {
            hosted(body, cavityHost(body, c.bbox, s.side), `${FACE_SIDE_LABEL[s.side]}${nth}`);   // kayıttaki kuralla oturur (ortada / önden şu kadar); yeri kartta değişir
          } else hosted(body, cavityHost(body, c.bbox), `${item.mode === 'bar' ? 'Between the sides' : 'In this space'} · ${fmt(c.bbox.max[0] - c.bbox.min[0])} × ${fmt(c.bbox.max[1] - c.bbox.min[1])} × ${fmt(c.bbox.max[2] - c.bbox.min[2])}${nth}`);
        }
      }
      status();
    };
    const move = (e: PointerEvent) => {
      if (e.target !== el) return;
      lastEv = lastPtr.current = { clientX: e.clientX, clientY: e.clientY };
      if (raf) return;
      if (useItems.getState().placing?.pend) return;
      raf = requestAnimationFrame(() => { raf = 0; solve(); });
    };
    const commit = async (more: boolean) => {
      const s = useItems.getState(), p = s.placing, at = target;
      if (!p || p.busy || !at || (at.kind === 'host' && at.bad)) return;
      // Yüzey parçası (LED · spot · ocak) hemen kurulmaz: ölçüleri ayarlanıp onaylanır. Onay beklerken aynı yüze yeniden tık = oraya taşı.
      if (item.mode === 'face' && at.kind === 'host' && at.host.kind === 'slot') {
        const was = p.pend, same = !!was && was.shapeId === at.shapeId && JSON.stringify(was.host.box) === JSON.stringify(at.host.box), fit = (at.fit ?? item.fit).map(f => ({ ...f })) as ItemFits;
        setItemPend({ shapeId: at.shapeId, host: at.host, fit: same && was.fit[0].grow ? [was.fit[0], fit[1], fit[2]] : fit, size: was?.size ?? item.size, spin: s.spin });
        useAppStore.getState().selectShape(null); return;
      }
      useItems.setState({ placing: { ...p, busy: true } }); status();
      try {
        let made: { shapeId: string; id: string } | null = null, bodyId: string | null = null;
        if (at.kind === 'own') { bodyId = await placeOwnItem({ ...item, elev: item.mode === 'ceiling' ? item.elev : s.elev, ...(at.size ? { size: at.size } : {}) }, { o: at.o, a: at.a }); if (!bodyId) throw new Error('it could not be built.'); }
        else { const id = placeHostedItem(at.shapeId, item, at.host, at.fit, s.spin); if (!id) throw new Error('the cabinet is gone.'); made = { shapeId: at.shapeId, id }; }
        if (!alive) return;
        if (more) {
          if (bodyId && item.mode === 'module' && !item.free && item.size[1] > 20) mods = [...mods, { id: bodyId, o: (at as Extract<Target, { kind: 'own' }>).o, a: (at as Extract<Target, { kind: 'own' }>).a, box: [0, 0, 0, ...item.size] }];
          const cur = useItems.getState().placing;
          if (cur) useItems.setState({ placing: { ...cur, busy: false } });
          status(); solve();
        } else {
          cancelItemPlacing();
          if (bodyId) useAppStore.getState().selectShape(bodyId); else if (made) { useAppStore.getState().selectShape(null); useItems.setState({ picked: made }); }
        }
      } catch (e) { useItems.setState({ placing: null, err: `The accessory could not be placed — ${(e as Error)?.message ?? e}` }); }
    };
    const pdown = (e: PointerEvent) => { down = e.target === el && e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
    const pup = (e: PointerEvent) => {
      const d = down; down = null;
      if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;   // sürükleme = görünümü döndürme
      eatClick = true; setTimeout(() => { eatClick = false; }, 400);
      lastEv = lastPtr.current = { clientX: e.clientX, clientY: e.clientY }; solve(true);
      void commit(e.shiftKey);
    };
    const click = (e: MouseEvent) => { if (eatClick && e.target === el) { eatClick = false; e.stopPropagation(); e.preventDefault(); } };
    const dbl = (e: MouseEvent) => { if (e.target === el) { e.stopPropagation(); e.preventDefault(); } };
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const wait = useItems.getState().placing?.pend;
      if (e.key === 'Enter' && wait) { e.preventDefault(); e.stopImmediatePropagation(); confirmItemPend(e.shiftKey); }
      else if (wait && (e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); setItemPend({ ...wait, spin: (wait.spin + 1) % 4 }); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (wait) setItemPend(null); else cancelItemPlacing(); }
      else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); rotateItemPlacing(); }
      else if (e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); cav++; solve(); }
    };
    const L: Array<[string, EventListener]> = [['pointermove', move as EventListener], ['pointerdown', pdown as EventListener], ['pointerup', pup as EventListener],
      ['click', click as EventListener], ['dblclick', dbl as EventListener], ['keydown', key as EventListener]];
    for (const [n, f] of L) window.addEventListener(n, f, true);
    const unsub = useItems.subscribe((s, o) => { if (s.alpha !== o.alpha || s.spin !== o.spin || s.side !== o.side || s.elev !== o.elev || s.placing?.pend !== o.placing?.pend) { solve(); status(); } });
    el.style.cursor = 'crosshair';
    status(); solve();
    return () => {
      alive = false;
      for (const [n, f] of L) window.removeEventListener(n, f, true);
      unsub(); cancelAnimationFrame(raf);
      el.style.cursor = '';
      useAppStore.getState().setSceneExStatus(null);
      invalidate();
    };
  }, [item, gl, invalidate]);

  const [tick, setTick] = useState(0);   // model yerleştirirken inerse silüet gelince çizilir
  useEffect(() => (item ? onAccessoryGeometry(() => { setTick(t => t + 1); invalidate(); }) : undefined), [item, invalidate]);
  const parts = useMemo(() => (ghost ? itemParts(ghost.def, ghost.size) : null), [ghost?.def, ghost?.size.join(','), tick]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!ghost && pickBody && pickIt && pickIt.host.kind === 'slot' && pickIt.host.side) {
    const host = pickIt.host, fit = pickIt.fit ?? pickIt.def.fit;
    return <FaceDims body={pickBody} def={pickIt.def} slot={{ box: host.box, f: host.f }} fit={fit} spin={pickIt.spin ?? 0}
      onSet={(i, k, v) => { const r = setFitSpan(pickIt.def, { box: host.box, f: host.f }, fit, pickIt.spin ?? 0, i, k, v); patchPlaced(pickBody.id, pickIt.id, p => ({ ...p, fit: r.fit, def: { ...p.def, size: r.size } })); }} />;
  }
  if (!ghost) return null;
  const okAt = pend ? new THREE.Vector3().setFromMatrixPosition(ghost.m) : null;
  const half = ghost.size.map(v => v / 2) as Vec3, tone = TONE[ghost.tone];
  return (
    <group name="item-ghost">
      {ghost.dims && <FaceDims {...ghost.dims} onSet={pend ? (i, k, v) => { const d = ghost.dims!, r = setFitSpan(d.def, d.slot, d.fit, d.spin, i, k, v); setItemPend({ ...pend, ...r }); } : undefined} />}
      {okAt && <Html position={okAt} center zIndexRange={[60, 50]} style={{ pointerEvents: 'none', transform: 'translate3d(-50%,calc(-50% + 46px),0)' }}>
        <div className="it-ok" onPointerDown={e => e.stopPropagation()}><button type="button" className="pri" onClick={() => confirmItemPend()} data-item-ok=""><Check size={14} strokeWidth={2.8} />Place</button><button type="button" onClick={() => setItemPend(null)} aria-label="Pick again"><X size={14} strokeWidth={2.4} /></button></div>
      </Html>}
      {ghost.frame && <group matrix={ghost.frame.m} matrixAutoUpdate={false}><BoxWire box={ghost.frame.box} color={tone.line} opacity={0.55} /></group>}
      <group matrix={ghost.m} matrixAutoUpdate={false}>
        {parts?.map(p => (
          <mesh key={p.key} geometry={p.geo} matrix={p.m} matrixAutoUpdate={false} raycast={noRaycast} renderOrder={40}>
            <meshBasicMaterial color={tone.fill} transparent opacity={0.62} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
          </mesh>
        ))}
        <BoxWire box={{ min: half.map(v => -v) as Vec3, max: half }} color={tone.line} />
      </group>
    </group>
  );
}
