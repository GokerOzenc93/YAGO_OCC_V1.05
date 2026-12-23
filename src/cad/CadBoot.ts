/* AÇILIŞ (uygulama ömründe bir kez): OpenCascade + kütüphaneler. Kütüphaneler önce BULUTTAN çekilir (varsayılanlar + firmanın kayıtları yerel
   IndexedDB'ye iner), sonra her zamanki gibi yüklenir. Hazır (koddan gelen) kayıtların eklenmesi sırasında yazılanlar buluta gönderilmez.
   Ayrı dosya: kök bileşen (main.tsx) bu hazırlığı kullanıcı daha paneldeyken ARKA PLANDA başlatır — çizim açılınca çekirdek hazırdır. */
import { useAppStore } from './store';
import { initReplicad } from './Geometry';
import { initMeshCut } from './CutWorker';
import { loadAccessoryLibrary } from './AccessoryService';
import { seedConnectorSample } from './ConnectorService';
import { cloudLib } from '../Cloud';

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
