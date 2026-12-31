/* ═══════════════════════════════════════════════════════════════════════════════════════
   MODÜL KATALOĞU — sol yuvadaki panel (Edit · Space · Sketch · Materials'ın yanında) + sahnedeki yerleştirme katmanı.
   Veri, bulut kaydı, çizgisel model / önizleme çizimi ve yapışma hesabı: CatalogService.ts.
   ───────────────────────────────────────────────────────────────────────────────────────
   PANEL   (Goker, 22 Ara 2026: "başlıklar bir yerde dizili olsun, alt başlığa tıklayınca altındaki dolaplar görünsün; bir sırada 5 modül;
           arayüz çok hafif büyüsün ama görseller küçülsün; küçük görselin altında kodu, üzerine gelince açıklaması; altta dolabı büyük görüp
           çevirebileyim; küçük görseller malzemeye göre değil kapak ve gövde katmanına göre, çizgileri çok net — profesyonel bir CAD / mobilya
           programının kataloğu gibi, arayüzümün tasarımına sadık")
           Yukarıdan aşağı üç bölge:
             1 BAŞLIKLAR   üst başlıklar (grup) tek satırda sekme olarak dizili — seçili olan başlık bandı tonunda; altında o başlığın alt başlıkları
                           çip olarak. Az yer tutar: modül ızgarasına ve önizlemeye yer kalır.
             2 MODÜLLER    seçili alt başlığın modülleri: satırda BEŞ küçük kutucuk — çizgisel görsel (CatalogService › ÇİZGİSEL MODEL) + altında kod;
                           üzerine gelince açıklama ve ölçü balonu. Tek tık = seç (altta büyür) · çift tık / Enter = yerleştir.
             3 ÖNİZLEME    seçili modül altta büyük, fareyle çevrilir (çift tık: ilk açı · tekerlek: yakınlaş); bantta kod + açıklama, sahnede ölçü · Place.
                           Sahnenin altında ÖLÇÜLER (W · H · D + özel parametreler): yazılan ölçüyle dolap önizlemede büyür, Place o ölçüyle yerleştirir;
           yerleştirirken de aynı hücreler durur (W / H / D tuşu hücreye geçer). Kutunun biçimi parametrenin tipinden gelir (serbest · max-min ·
           açılır liste · sabit).
           KAYIT ve DÜZENLE (kalem / açıklamaya tık) kendi sayfasında: MODULE (kod · başlık · açıklama · yerleşim tipi) + PARAMETERS (her
           parametrenin açıklaması, değeri, tipi). Kayıtta gövdenin Parameters sayfasındakiler gelir, burada yapılan değişiklik gövdeye de yazılır.
           En üstte eylem çubuğu (yuva standardı — DraftView.DockBar): CATALOG + arama · yenile; sahnede modül seçiliyken "+ Save"; kayıt formu
           açıkken ve yerleştirirken onay / vazgeç düğmeleri çubukta. Açıklama metni yok — yönerge durum çubuğunda.
   SAHNE   Çift tıklanan modülün silüeti (kayıttaki parça kutuları) imlece gelir; sol tık yerleştirir ve komut biter. İmleç duvarın üstünde ya da
           modülün arkası duvara yakınsa silüet duvara yapışıp duvar boyunca gezer, açılınca kopar; aynı yükseklikteki bir modülün yanına gelince
           yan yüzüne (serbestken arkaları da hizalanarak) yapışır. R = 90° döndür · Shift + tık = art arda yerleştir · Esc = vazgeç.
   ═══════════════════════════════════════════════════════════════════════════════════════ */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { AlertCircle, Box, Check, Image as ImageIcon, Loader2, Pencil, Plus, RefreshCw, SlidersHorizontal, RotateCcw, RotateCw, Search, Trash2, X } from 'lucide-react';
import { CAT_W, PANEL_SLIDE, type SceneToolStatus, type Shape, playPanelEntrance, shapeById, useAppStore, useChrome } from './store';
import { setCatOpen, useDraft } from './Draft';
import { DockBar, P, PANEL_CSS, Section } from './DraftView';
import { MONO_FONT, PARAM_CSS, ParamList, ParamValue, UI_FONT, ruleHint } from './Ui';
import { type ModParam, addBodyParam, bodyParamList, isDimKey, removeBodyParam, setBodyParam } from './Geometry';
import { wallSnapFaces } from './Space';
import {
  type CatCategory, type CatGroup, type CatModule, type ModBox, type Placement, type Pose, DESC_MAX, LINE_VIEW, PLACEMENTS,
  addCategory, addGroup, autoCode, cancelPlacing, catOf, catScene, closeModuleEdit, codeOf, deleteCategory, deleteGroup, deleteModule, drawModuleView, freeCode, insertModule, lineThumb, liveModule, liveParams, loadCatalog,
  isYagoModule, moduleEditDirty, moduleParams, moveCategory, openModuleEdit, patchModule, patchModuleParam, placementOf, previewUrl, releaseModuleView, renameCategory, renameGroup, resetModuleValues, rotatePlacing, saveModule, sceneModBoxes, selectModule,
  setBodyPlacement, setModuleValue, setOpenCat, setWallBase, solvePose, sortedCats, sortedGroups, startPlacing, treeLocked, useCatalog,
} from './CatalogService';
import { errText } from '../Cloud';

const EASE = 'cubic-bezier(.22,1,.36,1)';
/** Satırdaki kutucuk sayısı ve kutucuğun kenarı (px): görsel tam bu ölçüde çizilir — küçültme yok, çizgiler keskin kalır. */
const COLS = 5, PAD = 10, GAP = 6, TILE = Math.floor((CAT_W - 2 * PAD - (COLS - 1) * GAP) / COLS);
const CSS = `
.ct-root{--line:#ebe5dc}
.ct-heads{flex-shrink:0;max-height:30%;overflow-y:auto;overflow-x:hidden;padding:10px ${PAD}px 10px;border-bottom:1px solid rgba(60,50,40,.10);transition:opacity .25s}
.ct-tabs{display:flex;flex-wrap:wrap;align-items:center;gap:3px}
.ct-tab{height:26px;max-width:100%;padding:0 9px 0 10px;display:inline-flex;align-items:center;gap:6px;border:none;border-radius:6px;background:transparent;outline:none;cursor:pointer;
  font:700 10.5px ${UI_FONT};letter-spacing:.1em;text-transform:uppercase;color:#8a8279;white-space:nowrap;transition:background .14s,color .14s,box-shadow .14s}
.ct-tab > span{overflow:hidden;text-overflow:ellipsis}
.ct-tab i{font:500 10px ${MONO_FONT};font-style:normal;letter-spacing:0;color:#a39b91}
.ct-tab:hover{background:#efe9df;color:#3a342e}
.ct-tab.on{background:#e3dacd;box-shadow:inset 3px 0 0 #8f8578;color:#3a342e}
.ct-tab.on i{color:#7a7065}
.ct-tab.drop{background:#ffe1cc;box-shadow:inset 3px 0 0 #ea580c,inset 0 0 0 1.5px rgba(234,88,12,.45);color:#c2410c}
.ct-tab input{width:110px;height:20px;border:none;outline:none;border-radius:4px;padding:0 5px;background:#fff;box-shadow:0 0 0 1px rgba(234,88,12,.5);
  font:700 10.5px ${UI_FONT};letter-spacing:.08em;text-transform:uppercase;color:#1c1917}
.ct-tabs .yd-ib{width:24px;height:24px;border-radius:6px;color:#a39b91}
.ct-chips{display:flex;flex-wrap:wrap;gap:5px;padding-top:8px}
.ct-chip{position:relative;box-sizing:border-box;height:26px;max-width:100%;padding:0 10px;display:inline-flex;align-items:center;gap:6px;border:none;border-radius:99px;outline:none;cursor:pointer;
  background:#fdfcfa;box-shadow:0 0 0 1px var(--line);font:550 11.5px ${UI_FONT};color:#57534e;white-space:nowrap;transition:background .14s,box-shadow .14s,color .14s,transform .2s ${EASE}}
.ct-chip > span{overflow:hidden;text-overflow:ellipsis}
.ct-chip i{font:500 10px ${MONO_FONT};font-style:normal;color:#a39b91}
.ct-chip:hover{background:#fff;box-shadow:0 0 0 1px #d9d1c5;color:#1c1917}
.ct-chip.on{background:#ffeddf;color:#c2410c;font-weight:650;box-shadow:0 0 0 1.5px #ef8f50}
.ct-chip.on i{color:#c2410c;opacity:.75}
.ct-chip.drop{background:#fff4ec;box-shadow:0 0 0 1.5px #ea580c;transform:scale(1.05)}
.ct-chip.before::before{content:'';position:absolute;left:-4px;top:3px;bottom:3px;width:2px;border-radius:2px;background:#ea580c}
.ct-chip.dragging{opacity:.4}
.ct-chip input{width:120px;height:20px;border:none;outline:none;background:transparent;font:650 11.5px ${UI_FONT};color:#1c1917;padding:0}
.ct-chip.add{background:transparent;box-shadow:inset 0 0 0 1px #d9d1c5;color:#8a8279;padding:0 9px 0 7px;gap:3px}
.ct-chip.add:hover{box-shadow:inset 0 0 0 1px #ea580c;color:#c2410c;background:#fffaf6}
.ct-cap{flex-shrink:0;display:flex;align-items:center;gap:7px;height:28px;padding:4px ${PAD}px 0 ${PAD + 2}px}
.ct-cap b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:700 10.5px ${UI_FONT};letter-spacing:.1em;text-transform:uppercase;color:#57514b}
.ct-cap i{font:500 10px ${MONO_FONT};font-style:normal;color:#a39b91}
.ct-cap .yd-ib{width:24px;height:24px;border-radius:6px}
.ct-list{flex:1 1 0;min-height:${TILE + 30}px;overflow-y:auto;overflow-x:hidden;padding:4px ${PAD}px 12px;transition:opacity .25s}
.ct-list.off,.ct-heads.off,.ct-cap.off{opacity:.5;pointer-events:none}
.ct-grid{display:grid;grid-template-columns:repeat(${COLS},${TILE}px);justify-content:space-between;row-gap:8px}
@keyframes ctIn{0%{opacity:0;transform:translateY(8px) scale(.94)}100%{opacity:1;transform:none}}
.ct-tile{display:flex;flex-direction:column;align-items:center;gap:3px;width:${TILE}px;padding:0;border:none;background:transparent;outline:none;cursor:pointer;
  animation:ctIn .36s var(--d,0ms) ${EASE} backwards}
.ct-th{position:relative;width:${TILE}px;height:${TILE}px;border-radius:8px;overflow:hidden;background:#fdfcfa;box-shadow:0 0 0 1px var(--line);
  transition:box-shadow .14s,background .14s,transform .22s ${EASE}}
.ct-th img{position:absolute;inset:0;width:100%;height:100%;display:block}
.ct-th svg{position:absolute;inset:14%;width:72%;height:72%}
.ct-ld{position:absolute;inset:0;background:linear-gradient(100deg,#efebe4 20%,#f8f5f0 50%,#efebe4 80%);background-size:220% 100%;animation:ctShim 1.2s linear infinite}
@keyframes ctShim{0%{background-position:160% 0}100%{background-position:-60% 0}}
.ct-code{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:600 10px ${MONO_FONT};color:#57534e;line-height:13px;transition:color .14s}
.ct-tile:hover .ct-th{background:#fff;box-shadow:0 0 0 1px #cfc6b9,0 6px 12px -8px rgba(40,30,20,.45);transform:translateY(-1px)}
.ct-tile:hover .ct-code{color:#1c1917}
.ct-tile:focus-visible .ct-th{box-shadow:0 0 0 2px rgba(234,88,12,.45)}
.ct-tile.sel .ct-th{background:#fff7ef;box-shadow:0 0 0 1.5px #ef8f50,0 6px 14px -9px rgba(194,65,12,.55)}
.ct-tile.sel .ct-code{color:#c2410c;font-weight:700}
.ct-tile.dragging{opacity:.4}
.ct-empty{padding:22px 8px;text-align:center;font:500 11.5px ${UI_FONT};color:#a39b91}
.ct-tip{position:absolute;z-index:6;max-width:${CAT_W - 24}px;padding:6px 9px 7px;border-radius:8px;background:#3a342e;color:#fbf8f3;pointer-events:none;
  box-shadow:0 8px 20px -8px rgba(28,25,23,.55);animation:ctTip .16s ease-out}
.ct-tip b{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;font:600 11.5px ${UI_FONT};line-height:15px;overflow:hidden}
.ct-tip span{display:block;font:500 10px ${MONO_FONT};color:#d8cfc3;line-height:14px;white-space:nowrap}
@keyframes ctTip{from{opacity:0}to{opacity:1}}
/* Kısa ekranda önce önizleme sahnesi küçülür: ızgarada en az bir satır hep görünür. */
.ct-prev{flex:0 1 auto;min-height:0;overflow:hidden;padding:10px ${PAD}px 10px;border-top:1px solid rgba(60,50,40,.12);background:#fbfaf7;display:flex;flex-direction:column;gap:7px;transition:opacity .25s}
.ct-prev > *{flex-shrink:0}
.ct-prev .yd-band-t{flex-shrink:0;cursor:default;font-family:${MONO_FONT};letter-spacing:.06em}
.ct-prev .yd-band small.ed{cursor:text;border-radius:4px;padding:1px 4px;margin:0 -4px}
.ct-prev .yd-band small.ed:hover{background:rgba(255,255,255,.65);color:#1c1917}
.ct-prev .yd-band small{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:550 11px ${UI_FONT};color:#5c544b}
.ct-prev > .ct-stage{flex:0 1 auto;min-height:64px}
.ct-stage{position:relative;height:clamp(104px,22vh,222px);border-radius:9px;overflow:hidden;background:radial-gradient(120% 90% at 50% 38%,#ffffff 0%,#f6f2ec 62%,#efeae2 100%);
  box-shadow:inset 0 0 0 1px var(--line)}
.ct-stage canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab;touch-action:none}
.ct-stage canvas.drag{cursor:grabbing}
.ct-stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block}
.ct-stage .msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:500 11.5px ${UI_FONT};color:#a39b91}
.ct-stage .yd-btn{position:absolute;right:7px;bottom:7px;box-shadow:0 1px 2px rgba(40,30,20,.14),0 6px 14px -8px rgba(40,30,20,.5)}
.ct-dim{position:absolute;left:7px;bottom:7px;height:20px;padding:0 8px;border-radius:99px;display:flex;align-items:center;background:rgba(255,255,255,.92);
  box-shadow:0 0 0 1px rgba(60,50,40,.09);font:600 10px ${MONO_FONT};color:#44403c;pointer-events:none}
.ct-sbtns{position:absolute;right:6px;top:6px;display:flex;gap:3px}
.ct-sbtn{width:24px;height:24px;display:flex;align-items:center;justify-content:center;border:none;border-radius:6px;outline:none;cursor:pointer;padding:0;
  background:rgba(255,255,255,.9);box-shadow:0 0 0 1px rgba(60,50,40,.10);color:#78716c;transition:color .12s,background .12s,box-shadow .12s}
.ct-sbtn:hover{color:#1c1917;background:#fff}
.ct-sbtn.on{background:#ffeddf;color:#c2410c;box-shadow:0 0 0 1.5px #ef8f50}
.ct-row{display:flex;align-items:center;gap:6px;min-width:0}
.ct-row .yd-cell{flex:1}
.ct-dim.mod{color:#c2410c;box-shadow:0 0 0 1px #f0b88f}
.ct-page{flex:1 1 0;min-height:120px;overflow-y:auto;overflow-x:hidden;padding-bottom:12px}
.ct-desc{grid-column:1 / -1;display:flex;flex-direction:column;gap:2px;padding:6px 8px 6px 9px;border-radius:7px;background:#fdfcfa;box-shadow:0 0 0 1px var(--line);transition:box-shadow .14s,background .14s}
.ct-desc:hover{background:#fff;box-shadow:0 0 0 1px #d9d1c5}
.ct-desc:focus-within{background:#fff;box-shadow:0 0 0 1px rgba(234,88,12,.55),0 0 0 3px rgba(234,88,12,.10)}
.ct-desc textarea{border:none;outline:none;resize:none;background:transparent;padding:0;font:500 12.5px/17px ${UI_FONT};color:#3a352f;width:100%;height:51px}
.ct-desc textarea::placeholder{color:#c9c2b8}
.ct-vals{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;max-height:102px;overflow-y:auto;padding:1px}
.ct-vals .ct-v{grid-column:span 2;padding:0 4px 0 8px}
.ct-vals .ct-v.cp{grid-column:span 3}
.ct-vals .ct-v.mod{background:#fff7ef;box-shadow:0 0 0 1px #f0b88f}
.ct-vals .ct-v .pr-in.val,.ct-vals .ct-v .pr-lockv{margin-left:auto}
.ct-vals .ct-v .yd-lab{flex:1 1 0}
.ct-vals .ct-v.dim .yd-lab{flex:0 0 auto}
.ct-form{display:grid;grid-template-columns:1fr 1.25fr;gap:6px;animation:ctDrop .26s ${EASE}}
.ct-form .wide{grid-column:1 / -1}
@keyframes ctDrop{0%{opacity:0;transform:translateY(-6px)}100%{opacity:1;transform:none}}
.ct-err{flex-shrink:0;margin:8px ${PAD}px 0;padding:7px 9px;border-radius:8px;background:#fef4f2;box-shadow:inset 0 0 0 1px #f6cfc8;font:500 11px ${UI_FONT};color:#991b1b;display:flex;gap:7px;
  align-items:flex-start;line-height:1.4}
.ct-err svg{flex-shrink:0;margin-top:1px}
.ct-err button{margin-left:auto;border:none;background:transparent;color:#991b1b;cursor:pointer;padding:0;display:flex}
.ct-spin{animation:ctSpin .8s linear infinite}
@keyframes ctSpin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion: reduce){.ct-tile,.ct-tip,.ct-form{animation:none}}
`;
const fmt = (n: number) => String(Math.round(n * 10) / 10);
const sizeTxt = (m: CatModule) => (m.size.some(v => v > 0) ? m.size.map(fmt).join(' × ') : [m.box[3] - m.box[0], m.box[4] - m.box[1], m.box[5] - m.box[2]].map(fmt).join(' × '));
const CAT_ICON = (
  <svg width="17" height="17" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M2.6 2.8h10.8v10.4H2.6z" /><path d="M8 2.8v10.4M2.6 8h5.4" /><path d="M10.2 6.6v2.2M5.8 5v.9M5.8 10.2v.9" />
  </svg>
);
const PlaceIcon = ({ k }: { k: Placement }) => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {k === 'base' ? <><path d="M1.5 14.5h13" /><path d="M4 14.5V7.5h8v7" /><path d="M8 7.5v7" /></> : <><path d="M13.5 1.5v13" /><path d="M13.5 3h-8v6h8" /><path d="M5.5 6h8" /><path d="M1.5 14.5h13" opacity=".45" /></>}
  </svg>
);

// ═════════════════════════════════════════ PARÇALAR ═════════════════════════════════════════
/** Önden görünüş (silüet): çizgisel görsel çizilemezse (WebGL yok) kutucuğu boş bırakmaz. */
function Silhouette({ m }: { m: CatModule }) {
  const [x0, y0, , x1, y1] = m.box, w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), sw = Math.max(w, h) / 60;
  const parts = (m.parts.length ? m.parts : [m.box]).slice(0, 60);
  return (
    <svg viewBox={`${x0 - sw} ${-y1 - sw} ${w + 2 * sw} ${h + 2 * sw}`} preserveAspectRatio="xMidYMid meet" aria-hidden>
      {[...parts].sort((a, b) => a[5] - b[5]).map((p, i) => <rect key={i} x={p[0]} y={-p[4]} width={Math.max(sw, p[3] - p[0])} height={Math.max(sw, p[4] - p[1])} fill="#fbfaf7" stroke="#2b2622" strokeWidth={sw} />)}
    </svg>
  );
}
/** Kutucuğun çizgisel görseli (katman renkli, keskin kenarlı — sıradan çizilir; gelene kadar ışıltı). Katman rengi değişirse yenilenir. */
function LineThumb({ m }: { m: CatModule }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const layers = useAppStore(s => s.accessoryLayers);
  useEffect(() => lineThumb(m, TILE, setUrl), [m, layers]);
  if (url === undefined) return <span className="ct-ld" />;
  return url ? <img src={url} alt="" draggable={false} /> : <Silhouette m={m} />;
}
/** İki seçenekli yerleşim tipi (alt / üst dolap). */
function PlacementSeg({ value, onChange, disabled, id }: { value: Placement; onChange: (p: Placement) => void; disabled?: boolean; id: string }) {
  return (
    <div className="dp-seg wide" role="radiogroup" aria-label="Placement type" data-cat-placement={id} style={disabled ? { opacity: 0.55 } : undefined}>
      {PLACEMENTS.map(p => (
        <button key={p.k} type="button" role="radio" aria-checked={value === p.k} className={value === p.k ? 'on' : ''} disabled={disabled} onClick={() => onChange(p.k)} title={p.title} data-placement={p.k}>
          <PlaceIcon k={p.k} />{p.label}
        </button>
      ))}
    </div>
  );
}
function CatSelect({ value, onChange, groups, cats, disabled }: { value: string; onChange: (id: string) => void; groups: CatGroup[]; cats: CatCategory[]; disabled?: boolean }) {
  return (
    <label className="yd-cell txt" title="Heading the module is listed under">
      <span className="yd-lab">Heading</span>
      <select value={value} disabled={disabled} onChange={e => onChange(e.target.value)} data-cat-select="">
        {sortedGroups(groups).map(g => {
          const list = sortedCats(cats).filter(c => c.group === g.id);
          return list.length ? <optgroup key={g.id} label={g.name}>{list.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup> : null;
        })}
      </select>
    </label>
  );
}
/** Metin hücresi: taslak tutar; Enter / odak kaybı uygular, Esc geri alır. */
function TextCell({ label, value, onCommit, disabled, mono, max = 60, data, wide, title }: {
  label: string; value: string; onCommit: (v: string) => void; disabled?: boolean; mono?: boolean; max?: number; data?: string; wide?: boolean; title?: string;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <label className={`yd-cell txt${wide ? ' wide' : ''}`} title={title}>
      <span className="yd-lab">{label}</span>
      <input className="txt" value={v} maxLength={max} spellCheck={false} disabled={disabled} data-cat-field={data} style={mono ? { fontFamily: MONO_FONT } : undefined}
        onChange={e => setV(e.target.value)} onFocus={e => e.target.select()} onBlur={() => { if (v.trim() !== value.trim()) onCommit(v); else setV(value); }}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setV(value); } }} />
    </label>
  );
}
/** Modül açıklaması: çok satırlı; Enter uygular (Shift + Enter gerekmez, satır sonu saklanmaz), Esc geri alır. `live` verilirse her tuşta bildirir. */
function DescCell({ value, onCommit, live, disabled, focus, onEnter }: { value: string; onCommit?: (v: string) => void; live?: (v: string) => void; disabled?: boolean; focus?: boolean; onEnter?: () => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <label className="ct-desc" title="Shown when the pointer is over the module and under its big picture">
      <span className="yd-lab">Description</span>
      <textarea value={v} maxLength={DESC_MAX} spellCheck={false} disabled={disabled} autoFocus={focus} placeholder="What is it, where is it used…" data-cat-desc=""
        onChange={e => { setV(e.target.value); live?.(e.target.value); }} onBlur={() => { if (v.trim() && v.trim() !== value.trim()) onCommit?.(v); else if (!live) setV(value); }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (onEnter) onEnter(); else e.currentTarget.blur(); } if (e.key === 'Escape' && onCommit) { e.stopPropagation(); setV(value); } }} />
    </label>
  );
}
/** ÖLÇÜLER: önizlemenin altında ve yerleştirirken. Kayıt değişmez; değişen hücre turuncu zeminli, ↺ kayıttaki değerlere döner. */
function ValueStrip({ m, disabled }: { m: CatModule; disabled?: boolean }) {
  const vals = useCatalog(s => (s.draft?.id === m.id ? s.draft.vals : undefined)), base = moduleParams(m), now = liveParams(m, vals);
  const shown = now.filter(p => isDimKey(p.key) || p.rule.type !== 'fixed');
  return (
    <div className="ct-vals pr-root dp-scroll" data-cat-values={m.id}>
      {shown.map(p => {
        const dim = isDimKey(p.key), hint = ruleHint(p.rule), was = base.find(x => x.key === p.key);
        return (
          <label key={p.key} className={`yd-cell ct-v${dim ? ' dim' : ' cp'}${was && Math.abs(was.value - p.value) > 1e-6 ? ' mod' : ''}`} data-cat-value={p.name}
            title={`${p.desc || p.name}${hint ? ` · ${hint}` : ''}${p.rule.type === 'fixed' ? ' · fixed' : ''}`}>
            <span className="yd-lab">{dim ? p.name : p.desc || p.name}</span>
            <ParamValue p={p} computed disabled={disabled} width={dim ? 48 : 60} onValue={v => setModuleValue(m, p.key, v)} />
            {dim && <span className="yd-unit">mm</span>}
          </label>
        );
      })}
    </div>
  );
}
/** Sahnede seçili MODÜL: panel seçiliyse gövdesi, çekmece kasası seçiliyse dolabı. */
function useSelectedModule(): Shape | null {
  return useAppStore(st => {
    let b = shapeById(st.selectedShapeId, st.shapes);
    if (b?.type === 'panel') b = shapeById(String(b.parameters?.parentShapeId ?? ''), st.shapes);
    if (b?.parameters?.drawerHost) b = shapeById(String(b.parameters.drawerHost), st.shapes);
    return b && b.type !== 'panel' && !st.drawerEdit ? b : null;
  });
}

// ═════════════════════════════════════════ BAŞLIKLAR (üst başlık bandı + alt başlık çipleri) ═════════════════════════════════════════
type Dnd = { over: string | null; setOver: (k: string | null) => void };
let dragCat: string | null = null, dragMod: string | null = null;
function RenameInput({ value, onDone }: { value: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(value);
  return (
    <input autoFocus value={v} maxLength={60} spellCheck={false} onChange={e => setV(e.target.value)} onClick={e => e.stopPropagation()} onFocus={e => e.target.select()}
      onBlur={() => onDone(v)} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); onDone(null); } }} />
  );
}
/** Üst başlıklar tek satırda sekme (seçili = başlık bandı tonu), altında seçili üst başlığın alt başlık çipleri. Alt başlığa tık = modülleri
 *  aşağıda. Çip sürüklenip başka sekmeye (o gruba) ya da başka çipin önüne bırakılır; modül kutucuğu çipe bırakılınca o başlığa taşınır.
 *  Çift tık = ad değiştir. */
function Headings({ groups, cats, counts, openCat, search, renCat, setRenCat, dnd, off }: {
  groups: CatGroup[]; cats: CatCategory[]; counts: Map<string, number>; openCat: string | null; search: boolean; renCat: string | null; setRenCat: (id: string | null) => void; dnd: Dnd; off: boolean;
}) {
  const sg = sortedGroups(groups), sc = sortedCats(cats);
  const [pick, setPick] = useState<string | null>(null), [renGroup, setRenGroup] = useState<string | null>(null);
  // Açık alt başlık başka gruptaysa (kayıt, arama, sürükleme) sekme onu izler.
  const openGroup = cats.find(c => c.id === openCat)?.group ?? null;
  useEffect(() => { if (openGroup) setPick(openGroup); }, [openGroup]);
  const gid = sg.some(g => g.id === pick) ? pick! : (openGroup ?? sg[0]?.id ?? null), g = sg.find(x => x.id === gid) ?? null;
  const list = g ? sc.filter(c => c.group === g.id) : [], total = (id: string) => sc.reduce((n, c) => n + (c.group === id ? counts.get(c.id) ?? 0 : 0), 0);
  const choose = (id: string) => { setPick(id); if (cats.find(c => c.id === openCat)?.group !== id) setOpenCat(sc.find(c => c.group === id)?.id ?? null); };
  const canDelete = !!g && sg.length > 1 && !list.length && !treeLocked(g.id);
  return (
    <div className={`ct-heads dp-scroll${off ? ' off' : ''}`} data-cat-heads="" onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) dnd.setOver(null); }}>
      <div className="ct-tabs" role="tablist">
        {sg.map(x => {
          const on = x.id === gid, gk = `g:${x.id}`;
          return (
            <button key={x.id} type="button" role="tab" aria-selected={on} className={`ct-tab${on ? ' on' : ''}${dnd.over === gk ? ' drop' : ''}`} data-cat-group={x.id}
              title={renGroup === x.id ? undefined : `${x.name} · double-click to rename`} onClick={() => renGroup !== x.id && choose(x.id)} onDoubleClick={() => setRenGroup(x.id)}
              onDragOver={e => { if (!dragCat) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dnd.over !== gk) dnd.setOver(gk); }}
              onDrop={e => { const id = dragCat; if (!id) return; e.preventDefault(); dnd.setOver(null); moveCategory(id, x.id); setPick(x.id); }}>
              {renGroup === x.id ? <RenameInput value={x.name} onDone={v => { if (v != null) renameGroup(x.id, v); setRenGroup(null); }} /> : <><span>{x.name}</span><i>{total(x.id)}</i></>}
            </button>
          );
        })}
        <span style={{ flex: 1 }} />
        {canDelete && g && <button className="yd-ib" onClick={() => { deleteGroup(g.id); setPick(null); }} title={`Delete the group “${g.name}”`}><Trash2 size={12} strokeWidth={2} /></button>}
        <button className="yd-ib" onClick={() => { const n = addGroup('New group'); setPick(n.id); setRenGroup(n.id); }} title="New group of headings" data-cat-addgroup=""><Plus size={14} strokeWidth={2.2} /></button>
      </div>
      {g && (
        <div className="ct-chips" role="tabpanel">
          {list.map(c => {
            const on = !search && c.id === openCat, ck = `c:${c.id}`, mk = `m:${c.id}`, ren = renCat === c.id;
            return (
              <div key={c.id} role="button" tabIndex={0} className={`ct-chip${on ? ' on' : ''}${dnd.over === mk ? ' drop' : ''}${dnd.over === ck ? ' before' : ''}`} data-cat={c.id} aria-pressed={on}
                title={ren ? undefined : `${c.name} · ${counts.get(c.id) ?? 0}`} draggable={!ren}
                onClick={() => !ren && setOpenCat(c.id)} onDoubleClick={() => setRenCat(c.id)}
                onKeyDown={e => { if (!ren && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setOpenCat(c.id); } }}
                onDragStart={e => { dragCat = c.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.name); e.currentTarget.classList.add('dragging'); }}
                onDragEnd={e => { dragCat = null; e.currentTarget.classList.remove('dragging'); dnd.setOver(null); }}
                onDragOver={e => {
                  if (dragMod) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dnd.over !== mk) dnd.setOver(mk); return; }
                  if (!dragCat || dragCat === c.id) return;
                  e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dnd.over !== ck) dnd.setOver(ck);
                }}
                onDrop={e => {
                  e.preventDefault(); dnd.setOver(null);
                  if (dragMod) { const id = dragMod; dragMod = null; const m = useCatalog.getState().items.find(x => x.id === id); if (m && catOf(m) !== c.id) void patchModule(id, { cat: c.id }); return; }
                  const id = dragCat; if (id && id !== c.id) moveCategory(id, g.id, c.id);
                }}>
                {ren ? <RenameInput value={c.name} onDone={v => { if (v != null) renameCategory(c.id, v); setRenCat(null); }} /> : <><span>{c.name}</span><i>{counts.get(c.id) ?? 0}</i></>}
              </div>
            );
          })}
          <button type="button" className="ct-chip add" onClick={() => { const c = addCategory('New heading', g.id); setRenCat(c.id); }} title={`New heading in ${g.name}`} data-cat-group-add={g.id}>
            <Plus size={12} strokeWidth={2.4} />{!list.length && 'Heading'}</button>
        </div>
      )}
    </div>
  );
}

// ═════════════════════════════════════════ ÖNİZLEME (altta: büyük, döndürülebilir) ═════════════════════════════════════════
/** Modülün stüdyo fotoğrafı (buluttan; kayıtta varsa). */
function Photo({ m }: { m: CatModule }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setUrl(undefined);
    void previewUrl(m).then(u => { if (live) setUrl(u); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, m.preview, m.pv]);
  if (url === undefined) return <span className="ct-ld" />;
  return url ? <img src={url} alt="" draggable={false} /> : <span className="msg">No photo</span>;
}
/** Çizgisel modelin sahnesi: sürükle = çevir · tekerlek = yakınlaş · çift tık = ilk açı. Modül değişince kısa bir dönüşle yerine oturur. */
function ModelStage({ m, onTurned }: { m: CatModule; onTurned: (b: boolean) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), view = useRef({ az: LINE_VIEW.az, el: LINE_VIEW.el, zoom: 1 }), raf = useRef(0), mRef = useRef(m);
  useAppStore(s => s.accessoryLayers);   // katman rengi değişince bileşen yenilenir → aşağıdaki etki yeniden çizer
  const [ok, setOk] = useState(true);
  mRef.current = m;
  const paint = () => { if (raf.current) return; raf.current = requestAnimationFrame(() => { raf.current = 0; const c = ref.current; if (c && c.clientWidth > 1) setOk(drawModuleView(c, mRef.current, view.current)); }); };
  // Modül değişince: ilk açıya döner (hareket azaltılmamışsa kısa bir dönüşle gelir).
  useEffect(() => {
    onTurned(false);
    const calm = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, t0 = performance.now(), from = calm ? 0 : 34;
    let id = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 520), e = 1 - Math.pow(1 - k, 3);
      view.current = { az: LINE_VIEW.az + from * (1 - e), el: LINE_VIEW.el, zoom: 1 };
      const c = ref.current; if (c && c.clientWidth > 1) setOk(drawModuleView(c, mRef.current, view.current));
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, m.pv]);
  useEffect(() => { paint(); });   // katman rengi / kayıt değişince yeniden çizilir (kare başına en çok bir çizim)
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const ro = new ResizeObserver(paint); ro.observe(c);
    return () => { ro.disconnect(); cancelAnimationFrame(raf.current); raf.current = 0; };
  }, []);
  const drag = useRef<{ x: number; y: number } | null>(null);
  return (
    <>
      <canvas ref={ref} data-touch-pad data-cat-stage={m.id} title="Drag to turn · wheel to zoom · double-click to reset"
        onPointerDown={e => { if (e.button !== 0) return; drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.classList.add('drag'); }}
        onPointerMove={e => {
          const d = drag.current; if (!d) return;
          const v = view.current;
          view.current = { ...v, az: v.az - (e.clientX - d.x) * 0.6, el: Math.max(-12, Math.min(88, v.el + (e.clientY - d.y) * 0.45)) };
          drag.current = { x: e.clientX, y: e.clientY };
          onTurned(true); paint();
        }}
        onPointerUp={e => { drag.current = null; e.currentTarget.classList.remove('drag'); }} onPointerCancel={e => { drag.current = null; e.currentTarget.classList.remove('drag'); }}
        onWheel={e => { const v = view.current; view.current = { ...v, zoom: Math.max(0.6, Math.min(3, v.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))) }; onTurned(true); paint(); }}
        onDoubleClick={e => { e.stopPropagation(); view.current = { az: LINE_VIEW.az, el: LINE_VIEW.el, zoom: 1 }; onTurned(false); paint(); }} />
      {!ok && <span className="msg">3D view is not available</span>}
    </>
  );
}
function Preview({ m, off, onEdit, slim }: { m: CatModule | null; off: boolean; /** düzenleme sayfasında: yalnız küçük görünüş (yer parametrelere kalır) */ slim?: boolean; /** düzenleme sayfasını açar (yoksa kalem çıkmaz) */ onEdit?: (desc: boolean) => void }) {
  const [photo, setPhoto] = useState(false), [turned, setTurned] = useState(false), [reset, setReset] = useState(0);
  const vals = useCatalog(s => (m && s.draft?.id === m.id ? s.draft.vals : undefined)), live = useMemo(() => (m ? liveModule(m, vals) : null), [m, vals]);
  useEffect(() => { setPhoto(false); }, [m?.id]);
  const can = !!m && !!onEdit, hasPhoto = !!m && (!!m.preview || !!m.legacy?.img || !!(m as CatModule & { legacyImg?: string }).legacyImg);
  return (
    <div className="ct-prev" data-cat-preview={m?.id ?? ''} style={off ? { opacity: 0.55, pointerEvents: 'none' } : undefined}>
      <div className="yd-band">
        {m ? <><span className="yd-band-t">{codeOf(m)}</span><small className={can ? 'ed' : undefined} title={can ? `${m.name} — click to edit the details` : m.name} onClick={can ? () => onEdit(true) : undefined} data-cat-descline="">{m.name}</small></>
          : <span className="yd-band-t" style={{ fontFamily: UI_FONT, letterSpacing: '.1em' }}>Preview</span>}
        <span style={{ flex: 1 }} />
        {m && vals && <button className="yd-ib" onClick={() => resetModuleValues(m)} title="Back to the saved size" data-cat-reset=""><RotateCcw size={12} strokeWidth={2.2} /></button>}
        {can && m && <button className="yd-btn sec" style={{ height: 22, padding: '0 8px', fontSize: 11 }} onClick={() => onEdit(false)} disabled={off} title="Open it in the scene and edit its panels, doors, drawers and parameters" data-cat-edit={m.id}><Pencil size={11} strokeWidth={2.2} />Edit module</button>}
      </div>
      <div className="ct-stage" style={slim ? { height: 132 } : undefined}>
        {!live || !m ? <span className="msg">Select a module</span> : photo ? <Photo m={m} /> : <ModelStage key={reset} m={live} onTurned={setTurned} />}
        {live && m && <span className={`ct-dim${live !== m ? ' mod' : ''}`}>{sizeTxt(live)} mm · {m.placement === 'wall' ? 'wall' : 'base'}{isYagoModule(m) ? ' · Yago' : m.over ? ' · Yago, edited' : ''}</span>}
        {m && !off && !slim && <button className="yd-btn pri" onClick={() => startPlacing(m.id)} title="Place it in the scene — or double-click the module" data-cat-place={m.id}><Check size={14} strokeWidth={2.6} />Place</button>}
        {m && (
          <div className="ct-sbtns">
            {!photo && turned && <button className="ct-sbtn" onClick={() => { setReset(reset + 1); setTurned(false); }} title="Back to the first view"><RotateCcw size={12} strokeWidth={2.2} /></button>}
            {hasPhoto && <>
              <button className={`ct-sbtn${photo ? '' : ' on'}`} onClick={() => setPhoto(false)} aria-pressed={!photo} title="Model — drag to turn it" data-cat-view="model"><Box size={13} strokeWidth={2} /></button>
              <button className={`ct-sbtn${photo ? ' on' : ''}`} onClick={() => setPhoto(true)} aria-pressed={photo} title="Studio photo" data-cat-view="photo"><ImageIcon size={13} strokeWidth={2} /></button>
            </>}
          </div>
        )}
      </div>
      {m && !off && !slim && <ValueStrip m={m} />}
    </div>
  );
}
/** DÜZENLE sayfası: kayıtlı modülün kodu, başlığı, açıklaması, yerleşim tipi ve parametreleri. Her değişiklik kendi başına kaydolur. */
/** `live`: modül sahnede düzenleniyor → parametreler ve yerleşim tipi açık gövdeye yazılır, kayda Save ile geçer. */
function EditPage({ m, groups, cats, body, live, focusDesc }: { m: CatModule; groups: CatGroup[]; cats: CatCategory[]; body: Shape | null; live: Shape | null; focusDesc: boolean }) {
  const busy = useCatalog(s => s.busy), [sure, setSure] = useState(false);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 3200); return () => clearTimeout(t); }, [sure]);
  const params = live ? bodyParamList(live.parameters) : moduleParams(m), bid = live?.id ?? '';
  return (
    <div className="ct-page dp-scroll" data-cat-card={m.id}>
      <Section title="Module">
        <div className="ct-form">
          <TextCell label="Code" mono max={14} value={m.code ?? ''} data="code" title={`Short code under the picture — empty: ${autoCode(m.placement, m.size)}`} onCommit={code => void patchModule(m.id, { code })} />
          <CatSelect value={catOf(m, cats)} groups={groups} cats={cats} onChange={cat => void patchModule(m.id, { cat })} />
          <DescCell value={m.name} focus={focusDesc} onCommit={name => void patchModule(m.id, { name })} />
          <PlacementSeg id={m.id} value={live ? placementOf(live) : m.placement} onChange={placement => { if (live) setBodyPlacement(bid, placement); else void patchModule(m.id, { placement }); }} />
        </div>
      </Section>
      <Section title="Parameters" count={params.length} right={live ? <button className="yd-ib" onClick={() => addBodyParam(bid)} disabled={!!busy} title="Add a parameter to the module" data-cat-addparam=""><Plus size={13} strokeWidth={2.4} /></button> : undefined}>
        {live ? <ParamList items={params} disabled={!!busy} onRule={(k, rule) => void setBodyParam(bid, k, { rule })} onDesc={(k, desc) => void setBodyParam(bid, k, { desc })}
          onValue={(k, expr) => void setBodyParam(bid, k, { expr })} onName={(k, name) => void setBodyParam(bid, k, { name })} onDelete={params.some(p => !isDimKey(p.key)) ? k => removeBodyParam(bid, k) : undefined} />
          : <ParamList items={params} disabled={!!busy} onRule={(k, rule) => void patchModuleParam(m, k, { rule })} onDesc={(k, desc) => void patchModuleParam(m, k, { desc })} />}
      </Section>
      {!live && <div className="ct-row" style={{ justifyContent: 'flex-end', padding: `12px ${PAD}px 0` }}>
        <button className="yd-btn sec" disabled={!body || !!busy} onClick={() => body && void saveModule(body.id, { name: m.name, code: m.code, cat: catOf(m, cats), replace: m.id })}
          title={body ? 'Replace this entry with the module selected in the scene (its parameters too)' : 'Select a module in the scene to replace this entry with it'} data-cat-update={m.id}><RefreshCw size={12} strokeWidth={2.2} />Update</button>
        {!isYagoModule(m) && <button className="yd-btn sec del" onClick={() => (sure ? void deleteModule(m.id) : setSure(true))} title={m.over ? 'Drop your changes and use the module as Yago made it' : 'Delete from the catalog'} data-cat-delete={m.id}
          style={sure ? { color: '#b91c1c', background: '#fef4f2', boxShadow: '0 0 0 1px #f1c7bd' } : undefined}>{m.over ? <RotateCcw size={12} strokeWidth={2.2} /> : <Trash2 size={12} strokeWidth={2.2} />}{sure ? 'Sure?' : m.over ? 'Back to Yago’s' : 'Delete'}</button>}
      </div>}
    </div>
  );
}
/** KAYIT sayfası: sahnede seçili modül → katalog. Parametreler gövdenin Parameters sayfasından gelir; buradaki değişiklik gövdeye yazılır. */
function SavePage({ body, form, setForm, groups, cats, busy, onSave }: {
  body: Shape; form: SaveForm; setForm: (f: SaveForm) => void; groups: CatGroup[]; cats: CatCategory[]; busy: boolean; onSave: () => void;
}) {
  const params: ModParam[] = bodyParamList(body.parameters), dims = params.filter(p => isDimKey(p.key)).length, id = body.id;
  return (
    <div className="ct-page dp-scroll" data-cat-top="selected">
      <Section title="Module">
        <div className="ct-form">
          <label className="yd-cell txt" title="Short code shown under the picture"><span className="yd-lab">Code</span>
            <input className="txt" autoFocus value={form.code} maxLength={14} spellCheck={false} disabled={busy} data-cat-code="" style={{ fontFamily: MONO_FONT }} onFocus={e => e.target.select()}
              onKeyDown={e => { if (e.key === 'Enter') onSave(); }} onChange={e => setForm({ ...form, code: e.target.value })} /></label>
          <CatSelect value={form.cat} groups={groups} cats={cats} disabled={busy} onChange={cat => setForm({ ...form, cat })} />
          <DescCell value={form.name} live={name => setForm({ ...form, name })} disabled={busy} onEnter={onSave} />
          <PlacementSeg id="selected" value={placementOf(body)} disabled={busy} onChange={p => setBodyPlacement(id, p)} />
        </div>
      </Section>
      <Section title="Parameters" count={params.length} right={<button className="yd-ib" onClick={() => addBodyParam(id)} disabled={busy} title="Add a parameter to the module" data-cat-addparam=""><Plus size={13} strokeWidth={2.4} /></button>}>
        <ParamList items={params} disabled={busy} onRule={(k, rule) => void setBodyParam(id, k, { rule })} onDesc={(k, desc) => void setBodyParam(id, k, { desc })}
          onValue={(k, expr) => void setBodyParam(id, k, { expr })} onName={(k, name) => void setBodyParam(id, k, { name })} onDelete={params.length > dims ? k => removeBodyParam(id, k) : undefined} />
      </Section>
    </div>
  );
}

// ═════════════════════════════════════════ PANEL ═════════════════════════════════════════
/** SAHNEDE DÜZENLEME çubuğu ("Edit module"): Cancel · Save. Değişiklik varken Cancel bir kez sorar. Edit şeridinin ve katalog sayfasının başında aynı. */
function ModuleEditActions() {
  const e = useCatalog(s => s.editing), busy = useCatalog(s => s.busy), building = useAppStore(s => s.engineBusy), [sure, setSure] = useState(false);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 3200); return () => clearTimeout(t); }, [sure]);
  if (!e) return null;
  const off = e.phase !== 'ready' || !!busy;
  return <>
    {off && <Loader2 size={15} strokeWidth={2.2} className="ct-spin" style={{ color: P.accent, margin: '0 4px' }} />}
    <button className="yd-btn sec" disabled={off} onClick={() => { if (!sure && moduleEditDirty()) setSure(true); else void closeModuleEdit(false); }} title="Close without saving to the catalog" data-cat-editcancel=""
      style={sure ? { color: '#b91c1c', background: '#fef4f2', boxShadow: '0 0 0 1px #f1c7bd' } : undefined}><X size={13} strokeWidth={2.4} />{sure ? 'Discard?' : 'Cancel'}</button>
    <button className="yd-btn pri" disabled={off || !!building} onClick={() => void closeModuleEdit(true)} title={busy ?? 'Save the changes to the catalog'} data-cat-editsave=""><Check size={14} strokeWidth={2.6} />Save</button>
  </>;
}
/** Edit şeridinin en üstünde: katalogdan açılan modülün adı ve düğmeleri (yalnız oturum sürerken). */
export function ModuleEditBar(): JSX.Element | null {
  const e = useCatalog(s => s.editing), m = useCatalog(s => (s.editing ? s.items.find(x => x.id === s.editing!.id) ?? null : null)), err = useCatalog(s => (s.editing ? s.err : null));
  if (!e || !m) return null;
  return (
    <div className="dp-root" data-cat-editbar={e.phase} style={{ flexShrink: 0 }}>
      <style>{PANEL_CSS}{CSS}</style>
      <DockBar icon={CAT_ICON} name="Edit module" note={codeOf(m)} title={m.name}>
        <button className="yd-ib" onClick={() => setCatOpen(true)} disabled={e.phase !== 'ready'} title="Details — code, description, heading, parameters" data-cat-details=""><SlidersHorizontal size={14} strokeWidth={2} /></button>
        <ModuleEditActions />
      </DockBar>
      {err && <div className="ct-err" role="alert"><AlertCircle size={13} strokeWidth={2.2} /><span>{err}</span><button onClick={() => useCatalog.setState({ err: null })} aria-label="Dismiss"><X size={13} strokeWidth={2.2} /></button></div>}
    </div>
  );
}
type SaveForm = { code: string; name: string; cat: string };
type Tip = { id: string; left?: number; right?: number; center?: number; bottom?: number; top?: number };
export const CatalogDock: React.FC = () => {
  const open = useDraft(s => s.catOpen), drawer = useAppStore(s => !!s.drawerEdit), chromeBottom = useChrome().bottom;
  const loaded = useCatalog(s => s.loaded), loading = useCatalog(s => s.loading), err = useCatalog(s => s.err), busy = useCatalog(s => s.busy);
  const groups = useCatalog(s => s.groups), cats = useCatalog(s => s.cats), items = useCatalog(s => s.items), openCat = useCatalog(s => s.openCat), selId = useCatalog(s => s.selId);
  const placing = useCatalog(s => s.placing), wallBase = useCatalog(s => s.wallBase), body = useSelectedModule(), session = useCatalog(s => s.editing);
  const liveBody = useAppStore(s => (session?.shapeId ? shapeById(session.shapeId, s.shapes) ?? null : null));
  const [q, setQ] = useState(''), [searching, setSearching] = useState(false), [renCat, setRenCat] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null), [form, setForm] = useState<SaveForm | null>(null), [edit, setEdit] = useState<{ id: string; desc: boolean } | null>(null), [tip, setTip] = useState<Tip | null>(null), [wb, setWb] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null), was = useRef(open);
  useEffect(() => {
    if (open) { void loadCatalog(); if (!was.current) playPanelEntrance(rootRef.current); }
    else if (was.current) { cancelPlacing(); setForm(null); setEdit(null); setTip(null); useCatalog.setState({ draft: null }); releaseModuleView(); }
    was.current = open;
  }, [open]);
  useEffect(() => { if (drawer && open) setCatOpen(false); }, [drawer, open]);
  useEffect(() => { if (!body && form) setForm(null); }, [body, form]);
  const ql = q.trim().toLowerCase(), sc = useMemo(() => sortedCats(cats), [cats]);
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const it of items) { const c = catOf(it, cats); m.set(c, (m.get(c) ?? 0) + 1); } return m; }, [items, cats]);
  const catName = (id: string) => cats.find(c => c.id === id)?.name ?? '';
  const shown = useMemo(() => {
    const byCode = (a: CatModule, b: CatModule) => codeOf(a).localeCompare(codeOf(b), undefined, { numeric: true }) || (a.created_at < b.created_at ? -1 : 1);
    if (ql) return items.filter(m => codeOf(m).toLowerCase().includes(ql) || m.name.toLowerCase().includes(ql) || catName(catOf(m, cats)).toLowerCase().includes(ql) || (m.placement === 'wall' ? 'wall' : 'base').includes(ql)).sort(byCode);
    return items.filter(m => catOf(m, cats) === openCat).sort(byCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, cats, openCat, ql]);
  // Açılan başlıkta seçili modül yoksa ilki seçilir: alttaki önizleme boş kalmaz.
  useEffect(() => {
    if (!open || !loaded) return;
    if (!shown.some(m => m.id === selId)) selectModule(shown[0]?.id ?? null);
  }, [open, loaded, shown, selId]);
  // Esc: kayıt / düzenleme sayfasını kapatır (yerleştirme sürüyorsa onu sahne katmanı bırakır).
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== 'Escape' || (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA'))) return;
      if (!useCatalog.getState().placing && (form || edit)) { setForm(null); setEdit(null); e.stopImmediatePropagation(); e.preventDefault(); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open, form, edit]);
  if (drawer) return null;

  const dnd: Dnd = { over, setOver };
  const sel = items.find(m => m.id === selId) ?? null, cur = cats.find(c => c.id === openCat) ?? null;
  const bp = body?.parameters ?? {}, pl = body ? placementOf(body) : 'base';
  const openForm = () => {
    if (!body) return;
    const cat = cats.some(c => c.id === openCat) ? openCat! : (sc[0]?.id ?? '');
    setForm({ code: freeCode(autoCode(pl, [Number(bp.width) || 0, Number(bp.height) || 0, Number(bp.depth) || 0])), name: `${pl === 'wall' ? 'Wall' : 'Base'} cabinet ${fmt(Number(bp.width) || 0)}`, cat });
  };
  const save = async () => {
    if (!form || busy || !body || !form.name.trim() || !form.cat) return;
    if (await saveModule(body.id, { name: form.name, code: form.code, cat: form.cat })) { setForm(null); setSearching(false); setQ(''); }
  };
  const commitWb = () => { if (wb != null) { const v = Number(wb.replace(',', '.')); if (Number.isFinite(v)) setWallBase(v); setWb(null); } };
  /** Üzerine gelinen kutucuğun balonu: kutucuğun üstünde (yer yoksa altında); soldaki sütunlarda sola, sağdakilerde sağa yaslı. */
  const showTip = (e: React.SyntheticEvent<HTMLElement>, id: string, i: number) => {
    const root = rootRef.current; if (!root) return;
    const r = e.currentTarget.getBoundingClientRect(), b = root.getBoundingClientRect(), col = i % COLS, above = r.top - b.top > 54;
    setTip({ id, ...(col < 2 ? { left: r.left - b.left } : col > 2 ? { right: b.right - r.right } : { center: r.left + r.width / 2 - b.left }), ...(above ? { bottom: b.bottom - r.top + 5 } : { top: r.bottom - b.top + 3 }) });
  };
  const tipMod = tip ? items.find(m => m.id === tip.id) ?? null : null;
  // Kopya yerleşirken (sahnedeki modülden — katalog kaydı değil) panelde ölçü şeridi / yerleştirme satırı açılmaz.
  const pm = placing && !placing.copyOf ? placing.item : null, pmBase = pm ? items.find(m => m.id === pm.id) ?? pm : null;
  // Sahnede düzenleme sürüyorsa panel yalnız o modülün Details sayfasını gösterir (kataloğa Save / Cancel ile dönülür).
  const editId = session?.id ?? edit?.id ?? null, editing = !pm && !form && editId ? items.find(m => m.id === editId) ?? null : null;
  const openEdit = (id: string, desc: boolean) => { if (desc) setEdit({ id, desc }); else void openModuleEdit(id).then(ok => { if (!ok && !useCatalog.getState().editing) setEdit({ id, desc: false }); }); };
  const barName = pm ? 'Place' : form ? 'Save module' : editing ? 'Edit module' : 'Catalog';

  return (
    <div ref={rootRef} className="dp-root ct-root" data-catalog-panel="" style={{
      position: 'absolute', top: 0, left: 0, bottom: chromeBottom, width: CAT_W, zIndex: open ? 37 : 34, pointerEvents: 'none',
      transform: open ? 'translateX(0)' : `translateX(-${CAT_W}px)`, transition: `transform ${PANEL_SLIDE}`,
    }}>
      <style>{PANEL_CSS}{PARAM_CSS}{CSS}</style>
      <div style={{
        position: 'relative', display: 'flex', flexDirection: 'column', height: '100%', background: P.bg, borderRight: `1px solid ${P.border}`, pointerEvents: 'auto',
        boxShadow: open ? '4px 0 18px -8px rgba(40,30,20,0.12),1px 0 2px rgba(40,30,20,0.06)' : 'none', visibility: open ? 'visible' : 'hidden',
        transition: open ? undefined : 'visibility 0s linear 0.72s',
      }}>
        {/* Eylem çubuğu: ad + (yerleştirirken modülün kodu · değilse kayıt sayısı); sağda o anın düğmeleri. */}
        <DockBar icon={CAT_ICON} name={barName} note={pm ? codeOf(pm) : form ? null : editing ? codeOf(editing) : loaded ? items.length : '…'}
          title="Click a module to see it below · double-click to place it" onClose={pm || form || editing ? undefined : () => setCatOpen(false)}>
          {(busy || placing?.busy) && <Loader2 size={15} strokeWidth={2.2} className="ct-spin" style={{ color: P.accent, margin: '0 4px' }} />}
          {pm ? <button className="yd-btn sec" onClick={cancelPlacing} title="Stop placing (Esc)" data-cat-cancel=""><X size={13} strokeWidth={2.4} />Cancel</button>
            : form ? <>
              <button className="yd-btn sec" onClick={() => setForm(null)} disabled={!!busy} title="Close without saving (Esc)"><X size={13} strokeWidth={2.4} />Cancel</button>
              <button className="yd-btn pri" onClick={() => void save()} disabled={!!busy || !form.name.trim() || !form.cat} title={busy ?? 'Save the selected module to the catalog'} data-cat-save-ok=""><Check size={14} strokeWidth={2.6} />Save</button>
            </> : session ? <ModuleEditActions /> : editing ? <button className="yd-btn pri" onClick={() => setEdit(null)} title="Back to the catalog (Esc)" data-cat-done=""><Check size={14} strokeWidth={2.6} />Done</button> : <>
              {body && <button className="yd-btn sec" onClick={openForm} disabled={!loaded || !cats.length || !!busy} data-cat-save=""
                title="Save the module selected in the scene — with all its panels, doors, drawers and materials"><Plus size={13} strokeWidth={2.4} />Save</button>}
              <button className={`yd-ib${searching ? ' on' : ''}`} onClick={() => { setSearching(!searching); if (searching) setQ(''); }} title="Search" aria-pressed={searching}><Search size={15} strokeWidth={2} /></button>
              <button className="yd-ib" onClick={() => void loadCatalog(true)} title="Reload from the cloud" disabled={loading}><RefreshCw size={14} strokeWidth={2} className={loading ? 'ct-spin' : undefined} /></button>
            </>}
        </DockBar>
        {err && <div className="ct-err" role="alert"><AlertCircle size={13} strokeWidth={2.2} /><span>{err}</span><button onClick={() => useCatalog.setState({ err: null })} aria-label="Dismiss"><X size={13} strokeWidth={2.2} /></button></div>}

        {/* Yerleştirirken: ölçüler + döndür + (üst dolapta) yerden yükseklik. Durum ve tuşlar durum çubuğunda. */}
        {pm && pmBase && <div style={{ padding: `10px ${PAD}px 0`, flexShrink: 0 }}><ValueStrip m={pmBase} disabled={placing?.busy} /></div>}
        {pm && (
          <div className="ct-row" style={{ padding: `7px ${PAD}px 0`, flexShrink: 0 }} data-cat-top="placing">
            <button className="dp-chip" style={{ flex: pm.placement === 'wall' ? 'none' : 1 }} onClick={rotatePlacing} disabled={placing?.busy} title="Turn the module 90° — when it is not on a wall (R)">
              <RotateCw size={14} strokeWidth={2} />Rotate 90°<kbd>R</kbd></button>
            {pm.placement === 'wall' && (
              <label className="yd-cell" title="Height of the bottom of wall cabinets above the floor"><span className="yd-lab">From floor</span>
                <input value={wb ?? String(wallBase)} inputMode="decimal" spellCheck={false} data-cat-wallbase="" style={{ width: '6ch' }} onChange={e => setWb(e.target.value)} onFocus={e => e.target.select()} onBlur={commitWb}
                  onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setWb(null); } }} />
                <span className="yd-unit">mm</span></label>
            )}
          </div>
        )}
        {searching && !pm && !form && !editing && (
          <label className="yd-cell txt" style={{ margin: `10px ${PAD}px 0`, flexShrink: 0 }}>
            <Search size={13} strokeWidth={2} style={{ color: '#a39b91', flexShrink: 0 }} />
            <input className="txt" autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Code, description, heading" spellCheck={false} data-cat-search=""
              onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setQ(''); setSearching(false); } }} />
          </label>
        )}

        {!loaded ? <div className="ct-empty" style={{ flex: 1 }}>Loading…</div>
          : form && body && !pm ? <SavePage body={body} form={form} setForm={setForm} groups={groups} cats={cats} busy={!!busy} onSave={() => void save()} />
          : editing ? <><EditPage key={editing.id} m={editing} groups={groups} cats={cats} body={body} live={session ? liveBody : null} focusDesc={!session && !!edit?.desc} />{!session && <Preview m={editing} off={false} slim />}</> : (
          <>
            <Headings groups={groups} cats={cats} counts={counts} openCat={openCat} search={!!ql} renCat={renCat} setRenCat={setRenCat} dnd={dnd} off={!!pm} />
            <div className={`ct-cap${pm ? ' off' : ''}`}>
              <b>{ql ? 'Results' : cur?.name ?? ''}</b><i>{shown.length}</i>
              <span style={{ flex: 1 }} />
              {!ql && cur && !pm && <>
                <button className="yd-ib" onClick={() => setRenCat(cur.id)} title="Rename the heading"><Pencil size={12} strokeWidth={2} /></button>
                {!treeLocked(cur.id) && !shown.length && cats.length > 1 && <button className="yd-ib" onClick={() => deleteCategory(cur.id)} title="Delete the heading"><Trash2 size={12} strokeWidth={2} /></button>}
              </>}
            </div>
            <div className={`ct-list dp-scroll${pm ? ' off' : ''}`} onScroll={() => tip && setTip(null)}>
              {shown.length ? (
                <div className="ct-grid" data-cat-grid="">
                  {shown.map((m, i) => (
                    <div key={m.id} role="button" tabIndex={0} className={`ct-tile${m.id === selId ? ' sel' : ''}`} style={{ ['--d' as string]: `${Math.min(i, 24) * 16}ms` }} data-mod={m.id} aria-pressed={m.id === selId}
                      aria-label={`${codeOf(m)} — ${m.name}, ${sizeTxt(m)} mm`} draggable
                      onDragStart={e => { dragMod = m.id; setTip(null); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', m.name); e.currentTarget.classList.add('dragging'); }}
                      onDragEnd={e => { dragMod = null; e.currentTarget.classList.remove('dragging'); setOver(null); }}
                      onClick={() => selectModule(m.id)} onDoubleClick={() => { setTip(null); startPlacing(m.id); }}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); setTip(null); startPlacing(m.id); } else if (e.key === ' ') { e.preventDefault(); selectModule(m.id); } }}
                      onMouseEnter={e => showTip(e, m.id, i)} onMouseLeave={() => setTip(t => (t?.id === m.id ? null : t))} onFocus={e => showTip(e, m.id, i)} onBlur={() => setTip(null)}>
                      <span className="ct-th"><LineThumb m={m} /></span>
                      <span className="ct-code">{codeOf(m)}</span>
                    </div>
                  ))}
                </div>
              ) : <div className="ct-empty">{ql ? `Nothing matches “${q}”` : 'No modules here yet'}</div>}
            </div>
            <Preview m={sel} off={!!pm} onEdit={desc => sel && openEdit(sel.id, desc)} />
          </>
        )}
        {tip && tipMod && !pm && !form && !editing && (
          <div className="ct-tip" role="tooltip" style={{ left: tip.center ?? tip.left, right: tip.right, bottom: tip.bottom, top: tip.top, transform: tip.center != null ? 'translateX(-50%)' : undefined }}>
            <b>{tipMod.name}</b><span>{codeOf(tipMod)} · {sizeTxt(tipMod)} mm</span>
          </div>
        )}
      </div>
    </div>
  );
};

// ═════════════════════════════════════════ SAHNE: SİLÜET + YERLEŞTİRME ═════════════════════════════════════════
const GHOST = { free: '#57534e', snap: '#ea580c', clash: '#dc2626', fillFree: '#f5efe6', fillSnap: '#fde3cf', fillClash: '#fecaca' };
/** Silüet geometrisi (kanonik çerçevede): parça kutularının yüzleri + kenarları, tabanda ayak izi ve ön ok. */
function ghostGeometry(m: CatModule): { fill: THREE.BufferGeometry; edges: THREE.BufferGeometry } {
  const boxes = m.parts.length ? m.parts : [m.box], pos: number[] = [], idx: number[] = [], seg: number[] = [];
  const F = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3];
  const E = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
  const corner = (b: number[], i: number): [number, number, number] => [i & 1 ? b[3] : b[0], i & 2 ? b[4] : b[1], i & 4 ? b[5] : b[2]];
  for (const b of boxes) {
    const base = pos.length / 3;
    for (let i = 0; i < 8; i++) pos.push(...corner(b, i));
    for (const f of F) idx.push(base + f);
    for (const e of E) seg.push(...corner(b, e));
  }
  // bütünü saran kutu (parçalar varsa ince çerçeve olarak) + tabanda ön ok
  const [x0, y0, z0, x1, , z1] = m.box, cx = (x0 + x1) / 2, a = Math.min(90, (x1 - x0) * 0.16), y = y0 + 2;
  if (m.parts.length) for (const e of E) seg.push(...corner(m.box, e));
  seg.push(cx - a, y, z1 + 40, cx + a, y, z1 + 40, cx + a, y, z1 + 40, cx, y, z1 + 40 + a * 1.25, cx, y, z1 + 40 + a * 1.25, cx - a, y, z1 + 40);
  seg.push(x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0);
  const fill = new THREE.BufferGeometry();
  fill.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); fill.setIndex(idx);
  const edges = new THREE.BufferGeometry();
  edges.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  return { fill, edges };
}
const noRaycast = () => null;
/** Tuvalin içinde (R3F): sahneyi kataloğa tanıtır; yerleştirme sürerken silüeti çizer, imleci izler ve tıklamayla modülü kurar. */
export function CatalogSceneLayer(): JSX.Element | null {
  const gl = useThree(s => s.gl), camera = useThree(s => s.camera), scene = useThree(s => s.scene), invalidate = useThree(s => s.invalidate);
  const live = useRef({ camera }); live.current = { camera };
  const three = useThree(s => s.get);
  useEffect(() => {
    catScene.scene = scene;
    catScene.view = () => {
      const s = three(), t = (s.controls as unknown as { target?: THREE.Vector3 } | null)?.target; if (!t) return null;
      return { at: t.toArray() as [number, number, number], az: Math.atan2(s.camera.position.x - t.x, s.camera.position.z - t.z) };
    };
    return () => { if (catScene.scene === scene) { catScene.scene = null; catScene.view = null; } };
  }, [scene, three]);
  const item = useCatalog(s => s.placing?.item ?? null);
  const geo = useMemo(() => (item ? ghostGeometry(item) : null), [item]);
  useEffect(() => () => { geo?.fill.dispose(); geo?.edges.dispose(); }, [geo]);
  const grp = useRef<THREE.Group>(null), fillMat = useRef<THREE.MeshBasicMaterial>(null), lineMat = useRef<THREE.LineBasicMaterial>(null);

  // İmlecin son yeri: ölçü panelden değişince silüet (yeni item) aynı yerde yeni boyuyla çözülür, imlecin oynaması beklenmez.
  const lastPtr = useRef<{ clientX: number; clientY: number } | null>(null), placingOn = !!item;
  useEffect(() => { if (!placingOn) lastPtr.current = null; }, [placingOn]);
  useEffect(() => {
    if (!item) return;
    const el = gl.domElement, rc = new THREE.Raycaster(), ndc = new THREE.Vector2(), faces = wallSnapFaces();
    let mods: ModBox[] = sceneModBoxes(), pose: Pose | null = null, lastEv = lastPtr.current;
    let raf = 0, down: { x: number; y: number } | null = null, eatClick = false, alive = true;
    const status = () => {
      const s = useCatalog.getState(), p = s.placing; if (!p) return;
      const wall = item.placement === 'wall', copy = !!p.copyOf;
      const st: SceneToolStatus = {
        label: copy ? 'Copy' : `Place · ${codeOf(item)}`, type: null,
        text: p.busy ? 'Building the module…' : pose?.clash ? 'It overlaps another module here' : pose?.wall && pose.mod ? 'On the wall, next to a module' : pose?.wall ? 'Snapped to the wall — slide along it'
          : pose?.mod ? 'Snapped to the side of a module' : copy ? 'Click where the copy goes · near a wall or a module it snaps' : wall ? `Wall cabinet · ${s.wallBase} mm above the floor` : 'Base cabinet · click to place it',
        note: sizeTxt(item),
        keys: [{ k: 'Click', t: 'place' }, { k: 'Shift', t: 'place more' }, ...(copy ? [] : [{ k: 'W H D', t: 'size' }]), { k: 'R', t: 'rotate' }, { k: 'Esc', t: 'cancel' }],
      };
      useAppStore.getState().setSceneExStatus(st);
    };
    const paint = () => {
      const g = grp.current; if (!g) return;
      if (pose) { g.position.set(pose.o[0], pose.o[1], pose.o[2]); g.rotation.set(0, pose.a, 0); g.visible = true; }
      const k = pose?.clash ? 'clash' : pose?.wall || pose?.mod ? 'snap' : 'free';
      lineMat.current?.color.set(GHOST[k]); fillMat.current?.color.set(k === 'clash' ? GHOST.fillClash : k === 'snap' ? GHOST.fillSnap : GHOST.fillFree);
      invalidate();
    };
    const solve = () => {
      if (!lastEv || !alive) return;
      const s = useCatalog.getState(), p = s.placing; if (!p || p.busy) return;
      const r = el.getBoundingClientRect();
      ndc.set(((lastEv.clientX - r.left) / r.width) * 2 - 1, -((lastEv.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, live.current.camera);
      const next = solvePose({
        // Kopya kaynağının yerden yüksekliğinde gezer (askıdaki dolabın kopyası aynı hizada kalır).
        box: item.box, placement: p.base != null ? 'wall' : item.placement, wallBase: p.base ?? s.wallBase, alpha: s.alpha, faces, mods, stuck: pose?.wall ?? null,
        ro: rc.ray.origin.toArray() as [number, number, number], rd: rc.ray.direction.toArray() as [number, number, number],
      });
      if (!next) return;
      pose = next;
      const snap = next.wall && next.mod ? 'both' : next.wall ? 'wall' : next.mod ? 'module' : null;
      if (p.snap !== snap || p.clash !== next.clash) { useCatalog.setState({ placing: { ...p, snap, clash: next.clash } }); status(); }
      paint();
    };
    const move = (e: PointerEvent) => {
      if (e.target !== el) return;
      lastEv = lastPtr.current = { clientX: e.clientX, clientY: e.clientY };
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; solve(); });
    };
    const commit = async (more: boolean) => {
      const s = useCatalog.getState(), p = s.placing, at = pose;
      if (!p || p.busy || !at) return;
      useCatalog.setState({ placing: { ...p, busy: true } }); status();
      try {
        const id = await insertModule(item, at);
        if (!id) throw new Error('the module could not be built.');
        if (!alive) return;
        if (more) {
          mods = [...mods, { id, o: at.o, a: at.a, box: item.box }];
          const cur = useCatalog.getState().placing;
          if (cur) useCatalog.setState({ placing: { ...cur, busy: false } });
          status(); solve();
        } else { cancelPlacing(); useAppStore.getState().selectShape(id); }
      } catch (e) {
        useCatalog.setState({ placing: null, err: `The module could not be placed — ${errText(e)}` });
      }
    };
    const pdown = (e: PointerEvent) => { down = e.target === el && e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
    const pup = (e: PointerEvent) => {
      const d = down; down = null;
      if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;   // sürükleme = görünümü döndürme
      eatClick = true; setTimeout(() => { eatClick = false; }, 400);
      lastEv = lastPtr.current = { clientX: e.clientX, clientY: e.clientY }; solve();
      void commit(e.shiftKey);
    };
    const click = (e: MouseEvent) => { if (eatClick && e.target === el) { eatClick = false; e.stopPropagation(); e.preventDefault(); } };
    const dbl = (e: MouseEvent) => { if (e.target === el) { e.stopPropagation(); e.preventDefault(); } };
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancelPlacing(); }
      else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); rotatePlacing(); }
      else if (/^[whd]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && !useCatalog.getState().placing?.copyOf) {   // ölçü hücresine geç: yaz, Enter → silüet yeni boyda
        e.preventDefault(); e.stopImmediatePropagation();
        document.querySelector<HTMLElement>(`[data-catalog-panel] [data-cat-value="${e.key.toUpperCase()}"] .pr-in`)?.focus();
      }
    };
    const L: Array<[string, EventListener]> = [['pointermove', move as EventListener], ['pointerdown', pdown as EventListener], ['pointerup', pup as EventListener],
      ['click', click as EventListener], ['dblclick', dbl as EventListener], ['keydown', key as EventListener]];
    for (const [n, f] of L) window.addEventListener(n, f, true);
    // Askı yüksekliği / döndürme panelden değişince silüet yerinde güncellenir.
    const unsub = useCatalog.subscribe((s, o) => { if (s.wallBase !== o.wallBase || s.alpha !== o.alpha) { solve(); status(); } });
    el.style.cursor = 'crosshair';
    status(); solve(); paint();
    return () => {
      alive = false;
      for (const [n, f] of L) window.removeEventListener(n, f, true);
      unsub(); cancelAnimationFrame(raf);
      el.style.cursor = '';
      useAppStore.getState().setSceneExStatus(null);
      invalidate();
    };
  }, [item, gl, invalidate]);

  if (!item || !geo) return null;
  return (
    <group ref={grp} visible={false} name="catalog-ghost">
      <mesh geometry={geo.fill} raycast={noRaycast} renderOrder={40}>
        <meshBasicMaterial ref={fillMat} color={GHOST.fillFree} transparent opacity={0.34} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <lineSegments geometry={geo.edges} raycast={noRaycast} renderOrder={41}>
        <lineBasicMaterial ref={lineMat} color={GHOST.free} transparent opacity={0.9} depthTest={false} toneMapped={false} />
      </lineSegments>
    </group>
  );
}
