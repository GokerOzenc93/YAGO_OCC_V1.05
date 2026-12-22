/* OCC ÇEKİRDEĞİ — tek yükleme noktası (ana iş parçacığı: Geometry.initReplicad · kesim işçisi: CutWorker).
   replicad'in kendi OpenCascade derlemesi kullanılır (replicad-opencascadejs, replicad ile aynı sürüm): yalnız replicad'in ve bu programın
   çağırdığı sınıfları içerir → wasm 19 MB (eski `opencascade.js` tam derlemesi 48 MB idi; açılışta bir kez, kesim işçisi için bir kez daha iniyordu).
   C++ istisnaları eski derlemedeki gibi AÇIK (`with_exceptions`): OCC'nin kendi içinde yakaladığı hatalar aynı davranır.
   Bu derlemede OLMAYAN iki sınıfın karşılığı Geometry'de:  BRepBuilderAPI_Copy → deepCopyShape (Transform + Copy) ·
   ShapeAnalysis_ShapeTolerance → shapeMaxTolerance (köşe / kenar / yüz toleranslarının en büyüğü). */
import ocFactory from 'replicad-opencascadejs/src/replicad_with_exceptions.js';
import ocWasm from 'replicad-opencascadejs/src/replicad_with_exceptions.wasm?url';

/** Çekirdeğin wasm adresi (ön yükleme için). */
export const OCC_WASM_URL: string = ocWasm;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function initOpenCascade(): Promise<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (ocFactory as unknown as (o: { locateFile: (path: string) => string }) => Promise<any>)({ locateFile: () => ocWasm });
}
