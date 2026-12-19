/* MATERIALS — malzeme yöneticisi arayüzü (çekirdek: MaterialService). Sol yuvanın dördüncü paneli (Edit · Space · Sketch · Materials).
   3. tur: üzerine gelince önizleme YOK — malzeme yalnız sol tıkla uygulanır.
   2. tur (Goker, 19 Ara 2026): sade ve şık; kategoride TEK SÜTUN büyük kutucuk (3. tur: ikiliden teke), malzeme havada duran bir TOP (küre) üzerinde 3B görünür;
   aşağı kaydırınca kutucuklar efektle gelir. Uygulama kipi: NESNEYE ata (tıklanan tek nesne) · MODÜLÜN KATMANINA ata (o dolabın / kapı-
   pencerenin o katmandaki parçaları) · KATMANA ata (o katmandaki her şey, tek seferde). Sol tık = uygula (bırakışta; sürükleme = görünüm).
   Tek bakışta: üstte FIRÇA (seçili top + Paint / Pick / Remove) ve kip şeridi, altında kategoriler. Malzemeye tık → fırça olur, ayarları
   satırının altında açılır. Açıklama metni yok — durum çubuğu yönlendirir (imlecin altındaki nesne + katmanı). */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { Check, ChevronRight, Copy, Eraser, ExternalLink, Loader2, Paintbrush, Pencil, Pipette, Plus, RotateCw, Search, Trash2, Upload, X } from 'lucide-react';
import { useAppStore, useChrome, MAT_W, PANEL_SLIDE, playPanelEntrance, type SceneToolStatus } from '../store';
import { useDraft, setMatOpen } from './Draft';
import { P, PANEL_CSS } from './DraftView';
import { UI_FONT, MONO_FONT } from './Ui';
import {
  FINISHES, type Grain, type MatCategory, type MatMode, type YMat, addCategory, addMat, addType, assignMat, deleteCategory, deleteMat, duplicateMat, finishKey, importImage,
  loadMaterials, matFlat, matThumb, matUseCount, patchMat, renameCategory, rotateMat, selectMat, setBrush, setMatMode, setMatTool, setOpenCat, setPreview, targetOf, useMats, type MatTarget,
  NET_SRC, netAdded, netAssets, netImport, reliefOf, type NetAsset, type NetSrc,
  COLOUR_CARDS, applyCardColour, cardMat, colourCards, lacquerCat, type CardColour, type CardId,
} from './MaterialService';

// ═════════════════════════════════════════ STİL ═════════════════════════════════════════
const EASE = 'cubic-bezier(.22,1,.36,1)', SPRING = 'cubic-bezier(.34,1.56,.64,1)';
const CSS = `
.mt{--ink:${P.ink};--body:${P.body};--mute:${P.mute};--faint:${P.faint};--acc:${P.accent};--line:#ebe6de}
.mt-head{display:flex;align-items:center;gap:8px;height:44px;padding:0 8px 0 16px;flex-shrink:0}
.mt-head b{font:650 13px ${UI_FONT};color:var(--ink);letter-spacing:.005em}
.mt-head i{font:500 10.5px ${MONO_FONT};font-style:normal;color:var(--faint)}
.mt-ib{width:30px;height:30px;display:flex;align-items:center;justify-content:center;border:none;border-radius:8px;background:transparent;color:var(--mute);cursor:pointer;outline:none;
  transition:background .15s,color .15s}
.mt-ib:hover{background:rgba(60,50,40,.06);color:var(--ink)}
.mt-ib.on{background:#fff;color:var(--acc);box-shadow:0 0 0 1px rgba(234,88,12,.25)}
.mt-search{display:flex;align-items:center;gap:7px;margin:0 14px 10px;height:32px;padding:0 10px;border-radius:9px;background:#fff;box-shadow:0 0 0 1px var(--line);color:var(--faint);
  animation:mtDrop .28s ${EASE}}
.mt-search:focus-within{box-shadow:0 0 0 1px rgba(234,88,12,.5),0 0 0 3px rgba(234,88,12,.08)}
.mt-search input{flex:1;min-width:0;border:none;outline:none;background:transparent;font:500 12px ${UI_FONT};color:var(--ink)}
@keyframes mtDrop{0%{opacity:0;transform:translateY(-6px)}100%{opacity:1;transform:none}}
/* fırça + kip */
.mt-brush{margin:0 12px 10px;padding:10px;border-radius:14px;background:#fff;box-shadow:0 0 0 1px var(--line),0 8px 22px -18px rgba(40,30,20,.45);display:flex;flex-direction:column;gap:10px}
.mt-cur{display:flex;align-items:center;gap:10px;min-width:0}
.mt-ball{width:42px;height:42px;flex-shrink:0;position:relative;cursor:pointer}
.mt-ball img,.mt-ball i{width:100%;height:100%;display:block;border-radius:50%;object-fit:contain;transition:transform .45s ${SPRING}}
.mt-ball:hover img{transform:rotate(-14deg) scale(1.06)}
.mt-ball.none i{box-shadow:inset 0 0 0 1.5px #ddd6cc}
.mt-ball.tool i{display:flex;align-items:center;justify-content:center;background:#faf7f3;box-shadow:inset 0 0 0 1px var(--line);color:var(--mute)}
.mt-cur .t{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.mt-cur b{font:650 12.5px ${UI_FONT};color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mt-cur small{font:500 10.5px ${UI_FONT};color:var(--faint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mt-tools{display:flex;gap:2px}
.mt-tool{width:30px;height:30px;display:flex;align-items:center;justify-content:center;border:none;border-radius:9px;background:transparent;color:var(--faint);cursor:pointer;outline:none;
  transition:background .15s,color .15s,box-shadow .15s}
.mt-tool:hover:not(:disabled){color:var(--ink);background:#f6f3ee}
.mt-tool:disabled{opacity:.3;cursor:not-allowed}
.mt-tool.on{color:var(--acc);background:#fff4ec;box-shadow:inset 0 0 0 1px rgba(234,88,12,.28)}
.mt-modes{position:relative;display:grid;grid-template-columns:repeat(3,1fr);padding:3px;border-radius:10px;background:#f4f1ec}
.mt-modes .pill{position:absolute;top:3px;bottom:3px;left:3px;width:calc((100% - 6px) / 3);border-radius:8px;background:#fff;
  box-shadow:0 1px 2px rgba(40,30,20,.12),0 0 0 1px rgba(60,50,40,.05);transition:transform .38s ${EASE}}
.mt-modes button{position:relative;z-index:1;height:30px;display:flex;align-items:center;justify-content:center;gap:5px;border:none;background:transparent;cursor:pointer;outline:none;
  font:600 11px ${UI_FONT};color:var(--mute);white-space:nowrap;transition:color .2s}
.mt-modes button svg{flex-shrink:0;opacity:.75}
.mt-modes button.on{color:var(--ink)}
.mt-modes button.on svg{opacity:1;color:var(--acc)}
/* liste */
.mt-scroll{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;scroll-behavior:smooth;overscroll-behavior:contain;
  -webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 14px,#000 calc(100% - 22px),transparent 100%);mask-image:linear-gradient(to bottom,transparent 0,#000 14px,#000 calc(100% - 22px),transparent 100%)}
.mt-scroll::-webkit-scrollbar{width:6px}.mt-scroll::-webkit-scrollbar-thumb{background:rgba(60,50,40,.14);border-radius:3px}
.mt-cat{margin:0 12px}
.mt-cat + .mt-cat{border-top:1px solid var(--line)}
.mt-ch{height:46px;display:flex;align-items:center;gap:10px;padding:0 4px 0 6px;cursor:pointer;user-select:none;border-radius:9px;transition:background .15s}
.mt-ch:hover{background:rgba(60,50,40,.03)}
.mt-cn{font:600 12.5px ${UI_FONT};color:var(--body);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.mt-cat.open .mt-cn{color:var(--ink)}
.mt-cc{font:500 10.5px ${MONO_FONT};color:var(--faint)}
.mt-minis{display:flex;margin-left:auto;padding-right:2px}
.mt-minis img,.mt-minis i{width:24px;height:24px;border-radius:50%;margin-left:-8px;object-fit:contain;filter:drop-shadow(0 2px 2px rgba(40,30,20,.18));transition:margin .3s ${EASE}}
.mt-ch:hover .mt-minis img{margin-left:-3px}
.mt-chev{color:#b8b0a5;transition:transform .3s ${EASE},color .15s;flex-shrink:0}
.mt-cat.open .mt-chev{transform:rotate(90deg);color:var(--acc)}
.mt-hb{width:26px;height:26px;display:flex;align-items:center;justify-content:center;border:none;border-radius:7px;background:transparent;color:#b0a89e;cursor:pointer;outline:none;flex-shrink:0;
  opacity:0;transition:opacity .15s,background .12s,color .12s}
.mt-ch:hover .mt-hb{opacity:1}
.mt-hb:hover{background:rgba(60,50,40,.07);color:var(--ink)}
.mt-hb.del:hover{background:#fef2f2;color:#dc2626}
.mt-ch input{flex:1;min-width:0;height:28px;border:none;outline:none;border-radius:7px;padding:0 8px;background:#fff;box-shadow:0 0 0 1px rgba(234,88,12,.5);font:600 12.5px ${UI_FONT};color:var(--ink)}
.mt-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:2px 0 14px}
/* kutucuk: Poly Haven / ambientCG ızgarasıyla aynı görünüm (Goker, 20 Ara 2026: "benim toplarım da onlar gibi olsun") —
   kare önizleme alanı, top alanı doldurur; altında ad + tip · ölçü. Tık = fırça (boya), Edit = ayarlar altta açılır. */
.mt-tile{position:relative;display:flex;flex-direction:column;align-items:stretch;min-width:0;border:none;padding:0;background:#fff;border-radius:12px;cursor:pointer;text-align:left;outline:none;
  overflow:hidden;box-shadow:0 0 0 1px var(--line);opacity:0;transform:translateY(14px) scale(.96);
  transition:opacity .5s ${EASE},transform .5s ${EASE},box-shadow .2s;transition-delay:var(--d,0ms)}
.mt-tile[data-in]{opacity:1;transform:none}
.mt-tile[data-in]:hover{box-shadow:0 0 0 1px #d6cec3,0 12px 22px -16px rgba(40,30,20,.5);transform:translateY(-2px);transition-delay:0ms}
.mt-tile:focus-visible{box-shadow:0 0 0 2px rgba(234,88,12,.45)}
.mt-tile.brush{box-shadow:0 0 0 1.5px var(--acc),0 12px 24px -18px rgba(234,88,12,.55)}
.mt-tile.sel{box-shadow:0 0 0 2px var(--acc),0 12px 24px -16px rgba(234,88,12,.6)}
.mt-stage{position:relative;aspect-ratio:1;background:#efebe4;overflow:hidden}
.mt-orb{position:absolute;inset:0}
.mt-orb img{width:100%;height:100%;display:block;object-fit:contain;transition:transform .6s ${EASE}}
.mt-orb .ld{position:absolute;inset:5%;border-radius:50%;background:linear-gradient(100deg,#e4ded5 20%,#f3f0ea 50%,#e4ded5 80%);background-size:220% 100%;animation:mtShim 1.2s linear infinite}
@keyframes mtShim{0%{background-position:160% 0}100%{background-position:-60% 0}}
.mt-tile:hover .mt-orb img{transform:scale(1.06)}
.mt-tile .tx{display:flex;flex-direction:column;gap:1px;padding:7px 9px 8px}
.mt-tile .tx b{min-width:0;font:600 11px ${UI_FONT};color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mt-tile .tx small{font:500 10px ${MONO_FONT};color:var(--faint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mt-bdg{position:absolute;top:7px;height:18px;min-width:18px;padding:0 5px;border-radius:99px;display:flex;align-items:center;justify-content:center;gap:2px;
  background:rgba(255,255,255,.92);box-shadow:0 0 0 1px rgba(60,50,40,.08);font:650 9.5px ${MONO_FONT};color:var(--body)}
.mt-bdg.g{left:7px;color:#c2410c}
.mt-bdg.u{right:7px}
.mt-bdg.r{right:auto;left:7px;top:auto;bottom:7px;color:var(--mute)}
/* Edit: önizlemenin sağ altında (çevrimiçi ızgaradaki Add düğmesinin yerinde); fırça / açık kartta hep görünür */
.mt-edit{position:absolute;right:7px;bottom:7px;height:24px;padding:0 9px;border:none;border-radius:99px;display:flex;align-items:center;gap:4px;cursor:pointer;outline:none;
  background:rgba(255,255,255,.94);box-shadow:0 1px 3px rgba(40,30,20,.18);font:650 10.5px ${UI_FONT};color:var(--body);
  opacity:0;transform:translateY(4px);transition:opacity .18s,transform .25s ${EASE},background .15s,color .15s}
.mt-tile:hover .mt-edit,.mt-tile.brush .mt-edit,.mt-tile.sel .mt-edit,.mt-edit:focus-visible{opacity:1;transform:none}
.mt-edit:hover{color:var(--ink);background:#fff}
.mt-tile.sel .mt-edit{background:var(--ink);color:#fff}
.mt-new{background:transparent;box-shadow:none}
.mt-new .mt-stage{background:transparent;border:1.5px dashed #dcd5ca;border-radius:12px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;
  color:var(--faint);font:600 11px ${UI_FONT};transition:border-color .15s,color .15s,background .15s}
.mt-new[data-in]:hover{box-shadow:none;transform:none}
.mt-new:hover .mt-stage{border-color:var(--acc);color:var(--acc);background:#fffaf6}
/* lake renk kartelaları (Lacquer başlığının altında) */
.cc{grid-column:1 / -1;margin:2px 0 14px;border-radius:12px;background:#fff;box-shadow:0 0 0 1px var(--line)}
.cc-h{height:42px;display:flex;align-items:center;gap:8px;padding:0 12px;cursor:pointer;user-select:none;border-radius:12px}
.cc-h b{font:650 11.5px ${UI_FONT};color:var(--ink)}
.cc-h small{flex:1;min-width:0;font:500 10.5px ${UI_FONT};color:var(--faint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cc-h .mt-chev{color:var(--faint);transition:transform .25s ${EASE}}
.cc.open .cc-h .mt-chev{transform:rotate(90deg)}
.cc-dots{display:flex}
.cc-dots i{width:13px;height:13px;border-radius:50%;margin-left:-4px;box-shadow:0 0 0 1.5px #fff}
.cc-b{padding:0 10px 10px;display:flex;flex-direction:column;gap:8px}
.cc-bar{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;align-items:center}
.cc-bar .mt-search{margin:0;min-width:0;animation:none;height:30px}
.cc-bar .dp-seg button{padding:0 8px}
.cc-g{content-visibility:auto;contain-intrinsic-size:auto 220px}
.cc-gt{display:flex;align-items:baseline;gap:6px;margin:6px 2px 6px;font:650 9.5px ${UI_FONT};letter-spacing:.08em;text-transform:uppercase;color:var(--mute)}
.cc-gt span{font:500 9.5px ${MONO_FONT};letter-spacing:0;color:var(--faint);text-transform:none}
.cc-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}
.cc-sw{position:relative;display:flex;flex-direction:column;align-items:center;gap:3px;min-width:0;padding:6px 2px 5px;border:none;border-radius:9px;background:transparent;cursor:pointer;outline:none;
  transition:background .15s}
.cc-sw:hover{background:#f6f3ee}
.cc-sw:focus-visible{box-shadow:0 0 0 2px rgba(234,88,12,.4)}
.cc-sw.brush{background:#fff4ec;box-shadow:0 0 0 1.5px var(--acc)}
.cc-ball{width:40px;height:40px;border-radius:50%;box-shadow:0 5px 8px -5px rgba(40,30,20,.55),inset 0 0 0 .5px rgba(0,0,0,.12);transition:transform .25s ${EASE}}
.cc-sw:hover .cc-ball{transform:translateY(-2px) scale(1.06)}
.cc-sw .cd{font:600 9.5px ${MONO_FONT};color:var(--body);white-space:nowrap}
.cc-sw .nm{width:100%;font:500 9px ${UI_FONT};color:var(--faint);text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cc-sw .ok{position:absolute;top:4px;right:6px;width:13px;height:13px;border-radius:50%;background:var(--acc);color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 1.5px #fff}
.cc-note{font:500 10px ${UI_FONT};color:var(--faint);text-align:center;padding:2px 4px 0}
/* ayar kartı */
@keyframes mtCard{0%{opacity:0;transform:translateY(-8px) scale(.985)}100%{opacity:1;transform:none}}
.mt-card{grid-column:1 / -1;position:relative;padding:12px;border-radius:14px;background:#fff;box-shadow:0 0 0 1px rgba(234,88,12,.22),0 14px 30px -22px rgba(40,30,20,.5);
  animation:mtCard .36s ${EASE};display:flex;flex-direction:column;gap:12px}
.mt-card::before{content:'';position:absolute;top:-6px;left:calc(var(--x) - 6px);width:11px;height:11px;background:#fff;transform:rotate(45deg);box-shadow:-1px -1px 0 0 rgba(234,88,12,.22)}
.mt-ctop{display:flex;gap:10px;align-items:center}
.mt-ctop .orb{width:64px;height:64px;flex-shrink:0}
.mt-ctop .orb img,.mt-ctop .orb i{width:100%;height:100%;display:block;border-radius:50%;object-fit:contain}
.mt-fields{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
.mt-in{width:100%;height:30px;border:none;outline:none;border-radius:8px;padding:0 9px;background:#f7f5f1;box-shadow:0 0 0 1px #ebe6de;font:600 12.5px ${UI_FONT};color:var(--ink);transition:box-shadow .15s,background .15s}
.mt-in:hover{box-shadow:0 0 0 1px #d6cec3}
.mt-in:focus{background:#fff;box-shadow:0 0 0 1px rgba(234,88,12,.55),0 0 0 3px rgba(234,88,12,.08)}
.mt-pair{display:flex;gap:6px;align-items:center}
.mt-selw{position:relative;flex:1;min-width:0}
.mt-sel{width:100%;height:26px;border:none;outline:none;border-radius:7px;padding:0 22px 0 8px;background:#f7f5f1;box-shadow:0 0 0 1px #ede8e0;appearance:none;cursor:pointer;
  font:550 11px ${UI_FONT};color:var(--body);transition:box-shadow .15s}
.mt-sel:hover{box-shadow:0 0 0 1px #d6cec3}
.mt-selw svg{position:absolute;right:7px;top:50%;transform:translateY(-50%) rotate(90deg);color:#b0a89e;pointer-events:none}
.mt-blk{display:flex;flex-direction:column;gap:6px}
.mt-cap{font:650 9.5px ${UI_FONT};letter-spacing:.1em;text-transform:uppercase;color:var(--faint);padding-left:1px}
.mt-chip{position:relative;width:32px;height:30px;border-radius:8px;flex-shrink:0;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(0,0,0,.12);overflow:hidden}
.mt-chip.tint{width:22px;height:22px;border-radius:50%;box-shadow:0 0 0 1px rgba(0,0,0,.14),0 0 0 3px #fff,0 0 0 4px #e6e1d9}
.mt-chip input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;height:100%}
.mt-tex{position:relative;height:76px;border-radius:10px;overflow:hidden;background-color:#efebe4;background-repeat:repeat-x;background-size:auto 100%;box-shadow:inset 0 0 0 1px rgba(60,50,40,.12)}
.mt-tex.over{box-shadow:inset 0 0 0 2px var(--acc)}
.mt-tex .ax{position:absolute;left:7px;bottom:7px;height:20px;padding:0 8px 0 6px;border-radius:99px;display:flex;align-items:center;gap:5px;background:rgba(28,25,23,.7);
  backdrop-filter:blur(4px);color:#fff;font:650 9.5px ${UI_FONT};letter-spacing:.06em}
.mt-tex .ax svg{color:#fdba74}
.mt-tex .tb{position:absolute;top:6px;right:6px;display:flex;gap:4px}
.mt-tex .tb button{height:24px;padding:0 8px;display:flex;align-items:center;gap:5px;border:none;border-radius:7px;background:rgba(255,255,255,.92);box-shadow:0 1px 3px rgba(40,30,20,.2);
  font:600 10.5px ${UI_FONT};color:var(--body);cursor:pointer;outline:none;transition:color .12s}
.mt-tex .tb button:hover{color:var(--acc)}
.mt-tex .tb button svg{transition:transform .35s ${SPRING}}
.mt-tex .tb button:active svg{transform:rotate(90deg)}
.mt-drop{height:76px;border-radius:10px;border:1.5px dashed #d8d0c5;display:flex;align-items:center;justify-content:center;gap:8px;color:var(--mute);font:600 11.5px ${UI_FONT};cursor:pointer;
  transition:border-color .15s,color .15s,background .15s}
.mt-drop:hover,.mt-drop.over{border-color:var(--acc);color:var(--acc);background:#fffaf6}
.mt-opts{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.mt-opt{display:flex;align-items:center;gap:9px;height:42px;padding:0 10px 0 8px;border:none;border-radius:10px;background:#f7f5f1;box-shadow:0 0 0 1px #ebe6de;color:var(--mute);
  font:600 11.5px ${UI_FONT};cursor:pointer;outline:none;text-align:left;transition:background .15s,box-shadow .15s,color .15s}
.mt-opt:hover{box-shadow:0 0 0 1px #d6cec3;color:var(--ink)}
.mt-opt.on{background:#fff;color:var(--ink);box-shadow:0 0 0 1.5px rgba(234,88,12,.5)}
.mt-opt svg{flex-shrink:0;color:#b0a89e;transition:color .15s}
.mt-opt.on svg{color:var(--acc)}
.mt-opt .wv{transition:transform .5s ${SPRING};transform-origin:20px 13px}
.mt-opt:hover .wv.free{transform:rotate(90deg)}
.mt-num{display:flex;align-items:center;gap:3px;flex:1;min-width:0;height:30px;padding:0 8px;border-radius:8px;background:#fff;box-shadow:0 0 0 1px #e8e2d9;transition:box-shadow .12s}
.mt-num:focus-within{box-shadow:0 0 0 1px rgba(234,88,12,.55),0 0 0 3px rgba(234,88,12,.08)}
.mt-num > label{font:600 9.5px ${UI_FONT};letter-spacing:.05em;text-transform:uppercase;color:var(--faint);white-space:nowrap}
.mt-num input{flex:1;min-width:0;width:100%;border:none;outline:none;background:transparent;text-align:right;font:600 12px ${MONO_FONT};color:var(--ink)}
.mt-num span{font:500 10px ${UI_FONT};color:var(--faint)}
.mt-foot{display:flex;align-items:center;gap:6px;padding-top:10px;border-top:1px solid #f0ece6}
.mt-foot span{flex:1;font:500 10.5px ${UI_FONT};color:var(--faint)}
.mt-fb{height:28px;padding:0 10px;display:flex;align-items:center;gap:5px;border:none;border-radius:8px;background:#f7f5f1;box-shadow:0 0 0 1px #ebe6de;color:var(--body);
  font:600 11px ${UI_FONT};cursor:pointer;outline:none;transition:background .12s,color .12s,box-shadow .12s}
.mt-fb:hover{background:#fff;box-shadow:0 0 0 1px #d6cec3;color:var(--ink)}
.mt-fb.del:hover{color:#dc2626;box-shadow:0 0 0 1px #fecaca;background:#fef2f2}
.mt-addcat{display:flex;align-items:center;justify-content:center;gap:7px;margin:12px 12px 18px;width:calc(100% - 24px);height:34px;border:none;border-radius:10px;background:transparent;
  box-shadow:inset 0 0 0 1.5px #e4ddd3;color:var(--mute);font:600 11.5px ${UI_FONT};cursor:pointer;outline:none;transition:box-shadow .15s,color .15s,background .15s}
.mt-addcat:hover{box-shadow:inset 0 0 0 1.5px var(--acc);color:var(--acc);background:#fffaf6}
.mt-tabs{position:relative;display:grid;grid-template-columns:1fr 1fr 1fr;margin:0 12px 10px;padding:3px;border-radius:10px;background:#efebe4}
.mt-tabs .pill{position:absolute;top:3px;bottom:3px;left:3px;width:calc((100% - 6px) / 3);border-radius:8px;background:#fff;box-shadow:0 1px 2px rgba(40,30,20,.12);transition:transform .38s ${EASE}}
.mt-tabs button{position:relative;z-index:1;height:28px;border:none;background:transparent;cursor:pointer;outline:none;font:600 11.5px ${UI_FONT};color:var(--mute);transition:color .2s}
.mt-tabs button.on{color:var(--ink)}
.ph-chips{display:flex;gap:5px;overflow-x:auto;padding:0 12px 9px;scrollbar-width:none}
.ph-chips::-webkit-scrollbar{display:none}
.ph-chip{flex-shrink:0;height:26px;padding:0 11px;border:none;border-radius:99px;background:#fff;box-shadow:0 0 0 1px var(--line);font:600 11px ${UI_FONT};color:var(--mute);cursor:pointer;outline:none;
  transition:background .15s,color .15s,box-shadow .15s}
.ph-chip:hover{color:var(--ink);box-shadow:0 0 0 1px #d6cec3}
.ph-chip.on{background:var(--ink);color:#fff;box-shadow:none}
.ph-bar{display:grid;grid-template-columns:minmax(0,1fr) 104px;gap:6px;align-items:center;padding:0 12px 10px}
.ph-bar .mt-search{margin:0;min-width:0;animation:none}
.ph-bar .mt-selw{min-width:0}
.ph-bar .mt-sel{height:32px;border-radius:9px;background:#fff;box-shadow:0 0 0 1px var(--line)}
.ph-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:0 12px 10px}
@keyframes phIn{0%{opacity:0;transform:translateY(14px) scale(.96)}100%{opacity:1;transform:none}}
.ph-tile{position:relative;display:flex;flex-direction:column;border:none;padding:0;background:#fff;border-radius:12px;box-shadow:0 0 0 1px var(--line);cursor:pointer;outline:none;text-align:left;
  overflow:hidden;animation:phIn .5s ${EASE} backwards;transition:box-shadow .2s,transform .3s ${EASE}}
.ph-tile:hover{box-shadow:0 0 0 1px #d6cec3,0 12px 22px -16px rgba(40,30,20,.5);transform:translateY(-2px)}
.ph-tile .im{position:relative;aspect-ratio:1;background:#efebe4;overflow:hidden}
.ph-tile .im img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .6s ${EASE}}
.ph-tile:hover .im img{transform:scale(1.06)}
.ph-tile .tx{padding:7px 9px 8px;display:flex;flex-direction:column;gap:1px}
.ph-tile .tx b{font:600 11px ${UI_FONT};color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ph-tile .tx small{font:500 10px ${MONO_FONT};color:var(--faint)}
.ph-act{position:absolute;right:7px;bottom:7px;height:24px;padding:0 9px;border-radius:99px;display:flex;align-items:center;gap:4px;background:rgba(255,255,255,.94);
  box-shadow:0 1px 4px rgba(40,30,20,.22);font:650 10.5px ${UI_FONT};color:var(--body);opacity:0;transform:translateY(4px);transition:opacity .2s,transform .25s ${EASE}}
.ph-tile:hover .ph-act,.ph-act.busy,.ph-act.done{opacity:1;transform:none}
.ph-act.done{background:#ecfdf5;color:#047857}
.ph-act.busy svg{animation:phSpin .8s linear infinite}
@keyframes phSpin{to{transform:rotate(360deg)}}
.ph-more{display:block;margin:0 12px 12px;width:calc(100% - 24px);height:32px;border:none;border-radius:9px;background:#fff;box-shadow:0 0 0 1px var(--line);font:600 11px ${UI_FONT};
  color:var(--mute);cursor:pointer;outline:none}
.ph-more:hover{color:var(--ink);box-shadow:0 0 0 1px #d6cec3}
.ph-err{margin:0 12px 10px;padding:9px 11px;border-radius:10px;background:#fef2f2;box-shadow:0 0 0 1px #fecaca;font:500 11px ${UI_FONT};color:#b91c1c;display:flex;flex-direction:column;gap:4px}
.ph-err a{color:#b91c1c;font-weight:650}
.ph-credit{padding:4px 16px 16px;font:500 10.5px ${UI_FONT};color:var(--faint);text-align:center}
.ph-credit a{color:var(--mute);text-decoration:none;border-bottom:1px solid #ddd6cc}
.mt-src{font:500 10.5px ${UI_FONT};color:var(--faint);text-decoration:none}
.mt-src:hover{color:var(--acc)}
/* kabartma (normal haritası) satırı */
.mt-rel{display:flex;align-items:center;gap:9px}
.mt-rel label{font:600 10.5px ${UI_FONT};color:var(--mute);flex-shrink:0;width:42px}
.mt-rel input[type=range]{flex:1;min-width:0;accent-color:var(--acc);height:16px}
.mt-rel output{width:34px;text-align:right;font:600 10.5px ${MONO_FONT};color:var(--body)}
.mt-maps{display:flex;gap:4px;flex-wrap:wrap}
.mt-maps span{height:18px;padding:0 6px;border-radius:5px;display:flex;align-items:center;background:#f4f1ec;font:600 9.5px ${MONO_FONT};color:var(--faint);letter-spacing:.02em}
.mt-maps span.on{background:#fff4ec;color:#c2410c;box-shadow:0 0 0 1px rgba(234,88,12,.2)}
.mt-empty{padding:28px 20px;text-align:center;font:500 11.5px ${UI_FONT};color:var(--faint)}
`;

// ═════════════════════════════════════════ PARÇALAR ═════════════════════════════════════════
/** Malzeme topu (küçük resim; hazır değilken ışıltı ya da düz renk). */
function Orb({ m, flat }: { m: YMat; /** hazır değilken renkli daire (ışıltı yerine) */ flat?: boolean }) {
  useMats(s => s.thumbVer);
  const url = matThumb(m);
  return url ? <img src={url} alt="" draggable={false} /> : flat ? <i style={{ background: m.surface === 'image' && m.proc ? m.proc.a : m.color }} /> : <span className="ld" />;
}
/** Desen yönü resmi: levha + damar çizgileri; Matters = yön oku, Free = dönme okları. */
const GrainArt = ({ g }: { g: Grain }) => (
  <svg width="40" height="26" viewBox="0 0 40 26" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="1.5" y="2.5" width="37" height="21" rx="3" strokeWidth="1.3" />
    <g className={`wv ${g}`}>
      <path d="M6 9c4-2 8 2 12 0s8-2 12 0" strokeWidth="1" opacity=".55" />
      <path d="M6 13c4-2 8 2 12 0s8-2 12 0" strokeWidth="1" opacity=".55" />
      <path d="M6 17c4-2 8 2 12 0s8-2 12 0" strokeWidth="1" opacity=".55" />
    </g>
    {g === 'matters'
      ? <><path d="M9 21h21" strokeWidth="1.6" /><path d="M27 18.5l3 2.5-3 2.5" strokeWidth="1.6" /></>
      : <><path d="M29 19.5a5 5 0 1 1-1.6-6" strokeWidth="1.5" /><path d="M27.6 10.6l-.3 3 3-.2" strokeWidth="1.5" /></>}
  </svg>
);
/** Kip simgeleri: tek nesne · dolap içinde bir katman · katman yığını. */
const MODE_ICON: Record<MatMode, React.ReactNode> = {
  object: <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5z" /><path d="M2.5 5 8 8.2 13.5 5M8 8.2v6" /></svg>,
  module: <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><rect x="2.5" y="1.8" width="11" height="12.4" rx="1.2" /><rect x="4.6" y="3.9" width="6.8" height="3.6" rx=".6" fill="currentColor" stroke="none" opacity=".85" /><path d="M4.6 10h6.8M4.6 12h6.8" opacity=".55" /></svg>,
  layer: <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M8 2 14 5.2 8 8.4 2 5.2z" /><path d="M2 8.2 8 11.4l6-3.2M2 11 8 14.2l6-3.2" opacity=".6" /></svg>,
};
const MODES: Array<{ k: MatMode; label: string; title: string }> = [
  { k: 'object', label: 'Object', title: 'Assign to the object — only the part you click' },
  { k: 'module', label: 'Module', title: "Assign to the module's layer — every part of that cabinet (or door / window) on the clicked part's layer" },
  { k: 'layer', label: 'Layer', title: "Assign to the layer — everything on the clicked part's layer, in one go (Layers in Accessories)" },
];
const Chev = ({ s = 12, cls }: { s?: number; cls?: string }) => <ChevronRight size={s} strokeWidth={2.2} className={cls} />;
function Sel({ value, options, onChange, title }: { value: string; options: Array<[string, string]>; onChange: (v: string) => void; title: string }) {
  return (
    <div className="mt-selw" title={title}>
      <select className="mt-sel" value={value} onChange={e => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <Chev s={11} />
    </div>
  );
}
/** Taslaklı sayı kutusu: Enter / blur onaylar, Esc geri alır. */
function Num({ label, value, unit, min = 1, max = 100000, onCommit, title }: { label: string; value: number; unit: string; min?: number; max?: number; onCommit: (v: number) => void; title: string }) {
  const [d, setD] = useState<string | null>(null);
  useEffect(() => setD(null), [value]);
  const commit = () => {
    if (d == null) return;
    const v = parseFloat(d.replace(',', '.')); setD(null);
    if (Number.isFinite(v)) { const c = Math.min(max, Math.max(min, v)); if (c !== value) onCommit(Math.round(c * 10) / 10); }
  };
  return (
    <label className="mt-num" title={title}>
      <label>{label}</label>
      <input inputMode="decimal" value={d ?? String(Math.round(value * 10) / 10)} onChange={e => setD(e.target.value)} onBlur={commit} onFocus={e => e.target.select()}
        onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { e.stopPropagation(); setD(null); } }} />
      <span>{unit}</span>
    </label>
  );
}

// ═════════════════════════════════════════ AYAR KARTI ═════════════════════════════════════════
/** Kutucuğa tık: malzeme fırça olur (boya aracı açılır). Ayar kartı yalnız Edit ile açılır; başka bir malzemenin kartı açıksa kart bu malzemeye geçer. */
const pickMat = (id: string, selId: string | null) => { if (selId && selId !== id) selectMat(id); else setBrush(id); };
const dimTxt = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)} m` : `${Math.round(v)} mm`);
const srcOf = (label?: string): NetSrc | null => (Object.keys(NET_SRC) as NetSrc[]).find(k => NET_SRC[k].label === label) ?? null;
function MatCard({ m, cats, x = '50%' }: { m: YMat; cats: MatCategory[]; x?: string }) {
  const types = useMats(s => s.types), used = useMats(s => matUseCount(m.id, s));
  useMats(s => s.thumbVer);
  const [newType, setNewType] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [over, setOver] = useState(false), [wantTex, setWantTex] = useState(false);
  useEffect(() => setWantTex(false), [m.id]);
  const fileRef = useRef<HTMLInputElement>(null);
  const flat = matFlat(m), p = (x: Partial<YMat>) => patchMat(m.id, x), image = m.surface === 'image';
  const load = async (f: File | undefined | null) => {
    if (!f) return;
    if (!/^image\//.test(f.type)) { setErr('Use a JPEG, PNG or WebP image'); return; }
    setErr(null);
    try { await importImage(m.id, f); } catch (e) { setErr((e as Error).message || 'The image could not be read'); }
  };
  const drop = { onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); void load(e.dataTransfer.files[0]); } };
  const fin = finishKey(m.finish);
  return (
    <div className="mt-card" style={{ ['--x' as string]: x }} data-mat-card={m.id} onClick={e => e.stopPropagation()}>
      <div className="mt-ctop">
        <div className="orb"><Orb m={m} flat /></div>
        <div className="mt-fields">
          <input className="mt-in" value={m.name} spellCheck={false} onChange={e => p({ name: e.target.value })} title="Name" aria-label="Material name" />
          <div className="mt-pair">
            <Sel value={m.cat} title="Category — the heading it is listed under" options={cats.map(c => [c.id, c.name] as [string, string])} onChange={v => { p({ cat: v }); setOpenCat(v); }} />
            {newType != null ? (
              <input className="mt-in" style={{ height: 26, fontSize: 11, flex: 1 }} autoFocus value={newType} placeholder="New type" onChange={e => setNewType(e.target.value)}
                onBlur={() => { if (newType.trim()) { addType(newType); p({ type: newType.trim() }); } setNewType(null); }}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setNewType(null); } }} />
            ) : (
              <Sel value={m.type} title="Type — roles are attached to types later" options={[...types.map(t => [t, t] as [string, string]), ...(types.includes(m.type) ? [] : [[m.type, m.type] as [string, string]]), ['__new', '+ New type…']]}
                onChange={v => (v === '__new' ? setNewType('') : p({ type: v }))} />
            )}
          </div>
        </div>
      </div>

      <div className="mt-blk">
        <div className="dp-seg" role="tablist">
          <button className={!image && !wantTex ? 'on' : ''} onClick={() => { setWantTex(false); if (image) p({ surface: 'color', grain: 'free' }); }} title="A plain colour">Colour</button>
          <button className={image || wantTex ? 'on' : ''} onClick={() => { if (m.img || m.proc) p({ surface: 'image', color: '#ffffff' }); else setWantTex(true); }} title="A texture image (JPEG / PNG)">Texture</button>
        </div>
        {!image && wantTex ? (
          <div className={`mt-drop${over ? ' over' : ''}`} onClick={() => fileRef.current?.click()} {...drop}><Upload size={15} strokeWidth={2} />Drop an image or click</div>
        ) : !image ? (
          <div className="mt-pair">
            <label className="mt-chip" style={{ background: m.color }} title="Pick a colour"><input type="color" value={m.color} onChange={e => p({ color: e.target.value })} /></label>
            <input className="mt-in" style={{ fontFamily: MONO_FONT, fontSize: 12, textTransform: 'uppercase' }} value={m.color}
              onChange={e => { const v = e.target.value.trim(); if (/^#[0-9a-f]{6}$/i.test(v)) p({ color: v }); }} title="Colour (hex)" spellCheck={false} />
          </div>
        ) : (
          <>
            <div className={`mt-tex${over ? ' over' : ''}`} style={flat ? { backgroundImage: `url(${flat})` } : undefined} {...drop}>
              <span className="ax" title="The pattern runs along X — on a part it follows the part's arrow">
                <svg width="22" height="8" viewBox="0 0 22 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M1 4h19M17 1l3 3-3 3" /></svg>GRAIN · X
              </span>
              <div className="tb">
                <button onClick={() => rotateMat(m.id)} title="Turn the image 90° so the pattern lies along X (the image file is not changed)"><RotateCw size={12} strokeWidth={2.2} />90°</button>
                <button onClick={() => fileRef.current?.click()} title="Use another image"><Upload size={12} strokeWidth={2.2} /></button>
              </div>
            </div>
            <div className="mt-pair">
              <Num label="Along" value={m.along} unit="mm" title="Real length of one image tile along the pattern (X)" onCommit={v => p({ along: v })} />
              <Num label="Across" value={m.across} unit="mm" title="Real width of one image tile across the pattern" onCommit={v => p({ across: v })} />
              <label className="mt-chip tint" style={{ background: m.color }} title="Tint — white shows the image as it is"><input type="color" value={m.color} onChange={e => p({ color: e.target.value })} /></label>
            </div>
            <div className="mt-rel" title="Relief — surface depth from the normal map (pores, weave, joints). 0 = flat">
              <label>Relief</label>
              <input type="range" min={0} max={2} step={0.05} value={reliefOf(m)} onChange={e => p({ relief: +e.target.value })} aria-label="Relief" />
              <output>{reliefOf(m).toFixed(2)}</output>
            </div>
            <div className="mt-maps" title="Maps in use — downloaded textures bring their own; for your own image the relief is made from the picture">
              <span className="on">COLOR</span>
              <span className="on" title={m.maps?.normal ? 'Normal map' : 'Normal map — made from the picture'}>{m.maps?.normal ? 'NORMAL' : 'NORMAL · AUTO'}</span>
              <span className={m.maps?.rough ? 'on' : ''}>ROUGH</span>
              <span className={m.maps?.ao ? 'on' : ''}>AO</span>
            </div>
          </>
        )}
        {err && <div style={{ font: `500 11px ${UI_FONT}`, color: '#dc2626' }}>{err}</div>}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { void load(e.target.files?.[0]); e.target.value = ''; }} />
      </div>

      <div className="mt-blk">
        <div className="mt-cap">Grain</div>
        <div className="mt-opts">
          {(['matters', 'free'] as Grain[]).map(g => (
            <button key={g} className={`mt-opt${m.grain === g ? ' on' : ''}`} onClick={() => p({ grain: g })} aria-pressed={m.grain === g}
              title={g === 'matters' ? 'Grain matters — parts are laid on the board along their arrow' : 'Grain free — the cutting layout may turn parts for a better yield; the arrow still sets the listed size and how the pattern starts'}>
              <GrainArt g={g} />{g === 'matters' ? 'Matters' : 'Free'}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-blk">
        <div className="mt-cap">Finish</div>
        <div className="dp-seg">{FINISHES.map(f => <button key={f.key} className={fin === f.key ? 'on' : ''} onClick={() => p({ finish: f.v })}>{f.label}</button>)}</div>
        <div className="mt-pair">
          <label className="mt-num" style={{ flex: '0 0 auto', gap: 8, cursor: 'pointer' }} title="Metallic surface (reflects like metal in Realtime render)">
            <label style={{ cursor: 'pointer' }}>Metal</label>
            <button className={`dp-switch${m.metal ? ' on' : ''}`} onClick={() => p({ metal: !m.metal })} aria-pressed={m.metal} />
          </label>
          <Num label="Opacity" value={Math.round(m.opacity * 100)} unit="%" min={5} max={100} title="100 % = solid · lower = see-through (glass)" onCommit={v => p({ opacity: v / 100 })} />
        </div>
      </div>

      <div className="mt-foot">
        <span>{used ? `Used ${used}×` : 'Not used yet'}{m.srcId && srcOf(m.src) && <> · <a className="mt-src" href={NET_SRC[srcOf(m.src)!].page(m.srcId)} target="_blank" rel="noreferrer" title="Source — CC0">{m.src}</a></>}{m.srcId && m.src && !srcOf(m.src) && <> · {m.src} {m.srcId}</>}</span>
        <button className="mt-fb" onClick={() => duplicateMat(m.id)} title="Duplicate"><Copy size={12} strokeWidth={2} />Copy</button>
        <button className="mt-fb del" onClick={() => deleteMat(m.id)} title={used ? 'Delete — where it is used goes back to plain' : 'Delete'}><Trash2 size={12} strokeWidth={2} /></button>
      </div>
    </div>
  );
}

// ═════════════════════════════════════════ LAKE RENK KARTELALARI ═════════════════════════════════════════
/** Lake topu (CSS): renk + bitişe göre parlama — 2 000 rengi WebGL ile çizmeye gerek yok, kartelada hızlı ve hafif. */
const lacquerBall = (hex: string, finish: number): React.CSSProperties => {
  const gloss = 1 - finish;   // 0 = mat … 1 = ayna
  return { background: `radial-gradient(circle at 34% 28%, rgba(255,255,255,${(0.18 + gloss * 0.62).toFixed(2)}) 0%, rgba(255,255,255,0) ${Math.round(48 - gloss * 26)}%),`
    + ` radial-gradient(circle at 68% 78%, rgba(0,0,0,.34) 0%, rgba(0,0,0,0) 62%), ${hex}` };
};
/** Lacquer başlığının altında: RAL Classic / RAL Design kartelaları. Renge tık → lake malzemesi (seçilen bitişle) + fırça. */
function ColourCards({ brush }: { brush: string | null }) {
  const mats = useMats(s => s.mats);
  const [open, setOpen] = useState(false), [card, setCard] = useState<CardId>('ral'), [q, setQ] = useState(''), [fin, setFin] = useState(FINISHES[0].v);
  const [data, setData] = useState<Record<CardId, CardColour[]> | null>(null), [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open && !data) colourCards().then(setData).catch(e => setErr((e as Error).message || 'could not load')); }, [open, data]);
  const ql = q.trim().toLowerCase().replace(/^ral\s*/, '');
  const list = (data?.[card] ?? []).filter(c => !ql || c.code.includes(ql) || c.code.replace(/\s/g, '').includes(ql.replace(/\s/g, '')) || c.name.toLowerCase().includes(ql));
  const groups: Array<[string, CardColour[]]> = [];
  for (const c of list) { const g = groups[groups.length - 1]; if (g && g[0] === c.group) g[1].push(c); else groups.push([c.group, [c]]); }
  const dots = ['#F4F8F4', '#CBD0CC', '#373F43', '#0A0A0D', '#A02128'];
  return (
    <div className={`cc${open ? ' open' : ''}`} data-colour-cards>
      <div className="cc-h" onClick={() => setOpen(!open)} title="RAL colour cards — click a colour to add it as a lacquer">
        <b>Colour cards</b><small>RAL Classic · RAL Design</small>
        {!open && <span className="cc-dots">{dots.map(d => <i key={d} style={lacquerBall(d, 0.5)} />)}</span>}
        <Chev s={13} cls="mt-chev" />
      </div>
      {open && (
        <div className="cc-b">
          <div className="dp-seg" role="tablist">
            {(Object.keys(COLOUR_CARDS) as CardId[]).map(k => (
              <button key={k} className={card === k ? 'on' : ''} onClick={() => setCard(k)} data-card={k}>{COLOUR_CARDS[k].label}{data ? ` · ${data[k].length}` : ''}</button>
            ))}
          </div>
          <div className="cc-bar">
            <label className="mt-search"><Search size={13} strokeWidth={2} />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder={card === 'ral' ? '9010, ivory…' : '080 80 10…'} spellCheck={false}
                onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setQ(''); } }} />
            </label>
            <div className="dp-seg" title="Finish of the lacquer you add">
              {FINISHES.slice(0, 3).map(f => <button key={f.key} className={finishKey(fin) === f.key ? 'on' : ''} onClick={() => setFin(f.v)}>{f.label}</button>)}
            </div>
          </div>
          {err ? <div className="ph-err" style={{ margin: 0 }}>Colour cards could not be loaded — {err}.</div> : !data ? <div className="mt-empty">Loading…</div> : (
            <>
              {groups.map(([g, cs]) => (
                <div key={g} className="cc-g">
                  <div className="cc-gt">{g}<span>{cs.length}</span></div>
                  <div className="cc-grid">
                    {cs.map(c => {
                      const have = cardMat(c, fin, mats);
                      return (
                        <button key={c.code} className={`cc-sw${have && have.id === brush ? ' brush' : ''}`} onClick={() => applyCardColour(c, fin)} data-ral={c.code}
                          title={`RAL ${c.code}${c.name ? ` ${c.name}` : ''} · ${c.hex.toUpperCase()}${have ? ' — in your library (click to paint)' : ' — click to add it as a lacquer and paint'}`}>
                          <span className="cc-ball" style={lacquerBall(c.hex, fin)} />
                          {have && <span className="ok"><Check size={9} strokeWidth={3} /></span>}
                          <span className="cd">{c.code}</span>
                          {c.name && <span className="nm">{c.name}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              {!list.length && <div className="mt-empty">Nothing matches “{q}”</div>}
              <div className="cc-note">Screen colours are approximate — check against an official RAL fan deck.</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ═════════════════════════════════════════ KATEGORİ ═════════════════════════════════════════
function CategoryBlock({ c, mats, open, cats, selId, brush, forceOpen, renaming, setRenaming, catName }: {
  c: MatCategory; mats: YMat[]; open: boolean; cats: MatCategory[]; selId: string | null; brush: string | null; forceOpen: boolean;
  renaming: boolean; setRenaming: (b: boolean) => void; catName: string;
}) {
  const shown = open || forceOpen;
  const [name, setName] = useState(c.name);
  useEffect(() => setName(c.name), [c.name, renaming]);
  const assign = useMats(s => s.assign);
  const usedOf: Record<string, number> = {};
  for (const v of Object.values(assign)) usedOf[v] = (usedOf[v] ?? 0) + 1;
  // Ayar kartı seçili malzemenin SATIRININ (2'li) hemen altında, iki sütunu kaplayarak açılır; çentik seçili topun altında (%25 / %75).
  const selIdx = mats.findIndex(m => m.id === selId);
  const tiles: React.ReactNode[] = mats.map((m, i) => (
    <div key={m.id} role="button" tabIndex={0} className={`mt-tile${m.id === selId ? ' sel' : ''}${m.id === brush ? ' brush' : ''}`} style={{ ['--d' as string]: `${(i % 2) * 40 + Math.min(i >> 1, 3) * 30}ms` }}
      onClick={() => pickMat(m.id, selId)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickMat(m.id, selId); } }}
      data-mat={m.id} title={`${m.name} · ${m.type} — click to paint with it`}>
      <div className="mt-stage">
        <div className="mt-orb"><Orb m={m} /></div>
        {m.surface === 'image' && m.grain === 'matters' && (
          <span className="mt-bdg g" title="Grain matters"><svg width="11" height="7" viewBox="0 0 11 7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M1 3.5h8.5M7 1l2.5 2.5L7 6" /></svg></span>
        )}
        {usedOf[m.id] ? <span className="mt-bdg u" title={`Used ${usedOf[m.id]}×`}>{usedOf[m.id]}</span> : null}
        {m.maps?.normal && <span className="mt-bdg r" title="PBR — colour, normal, roughness and AO maps">PBR</span>}
        <button className="mt-edit" onClick={e => { e.stopPropagation(); selectMat(m.id === selId ? null : m.id); }} aria-pressed={m.id === selId} data-mat-edit={m.id}
          title={m.id === selId ? 'Close the settings' : 'Edit — settings open below'}><Pencil size={11} strokeWidth={2.2} />{m.id === selId ? 'Close' : 'Edit'}</button>
      </div>
      <div className="tx"><b>{m.name}</b><small>{m.surface === 'image' ? `${m.type} · ${dimTxt(m.along)} × ${dimTxt(m.across)}` : m.type}</small></div>
    </div>
  ));
  tiles.push(
    <button key="__new" className="mt-tile mt-new" onClick={() => addMat(c.id)} title={`New material in ${catName}`}>
      <div className="mt-stage"><Plus size={20} strokeWidth={1.8} />New</div>
    </button>,
  );
  if (selIdx >= 0) tiles.splice(Math.min(tiles.length, selIdx - (selIdx % 2) + 2), 0, <MatCard key="__card" m={mats[selIdx]} cats={cats} x={selIdx % 2 ? '75%' : '25%'} />);
  return (
    <div className={`mt-cat${shown ? ' open' : ''}`} data-mat-cat={c.id}>
      <div className="mt-ch" onClick={() => !renaming && setOpenCat(open ? null : c.id)} onDoubleClick={() => setRenaming(true)}>
        {renaming ? (
          <input autoFocus value={name} onChange={e => setName(e.target.value)} onClick={e => e.stopPropagation()}
            onBlur={() => { renameCategory(c.id, name); setRenaming(false); }}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setRenaming(false); } }} />
        ) : <><span className="mt-cn">{c.name}</span><span className="mt-cc">{mats.length}</span></>}
        {!renaming && (shown ? <>
          <span style={{ flex: 1 }} />
          <button className="mt-hb" onClick={e => { e.stopPropagation(); setRenaming(true); }} title="Rename"><Pencil size={12} strokeWidth={2} /></button>
          {cats.length > 1 && <button className="mt-hb del" onClick={e => { e.stopPropagation(); deleteCategory(c.id); }}
            title={mats.length ? `Delete the heading — its materials move to ${cats.find(x => x.id !== c.id)?.name}` : 'Delete the heading'}><Trash2 size={12} strokeWidth={2} /></button>}
        </> : <span className="mt-minis">{mats.slice(0, 4).map(m => <Orb key={m.id} m={m} flat />)}</span>)}
        <Chev s={13} cls="mt-chev" />
      </div>
      {shown && <div className="mt-grid">{tiles}{c.id === lacquerCat(cats)?.id && <ColourCards brush={brush} />}</div>}
    </div>
  );
}

/** Kaydırınca efekt: görünüme giren kutucuk süzülerek gelir, çıkan geri çekilir (IntersectionObserver; kaydırma kabı kök). */
function useReveal(root: React.RefObject<HTMLDivElement>, dep: unknown): void {
  useLayoutEffect(() => {
    const el = root.current; if (!el) return;
    const io = new IntersectionObserver(es => { for (const e of es) e.target.toggleAttribute('data-in', e.isIntersecting); }, { root: el, rootMargin: '0px 0px -18px 0px', threshold: 0.08 });
    // görünürlük ÖZNİTELİKLE işaretlenir: React className'i yeniden yazınca (fırça / seçim değişince) kaybolmaz, kutucuk yanıp sönmez
    el.querySelectorAll('.mt-tile').forEach(t => io.observe(t));
    return () => io.disconnect();
  }, [root, dep]);
}

// ═════════════════════════════════════════ ÇEVRİMİÇİ KÜTÜPHANE (Poly Haven · ambientCG) ═════════════════════════════════════════
/** Çevrimiçi kütüphane: kategori çipleri · arama · "Add to" · 2'li doku ızgarası. Tık → renk + normal + pürüzlülük + AO indirilir, kütüphaneye malzeme olur. */
const PH_PAGE = 40;
function OnlineView({ src, cats, onShow }: { src: NetSrc; cats: MatCategory[]; onShow: (id: string) => void }) {
  const S = NET_SRC[src];
  const mats = useMats(s => s.mats);
  const [cat, setCat] = useState('wood'), [q, setQ] = useState(''), [target, setTarget] = useState(''), [n, setN] = useState(PH_PAGE);
  const [list, setList] = useState<NetAsset[] | null>(null), [err, setErr] = useState<{ text: string; id?: string } | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let alive = true;
    setList(null); setErr(null); setN(PH_PAGE);
    netAssets(src, cat).then(l => { if (alive) setList(l); }).catch(e => { if (alive) setErr({ text: `Could not reach ${S.label} — ${(e as Error).message || 'network blocked'}.` }); });
    return () => { alive = false; };
  }, [src, cat, S.label]);
  const ql = q.trim().toLowerCase();
  const shown = (list ?? []).filter(a => !ql || a.name.toLowerCase().includes(ql) || a.tags.some(t => t.includes(ql)));
  const add = async (a: NetAsset) => {
    const have = netAdded(a, mats);
    if (have) { onShow(have.id); return; }
    if (busy[a.id]) return;
    setBusy(b => ({ ...b, [a.id]: true })); setErr(null);
    try { await netImport(a, cat, target || null); }
    catch (e) { setErr({ text: `${a.name} could not be downloaded — ${(e as Error).message || 'network blocked'}.`, id: a.id }); }
    finally { setBusy(b => { const c = { ...b }; delete c[a.id]; return c; }); }
  };
  const m = dimTxt;
  return (
    <>
      <div className="ph-chips">
        {S.cats.map(c => <button key={c.k} className={`ph-chip${cat === c.k ? ' on' : ''}`} onClick={() => setCat(c.k)}>{c.label}</button>)}
      </div>
      <div className="ph-bar">
        <label className="mt-search"><Search size={13} strokeWidth={2} />
          <input value={q} onChange={e => { setQ(e.target.value); setN(PH_PAGE); }} placeholder="Oak, walnut, linen…" spellCheck={false}
            onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setQ(''); } }} />
        </label>
        <Sel value={target} title="Category the downloaded material goes to — Auto: by its kind (Veneer, Floor, Fabric, Metal, Wall)"
          options={[['', 'Add to: Auto'], ...cats.map(c => [c.id, c.name] as [string, string])]} onChange={setTarget} />
      </div>
      {err && (
        <div className="ph-err">{err.text}
          {err.id && <a href={S.page(err.id)} target="_blank" rel="noreferrer">Open it on {S.label} — download the colour JPG and drop it on a material <ExternalLink size={10} style={{ verticalAlign: -1 }} /></a>}
        </div>
      )}
      {!list && !err ? <div className="mt-empty">Loading {S.label}…</div> : (
        <>
          <div className="ph-grid">
            {shown.slice(0, n).map((a, i) => {
              const have = netAdded(a, mats), b = !!busy[a.id];
              return (
                <button key={a.id} className="ph-tile" style={{ animationDelay: `${Math.min(i % PH_PAGE, 12) * 30}ms` }} onClick={() => void add(a)} data-ph={a.id} data-src={src}
                  title={have ? `${a.name} — in your library (click to show it)` : `${a.name} — click to add it to your materials (CC0)`}>
                  <div className="im">
                    <img src={a.thumb} alt="" loading="lazy" crossOrigin="anonymous" draggable={false} />
                    <span className={`ph-act${b ? ' busy' : have ? ' done' : ''}`}>
                      {b ? <><Loader2 size={11} strokeWidth={2.4} />Adding</> : have ? <><Check size={11} strokeWidth={2.6} />Added</> : <><Plus size={11} strokeWidth={2.6} />Add</>}
                    </span>
                  </div>
                  <div className="tx"><b>{a.name}</b><small>{a.dims ? `${m(a.dims[0])} × ${m(a.dims[1])}` : 'PBR · 1K'}</small></div>
                </button>
              );
            })}
          </div>
          {shown.length > n && <button className="ph-more" onClick={() => setN(n + PH_PAGE)}>Show more · {shown.length - n}</button>}
          {list && !shown.length && <div className="mt-empty">Nothing matches “{q}”</div>}
        </>
      )}
      <div className="ph-credit">Textures by <a href={S.home} target="_blank" rel="noreferrer">{S.label}</a> · CC0, free for any use</div>
    </>
  );
}

// ═════════════════════════════════════════ PANEL ═════════════════════════════════════════
export const MaterialsPanel: React.FC = () => {
  const open = useDraft(s => s.matOpen), drawer = useAppStore(s => !!s.drawerEdit), chromeBottom = useChrome().bottom;
  const loaded = useMats(s => s.loaded), cats = useMats(s => s.cats), mats = useMats(s => s.mats), openCat = useMats(s => s.openCat);
  const selId = useMats(s => s.selId), brush = useMats(s => s.brush), tool = useMats(s => s.tool), mode = useMats(s => s.mode);
  const [q, setQ] = useState(''), [searching, setSearching] = useState(false), [renaming, setRenaming] = useState<string | null>(null);
  const [view, setView] = useState<'lib' | NetSrc>('lib');
  const rootRef = useRef<HTMLDivElement>(null), scrollRef = useRef<HTMLDivElement>(null), was = useRef(open);
  useEffect(() => {
    if (open) {
      void loadMaterials();
      if (!was.current) { playPanelEntrance(rootRef.current); if (useMats.getState().brush && !useMats.getState().tool) setMatTool('paint'); }
    } else if (was.current) { setMatTool(null); }
    was.current = open;
  }, [open]);
  useEffect(() => { if (drawer && open) setMatOpen(false); }, [drawer, open]);
  // Esc: önce boyamayı bırak, sonra seçili malzemenin kartını kapat.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== 'Escape' || (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA'))) return;
      const s = useMats.getState();
      if (s.tool) { setMatTool(null); e.stopImmediatePropagation(); e.preventDefault(); }
      else if (s.selId) { useMats.setState({ selId: null }); e.stopImmediatePropagation(); e.preventDefault(); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open]);
  const ql = q.trim().toLowerCase();
  // Seçilen malzeme görünmüyorsa (Poly Haven'dan "Added" → kütüphanede göster, damlalık) liste ona kayar.
  useEffect(() => {
    if (view !== 'lib' || !selId) return;
    const t = setTimeout(() => {
      const root = scrollRef.current, el = root?.querySelector(`[data-mat="${selId}"]`) as HTMLElement | null;
      if (!root || !el) return;
      const r = el.getBoundingClientRect(), b = root.getBoundingClientRect();
      if (r.top < b.top || r.bottom > b.bottom) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 120);
    return () => clearTimeout(t);
  }, [selId, view]);
  useReveal(scrollRef, `${openCat}|${selId}|${brush}|${ql}|${mats.length}|${loaded}|${open}|${view}`);
  if (drawer) return null;

  const catName = (id: string) => cats.find(c => c.id === id)?.name ?? '';
  const match = (m: YMat) => !ql || m.name.toLowerCase().includes(ql) || m.type.toLowerCase().includes(ql) || catName(m.cat).toLowerCase().includes(ql);
  const sorted = [...cats].sort((a, b) => a.order - b.order);
  const bm = brush ? mats.find(m => m.id === brush) ?? null : null;
  const mi = MODES.findIndex(x => x.k === mode);

  return (
    <div ref={rootRef} className="dp-root mt" data-materials-panel="" style={{
      position: 'absolute', top: 0, left: 0, bottom: chromeBottom, width: MAT_W, zIndex: open ? 37 : 34, pointerEvents: 'none',
      transform: open ? 'translateX(0)' : `translateX(-${MAT_W}px)`, transition: `transform ${PANEL_SLIDE}`,
    }}>
      <style>{PANEL_CSS}{CSS}</style>
      <div style={{
        display: 'flex', flexDirection: 'column', height: '100%', background: P.bg, borderRight: `1px solid ${P.border}`, pointerEvents: 'auto',
        boxShadow: open ? '4px 0 18px -8px rgba(40,30,20,0.12),1px 0 2px rgba(40,30,20,0.06)' : 'none', visibility: open ? 'visible' : 'hidden',
        transition: open ? undefined : 'visibility 0s linear 0.72s',
      }}>
        <div className="mt-head">
          <b>Materials</b><i>{loaded ? mats.length : '…'}</i>
          <span style={{ flex: 1 }} />
          {view === 'lib' && <button className={`mt-ib${searching ? ' on' : ''}`} onClick={() => { setSearching(!searching); if (searching) setQ(''); }} title="Search" aria-pressed={searching}><Search size={15} strokeWidth={2} /></button>}
          <button className="mt-ib" onClick={() => setMatOpen(false)} aria-label="Close" title="Close the panel"><X size={16} strokeWidth={2} /></button>
        </div>
        <div className="mt-tabs" role="tablist">
          <span className="pill" style={{ transform: `translateX(${view === 'ph' ? 100 : view === 'acg' ? 200 : 0}%)` }} />
          <button className={view === 'lib' ? 'on' : ''} onClick={() => setView('lib')} role="tab" aria-selected={view === 'lib'} data-mat-view="lib">My library</button>
          {(['ph', 'acg'] as NetSrc[]).map(k => (
            <button key={k} className={view === k ? 'on' : ''} onClick={() => { setView(k); setSearching(false); setQ(''); }} role="tab" aria-selected={view === k} data-mat-view={k}
              title={`Free CC0 textures from ${NET_SRC[k].label} — colour, normal, roughness and AO; click one to add it to your library`}>{NET_SRC[k].label}</button>
          ))}
        </div>
        {view === 'lib' && searching && (
          <label className="mt-search">
            <Search size={13} strokeWidth={2} />
            <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Name, type or category" spellCheck={false}
              onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setQ(''); setSearching(false); } }} />
          </label>
        )}

        {/* FIRÇA: seçili malzeme + araçlar · uygulama kipi */}
        <div className="mt-brush">
          <div className="mt-cur">
            <div className={`mt-ball${tool === 'erase' || tool === 'pick' ? ' tool' : bm ? '' : ' none'}`} onClick={() => bm && selectMat(bm.id)} title={bm ? 'Show its settings' : undefined}>
              {tool === 'erase' ? <i><Eraser size={17} strokeWidth={1.8} /></i> : tool === 'pick' ? <i style={{ color: P.accent }}><Pipette size={17} strokeWidth={1.8} /></i> : bm ? <Orb m={bm} flat /> : <i />}
            </div>
            <div className="t">
              <b>{tool === 'erase' ? 'Remove material' : tool === 'pick' ? 'Pick from the scene' : bm ? bm.name : 'No material'}</b>
              <small>{tool === 'erase' ? 'Click to make plain' : tool === 'pick' ? 'Click an object' : bm ? `${catName(bm.cat)} · ${bm.type}` : 'Choose one below'}</small>
            </div>
            <div className="mt-tools">
              <button className={`mt-tool${tool === 'paint' ? ' on' : ''}`} disabled={!bm} onClick={() => setMatTool(tool === 'paint' ? null : 'paint')} aria-pressed={tool === 'paint'}
                title="Paint — left-click in the 3D view"><Paintbrush size={15} strokeWidth={1.9} /></button>
              <button className={`mt-tool${tool === 'pick' ? ' on' : ''}`} onClick={() => setMatTool(tool === 'pick' ? (bm ? 'paint' : null) : 'pick')} aria-pressed={tool === 'pick'}
                title="Pick — take the material of an object (Alt + click while painting)"><Pipette size={15} strokeWidth={1.9} /></button>
              <button className={`mt-tool${tool === 'erase' ? ' on' : ''}`} onClick={() => setMatTool(tool === 'erase' ? (bm ? 'paint' : null) : 'erase')} aria-pressed={tool === 'erase'}
                title="Remove — make it plain again (uses the same Object / Module / Layer choice)"><Eraser size={15} strokeWidth={1.9} /></button>
            </div>
          </div>
          <div className="mt-modes" role="radiogroup" aria-label="Assign to">
            <span className="pill" style={{ transform: `translateX(${mi * 100}%)` }} />
            {MODES.map(x => (
              <button key={x.k} className={mode === x.k ? 'on' : ''} role="radio" aria-checked={mode === x.k} onClick={() => setMatMode(x.k)} title={x.title} data-mat-mode={x.k}>
                {MODE_ICON[x.k]}{x.label}
              </button>
            ))}
          </div>
        </div>

        <div ref={scrollRef} className="mt-scroll dp-scroll">
          {view !== 'lib' ? <OnlineView key={view} src={view} cats={sorted} onShow={id => { setView('lib'); selectMat(id); }} /> : !loaded ? <div className="mt-empty">Loading…</div> : (
            <>
              {sorted.map(c => {
                const list = mats.filter(m => m.cat === c.id).filter(match);
                if (ql && !list.length) return null;
                return <CategoryBlock key={c.id} c={c} mats={list} open={openCat === c.id} cats={sorted} selId={selId} brush={brush} forceOpen={!!ql} catName={c.name}
                  renaming={renaming === c.id} setRenaming={b => setRenaming(b ? c.id : null)} />;
              })}
              {ql && !mats.some(match) && <div className="mt-empty">Nothing matches “{q}”</div>}
              {!ql && <button className="mt-addcat" onClick={() => { const c = addCategory('New category'); setRenaming(c.id); }}><Plus size={13} strokeWidth={2.2} />New category</button>}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// ═════════════════════════════════════════ SAHNEDE BOYAMA ═════════════════════════════════════════
/* Tuvalin üstünde (R3F içinde): araç açıkken imlecin altındaki nesne bulunur (önündeki katı engeller) ve kipe göre yazılacak anahtar
   (nesne · modülün katmanı · katman) durum çubuğunda yazılır (önizleme yok). SOL TIK BIRAKILINCA uygulanır (5 px'ten çok sürüklenirse görünüm
   döndürmedir, uygulanmaz); ardından gelen click yutulur → panel / gövde seçimi, çift tıkla düzenleme tetiklenmez. Alt + tık ya da Pick =
   nesnenin malzemesini al; Remove = kipteki anahtarı kaldır. */
const shownChain = (o: THREE.Object3D | null) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
function solidHit(o: THREE.Object3D): boolean {
  const a = o as THREE.Object3D & { isMesh?: boolean; isLine2?: boolean; isLineSegments2?: boolean; material?: THREE.Material | THREE.Material[] };
  if (!a.isMesh || a.isLine2 || a.isLineSegments2 || !shownChain(o)) return false;
  const one = Array.isArray(a.material) ? a.material[0] : a.material;
  if (!one || !one.visible || one.colorWrite === false || one.type === 'ShadowMaterial') return false;
  return !(one.transparent && one.opacity < 0.08);
}
/** Arkasındakini gerçekten örten katı mı (opak ve derinlik yazan). */
function occludes(o: THREE.Object3D): boolean {
  const m = (o as THREE.Mesh).material, one = (Array.isArray(m) ? m[0] : m) as THREE.Material | undefined;
  return !!one && one.depthWrite !== false && !(one.transparent && one.opacity < 0.6);
}
const MODE_IDX: Record<MatMode, 0 | 1 | 2> = { object: 0, module: 1, layer: 2 };
/** Kipe göre yazılacak anahtar (katmanı olmayan nesnede nesnenin kendisi). */
const keyFor = (t: MatTarget, mode: MatMode) => t.chain[MODE_IDX[mode]] ?? t.chain[0];
export function MaterialPaintLayer(): null {
  const gl = useThree(s => s.gl), camera = useThree(s => s.camera), scene = useThree(s => s.scene);
  const open = useDraft(s => s.matOpen), tool = useMats(s => s.tool), brush = useMats(s => s.brush), mode = useMats(s => s.mode);
  const live = useRef({ camera, scene }); live.current = { camera, scene };
  useEffect(() => {
    if (!open || !tool) { setPreview(null); return; }
    const el = gl.domElement, rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let raf = 0, last: PointerEvent | null = null, down: { x: number; y: number } | null = null, hover: MatTarget | null = null, eatClick = false;
    const hitAt = (e: { clientX: number; clientY: number }): MatTarget | null => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, live.current.camera);
      for (const h of rc.intersectObjects(live.current.scene.children, true)) {
        if (!solidHit(h.object)) continue;
        const t = targetOf(h.object);
        if (t) return t;
        // Hedef değil: yalnız gerçekten ÖRTEN katı (opak, derinlik yazan — aksesuar, ayak…) arkasındakini engeller. Gövde kutusu (seçim /
        // düzenleme sırasında yarı saydam çizilir, derinlik yazmaz) panelleri örtmez — eskiden ilk vuruş o olduğu için tık boşa gidiyordu.
        if (occludes(h.object)) return null;
      }
      return null;
    };
    const scopeText = (t: MatTarget | null) => {
      if (!t) return null;
      const m = useMats.getState().mode;
      if (m === 'layer' && t.layer) return `${t.label} → layer ${t.layer}`;
      if (m === 'module' && t.layer) return `${t.label} → ${t.module ?? 'module'} · ${t.layer}`;
      return t.layer ? `${t.label} · ${t.layer}` : t.label;
    };
    const status = () => {
      const s = useMats.getState(), m = s.brush ? s.mats.find(x => x.id === s.brush) : null, scope = MODES[MODE_IDX[s.mode]].label;
      const st: SceneToolStatus = s.tool === 'pick'
        ? { label: 'Pick material', type: null, text: 'Click an object to take its material', note: hover?.label ?? null, keys: [{ k: 'Esc', t: 'stop' }] }
        : s.tool === 'erase'
        ? { label: `Remove · ${scope}`, type: null, text: 'Click to make it plain again', note: scopeText(hover), keys: [{ k: 'Esc', t: 'stop' }] }
        : { label: `${m?.name ?? 'Material'} · ${scope}`, type: null, text: s.mode === 'layer' ? 'Click to paint the whole layer' : s.mode === 'module' ? "Click to paint this module's layer" : 'Click to paint the object',
          note: scopeText(hover), keys: [{ k: 'Click', t: 'apply' }, { k: 'Alt', t: 'pick' }, { k: 'Esc', t: 'stop' }] };
      useAppStore.getState().setSceneExStatus(st);
    };
    const refresh = () => {
      const s = useMats.getState(), t = hover;
      el.style.cursor = t ? (s.tool === 'pick' ? 'copy' : 'pointer') : '';
      // Üzerine gelmek BOYAMAZ (Goker: "sol tıkla tıklandığında boyansın") — imleç + durum çubuğu neyin boyanacağını söyler.
      setPreview(null);
      status();
    };
    const move = (e: PointerEvent) => {
      if (e.target !== el) { if (hover) { hover = null; refresh(); } return; }
      last = e;
      if (e.buttons) return;   // görünüm döndürülürken arama yok
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0; if (!last) return;
        const t = hitAt(last);
        if (t?.chain[0] !== hover?.chain[0]) { hover = t; refresh(); }
      });
    };
    const pdown = (e: PointerEvent) => { down = e.target === el && e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
    const pup = (e: PointerEvent) => {
      const d = down; down = null;
      if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
      const t = hitAt(e); if (!t) return;
      eatClick = true; setTimeout(() => { eatClick = false; }, 400);
      const s = useMats.getState();
      if (e.altKey || s.tool === 'pick') { const m = t.chain.map(k => (k ? s.assign[k] : undefined)).find(Boolean); if (m) selectMat(m); return; }
      assignMat([keyFor(t, s.mode)], s.tool === 'erase' ? null : s.brush);
    };
    const click = (e: MouseEvent) => { if (eatClick && e.target === el) { eatClick = false; e.stopPropagation(); e.preventDefault(); } };
    const eat = (e: MouseEvent) => { if (e.target === el && hitAt(e)) { e.stopPropagation(); e.preventDefault(); } };
    const L: Array<[string, EventListener]> = [['pointermove', move as EventListener], ['pointerdown', pdown as EventListener], ['pointerup', pup as EventListener],
      ['click', click as EventListener], ['dblclick', eat as EventListener]];
    for (const [n, f] of L) window.addEventListener(n, f, true);
    hover = null; refresh();
    return () => {
      for (const [n, f] of L) window.removeEventListener(n, f, true);
      cancelAnimationFrame(raf);
      el.style.cursor = '';
      setPreview(null);
      useAppStore.getState().setSceneExStatus(null);
    };
  }, [open, tool, brush, mode, gl]);
  return null;
}
