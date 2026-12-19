import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    react(),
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
  // `vite preview` de aynı aktarımı kullanır.
  preview: {
    proxy: {
      '/acg-api': { target: 'https://ambientcg.com', changeOrigin: true, followRedirects: true, rewrite: p => p.replace(/^\/acg-api/, '') }
    }
  },
  assetsInclude: ['**/*.wasm'],
  // Kesim işçisi (src/components/CutWorker.ts) ES modülü olarak paketlenir: OCC paketini içe aktarır.
  worker: { format: 'es' },
  server: {
    // ambientCG (Materials › ambientCG): API'si ve indirme adresi tarayıcıya CORS izni vermiyor → istekler geliştirme sunucusu üzerinden
    // aktarılır. /acg-api/api/v3/assets?... → https://ambientcg.com/api/v3/assets?... ; /acg-api/get?file=... → ZIP (CDN yönlendirmesini sunucu izler).
    proxy: {
      '/acg-api': {
        target: 'https://ambientcg.com',
        changeOrigin: true,
        followRedirects: true,
        rewrite: p => p.replace(/^\/acg-api/, ''),
        headers: { 'User-Agent': 'YAGO materials (Vite dev proxy)' }
      }
    },
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    },
    hmr: {
      overlay: false
    }
  }
});
