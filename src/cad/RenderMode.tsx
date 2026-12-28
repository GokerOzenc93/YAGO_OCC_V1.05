import * as THREE from 'three';
import React, { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { useFrame, useThree } from '@react-three/fiber';
import type { WebGLPathTracer } from 'three-gpu-pathtracer';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import type { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import type { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import type { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { useAppStore, ViewMode } from './store';
import { UI_FONT, MONO_FONT } from './Ui';
import { wallCollisionSegments } from './Space';

/* GERÇEK ZAMANLI RENDER (Realtime render) — dördüncü görünüm kipi: render'lı sahnenin içinde gezme.

   ÜÇ KATMAN
   1. GEZERKEN — gerçekçi raster. Kamera hareket ettiği sürece sahne normal GPU çizimiyle, ama render ışığıyla gösterilir: güneş
      (yumuşak gölge haritası) + gökyüzü ortam ışığı + temas gölgesi (GTAO) + hafif ışık taşması (bloom) + 4× kenar yumuşatma.
      Akıcıdır; kare süresi uzarsa kalite kendiliğinden kademe düşer (bloom kapanır → AO yarı çözünürlük → AO kapanır).
   2. DURUNCA — ışın izleme. Kamera ~0,4 sn durunca three-gpu-pathtracer aynı sahneyi arka planda izler; yeterli örnek birikince
      raster görüntünün üstüne yumuşakça geçer (dolaylı ışık, gerçek yansıma, yumuşak gökyüzü gölgesi). Kıpırdayınca yeniden 1. katman.
   3. YÜRÜME — göz hizasından (1,60 m) W A S D / ok tuşları + sürükleyerek bakış; duvarlardan geçilmez; dokunmatikte ekran joystick'i.

   İKİ KATMAN AYNI SAHNEYİ ÇİZER (iz sahnesi): canlı sahne doğrudan çizilmez. Her karede görünür ve "gerçek" (fiziksel) ağlar seçilip
   ayrı bir sahneye vekil ağ olarak konur (temizlenmiş geometri, dünya matrisi kopyası). Çizgiler (Line2), tarama / seçim kaplamaları,
   gölge düzlemi, saydam gövde kutuları ve yardımcı işaretler dışarıda kalır; Lambert / Phong malzemeler fiziksel malzemeye çevrilir.
   Işık iz sahnesine aittir: güneş + gökyüzü (hem ortam ışığı hem arka plan) + sonsuza yakın açık tonlu zemin. Böylece raster ile
   ışın izleme arasında geçişte sahne "zıplamaz".

   Çizim sırası: bu katman useFrame önceliği 1 ile ekranı kendisi çizer; görünüş küpü (GizmoHelper) bu kipte önceliği 2 alır ve yalnız
   kendi HUD'unu üstüne basar. Işın izleme kurulamazsa kip raster katmanıyla çalışmayı sürdürür; o da kurulamazsa normal görünüm çizilir. */

/* NETLEŞME (Goker, 18 Ara 2026: "kamerayı sabit bırakıp beklesem bile görüntü pütürlü ve bulanık, netleşmiyor; ne kadar beklersem o kadar
   fotoğraf kalitesinde olsun"). Bulanıklığın kökü: ışın izleme ekranın ~1,3 MP'lik küçültülmüş kopyasında yapılıp büyütülüyordu (yüksek DPI
   ekranda %50–65 ölçek), dokular 1024 px'e indiriliyordu, kontur tamponu da raster tavanında kalıyordu. Pütürün kökü: 640 örnekte durmak
   (iç mekânda pencereden gelen ışık bu sayıda temizlenmez). Şimdi: tam çözünürlük (iş karolara bölünür, kare kısa kalır), 2048 px doku,
   tam çözünürlük kontur; örnek tavanı 8192 (gürültü √n ile düşer: 640 → 8192 ≈ 3,6 kat temiz); erken örneklerde kenar koruyan gürültü
   süzgeci, örnek arttıkça zayıflar ve ~1000 örnekte tamamen kalkar — beklendikçe görüntü süzgeçsiz, ham ışın izleme kalitesine ulaşır. */
const MAX_SAMPLES = 8192;         // bu kadar örnekten sonra izleme durur (GPU boşuna çalışmasın); kamera / sahne değişince yeniden başlar
const TILE_PX = 0.45e6;           // bir karede izlenen karonun piksel bütçesi (büyük ekranda daha çok karo: kare süresi kısa kalır)
const MIN_SAMPLES = 14;           // ışın izleme bu kadar örnek biriktirmeden görünmez (gürültülü ilk kareler gösterilmez)
const SETTLE_MS = 380;            // kamera / sahne bu kadar durunca ışın izleme başlar
const EXPOSURE = 1.0;
const EYE = 1600, BODY_R = 260, WALK_SPEED = 1500, RUN_SPEED = 3400, WALK_FOV = 66;
const PX_CAP = [2.1e6, 1.8e6, 1.6e6, 1.6e6];   // raster tampon piksel üst sınırı (kalite kademesi 0…3)
const EDGE_PX_CAP = 8.4e6;                      // kontur tamponu: ekran çözünürlüğünde (4K'ya kadar) — çizgiler bulanık büyütülmesin
/** Gürültü süzgecinin gücü (piksel yarıçapı): ilk örneklerde ~2,6, 1000 örnek civarında sıfır. */
const denoiseSigma = (n: number) => (n < 1 ? 0 : Math.max(0, 2.6 * Math.sqrt(16 / Math.max(16, n)) - 0.33));

// ── durum (rozet + yürüme) ──
type RenderStatus = { phase: 'off' | 'loading' | 'live' | 'refining' | 'done' | 'failed'; samples: number; note: string; walk: boolean; tracer: boolean };
export const useRenderStatus = create<RenderStatus>(() => ({ phase: 'off', samples: 0, note: '', walk: false, tracer: true }));
const setStatus = (p: Partial<RenderStatus>) => {
  const s = useRenderStatus.getState();
  if (Object.entries(p).some(([k, v]) => s[k as keyof RenderStatus] !== v)) useRenderStatus.setState(p);
};

// ── malzeme dönüşümü ──
type AnyMat = THREE.Material & {
  color?: THREE.Color; map?: THREE.Texture | null; emissive?: THREE.Color; emissiveIntensity?: number; shininess?: number;
  isMeshStandardMaterial?: boolean; isMeshLambertMaterial?: boolean; isMeshPhongMaterial?: boolean; isMeshToonMaterial?: boolean;
};
const CONVERTED = new WeakMap<THREE.Material, THREE.MeshStandardMaterial>(), TWINS = new WeakMap<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
const HIDDEN = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0 });
/** null → bu malzemeli ağ izlenmez (yardımcı / kaplama / neredeyse saydam). */
export function rtMaterial(src: THREE.Material): THREE.Material | null {
  const base = src.userData?.rtBase as THREE.Material | undefined;   // vurgu kopyası → temel malzeme (ör. seçili duvar)
  if (base) return rtMaterial(base);
  const m = src as AnyMat;
  if (!m.visible || m.colorWrite === false || m.depthTest === false) return null;
  if (m.transparent && m.opacity < 0.3) return null;
  if (m.isMeshStandardMaterial) {
    // Standart / fiziksel malzeme olduğu gibi kullanılır (metal, duvar…). Kendi ortam haritasını taşıyanlar (ör. mekân zemini: dolu
    // görünüşün stüdyo ışığı) render'da gökyüzüyle aydınlanmalı → ortam haritasız eşi kullanılır; dokular ortaktır.
    const sm = m as unknown as THREE.MeshStandardMaterial;
    if (!sm.envMap) return m;
    let twin = TWINS.get(sm);
    if (!twin) {
      const ud = sm.userData; sm.userData = {};                 // clone userData'yı JSON'a çevirir: içindeki malzeme bağları bozulmasın
      twin = sm.clone(); sm.userData = ud;
      twin.envMap = null; twin.envMapIntensity = 1;
      TWINS.set(sm, twin);
    }
    if (twin.map !== sm.map || twin.aoMap !== sm.aoMap || twin.normalMap !== sm.normalMap || twin.roughnessMap !== sm.roughnessMap) {
      twin.map = sm.map; twin.aoMap = sm.aoMap; twin.normalMap = sm.normalMap; twin.roughnessMap = sm.roughnessMap; twin.needsUpdate = true;
    }
    twin.color.copy(sm.color); twin.opacity = sm.opacity; twin.aoMapIntensity = sm.aoMapIntensity;
    return twin;
  }
  if (!(m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial)) return null;   // Basic / Shader / Shadow / Line…
  let out = CONVERTED.get(m);
  if (!out) { out = new THREE.MeshStandardMaterial(); CONVERTED.set(m, out); }
  out.color.copy(m.color ?? WHITE);
  if (out.map !== (m.map ?? null) || out.vertexColors !== m.vertexColors) out.needsUpdate = true;   // doku / köşe rengi sonradan geldi → gölgelendirici yenilenir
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
/** Vekiller: anahtar kaynak ağ; örneklemeli ağda (InstancedMesh — bağlayıcılar) her örnek ayrı vekil, anahtar `uuid#i`. */
type Rig = { scene: THREE.Scene; proxies: Map<THREE.Mesh | string, THREE.Mesh>; ground: THREE.Mesh; sun: THREE.DirectionalLight; sky: THREE.Texture };
type SkyTex = THREE.DataTexture & { generationCallback: ((polar: THREE.Spherical, uv: THREE.Vector2, coord: THREE.Vector2, color: THREE.Color) => void) | null; update(): void };
const SUN_DIR = new THREE.Vector3(1, 1.55, 1.2).normalize();
function makeRig(Sky: new (w?: number, h?: number) => SkyTex): Rig {
  const scene = new THREE.Scene();
  // Gökyüzü: ufukta parlak sıcak beyaz pus, tepeye doğru çok açık mavi; ufkun altı zemin tonu. Hem ortam ışığı hem arka plan.
  // Değerler ortam IŞIĞI içindir (güneşe göre dengeli: gölgeler okunur); arka planda aynı doku `backgroundIntensity` ile parlatılır.
  const sky = new Sky(256, 128), zen = new THREE.Color(0.84, 0.91, 1.0).multiplyScalar(0.8), hor = new THREE.Color(1, 0.985, 0.96).multiplyScalar(0.95);
  const low = new THREE.Color(0.66, 0.63, 0.59).multiplyScalar(0.6);
  sky.generationCallback = (polar, _uv, _c, color) => {
    const up = Math.cos(polar.phi);
    if (up >= 0) color.lerpColors(hor, zen, Math.pow(up, 0.5)); else color.lerpColors(hor, low, Math.min(1, -up * 9));
  };
  sky.update();
  scene.environment = sky; scene.background = sky; scene.backgroundIntensity = 1.8;
  // Yalnız ışın izleme okur (three 0.162 rasteri bu alanı tanımaz): kapalı hacimlerde iz, rastere göre koyu kalmasın.
  (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity = 1.2;
  const ground = new THREE.Mesh(new THREE.CircleGeometry(150000, 64), new THREE.MeshStandardMaterial({ color: '#e6e1d9', roughness: 0.95, metalness: 0 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -15;   // mekân zemini (y = 0, derinlikte geri itilmiş) rasterde bu düzlemin önünde kalsın ground.updateMatrix(); ground.updateMatrixWorld(); ground.matrixAutoUpdate = false;
  ground.receiveShadow = true;
  const sun = new THREE.DirectionalLight('#fff4e6', 3.4);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 6;
  scene.add(ground, sun, sun.target);
  return { scene, proxies: new Map(), ground, sun, sky };
}
/** Canlı sahneden vekil ağları eşitler; özet (hash) döner — geometri / malzeme / matris değişince özet değişir. */
const _box = new THREE.Box3(), _b = new THREE.Box3(), _sph = new THREE.Sphere(), _im = new THREE.Matrix4(), _wm = new THREE.Matrix4();
function sync(live: THREE.Scene, rig: Rig): number {
  let h = 17;
  const mix = (x: number) => { h = (Math.imul(h, 31) + (x | 0)) | 0; };
  const seen = new Set<THREE.Mesh | string>();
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
          mix(mesh.id); mix(geo.id); mix((pos as THREE.BufferAttribute).version ?? 0); mix(geo.index?.version ?? 0);
          const e = mesh.matrixWorld.elements;
          for (let i = 0; i < 16; i++) mix(Math.round(e[i] * (i >= 12 ? 1 : 1000)));
          for (const m0 of srcMats) {
            const m = (m0.userData?.rtBase as THREE.Material | undefined) ?? m0, a = m as AnyMat;
            mix(m.id); mix(a.color ? a.color.getHex() : 0); mix(Math.round(m.opacity * 100));   // emissive (vurgu) bilerek dışarıda
          }
          const inst = mesh as unknown as THREE.InstancedMesh, n = inst.isInstancedMesh ? inst.count : 1;
          if (inst.isInstancedMesh) mix(inst.instanceMatrix.version);
          if (!geo.boundingBox) geo.computeBoundingBox();
          for (let i = 0; i < n; i++) {
            const key = inst.isInstancedMesh ? `${mesh.uuid}#${i}` : mesh;
            if (inst.isInstancedMesh) { inst.getMatrixAt(i, _im); _wm.multiplyMatrices(mesh.matrixWorld, _im); } else _wm.copy(mesh.matrixWorld);
            let p = rig.proxies.get(key);
            if (!p) { p = new THREE.Mesh(); p.matrixAutoUpdate = false; p.castShadow = p.receiveShadow = true; rig.proxies.set(key, p); rig.scene.add(p); }
            p.geometry = cleanGeo(geo);
            p.material = Array.isArray(mesh.material) ? mats.map(x => x ?? HIDDEN) : (mats[0] ?? HIDDEN);
            p.matrix.copy(_wm); p.matrixWorld.copy(_wm);
            seen.add(key);
            if (geo.boundingBox) _box.union(_b.copy(geo.boundingBox).applyMatrix4(_wm));
          }
        }
      }
    }
    for (const c of o.children) visit(c);
  };
  visit(live);
  for (const [src, p] of rig.proxies) if (!seen.has(src)) { rig.scene.remove(p); rig.proxies.delete(src); }
  return h;
}
/** Güneş sahnenin sağ-ön-üstünde; gölge kamerası sahneyi tam saracak kadar. */
function placeSun(rig: Rig) {
  const b = _box.isEmpty() ? _b.set(new THREE.Vector3(-600, 0, -600), new THREE.Vector3(600, 2200, 600)) : _box;
  b.getBoundingSphere(_sph);
  const R = Math.max(800, _sph.radius * 1.08), d = R * 3, sun = rig.sun, cam = sun.shadow.camera;
  sun.target.position.copy(_sph.center);
  sun.position.copy(_sph.center).addScaledVector(SUN_DIR, d);
  cam.left = -R; cam.right = R; cam.top = R; cam.bottom = -R; cam.near = d - R * 1.05; cam.far = d + R * 1.05;
  cam.updateProjectionMatrix();
  sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
}

// ── 1. katman: gerçekçi raster (three'nin kendi son-işlem geçişleri; ek paket yok) ──
type Raster = {
  composer: EffectComposer; rp: RenderPass; gtao: GTAOPass; bloom: UnrealBloomPass; quad: FullScreenQuad; copy: THREE.ShaderMaterial;
  w: number; h: number; tier: number; applied: number; at: number;
  rig: Rig; edges: Edges;
};
/* KONTUR — her iki katmanın da üstüne ince, KESİNTİSİZ hat çizgisi.
   Goker (18 Ara 2026, 2. tur: "render alırken çizgiler kesik kesik görünüyor; renderda daha net, kusursuz, kaliteli görünsün"). Kök: kontur
   ekran uzayında, kenar yumuşatmasız (en yakın komşu) normal + derinlik tamponundan 1 piksellik eşikle ÇIKARILIYORDU → eğik kenarda
   basamak basamak kopan tireler, uzakta eşik altına düşüp kaybolan parçalar. Şimdi çizgiler TÜRETİLMEZ: sahnenin GERÇEK kenar çizgileri
   (panel kenarı, duvar hattı — canlı sahnede `userData.rtEdge` işaretli Line2) vektör olarak, çok örnekli (MSAA) bir tampona, vekil sahnenin
   derinliğine göre gizlenerek (arkada kalan kenar çizilmez) çizilir; tampon görüntünün (raster ya da ışın izleme) üstüne basılır.
   Sonuç: kenar yumuşatmalı, her çözünürlükte keskin, kopuksuz çizgi. Tampon yalnız kamera / sahne / boyut değişince yeniden çizilir. */
type Edges = {
  rt: THREE.WebGLRenderTarget; depthMat: THREE.MeshBasicMaterial; scene: THREE.Scene; lines: Map<THREE.Object3D, THREE.Object3D>;
  mat: (THREE.Material & { linewidth: number; resolution: THREE.Vector2 }) | null; quad: FullScreenQuad; comp: THREE.ShaderMaterial; hash: number; drawn: boolean;
  /** ince çizgi malzemeleri (renk → malzeme) */ fine: Map<number, THREE.LineBasicMaterial>;
};
const EDGE_OPACITY = 0.55, EDGE_WIDTH = 1.15, EDGE_COLOR = new THREE.Color('#2a2420'), FINE_OPACITY = 0.26;   // ince çizgi (kapak formu detayı): belli belirsiz
function makeEdges(L: PostLibs, gl: THREE.WebGLRenderer): Edges {
  // 4× MSAA, 8 bit: çizgi için yeterli kenar yumuşatma; yarım-kayan nokta / 8 örnek tam çözünürlükte GPU belleğini boşa katlıyordu.
  const rt = new THREE.WebGLRenderTarget(2, 2, { samples: Math.max(0, Math.min(4, gl.capabilities.maxSamples || 0)), type: THREE.UnsignedByteType });
  // Derinlik ön geçişi: renk yazılmaz, yüzeyler çok az geri itilir → yüzeyin tam üstündeki kenar çizgisi derinlik testinden geçer.
  const depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
  // Tampon ön-çarpımlı (premultiplied) renk tutar; ekrana sRGB'ye çevrilerek basılır.
  const comp = new THREE.ShaderMaterial({
    uniforms: { map: { value: rt.texture } }, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D map; varying vec2 vUv;
      void main(){ vec4 c = texture2D(map, vUv); if (c.a < 0.002) discard; gl_FragColor = vec4(pow(c.rgb / c.a, vec3(1.0 / 2.2)) * c.a, c.a); }`,
  });
  return { rt, depthMat, scene: new THREE.Scene(), lines: new Map(), mat: null, quad: new L.FullScreenQuad(comp), comp, hash: NaN, drawn: false, fine: new Map() };
}
/** Canlı sahnedeki işaretli kenar çizgilerini (Line2) kontur sahnesine eşitler; özet döner. Geometri ortaktır (kopya yok). */
function syncEdgeLines(live: THREE.Scene, ed: Edges): number {
  let h = 29;
  const mix = (x: number) => { h = (Math.imul(h, 31) + (x | 0)) | 0; };
  const seen = new Set<THREE.Object3D>();
  const visit = (o: THREE.Object3D) => {
    if (!o.visible) return;
    const l = o as THREE.Mesh & { isLineSegments2?: boolean };
    if (l.isLineSegments2 && o.userData?.rtEdge && l.geometry) {
      const src = l.material as THREE.Material;
      if (!ed.mat) {
        // Malzeme, canlı çizginin kendi sınıfından kurulur (drei / three-stdlib LineMaterial) → ek içe aktarma yok.
        const M = src.constructor as new (p: object) => NonNullable<Edges['mat']>;
        ed.mat = new M({ color: EDGE_COLOR, linewidth: EDGE_WIDTH, transparent: true, opacity: EDGE_OPACITY, depthTest: true, depthWrite: false, toneMapped: false });
      }
      let p = ed.lines.get(o);
      if (!p) {
        const C = o.constructor as new (g: THREE.BufferGeometry, m: THREE.Material) => THREE.Object3D;
        p = new C(l.geometry, ed.mat); p.matrixAutoUpdate = false; p.frustumCulled = false; ed.lines.set(o, p); ed.scene.add(p);
      }
      (p as THREE.Mesh).geometry = l.geometry;
      p.matrix.copy(o.matrixWorld); p.matrixWorld.copy(o.matrixWorld);
      mix(l.geometry.id); const e = o.matrixWorld.elements; for (let i = 0; i < 16; i++) mix(Math.round(e[i] * (i >= 12 ? 1 : 1000)));
      seen.add(o);
    }
    // İNCE çizgi (kapak formunun detay çizgileri — `userData.rtFine` işaretli LineSegments): tek piksel, kendi rengi, belli belirsiz.
    const fl = o as THREE.LineSegments & { isLineSegments?: boolean };
    if (fl.isLineSegments && !l.isLineSegments2 && o.userData?.rtFine && fl.geometry?.getAttribute('position')?.count) {
      const hex = ((fl.material as THREE.LineBasicMaterial).color?.getHex?.() ?? 0x2e261f);
      let fm = ed.fine.get(hex);
      if (!fm) { fm = new THREE.LineBasicMaterial({ color: hex, transparent: true, opacity: FINE_OPACITY, depthTest: true, depthWrite: false, toneMapped: false }); ed.fine.set(hex, fm); }
      let p = ed.lines.get(o) as THREE.LineSegments | undefined;
      if (!p) { p = new THREE.LineSegments(fl.geometry, fm); p.matrixAutoUpdate = false; p.frustumCulled = false; ed.lines.set(o, p); ed.scene.add(p); }
      p.geometry = fl.geometry; p.material = fm;
      p.matrix.copy(o.matrixWorld); p.matrixWorld.copy(o.matrixWorld);
      mix(fl.geometry.id); mix(hex); const e = o.matrixWorld.elements; for (let i = 0; i < 16; i++) mix(Math.round(e[i] * (i >= 12 ? 1 : 1000)));
      seen.add(o);
    }
    for (const c of o.children) visit(c);
  };
  visit(live);
  for (const [src, p] of ed.lines) if (!seen.has(src)) { ed.scene.remove(p); ed.lines.delete(src); }
  return h;
}
/** Kontur tamponu: vekil sahnenin derinliği (renksiz) + kenar çizgileri, çok örnekli hedefe. */
function drawEdgeBuffer(r: Raster, gl: THREE.WebGLRenderer, camera: THREE.Camera) {
  const ed = r.edges, sc = r.rig.scene, bg = sc.background, prevClear = gl.getClearColor(new THREE.Color()), prevAlpha = gl.getClearAlpha(), auto = gl.autoClear;
  const cw = gl.domElement.width, ch = gl.domElement.height, k = Math.min(1, Math.sqrt(EDGE_PX_CAP / Math.max(1, cw * ch)));
  const w = Math.max(2, Math.round(cw * k)), h = Math.max(2, Math.round(ch * k));
  if (ed.rt.width !== w || ed.rt.height !== h) ed.rt.setSize(w, h);
  gl.setRenderTarget(ed.rt); gl.setClearColor(0x000000, 0); gl.clear(true, true, false);
  if (ed.lines.size) {
    sc.background = null; sc.overrideMaterial = ed.depthMat; r.rig.ground.visible = false;
    gl.autoClear = false;
    gl.render(sc, camera);
    sc.background = bg; sc.overrideMaterial = null; r.rig.ground.visible = true;
    // Çizgi kalınlığı tampon pikseli cinsinden: ekranda ~1,15 CSS pikseli (yüksek DPI ekranda da aynı incelik).
    if (ed.mat) { ed.mat.resolution.set(w, h); ed.mat.linewidth = Math.max(1, EDGE_WIDTH * gl.getPixelRatio() * k); }
    gl.render(ed.scene, camera);
  }
  gl.autoClear = auto;
  gl.setClearColor(prevClear, prevAlpha); gl.setRenderTarget(null);
  ed.drawn = true;
}
/** Konturu ekrandaki son görüntünün (raster ya da ışın izleme) üstüne basar. */
function drawEdges(r: Raster, gl: THREE.WebGLRenderer) {
  if (!r.edges.drawn || !r.edges.lines.size) return;
  const auto = gl.autoClear;
  gl.setRenderTarget(null); gl.autoClear = false;
  r.edges.quad.render(gl);
  gl.autoClear = auto;
}
type PostLibs = {
  EffectComposer: typeof import('three/examples/jsm/postprocessing/EffectComposer.js').EffectComposer;
  RenderPass: typeof import('three/examples/jsm/postprocessing/RenderPass.js').RenderPass;
  GTAOPass: typeof import('three/examples/jsm/postprocessing/GTAOPass.js').GTAOPass;
  UnrealBloomPass: typeof import('three/examples/jsm/postprocessing/UnrealBloomPass.js').UnrealBloomPass;
  OutputPass: typeof import('three/examples/jsm/postprocessing/OutputPass.js').OutputPass;
  FullScreenQuad: typeof import('three/examples/jsm/postprocessing/Pass.js').FullScreenQuad;
};
function makeRaster(gl: THREE.WebGLRenderer, rig: Rig, L: PostLibs): Raster {
  const cam = new THREE.PerspectiveCamera();
  const composer = new L.EffectComposer(gl, new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 }));
  composer.renderToScreen = false;                              // sonuç bir tamponda kalır; ekrana `blit` basar (kamera dururken yeniden çizilmez)
  const rp = new L.RenderPass(rig.scene, cam);
  // Temas gölgesi: ölçüler mm → yarıçap / kalınlık mm cinsinden.
  const gtao = new L.GTAOPass(rig.scene, cam, 2, 2);
  gtao.updateGtaoMaterial({ radius: 360, distanceExponent: 1.5, thickness: 180, distanceFallOff: 1, scale: 1.3, samples: 12 });   // kalınlık küçük: öndeki parça arkadaki duvara hale düşürmesin
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 260, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  gtao.blendIntensity = 1;
  const bloom = new L.UnrealBloomPass(new THREE.Vector2(2, 2), 0.13, 0.55, 1.05);
  composer.addPass(rp); composer.addPass(gtao); composer.addPass(bloom); composer.addPass(new L.OutputPass());
  const copy = new THREE.ShaderMaterial({
    uniforms: { map: { value: null } }, depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(map, vUv).rgb, 1.0); }',
  });
  return { composer, rp, gtao, bloom, quad: new L.FullScreenQuad(copy), copy, w: 0, h: 0, tier: 0, applied: -1, at: 0, rig, edges: makeEdges(L, gl) };
}
/** Tampon ölçüsü / kalite kademesi değiştiyse uygular; true → yeniden çizim gerekir. */
function fitRaster(r: Raster, gl: THREE.WebGLRenderer): boolean {
  const cw = gl.domElement.width, ch = gl.domElement.height, k = Math.min(1, Math.sqrt(PX_CAP[r.tier] / Math.max(1, cw * ch)));
  const w = Math.max(2, Math.round(cw * k)), h = Math.max(2, Math.round(ch * k));
  if (w === r.w && h === r.h && r.applied === r.tier) return false;
  r.composer.setPixelRatio(1); r.composer.setSize(w, h);
  r.bloom.enabled = r.tier < 1; r.gtao.enabled = r.tier < 3;
  if (r.tier >= 2) r.gtao.setSize(w >> 1, h >> 1);              // AO yarı çözünürlükte
  r.w = w; r.h = h; r.applied = r.tier;
  return true;
}
function drawRaster(r: Raster, camera: THREE.Camera) {
  r.rp.camera = camera; r.gtao.camera = camera;
  const persp = (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? 1 : 0, m = r.gtao.gtaoMaterial;
  if (m.defines.PERSPECTIVE_CAMERA !== persp) { m.defines.PERSPECTIVE_CAMERA = persp; m.needsUpdate = true; }
  // Gölge haritası kendiliğinden güncellenmez (Ui.FrameDriver: autoUpdate kapalı) → güneş gölgesi her raster çiziminde açıkça istenir.
  const gl = r.composer.renderer; gl.shadowMap.needsUpdate = true;
  r.composer.render();
  r.at = performance.now();
}
function blitRaster(r: Raster, gl: THREE.WebGLRenderer) {
  r.copy.uniforms.map.value = r.composer.readBuffer.texture;
  gl.setRenderTarget(null);
  r.quad.render(gl);
}

/* TEK MOTOR (singleton). Kip kapanınca hiçbir GPU kaynağı YOK EDİLMEZ, yalnız çizim durur.
   Neden: Windows / ANGLE (D3D) üzerinde iz gölgelendiricisinin derlenmesi saniyeler sürer ve GPU sürecinde yürür. Kip kapanırken
   derleme / iz işi sürerken program ve dokular silinince (dispose) GPU süreci kilitleniyor → bütün tarayıcı (diğer sekmeler dahil)
   donuyordu. Çıkışta GPU'ya hiçbir silme komutu gitmez; tekrar açılışta aynı motor kullanılır (yeniden derleme de yok). */
type Shared = { gl: THREE.WebGLRenderer; rig: Rig; raster: Raster; pt: WebGLPathTracer | null };
let SHARED: Shared | null = null;
let LOADING: Promise<Shared> | null = null;
function getEngine(gl: THREE.WebGLRenderer): Promise<Shared> {
  if (SHARED && SHARED.gl === gl) return Promise.resolve(SHARED);
  if (SHARED && SHARED.gl !== gl) SHARED = null;              // tuval yeniden kuruldu: eski bağlam tuvalle birlikte gitti, dokunma
  if (LOADING) return LOADING;
  LOADING = Promise.all([
    import('three-gpu-pathtracer'),
    import('three/examples/jsm/postprocessing/EffectComposer.js'), import('three/examples/jsm/postprocessing/RenderPass.js'),
    import('three/examples/jsm/postprocessing/GTAOPass.js'), import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
    import('three/examples/jsm/postprocessing/OutputPass.js'), import('three/examples/jsm/postprocessing/Pass.js'),
  ]).then(([lib, a, b, c, d, e, f]) => {
    const rig = makeRig(lib.ProceduralEquirectTexture as never);
    const raster = makeRaster(gl, rig, {
      EffectComposer: a.EffectComposer, RenderPass: b.RenderPass, GTAOPass: c.GTAOPass, UnrealBloomPass: d.UnrealBloomPass, OutputPass: e.OutputPass,
      FullScreenQuad: f.FullScreenQuad,
    });
    let pt: WebGLPathTracer | null = null;
    try {
      pt = new lib.WebGLPathTracer(gl);
      pt.bounces = 5;
      pt.filterGlossyFactor = 0.5;
      pt.renderDelay = SETTLE_MS;                               // durduktan sonra bu kadar bekler
      pt.minSamples = MIN_SAMPLES;
      pt.fadeDuration = 700;
      pt.dynamicLowRes = false;                                 // hareket halinde düşük çözünürlüklü iz YOK: 1. katman (raster) gösterilir
      pt.rasterizeScene = true;
      // Bir karede GPU'ya giden iş küçük tutulur (3×3 karo): uzun tek bir çizim çağrısı tarayıcının ortak GPU sürecini tıkar.
      pt.tiles.set(3, 3);
      pt.rasterizeSceneCallback = () => blitRaster(raster, gl);
      pt.textureSize.set(2048, 2048);                           // dokular (parke, sıva) izde de keskin
      // Ekrana basış: erken örneklerde kenar koruyan gürültü süzgeci (glslSmartDeNoise), örnek arttıkça zayıflar ve kalkar.
      const dn = new lib.DenoiseMaterial({ premultipliedAlpha: gl.getContextAttributes()?.premultipliedAlpha ?? false }) as THREE.ShaderMaterial;
      const dnQuad = new f.FullScreenQuad(dn), tracer = pt;
      pt.renderToCanvasCallback = (target, renderer, quad) => {
        const auto = renderer.autoClear, n = tracer.samples, sigma = denoiseSigma(n), op = (quad.material as THREE.ShaderMaterial & { opacity: number }).opacity;
        renderer.autoClear = false;
        if (sigma > 0.05) {
          const u = dn.uniforms;
          u.map.value = target.texture; u.sigma.value = sigma; u.kSigma.value = 1.5; u.opacity.value = op;
          u.threshold.value = 0.04 + 0.14 * Math.sqrt(16 / Math.max(16, n));   // gürültü büyükken eşik geniş, sonra yalnız gerçek kenarlar korunur
          dn.blending = op < 1 ? THREE.NormalBlending : THREE.NoBlending; dn.transparent = op < 1;
          dnQuad.render(renderer);
        } else quad.render(renderer);
        renderer.autoClear = auto;
      };
    } catch (err) {
      console.warn('[render] ışın izleme kurulamadı, raster katmanla devam:', err);
      pt = null;
    }
    SHARED = { gl, rig, raster, pt };
    return SHARED;
  }).finally(() => { LOADING = null; });
  return LOADING;
}

// ── 3. katman: yürüme ──
const walk = {
  on: false, want: false, yaw: 0, pitch: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), glide: 0,
  keys: new Set<string>(), joy: { x: 0, y: 0 }, drag: null as null | { id: number; x: number; y: number; touch: boolean },
  canvas: null as HTMLCanvasElement | null,
  saved: null as null | { pos: THREE.Vector3; quat: THREE.Quaternion; up: THREE.Vector3; target: THREE.Vector3 | null; fov: number },
};
type Controls = { enabled: boolean; target: THREE.Vector3; update(): void } | null;
/** Yürüme kipini açar / kapatır (rozet düğmesi, Esc). Gerekirse önce perspektif kameraya geçilir. */
export function setWalk(on: boolean) {
  if (on === walk.want) return;
  walk.want = on;
  setStatus({ walk: on });
  if (on) {
    (document.activeElement as HTMLElement | null)?.blur?.();
    void ((window as unknown as { __cameraAuto?: (t: 'persp') => Promise<void> }).__cameraAuto?.('persp'));
  }
}
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);
const editable = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT' || e.isContentEditable); };
const eat = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };
// Dinleyiciler modül yüklenirken, yakalama aşamasında kurulur: komut satırı / seçim / yörünge dinleyicilerinden ÖNCE çalışır.
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', e => {
    if (!walk.want || editable(e.target)) return;
    if (e.code === 'Escape') { eat(e); setWalk(false); return; }
    if (MOVE_KEYS.has(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) { eat(e); walk.keys.add(e.code); }
  }, true);
  window.addEventListener('keyup', e => { if (walk.keys.delete(e.code) && walk.want) eat(e); }, true);
  window.addEventListener('blur', () => { walk.keys.clear(); walk.drag = null; });
  const onCanvas = (e: Event) => walk.on && !!walk.canvas && e.target === walk.canvas;
  window.addEventListener('pointerdown', e => {
    if (!onCanvas(e)) return;
    eat(e);
    if (e.button !== 0 || walk.drag) return;
    walk.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
    try { walk.canvas!.setPointerCapture(e.pointerId); } catch { /* yakalama yoksa da sürükleme çalışır */ }
  }, true);
  window.addEventListener('pointermove', e => {
    const d = walk.drag;
    if (d && d.id === e.pointerId) {
      // Fare: sağa çekince sağa bakar. Dokunma: sahneyi parmakla tutup çevirir gibi (ters yön).
      const k = (d.touch ? 1 : -1) * 0.0042;
      walk.yaw += (e.clientX - d.x) * k; walk.pitch = THREE.MathUtils.clamp(walk.pitch + (e.clientY - d.y) * k, -1.25, 1.25);
      d.x = e.clientX; d.y = e.clientY;
      eat(e);
    } else if (onCanvas(e)) eat(e);                             // yürürken üzerine gelme / seçim taraması çalışmasın
  }, true);
  const up = (e: PointerEvent) => {
    if (walk.drag?.id === e.pointerId) { walk.drag = null; try { walk.canvas?.releasePointerCapture(e.pointerId); } catch { /* yok */ } eat(e); }
    else if (onCanvas(e)) eat(e);
  };
  window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true);
  for (const t of ['click', 'dblclick', 'contextmenu'] as const) window.addEventListener(t, e => { if (onCanvas(e)) eat(e); }, true);
  window.addEventListener('wheel', e => { if (onCanvas(e)) { eat(e); walk.glide = THREE.MathUtils.clamp(walk.glide - Math.sign(e.deltaY) * 420, -2400, 2400); } }, { capture: true, passive: false });
}
function enterWalk(camera: THREE.PerspectiveCamera, controls: Controls, canvas: HTMLCanvasElement) {
  walk.saved = { pos: camera.position.clone(), quat: camera.quaternion.clone(), up: camera.up.clone(), target: controls?.target.clone() ?? null, fov: camera.fov };
  const tgt = controls?.target ?? new THREE.Vector3(), segs = wallCollisionSegments();
  // Başlangıç: duvar varsa odanın ortası, yoksa kameranın bulunduğu yer; bakış, az önce bakılan noktaya doğru.
  let x = camera.position.x, z = camera.position.z;
  if (segs.length) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const s of segs) { x0 = Math.min(x0, s[0], s[2]); x1 = Math.max(x1, s[0], s[2]); z0 = Math.min(z0, s[1], s[3]); z1 = Math.max(z1, s[1], s[3]); }
    x = (x0 + x1) / 2; z = (z0 + z1) / 2;
  }
  let dx = tgt.x - x, dz = tgt.z - z;
  if (Math.hypot(dx, dz) < 400) { const d = camera.getWorldDirection(new THREE.Vector3()); dx = d.x; dz = d.z; if (Math.hypot(dx, dz) < 1e-3) dz = -1; }
  walk.pos.set(x, EYE, z); walk.vel.set(0, 0, 0); walk.glide = 0; walk.keys.clear(); walk.drag = null;
  walk.yaw = Math.atan2(-dx, -dz); walk.pitch = 0;
  walk.canvas = canvas;
  camera.up.set(0, 1, 0); camera.fov = WALK_FOV; camera.updateProjectionMatrix();
  if (controls) controls.enabled = false;
  walk.on = true;
}
function exitWalk(camera: THREE.Camera, controls: Controls) {
  const s = walk.saved, cam = camera as THREE.PerspectiveCamera;
  walk.on = false; walk.drag = null; walk.keys.clear(); walk.joy.x = walk.joy.y = 0; walk.saved = null;
  if (s) {
    cam.position.copy(s.pos); cam.quaternion.copy(s.quat); cam.up.copy(s.up);
    if (cam.isPerspectiveCamera) { cam.fov = s.fov; cam.updateProjectionMatrix(); }
    if (controls && s.target) controls.target.copy(s.target);
  }
  if (controls) { controls.enabled = true; controls.update(); }
}
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
function stepWalk(dt: number, camera: THREE.Camera, controls: Controls) {
  const k = walk.keys, has = (a: string, b: string) => (k.has(a) || k.has(b) ? 1 : 0);
  let f = has('KeyW', 'ArrowUp') - has('KeyS', 'ArrowDown') - walk.joy.y, r = has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft') + walk.joy.x;
  const len = Math.hypot(f, r); if (len > 1) { f /= len; r /= len; }
  const sin = Math.sin(walk.yaw), cos = Math.cos(walk.yaw), sp = k.has('ShiftLeft') || k.has('ShiftRight') ? RUN_SPEED : WALK_SPEED;
  const tx = (-sin * f + cos * r) * sp, tz = (-cos * f - sin * r) * sp, a = 1 - Math.exp(-dt * 11);
  walk.vel.x += (tx - walk.vel.x) * a; walk.vel.z += (tz - walk.vel.z) * a;
  if (Math.abs(walk.vel.x) + Math.abs(walk.vel.z) < 1 && !len) walk.vel.set(0, 0, 0);
  let gx = 0, gz = 0;
  if (Math.abs(walk.glide) > 1) { const st = Math.sign(walk.glide) * Math.min(Math.abs(walk.glide), 2800 * dt); walk.glide -= st; gx = -sin * st; gz = -cos * st; } else walk.glide = 0;
  const p = walk.pos;
  p.x += walk.vel.x * dt + gx; p.z += walk.vel.z * dt + gz;
  // Duvar çarpışması: gövde yarıçapı kadar yaklaşan her dış hat parçasından dışarı itilir (duvar boyunca kayar).
  const segs = wallCollisionSegments();
  for (let it = 0; it < 3; it++) for (const s of segs) {
    const ex = s[2] - s[0], ez = s[3] - s[1], L2 = ex * ex + ez * ez || 1;
    const t = THREE.MathUtils.clamp(((p.x - s[0]) * ex + (p.z - s[1]) * ez) / L2, 0, 1), cx = s[0] + ex * t, cz = s[1] + ez * t;
    const ox = p.x - cx, oz = p.z - cz, d = Math.hypot(ox, oz);
    if (d < BODY_R && d > 1e-6) { p.x = cx + (ox / d) * BODY_R; p.z = cz + (oz / d) * BODY_R; }
  }
  camera.position.set(p.x, EYE, p.z);
  camera.quaternion.setFromEuler(_e.set(walk.pitch, walk.yaw, 0));
  // Yörünge hedefi hep bakışın 1 m önünde: dinamik "near" (uzaklık / 100) küçük kalır, yakın duvar kesilmez.
  if (controls) { controls.enabled = false; controls.target.set(p.x - sin * 1000, EYE, p.z - cos * 1000); }
  camera.updateMatrixWorld();
}

/** Sahne içi katman: kip RENDER iken ekranı kendisi çizer. */
export const RenderLayer: React.FC = () => {
  const on = useAppStore(s => s.viewMode) === ViewMode.RENDER;
  return on ? <Engine /> : null;
};

const Engine: React.FC = () => {
  const gl = useThree(s => s.gl), scene = useThree(s => s.scene), invalidate = useThree(s => s.invalidate);
  const st = useRef({
    eng: null as Shared | null, failed: false, hash: NaN, hashAt: 0, traced: NaN, cam: null as THREE.Camera | null, camSig: [] as number[],
    movedAt: 0, warm: 4, shown: 0, slow: 0, ema: 0.016,
  });

  // Kurulum: kütüphaneler yalnız bu kip ilk açıldığında yüklenir (ana paket büyümesin).
  useEffect(() => {
    let alive = true;
    const s = st.current;
    setStatus({ phase: 'loading', samples: 0, note: '' });
    // Yükleme bir kez tekrar denenir: geliştirme sunucusu modülü o an yeniden paketliyorsa ilk istek boşa düşer.
    const load = () => getEngine(gl).catch(() => new Promise<Shared>(r => setTimeout(r, 1500)).then(() => getEngine(gl)));
    load().then(eng => {
      if (!alive) return;
      s.eng = eng; s.warm = 4; s.camSig = []; s.cam = null; s.hash = NaN; s.traced = NaN;
      setStatus({ tracer: !!eng.pt });
      invalidate();
    }).catch(err => {
      console.warn('[render] render motoru kurulamadı:', err);
      if (!alive) return;
      s.failed = true;
      const msg = String((err as Error)?.message ?? err);
      setStatus({ phase: 'failed', note: /fetch|import|module/i.test(msg) ? 'Render engine could not be loaded — reload the page' : 'Realtime render is not available on this device' });
    });
    const prevClear = gl.getClearColor(new THREE.Color()), prevAlpha = gl.getClearAlpha(), prevExposure = gl.toneMappingExposure;
    gl.toneMappingExposure = prevExposure * EXPOSURE;
    return () => {
      alive = false;
      walk.want = false;
      // Yalnız CPU tarafı: vekiller bırakılır (silinen parçaların geometrisi tutulmasın); GPU kaynakları olduğu gibi kalır.
      const rig = s.eng?.rig;
      if (rig) { for (const p of rig.proxies.values()) rig.scene.remove(p); rig.proxies.clear(); }
      s.eng = null;
      gl.setRenderTarget(null);
      gl.setClearColor(prevClear, prevAlpha);
      gl.toneMappingExposure = prevExposure;
      setStatus({ phase: 'off', samples: 0, note: '', walk: false });
    };
  }, [gl, scene]);
  // Kipten çıkarken yürüme açıksa kamera eski yerine döner (kontroller bu bileşenle aynı anda yaşar).
  const controlsRef = useRef<Controls>(null), camRef = useRef<THREE.Camera | null>(null);
  useEffect(() => () => { if (walk.on && camRef.current) exitWalk(camRef.current, controlsRef.current); }, []);

  useFrame((state, delta) => {
    const s = st.current, { camera } = state, eng = s.eng, controls = state.controls as unknown as Controls;
    controlsRef.current = controls; camRef.current = camera;
    if (!eng || s.failed) { gl.render(scene, camera); return; }   // yüklenirken / yedek: normal görüntü (motor hazır olunca `invalidate`)
    const { rig, raster, pt } = eng;
    try {
      const now = performance.now(), dt = Math.min(0.1, delta);
      // Yürüme: istek ↔ durum (perspektif kamera hazır olunca başlar).
      if (walk.want && !walk.on && (camera as THREE.PerspectiveCamera).isPerspectiveCamera) enterWalk(camera as THREE.PerspectiveCamera, controls, gl.domElement);
      if (!walk.want && walk.on) exitWalk(camera, controls);
      if (walk.on) stepWalk(dt, camera, controls);

      // Sahne eşitleme (her kare): vekiller canlı sahneyi izler; özet değiştiyse raster hemen, ışın izleme durulunca yenilenir.
      scene.updateMatrixWorld();
      const h = sync(scene, rig);
      let dirty = s.warm > 0;
      if (s.warm > 0) s.warm--;
      if (h !== s.hash) { s.hash = h; s.hashAt = now; placeSun(rig); dirty = true; }
      // Kamera: matris / projeksiyon değişimi.
      const e = camera.matrixWorld.elements, pe = camera.projectionMatrix.elements, sig = s.camSig;
      let moved = sig.length !== 32 || camera !== s.cam;
      // Sönümlemenin (damping) görünmez kuyruğu ve her karede yeniden hesaplanan yakın düzlemin kayan nokta titremesi örnekleri sıfırlamasın:
      // dönüş / projeksiyon bağıl 1e-7, konum 0,001 mm altı "hareket" sayılmaz.
      for (let i = 0; i < 16 && !moved; i++) {
        const tol = i >= 12 && i < 15 ? 1e-3 : 1e-7 * Math.max(1, Math.abs(e[i]));
        moved = Math.abs(sig[i] - e[i]) > tol || Math.abs(sig[16 + i] - pe[i]) > 1e-7 * Math.max(1, Math.abs(pe[i]));
      }
      if (moved) { s.camSig = [...e, ...pe]; s.movedAt = now; dirty = true; }
      if (fitRaster(raster, gl)) dirty = true;

      // 2. katman: sahne durulunca yeniden kurulur; kamera / sahne oynadıkça örnekler sıfırlanır (ekranda raster kalır).
      const settled = now - s.hashAt > SETTLE_MS;
      let fade = 0;
      const has = !Number.isNaN(s.traced);                       // ışın izleme sahnesi en az bir kez kuruldu
      if (pt) {
        // Tam çözünürlük; iş karolara bölünür (karo başına ~0,45 MP → kare kısa, tarayıcının GPU süreci tıkanmaz).
        const px = gl.domElement.width * gl.domElement.height, nt = THREE.MathUtils.clamp(Math.ceil(Math.sqrt(px / TILE_PX)), 2, 6);
        pt.renderScale = 1;
        if (pt.tiles.x !== nt) pt.tiles.set(nt, nt);
        if (settled && s.traced !== s.hash) { pt.setScene(rig.scene, camera); s.traced = s.hash; s.cam = camera; }
        else if (camera !== s.cam && has) { pt.setCamera(camera); s.cam = camera; }
        else if (moved && has) pt.updateCamera();
        pt.enablePathTracing = settled && s.traced === s.hash;
        pt.pausePathTracing = pt.samples >= MAX_SAMPLES;
        fade = pt.enablePathTracing ? ((pt as unknown as { _quad: { material: { opacity: number } } })._quad.material.opacity) : 0;
      }
      if (!pt) s.cam = camera;
      // 1. katman: yalnız gerektiğinde yeniden çizilir (hareket, sahne değişimi, boyut; ışın izleme tam görünene dek saniyede bir tazeleme —
      // geç yüklenen dokular için). Dururken tampondaki hazır kare ekrana basılır.
      if (dirty || (fade < 1 && now - raster.at > 1000)) drawRaster(raster, camera);
      // Kontur: kenar çizgileri değişince ya da görüntü yeniden çizilince (kamera, boyut) tampon tazelenir.
      const lh = syncEdgeLines(scene, raster.edges);
      if (dirty || lh !== raster.edges.hash || !raster.edges.drawn) { raster.edges.hash = lh; drawEdgeBuffer(raster, gl, camera); }
      gl.setRenderTarget(null);
      if (pt && !Number.isNaN(s.traced)) pt.renderSample(); else blitRaster(raster, gl);
      drawEdges(raster, gl);
      gl.setRenderTarget(null);

      // Kalite kademesi: hareket halinde kare süresi uzun kalırsa bir kademe düşülür (geri çıkılmaz).
      if (moved) {
        s.ema += (delta - s.ema) * 0.12;
        s.slow = s.ema > 0.05 ? s.slow + 1 : 0;
        if (s.slow > 45 && raster.tier < 3) { raster.tier++; s.slow = 0; s.ema = 0.016; }
      }
      // Rozet.
      const n = pt ? Math.floor(pt.samples) : 0, live = now - s.movedAt < SETTLE_MS || !settled || !pt;
      if (live) setStatus({ phase: 'live', samples: 0 });
      else if (n >= MAX_SAMPLES) setStatus({ phase: 'done', samples: n });
      else if (now - s.shown > 250) { s.shown = now; setStatus({ phase: 'refining', samples: n }); }
      // İstek üzerine çizim (Ui.FrameDriver): iz örnek biriktirdikçe / yürürken / sahne oturana dek her kare; son kaliteye ulaşınca durur.
      if (walk.on || walk.want || (pt ? n < MAX_SAMPLES : now - s.movedAt < SETTLE_MS * 3)) invalidate();
    } catch (err) {
      console.warn('[render] render hatası, normal görünüme düşülüyor:', err);
      s.failed = true;
      setStatus({ phase: 'failed', note: 'Render failed — showing the normal view' });
      gl.setRenderTarget(null);
      gl.render(scene, camera);
    }
  }, 1);
  return null;
};

// ── arayüz: rozet (üst orta), yürüme ipucu, dokunmatik joystick, kenar kararması ──
const HUD_CSS = `
@keyframes yagoRtDot{0%,100%{opacity:.35;transform:scale(.75)}50%{opacity:1;transform:scale(1)}}
@keyframes yagoRtIn{from{opacity:0}to{opacity:1}}
.yago-rt-btn{pointer-events:auto;cursor:pointer;border:1px solid #e7e2da;background:#fff;color:#292524;font:600 11.5px ${UI_FONT};height:26px;padding:0 11px;border-radius:999px;
  display:inline-flex;align-items:center;gap:6px;transition:background .12s,color .12s,border-color .12s}
.yago-rt-btn:hover{background:#fff7ed;color:#ea580c;border-color:#fdba74}
.yago-rt-btn.on{background:#fff1e6;color:#ea580c;border-color:rgba(234,88,12,.35)}
.yago-rt-key{font:600 10px ${MONO_FONT};color:#57534e;background:#f5f2ec;border:1px solid #e7e2da;border-radius:4px;padding:1px 5px;line-height:14px}`;
const PILL: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 9, padding: '5px 6px 5px 11px', borderRadius: 999, background: 'rgba(253,252,250,0.94)', border: '1px solid #e7e2da',
  boxShadow: '0 1px 2px rgba(41,37,36,0.06), 0 4px 14px rgba(41,37,36,0.07)', fontFamily: UI_FONT, fontSize: 11.5, color: '#44403c', backdropFilter: 'blur(6px)', whiteSpace: 'nowrap',
};
const WalkIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="13" cy="4.2" r="1.9" /><path d="M10 21l2.2-6.2L9.6 12l1-5 3.4 1.6L16 12l3 1M9.2 9.2 6.5 11.5M12.6 15.6 16 21" />
  </svg>
);
export const RenderBadge: React.FC = () => {
  const on = useAppStore(s => s.viewMode) === ViewMode.RENDER;
  const { phase, samples, note, walk: walking, tracer } = useRenderStatus();
  const [touch] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches);
  if (!on || phase === 'off') return null;
  const busy = phase === 'loading' || phase === 'refining';
  const dot = phase === 'failed' ? '#b91c1c' : phase === 'done' ? '#15803d' : phase === 'live' ? '#0ea5e9' : '#ea580c';
  const label = phase === 'loading' ? 'Preparing render engine' : phase === 'failed' ? note : phase === 'done' ? 'Final quality'
    : phase === 'live' ? (tracer ? 'Live preview' : 'Live preview only') : 'Refining';
  const pct = Math.min(1, Math.log2(1 + samples) / Math.log2(1 + MAX_SAMPLES));   // logaritmik: gürültü √n ile düştüğü için algıya uygun
  const key = (k: string) => <span className="yago-rt-key">{k}</span>;
  return <>
    <style>{HUD_CSS}</style>
    {/* Kenar kararması: iki katmana da aynı uygulanır (GPU maliyeti yok). */}
    {phase !== 'loading' && phase !== 'failed' && <div style={{ position: 'absolute', inset: 0, zIndex: 4, pointerEvents: 'none',
      background: 'radial-gradient(ellipse at 50% 46%, rgba(0,0,0,0) 58%, rgba(28,22,16,0.16) 100%)' }} />}
    <div style={{ position: 'absolute', left: '50%', top: 12, transform: 'translateX(-50%)', zIndex: 5, pointerEvents: 'none', display: 'flex', gap: 8, alignItems: 'center', animation: 'yagoRtIn .22s ease-out' }}>
      <div style={{ ...PILL, paddingRight: phase === 'loading' || phase === 'failed' ? 12 : 6 }}>
        <span style={{ width: 7, height: 7, borderRadius: 99, background: dot, animation: busy ? 'yagoRtDot 1.1s ease-in-out infinite' : undefined }} />
        <span style={{ fontWeight: 600, color: '#292524' }}>Realtime render</span>
        <span style={{ color: '#a8a29e' }}>·</span>
        <span>{label}</span>
        {(phase === 'refining' || phase === 'done') && <>
          <span style={{ width: 54, height: 3, borderRadius: 3, background: '#ece7df', overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${pct * 100}%`, background: dot, transition: 'width .3s' }} />
          </span>
          <span style={{ fontFamily: MONO_FONT, fontSize: 10.5, color: '#78716c', minWidth: 26, textAlign: 'right' }}>{samples}</span>
        </>}
        {phase !== 'loading' && phase !== 'failed' && (
          <button type="button" className={`yago-rt-btn${walking ? ' on' : ''}`} onClick={() => setWalk(!walking)}
            title={walking ? 'Leave walk mode (Esc)' : 'Walk through the scene at eye level'}>
            <WalkIcon />{walking ? 'Exit walk' : 'Walk'}
          </button>
        )}
      </div>
    </div>
    {walking && !touch && (
      <div style={{ position: 'absolute', left: '50%', bottom: 44, transform: 'translateX(-50%)', zIndex: 5, pointerEvents: 'none', animation: 'yagoRtIn .22s ease-out' }}>
        <div style={{ ...PILL, padding: '6px 12px', gap: 7 }}>
          {key('W')}{key('A')}{key('S')}{key('D')}<span>move</span><span style={{ color: '#d6d3d1' }}>·</span>
          <span>drag to look</span><span style={{ color: '#d6d3d1' }}>·</span>
          {key('Shift')}<span>run</span><span style={{ color: '#d6d3d1' }}>·</span>
          <span>wheel to step</span><span style={{ color: '#d6d3d1' }}>·</span>
          {key('Esc')}<span>exit</span>
        </div>
      </div>
    )}
    {walking && touch && <Joystick />}
  </>;
};
/** Dokunmatik joystick (sol alt): yürüme yönü; ekranın geri kalanında sürükleme bakışı çevirir. */
const Joystick: React.FC = () => {
  const [knob, setKnob] = useState({ x: 0, y: 0 }), R = 44;
  const set = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    let x = (e.clientX - (r.left + r.width / 2)) / R, y = (e.clientY - (r.top + r.height / 2)) / R;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    walk.joy.x = x; walk.joy.y = y; setKnob({ x, y });
  };
  const end = () => { walk.joy.x = walk.joy.y = 0; setKnob({ x: 0, y: 0 }); };
  useEffect(() => end, []);
  return (
    <div onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); set(e); }} onPointerMove={e => { if (e.buttons || e.pointerType === 'touch') set(e); }}
      onPointerUp={end} onPointerCancel={end}
      style={{ position: 'absolute', left: 22, bottom: 56, width: 116, height: 116, borderRadius: '50%', zIndex: 6, touchAction: 'none',
        background: 'rgba(253,252,250,0.72)', border: '1px solid #e7e2da', boxShadow: '0 4px 16px rgba(41,37,36,0.12)', backdropFilter: 'blur(6px)' }}>
      <div style={{ position: 'absolute', left: '50%', top: '50%', width: 46, height: 46, marginLeft: -23, marginTop: -23, borderRadius: '50%', background: '#fff',
        border: '1px solid rgba(234,88,12,0.45)', boxShadow: '0 2px 6px rgba(41,37,36,0.18)', transform: `translate(${knob.x * R}px, ${knob.y * R}px)` }} />
    </div>
  );
};
