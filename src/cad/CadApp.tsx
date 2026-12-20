import { useState, useEffect } from 'react';
import { type Shape, useStoreFields, useAppStore, requestRebuild, sceneSwap } from './store';
import { Toolbar, Sidebar, ParametersPanel, CommandKeys, StatusBar, CatalogPanel, ErrorBoundary } from './Ui';
import { initReplicad, rebuildBodySolid, listen } from './Geometry';
import Scene from './Scene';
import { AssemblyPanel } from './Assembly';
import { AccessoriesPanel, DrawerDoorStep, BayStage, DrawerWorkshopBar } from './Accessories';
import { HangerBackStep, HingeDoorStep } from './Hinges';
import { DraftViewport, DrawingPanel } from './DraftView';
import { SpacePanel, SideTabs } from './Space';
import { MaterialsPanel } from './Materials';
import { loadAccessoryLibrary } from './AccessoryService';
import { seedConnectorSample } from './ConnectorService';
import { type CatalogItem, type DocJob, catalogService, closeDrawing, openJobDrawing, saveProject, useDoc } from './ProjectFile';
import { cloudLib, useLibSync } from '../Cloud';
// Yan etki: rebuild motoru store'a kaydolur (bkz. store.requestRebuild).
import './PanelEngine';

const panelSetsByParent = (shapes: Shape[]) => {
  const m = new Map<string, Set<string>>();
  for (const s of shapes) {
    const pid = s.type === 'panel' ? s.parameters?.parentShapeId : undefined;
    if (pid) { if (!m.has(pid)) m.set(pid, new Set()); m.get(pid)!.add(s.id); }
  }
  return m;
};

/* AÇILIŞ (uygulama ömründe bir kez): OpenCascade + kütüphaneler. Kütüphaneler önce BULUTTAN çekilir (varsayılanlar + firmanın kayıtları yerel
   IndexedDB'ye iner), sonra her zamanki gibi yüklenir. Hazır (koddan gelen) kayıtların eklenmesi sırasında yazılanlar buluta gönderilmez. */
let _ready: Promise<void> | null = null;
function cadReady(): Promise<void> {
  return (_ready ??= (async () => {
    const st = useAppStore.getState();
    st.setOpenCascadeLoading(true);
    const occ = initReplicad().catch(err => console.error('Failed to preload OpenCascade:', err));
    const lib = (async () => {
      await cloudLib.pull('aksesuar'); await cloudLib.pull('malzeme');
      // Kütüphane yüklenince ilk açılışa özel örnek bağlayıcı ("Connector 1") eklenir.
      await cloudLib.quiet(() => loadAccessoryLibrary().then(seedConnectorSample));
    })().catch(err => console.error('Failed to load the accessory library:', err));
    await Promise.all([occ, lib]);
    st.setOpenCascadeLoading(false);
  })());
}

/** CAD ekranı. `job` = ERP'deki ana liste satırı: çizim ona açılır ve ona kaydedilir; `onExit` panele döner. */
export default function CadApp({ job, onExit }: { job: DocJob; onExit: () => void }) {
  const { opencascadeLoading, addShape } = useStoreFields('opencascadeLoading', 'addShape');
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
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
    const leave = () => { closeDrawing(); onExit(); };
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
    const onUnhandledRejection = (e: PromiseRejectionEvent) => e.preventDefault();
    return listen(window, { error: onError, unhandledrejection: onUnhandledRejection });
  }, []);

  const loadCatalogItems = async () => {
    try { const items = await catalogService.getAll(); setCatalogItems(items); }
    catch (error) { console.error('Failed to load catalog items:', error); }
  };
  const handleOpenCatalog = async () => { setCatalogOpen(true); await loadCatalogItems(); };

  // Katalogdan yükle: dökümü olan kayıt tam dolap olarak (paneller, kapaklar, çekmeceler) gelir; eski kayıt kayıtlı ölçülerde kutu.
  const handleLoadFromCatalog = async (item: CatalogItem) => {
    if (useAppStore.getState().drawerEdit) return;   // atölyede sahneye başka gövde eklenmez
    try {
      setCatalogOpen(false);
      if (await catalogService.insert(item)) return;
      const geometryData = item.geometry_data, shapeParams = item.shape_parameters || {};
      const size = {
        width: Number(shapeParams.width) || geometryData.parameters?.width || 600,
        height: Number(shapeParams.height) || geometryData.parameters?.height || 600,
        depth: Number(shapeParams.depth) || geometryData.parameters?.depth || 600,
      };
      const r = await rebuildBodySolid({ parameters: size }, size);
      addShape({
        id: `${geometryData.type || 'box'}-${Date.now()}`, type: geometryData.type || 'box',
        geometry: r.geometry, replicadShape: r.replicadShape,
        position: [0, 0, 0], rotation: geometryData.rotation || [0, 0, 0], scale: geometryData.scale || [1, 1, 1],
        color: String(shapeParams.color || geometryData.color || '#2563eb'),
        parameters: { ...size },
      });
    } catch (error) {
      console.error('Failed to load shape from catalog:', error);
      alert('Failed to load shape from catalog. Please try again.');
    }
  };
  const handleDeleteFromCatalog = async (id: string) => {
    try { await catalogService.delete(id); await loadCatalogItems(); }
    catch (error) { console.error('Failed to delete from catalog:', error); }
  };

  const wait = opencascadeLoading
    ? { title: pulling && pulling.total ? `Syncing library… ${pulling.done} / ${pulling.total}` : 'Loading OpenCascade...', sub: 'Please wait a moment' }
    : docLoading ? { title: docLoading, sub: job.name } : null;
  return (
    <ErrorBoundary>
      <div className="flex flex-col h-screen bg-stone-100">
        {wait && (
          <div className="fixed inset-0 bg-stone-900 bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg shadow-xl p-6 flex flex-col items-center gap-3">
              <div className="w-12 h-12 border-4 border-orange-200 border-t-orange-600 rounded-full animate-spin" />
              <div className="text-sm font-medium text-slate-700">{wait.title}</div>
              <div className="text-xs text-slate-500">{wait.sub}</div>
            </div>
          </div>
        )}
        <Toolbar onOpenCatalog={handleOpenCatalog} />
        <div className="flex-1 overflow-hidden relative" style={{ background: '#fdfcfa' }}>
          {/* Soldaki Space / Sketch paneli ya da kenar çubuğu açıkken 3B görünüm soldan daralır (DraftView). */}
          <DraftViewport><Scene /></DraftViewport>
          {/* Çekmece kasası atölyesi açıkken: sahnenin üstünde "neredeyim / nasıl dönerim" şeridi. */}
          <DrawerWorkshopBar />
          <Sidebar parametersContent={<ParametersPanel />} assemblyContent={<AssemblyPanel drawerStep={DrawerDoorStep} hingeStep={HingeDoorStep} hangerStep={HangerBackStep} bayStage={BayStage} />} accessoriesContent={<AccessoriesPanel />} />
          {/* Sol yuva: Edit (kenar çubuğu), Space (mekân) ve Sketch (çizim) — sol kenardaki sekme şeridinden açılır, aynı anda biri açık. */}
          <SpacePanel />
          <DrawingPanel />
          <MaterialsPanel />
          <SideTabs />
        </div>
        <div className="relative">
          <CommandKeys />
          <StatusBar />
        </div>
        <CatalogPanel isOpen={catalogOpen} onClose={() => setCatalogOpen(false)} onLoad={handleLoadFromCatalog}
          onDelete={handleDeleteFromCatalog} items={catalogItems} onSaved={loadCatalogItems} />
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
