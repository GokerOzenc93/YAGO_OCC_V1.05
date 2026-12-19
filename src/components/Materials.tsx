/* MATERIALS — malzeme yöneticisi arayüzü (çekirdek: MaterialService). Sol yuvanın dördüncü paneli (Edit · Space · Sketch · Materials).
   Tek bakışta: üstte FIRÇA şeridi (seçili malzeme + Paint / Pick / Remove), altında arama, sonra KATEGORİ başlıkları (etiketler).
   Başlığa tık → altındaki malzemeler gerçekçi örnek levhalar olarak (3 sütun) açılır. Malzemeye tık → fırça olur ve AYARLARI hemen altında
   açılır (ad · kategori · type · yüzey: renk ya da doku · desen yönü · bitiş). Sahnede tık = uygula; Shift = bütün dolap / bütün duvarlar;
   Alt = nesnenin malzemesini al; Esc = boyamayı bırak. Fırçanın altındaki nesne uygulanmadan önce o malzemeyle görünür (önizleme).
   Ray / menteşe / ayak arayüzlerinin dili: kemik zemin, ince halkalar, turuncu seçim; açıklama metni yok — durum çubuğu yönlendirir. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { ChevronRight, Copy, Eraser, Paintbrush, Pencil, Pipette, Plus, RotateCw, Search, Trash2, Upload, X } from 'lucide-react';
import { useAppStore, useChrome, MAT_W, PANEL_SLIDE, playPanelEntrance, type SceneToolStatus } from '../store';
import { useDraft, setMatOpen } from './Draft';
import { P, PANEL_CSS } from './DraftView';
import { useSpace } from './Space';
import { UI_FONT, MONO_FONT } from './Ui';
import {
  FINISHES, type Grain, type MatCategory, type YMat, addCategory, addMat, addType, assignMat, deleteCategory, deleteMat, duplicateMat, finishKey, importImage,
  loadMaterials, matFlat, matThumb, matUseCount, patchMat, renameCategory, rotateMat, selectMat, setMatTool, setOpenCat, setPreview, targetOf, useMats, type MatTarget,
} from './MaterialService';

// ═════════════════════════════════════════ STİL ═════════════════════════════════════════
const CSS = `
.mt-bar{display:flex;align-items:center;gap:8px;padding:8px 10px 8px 12px;border-bottom:1px solid ${P.soft};background:#fbfaf7;flex-shrink:0}
.mt-brush{flex:1;min-width:0;display:flex;align-items:center;gap:9px}
.mt-sw{width:46px;height:34px;flex-shrink:0;border-radius:8px;object-fit:cover;background:#efebe4;
  box-shadow:0 0 0 1px rgba(60,50,40,.14),0 3px 7px -3px rgba(40,30,20,.35);transition:transform .25s cubic-bezier(.34,1.56,.64,1)}
.mt-brush:hover .mt-sw{transform:scale(1.05) rotate(-2deg)}
.mt-bn{min-width:0;display:flex;flex-direction:column;gap:1px}
.mt-bn b{font:650 12px ${UI_FONT};color:${P.ink};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mt-bn small{font:500 10.5px ${UI_FONT};color:${P.faint};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mt-tools{display:flex;gap:1px;padding:2px;border-radius:9px;background:#efebe4;box-shadow:inset 0 0 0 1px rgba(60,50,40,.07);flex-shrink:0}
.mt-tool{width:30px;height:28px;display:flex;align-items:center;justify-content:center;border:none;border-radius:7px;background:transparent;color:${P.mute};
  cursor:pointer;outline:none;transition:background .15s,color .15s,box-shadow .15s}
.mt-tool:hover:not(:disabled){color:${P.ink}}
.mt-tool:disabled{opacity:.35;cursor:not-allowed}
.mt-tool.on{background:#fff;color:${P.accent};box-shadow:0 1px 2px rgba(40,30,20,.14),0 0 0 1px rgba(234,88,12,.32)}
.mt-search{display:flex;align-items:center;gap:7px;margin:8px 12px 4px;height:30px;padding:0 9px;border-radius:8px;background:#fff;box-shadow:0 0 0 1px #e3ddd4;color:${P.faint};
  transition:box-shadow .15s}
.mt-search:focus-within{box-shadow:0 0 0 1px rgba(234,88,12,.55),0 0 0 3px rgba(234,88,12,.10)}
.mt-search input{flex:1;min-width:0;border:none;outline:none;background:transparent;font:500 12px ${UI_FONT};color:${P.ink}}
.mt-search input::placeholder{color:#b5ada3}
.mt-cat{border-bottom:1px solid ${P.soft}}
.mt-ch{height:42px;display:flex;align-items:center;gap:8px;padding:0 10px 0 11px;cursor:pointer;user-select:none;transition:background .15s}
.mt-ch:hover{background:rgba(60,50,40,.035)}
.mt-ch > svg:first-child{color:#a8a097;transition:transform .25s cubic-bezier(.2,.8,.2,1),color .15s;flex-shrink:0}
.mt-cat.open .mt-ch > svg:first-child{transform:rotate(90deg);color:${P.accent}}
.mt-cn{font:650 12px ${UI_FONT};color:${P.body};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.mt-cat.open .mt-cn{color:${P.ink}}
.mt-cc{font:500 10px ${MONO_FONT};color:${P.faint};padding:1px 6px;border-radius:99px;background:rgba(60,50,40,.06)}
.mt-minis{display:flex;margin-left:auto;padding-right:2px}
.mt-minis img,.mt-minis i{width:20px;height:20px;border-radius:6px;margin-left:-6px;object-fit:cover;background:#ece7df;
  box-shadow:0 0 0 1.5px ${P.bg},0 1px 3px rgba(40,30,20,.25);transition:margin .25s ease}
.mt-ch:hover .mt-minis img{margin-left:-2px}
.mt-hb{width:24px;height:24px;display:flex;align-items:center;justify-content:center;border:none;border-radius:6px;background:transparent;color:#a8a097;cursor:pointer;
  outline:none;flex-shrink:0;transition:background .12s,color .12s}
.mt-hb:hover{background:rgba(60,50,40,.07);color:${P.ink}}
.mt-hb.del:hover{background:#fef2f2;color:#dc2626}
.mt-ch input{flex:1;min-width:0;height:26px;border:none;outline:none;border-radius:6px;padding:0 7px;background:#fff;box-shadow:0 0 0 1px rgba(234,88,12,.5);
  font:650 12px ${UI_FONT};color:${P.ink}}
.mt-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:11px 9px;padding:2px 12px 13px}
@keyframes mtTile{0%{opacity:0;transform:translateY(8px) scale(.94)}100%{opacity:1;transform:none}}
.mt-tile{position:relative;display:flex;flex-direction:column;gap:5px;min-width:0;border:none;background:none;padding:0;cursor:pointer;text-align:left;outline:none;
  animation:mtTile .42s cubic-bezier(.22,1,.36,1) backwards}
.mt-th{position:relative;aspect-ratio:4/3;border-radius:10px;overflow:hidden;
  background:radial-gradient(130% 100% at 50% 15%,#ffffff 0%,#f1ede6 70%,#e9e3da 100%);box-shadow:0 0 0 1px rgba(60,50,40,.10);
  transition:transform .25s cubic-bezier(.34,1.56,.64,1),box-shadow .2s}
.mt-th img{width:100%;height:100%;object-fit:contain;display:block}
.mt-th .ld{position:absolute;inset:28% 30%;border-radius:8px;background:linear-gradient(100deg,#ebe6de 20%,#f7f4ef 50%,#ebe6de 80%);background-size:200% 100%;
  animation:mtShim 1.2s linear infinite}
@keyframes mtShim{0%{background-position:150% 0}100%{background-position:-50% 0}}
.mt-tile:hover .mt-th{transform:translateY(-2px);box-shadow:0 0 0 1px rgba(60,50,40,.18),0 10px 18px -12px rgba(40,30,20,.5)}
.mt-tile:focus-visible .mt-th{box-shadow:0 0 0 2px rgba(234,88,12,.5)}
.mt-tile.sel .mt-th{box-shadow:0 0 0 2px ${P.accent},0 10px 20px -12px rgba(234,88,12,.55)}
.mt-nm{font:500 11px ${UI_FONT};color:${P.body};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 2px}
.mt-tile.sel .mt-nm{color:${P.ink};font-weight:650}
.mt-bdg{position:absolute;bottom:5px;height:16px;min-width:16px;padding:0 4px;border-radius:99px;display:flex;align-items:center;justify-content:center;gap:2px;
  background:rgba(255,255,255,.86);backdrop-filter:blur(4px);box-shadow:0 1px 2px rgba(40,30,20,.18);font:650 9px ${MONO_FONT};color:${P.body}}
.mt-bdg.g{left:5px;color:#9a3412}
.mt-bdg.u{right:5px}
.mt-tile.brush .mt-th::after{content:'';position:absolute;top:5px;right:5px;width:7px;height:7px;border-radius:50%;background:${P.accent};
  box-shadow:0 0 0 2.5px rgba(255,255,255,.9),0 0 8px rgba(249,115,22,.7)}
.mt-new .mt-th{background:transparent;box-shadow:none;border:1.5px dashed #d3ccc1;display:flex;align-items:center;justify-content:center;color:#a8a097;
  transition:border-color .15s,color .15s,background .15s,transform .25s cubic-bezier(.34,1.56,.64,1)}
.mt-new:hover .mt-th{border-color:${P.accent};color:${P.accent};background:#fff8f3;box-shadow:none}
.mt-new .mt-nm{color:${P.faint}}
@keyframes mtCard{0%{opacity:0;transform:translateY(-6px)}100%{opacity:1;transform:none}}
.mt-card{position:relative;margin:0 12px 13px;padding:11px 11px 10px;border-radius:12px;background:#fff;
  box-shadow:0 0 0 1px rgba(234,88,12,.24),0 12px 26px -18px rgba(40,30,20,.45);animation:mtCard .3s cubic-bezier(.22,1,.36,1);display:flex;flex-direction:column;gap:11px}
.mt-card::before{content:'';position:absolute;top:-6px;left:calc(var(--x) - 6px);width:11px;height:11px;background:#fff;transform:rotate(45deg);
  box-shadow:-1px -1px 0 0 rgba(234,88,12,.24);transition:left .3s cubic-bezier(.22,1,.36,1)}
.mt-head{display:flex;gap:10px;align-items:stretch}
.mt-big{width:104px;height:78px;flex-shrink:0;border-radius:9px;object-fit:contain;
  background:radial-gradient(130% 100% at 50% 15%,#ffffff 0%,#f1ede6 70%,#e9e3da 100%);box-shadow:0 0 0 1px rgba(60,50,40,.10)}
.mt-fields{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
.mt-in{width:100%;height:28px;border:none;outline:none;border-radius:7px;padding:0 8px;background:#f7f5f1;box-shadow:0 0 0 1px #e6e1d9;font:650 12.5px ${UI_FONT};color:${P.ink};
  transition:box-shadow .15s,background .15s}
.mt-in:hover{box-shadow:0 0 0 1px #d2cabf}
.mt-in:focus{background:#fff;box-shadow:0 0 0 1px rgba(234,88,12,.55),0 0 0 3px rgba(234,88,12,.10)}
.mt-selw{position:relative;flex:1;min-width:0}
.mt-sel{width:100%;height:24px;border:none;outline:none;border-radius:6px;padding:0 20px 0 7px;background:#f7f5f1;box-shadow:0 0 0 1px #e9e4dc;appearance:none;cursor:pointer;
  font:550 11px ${UI_FONT};color:${P.body};transition:box-shadow .15s}
.mt-sel:hover{box-shadow:0 0 0 1px #d2cabf}
.mt-selw svg{position:absolute;right:6px;top:50%;transform:translateY(-50%) rotate(90deg);color:#a8a097;pointer-events:none}
.mt-pair{display:flex;gap:5px}
.mt-blk{display:flex;flex-direction:column;gap:5px}
.mt-cap{font:650 9.5px ${UI_FONT};letter-spacing:.09em;text-transform:uppercase;color:${P.faint};padding-left:1px;display:flex;align-items:center;gap:6px}
.mt-cap em{font-style:normal;font-weight:500;letter-spacing:0;text-transform:none;color:#b5ada3}
.mt-color{display:flex;align-items:center;gap:7px}
.mt-chip{position:relative;width:30px;height:28px;border-radius:7px;flex-shrink:0;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(0,0,0,.12),0 1px 2px rgba(40,30,20,.12);overflow:hidden}
.mt-chip.tint{width:22px;height:22px;border-radius:50%;align-self:center;box-shadow:0 0 0 1px rgba(0,0,0,.14),0 0 0 3px #fff,0 0 0 4px #e6e1d9}
.mt-chip input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;height:100%}
.mt-tex{position:relative;height:78px;border-radius:9px;overflow:hidden;background-color:#efebe4;background-repeat:repeat-x;background-size:auto 100%;
  box-shadow:inset 0 0 0 1px rgba(60,50,40,.14)}
.mt-tex.over{box-shadow:inset 0 0 0 2px ${P.accent}}
.mt-tex .ax{position:absolute;left:7px;bottom:7px;height:20px;padding:0 8px 0 6px;border-radius:99px;display:flex;align-items:center;gap:5px;
  background:rgba(28,25,23,.72);backdrop-filter:blur(4px);color:#fff;font:650 9.5px ${UI_FONT};letter-spacing:.06em}
.mt-tex .ax svg{color:#fdba74}
.mt-tex .tb{position:absolute;top:6px;right:6px;display:flex;gap:4px}
.mt-tex .tb button{height:24px;padding:0 8px;display:flex;align-items:center;gap:5px;border:none;border-radius:7px;background:rgba(255,255,255,.9);backdrop-filter:blur(4px);
  box-shadow:0 1px 3px rgba(40,30,20,.22);font:600 10.5px ${UI_FONT};color:${P.body};cursor:pointer;outline:none;transition:background .12s,color .12s,transform .25s cubic-bezier(.34,1.56,.64,1)}
.mt-tex .tb button:hover{background:#fff;color:${P.accent}}
.mt-tex .tb button:active svg{transform:rotate(90deg)}
.mt-tex .tb svg{transition:transform .3s cubic-bezier(.34,1.56,.64,1)}
.mt-drop{height:78px;border-radius:9px;border:1.5px dashed #d3ccc1;display:flex;align-items:center;justify-content:center;gap:8px;color:${P.mute};
  font:600 11.5px ${UI_FONT};cursor:pointer;transition:border-color .15s,color .15s,background .15s}
.mt-drop:hover,.mt-drop.over{border-color:${P.accent};color:${P.accent};background:#fff8f3}
.mt-opts{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.mt-opt{display:flex;align-items:center;gap:9px;height:44px;padding:0 10px 0 8px;border:none;border-radius:9px;background:#f6f3ee;box-shadow:0 0 0 1px #e6e1d9;
  color:${P.mute};font:600 11.5px ${UI_FONT};cursor:pointer;outline:none;text-align:left;transition:background .15s,box-shadow .15s,color .15s}
.mt-opt:hover{box-shadow:0 0 0 1px #cfc7bc;color:${P.ink}}
.mt-opt.on{background:#fff;color:${P.ink};box-shadow:0 0 0 1.5px rgba(234,88,12,.55),0 2px 6px -3px rgba(234,88,12,.35)}
.mt-opt svg{flex-shrink:0;color:#a8a097;transition:color .15s}
.mt-opt.on svg{color:${P.accent}}
.mt-opt .wv{transition:transform .5s cubic-bezier(.34,1.56,.64,1);transform-origin:20px 13px}
.mt-opt:hover .wv.free{transform:rotate(90deg)}
.mt-foot{display:flex;align-items:center;gap:6px;padding-top:9px;border-top:1px solid #f0ece6}
.mt-foot span{flex:1;font:500 10.5px ${UI_FONT};color:${P.faint}}
.mt-fb{height:26px;padding:0 9px;display:flex;align-items:center;gap:5px;border:none;border-radius:7px;background:#f6f3ee;box-shadow:0 0 0 1px #e6e1d9;color:${P.body};
  font:600 11px ${UI_FONT};cursor:pointer;outline:none;transition:background .12s,color .12s,box-shadow .12s}
.mt-fb:hover{background:#fff;box-shadow:0 0 0 1px #cfc7bc;color:${P.ink}}
.mt-fb.del:hover{color:#dc2626;box-shadow:0 0 0 1px #fecaca;background:#fef2f2}
.mt-addcat{display:flex;align-items:center;gap:7px;margin:10px 12px 14px;height:32px;padding:0 10px;border:none;border-radius:8px;background:transparent;
  box-shadow:inset 0 0 0 1.5px #e2dcd2;color:${P.mute};font:600 11.5px ${UI_FONT};cursor:pointer;outline:none;transition:box-shadow .15s,color .15s,background .15s}
.mt-addcat:hover{box-shadow:inset 0 0 0 1.5px ${P.accent};color:${P.accent};background:#fff8f3}
.mt-num{display:flex;align-items:center;gap:3px;flex:1;min-width:0;height:28px;padding:0 7px;border-radius:7px;background:#fff;box-shadow:0 0 0 1px #e3ddd4;transition:box-shadow .12s}
.mt-num:focus-within{box-shadow:0 0 0 1px rgba(234,88,12,.55),0 0 0 3px rgba(234,88,12,.10)}
.mt-num label{font:600 9.5px ${UI_FONT};letter-spacing:.05em;text-transform:uppercase;color:${P.faint};white-space:nowrap}
.mt-num input{flex:1;min-width:0;width:100%;border:none;outline:none;background:transparent;text-align:right;font:600 12px ${MONO_FONT};color:${P.ink}}
.mt-num span{font:500 10px ${UI_FONT};color:${P.faint}}
.mt-empty{padding:26px 20px;text-align:center;font:500 11.5px ${UI_FONT};color:${P.faint}}
`;

// ═════════════════════════════════════════ PARÇALAR ═════════════════════════════════════════
/** Malzeme örneği (küçük resim). Hazır değilse ışıltılı yer tutucu. */
function Thumb({ m, cls, alt = '' }: { m: YMat; cls?: string; alt?: string }) {
  useMats(s => s.thumbVer);
  const url = matThumb(m);
  return url ? <img className={cls} src={url} alt={alt} draggable={false} /> : cls ? <i className={cls} style={{ background: m.color, display: 'block' }} /> : <span className="ld" />;
}
/** Başlıktaki küçük örnek: dokunun kendisi (düz) ya da renk — levha resmi bu boyda okunmaz. */
function Mini({ m }: { m: YMat }) {
  useMats(s => s.thumbVer);
  const flat = matFlat(m);
  return <i style={{ display: 'block', background: flat ? `url(${flat}) center / cover` : m.color }} />;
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
const Chev = ({ s = 12 }: { s?: number }) => <ChevronRight size={s} strokeWidth={2.2} />;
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
function MatCard({ m, col, cats }: { m: YMat; col: number; cats: MatCategory[] }) {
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
  const fin = finishKey(m.finish);
  return (
    <div className="mt-card" style={{ ['--x' as string]: `${((col + 0.5) / 3) * 100}%` }} data-mat-card={m.id} onClick={e => e.stopPropagation()}>
      <div className="mt-head">
        <Thumb m={m} cls="mt-big" />
        <div className="mt-fields">
          <input className="mt-in" value={m.name} spellCheck={false} onChange={e => p({ name: e.target.value })} title="Name" aria-label="Material name" />
          <div className="mt-pair">
            <Sel value={m.cat} title="Category — the heading it is listed under" options={cats.map(c => [c.id, c.name] as [string, string])} onChange={v => { p({ cat: v }); setOpenCat(v); }} />
          </div>
          <div className="mt-pair">
            {newType != null ? (
              <input className="mt-in" style={{ height: 24, fontSize: 11 }} autoFocus value={newType} placeholder="New type" onChange={e => setNewType(e.target.value)}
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
          <button className={image || wantTex ? 'on' : ''} onClick={() => { if (m.img || m.proc) p({ surface: 'image', color: '#ffffff' }); else setWantTex(true); }}
            title="A texture image (JPEG / PNG)">Texture</button>
        </div>
        {!image && wantTex ? (
          <div className={`mt-drop${over ? ' over' : ''}`} onClick={() => fileRef.current?.click()}
            onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); void load(e.dataTransfer.files[0]); }}>
            <Upload size={15} strokeWidth={2} />Drop an image or click
          </div>
        ) : !image ? (
          <div className="mt-color">
            <label className="mt-chip" style={{ background: m.color }} title="Pick a colour"><input type="color" value={m.color} onChange={e => p({ color: e.target.value })} /></label>
            <input className="mt-in" style={{ fontFamily: MONO_FONT, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }} value={m.color}
              onChange={e => { const v = e.target.value.trim(); if (/^#[0-9a-f]{6}$/i.test(v)) p({ color: v }); }} title="Colour (hex)" spellCheck={false} />
          </div>
        ) : (
          <>
            {m.img || m.proc ? (
              <div className={`mt-tex${over ? ' over' : ''}`} style={flat ? { backgroundImage: `url(${flat})` } : undefined}
                onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); void load(e.dataTransfer.files[0]); }}>
                <span className="ax" title="The pattern runs along X — on a part it follows the part's arrow">
                  <svg width="22" height="8" viewBox="0 0 22 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M1 4h19M17 1l3 3-3 3" /></svg>GRAIN · X
                </span>
                <div className="tb">
                  <button onClick={() => rotateMat(m.id)} title="Turn the image 90° so the pattern lies along X (the image file is not changed)"><RotateCw size={12} strokeWidth={2.2} />90°</button>
                  <button onClick={() => fileRef.current?.click()} title="Use another image"><Upload size={12} strokeWidth={2.2} /></button>
                </div>
              </div>
            ) : null}
            <div className="mt-pair">
              <Num label="Along" value={m.along} unit="mm" title="Real length of one image tile along the pattern (X)" onCommit={v => p({ along: v })} />
              <Num label="Across" value={m.across} unit="mm" title="Real width of one image tile across the pattern" onCommit={v => p({ across: v })} />
              <label className="mt-chip tint" style={{ background: m.color }} title="Tint — white shows the image as it is"><input type="color" value={m.color} onChange={e => p({ color: e.target.value })} /></label>
            </div>
          </>
        )}
        {err && <div style={{ font: `500 11px ${UI_FONT}`, color: '#dc2626' }}>{err}</div>}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { void load(e.target.files?.[0]); e.target.value = ''; }} />
      </div>

      <div className="mt-blk">
        <div className="mt-cap">Grain direction</div>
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
        <div className="dp-seg">
          {FINISHES.map(f => <button key={f.key} className={fin === f.key ? 'on' : ''} onClick={() => p({ finish: f.v })}>{f.label}</button>)}
        </div>
        <div className="mt-pair" style={{ alignItems: 'center' }}>
          <label className="mt-num" style={{ flex: '0 0 auto', gap: 8, cursor: 'pointer' }} title="Metallic surface (reflects like metal in Realtime render)">
            <label style={{ cursor: 'pointer' }}>Metal</label>
            <button className={`dp-switch${m.metal ? ' on' : ''}`} onClick={() => p({ metal: !m.metal })} aria-pressed={m.metal} />
          </label>
          <Num label="Opacity" value={Math.round(m.opacity * 100)} unit="%" min={5} max={100} title="100 % = solid · lower = see-through (glass)" onCommit={v => p({ opacity: v / 100 })} />
        </div>
      </div>

      <div className="mt-foot">
        <span>{used ? `On ${used} object${used === 1 ? '' : 's'}` : 'Not used yet'}</span>
        <button className="mt-fb" onClick={() => duplicateMat(m.id)} title="Duplicate"><Copy size={12} strokeWidth={2} />Copy</button>
        <button className="mt-fb del" onClick={() => deleteMat(m.id)} title={used ? `Delete — ${used} object${used === 1 ? '' : 's'} go back to plain` : 'Delete'}><Trash2 size={12} strokeWidth={2} /></button>
      </div>
    </div>
  );
}

// ═════════════════════════════════════════ KATEGORİ ═════════════════════════════════════════
function CategoryBlock({ c, mats, open, cats, selId, brush, forceOpen, renaming, setRenaming }: {
  c: MatCategory; mats: YMat[]; open: boolean; cats: MatCategory[]; selId: string | null; brush: string | null; forceOpen: boolean;
  renaming: boolean; setRenaming: (b: boolean) => void;
}) {
  const shown = open || forceOpen;
  const [name, setName] = useState(c.name);
  useEffect(() => setName(c.name), [c.name, renaming]);
  const assign = useMats(s => s.assign);
  const usedOf = useMemo(() => { const u: Record<string, number> = {}; for (const v of Object.values(assign)) u[v] = (u[v] ?? 0) + 1; return u; }, [assign]);
  // Ayar kartı seçili malzemenin SATIRININ altında açılır (3 sütun): kart, satırdaki son karodan sonra araya girer.
  const selIdx = mats.findIndex(m => m.id === selId), cells: React.ReactNode[] = [];
  const tiles = mats.map((m, i) => (
    <button key={m.id} className={`mt-tile${m.id === selId ? ' sel' : ''}${m.id === brush ? ' brush' : ''}`} style={{ animationDelay: `${Math.min(i, 11) * 28}ms` }}
      onClick={() => selectMat(m.id === selId ? null : m.id)} data-mat={m.id} title={`${m.name} · ${m.type}`}>
      <div className="mt-th">
        <Thumb m={m} />
        {m.surface === 'image' && m.grain === 'matters' && (
          <span className="mt-bdg g" title="Grain matters"><svg width="11" height="7" viewBox="0 0 11 7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M1 3.5h8.5M7 1l2.5 2.5L7 6" /></svg></span>
        )}
        {usedOf[m.id] ? <span className="mt-bdg u" title={`On ${usedOf[m.id]} object${usedOf[m.id] === 1 ? '' : 's'}`}>{usedOf[m.id]}</span> : null}
      </div>
      <span className="mt-nm">{m.name}</span>
    </button>
  ));
  const newTile = (
    <button key="__new" className="mt-tile mt-new" style={{ animationDelay: `${Math.min(mats.length, 11) * 28}ms` }} onClick={() => addMat(c.id)} title={`New material in ${c.name}`}>
      <div className="mt-th"><Plus size={18} strokeWidth={2} /></div><span className="mt-nm">New</span>
    </button>
  );
  const all = [...tiles, newTile], rowEnd = selIdx >= 0 ? Math.min(all.length - 1, Math.floor(selIdx / 3) * 3 + 2) : -1;
  all.forEach((t, i) => { cells.push(t); if (i === rowEnd) cells.push(<div key="__card" style={{ gridColumn: '1 / -1', margin: '0 -12px' }}><MatCard m={mats[selIdx]} col={selIdx % 3} cats={cats} /></div>); });
  return (
    <div className={`mt-cat${shown ? ' open' : ''}`} data-mat-cat={c.id}>
      <div className="mt-ch" onClick={() => !renaming && setOpenCat(open ? null : c.id)} onDoubleClick={() => setRenaming(true)}>
        <Chev />
        {renaming ? (
          <input autoFocus value={name} onChange={e => setName(e.target.value)} onClick={e => e.stopPropagation()}
            onBlur={() => { renameCategory(c.id, name); setRenaming(false); }}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setRenaming(false); } }} />
        ) : <span className="mt-cn">{c.name}</span>}
        {!renaming && <span className="mt-cc">{mats.length}</span>}
        {!shown && !renaming && <span className="mt-minis">{mats.slice(0, 4).map(m => <Mini key={m.id} m={m} />)}</span>}
        {shown && !renaming && <>
          <span style={{ flex: 1 }} />
          <button className="mt-hb" onClick={e => { e.stopPropagation(); setRenaming(true); }} title="Rename"><Pencil size={12} strokeWidth={2} /></button>
          {cats.length > 1 && <button className="mt-hb del" onClick={e => { e.stopPropagation(); deleteCategory(c.id); }}
            title={mats.length ? `Delete the heading — its ${mats.length} material${mats.length === 1 ? '' : 's'} move to ${cats.find(x => x.id !== c.id)?.name}` : 'Delete the heading'}><Trash2 size={12} strokeWidth={2} /></button>}
        </>}
      </div>
      {shown && <div className="mt-grid">{cells}</div>}
    </div>
  );
}

// ═════════════════════════════════════════ PANEL ═════════════════════════════════════════
export const MaterialsPanel: React.FC = () => {
  const open = useDraft(s => s.matOpen), drawer = useAppStore(s => !!s.drawerEdit), chromeBottom = useChrome().bottom;
  const loaded = useMats(s => s.loaded), cats = useMats(s => s.cats), mats = useMats(s => s.mats), openCat = useMats(s => s.openCat);
  const selId = useMats(s => s.selId), brush = useMats(s => s.brush), tool = useMats(s => s.tool);
  const [q, setQ] = useState(''), [renaming, setRenaming] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null), was = useRef(open);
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
  if (drawer) return null;

  const byCat = (id: string) => mats.filter(m => m.cat === id);
  const ql = q.trim().toLowerCase();
  const match = (m: YMat) => !ql || m.name.toLowerCase().includes(ql) || m.type.toLowerCase().includes(ql) || (cats.find(c => c.id === m.cat)?.name.toLowerCase().includes(ql) ?? false);
  const sorted = [...cats].sort((a, b) => a.order - b.order);
  const bm = brush ? mats.find(m => m.id === brush) ?? null : null, bc = bm ? cats.find(c => c.id === bm.cat) : null;

  return (
    <div ref={rootRef} className="dp-root" data-materials-panel="" style={{
      position: 'absolute', top: 0, left: 0, bottom: chromeBottom, width: MAT_W, zIndex: open ? 37 : 34, pointerEvents: 'none',
      transform: open ? 'translateX(0)' : `translateX(-${MAT_W}px)`, transition: `transform ${PANEL_SLIDE}`,
    }}>
      <style>{PANEL_CSS}{CSS}</style>
      <div style={{
        display: 'flex', flexDirection: 'column', height: '100%', background: P.bg, borderRight: `1px solid ${P.border}`, pointerEvents: 'auto',
        boxShadow: open ? '4px 0 18px -8px rgba(40,30,20,0.12),1px 0 2px rgba(40,30,20,0.06)' : 'none', visibility: open ? 'visible' : 'hidden',
        transition: open ? undefined : 'visibility 0s linear 0.72s',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 40, padding: '0 6px 0 14px', background: P.head, borderBottom: `1px solid ${P.soft}`, flexShrink: 0 }}>
          <svg width="19" height="19" viewBox="0 0 16 16" fill="none" stroke={P.accent} strokeWidth="1.35" strokeLinecap="round" aria-hidden>
            <circle cx="8" cy="8" r="5.6" /><path d="M3.2 10.6c2.6-1.9 6.9-1.9 9.6 0" /><path d="M5.2 4.4c1.4 1.2 4.2 1.2 5.6 0" />
          </svg>
          <span style={{ fontSize: 12.5, fontWeight: 600, letterSpacing: '0.01em' }}>Materials</span>
          <span style={{ fontSize: 10.5, fontWeight: 500, color: P.mute, background: 'rgba(60,50,40,0.06)', padding: '2px 7px', borderRadius: 99, whiteSpace: 'nowrap' }}>
            {loaded ? `${mats.length}` : '…'}
          </span>
          <button className="dp-x" style={{ marginLeft: 'auto' }} onClick={() => setMatOpen(false)} aria-label="Close" title="Close the panel">
            <X size={17} strokeWidth={1.9} />
          </button>
        </div>

        {/* FIRÇA: seçili malzeme + araçlar */}
        <div className="mt-bar">
          <div className="mt-brush" onClick={() => bm && selectMat(bm.id)} style={{ cursor: bm ? 'pointer' : 'default' }} title={bm ? 'Show its settings' : undefined}>
            {tool === 'erase' ? <span className="mt-sw" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: P.mute, background: '#fff' }}><Eraser size={18} strokeWidth={1.8} /></span>
              : tool === 'pick' ? <span className="mt-sw" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: P.accent, background: '#fff' }}><Pipette size={18} strokeWidth={1.8} /></span>
              : bm ? <Thumb m={bm} cls="mt-sw" /> : <span className="mt-sw" style={{ boxShadow: 'inset 0 0 0 1.5px #ddd6cc', background: 'transparent' }} />}
            <div className="mt-bn">
              <b>{tool === 'erase' ? 'Remove material' : tool === 'pick' ? 'Pick from the scene' : bm ? bm.name : 'No material'}</b>
              <small>{tool === 'erase' ? 'Click to make plain' : tool === 'pick' ? 'Click an object' : bm ? `${bc?.name ?? ''} · ${bm.type}` : 'Choose one below'}</small>
            </div>
          </div>
          <div className="mt-tools">
            <button className={`mt-tool${tool === 'paint' ? ' on' : ''}`} disabled={!bm} onClick={() => setMatTool(tool === 'paint' ? null : 'paint')} aria-pressed={tool === 'paint'}
              title="Paint — click parts, walls or the floor (Shift: whole cabinet)"><Paintbrush size={15} strokeWidth={1.9} /></button>
            <button className={`mt-tool${tool === 'pick' ? ' on' : ''}`} onClick={() => setMatTool(tool === 'pick' ? (bm ? 'paint' : null) : 'pick')} aria-pressed={tool === 'pick'}
              title="Pick — take the material of an object (or Alt + click while painting)"><Pipette size={15} strokeWidth={1.9} /></button>
            <button className={`mt-tool${tool === 'erase' ? ' on' : ''}`} onClick={() => setMatTool(tool === 'erase' ? (bm ? 'paint' : null) : 'erase')} aria-pressed={tool === 'erase'}
              title="Remove — click an object to make it plain again"><Eraser size={15} strokeWidth={1.9} /></button>
          </div>
        </div>

        <label className="mt-search">
          <Search size={13} strokeWidth={2} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" spellCheck={false}
            onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setQ(''); } }} />
          {q && <button className="mt-hb" style={{ width: 18, height: 18 }} onClick={() => setQ('')} aria-label="Clear"><X size={11} strokeWidth={2.4} /></button>}
        </label>

        <div className="dp-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}>
          {!loaded ? <div className="mt-empty">Loading…</div> : (
            <>
              {sorted.map(c => {
                const list = byCat(c.id).filter(match);
                if (ql && !list.length) return null;
                return <CategoryBlock key={c.id} c={c} mats={list} open={openCat === c.id} cats={sorted} selId={selId} brush={brush} forceOpen={!!ql}
                  renaming={renaming === c.id} setRenaming={b => setRenaming(b ? c.id : null)} />;
              })}
              {ql && !mats.some(match) && <div className="mt-empty">Nothing matches “{q}”</div>}
              {!ql && (
                <button className="mt-addcat" onClick={() => { const c = addCategory('New category'); setRenaming(c.id); }}>
                  <Plus size={13} strokeWidth={2.2} />New category
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// ═════════════════════════════════════════ SAHNEDE BOYAMA ═════════════════════════════════════════
/* Tuvalin üstünde (R3F içinde): araç açıkken imlecin altındaki nesne bulunur (önündeki katı engeller), fırçanın malzemesiyle önizlenir;
   tık = uygula (Shift: bütün dolap / bütün duvarlar), Alt + tık ya da Pick = malzemesini al, Remove = düz hâle döndür. Sürükleme (görünüm
   döndürme) tık sayılmaz. Tık yakalama aşamasında yutulur → panel / gövde seçimi, çift tıkla düzenleme tetiklenmez. */
const shownChain = (o: THREE.Object3D | null) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
function solidHit(o: THREE.Object3D): boolean {
  const a = o as THREE.Object3D & { isMesh?: boolean; isLine2?: boolean; isLineSegments2?: boolean; material?: THREE.Material | THREE.Material[] };
  if (!a.isMesh || a.isLine2 || a.isLineSegments2 || !shownChain(o)) return false;
  const m = a.material;
  if (!m) return false;
  const one = Array.isArray(m) ? m[0] : m;
  if (!one || !one.visible || one.colorWrite === false || one.type === 'ShadowMaterial') return false;
  return !(one.transparent && one.opacity < 0.08);
}
export function MaterialPaintLayer(): null {
  const gl = useThree(s => s.gl), camera = useThree(s => s.camera), scene = useThree(s => s.scene);
  const open = useDraft(s => s.matOpen), tool = useMats(s => s.tool), brush = useMats(s => s.brush);
  const live = useRef({ camera, scene }); live.current = { camera, scene };
  useEffect(() => {
    if (!open || !tool) { setPreview(null); return; }
    const el = gl.domElement, rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let raf = 0, last: PointerEvent | null = null, down: { x: number; y: number } | null = null, hover: MatTarget | null = null, shift = false;
    const wallInfo = () => {
      const s = useSpace.getState();
      return { walls: s.walls.map(w => w.id), label: (id: string) => (s.walls.some(w => w.id === id) ? 'Wall' : s.cols.some(c => c.id === id) ? 'Column' : s.beams.some(b => b.id === id) ? 'Beam' : null) };
    };
    const hitAt = (e: { clientX: number; clientY: number }): MatTarget | null => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, live.current.camera);
      for (const h of rc.intersectObjects(live.current.scene.children, true)) {
        if (!solidHit(h.object)) continue;
        return targetOf(h.object, wallInfo);   // ilk görünen katı: hedefse o, değilse (aksesuar, gövde…) önündekini engeller
      }
      return null;
    };
    const status = () => {
      const s = useMats.getState(), m = s.brush ? s.mats.find(x => x.id === s.brush) : null;
      const st: SceneToolStatus = s.tool === 'pick'
        ? { label: 'Pick material', type: null, text: 'Click an object to take its material', note: hover?.label ?? null, keys: [{ k: 'Esc', t: 'stop' }] }
        : s.tool === 'erase'
        ? { label: 'Remove material', type: null, text: 'Click an object to make it plain again', note: hover?.label ?? null, keys: [{ k: 'Shift', t: 'whole cabinet' }, { k: 'Esc', t: 'stop' }] }
        : { label: m?.name ?? 'Material', type: null, text: 'Click a part, wall or the floor to apply', note: hover?.label ?? null,
          keys: [{ k: 'Click', t: 'apply' }, { k: 'Shift', t: 'whole cabinet' }, { k: 'Alt', t: 'pick' }, { k: 'Esc', t: 'stop' }] };
      useAppStore.getState().setSceneExStatus(st);
    };
    const refresh = () => {
      const s = useMats.getState(), t = hover;
      el.style.cursor = t ? (s.tool === 'pick' ? 'copy' : 'pointer') : '';
      if (!t || s.tool === 'pick') setPreview(null);
      else setPreview({ keys: shift ? t.group : [t.key], id: s.tool === 'erase' ? null : s.brush });
      status();
    };
    const move = (e: PointerEvent) => {
      if (e.target !== el) { if (hover) { hover = null; refresh(); } return; }
      last = e; shift = e.shiftKey;
      if (e.buttons) return;   // görünüm döndürülürken arama yok
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0; if (!last) return;
        const t = hitAt(last);
        if (t?.key !== hover?.key || last.shiftKey !== shift) { hover = t; shift = last.shiftKey; refresh(); }
        else if (t && !hover) { hover = t; refresh(); }
      });
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Shift' && hover) { shift = e.type === 'keydown'; refresh(); } };
    const pdown = (e: PointerEvent) => { down = e.target === el && e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
    const click = (e: MouseEvent) => {
      if (e.target !== el || !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const t = hitAt(e); if (!t) return;
      e.stopPropagation(); e.preventDefault();
      const s = useMats.getState();
      if (e.altKey || s.tool === 'pick') { const id = s.assign[t.key]; if (id) selectMat(id); return; }
      const keys = e.shiftKey ? t.group : [t.key];
      assignMat(keys, s.tool === 'erase' ? null : s.brush);
    };
    const eat = (e: MouseEvent) => { if (e.target === el && hitAt(e)) { e.stopPropagation(); e.preventDefault(); } };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerdown', pdown, true);
    window.addEventListener('click', click, true);
    window.addEventListener('dblclick', eat, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('keyup', key, true);
    status();
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerdown', pdown, true);
      window.removeEventListener('click', click, true);
      window.removeEventListener('dblclick', eat, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('keyup', key, true);
      cancelAnimationFrame(raf);
      el.style.cursor = '';
      setPreview(null);
      useAppStore.getState().setSceneExStatus(null);
    };
  }, [open, tool, brush, gl]);
  return null;
}
