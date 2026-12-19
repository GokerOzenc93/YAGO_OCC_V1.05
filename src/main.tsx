import { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { type Shape, useStoreFields, useAppStore, requestRebuild, sceneSwap } from './store';
import {
  type CatalogItem, catalogService, Toolbar, Sidebar, ParametersPanel, CommandKeys, StatusBar, CatalogPanel, ErrorBoundary,
} from './components/Ui';
import { initReplicad, rebuildBodySolid, listen } from './components/Geometry';
import Scene from './components/Scene';
import { AssemblyPanel } from './components/Assembly';
import { AccessoriesPanel, DrawerDoorStep, BayStage, DrawerWorkshopBar } from './components/Accessories';
import { HangerBackStep, HingeDoorStep } from './components/Hinges';
import { DraftViewport, DrawingPanel } from './components/DraftView';
import { SpacePanel, SideTabs } from './components/Space';
import { MaterialsPanel } from './components/Materials';
import { loadAccessoryLibrary } from './components/AccessoryService';
import { seedConnectorSample } from './components/ConnectorService';
// Yan etki: rebuild motoru store'a kaydolur (bkz. store.requestRebuild).
import './components/PanelEngine';
import './index.css';

const panelSetsByParent = (shapes: Shape[]) => {
  const m = new Map<string, Set<string>>();
  for (const s of shapes) {
    const pid = s.type === 'panel' ? s.parameters?.parentShapeId : undefined;
    if (pid) { if (!m.has(pid)) m.set(pid, new Set()); m.get(pid)!.add(s.id); }
  }
  return m;
};

function App() {
  const { opencascadeLoading, setOpenCascadeLoading, addShape } = useStoreFields('opencascadeLoading', 'setOpenCascadeLoading', 'addShape');
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);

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
  useEffect(() => { void loadCatalogItems(); }, []);
  useEffect(() => {
    setOpenCascadeLoading(true);
    initReplicad().catch(err => console.error('Failed to preload OpenCascade:', err)).finally(() => setOpenCascadeLoading(false));
    // Aksesuar kütüphanesi (ayak modelleri / setleri) tarayıcıdan (IndexedDB) yüklenir.
    // Kütüphane yüklenince ilk açılışa özel örnek bağlayıcı ("Connector 1") eklenir.
    loadAccessoryLibrary().then(seedConnectorSample).catch(err => console.error('Failed to load the accessory library:', err));
  }, []);

  const handleOpenCatalog = async () => { await loadCatalogItems(); setCatalogOpen(true); };

  // Katalogdan yükle: kayıtlı ölçülerde kutu.
  const handleLoadFromCatalog = async (item: CatalogItem) => {
    if (useAppStore.getState().drawerEdit) return;   // atölyede sahneye başka gövde eklenmez
    try {
      const geometryData = item.geometry_data, shapeParams = item.shape_parameters || {};
      const size = {
        width: shapeParams.width || geometryData.parameters?.width || 600,
        height: shapeParams.height || geometryData.parameters?.height || 600,
        depth: shapeParams.depth || geometryData.parameters?.depth || 600,
      };
      const r = await rebuildBodySolid({ parameters: size }, size);
      addShape({
        id: `${geometryData.type || 'box'}-${Date.now()}`, type: geometryData.type || 'box',
        geometry: r.geometry, replicadShape: r.replicadShape,
        position: [0, 0, 0], rotation: geometryData.rotation || [0, 0, 0], scale: geometryData.scale || [1, 1, 1],
        color: shapeParams.color || geometryData.color || '#2563eb',
        parameters: { ...size },
      });
      setCatalogOpen(false);
    } catch (error) {
      console.error('Failed to load shape from catalog:', error);
      alert('Failed to load shape from catalog. Please try again.');
    }
  };
  const handleDeleteFromCatalog = async (id: string) => {
    try { await catalogService.delete(id); await loadCatalogItems(); }
    catch (error) { console.error('Failed to delete from catalog:', error); }
  };

  return (
    <div className="flex flex-col h-screen bg-stone-100">
      {opencascadeLoading && (
        <div className="fixed inset-0 bg-stone-900 bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl p-6 flex flex-col items-center gap-3">
            <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin" />
            <div className="text-sm font-medium text-slate-700">Loading OpenCascade...</div>
            <div className="text-xs text-slate-500">Please wait a moment</div>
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
        onDelete={handleDeleteFromCatalog} items={catalogItems} />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
