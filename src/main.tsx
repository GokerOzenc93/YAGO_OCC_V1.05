/* UYGULAMA KÖKÜ: oturum → giriş ekranı · panel (ERP) · çizim ekranı (CAD).
   Klasörler:  src/erp  panel (giriş, müşteriler, projeler, ana liste, depolama, yönetim)
               src/cad  çizim programı (panelden, ana listedeki iş satırından açılır; ilk açılışta yüklenir)
               src/Input.ts  ekran ölçeği, dokunmatik ekran, Backspace = Esc
               src/Cloud.ts  ikisinin ortak kayıt mekanizması (oturum, bulut dosyaları, kütüphane eşitleme) — sunucu: server/worker.js

   ÇİZİM EKRANININ AÇILIŞI (Goker, 22 Ara 2026: "bazen çizim açılmıyor, önizlemeyi yeniden yükleyince açılıyor; açılma süresini kısaltalım"):
   · ÖN YÜKLEME   Giriş yapılınca hemen çizim programının kodu ve OpenCascade çekirdeği ARKA PLANDA yüklenir; "Çizimi aç"a
                  basıldığında hazırdır.
   · DAYANIKLILIK Kod indirilemezse (geliştirme sunucusu o an paketleri yeniliyor, bağlantı koptu …) birkaç kez yeniden denenir; yine olmazsa sayfa
                  bir kez kendiliğinden yenilenir, o da olmazsa boş ekran yerine "Yeniden dene / Panele dön" çıkar.
   · KALDIĞI YER  Açık işin kimliği sekmede saklanır: sayfa yenilenince (elle ya da kendiliğinden) panel yerine aynı çizim açılır. İş satırı
                  sunucudan taze okunur (son kaydın yolu orada). */
import './Input';   // ilk sırada: ekran ölçeği + dokunmatik / Backspace çevirisi, bütün dinleyicilerden önce kaydolur
import { useCallback, useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { api, bootSession, useLibSync, useSession } from './Cloud';
import { ErpShell, Login, type Job } from './erp/Erp';
import './index.css';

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
