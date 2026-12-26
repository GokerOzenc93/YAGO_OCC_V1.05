/* UYGULAMA KÖKÜ: oturum → giriş ekranı · panel (ERP) · çizim ekranı (CAD).
   Klasörler:  src/erp  panel (giriş, müşteriler, projeler, ana liste, depolama, yönetim)
               src/cad  çizim programı (panelden, ana listedeki iş satırından açılır; ilk açılışta yüklenir)
               src/Cloud.ts  ikisinin ortak kayıt mekanizması (oturum, bulut dosyaları, kütüphane eşitleme) — sunucu: server/worker.js

   ÇİZİM EKRANININ AÇILIŞI (Goker, 22 Ara 2026: "bazen çizim açılmıyor, önizlemeyi yeniden yükleyince açılıyor; açılma süresini kısaltalım"):
   · ÖN YÜKLEME   Giriş yapılınca hemen çizim programının kodu ve OpenCascade çekirdeği ARKA PLANDA yüklenir; "Çizimi aç"a
                  basıldığında hazırdır.
   · DAYANIKLILIK Kod indirilemezse (geliştirme sunucusu o an paketleri yeniliyor, bağlantı koptu …) birkaç kez yeniden denenir; yine olmazsa sayfa
                  bir kez kendiliğinden yenilenir, o da olmazsa boş ekran yerine "Yeniden dene / Panele dön" çıkar.
   · KALDIĞI YER  Açık işin kimliği sekmede saklanır: sayfa yenilenince (elle ya da kendiliğinden) panel yerine aynı çizim açılır. İş satırı
                  sunucudan taze okunur (son kaydın yolu orada). */
import { useCallback, useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { api, bootSession, useLibSync, useSession } from './Cloud';
import { ErpShell, Login, type Job } from './erp/Erp';
import './index.css';

/* ───────────────────────────── EKRAN ÖLÇEĞİ ─────────────────────────────
   Goker, 26 Ara 2026: "8 inç tablete kadar desteklesin; 10,5 inç altına düşünce her şey bir tık daha küçülsün; web sayfasına sığsın".
   Pencere `FIT_W` × `FIT_H`den küçükse arayüzün TAMAMI (yazı, düğme, panel, sahne) orantılı küçülür — en çok `MIN_SCALE`e kadar. Ondan da darsa
   düzen değişir (store.useChrome: başlık sadeleşir → telefon kipi; Ui › COMPACT_W: kenar çubuğu incelir).
   İki yol, aynı sonuç:
   · DOKUNMATİK  sayfanın düzen genişliği büyütülür (meta viewport) — küçültmeyi tarayıcının kendisi yapar.
   · ÖTEKİLER    (masaüstü penceresi, Windows tablet, "masaüstü sitesi" kipi) kökte CSS `zoom`. Tarayıcı bu durumda fare / kutu ölçülerini ekran
                 pikseliyle, stilleri küçültülmüş pikselle verir; ikisi karışmasın diye ölçü okuyan tarayıcı işlevleri TEK YERDE (`readLocal`)
                 küçültülmüş piksele çevrilir — kodun geri kalanı ölçekten habersizdir, tarayıcının kendi yakınlaştırması gibi davranır.
   Ölçek 1 iken hiçbir şey değişmez. `--app-w / --app-h`: pencerenin ölçülmüş eni / boyu (stilde 100vw / 100vh yerine). */
const FIT_W = 1180, FIT_H = 620, MIN_SCALE = 0.84;
const scaleFor = (w: number, h: number) => { const f = Math.min(w / FIT_W, h / FIT_H); return f >= 1 ? 1 : Math.max(MIN_SCALE, Math.floor(f * 50) / 50); };
let uiZoom = 1;
type Getter = (this: unknown) => number;
const rawGet = (o: object, k: string): Getter => { const g = Object.getOwnPropertyDescriptor(o, k)?.get as Getter | undefined; return g ? () => g.call(o) : () => (o as Record<string, number>)[k]; };
const rawW = rawGet(window, 'innerWidth'), rawH = rawGet(window, 'innerHeight');
let localReads = false;
/** Ölçü okuyan tarayıcı işlevleri ölçekli piksel döndürür (yalnız CSS `zoom` yolunda, ilk gerektiğinde bir kez kurulur). */
function readLocal(): void {
  if (localReads) return;
  localReads = true;
  const wrap = (o: object, k: string, f: (v: number) => number) => {
    const d = Object.getOwnPropertyDescriptor(o, k), g = d?.get as Getter | undefined;
    if (d && g) Object.defineProperty(o, k, { ...d, get(this: unknown) { const v = g.call(this ?? window); return uiZoom === 1 ? v : f(v); } });
  };
  const down = (v: number) => v / uiZoom;
  for (const P of [MouseEvent, PointerEvent, ...(typeof Touch === 'undefined' ? [] : [Touch])])
    for (const k of ['clientX', 'clientY', 'pageX', 'pageY', 'x', 'y', 'offsetX', 'offsetY', 'layerX', 'layerY', 'movementX', 'movementY']) wrap(P.prototype, k, down);
  wrap(window, 'innerWidth', v => Math.round(v / uiZoom)); wrap(window, 'innerHeight', v => Math.round(v / uiZoom));
  wrap(window, 'devicePixelRatio', v => v * uiZoom);
  const rect = (r: DOMRect) => (uiZoom === 1 ? r : new DOMRect(r.x / uiZoom, r.y / uiZoom, r.width / uiZoom, r.height / uiZoom));
  for (const P of [Element.prototype, Range.prototype]) { const f = P.getBoundingClientRect; P.getBoundingClientRect = function (this: Element & Range) { return rect(f.call(this)); }; }
  const at = document.elementFromPoint, all = document.elementsFromPoint;
  document.elementFromPoint = (x, y) => at.call(document, x * uiZoom, y * uiZoom);
  document.elementsFromPoint = (x, y) => all.call(document, x * uiZoom, y * uiZoom);
}
/** Tarayıcı kök `zoom`unu ölçünlü biçimde mi uyguluyor (kutu ölçüsü ekran pikseliyle mi geliyor)? Değilse ölçek hiç uygulanmaz. */
const zoomWorks = (() => {
  let ok: boolean | null = null;
  return () => {
    if (ok !== null) return ok;
    if (!('currentCSSZoom' in Element.prototype)) return (ok = false);
    const de = document.documentElement, t = document.createElement('div'), old = de.style.zoom;
    t.style.cssText = 'position:absolute;left:0;top:0;width:100px;height:1px';
    de.style.zoom = '0.8'; de.appendChild(t); ok = Math.abs(t.getBoundingClientRect().width - 80) < 1; t.remove(); de.style.zoom = old;
    return ok;
  };
})();
(function fitScreen() {
  const de = document.documentElement, meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]'), vv = window.visualViewport;
  const lock = (width: string, s: number) => `width=${width}, initial-scale=${s}, minimum-scale=${s}, maximum-scale=${s}, user-scalable=no`;
  let byMeta = !!meta && !!vv && !!window.matchMedia?.('(pointer: coarse)').matches, asked = 0, lastW = 0, check = 0;
  const typing = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA)$/.test(a.tagName); };
  const vars = () => { de.style.setProperty('--app-w', `${window.innerWidth}px`); de.style.setProperty('--app-h', `${window.innerHeight}px`); };
  const byZoom = () => {
    const w = rawW.call(window), h = rawH.call(window), z = scaleFor(w, h), s = z < 1 && zoomWorks() ? z : 1;
    if (s !== 1) readLocal();
    uiZoom = s; de.style.zoom = s === 1 ? '' : String(s);
    vars();
  };
  const fit = () => {
    if (!byMeta) { byZoom(); return; }
    // Cihazın gerçek ölçüsü: görünen en × sayfanın o anki ölçeği. Ekran klavyesi açılınca (en aynı, boy kısa) ölçek değişmez.
    const k = vv!.scale || 1, w = Math.round(vv!.width * k), h = Math.round(window.innerHeight * k);
    if (!(w === lastW && typing())) {
      lastW = w;
      const z = scaleFor(w, h), want = z === 1 ? 0 : Math.round(w / z);
      if (want !== asked) {
        asked = want;
        meta!.content = want ? lock(String(want), z) : lock('device-width', 1);
        window.clearTimeout(check);
        // Tarayıcı bu isteği dinlemediyse (masaüstü sitesi kipi) öteki yola geçilir.
        if (want) check = window.setTimeout(() => { if (Math.abs(window.innerWidth - want) <= want * 0.04) return; byMeta = false; meta!.content = lock('device-width', 1); byZoom(); window.dispatchEvent(new Event('resize')); }, 600);
      }
    }
    vars();
  };
  fit();
  // Bütün `resize` dinleyicilerinden ÖNCE çalışır (ilk kaydolan): onlar yeni ölçeği okur.
  window.addEventListener('resize', fit);
  // Sayfa hiçbir nedenle kaymış kalmasın (gizli taşmaya odaklanma, tablette klavyenin kapanması).
  const home = () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); for (const el of [document.body, document.getElementById('root')]) if (el && (el.scrollTop || el.scrollLeft)) el.scrollTo(0, 0); };
  document.addEventListener('scroll', e => { if (!typing() && (e.target === document || e.target === document.body || (e.target as HTMLElement).id === 'root')) home(); }, true);
  document.addEventListener('focusout', () => window.setTimeout(() => { if (!typing()) home(); }, 120));
})();

// CAD (OpenCascade + 3B sahne) ağırdır: panelden ayrı yüklenir.
type CadProps = { job: Job; onExit: () => void };
let cadLoad: Promise<ComponentType<CadProps>> | null = null;
const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
function loadCad(): Promise<ComponentType<CadProps>> {
  return (cadLoad ??= (async () => {
    let last: unknown = null;
    for (let i = 0; i < 3; i++) {
      try { return (await import('./cad/CadApp')).default as ComponentType<CadProps>; }
      catch (e) { last = e; console.warn(`[YAGO] çizim ekranı yüklenemedi (deneme ${i + 1} / 3):`, e); await wait(600 * (i + 1)); }
    }
    throw last;
  })().catch(e => { cadLoad = null; throw e; }));
}
/** Arka planda hazırlık: çizim programının kodu, ardından çekirdek + kütüphaneler (çizim açılırken yapılan işin aynısı, yalnız erkenden). */
let warmed = false;
function warmCad(): void {
  if (warmed) return;
  warmed = true;
  const run = () => { void loadCad().then(() => import('./cad/CadApp')).then(m => m.cadReady()).catch(() => { warmed = false; }); };
  setTimeout(run, 150);   // panel ilk kez çizilsin, sonra hemen başlasın
}

// Açık iş (sekme ömrünce) ve kendiliğinden yenilemenin tek seferlik işareti.
const JOB_KEY = 'yago.openJob', RELOAD_KEY = 'yago.cadReload';
const ss = {
  get: (k: string): string | null => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* özel kip */ } },
};

const Splash = ({ text, action, second }: { text: string; action?: { label: string; run: () => void }; second?: { label: string; run: () => void } }) => (
  <div style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 18, background: '#f4f1eb', fontFamily: "'Inter',system-ui,sans-serif" }}>
    <img src="/yago_logo.png" alt="YAGO" style={{ height: 38 }} />
    <div style={{ fontSize: 13, color: '#78716c', textAlign: 'center', maxWidth: 380, lineHeight: 1.5 }}>{text}</div>
    {(action || second) && <div style={{ display: 'flex', gap: 8 }}>
      {second && <button type="button" onClick={second.run} style={{ height: 34, padding: '0 16px', borderRadius: 8, border: '1px solid #d6d0c6', background: '#fff', color: '#44403c', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>{second.label}</button>}
      {action && <button type="button" onClick={action.run} style={{ height: 34, padding: '0 16px', borderRadius: 8, border: '1px solid #d9540a', background: '#d9540a', color: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>{action.label}</button>}
    </div>}
  </div>
);

/** Çizim ekranı: kodu yüklenene dek bekleme ekranı; yüklenemezse bir kez kendiliğinden yenileme, sonra "Yeniden dene / Panele dön". */
function CadScreen({ job, onExit }: CadProps) {
  const pulling = useLibSync(s => s.pulling);
  const [Cad, setCad] = useState<ComponentType<CadProps> | null>(null), [failed, setFailed] = useState(false), [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    // Çekirdek + kütüphane hazır olmadan 3B sahne kurulmaz: arkada çizilen sahne hazırlığın her adımını bir kare bekletip uzatıyordu.
    loadCad().then(async C => { await (await import('./cad/CadApp')).cadReady(); return C; }).then(C => { if (!live) return; ss.set(RELOAD_KEY, null); setCad(() => C); }).catch(() => {
      if (!live) return;
      // Açık iş saklı: yenilenince aynı çizim açılır. İşaret, art arda yenilemeyi önler.
      if (!ss.get(RELOAD_KEY)) { ss.set(RELOAD_KEY, '1'); window.location.reload(); return; }
      setFailed(true);
    });
    return () => { live = false; };
  }, [turn]);
  if (Cad) return <Cad job={job} onExit={onExit} />;
  if (failed) return <Splash text="Çizim ekranı yüklenemedi. Bağlantınızı denetleyip yeniden deneyin." action={{ label: 'Yeniden dene', run: () => setTurn(n => n + 1) }} second={{ label: 'Panele dön', run: onExit }} />;
  return <Splash text={pulling?.total ? `Kütüphane indiriliyor… ${pulling.done} / ${pulling.total}` : 'Çizim ekranı açılıyor…'} />;
}

function Root() {
  const phase = useSession(s => s.phase);
  const [job, setJob] = useState<Job | null>(null);
  // Sayfa yenilendi ve bir çizim açıktı: iş satırı okunana dek bekleme ekranı.
  const [resume, setResume] = useState<string | null>(() => ss.get(JOB_KEY));
  useEffect(() => { void bootSession(); }, []);
  // Oturum düşerse (süre doldu / çıkış) çizim ekranı da kapanır.
  useEffect(() => {
    if (phase !== 'in') { setJob(null); if (phase === 'out') { ss.set(JOB_KEY, null); setResume(null); } return; }
    warmCad();
    if (!resume) return;
    let live = true;
    api<{ job: Job }>(`/jobs/${resume}`).then(r => { if (live) setJob(r.job); }).catch(() => ss.set(JOB_KEY, null)).finally(() => { if (live) setResume(null); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);
  const openJob = useCallback((j: Job) => { ss.set(JOB_KEY, j.id); setJob(j); }, []);
  const exitCad = useCallback(() => { ss.set(JOB_KEY, null); setJob(null); }, []);
  if (phase === 'boot') return <Splash text="Yükleniyor…" />;
  if (phase === 'offline') return <Splash text="Yago sunucusuna ulaşılamadı. İnternet bağlantınızı denetleyip yeniden deneyin." action={{ label: 'Yeniden dene', run: () => { useSession.setState({ phase: 'boot' }); void bootSession(); } }} />;
  if (phase === 'out') return <Login />;
  if (job) return <CadScreen job={job} onExit={exitCad} />;
  if (resume) return <Splash text="Çizim açılıyor…" />;
  return <ErpShell onOpenJob={openJob} />;
}

// Açılış bekçisine haber (index.html): uygulama başladı, sayfa yenilenmesin.
(window as Window & { __yagoUp?: () => void }).__yagoUp?.();
createRoot(document.getElementById('root')!).render(<Root />);
