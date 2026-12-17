import * as THREE from 'three';
import React, { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { useFrame, useThree } from '@react-three/fiber';
import type { WebGLPathTracer } from 'three-gpu-pathtracer';
import { useAppStore, ViewMode } from '../store';
import { UI_FONT, MONO_FONT } from './Ui';

/* GERÇEK ZAMANLI RENDER (Realtime render) — dördüncü görünüm kipi.
   Sahne three-gpu-pathtracer (WebGLPathTracer) ile ışın izlenerek çizilir: yumuşak gölge, dolaylı ışık, gerçek yansıma.

   Akış:
   · Canlı sahne DOĞRUDAN izlenmez. Her taramada görünür ve "gerçek" (fiziksel) ağlar seçilip ayrı bir İZ SAHNESİNE vekil ağ olarak
     konur (aynı geometri, dünya matrisi kopyası). Çizgiler (Line2), tarama / seçim kaplamaları (ShaderMaterial), gölge düzlemi
     (ShadowMaterial), saydam gövde kutuları ve yardımcı işaretler (MeshBasic, depthTest kapalı) dışarıda kalır.
   · Lambert / Phong malzemeler (paneller) fiziksel malzemeye çevrilir: path tracer Lambert'te pürüzlülüğü 0 (ayna) okur.
   · İz sahnesinin ışığı kendisine aittir: gökyüzü degradesi (ortam) + sahnenin üstünde büyük yumuşak ışık panosu + zayıf güneş.
     Sonsuza yakın açık tonlu zemin, dolabın / odanın gölgesini taşır.
   · Değişiklik algısı: her ~0,5 sn'de (ve depolar değişince hemen) vekil listesinin özeti (geometri / malzeme / matris) hesaplanır;
     değiştiyse setScene — üreteç fark tabanlıdır, yalnız değişen ağ yeniden işlenir. Kamera her karede karşılaştırılır; hareket
     sırasında düşük çözünürlüklü iz (dynamicLowRes), durunca örnek birikir.
   · Çizim sırası: bu katman useFrame önceliği 1 ile ekranı kendisi çizer; görünüş küpü (GizmoHelper) bu kipte önceliği 2 alır ve
     yalnız kendi HUD'unu üstüne basar. Path tracer kurulamazsa normal raster çizimine düşülür (ekran asla boş kalmaz). */

const BG = '#fdfcfa';
const MAX_SAMPLES = 640;          // bu kadar örnekten sonra izleme durur (dizüstü GPU'yu yormasın); kamera / sahne değişince yeniden başlar
const SCAN_MS = 500;
const EXPOSURE = 1.2;              // fiziksel ışıkta iç mekân bir tık karanlık kalır; yalnız bu kipte pozlama artırılır

// ── durum (sağ alttaki rozet) ──
type RenderStatus = { phase: 'off' | 'loading' | 'building' | 'tracing' | 'done' | 'failed'; samples: number; note: string };
export const useRenderStatus = create<RenderStatus>(() => ({ phase: 'off', samples: 0, note: '' }));
const setStatus = (p: Partial<RenderStatus>) => {
  const s = useRenderStatus.getState();
  if (Object.entries(p).some(([k, v]) => s[k as keyof RenderStatus] !== v)) useRenderStatus.setState(p);
};
export const renderModeOn = () => useAppStore.getState().viewMode === ViewMode.RENDER;

// ── malzeme dönüşümü ──
type AnyMat = THREE.Material & {
  color?: THREE.Color; map?: THREE.Texture | null; emissive?: THREE.Color; emissiveIntensity?: number; shininess?: number;
  isMeshStandardMaterial?: boolean; isMeshLambertMaterial?: boolean; isMeshPhongMaterial?: boolean; isMeshToonMaterial?: boolean;
};
const CONVERTED = new WeakMap<THREE.Material, THREE.MeshStandardMaterial>();
const HIDDEN = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0 });
/** null → bu malzemeli ağ izlenmez (yardımcı / kaplama / neredeyse saydam). */
function rtMaterial(src: THREE.Material): THREE.Material | null {
  const base = src.userData?.rtBase as THREE.Material | undefined;   // vurgu kopyası → temel malzeme (ör. seçili duvar)
  if (base) return rtMaterial(base);
  const m = src as AnyMat;
  if (!m.visible || m.colorWrite === false || m.depthTest === false) return null;
  if (m.transparent && m.opacity < 0.3) return null;
  if (m.isMeshStandardMaterial) return m;                       // standart / fiziksel: olduğu gibi (metal, duvar, zemin…)
  if (!(m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial)) return null;   // Basic / Shader / Shadow / Line…
  let out = CONVERTED.get(m);
  if (!out) { out = new THREE.MeshStandardMaterial(); CONVERTED.set(m, out); }
  out.color.copy(m.color ?? WHITE);
  out.map = m.map ?? null;
  out.vertexColors = m.vertexColors;
  out.side = m.side;
  out.transparent = m.transparent; out.opacity = m.opacity;
  out.metalness = 0;
  // Phong parlaklığı → pürüzlülük; Lambert / Toon: ince mat lake (yonga levha yüzeyi gibi).
  out.roughness = m.isMeshPhongMaterial ? THREE.MathUtils.clamp(1 - Math.sqrt((m.shininess ?? 30) / 200), 0.25, 0.9) : 0.72;
  // Emissive (ortam kaldırma tonu, seçim / üzerine gelme vurgusu) izde YOK: render saf malzemeyi gösterir ve vurgu değişince
  // sahne yeniden kurulmaz.
  out.emissive.copy(BLACK); out.emissiveIntensity = 0;
  return out;
}
const WHITE = new THREE.Color(1, 1, 1), BLACK = new THREE.Color(0, 0, 0);

// ── geometri düzleştirme ──
/* İz üreteci bütün ağları tek geometride birleştirir: her özniteliğin türü / boyu aynı olmalı (eksik renk → Float32 × 4 varsayılır).
   Paneller renk özniteliğini 3 bileşenli, bazı parçalar Uint8 / araya serpiştirilmiş (interleaved) tutar → birleştirme patlar.
   Bu yüzden her kaynak geometrinin temiz bir kopyası tutulur: konum / normal Float32 × 3, uv Float32 × 2, renk Float32 × 4, gruplar aynen. */
type Clean = { geo: THREE.BufferGeometry; sig: number };
const CLEAN = new WeakMap<THREE.BufferGeometry, Clean>();
const geoSig = (g: THREE.BufferGeometry) => {
  let h = g.index ? g.index.version * 7 + g.index.count : 0;
  for (const k of ['position', 'normal', 'uv', 'color']) { const a = g.getAttribute(k); if (a) h = (Math.imul(h, 31) + (a as THREE.BufferAttribute).version * 13 + a.count) | 0; }
  return h;
};
function cleanGeo(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const sig = geoSig(src), had = CLEAN.get(src);
  if (had && had.sig === sig) return had.geo;
  had?.geo.dispose();
  const pos = src.getAttribute('position'), n = pos.count, g = new THREE.BufferGeometry();
  const copy = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: number, fill = 0) => {
    const out = new Float32Array(n * size).fill(fill);
    for (let i = 0; i < n; i++) for (let c = 0; c < Math.min(size, a.itemSize); c++) out[i * size + c] = a.getComponent(i, c);
    return new THREE.BufferAttribute(out, size);
  };
  g.setAttribute('position', copy(pos, 3));
  const nor = src.getAttribute('normal');
  if (nor && nor.count === n) g.setAttribute('normal', copy(nor, 3));
  const uv = src.getAttribute('uv');
  if (uv && uv.count === n) g.setAttribute('uv', copy(uv, 2));
  const col = src.getAttribute('color');
  if (col && col.count === n) {
    const c = copy(col, 4, 1);
    if (col.itemSize < 4) for (let i = 0; i < n; i++) c.array[i * 4 + 3] = 1;
    g.setAttribute('color', c);
  }
  if (src.index) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(src.index.array as ArrayLike<number>), 1));
  for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  CLEAN.set(src, { geo: g, sig });
  return g;
}

// ── iz sahnesi ──
type Rig = { scene: THREE.Scene; proxies: Map<THREE.Mesh, THREE.Mesh>; ground: THREE.Mesh; key: THREE.RectAreaLight; sun: THREE.DirectionalLight; env: THREE.Texture };
function makeRig(GradientEquirectTexture: new (r?: number) => THREE.Texture & { topColor: THREE.Color; bottomColor: THREE.Color; exponent: number; update(): void }): Rig {
  const scene = new THREE.Scene();
  const env = new GradientEquirectTexture(256);
  env.topColor.set('#fffdf8'); env.bottomColor.set('#8f887e'); env.exponent = 1.6; env.update();
  scene.environment = env;
  (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity = 1.15;
  scene.background = null;                                      // saydam → tuval uygulamanın zemin rengiyle temizlenir
  const ground = new THREE.Mesh(new THREE.CircleGeometry(150000, 64), new THREE.MeshStandardMaterial({ color: '#ece7df', roughness: 0.92, metalness: 0 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -1; ground.updateMatrix(); ground.matrixAutoUpdate = false;
  const key = new THREE.RectAreaLight('#fff6ea', 4.2, 3000, 3000);
  const sun = new THREE.DirectionalLight('#fff3e2', 1.1);
  scene.add(ground, key, sun, sun.target);
  return { scene, proxies: new Map(), ground, key, sun, env };
}
/** Canlı sahneden vekil ağları eşitler; özet (hash) döner. apply=false → yalnız özet. */
const _box = new THREE.Box3(), _b = new THREE.Box3();
function scan(live: THREE.Scene, rig: Rig | null, apply: boolean): number {
  let h = 17;
  const mix = (x: number) => { h = (Math.imul(h, 31) + (x | 0)) | 0; };
  const seen = apply ? new Set<THREE.Mesh>() : null;
  _box.makeEmpty();
  const visit = (o: THREE.Object3D) => {
    if (!o.visible) return;
    const mesh = o as THREE.Mesh & { isLine2?: boolean; isLineSegments2?: boolean };
    if (mesh.isMesh && !mesh.isLine2 && !mesh.isLineSegments2) {
      const geo = mesh.geometry as THREE.BufferGeometry & { isInstancedBufferGeometry?: boolean };
      const pos = geo?.getAttribute?.('position');
      if (pos && !geo.isInstancedBufferGeometry && pos.count >= 3) {
        const srcMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const mats = srcMats.map(rtMaterial);
        if (mats.some(Boolean)) {
          mix(mesh.id); mix(geo.id); mix(pos.version); mix(geo.index?.version ?? 0);
          const e = mesh.matrixWorld.elements;
          for (let i = 0; i < 16; i++) mix(Math.round(e[i] * (i >= 12 ? 1 : 1000)));
          for (const m0 of srcMats) {
            const m = (m0.userData?.rtBase as THREE.Material | undefined) ?? m0, a = m as AnyMat;
            mix(m.id); mix(a.color ? a.color.getHex() : 0); mix(Math.round(m.opacity * 100));   // emissive (vurgu) bilerek dışarıda
          }
          if (apply && rig && seen) {
            let p = rig.proxies.get(mesh);
            if (!p) { p = new THREE.Mesh(); p.matrixAutoUpdate = false; rig.proxies.set(mesh, p); rig.scene.add(p); }
            p.geometry = cleanGeo(geo);
            p.material = Array.isArray(mesh.material) ? mats.map(x => x ?? HIDDEN) : (mats[0] ?? HIDDEN);
            p.matrix.copy(mesh.matrixWorld); p.matrixWorld.copy(mesh.matrixWorld);
            seen.add(mesh);
            if (!geo.boundingBox) geo.computeBoundingBox();
            if (geo.boundingBox) _box.union(_b.copy(geo.boundingBox).applyMatrix4(mesh.matrixWorld));
          }
        }
      }
    }
    for (const c of o.children) visit(c);
  };
  visit(live);
  if (apply && rig && seen) {
    for (const [src, p] of rig.proxies) if (!seen.has(src)) { rig.scene.remove(p); rig.proxies.delete(src); }
    placeLights(rig);
  }
  return h;
}
/** Işık panosu sahnenin üstüne, sağ öne; ölçüsü sahneye göre. */
function placeLights(rig: Rig) {
  const b = _box.isEmpty() ? new THREE.Box3(new THREE.Vector3(-600, 0, -600), new THREE.Vector3(600, 2200, 600)) : _box;
  const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
  const span = Math.max(1500, s.x, s.z, s.y * 0.8);
  rig.key.width = rig.key.height = span * 1.1;
  rig.key.position.set(c.x + span * 0.35, b.max.y + span * 0.9, c.z + span * 0.55);
  rig.key.lookAt(c.x, b.min.y, c.z);
  rig.sun.position.set(c.x + span, b.max.y + span * 1.6, c.z + span * 1.2);
  rig.sun.target.position.copy(c);
  rig.key.updateMatrixWorld(); rig.sun.updateMatrixWorld(); rig.sun.target.updateMatrixWorld();
}

/** Sahne içi katman: kip RENDER iken ekranı path tracer ile çizer. */
export const RenderLayer: React.FC = () => {
  const on = useAppStore(s => s.viewMode) === ViewMode.RENDER;
  return on ? <Tracer /> : null;
};

/* TEK İZLEYİCİ (singleton). Kip kapanınca path tracer YOK EDİLMEZ, yalnız çizim durur.
   Neden: Windows / ANGLE (D3D) üzerinde iz gölgelendiricisinin derlenmesi saniyeler sürer ve GPU sürecinde yürür. Kip kapanırken
   derleme / iz işi sürerken program ve dokular silinince (dispose) GPU süreci kilitleniyor → bütün tarayıcı (diğer sekmeler dahil)
   donuyordu. Artık çıkışta GPU'ya hiçbir silme komutu gitmez; tekrar açılışta aynı izleyici kullanılır (yeniden derleme de yok). */
type Shared = { gl: THREE.WebGLRenderer; pt: WebGLPathTracer; rig: Rig };
let SHARED: Shared | null = null;
let LOADING: Promise<Shared | null> | null = null;
function getTracer(gl: THREE.WebGLRenderer, scene: THREE.Scene): Promise<Shared | null> {
  if (SHARED && SHARED.gl === gl) return Promise.resolve(SHARED);
  if (SHARED && SHARED.gl !== gl) SHARED = null;              // tuval yeniden kuruldu: eski bağlam tuvalle birlikte gitti, dokunma
  if (LOADING) return LOADING;
  LOADING = import('three-gpu-pathtracer').then(lib => {
    const pt = new lib.WebGLPathTracer(gl);
    pt.bounces = 4;
    pt.filterGlossyFactor = 0.5;
    pt.renderDelay = 80;
    pt.minSamples = 2;
    pt.fadeDuration = 350;
    pt.dynamicLowRes = true;
    pt.lowResScale = 0.2;
    // Bir karede GPU'ya giden iş küçük tutulur (3×3 karo, ≈1,3 MP üstü çözünürlük kısılır): uzun tek bir çizim çağrısı
    // tarayıcının ortak GPU sürecini tıkar, diğer sekmeler de donar.
    const px = gl.domElement.width * gl.domElement.height;
    pt.renderScale = Math.min(1, Math.sqrt(1.3e6 / Math.max(1, px)));
    pt.tiles.set(3, 3);
    SHARED = { gl, pt, rig: makeRig(lib.GradientEquirectTexture as never) };
    pt.rasterizeSceneCallback = (_s, cam) => gl.render(scene, cam);   // derleme sürerken: canlı sahnenin normal görüntüsü
    return SHARED;
  }).finally(() => { LOADING = null; });
  return LOADING;
}

const Tracer: React.FC = () => {
  const gl = useThree(s => s.gl), scene = useThree(s => s.scene);
  const st = useRef<{ pt: WebGLPathTracer | null; rig: Rig | null; hash: number; cam: THREE.Camera | null; camSig: number[]; nextScan: number; dirty: boolean; failed: boolean; shown: number }>({
    pt: null, rig: null, hash: 0, cam: null, camSig: [], nextScan: 0, dirty: true, failed: false, shown: 0,
  });

  // Kurulum: kütüphane yalnız bu kip ilk açıldığında yüklenir (ana paket büyümesin).
  useEffect(() => {
    let alive = true;
    const s = st.current;
    setStatus({ phase: 'loading', samples: 0, note: '' });
    getTracer(gl, scene).then(sh => {
      if (!alive || !sh) return;
      s.pt = sh.pt; s.rig = sh.rig; s.dirty = true; s.camSig = []; s.cam = null;
    }).catch(err => {
      console.warn('[render] path tracer kurulamadı:', err);
      s.failed = true;
      setStatus({ phase: 'failed', note: 'GPU path tracing is not available on this device' });
    });
    const prevClear = gl.getClearColor(new THREE.Color()), prevAlpha = gl.getClearAlpha(), prevExposure = gl.toneMappingExposure;
    gl.toneMappingExposure = prevExposure * EXPOSURE;
    return () => {
      alive = false;
      // Yalnız CPU tarafı: vekiller bırakılır (silinen parçaların geometrisi tutulmasın); GPU kaynakları olduğu gibi kalır.
      if (s.rig) { for (const p of s.rig.proxies.values()) s.rig.scene.remove(p); s.rig.proxies.clear(); }
      s.pt = null; s.rig = null; s.cam = null; s.hash = 0;
      gl.setRenderTarget(null);
      gl.setClearColor(prevClear, prevAlpha);
      gl.toneMappingExposure = prevExposure;
      setStatus({ phase: 'off', samples: 0, note: '' });
    };
  }, [gl, scene]);

  useFrame((state) => {
    const s = st.current, { camera } = state;
    const pt = s.pt, rig = s.rig;
    if (!pt || !rig || s.failed) { gl.render(scene, camera); return; }   // yedek: normal görüntü
    try {
      const now = performance.now();
      let reset = false;
      if (s.dirty || now >= s.nextScan) {
        s.nextScan = now + SCAN_MS;
        scene.updateMatrixWorld();
        const h = scan(scene, null, false);
        if (s.dirty || h !== s.hash) {
          setStatus({ phase: 'building' });
          scan(scene, rig, true);
          pt.setScene(rig.scene, camera);
          s.hash = h; s.cam = camera; s.dirty = false; reset = true;
        }
      }
      if (camera !== s.cam) { pt.setCamera(camera); s.cam = camera; reset = true; }   // perspektif ↔ ortografik geçişinde kamera nesnesi değişir
      // Kamera: matris / projeksiyon değiştiyse örnekler sıfırlanır (hareket boyunca düşük çözünürlüklü iz).
      const e = camera.matrixWorld.elements, pe = camera.projectionMatrix.elements, sig = s.camSig;
      let moved = sig.length !== 32;
      for (let i = 0; i < 16 && !moved; i++) moved = Math.abs(sig[i] - e[i]) > 1e-6 || Math.abs(sig[16 + i] - pe[i]) > 1e-9;
      if (moved) { s.camSig = [...e, ...pe]; if (!reset) pt.updateCamera(); }
      pt.pausePathTracing = pt.samples >= MAX_SAMPLES;
      gl.setRenderTarget(null);
      gl.setClearColor(BG, 1);
      gl.clear();
      pt.renderSample();
      const n = Math.floor(pt.samples);
      if (n >= MAX_SAMPLES) setStatus({ phase: 'done', samples: n });
      else if (reset || moved || now - s.shown > 250) { s.shown = now; setStatus({ phase: 'tracing', samples: n }); }   // rozet saniyede ~4 kez
    } catch (err) {
      console.warn('[render] path tracing hatası, normal görünüme düşülüyor:', err);
      s.failed = true;
      setStatus({ phase: 'failed', note: 'Render failed — showing the normal view' });
      gl.render(scene, camera);
    }
  }, 1);
  return null;
};

// ── rozet (görüntünün üst ortası; alt kenar durum / komut çubuklarının altında kalır) ──
const BADGE_CSS = `
@keyframes yagoRtDot{0%,100%{opacity:.35;transform:scale(.75)}50%{opacity:1;transform:scale(1)}}
@keyframes yagoRtIn{from{opacity:0}to{opacity:1}}`;
export const RenderBadge: React.FC = () => {
  const on = useAppStore(s => s.viewMode) === ViewMode.RENDER;
  const { phase, samples, note } = useRenderStatus();
  if (!on || phase === 'off') return null;
  const busy = phase === 'loading' || phase === 'building' || phase === 'tracing';
  const dot = phase === 'failed' ? '#b91c1c' : phase === 'done' ? '#15803d' : '#ea580c';
  const label = phase === 'loading' ? 'Preparing render engine' : phase === 'building' ? 'Updating scene' : phase === 'failed' ? note
    : phase === 'done' ? 'Converged' : 'Refining';
  const pct = Math.min(1, samples / MAX_SAMPLES);
  return (
    <div style={{
      position: 'absolute', left: '50%', top: 12, transform: 'translateX(-50%)', zIndex: 5, pointerEvents: 'none', display: 'flex', alignItems: 'center', gap: 9,
      padding: '6px 11px 6px 10px', borderRadius: 999, background: 'rgba(253,252,250,0.92)', border: '1px solid #e7e2da',
      boxShadow: '0 1px 2px rgba(41,37,36,0.06), 0 4px 14px rgba(41,37,36,0.06)', fontFamily: UI_FONT, fontSize: 11.5, color: '#44403c',
      animation: 'yagoRtIn .22s ease-out', backdropFilter: 'blur(6px)',
    }}>
      <style>{BADGE_CSS}</style>
      <span style={{ width: 7, height: 7, borderRadius: 99, background: dot, animation: busy ? 'yagoRtDot 1.1s ease-in-out infinite' : undefined }} />
      <span style={{ fontWeight: 600, color: '#292524' }}>Realtime render</span>
      <span style={{ color: '#a8a29e' }}>·</span>
      <span>{label}</span>
      {(phase === 'tracing' || phase === 'done') && <>
        <span style={{ width: 54, height: 3, borderRadius: 3, background: '#ece7df', overflow: 'hidden' }}>
          <span style={{ display: 'block', height: '100%', width: `${pct * 100}%`, background: dot, transition: 'width .3s' }} />
        </span>
        <span style={{ fontFamily: MONO_FONT, fontSize: 10.5, color: '#78716c', minWidth: 30, textAlign: 'right' }}>{samples}</span>
      </>}
    </div>
  );
};
