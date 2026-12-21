import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, statSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/* YAYIN: Cloudflare tek statik dosyada 25 MiB'a izin verir; OpenCascade (opencascade.full.wasm) ~48 MiB. Derlemenin sonunda sınırı aşan her dosya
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

export default defineConfig({
  plugins: [
    react(),
    splitBigAssets(),
    {
      name: 'wasm-loader',
      load(id) {
        if (id.endsWith('.wasm')) {
          return null;
        }
      }
    }
  ],
  optimizeDeps: {
    exclude: ['opencascade.js', 'replicad'],
    // Realtime render kipinin tembel (lazy) yüklediği modüller sunucu açılışında paketlenir. Aksi halde Vite bunları ilk tıklamada
    // keşfedip yeniden paketler, o anki dinamik içe aktarma başarısız olur ve kip "not available" der (StackBlitz her açılışta temiz kurar).
    include: [
      'three-gpu-pathtracer',
      'three/examples/jsm/postprocessing/EffectComposer.js',
      'three/examples/jsm/postprocessing/RenderPass.js',
      'three/examples/jsm/postprocessing/GTAOPass.js',
      'three/examples/jsm/postprocessing/UnrealBloomPass.js',
      'three/examples/jsm/postprocessing/OutputPass.js',
      'three/examples/jsm/postprocessing/Pass.js'
    ]
  },
  build: {
    target: 'esnext',
    rollupOptions: {
      output: {
        manualChunks: undefined
      }
    }
  },
  assetsInclude: ['**/*.wasm'],
  // Kesim işçisi (src/cad/CutWorker.ts) ES modülü olarak paketlenir: OCC paketini içe aktarır.
  worker: { format: 'es' },
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    },
    hmr: {
      overlay: false
    }
  }
});
