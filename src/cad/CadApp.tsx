import { useState, useEffect } from 'react';
import { type Shape, useStoreFields, useAppStore, requestRebuild, sceneSwap } from './store';
import { Toolbar, Sidebar, ParametersPanel, CommandKeys, StatusBar, ErrorBoundary, FaceRoleMenu } from './Ui';
import { initReplicad, listen } from './Geometry';
import { initMeshCut } from './CutWorker';
import { loadAccessoryLibrary, onAccessoryGeometry } from './AccessoryService';
import { seedConnectorSample } from './ConnectorService';
import Scene from './Scene';
import { AssemblyPanel } from './Assembly';
import { AccessoriesPanel, DrawerDoorStep, BayStage, NotchStage, QuickBodyStage, DrawerWorkshopBar, HandleEditor } from './Accessories';
import { HandlesDock, HangerBackStep, HingeDoorStep } from './Hinges';
import { DraftViewport, DrawingPanel } from './DraftView';
import { SpacePanel, SideTabs } from './Space';
import { MaterialsPanel } from './Materials';
import { CatalogDock, ModuleEditBar } from './Catalog';
import { ItemSceneLayer, ItemsDock, itemThumbUrl } from './Items';
import { itemCatOf, sortedItemCats, useItems } from './ItemService';
import { loadMaterials, matThumb, useMats } from './MaterialService';
import { catOf, codeOf, loadCatalog, previewUrl, useCatalog } from './CatalogService';
import { useForms } from './DoorForms';
import { DeleteButton, FaceRolePick, ModuleRadialMenu, ModuleToolsLayer, PanelPickStrip, PanelPickWatch, PanelSplitLayer } from './ModuleTools';
import { FormPaintLayer, FormShopChrome, FormShopLayer, FormsDock } from './DoorFormsView';
import { setCatOpen, useDraft } from './Draft';
import { type DocJob, closeDrawing, openJobDrawing, releaseDrawing, saveProject, useDoc } from './ProjectFile';
import { cloudLib, useLibSync } from '../Cloud';
// Yan etki: rebuild motoru store'a kaydolur (bkz. store.requestRebuild).
import './PanelEngine';

/* AÇILIŞ (uygulama ömründe bir kez): OpenCascade + kütüphaneler. Kütüphaneler önce BULUTTAN çekilir (varsayılanlar + firmanın kayıtları yerel
   IndexedDB'ye iner), sonra her zamanki gibi yüklenir. Hazır (koddan gelen) kayıtların eklenmesi sırasında yazılanlar buluta gönderilmez.
   Kök bileşen (main.tsx) bu hazırlığı kullanıcı daha paneldeyken ARKA PLANDA başlatır — çizim açılınca çekirdek hazırdır. */
let _ready: Promise<void> | null = null;
export function cadReady(): Promise<void> {
  return (_ready ??= (async () => {
    const st = useAppStore.getState();
    st.setOpenCascadeLoading(true);
    const occ = initReplicad().catch(err => console.error('Failed to preload OpenCascade:', err));
    void initMeshCut();   // ağ çekirdeği (delikler panelle aynı anda): açılışı bekletmez; yüklenene dek / yüklenemezse delikler eski yoldan gelir
    const lib = (async () => {
      await cloudLib.pull('aksesuar'); await cloudLib.pull('malzeme');
      // Kütüphane yüklenince ilk açılışa özel örnek bağlayıcı ("Connector 1") eklenir.
      await cloudLib.quiet(() => loadAccessoryLibrary().then(seedConnectorSample));
    })().catch(err => console.error('Failed to load the accessory library:', err));
    await Promise.all([occ, lib]);
    st.setOpenCascadeLoading(false);
  })());
}

/* PANEL › DAĞITIM DEPOSU (Erp.tsx): Yago'nun kütüphanesi panelde, programdaki resimleriyle gösterilir. Panel CAD kodunu kendisi içe aktarmaz;
   listeleri buradan okur. */
export interface DepotCard { id: string; head: string; name: string; sub: string; /** resmi; null = daha hazır değil (`watchDepot` haber verir) */ thumb: () => string | null | Promise<string | null> }
export interface DepotShelf { heads: Array<{ id: string; name: string }>; cards: DepotCard[] }
export interface DepotData { katalog: DepotShelf; aksesuar: DepotShelf; malzeme: DepotShelf; /** donanım ve kurallar: ad → kayıt sayısı */ donanim: Array<[string, number]> }
export async function openDepot(): Promise<void> { await cadReady(); await Promise.all([loadMaterials(), loadCatalog(true)]); }
export function readDepot(): DepotData {
  const c = useCatalog.getState(), i = useItems.getState(), m = useMats.getState(), s = useAppStore.getState(), f = useForms.getState();
  const mm = (v: readonly number[]) => v.map(x => Math.round(x)).join(' × '), order = <T extends { order: number }>(l: T[]) => [...l].sort((a, b) => a.order - b.order);
  return {
    katalog: { heads: order(c.cats), cards: c.items.map(x => ({ id: x.id, head: catOf(x, c.cats), name: `${codeOf(x)} · ${x.name}`, sub: `${mm(x.size)} mm`, thumb: () => previewUrl(x, true) })) },
    aksesuar: { heads: sortedItemCats(i.cats), cards: i.list.map(x => ({ id: x.id, head: itemCatOf(x, i.cats), name: x.name, sub: `${mm(x.size)} mm`, thumb: () => itemThumbUrl(x) })) },
    malzeme: { heads: order(m.cats), cards: m.mats.map(x => ({ id: x.id, head: x.cat, name: x.name, sub: x.type, thumb: () => matThumb(x) })) },
    donanim: [['Ayak', s.legModels.length], ['Bağlayıcı', s.connectors.length], ['Çekmece kasası', s.drawerBoxes.length], ['Çekmece rayı', s.drawerRails.length], ['Menteşe', s.hinges.length], ['Kalkar kapak', s.lifts.length],
      ['Askı aparatı', s.hangers.length], ['Kulp', s.handles.length], ['Kapak formu', f.forms.length]],
  };
}
export function watchDepot(cb: () => void): () => void { const off = [useMats.subscribe(cb), useItems.subscribe(cb), useCatalog.subscribe(cb), onAccessoryGeometry(cb)]; return () => off.forEach(x => x()); }

const panelSetsByParent = (shapes: Shape[]) => {
  const m = new Map<string, Set<string>>();
  for (const s of shapes) {
    const pid = s.type === 'panel' ? s.parameters?.parentShapeId : undefined;
    if (pid) { if (!m.has(pid)) m.set(pid, new Set()); m.get(pid)!.add(s.id); }
  }
  return m;
};

/** CAD ekranı. `job` = ERP'deki ana liste satırı: çizim ona açılır ve ona kaydedilir; `onExit` panele döner. */
export default function CadApp({ job, onExit }: { job: DocJob; onExit: () => void }) {
  const { opencascadeLoading } = useStoreFields('opencascadeLoading');
  const [askExit, setAskExit] = useState(false);
  const docLoading = useDoc(s => s.loading), saving = useDoc(s => s.saving), pulling = useLibSync(s => s.pulling);

  // İşin çizimi: açılış hazır olunca kurulur (iş değişirse yenisi).
  useEffect(() => {
    let live = true;
    useDoc.setState({ job, loading: 'Opening drawing…', dirty: false });
    void cadReady().then(() => { if (live) return openJobDrawing(job); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.id]);

  // Panele dönüş: kaydedilmemiş değişiklik varsa sorulur.
  useEffect(() => {
    const leave = () => { closeDrawing(); onExit(); setTimeout(() => { void releaseDrawing(); }, 80); };
    useDoc.setState({ exit: () => { if (useDoc.getState().dirty) setAskExit(true); else leave(); } });
    return () => useDoc.setState({ exit: null });
  }, [onExit]);

  // Ctrl+S: tarayıcının "sayfayı kaydet" penceresi yerine çizim kaydedilir.
  useEffect(() => listen(window, { keydown: (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); void saveProject(); }
  } }, true), []);

  // Çocuk panel kümesi değişince (ekle/sil) gövdenin panelleri yeniden üretilir — tek rebuild giriş noktası.
  useEffect(() => {
    let prev = panelSetsByParent(useAppStore.getState().shapes);
    return useAppStore.subscribe((state, prevState) => {
      if (state.shapes === prevState.shapes) return;
      const next = panelSetsByParent(state.shapes);
      // Sahne değişimi (çekmece atölyesi): paneller olduğu gibi kaldırılır / geri konur — yeniden üretim yok.
      if (sceneSwap.muted) { prev = next; return; }
      const dirty = new Set<string>();
      for (const [pid, set] of prev) { const cur = next.get(pid); if (![...set].every(id => cur?.has(id))) dirty.add(pid); }
      for (const [pid, set] of next) { const old = prev.get(pid); if (![...set].every(id => old?.has(id))) dirty.add(pid); }
      prev = next;
      for (const pid of dirty) if (state.shapes.some(s => s.id === pid)) void requestRebuild(pid);
    });
  }, []);

  // OpenCascade / vaat hataları sayfayı yeniden yüklemesin.
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      if (!e.message?.includes('BindingError') && !e.message?.includes('OpenCascade')) return;
      e.preventDefault();
      console.error('Caught global error (prevented reload):', e.message);
    };
    // Sayfa yeniden yüklenmez ama hata sessizce yutulmaz: nedeni konsolda kalır (tanılama).
    const onUnhandledRejection = (e: PromiseRejectionEvent) => { e.preventDefault(); console.warn('[YAGO] yakalanmamış vaat hatası:', e.reason); };
    return listen(window, { error: onError, unhandledrejection: onUnhandledRejection });
  }, []);

  const wait = opencascadeLoading
    ? { title: pulling && pulling.total ? `Syncing library… ${pulling.done} / ${pulling.total}` : 'Loading OpenCascade...', sub: 'Please wait a moment' }
    : docLoading ? { title: docLoading, sub: job.name } : null;
  return (
    <ErrorBoundary>
      <div className="flex flex-col h-full overflow-clip bg-stone-100">
        {wait && (
          <div className="fixed inset-0 bg-stone-900 bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg shadow-xl p-6 flex flex-col items-center gap-3">
              <div className="w-12 h-12 border-4 border-orange-200 border-t-orange-600 rounded-full animate-spin" />
              <div className="text-sm font-medium text-slate-700">{wait.title}</div>
              <div className="text-xs text-slate-500">{wait.sub}</div>
            </div>
          </div>
        )}
        {/* Katalog: sol yuvadaki panel (araç çubuğundaki düğme ve soldaki sekme aynı paneli açar / kapatır). */}
        <Toolbar onOpenCatalog={() => setCatOpen(!useDraft.getState().catOpen)} edit={<DeleteButton />} />
        {/* `clip`: içeride ekran dışında kalan bir öğeye odaklanılınca kap sessizce kayıp düğmeleri kaçırmasın. */}
        <div className="flex-1 min-h-0 overflow-clip relative" style={{ background: '#fdfcfa' }}>
          {/* Soldaki Space / Sketch paneli ya da kenar çubuğu açıkken 3B görünüm soldan daralır (DraftView). */}
          <DraftViewport><Scene><ModuleToolsLayer /><FaceRolePick /><PanelPickWatch /><FormShopLayer /><FormPaintLayer /><ItemSceneLayer /><PanelSplitLayer /></Scene></DraftViewport>
          {/* Çekmece kasası atölyesi açıkken: sahnenin üstünde "neredeyim / nasıl dönerim" şeridi. */}
          <DrawerWorkshopBar />
          <Sidebar parametersContent={<ParametersPanel />} assemblyContent={<AssemblyPanel drawerStep={DrawerDoorStep} hingeStep={HingeDoorStep} hangerStep={HangerBackStep} bayStage={BayStage} notchStage={NotchStage} quickStage={QuickBodyStage} />} accessoriesContent={<AccessoriesPanel />} topBar={<ModuleEditBar />} />
          {/* Sol yuva: Edit (kenar çubuğu), Space (mekân), Sketch (çizim), Materials (malzeme) ve Catalog (modül kataloğu) — sol kenardaki sekme şeridinden açılır, aynı anda biri açık. */}
          <SpacePanel />
          <DrawingPanel />
          <MaterialsPanel />
          <CatalogDock />
          {/* Sahne aksesuarları kataloğu: askı borusu, beyaz eşya, LED, tablo … (ItemService) */}
          <ItemsDock />
          <HandlesDock Editor={HandleEditor} />
          {/* Kapak formları: katalog (sol yuva) ve atölye — atölye açıkken ana sahne atölyenindir (DoorFormsView). */}
          <FormsDock />
          <FormShopChrome />
          <SideTabs />
          {/* Sağ tık menüsü: imlecin çevresine dağılan yuvarlak düğmeler (modül: taşı · döndür · kopyala · noktadan noktaya · ölçü …). */}
          <ModuleRadialMenu />
          {/* Sahnede tıklanan yüzün rol listesi (Parameters › Face roles). */}
          <FaceRoleMenu />
          {/* Panel kipi: tıklanan yerin altındaki parçaların resimleri, imlecin ucunda. */}
          <PanelPickStrip />
        </div>
        <div className="relative">
          <CommandKeys />
          <StatusBar />
        </div>
        {askExit && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center" style={{ background: 'rgba(28,25,23,0.38)' }}>
            <div className="bg-[#fdfcfa] rounded-xl shadow-2xl border border-stone-200 p-5 w-[380px]" style={{ fontFamily: "'Inter',system-ui,sans-serif" }}>
              <div className="text-[14px] font-semibold text-stone-800">Unsaved changes</div>
              <div className="text-[12.5px] text-stone-500 mt-1.5 leading-relaxed">“{job.name}” has changes that are not saved to the cloud yet.</div>
              <div className="flex justify-end gap-2 mt-5">
                <button className="h-8 px-3 rounded-md text-[12.5px] text-stone-600 hover:bg-stone-100" onClick={() => setAskExit(false)}>Cancel</button>
                <button className="h-8 px-3 rounded-md text-[12.5px] text-stone-700 border border-stone-300 hover:bg-stone-50" disabled={saving}
                  onClick={() => { setAskExit(false); closeDrawing(); onExit(); }}>Discard</button>
                <button className="h-8 px-3.5 rounded-md text-[12.5px] font-medium text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-60" disabled={saving}
                  onClick={async () => { if (await saveProject()) { setAskExit(false); closeDrawing(); onExit(); } }}>{saving ? 'Saving…' : 'Save and exit'}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
}
