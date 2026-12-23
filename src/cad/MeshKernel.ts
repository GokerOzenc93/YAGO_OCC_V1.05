/* AĞ ÇEKİRDEĞİ (Manifold) — tek yükleme noktası; yalnız ana iş parçacığı, CutWorker.initMeshCut tembel (dynamic import) yükler.
   Panel deliklerinin EKRANDAKİ hâlini üçgen ağ üzerinde keser (bkz. CutWorker › HIZLI AĞ KESİMİ): OCC boolean'ı panel başına 100–300 ms,
   aynı kesim burada 2–8 ms. wasm 0,6 MB (OCC 19 MB). Ayrı dosya olmasının nedeni: paket kurulu değilse / indirilemezse yalnız BU dosyanın
   yüklenmesi başarısız olur — program açılır, delikler eski yoldan (işçide OCC, biraz geç) gelir. */
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';

export type MeshKernel = Awaited<ReturnType<typeof Module>>;
export default async function initMeshKernel(): Promise<MeshKernel> {
  const m = await Module({ locateFile: () => wasmUrl });
  m.setup();
  return m;
}
