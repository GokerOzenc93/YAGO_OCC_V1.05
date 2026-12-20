/* ═══════════════════════════════════════════════════════════════════════════════════════
   MODÜL KATALOĞU — sol yuvadaki panel (Edit · Space · Sketch · Materials'ın yanında) + sahnedeki yerleştirme katmanı.
   Veri, bulut kaydı, önizleme çizimi ve yapışma hesabı: CatalogService.ts.
   ───────────────────────────────────────────────────────────────────────────────────────
   PANEL   Malzeme yöneticisinin düzeni ve görünümü (aynı stil sınıfları): üst başlıklar (grup) → başlıklar → satırda İKİ modül kutucuğu.
           Üstteki kart: sahnede seçili modül → yerleşim tipi (alt / üst dolap) + "Save to catalog". Kutucuğa tek tık = ayar kartı
           (büyük önizleme, ad, başlık, yerleşim tipi, Update / Delete); ÇİFT TIK = yerleştir.
   SAHNE   Çift tıklanan modülün silüeti (kayıttaki parça kutuları) imlece gelir; sol tık yerleştirir. İmleç duvarın üstünde ya da modülün
           arkası duvara yakınsa silüet duvara yapışıp duvar boyunca gezer, açılınca kopar; aynı yükseklikteki bir modülün yanına gelince
           yan yüzüne (serbestken arkaları da hizalanarak) yapışır. R = 90° döndür · Shift + tık = art arda yerleştir · Esc = vazgeç.
   ═══════════════════════════════════════════════════════════════════════════════════════ */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { AlertCircle, Check, ChevronRight, Loader2, MousePointerClick, PackagePlus, Pencil, Plus, RefreshCw, RotateCw, Search, Trash2, X } from 'lucide-react';
import { CAT_W, PANEL_SLIDE, type SceneToolStatus, type Shape, playPanelEntrance, shapeById, useAppStore, useChrome } from './store';
import { setCatOpen, useDraft } from './Draft';
import { P, PANEL_CSS } from './DraftView';
import { MONO_FONT, UI_FONT } from './Ui';
import { MAT_CSS, useReveal } from './Materials';
import { wallSnapFaces } from './Space';
import {
  type CatCategory, type CatGroup, type CatModule, type ModBox, type Placement, type Pose, PLACEMENTS,
  addCategory, addGroup, cancelPlacing, catOf, catScene, deleteCategory, deleteGroup, deleteModule, insertModule, loadCatalog, moduleLocked, moveCategory, patchModule,
  placementOf, previewUrl, renameCategory, renameGroup, rotatePlacing, saveModule, sceneModBoxes, selectModule, setBodyPlacement, setOpenCat, setWallBase, solvePose,
  sortedCats, sortedGroups, startPlacing, treeLocked, useCatalog,
} from './CatalogService';
import { errText, isAdmin } from '../Cloud';

const EASE = 'cubic-bezier(.22,1,.36,1)';
const CSS = `
.ct-stage img{position:absolute;inset:0;width:100%;height:100%;display:block;object-fit:cover;transition:transform .6s ${EASE}}
.mt-tile:hover .ct-stage img{transform:scale(1.05)}
.ct-stage svg{position:absolute;inset:12%;width:76%;height:76%}
.ct-ld{position:absolute;inset:0;background:linear-gradient(100deg,#e9e4dc 20%,#f4f1eb 50%,#e9e4dc 80%);background-size:220% 100%;animation:mtShim 1.2s linear infinite}
.ct-tile[draggable=true]{-webkit-user-drag:element}
.ct-tile.dragging{opacity:.45}
.ct-seg{position:relative;display:grid;grid-template-columns:1fr 1fr;padding:3px;border-radius:10px;background:#f4f1ec}
.ct-seg .pill{position:absolute;top:3px;bottom:3px;left:3px;width:calc((100% - 6px) / 2);border-radius:8px;background:#fff;
  box-shadow:0 1px 2px rgba(40,30,20,.12),0 0 0 1px rgba(60,50,40,.05);transition:transform .38s ${EASE}}
.ct-seg button{position:relative;z-index:1;height:30px;display:flex;align-items:center;justify-content:center;gap:6px;border:none;background:transparent;cursor:pointer;outline:none;
  font:600 11px ${UI_FONT};color:var(--mute);white-space:nowrap;transition:color .2s}
.ct-seg button svg{flex-shrink:0;opacity:.7}
.ct-seg button.on{color:var(--ink)}
.ct-seg button.on svg{opacity:1;color:var(--acc)}
.ct-seg button:disabled{cursor:default}
.ct-seg.off{opacity:.55}
.ct-ico{width:42px;height:42px;flex-shrink:0;border-radius:12px;display:flex;align-items:center;justify-content:center;background:#faf7f3;box-shadow:inset 0 0 0 1px var(--line);color:var(--mute)}
.ct-ico.on{background:#fff4ec;box-shadow:inset 0 0 0 1px rgba(234,88,12,.28);color:var(--acc)}
.ct-ico.spin svg{animation:phSpin .8s linear infinite}
.ct-go{height:30px;padding:0 12px;display:flex;align-items:center;gap:6px;border:none;border-radius:9px;background:var(--ink);color:#fff;font:650 11.5px ${UI_FONT};cursor:pointer;outline:none;
  white-space:nowrap;transition:background .15s,transform .2s ${EASE},opacity .15s}
.ct-go:hover:not(:disabled){background:#000;transform:translateY(-1px)}
.ct-go:disabled{opacity:.35;cursor:not-allowed}
.ct-go.acc{background:var(--acc)}
.ct-go.acc:hover:not(:disabled){background:#c2410c}
.ct-form{display:flex;flex-direction:column;gap:6px;animation:mtDrop .28s ${EASE}}
.ct-row{display:flex;align-items:center;gap:6px}
.ct-row > .ct-lab{width:58px;flex-shrink:0;font:600 9.5px ${UI_FONT};letter-spacing:.08em;text-transform:uppercase;color:var(--faint)}
.ct-row .mt-sel{height:30px;border-radius:8px;font-size:11.5px}
.ct-hint{font:500 10.5px ${UI_FONT};color:var(--faint);line-height:1.45}
.ct-hint kbd{font:600 9.5px ${MONO_FONT};color:var(--body);background:#f4f1ec;border-radius:4px;padding:1px 5px;margin:0 1px;box-shadow:inset 0 0 0 1px #e6e0d6}
.ct-big{position:relative;aspect-ratio:1;border-radius:10px;overflow:hidden;background:#efebe4;box-shadow:inset 0 0 0 1px rgba(60,50,40,.08)}
.ct-big img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.ct-big svg{position:absolute;inset:10%;width:80%;height:80%}
.ct-big .dim{position:absolute;left:8px;bottom:8px;height:20px;padding:0 8px;border-radius:99px;display:flex;align-items:center;background:rgba(255,255,255,.92);box-shadow:0 0 0 1px rgba(60,50,40,.08);
  font:600 10px ${MONO_FONT};color:var(--body)}
.ct-err{margin:0 12px 10px;padding:8px 10px;border-radius:10px;background:#fef2f2;box-shadow:0 0 0 1px #fecaca;font:500 11px ${UI_FONT};color:#b91c1c;display:flex;gap:7px;align-items:flex-start;line-height:1.4}
.ct-err svg{flex-shrink:0;margin-top:1px}
.ct-err button{margin-left:auto;border:none;background:transparent;color:#b91c1c;cursor:pointer;padding:0;display:flex}
.ct-drop .mt-ch{background:#fff4ec;box-shadow:inset 0 0 0 1.5px rgba(234,88,12,.45)}
.ct-spin{animation:phSpin .8s linear infinite}
`;
const fmt = (n: number) => String(Math.round(n * 10) / 10);
const sizeTxt = (m: CatModule) => (m.size.some(v => v > 0) ? m.size.map(fmt).join(' × ') : [m.box[3] - m.box[0], m.box[4] - m.box[1], m.box[5] - m.box[2]].map(fmt).join(' × '));
const Chev = ({ s = 12, cls }: { s?: number; cls?: string }) => <ChevronRight size={s} strokeWidth={2.2} className={cls} />;
const PlaceIcon = ({ k }: { k: Placement }) => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {k === 'base' ? <><path d="M1.5 14.5h13" /><path d="M4 14.5V7.5h8v7" /><path d="M8 7.5v7" /></> : <><path d="M13.5 1.5v13" /><path d="M13.5 3h-8v6h8" /><path d="M5.5 6h8" /><path d="M1.5 14.5h13" opacity=".45" /></>}
  </svg>
);

// ═════════════════════════════════════════ PARÇALAR ═════════════════════════════════════════
/** Önden görünüş (silüet): önizlemesi olmayan kayıtta kutucuğu boş bırakmaz. */
function Silhouette({ m }: { m: CatModule }) {
  const [x0, y0, , x1, y1] = m.box, w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), sw = Math.max(w, h) / 90;
  const parts = (m.parts.length ? m.parts : [m.box]).slice(0, 60);
  return (
    <svg viewBox={`${x0 - sw} ${-y1 - sw} ${w + 2 * sw} ${h + 2 * sw}`} preserveAspectRatio="xMidYMid meet" aria-hidden>
      {[...parts].sort((a, b) => a[5] - b[5]).map((p, i) => <rect key={i} x={p[0]} y={-p[4]} width={Math.max(sw, p[3] - p[0])} height={Math.max(sw, p[4] - p[1])} fill="#fbfaf7" stroke="#a39b91" strokeWidth={sw} />)}
    </svg>
  );
}
/** Modülün stüdyo önizlemesi (buluttan; inene kadar ışıltı, yoksa silüet). */
function ModImg({ m }: { m: CatModule }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setUrl(undefined);
    void previewUrl(m).then(u => { if (live) setUrl(u); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, m.preview, m.pv]);
  if (url === undefined) return <span className="ct-ld" />;
  return url ? <img src={url} alt="" draggable={false} /> : <Silhouette m={m} />;
}
/** İki seçenekli yerleşim tipi düğmesi (alt / üst dolap). */
function PlacementSeg({ value, onChange, disabled, id }: { value: Placement; onChange: (p: Placement) => void; disabled?: boolean; id: string }) {
  return (
    <div className={`ct-seg${disabled ? ' off' : ''}`} role="radiogroup" aria-label="Placement type" data-cat-placement={id}>
      <span className="pill" style={{ transform: `translateX(${value === 'wall' ? 100 : 0}%)` }} />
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
    <div className="mt-selw" title="Heading the module is listed under">
      <select className="mt-sel" value={value} disabled={disabled} onChange={e => onChange(e.target.value)} data-cat-select="">
        {sortedGroups(groups).map(g => {
          const list = sortedCats(cats).filter(c => c.group === g.id);
          return list.length ? <optgroup key={g.id} label={g.name}>{list.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup> : null;
        })}
      </select>
      <Chev s={11} />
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

// ═════════════════════════════════════════ ÜST KART (seçili modül · kaydet · yerleştirme) ═════════════════════════════════════════
type SaveForm = { name: string; cat: string };
function TopCard({ form, setForm }: { form: SaveForm | null; setForm: (f: SaveForm | null) => void }) {
  const body = useSelectedModule(), placing = useCatalog(s => s.placing), busy = useCatalog(s => s.busy), wallBase = useCatalog(s => s.wallBase);
  const groups = useCatalog(s => s.groups), cats = useCatalog(s => s.cats), openCat = useCatalog(s => s.openCat), loaded = useCatalog(s => s.loaded);
  const [wb, setWb] = useState<string | null>(null);
  useEffect(() => { if (!body && form) setForm(null); }, [body, form, setForm]);
  if (placing) {
    const m = placing.item, wall = m.placement === 'wall';
    const commitWb = () => { if (wb != null) { const v = Number(wb.replace(',', '.')); if (Number.isFinite(v)) setWallBase(v); setWb(null); } };
    return (
      <div className="mt-brush" data-cat-top="placing">
        <div className="mt-cur">
          <div className={`ct-ico on${placing.busy ? ' spin' : ''}`}>{placing.busy ? <Loader2 size={18} strokeWidth={2} /> : <MousePointerClick size={18} strokeWidth={1.8} />}</div>
          <div className="t">
            <b>{placing.busy ? 'Placing…' : m.name}</b>
            <small>{placing.busy ? 'Building the module' : placing.snap === 'both' ? 'On the wall, next to a module' : placing.snap === 'wall' ? 'Snapped to the wall' : placing.snap === 'module' ? 'Snapped to a module'
              : 'Click in the scene to place it'}</small>
          </div>
          <button className="mt-fb" onClick={cancelPlacing} title="Stop placing (Esc)" data-cat-cancel=""><X size={13} strokeWidth={2.2} />Cancel</button>
        </div>
        <div className="ct-row">
          {wall && (
            <div className="mt-num" title="Height of the bottom of wall cabinets above the floor">
              <label>From floor</label>
              <input value={wb ?? String(wallBase)} inputMode="decimal" spellCheck={false} data-cat-wallbase="" onChange={e => setWb(e.target.value)} onFocus={e => e.target.select()} onBlur={commitWb}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setWb(null); } }} />
              <span>mm</span>
            </div>
          )}
          <button className="mt-fb" onClick={rotatePlacing} disabled={placing.busy} title="Turn the module 90° — when it is not on a wall (R)" style={wall ? undefined : { flex: 1, justifyContent: 'center' }}>
            <RotateCw size={12} strokeWidth={2.2} />Rotate 90°</button>
        </div>
        <div className="ct-hint"><kbd>Click</kbd> place · <kbd>Shift</kbd>+<kbd>Click</kbd> place more · <kbd>R</kbd> rotate · <kbd>Esc</kbd> cancel</div>
      </div>
    );
  }
  if (!body) {
    return (
      <div className="mt-brush" data-cat-top="idle">
        <div className="mt-cur">
          <div className="ct-ico"><PackagePlus size={18} strokeWidth={1.7} /></div>
          <div className="t"><b>No module selected</b><small>Click a module in the scene to save it</small></div>
        </div>
        <div className="ct-hint">Double-click a module below, then click in the scene to place it.</div>
      </div>
    );
  }
  const bp = body.parameters ?? {}, pl = placementOf(body), dims = [bp.width, bp.height, bp.depth].map(v => fmt(Number(v) || 0)).join(' × ');
  const open = () => {
    const first = sortedCats(cats)[0]?.id ?? '', cat = cats.some(c => c.id === openCat) ? openCat! : first;
    setForm({ name: `${pl === 'wall' ? 'Wall' : 'Base'} cabinet ${fmt(Number(bp.width) || 0)}`, cat });
  };
  const save = async () => {
    if (!form || busy) return;
    if (await saveModule(body.id, { name: form.name, cat: form.cat })) setForm(null);
  };
  return (
    <div className="mt-brush" data-cat-top="selected">
      <div className="mt-cur">
        <div className={`ct-ico on${busy ? ' spin' : ''}`}>{busy ? <Loader2 size={18} strokeWidth={2} /> : <PackagePlus size={18} strokeWidth={1.7} />}</div>
        <div className="t"><b>{busy ?? 'Selected module'}</b><small>{dims} mm</small></div>
        {!form && <button className="ct-go" onClick={open} disabled={!loaded || !cats.length || !!busy} title="Save this module — with all its panels, doors, drawers and materials — to the catalog" data-cat-save="">
          <Plus size={13} strokeWidth={2.4} />Save</button>}
      </div>
      <PlacementSeg id="selected" value={pl} disabled={!!busy} onChange={p => setBodyPlacement(body.id, p)} />
      {form && (
        <div className="ct-form">
          <div className="ct-row"><span className="ct-lab">Name</span>
            <input className="mt-in" autoFocus value={form.name} maxLength={60} spellCheck={false} disabled={!!busy} data-cat-name="" onFocus={e => e.target.select()}
              onChange={e => setForm({ ...form, name: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') void save(); if (e.key === 'Escape') { e.stopPropagation(); setForm(null); } }} /></div>
          <div className="ct-row"><span className="ct-lab">Heading</span><CatSelect value={form.cat} groups={groups} cats={cats} disabled={!!busy} onChange={cat => setForm({ ...form, cat })} /></div>
          <div className="ct-row" style={{ justifyContent: 'flex-end', paddingTop: 2 }}>
            <button className="mt-fb" onClick={() => setForm(null)} disabled={!!busy}>Cancel</button>
            <button className="ct-go acc" onClick={() => void save()} disabled={!!busy || !form.name.trim() || !form.cat} data-cat-save-ok="">
              {busy ? <Loader2 size={13} strokeWidth={2.4} className="ct-spin" /> : <Check size={13} strokeWidth={2.6} />}{busy ? 'Saving…' : 'Save to catalog'}</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ═════════════════════════════════════════ MODÜL KARTI (seçili kutucuğun altında) ═════════════════════════════════════════
function ModCard({ m, x }: { m: CatModule; x: string }) {
  const groups = useCatalog(s => s.groups), cats = useCatalog(s => s.cats), busy = useCatalog(s => s.busy), body = useSelectedModule();
  const locked = moduleLocked(m), [name, setName] = useState(m.name), [sure, setSure] = useState(false);
  useEffect(() => setName(m.name), [m.name, m.id]);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 3200); return () => clearTimeout(t); }, [sure]);
  return (
    <div className="mt-card" style={{ ['--x' as string]: x }} data-cat-card={m.id} onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
      <div className="ct-big"><ModImg m={m} /><span className="dim">{sizeTxt(m)} mm</span></div>
      <input className="mt-in" value={name} maxLength={60} spellCheck={false} disabled={locked} onChange={e => setName(e.target.value)} title="Name"
        onBlur={() => { if (name.trim() && name.trim() !== m.name) void patchModule(m.id, { name }); else setName(m.name); }}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setName(m.name); } }} />
      <div className="ct-row"><span className="ct-lab">Heading</span><CatSelect value={catOf(m, cats)} groups={groups} cats={cats} disabled={locked} onChange={cat => void patchModule(m.id, { cat })} /></div>
      <PlacementSeg id={m.id} value={m.placement} disabled={locked} onChange={placement => void patchModule(m.id, { placement })} />
      <div className="mt-foot">
        <span>{locked ? 'Yago catalog' : m.scope === 'default' ? 'Shared with every company' : ''}</span>
        {!locked && <button className="mt-fb" disabled={!body || !!busy} onClick={() => body && void saveModule(body.id, { name: m.name, cat: catOf(m, cats), replace: m.id })}
          title={body ? 'Replace this entry with the module selected in the scene (new preview)' : 'Select a module in the scene to replace this entry with it'} style={!body ? { opacity: 0.45, cursor: 'not-allowed' } : undefined} data-cat-update={m.id}>
          <RefreshCw size={12} strokeWidth={2.2} />Update</button>}
        {!locked && <button className="mt-fb del" onClick={() => (sure ? void deleteModule(m.id) : setSure(true))} title="Delete from the catalog" data-cat-delete={m.id}
          style={sure ? { color: '#dc2626', background: '#fef2f2', boxShadow: '0 0 0 1px #fecaca' } : undefined}><Trash2 size={12} strokeWidth={2.2} />{sure ? 'Sure?' : 'Delete'}</button>}
        <button className="ct-go acc" style={{ height: 28 }} onClick={() => startPlacing(m.id)} title="Place it in the scene (or double-click the module)" data-cat-place={m.id}><MousePointerClick size={13} strokeWidth={2.2} />Place</button>
      </div>
    </div>
  );
}

// ═════════════════════════════════════════ BAŞLIK (kategori) + ÜST BAŞLIK (grup) ═════════════════════════════════════════
type Dnd = { over: string | null; setOver: (k: string | null) => void };
let dragCat: string | null = null, dragMod: string | null = null;
function CategoryBlock({ c, gid, mods, open, forceOpen, selId, renaming, setRenaming, dnd, canSave, onSaveHere }: {
  c: CatCategory; gid: string; mods: CatModule[]; open: boolean; forceOpen: boolean; selId: string | null; renaming: boolean; setRenaming: (b: boolean) => void; dnd: Dnd;
  canSave: boolean; onSaveHere: () => void;
}) {
  const shown = open || forceOpen, locked = treeLocked(c.id), admin = isAdmin();
  const [name, setName] = useState(c.name);
  useEffect(() => setName(c.name), [c.name, renaming]);
  // Tek tık = ayar kartı; çift tık = yerleştir. Tek tık kısa bir gecikmeyle uygulanır: çift tıkta kart açılıp kapanmasın.
  const clickT = useRef<ReturnType<typeof setTimeout> | 0>(0);
  useEffect(() => () => { if (clickT.current) clearTimeout(clickT.current); }, []);
  const click = (id: string) => { if (clickT.current) clearTimeout(clickT.current); clickT.current = setTimeout(() => { clickT.current = 0; selectModule(useCatalog.getState().selId === id ? null : id); }, 210); };
  const dbl = (id: string) => { if (clickT.current) { clearTimeout(clickT.current); clickT.current = 0; } startPlacing(id); };
  const selIdx = mods.findIndex(m => m.id === selId);
  const tiles: React.ReactNode[] = mods.map((m, i) => (
    <div key={m.id} role="button" tabIndex={0} className={`mt-tile ct-tile${m.id === selId ? ' sel' : ''}`} style={{ ['--d' as string]: `${(i % 2) * 40 + Math.min(i >> 1, 3) * 30}ms` }} data-mod={m.id}
      draggable={!moduleLocked(m)} onDragStart={e => { dragMod = m.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', m.name); e.currentTarget.classList.add('dragging'); }}
      onDragEnd={e => { dragMod = null; e.currentTarget.classList.remove('dragging'); dnd.setOver(null); }}
      onClick={() => click(m.id)} onDoubleClick={() => dbl(m.id)}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); dbl(m.id); } else if (e.key === ' ') { e.preventDefault(); selectModule(m.id === selId ? null : m.id); } }}
      title={`${m.name} · ${sizeTxt(m)} mm — double-click to place it`}>
      <div className="mt-stage ct-stage">
        <ModImg m={m} />
        {m.scope === 'default' && !admin && <span className="mt-bdg g" title="From the Yago catalog">Yago</span>}
        <span className="mt-bdg r" title={PLACEMENTS.find(p => p.k === m.placement)?.title}>{m.placement === 'wall' ? 'Wall' : 'Base'}</span>
        <button className="mt-edit" onClick={e => { e.stopPropagation(); dbl(m.id); }} onDoubleClick={e => e.stopPropagation()} title="Place it in the scene" data-mod-place={m.id}>
          <MousePointerClick size={11} strokeWidth={2.2} />Place</button>
      </div>
      <div className="tx"><b>{m.name}</b><small>{sizeTxt(m)}</small></div>
    </div>
  ));
  tiles.push(
    <button key="__new" className="mt-tile mt-new" onClick={onSaveHere} disabled={!canSave} style={canSave ? undefined : { cursor: 'default' }}
      title={canSave ? `Save the selected module in ${c.name}` : 'Select a module in the scene, then save it here'} data-cat-new={c.id}>
      <div className="mt-stage" style={canSave ? undefined : { opacity: 0.6 }}><Plus size={20} strokeWidth={1.8} />{canSave ? 'Save here' : 'Select a module'}</div>
    </button>,
  );
  if (selIdx >= 0) tiles.splice(Math.min(tiles.length, selIdx - (selIdx % 2) + 2), 0, <ModCard key="__card" m={mods[selIdx]} x={selIdx % 2 ? '75%' : '25%'} />);
  const drag = renaming ? {} : {
    draggable: true,
    onDragStart: (e: React.DragEvent<HTMLDivElement>) => { dragCat = c.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.name); e.currentTarget.classList.add('dragging'); },
    onDragEnd: (e: React.DragEvent<HTMLDivElement>) => { dragCat = null; e.currentTarget.classList.remove('dragging'); dnd.setOver(null); },
  };
  const key = `c:${c.id}`, modOver = dnd.over === `m:${c.id}`;
  return (
    <div className={`mt-cat${shown ? ' open' : ''}${dnd.over === key ? ' drop' : ''}${modOver ? ' ct-drop' : ''}`} data-cat={c.id}
      onDragOver={e => {
        if (dragMod) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (!modOver) dnd.setOver(`m:${c.id}`); return; }
        if (!dragCat || dragCat === c.id) return;
        e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dnd.over !== key) dnd.setOver(key);
      }}
      onDrop={e => {
        e.preventDefault(); dnd.setOver(null);
        if (dragMod) { const id = dragMod; dragMod = null; const m = useCatalog.getState().items.find(x => x.id === id); if (m && catOf(m) !== c.id) void patchModule(id, { cat: c.id }); return; }
        const id = dragCat; if (id && id !== c.id) moveCategory(id, gid, c.id);
      }}>
      <div className="mt-ch" {...drag} onClick={() => !renaming && setOpenCat(open ? null : c.id)} onDoubleClick={() => setRenaming(true)}>
        {renaming ? (
          <input autoFocus value={name} onChange={e => setName(e.target.value)} onClick={e => e.stopPropagation()} onFocus={e => e.target.select()}
            onBlur={() => { renameCategory(c.id, name); setRenaming(false); }}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setRenaming(false); } }} />
        ) : <><span className="mt-cn">{c.name}</span><span className="mt-cc">{mods.length}</span></>}
        {!renaming && shown && <>
          <span style={{ flex: 1 }} />
          <button className="mt-hb" onClick={e => { e.stopPropagation(); setRenaming(true); }} title="Rename"><Pencil size={12} strokeWidth={2} /></button>
          {!locked && !mods.length && <button className="mt-hb del" onClick={e => { e.stopPropagation(); deleteCategory(c.id); }} title="Delete the heading"><Trash2 size={12} strokeWidth={2} /></button>}
        </>}
        {!renaming && !shown && <span style={{ flex: 1 }} />}
        <Chev s={13} cls="mt-chev" />
      </div>
      {shown && <div className="mt-grid">{tiles}</div>}
    </div>
  );
}
function GroupBlock({ g, count, open, onToggle, onAdd, canDelete, renaming, setRenaming, dnd, children }: {
  g: CatGroup; count: number; open: boolean; onToggle: () => void; onAdd: () => void; canDelete: boolean; renaming: boolean; setRenaming: (b: boolean) => void; dnd: Dnd; children: React.ReactNode;
}) {
  const [name, setName] = useState(g.name);
  useEffect(() => setName(g.name), [g.name, renaming]);
  return (
    <div className={`mt-grp${open ? ' open' : ''}`} data-cat-group={g.id}>
      <div className={`mt-gh${dnd.over === `g:${g.id}` ? ' drop' : ''}`} onClick={() => !renaming && onToggle()} onDoubleClick={() => setRenaming(true)}
        onDragOver={e => { if (!dragCat) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dnd.over !== `g:${g.id}`) dnd.setOver(`g:${g.id}`); }}
        onDrop={e => { const id = dragCat; if (!id) return; e.preventDefault(); dnd.setOver(null); moveCategory(id, g.id); }}>
        <Chev s={12} cls="mt-gchev" />
        {renaming ? (
          <input autoFocus value={name} onChange={e => setName(e.target.value)} onClick={e => e.stopPropagation()} onFocus={e => e.target.select()}
            onBlur={() => { renameGroup(g.id, name); setRenaming(false); }}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setRenaming(false); } }} />
        ) : <><span className="mt-gn">{g.name}</span><span className="mt-gc">{count}</span></>}
        <span style={{ flex: 1 }} />
        {!renaming && <>
          <button className="mt-hb" onClick={e => { e.stopPropagation(); onAdd(); }} title={`New heading in ${g.name}`} data-cat-group-add={g.id}><Plus size={13} strokeWidth={2.2} /></button>
          <button className="mt-hb" onClick={e => { e.stopPropagation(); setRenaming(true); }} title="Rename the group"><Pencil size={12} strokeWidth={2} /></button>
          {canDelete && <button className="mt-hb del" onClick={e => { e.stopPropagation(); deleteGroup(g.id); }} title="Delete the group"><Trash2 size={12} strokeWidth={2} /></button>}
        </>}
      </div>
      {open && <div className="mt-gbody">{children}</div>}
    </div>
  );
}

// ═════════════════════════════════════════ PANEL ═════════════════════════════════════════
const CLOSED_KEY = 'yago.catalog.closedGroups';
const savedClosed = (): string[] => { try { const v = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
export const CatalogDock: React.FC = () => {
  const open = useDraft(s => s.catOpen), drawer = useAppStore(s => !!s.drawerEdit), chromeBottom = useChrome().bottom;
  const loaded = useCatalog(s => s.loaded), loading = useCatalog(s => s.loading), err = useCatalog(s => s.err);
  const groups = useCatalog(s => s.groups), cats = useCatalog(s => s.cats), items = useCatalog(s => s.items), openCat = useCatalog(s => s.openCat), selId = useCatalog(s => s.selId);
  const placing = useCatalog(s => !!s.placing), body = useSelectedModule();
  const [q, setQ] = useState(''), [searching, setSearching] = useState(false), [renaming, setRenaming] = useState<string | null>(null), [renGroup, setRenGroup] = useState<string | null>(null);
  const [closed, setClosedRaw] = useState<string[]>(savedClosed), [over, setOver] = useState<string | null>(null), [form, setForm] = useState<SaveForm | null>(null);
  const setClosed = (v: string[]) => { setClosedRaw(v); try { localStorage.setItem(CLOSED_KEY, JSON.stringify(v)); } catch { /* özel kip */ } };
  const rootRef = useRef<HTMLDivElement>(null), scrollRef = useRef<HTMLDivElement>(null), was = useRef(open);
  useEffect(() => {
    if (open) { void loadCatalog(); if (!was.current) playPanelEntrance(rootRef.current); }
    else if (was.current) { cancelPlacing(); setForm(null); }
    was.current = open;
  }, [open]);
  useEffect(() => { if (drawer && open) setCatOpen(false); }, [drawer, open]);
  // Esc: açık ayar kartını kapatır (yerleştirme sürüyorsa onu sahne katmanı bırakır).
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== 'Escape' || (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA'))) return;
      const s = useCatalog.getState();
      if (!s.placing && s.selId) { selectModule(null); e.stopImmediatePropagation(); e.preventDefault(); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open]);
  const ql = q.trim().toLowerCase();
  useReveal(scrollRef, `${openCat}|${selId}|${ql}|${items.length}|${loaded}|${open}|${closed.join()}|${cats.length}|${items.map(m => m.cat).join()}`);
  if (drawer) return null;

  const sc = sortedCats(cats), sg = sortedGroups(groups), dnd: Dnd = { over, setOver };
  const catName = (id: string) => cats.find(c => c.id === id)?.name ?? '';
  const match = (m: CatModule) => !ql || m.name.toLowerCase().includes(ql) || catName(catOf(m, cats)).toLowerCase().includes(ql) || (m.placement === 'wall' ? 'wall' : 'base').includes(ql);
  const openGroup = (gid: string) => { if (closed.includes(gid)) setClosed(closed.filter(x => x !== gid)); };
  const saveHere = (c: CatCategory) => {
    if (!body) return;
    const bp = body.parameters ?? {};
    setForm({ name: `${placementOf(body) === 'wall' ? 'Wall' : 'Base'} cabinet ${fmt(Number(bp.width) || 0)}`, cat: c.id });
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };
  return (
    <div ref={rootRef} className="dp-root mt" data-catalog-panel="" style={{
      position: 'absolute', top: 0, left: 0, bottom: chromeBottom, width: CAT_W, zIndex: open ? 37 : 34, pointerEvents: 'none',
      transform: open ? 'translateX(0)' : `translateX(-${CAT_W}px)`, transition: `transform ${PANEL_SLIDE}`,
    }}>
      <style>{PANEL_CSS}{MAT_CSS}{CSS}</style>
      <div style={{
        display: 'flex', flexDirection: 'column', height: '100%', background: P.bg, borderRight: `1px solid ${P.border}`, pointerEvents: 'auto',
        boxShadow: open ? '4px 0 18px -8px rgba(40,30,20,0.12),1px 0 2px rgba(40,30,20,0.06)' : 'none', visibility: open ? 'visible' : 'hidden',
        transition: open ? undefined : 'visibility 0s linear 0.72s',
      }}>
        <div className="mt-head">
          <b>Catalog</b><i>{loaded ? items.length : '…'}</i>
          <span style={{ flex: 1 }} />
          <button className={`mt-ib${searching ? ' on' : ''}`} onClick={() => { setSearching(!searching); if (searching) setQ(''); }} title="Search" aria-pressed={searching}><Search size={15} strokeWidth={2} /></button>
          <button className="mt-ib" onClick={() => void loadCatalog(true)} title="Reload from the cloud" disabled={loading}><RefreshCw size={14} strokeWidth={2} className={loading ? 'ct-spin' : undefined} /></button>
          <button className="mt-ib" onClick={() => setCatOpen(false)} aria-label="Close" title="Close the panel"><X size={16} strokeWidth={2} /></button>
        </div>
        {searching && (
          <label className="mt-search">
            <Search size={13} strokeWidth={2} />
            <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Module, heading, base or wall" spellCheck={false}
              onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setQ(''); setSearching(false); } }} />
          </label>
        )}
        <TopCard form={form} setForm={setForm} />
        {err && <div className="ct-err" role="alert"><AlertCircle size={13} strokeWidth={2.2} /><span>{err}</span><button onClick={() => useCatalog.setState({ err: null })} aria-label="Dismiss"><X size={13} strokeWidth={2.2} /></button></div>}

        <div ref={scrollRef} className="mt-scroll dp-scroll" style={placing ? { opacity: 0.55, pointerEvents: 'none', transition: 'opacity .25s' } : { transition: 'opacity .25s' }}
          onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); }}>
          {!loaded ? <div className="mt-empty">Loading…</div> : (
            <>
              {sg.map(g => {
                const gc = sc.filter(c => c.group === g.id);
                const blocks = gc.flatMap(c => {
                  const list = items.filter(m => catOf(m, cats) === c.id).filter(match);
                  if (ql && !list.length) return [];
                  return [<CategoryBlock key={c.id} c={c} gid={g.id} mods={list} open={openCat === c.id} forceOpen={!!ql} selId={selId} dnd={dnd}
                    renaming={renaming === c.id} setRenaming={b => setRenaming(b ? c.id : null)} canSave={!!body} onSaveHere={() => saveHere(c)} />];
                });
                if (ql && !blocks.length) return null;
                return (
                  <GroupBlock key={g.id} g={g} count={gc.length} open={!!ql || !closed.includes(g.id)} canDelete={sg.length > 1 && !gc.length && !treeLocked(g.id)} dnd={dnd}
                    onToggle={() => setClosed(closed.includes(g.id) ? closed.filter(x => x !== g.id) : [...closed, g.id])}
                    onAdd={() => { openGroup(g.id); const c = addCategory('New heading', g.id); setRenaming(c.id); }}
                    renaming={renGroup === g.id} setRenaming={b => setRenGroup(b ? g.id : null)}>
                    {blocks.length ? blocks : <div className="mt-gempty">Drop a heading here, or add one with +</div>}
                  </GroupBlock>
                );
              })}
              {ql && !items.some(match) && <div className="mt-empty">Nothing matches “{q}”</div>}
              {!ql && <button className="mt-addgrp" onClick={() => { const g = addGroup('New group'); setRenGroup(g.id); }} data-cat-addgroup=""><Plus size={13} strokeWidth={2.2} />New group</button>}
            </>
          )}
        </div>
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
  useEffect(() => { catScene.scene = scene; return () => { if (catScene.scene === scene) catScene.scene = null; }; }, [scene]);
  const item = useCatalog(s => s.placing?.item ?? null);
  const geo = useMemo(() => (item ? ghostGeometry(item) : null), [item]);
  useEffect(() => () => { geo?.fill.dispose(); geo?.edges.dispose(); }, [geo]);
  const grp = useRef<THREE.Group>(null), fillMat = useRef<THREE.MeshBasicMaterial>(null), lineMat = useRef<THREE.LineBasicMaterial>(null);

  useEffect(() => {
    if (!item) return;
    const el = gl.domElement, rc = new THREE.Raycaster(), ndc = new THREE.Vector2(), faces = wallSnapFaces();
    let mods: ModBox[] = sceneModBoxes(), pose: Pose | null = null, lastEv: { clientX: number; clientY: number } | null = null;
    let raf = 0, down: { x: number; y: number } | null = null, eatClick = false, alive = true;
    const status = () => {
      const s = useCatalog.getState(), p = s.placing; if (!p) return;
      const wall = item.placement === 'wall';
      const st: SceneToolStatus = {
        label: `Place · ${item.name}`, type: null,
        text: p.busy ? 'Building the module…' : pose?.clash ? 'It overlaps another module here' : pose?.wall && pose.mod ? 'On the wall, next to a module' : pose?.wall ? 'Snapped to the wall — slide along it'
          : pose?.mod ? 'Snapped to the side of a module' : wall ? `Wall cabinet · ${s.wallBase} mm above the floor` : 'Base cabinet · click to place it',
        note: `${wall ? 'Wall' : 'Base'} cabinet · ${sizeTxt(item)}`,
        keys: [{ k: 'Click', t: 'place' }, { k: 'Shift', t: 'place more' }, { k: 'R', t: 'rotate' }, { k: 'Esc', t: 'cancel' }],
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
        box: item.box, placement: item.placement, wallBase: s.wallBase, alpha: s.alpha, faces, mods, stuck: pose?.wall ?? null,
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
      lastEv = { clientX: e.clientX, clientY: e.clientY };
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
      lastEv = { clientX: e.clientX, clientY: e.clientY }; solve();
      void commit(e.shiftKey);
    };
    const click = (e: MouseEvent) => { if (eatClick && e.target === el) { eatClick = false; e.stopPropagation(); e.preventDefault(); } };
    const dbl = (e: MouseEvent) => { if (e.target === el) { e.stopPropagation(); e.preventDefault(); } };
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancelPlacing(); }
      else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); rotatePlacing(); }
    };
    const L: Array<[string, EventListener]> = [['pointermove', move as EventListener], ['pointerdown', pdown as EventListener], ['pointerup', pup as EventListener],
      ['click', click as EventListener], ['dblclick', dbl as EventListener], ['keydown', key as EventListener]];
    for (const [n, f] of L) window.addEventListener(n, f, true);
    // Askı yüksekliği / döndürme panelden değişince silüet yerinde güncellenir.
    const unsub = useCatalog.subscribe((s, o) => { if (s.wallBase !== o.wallBase || s.alpha !== o.alpha) { solve(); status(); } });
    el.style.cursor = 'crosshair';
    status(); paint();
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
