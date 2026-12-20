/* UYGULAMA KÖKÜ: oturum → giriş ekranı · panel (ERP) · çizim ekranı (CAD).
   Klasörler:  src/erp  panel (giriş, müşteriler, projeler, ana liste, depolama, yönetim)
               src/cad  çizim programı (panelden, ana listedeki iş satırından açılır; ilk açılışta yüklenir)
               src/Cloud.ts  ikisinin ortak kayıt mekanizması (oturum, bulut dosyaları, kütüphane eşitleme) — sunucu: server/worker.js */
import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { bootSession, useSession } from './Cloud';
import { ErpShell, Login, type Job } from './erp/Erp';
import './index.css';

// CAD (OpenCascade + 3B sahne) ağırdır: yalnız bir işin çizimi açılınca indirilir.
const CadApp = lazy(() => import('./cad/CadApp'));

const Splash = ({ text, action }: { text: string; action?: { label: string; run: () => void } }) => (
  <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 18, background: '#f4f1eb', fontFamily: "'Inter',system-ui,sans-serif" }}>
    <img src="/yago_logo.png" alt="YAGO" style={{ height: 38 }} />
    <div style={{ fontSize: 13, color: '#78716c', textAlign: 'center', maxWidth: 380, lineHeight: 1.5 }}>{text}</div>
    {action && <button type="button" onClick={action.run} style={{ height: 34, padding: '0 16px', borderRadius: 8, border: '1px solid #d9540a', background: '#d9540a', color: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>{action.label}</button>}
  </div>
);

function Root() {
  const phase = useSession(s => s.phase);
  const [job, setJob] = useState<Job | null>(null);
  useEffect(() => { void bootSession(); }, []);
  // Oturum düşerse (süre doldu / çıkış) çizim ekranı da kapanır.
  useEffect(() => { if (phase !== 'in') setJob(null); }, [phase]);
  const exitCad = useCallback(() => setJob(null), []);
  if (phase === 'boot') return <Splash text="Yükleniyor…" />;
  if (phase === 'offline') return <Splash text="Yago sunucusuna ulaşılamadı. İnternet bağlantınızı denetleyip yeniden deneyin." action={{ label: 'Yeniden dene', run: () => { useSession.setState({ phase: 'boot' }); void bootSession(); } }} />;
  if (phase === 'out') return <Login />;
  if (job) return <Suspense fallback={<Splash text="Çizim ekranı açılıyor…" />}><CadApp job={job} onExit={exitCad} /></Suspense>;
  return <ErpShell onOpenJob={setJob} />;
}

createRoot(document.getElementById('root')!).render(<Root />);
