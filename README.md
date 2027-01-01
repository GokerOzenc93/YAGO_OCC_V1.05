# Yago

Mobilya ve dolap için parametrik çizim programı (CAD) ile onun yönetim paneli: müşteri, iş, stok, satın alma.

- **Ön yüz:** React · TypeScript · Three.js (React Three Fiber) · Zustand · Tailwind
- **Geometri:** OpenCascade (replicad) kesin katı, Manifold hızlı ağ kesimi
- **Sunucu:** Cloudflare Worker · D1 (veritabanı) · R2 (dosyalar)

## Çalıştırma

| Komut | İş |
| --- | --- |
| `npm install` | bağımlılıklar |
| `npm run dev` | geliştirme sunucusu (yayındaki API'yi kullanır; başka sunucu için `VITE_YAGO_API`) |
| `npm run typecheck` · `npm run lint` | tip denetimi · kod denetimi |
| `npm run build` | yayın derlemesi (`dist/`) |

`main` dalına her gönderim Cloudflare'de kendiliğinden yayınlanır (`wrangler.toml`). Öteki dallar önizleme olarak derlenir ve **aynı** veritabanını kullanır.

## Kodun haritası

```
src/main.tsx        kök: oturum → giriş · panel · çizim ekranı
src/Cloud.ts        sunucuyla konuşan tek yer: oturum, dosyalar, kütüphane eşitleme, stok bağlantıları
src/Input.ts        ekran ölçeği, dokunmatik ekran, Backspace = Esc
src/office/         PANEL (Türkçe arayüz)
  Office.tsx          giriş, müşteriler ve takip, projeler, ana liste, dosya depolama, yönetim
  Stock.tsx           stok kartları, depo ve raflar, eksik malzemeler, siparişler, tedarikçiler
src/cad/            ÇİZİM PROGRAMI (İngilizce arayüz)
server/worker.js    API + veritabanı şeması
dwg2stl/            DWG → STL çevirici (Rust → public/dwg2stl.wasm)
public/             hazır modeller, levha ve doku görselleri
```

`src/cad` içinde `…Service.ts` hesaptır (arayüz yok); `.tsx` arayüz ve sahnedir.

| Konu | Hesap | Arayüz |
| --- | --- | --- |
| Uygulama durumu (tek depo) | `store.ts` | — |
| Katı geometri, çizim adımları | `Geometry.ts` · `CutWorker.ts` (kesim işçisi) | — |
| Panel üretimi (motor) | `PanelEngine.ts` | `Scene.tsx` (3B sahne) |
| Hızlı gövde, raf, dikme | `PanelGroupService.ts` · `PlinthService.ts` · `NotchService.ts` | `Assembly.tsx` · `PanelSchematics.tsx` |
| Kapak · arkalık · çekmece | `DoorService.ts` · `BackService.ts` · `DrawerService.ts` | `Assembly.tsx` · `Accessories.tsx` |
| Menteşe, kalkar, kulp, askı aparatı | `HardwareService.ts` | `Hardware.tsx` |
| Bağlayıcı, kenar bandı, panel kuralları | `ConnectorService.ts` | `Accessories.tsx` |
| Ayak ve aksesuar kütüphanesi | `AccessoryService.ts` | `Accessories.tsx` |
| Sahne aksesuarları | `ItemService.ts` | `Items.tsx` |
| Kapak formları | `DoorForms.ts` | `DoorFormsView.tsx` |
| Mekân: duvar, kolon, tezgâh, seramik | `Worktop.ts` | `Space.tsx` |
| 2B çizim · ölçü | `Draft.ts` · `Dim.ts` | `DraftView.tsx` |
| Malzeme · modül kataloğu | `MaterialService.ts` · `CatalogService.ts` | `Materials.tsx` · `Catalog.tsx` |
| Modül taşıma, panel bölme ve bükme, köşe düğmeleri | — | `ModuleTools.tsx` |
| Ortak parçalar · ikonlar | — | `Ui.tsx` · `Icons.ts` |
| Çizim dosyası (`.yago`) | `ProjectFile.ts` | `CadApp.tsx` (çizim ekranının kökü) |

## Bir dolap nasıl oluşur

1. Kullanıcı bir seçim yapar → `store.ts` değişir (gövde, sanal yüz `VirtualFace`, grup).
2. `requestRebuild(gövde)` motoru çağırır. `PanelEngine` panelleri her seferinde tariften (yüz + sıra + adımlar) **sıfırdan** üretir; listede önce gelen panel geçer, sonra gelen ona dayanır.
3. Delik ve kanallar önce ekrandaki ağda (hızlı), sonra işçide kesin katıda açılır.
4. Kaydedince `ProjectFile` çizimi sıkıştırıp yükler ve işin malzeme ihtiyacını sunucuya yazar.

## Kurallar

- `src/cad` modülleri birbirini döngüsel içe aktarır. Dosyalar arası paylaşılan yardımcı `export function` olmalıdır; `export const f = () =>` yükleme sırasına göre "Cannot access before initialization" verebilir.
- `export` yalnız başka dosyanın kullandığı şeye yazılır.
- Arkalık ve kapak servisleri bilerek ayrıdır, kod paylaşmaz.
- Yorum, kodun **neden** öyle olduğunu anlatır; istek metni ve tarih yazılmaz (geçmiş git'tedir).
- Motor dosyası eklenir ya da adı değişirse `ProjectFile.ts › ENGINE_FILES` listesi de güncellenir.
