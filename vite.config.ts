import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import autoprefixer from 'autoprefixer';
import tailwindcss from 'tailwindcss';
import { readdirSync, statSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/* YAYIN: Cloudflare tek statik dosyada 25 MiB'a izin verir. OpenCascade artık replicad'in 19 MiB'lık derlemesi (src/cad/CutWorker.ts › initOpenCascade) — sınırın altında;
   düzenek yine de durur (ileride sınırı aşan bir dosya olursa): derlemenin sonunda sınırı aşan her dosya
   parçalara bölünür (<ad>.part0, .part1 …) ve dist/_big-assets.json'a yazılır; sunucu (server/worker.js) istek gelince parçaları sırayla
   akıtarak dosyayı aynı adresten tek parça olarak verir. Geliştirme sunucusunu (StackBlitz) etkilemez. */
const BIG_PART = 20 * 1024 * 1024;
function splitBigAssets() {
  return {
    name: 'yago-split-big-assets', apply: 'build' as const,
    closeBundle() {
      const root = join(process.cwd(), 'dist'), manifest: Record<string, { parts: number; size: number }> = {};
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const file = join(dir, name), st = statSync(file);
          if (st.isDirectory()) { walk(file); continue; }
          if (st.size <= 24 * 1024 * 1024 || /\.part\d+$/.test(name)) continue;
          const buf = readFileSync(file), parts = Math.ceil(buf.length / BIG_PART);
          for (let i = 0; i < parts; i++) writeFileSync(`${file}.part${i}`, buf.subarray(i * BIG_PART, (i + 1) * BIG_PART));
          unlinkSync(file);
          manifest[`/${relative(root, file).split(sep).join('/')}`] = { parts, size: buf.length };
        }
      };
      try { walk(root); writeFileSync(join(root, '_big-assets.json'), JSON.stringify(manifest)); }
      catch (e) { console.warn('[YAGO] büyük dosyalar bölünemedi:', e); }
    },
  };
}

/* DAĞITIM DEPOSU: programla gelen model / levha dosyalarının listesi → dist/_hazir.json [[yol, boy, md5], …]. Sunucu (server/worker.js › HAZIR
   DOSYALAR) bunları Yago'nun deposuna aktarır, firmalar oradan okur. public/ içine yeni bir model klasörü eklenince HAZIR_ROOTS'a da yazılır. */
const HAZIR_ROOTS = ['boards', 'decor', 'appliance-models.pack', 'connector-models.pack'];
function hazirList() {
  return {
    name: 'yago-hazir-list', apply: 'build' as const,
    closeBundle() {
      const root = join(process.cwd(), 'public'), out: Array<[string, number, string]> = [];
      const add = (file: string) => {
        if (statSync(file).isDirectory()) { for (const n of readdirSync(file).sort()) add(join(file, n)); return; }
        const buf = readFileSync(file); out.push([relative(root, file).split(sep).join('/'), buf.length, createHash('md5').update(buf).digest('hex')]);
      };
      for (const r of HAZIR_ROOTS) add(join(root, r));
      writeFileSync(join(process.cwd(), 'dist', '_hazir.json'), JSON.stringify(out));
    },
  };
}

export default defineConfig({
  plugins: [
    // Büyük ekran dosyaları (200–600 KB) Babel'den geçmez: JSX'i esbuild çevirir, hazırlık ~10 kat kısalır. Karşılığı: bu dosyalar değişince
    // bileşen yerinde tazelenmez, sayfa yenilenir (açık çizim kaldığı yerden, son kayıttan açılır — main.tsx).
    react({ exclude: [/\/src\/(cad|office)\//, /\/node_modules\//] }),
    hazirList(),
    splitBigAssets(),
  ],
  css: { postcss: { plugins: [tailwindcss({ content: ['./index.html', './src/**/*.{ts,tsx}'] }), autoprefixer()] } },
  optimizeDeps: {
    exclude: ['replicad-opencascadejs', 'replicad'],
    /* BÜTÜN kütüphaneler sunucu açılışında, ADLARIYLA paketlenir (tarama sonucuna bırakılmaz). Çizim ekranı panelden tembel (lazy) açılır;
       tarama onun kütüphanelerinden birini kaçırırsa Vite onu ilk açılışta keşfedip yeniden paketler ve sayfayı baştan yükler — o anki açılış
       başarısız olur ("çizim açılmıyor, yeniden yükleyince açılıyor"; StackBlitz her açılışta temiz kurar). Yeni bir kütüphane eklenince buraya
       da yazılır. drei'den yalnız kullanılan bileşenlerin kendi dosyaları alınır: bütün paket (video, yüz izleme, istatistik …) paketlenmez. */
    include: [
      'react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom', 'react-dom/client', 'zustand', 'zustand/react/shallow', 'lucide-react',
      // Ağ çekirdeği (delikleri görüntü ağından keser — src/cad/CutWorker.ts): çizim açılırken yüklenir.
      'manifold-3d',
      'three', '@react-three/fiber',
      '@react-three/drei/core/Line', '@react-three/drei/web/Html', '@react-three/drei/core/OrbitControls', '@react-three/drei/core/GizmoHelper',
      '@react-three/drei/core/TransformControls', '@react-three/drei/core/PerspectiveCamera', '@react-three/drei/core/OrthographicCamera',
      'three/examples/jsm/utils/BufferGeometryUtils.js', 'three/examples/jsm/environments/RoomEnvironment.js',
      'three/examples/jsm/lines/LineMaterial.js', 'three/examples/jsm/lines/LineSegments2.js', 'three/examples/jsm/lines/LineSegmentsGeometry.js',
      // Model içe aktarma (Accessories): dosya seçilince yüklenir.
      'three/examples/jsm/loaders/GLTFLoader.js', 'three/examples/jsm/loaders/OBJLoader.js', 'three/examples/jsm/loaders/STLLoader.js',
      'three/examples/jsm/loaders/FBXLoader.js', 'three/examples/jsm/loaders/ColladaLoader.js', 'three/examples/jsm/loaders/PLYLoader.js',
      'three/examples/jsm/loaders/3MFLoader.js', 'three/examples/jsm/loaders/TDSLoader.js', 'three/examples/jsm/loaders/AMFLoader.js',
      'three/examples/jsm/loaders/VRMLLoader.js',
      // Realtime render kipi ve katalog önizlemesi: ilk kullanımda yüklenir.
      'three-gpu-pathtracer',
      'three/examples/jsm/postprocessing/EffectComposer.js',
      'three/examples/jsm/postprocessing/RenderPass.js',
      'three/examples/jsm/postprocessing/GTAOPass.js',
      'three/examples/jsm/postprocessing/UnrealBloomPass.js',
      'three/examples/jsm/postprocessing/OutputPass.js',
      'three/examples/jsm/postprocessing/Pass.js'
    ]
  },
  build: { target: 'esnext' },
  assetsInclude: ['**/*.wasm'],
  // Kesim işçisi (src/cad/CutWorker.ts) ES modülü olarak paketlenir: OCC paketini içe aktarır.
  worker: { format: 'es' },
  server: {
    // Çizim ekranının dosyaları sunucu açılınca, kullanıcı giriş yaparken hazırlanır.
    warmup: { clientFiles: ['./src/main.tsx', './src/office/*.tsx', './src/cad/*.ts', './src/cad/*.tsx'] },
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    },
    hmr: {
      overlay: false
    }
  }
});
