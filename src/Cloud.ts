/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   YAGO BULUT — kayıt mekanizmasının istemci tarafı (CAD ve ERP ortak kullanır)
   ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
   1) OTURUM      firma adı + kullanıcı adı + şifre → belirteç (token). Yago firması = yönetici (admin).
   2) API         müşteri / proje / iş kayıtları ve admin uçları için tek `api()` çağrısı.
   3) DOSYALAR    firmanın bulut klasörü (kota: firmanın tüm kullanıcılarının ortak alanı). Alt klasörler dosya tipine göre (FOLDERS).
                  Okumada "varsayılan" katman (Yago'nun klasörü) firmanın altına serilir: firmada yoksa varsayılandan gelir.
      DAĞITIM     Yago'nun klasörü DAĞITIM DEPOSUDUR: katalog, malzeme, aksesuar ve hazır modeller oradan bütün firmalara gider; Yago güncelleyince
                  firmalar programı bir sonraki açışında alır. Firma bir şeyi değiştirirse YALNIZ o değişiklik kendi klasörüne yazılır.
   4) KÜTÜPHANE   CAD'in tarayıcıdaki kütüphaneleri (IndexedDB) bulutla eşitlenir: açılışta buluttan çekilir, her kayıt buluta da yazılır.
   5) STOK        stok kartları ve çizim programındaki kayıtların (menteşe, ray, malzeme …) stok kartı bağlantıları: panel (src/erp/Mrp.tsx) ve
                  çizim programı (src/cad/Ui.tsx › StockLink) aynı listeyi kullanır. Veri sunucudadır (D1), tarayıcıda saklanmaz.
   Sunucu: server/worker.js (Cloudflare Worker + D1 + R2).
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
import { create } from 'zustand';

/** Yayındaki servis. Geliştirmede (StackBlitz / localhost) buraya bağlanılır; yayında uygulama ile API aynı adrestedir (/api). */
const REMOTE_API = 'https://yago.gokeroznc.workers.dev/api';
const ENV = import.meta.env as unknown as Record<string, string | boolean | undefined>;
export const API_BASE = (typeof ENV.VITE_YAGO_API === 'string' && ENV.VITE_YAGO_API ? ENV.VITE_YAGO_API : ENV.DEV ? REMOTE_API : '/api').replace(/\/+$/, '');

/** Firma klasörünün alt klasörleri — her kayıt dosya tipine göre buralardan birine gider. */
export const FOLDERS = {
  /** çizimler: cizimler/<iş>/cizim.yago */ drawings: 'cizimler',
  /** dolap kataloğu: katalog/<kayıt>.json */ catalog: 'katalog',
  /** aksesuar / malzeme kütüphaneleri: kutuphane/<kütüphane>/<depo>/<kayıt>.ygr */ library: 'kutuphane',
  /** görseller (iş önizlemeleri …) */ images: 'gorseller',
  /** belgeler (teklif, sözleşme … — ileride) */ docs: 'belgeler',
  /** programla gelen modeller ve levha dokuları: hazir/<yol> (yalnız Yago'nun deposunda) */ ready: 'hazir',
} as const;
export const FOLDER_LABEL: Record<string, string> = {
  cizimler: 'Çizimler', katalog: 'Dolap kataloğu', kutuphane: 'Kütüphaneler', gorseller: 'Görseller', belgeler: 'Belgeler', hazir: 'Hazır modeller ve levhalar', '': 'Diğer',
};

export interface CloudUser { id: string; username: string; display_name: string | null; role: 'owner' | 'user' }
export interface CloudCompany { id: string; name: string; slug: string; is_admin: boolean; quota_bytes: number; used_bytes: number; license_until: string | null }
export interface CloudFile { path: string; size: number; content_type: string | null; etag: string | null; updated_at: number; scope: 'company' | 'default'; /** firmanın dosyası Yago'nunkini örtüyor → Yago'nunkinin sürümü */ over?: string }
export type FileScope = 'company' | 'default' | 'all';
export class CloudError extends Error {
  status: number; data: Record<string, unknown> | null;
  constructor(status: number, message: string, data: Record<string, unknown> | null = null) { super(message); this.status = status; this.data = data; }
}
export const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/* ───────────────────────────── 1. OTURUM ───────────────────────────── */
export interface SessionState {
  /** boot: açılışta oturum sınanıyor · out: giriş ekranı · in: içeride · offline: sunucuya ulaşılamadı */
  phase: 'boot' | 'out' | 'in' | 'offline';
  /** veritabanı boş: ilk kurulum (Yago yönetici hesabı) yapılacak */ needsSetup: boolean;
  /** dosya içeriklerinin durduğu yer */ backend: 'r2' | 'd1' | null;
  token: string | null; user: CloudUser | null; company: CloudCompany | null;
}
const TOKEN_KEY = 'yagocloud.token', LAST_COMPANY_KEY = 'yagocloud.lastCompany', LAST_LOGIN_KEY = 'yagocloud.lastLogin';
const ls = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string | null): void { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* özel kip */ } },
};
export const useSession = create<SessionState>(() => ({ phase: 'boot', needsSetup: false, backend: null, token: ls.get(TOKEN_KEY), user: null, company: null }));
const sget = useSession.getState, sset = useSession.setState;
export const isAdmin = (): boolean => !!sget().company?.is_admin;
/** Giriş ekranında son kullanılan firma / kullanıcı adı (şifre saklanmaz). */
export const lastLogin = (): { company: string; username: string } => { try { return { company: '', username: '', ...JSON.parse(ls.get(LAST_LOGIN_KEY) ?? '{}') }; } catch { return { company: '', username: '' }; } };

type Init = { method?: string; body?: unknown; raw?: BodyInit; type?: string };
async function call(path: string, init: Init = {}): Promise<Response> {
  const { token } = sget(), headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (init.raw !== undefined) { body = init.raw; headers['Content-Type'] = 'application/octet-stream'; if (init.type) headers['X-File-Type'] = init.type; }
  else if (init.body !== undefined) { body = JSON.stringify(init.body); headers['Content-Type'] = 'application/json'; }
  let res: Response;
  try { res = await fetch(API_BASE + path, { method: init.method ?? 'GET', headers, body, cache: 'no-store' }); }
  catch { throw new CloudError(0, 'Sunucuya ulaşılamadı. İnternet bağlantınızı denetleyin.'); }
  // Oturum düştü (süresi doldu / başka yerden kapatıldı): giriş ekranına dön.
  if (res.status === 401 && token && !path.startsWith('/auth/login') && !path.startsWith('/setup')) { ls.set(TOKEN_KEY, null); sset({ phase: 'out', token: null, user: null, company: null }); }
  return res;
}
/** JSON uç çağrısı. Hata: CloudError (mesaj kullanıcıya gösterilecek Türkçe metin). */
export async function api<T = Record<string, unknown>>(path: string, init: Init = {}): Promise<T> {
  const res = await call(path, init);
  const data = await res.json().catch(() => null) as Record<string, unknown> | null;
  if (!res.ok) throw new CloudError(res.status, (data?.error as string) ?? `Sunucu hatası (${res.status}).`, data);
  return data as T;
}
type SessionReply = { token?: string; user: CloudUser; company: CloudCompany };
function enter(r: SessionReply, token: string): void {
  ls.set(TOKEN_KEY, token);
  swapLocalState(r.company.id);
  sset({ phase: 'in', token, user: r.user, company: r.company, needsSetup: false });
}
/** Uygulama açılışı: servis durumu + kayıtlı belirteç geçerliyse doğrudan içeri. */
export async function bootSession(): Promise<void> {
  try {
    const h = await api<{ needs_setup: boolean; storage: 'r2' | 'd1' }>('/health');
    sset({ needsSetup: h.needs_setup, backend: h.storage });
    const token = sget().token;
    if (!token || h.needs_setup) { sset({ phase: 'out' }); return; }
    try { enter(await api<SessionReply>('/auth/me'), token); }
    catch (e) { if (e instanceof CloudError && e.status === 0) throw e; ls.set(TOKEN_KEY, null); sset({ phase: 'out', token: null }); }
  } catch { sset({ phase: 'offline' }); }
}
export async function login(company: string, username: string, password: string): Promise<void> {
  const r = await api<SessionReply>('/auth/login', { method: 'POST', body: { company, username, password } });
  ls.set(LAST_LOGIN_KEY, JSON.stringify({ company, username }));
  enter(r, r.token!);
}
/** İlk kurulum: Yago (yönetici) firması ve ilk yönetici hesabı. Yalnız veritabanı boşken çalışır. */
export async function setupAdmin(company: string, username: string, password: string, displayName: string): Promise<void> {
  const r = await api<SessionReply>('/setup', { method: 'POST', body: { company, username, password, display_name: displayName } });
  ls.set(LAST_LOGIN_KEY, JSON.stringify({ company, username }));
  enter(r, r.token!);
}
/** Çıkış: oturum kapanır ve sayfa yenilenir (CAD'in bellekteki kütüphaneleri önceki firmaya aitti). */
export async function logout(): Promise<void> {
  try { await api('/auth/logout', { method: 'POST' }); } catch { /* zaten düşmüş olabilir */ }
  ls.set(TOKEN_KEY, null);
  location.reload();
}
/** Tarayıcıdaki CAD ayarları (`yago.` / `yago-` anahtarları: "hazır kayıtlar eklendi" işaretleri, son kullanılanlar) FİRMAYA özeldir:
 *  aynı tarayıcıda başka firma girince öncekinin ayarları kenara alınır, bu firmanınkiler (varsa) geri konur. */
function swapLocalState(companyId: string): void {
  try {
    const last = ls.get(LAST_COMPANY_KEY);
    if (last === companyId) return;
    const mine = (k: string) => k.startsWith('yago.') || k.startsWith('yago-');
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter(mine);
    if (last) localStorage.setItem(`yagocloud.ls.${last}`, JSON.stringify(Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)]))));
    // İlk kez bulut oturumu açılıyorsa (last yok) eldeki ayarlar bu firmanın sayılır — silinmez.
    if (last) {
      for (const k of keys) localStorage.removeItem(k);
      const saved = JSON.parse(localStorage.getItem(`yagocloud.ls.${companyId}`) ?? '{}') as Record<string, string>;
      for (const [k, v] of Object.entries(saved)) if (mine(k) && typeof v === 'string') localStorage.setItem(k, v);
    }
    localStorage.setItem(LAST_COMPANY_KEY, companyId);
  } catch { /* depolama kapalı */ }
}

/* ───────────────────────────── 3. DOSYALAR ───────────────────────────── */
const setUsage = (r: { used_bytes?: number; quota_bytes?: number }): void => {
  const c = sget().company; if (!c || typeof r.used_bytes !== 'number') return;
  sset({ company: { ...c, used_bytes: r.used_bytes, quota_bytes: typeof r.quota_bytes === 'number' ? r.quota_bytes : c.quota_bytes } });
};
export interface StorageInfo { quota_bytes: number; used_bytes: number; backend: 'r2' | 'd1'; file_count: number; folders: Array<{ folder: string; count: number; bytes: number }> }
const q = (o: Record<string, string>) => new URLSearchParams(o).toString();
export const files = {
  async list(prefix = '', scope: FileScope = 'company'): Promise<CloudFile[]> { return (await api<{ files: CloudFile[] }>(`/files?${q({ prefix, scope })}`)).files; },
  /** Dosya içeriği; yoksa null. `scope: 'all'` = firmada yoksa varsayılandan. */
  async get(path: string, scope: FileScope = 'all'): Promise<ArrayBuffer | null> {
    const res = await call(`/files/content?${q({ path, scope })}`);
    if (res.status === 404) return null;
    if (!res.ok) { const d = await res.json().catch(() => null) as Record<string, unknown> | null; throw new CloudError(res.status, (d?.error as string) ?? `Dosya okunamadı (${res.status}).`, d); }
    return res.arrayBuffer();
  },
  async getJson<T>(path: string, scope: FileScope = 'all'): Promise<T | null> { const b = await files.get(path, scope); return b ? JSON.parse(new TextDecoder().decode(b)) as T : null; },
  /** Firmanın klasörüne yazar (Yago girişinde: varsayılanlar klasörüne). Kota dolmuşsa CloudError 507. */
  async put(path: string, data: Blob | ArrayBuffer | Uint8Array | string, type = 'application/octet-stream'): Promise<CloudFile> {
    const raw = typeof data === 'string' ? new Blob([data], { type }) : data instanceof Blob ? data : new Blob([data as BlobPart], { type });
    const r = await api<{ file: CloudFile; used_bytes: number; quota_bytes: number }>(`/files/content?${q({ path })}`, { method: 'PUT', raw, type });
    setUsage(r);
    return r.file;
  },
  putJson(path: string, value: unknown): Promise<CloudFile> { return files.put(path, JSON.stringify(value), 'application/json'); },
  async remove(path: string): Promise<void> { setUsage(await api(`/files?${q({ path })}`, { method: 'DELETE' })); },
  async removeFolder(prefix: string): Promise<number> { const r = await api<{ deleted: number; used_bytes: number; quota_bytes: number }>(`/files?${q({ prefix })}`, { method: 'DELETE' }); setUsage(r); return r.deleted; },
  async usage(): Promise<StorageInfo> { const r = await api<StorageInfo>('/storage'); setUsage(r); return r; },
};
/** Görsel dosyası → <img src> için geçici adres (oturum başlığı gerektiğinden doğrudan bağlantı verilemez). Aynı yol + sürüm bir kez iner. */
const _urls = new Map<string, Promise<string | null>>();
export function fileUrl(path: string, version: number | string = ''): Promise<string | null> {
  const key = `${sget().company?.id}|${path}|${version}`;
  let p = _urls.get(key);
  if (!p) {
    p = files.get(path).then(b => (b ? URL.createObjectURL(new Blob([b])) : null)).catch(() => null);
    _urls.set(key, p);
    if (_urls.size > 300) { const first = _urls.keys().next().value as string; void _urls.get(first)?.then(u => u && URL.revokeObjectURL(u)); _urls.delete(first); }
  }
  return p;
}
/** Silinen / yenilenen görselin tarayıcıda tuttuğu bellek bırakılır. */
export function dropFileUrl(path: string): void {
  for (const [k, p] of _urls) if (k.split('|')[1] === path) { _urls.delete(k); void p.then(u => u && URL.revokeObjectURL(u)); }
}
/* HAZIR DOSYALAR (dağıtım deposu): programla gelen modeller / levha dokuları depodan okunur (server/worker.js › HAZIR DOSYALAR). Adresteki sürüm
   dosyayı tarayıcıda kalıcı saklatır; Yago dosyayı değiştirince adres değişir. Depoda olmayan ya da okunamayan dosya yayının içinden gelir. */
let _hazir: Promise<Record<string, string>> | null = null;
const hazirIndex = (): Promise<Record<string, string>> => (_hazir ??= ENV.DEV ? Promise.resolve({}) /* geliştirmede eldeki dosyalar */ : call('/hazir').then(async r => (r.ok ? ((await r.json()) as { files: Record<string, string> }).files ?? {} : {})).catch(() => ({})));
const hazirPath = (path: string) => path.split('/').map(encodeURIComponent).join('/');
/** Dosyanın adresi (`<img src>` de olur). `path`: public/ altındaki yolu, ör. `decor/bed-01.glb`. */
export async function hazirUrl(path: string): Promise<string> {
  const v = (await hazirIndex())[path];
  return v ? `${API_BASE}/hazir/${hazirPath(path)}?v=${encodeURIComponent(v)}` : `${import.meta.env.BASE_URL}${hazirPath(path)}`;
}
export async function hazirFetch(path: string): Promise<Response> {
  const url = await hazirUrl(path), own = `${import.meta.env.BASE_URL}${hazirPath(path)}`;
  if (url !== own) { try { const r = await fetch(url); if (r.ok) return r; } catch { /* yedeğe düş */ } }
  return fetch(own);
}
export interface HazirSync { total: number; moved: number; remaining: number }
/** Yago girişi: yeni yayındaki hazır dosyalar depoya aktarılır (değişmeyenler atlanır). Aynı anda tek aktarma sürer. */
export const useHazirSync = create<{ running: boolean; done: number; total: number; error: string | null; finished: boolean }>(() => ({ running: false, done: 0, total: 0, error: null, finished: false }));
export async function syncHazir(): Promise<void> {
  if (!isAdmin() || useHazirSync.getState().running) return;
  useHazirSync.setState({ running: true, error: null, finished: false });
  try {
    for (;;) {
      const r = await api<HazirSync & Record<string, unknown>>('/admin/hazir', { method: 'POST' });
      useHazirSync.setState({ total: r.total, done: r.total - r.remaining });
      if (r.moved) _hazir = null;
      if (!r.remaining || !r.moved) break;
    }
    useHazirSync.setState({ finished: true });
  } catch (e) { useHazirSync.setState({ error: errText(e) }); }
  finally { useHazirSync.setState({ running: false }); }
}
export function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'], i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024))), v = n / 1024 ** i;
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(v >= 10 ? 1 : 2).replace(/\.?0+$/, '')} ${u[i]}`;
}

/* ───────────────────────────── AÇILIŞ ÖNBELLEĞİ (yalnız bu tarayıcı) ─────────────────────────────
   Çizim dosyası küçük kalsın diye geometri YAZILMAZ; açılışta motor üretir. Üretilmiş sahne ayrıca bu tarayıcıda (IndexedDB) saklanır: aynı dosya
   yeniden açılınca motor hiç çalışmaz. `sig` tutmazsa (dosya, kütüphane ya da program sürümü değişti) kullanılmaz. En son açılan çizimler durur. */
const OPEN_DB = 'yago-open', OPEN_KEEP = 14, OPEN_MAX = 160 * 1024 * 1024;
type OpenMeta = { id: string; sig: string; size: number; at: number };
const openDb = (): Promise<IDBDatabase | null> => new Promise(res => {
  try {
    const r = indexedDB.open(OPEN_DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('data', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => res(null); r.onblocked = () => res(null);
  } catch { res(null); }
});
export const openCache = {
  async get<T>(id: string, sig: string): Promise<T | null> {
    const db = await openDb(); if (!db) return null;
    try {
      const m = await idbReq<OpenMeta | undefined>(db.transaction('meta').objectStore('meta').get(id));
      if (!m || m.sig !== sig) return null;
      const d = await idbReq<{ data: T } | undefined>(db.transaction('data').objectStore('data').get(id));
      if (!d) return null;
      const tx = db.transaction('meta', 'readwrite'); tx.objectStore('meta').put({ ...m, at: Date.now() }); await idbDone(tx);
      return d.data;
    } finally { db.close(); }
  },
  async put(id: string, sig: string, data: unknown, size: number): Promise<void> {
    const db = await openDb(); if (!db) return;
    try {
      if (size > OPEN_MAX / 2) return;
      const tx = db.transaction(['meta', 'data'], 'readwrite'); tx.objectStore('data').put({ id, data }); tx.objectStore('meta').put({ id, sig, size, at: Date.now() } satisfies OpenMeta); await idbDone(tx);
      const all = ((await idbReq<OpenMeta[]>(db.transaction('meta').objectStore('meta').getAll())) ?? []).sort((a, b) => b.at - a.at);
      let sum = 0; await dropOpen(db, all.filter((m, i) => { sum += m.size; return i >= OPEN_KEEP || (i > 0 && sum > OPEN_MAX); }).map(m => m.id));
    } finally { db.close(); }
  },
  /** Silinmiş işlerin önbelleği kalkar (`keep` = duran işler); `drop` = tek iş. */
  async keepOnly(keep: string[]): Promise<void> {
    const db = await openDb(); if (!db) return;
    try { const live = new Set(keep); await dropOpen(db, ((await idbReq(db.transaction('meta').objectStore('meta').getAllKeys())) ?? []).map(String).filter(id => !live.has(id))); } finally { db.close(); }
  },
  async drop(id: string): Promise<void> { const db = await openDb(); if (db) try { await dropOpen(db, [id]); } finally { db.close(); } },
};
async function dropOpen(db: IDBDatabase, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const tx = db.transaction(['meta', 'data'], 'readwrite'); for (const id of ids) { tx.objectStore('meta').delete(id); tx.objectStore('data').delete(id); } await idbDone(tx);
}

/* ───────────────────────────── 4. KÜTÜPHANE EŞİTLEME (IndexedDB ↔ bulut) ─────────────────────────────
   CAD'in kütüphaneleri (aksesuar modelleri, ayaklar, bağlayıcılar, raylar, menteşeler, malzemeler …) tarayıcıda IndexedDB'de durur; bulut asıl
   kaynaktır, IndexedDB onun yerel önbelleği:
     ÇEK   (CAD açılırken)  bulutta değişen kayıtlar indirilir (önce varsayılanlar, firmanın aynı kaydı onu örter), bulutta silinen yerelde silinir.
     LİSTE KAYITLARI        (sahne aksesuarları, raylar, menteşeler, malzemeler …) tek kayıtta durur; firma için FARK olarak yazılır — bkz. FARK.
     YAZ   (her kayıt)      kütüphane kaydı IndexedDB'ye yazılırken buluta da gönderilir → firma klasörü / kutuphane / <kütüphane> / <depo> / <kayıt>.ygr
   Hazır (koddan gelen) kayıtlar buluta gönderilmez (`quiet`): onlar her kurulumda zaten vardır. İstisna: Yago girişi — orada her kayıt
   varsayılanlar klasörüne gider, böylece Yago'nun kütüphanesi bütün firmaların başlangıç kütüphanesi olur.
   Veritabanı adı firmaya özeldir (aynı tarayıcıda iki firma birbirinin kütüphanesini görmez); Yago eski adı kullanır (mevcut kütüphane korunur). */
export const LIB_DBS = {
  aksesuar: { name: 'yago-accessories', version: 3, stores: ['models', 'legModels', 'legPresets', 'layers', 'connectors', 'settings'] },
  malzeme: { name: 'yago-materials', version: 1, stores: ['lib', 'imgs'] },
} as const;
export type LibKey = keyof typeof LIB_DBS;
export const libDbName = (key: LibKey): string => { const c = sget().company; return LIB_DBS[key].name + (c && !c.is_admin ? `@${c.id}` : ''); };
const libPath = (key: LibKey, store: string, id: string) => `${FOLDERS.library}/${key}/${store}/${encodeURIComponent(id)}.ygr`;
const manifestKey = (key: LibKey) => `yagocloud.lib.${sget().company?.id}.${key}`;
const readManifest = (key: LibKey): Record<string, string> => { try { return JSON.parse(ls.get(manifestKey(key)) ?? '{}') as Record<string, string>; } catch { return {}; } };
const writeManifest = (key: LibKey, m: Record<string, string>) => ls.set(manifestKey(key), JSON.stringify(m));

/** KAYIT PAKETİ (.ygr): JSON + içindeki ikili veriler (ArrayBuffer / Blob) tek dosyada. [4: "YGR1"] [4: başlık boyu] [başlık JSON] [ikililer…] */
export async function packRecord(value: unknown): Promise<Blob> {
  const bins: Array<ArrayBuffer | Blob> = [], meta: Array<{ size: number; kind: 'ab' | 'u8' | 'blob'; type?: string }> = [];
  const walk = (v: unknown): unknown => {
    if (v instanceof ArrayBuffer) { bins.push(v); meta.push({ size: v.byteLength, kind: 'ab' }); return { $bin: bins.length - 1 }; }
    if (ArrayBuffer.isView(v)) { const b = v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) as ArrayBuffer; bins.push(b); meta.push({ size: b.byteLength, kind: 'u8' }); return { $bin: bins.length - 1 }; }
    if (typeof Blob !== 'undefined' && v instanceof Blob) { bins.push(v); meta.push({ size: v.size, kind: 'blob', type: v.type }); return { $bin: bins.length - 1 }; }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const head = new TextEncoder().encode(JSON.stringify({ v: walk(value), bins: meta }));
  const pre = new Uint8Array(8); pre.set([0x59, 0x47, 0x52, 0x31]); new DataView(pre.buffer).setUint32(4, head.length, true);
  return new Blob([pre, head, ...bins], { type: 'application/x-yago-record' });
}
export function unpackRecord(buf: ArrayBuffer): unknown {
  const u8 = new Uint8Array(buf);
  if (u8.length < 8 || u8[0] !== 0x59 || u8[1] !== 0x47 || u8[2] !== 0x52 || u8[3] !== 0x31) return JSON.parse(new TextDecoder().decode(u8));   // düz JSON
  const n = new DataView(buf).getUint32(4, true), head = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + n))) as { v: unknown; bins: Array<{ size: number; kind: string; type?: string }> };
  let off = 8 + n;
  const parts = head.bins.map(b => { const part = buf.slice(off, off + b.size); off += b.size; return b.kind === 'blob' ? new Blob([part], { type: b.type || '' }) : b.kind === 'u8' ? new Uint8Array(part) : part; });
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o.$bin === 'number' && Object.keys(o).length === 1) return parts[o.$bin];
      return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(head.v);
}
function openLibDb(key: LibKey): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    try {
      const d = LIB_DBS[key], r = indexedDB.open(libDbName(key), d.version);
      r.onupgradeneeded = () => { for (const s of d.stores) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); };
      r.onsuccess = () => resolve(r.result); r.onerror = () => resolve(null); r.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}
const idbReq = <T>(r: IDBRequest<T>): Promise<T | null> => new Promise(res => { r.onsuccess = () => res(r.result); r.onerror = () => res(null); });
const idbDone = (t: IDBTransaction): Promise<void> => new Promise(res => { t.oncomplete = () => res(); t.onerror = () => res(); t.onabort = () => res(); });

let _quiet = 0;
const _pending = new Map<string, ReturnType<typeof setTimeout>>();
const _uploads = new Set<Promise<unknown>>();
export interface LibSyncState { /** ÇEK sürüyor: i / n kayıt */ pulling: { done: number; total: number } | null; /** son yazma hatası (kota doldu …) */ error: string | null; /** bekleyen / süren gönderim sayısı */ busy: number }
export const useLibSync = create<LibSyncState>(() => ({ pulling: null, error: null, busy: 0 }));
const track = <T>(p: Promise<T>): Promise<T> => {
  _uploads.add(p); useLibSync.setState({ busy: _uploads.size + _pending.size });
  void p.catch(() => undefined).finally(() => { _uploads.delete(p); useLibSync.setState({ busy: _uploads.size + _pending.size }); });
  return p;
};

/* ───────────────────────────── FARK: firmanın değişiklikleri ─────────────────────────────
   Liste kayıtlarında (`settings/*`, malzeme `lib`) yüzlerce öğe TEK dosyadadır. Firma bir öğeyi değiştirince listenin tamamı kendi klasörüne
   kopyalansaydı Yago'nun sonraki güncellemeleri o firmaya hiç ulaşmazdı. Bunun yerine firma dosyasında yalnız fark durur:
     set    eklenen / içeriği değişen öğe (bütün hâliyle: o öğe artık firmanındır)
     patch  yalnız yeri, adı, başlığı, yıldızı değişen öğe (geri kalanı Yago'dan güncellenmeye devam eder)
     gone   firmanın sildiği öğe (Yago güncelleyince geri gelmez)
   Açılışta: Yago'nun kaydı + firmanın farkı = yerel kayıt. Yago'nun kendi kaydı da fark olarak buluttaki SON hâlin üstüne yazılır → iki
   cihazda açık eski sekme öbürünün eklediğini silmez. */
type Rec = Record<string, unknown>;
type Item = Rec & { id: string };
interface ListFark { set: Record<string, Item>; patch: Record<string, Rec>; gone: string[]; /** firma sırayı değiştirdiyse yeni sıra */ ord?: string[] }
export interface Fark { $fark: 1; id: string; f: Rec; lists: Record<string, ListFark>; strs: Record<string, { add: string[]; del: string[] }> }
const emptyFark = (id: string): Fark => ({ $fark: 1, id, f: {}, lists: {}, strs: {} });
const emptyList = (): ListFark => ({ set: {}, patch: {}, gone: [] });
export const isFark = (v: unknown): v is Fark => !!v && (v as Fark).$fark === 1;
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const isItems = (v: unknown): v is Item[] => Array.isArray(v) && v.every(x => !!x && typeof x === 'object' && typeof (x as Item).id === 'string');
const isStrs = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');
/** Alan sırasından bağımsız eşitlik (tanımsız alan = yok). `skip`: hiçbir derinlikte bakılmayan alanlar. */
function eq(a: unknown, b: unknown, skip?: ReadonlySet<string>): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((x, i) => eq(x, (b as unknown[])[i], skip));
  const x = a as Rec, y = b as Rec;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (!skip?.has(k) && !eq(x[k], y[k], skip)) return false;
  return true;
}
/** Öğenin içeriğine dokunmayan alanlar: yalnız bunlar değiştiyse `patch`. */
const LIGHT = new Set(['order', 'name', 'cat', 'group', 'isDefault', 'updatedAt']);
/** Fark sayılmayan üst alanlar: programın kendi sürüm bilgisi (firmada donarsa Yago'nun yükseltmesi işlemez). */
const VERSION_KEYS = new Set(['id', 'v', 'pack', 'rev']);
const keysOf = (a: Rec, b: Rec) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !eq(a[k], b[k]));
/** Öğelerine değişiklik damgası (`updatedAt`) yazılmayan kayıtlar: bunlarda yeni bir alan da kullanıcının değişikliğidir. */
const UNSTAMPED = new Set(['library', 'panelTypes', 'edgeBands', 'sceneItemCats']);
function diffItems(a: Item[], b: Item[], stamped: boolean): ListFark | null {
  const was = new Map(a.map(x => [x.id, x])), now = new Set(b.map(x => x.id)), out = emptyList();
  for (const x of b) {
    const o = was.get(x.id);
    if (!o) { out.set[x.id] = x; continue; }
    const ks = keysOf(o, x); if (!ks.length) continue;
    // Yeni sürümün okurken eklediği alanlar (eski kayıtta hiç yok, damga aynı) kullanıcının değişikliği değildir.
    if (stamped && ks.every(k => o[k] === undefined && !LIGHT.has(k)) && o.updatedAt === x.updatedAt) continue;
    if (ks.every(k => LIGHT.has(k))) out.patch[x.id] = Object.fromEntries(ks.map(k => [k, x[k] ?? null])); else out.set[x.id] = x;
  }
  out.gone = a.filter(x => !now.has(x.id)).map(x => x.id);
  const both = a.filter(x => now.has(x.id)).map(x => x.id), order = b.filter(x => was.has(x.id)).map(x => x.id);
  if (both.some((id, i) => id !== order[i])) out.ord = b.map(x => x.id);
  return Object.keys(out.set).length || Object.keys(out.patch).length || out.gone.length || out.ord ? out : null;
}
/** a → b değişikliği; yoksa null. */
export function diffRecord(a: Rec, b: Rec): Fark | null {
  const out = emptyFark(String(b.id ?? a.id)), stamped = !UNSTAMPED.has(out.id);
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'id' || eq(a[k], b[k])) continue;
    const x = a[k] ?? [], y = b[k] ?? [];
    if (isItems(x) && isItems(y)) { const d = diffItems(x, y, stamped); if (d) out.lists[k] = d; }
    else if (isStrs(x) && isStrs(y)) { const add = y.filter(s => !x.includes(s)), del = x.filter(s => !y.includes(s)); if (add.length || del.length) out.strs[k] = { add, del }; }
    else out.f[k] = b[k] ?? null;
  }
  return Object.keys(out.f).length || Object.keys(out.lists).length || Object.keys(out.strs).length ? out : null;
}
const patched = (x: Item, p: Rec): Item => { const n = { ...x } as Rec; for (const [k, v] of Object.entries(p)) if (v === null) delete n[k]; else n[k] = v; return n as Item; };
/** Eski fark + yeni değişiklik → tek fark. */
export function joinFark(a: Fark, b: Fark): Fark {
  const o = plain(a); o.f = { ...o.f, ...b.f };
  for (const [k, d] of Object.entries(b.lists)) {
    const l = (o.lists[k] ??= emptyList()), gone = new Set(l.gone);
    for (const [id, x] of Object.entries(d.set)) { l.set[id] = x; delete l.patch[id]; gone.delete(id); }
    for (const [id, p] of Object.entries(d.patch)) { if (l.set[id]) l.set[id] = patched(l.set[id], p); else l.patch[id] = { ...l.patch[id], ...p }; }
    for (const id of d.gone) { delete l.set[id]; delete l.patch[id]; gone.add(id); }
    l.gone = [...gone]; if (d.ord) l.ord = d.ord;
  }
  for (const [k, d] of Object.entries(b.strs)) {
    const s = (o.strs[k] ??= { add: [], del: [] });
    o.strs[k] = { add: [...new Set([...s.add.filter(x => !d.del.includes(x)), ...d.add])], del: [...new Set([...s.del.filter(x => !d.add.includes(x)), ...d.del])] };
  }
  return o;
}
/** Kayıt + fark. */
export function applyFark(base: Rec, d: Fark): Rec {
  const o: Rec = { ...base };
  for (const [k, v] of Object.entries(d.f)) if (v === null) delete o[k]; else o[k] = v;
  for (const [k, l] of Object.entries(d.lists)) {
    const from = isItems(o[k]) ? o[k] as Item[] : [], gone = new Set(l.gone), have = new Set(from.map(x => x.id));
    let list = from.filter(x => !gone.has(x.id)).map(x => l.set[x.id] ?? (l.patch[x.id] ? patched(x, l.patch[x.id]) : x));
    list.push(...Object.values(l.set).filter(x => !have.has(x.id)));
    if (l.ord) { const at = new Map(l.ord.map((id, i) => [id, i])); list = list.map((x, i) => ({ x, k: at.get(x.id) ?? 1e6 + i })).sort((p, q2) => p.k - q2.k).map(p => p.x); }
    o[k] = list;
  }
  for (const [k, s] of Object.entries(d.strs)) o[k] = [...new Set([...(isStrs(o[k]) ? o[k] as string[] : []).filter(x => !s.del.includes(x)), ...s.add])];
  return o;
}
/** Eskiden listenin TAMAMI firmaya kopyalanmıştı: o kopyadan firmanın kendi değişiklikleri ayıklanır. Kopyada bulunmayan öğe "silinmiş" sayılmaz
 *  (Yago sonradan eklemiş olabilir); içerik aynıysa ya da Yago'nunki daha yeniyse Yago'nunki geçerlidir. */
export function farkOfCopy(def: Rec, own: Rec): Fark {
  const noise = new Set(['createdAt', 'id']), d = diffRecord(def, own) ?? emptyFark(String(own.id));
  for (const k of Object.keys(d.f)) if (VERSION_KEYS.has(k)) delete d.f[k];
  for (const [k, l] of Object.entries(d.lists)) {
    const defs = new Map((isItems(def[k]) ? def[k] as Item[] : []).map(x => [x.id, x])), stamped = [...defs.values(), ...Object.values(l.set)].some(x => !!x.updatedAt);
    l.gone = []; delete l.ord;
    for (const [id, x] of Object.entries(l.set)) { const o = defs.get(id); if (o && (eq(o, x, noise) || (stamped && Number(x.updatedAt ?? 0) <= Number(o.updatedAt ?? 0)))) delete l.set[id]; }
  }
  for (const s of Object.values(d.strs)) s.del = [];
  return d;
}

/** Liste kaydı mı (fark olarak yazılır). */
const isListRec = (key: LibKey, store: string): boolean => store === 'settings' || (key === 'malzeme' && store === 'lib');
/** Liste kaydının bu tarayıcıdaki izi: hangi bulut sürümlerinden kurulduğu, son görülen hâli ve henüz gönderilemeyen değişiklik. */
interface Trace { k: string; def: string; own: string; seen: Rec | null; pend: Fark | null; /** kayıt bulutta hiç yok: tamamı gönderilecek */ full?: boolean }
const TRACE_DB = 'yago-dagitim';
let _trace: Promise<IDBDatabase | null> | null = null;
const traceDb = (): Promise<IDBDatabase | null> => (_trace ??= new Promise(res => {
  try {
    const r = indexedDB.open(TRACE_DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('iz', { keyPath: 'k' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => res(null); r.onblocked = () => res(null);
  } catch { res(null); }
}));
const traceKey = (path: string) => `${sget().company?.id}|${path}`;
async function getTrace(path: string): Promise<Trace | null> { const d = await traceDb(); return d ? (await idbReq(d.transaction('iz').objectStore('iz').get(traceKey(path)) as IDBRequest<Trace | undefined>)) ?? null : null; }
async function setTrace(path: string, t: Omit<Trace, 'k'>): Promise<void> { const d = await traceDb(); if (!d) return; const tx = d.transaction('iz', 'readwrite'); tx.objectStore('iz').put({ ...t, k: traceKey(path) }); await idbDone(tx); }
/** Aynı kaydın okuma / yazma / gönderme işleri sırayla. */
const _turn = new Map<string, Promise<unknown>>();
function inTurn<T>(path: string, job: () => Promise<T>): Promise<T> {
  const p = (_turn.get(path) ?? Promise.resolve()).catch(() => undefined).then(job);
  _turn.set(path, p); return p;
}
const readCloud = async (path: string, scope: FileScope): Promise<Rec | null> => { const b = await files.get(path, scope); return b ? unpackRecord(b) as Rec : null; };
/** Kullanıcının değiştirdiği liste kaydı: fark izde birikir, kısa gecikmeyle gönderilir. */
function putListRec(path: string, raw: Rec, quiet: boolean): void {
  const value = plain(raw);
  void track(inTurn(path, async () => {
    const t: Omit<Trace, 'k'> = await getTrace(path) ?? { def: '', own: '', seen: null, pend: null };
    if (quiet) { await setTrace(path, { ...t, seen: value }); return; }
    const d = t.seen ? diffRecord(t.seen, value) : null, full = t.full || !t.seen;
    if (!d && !full) return;
    await setTrace(path, { ...t, seen: value, full, pend: d ? (t.pend ? joinFark(t.pend, d) : d) : t.pend });
    sendSoon(path);
  }));
}
function sendSoon(path: string): void {
  const old = _pending.get(path); if (old) clearTimeout(old);
  _pending.set(path, setTimeout(() => {
    _pending.delete(path);
    void track(inTurn(path, () => sendListRec(path)).then(() => { if (useLibSync.getState().error) useLibSync.setState({ error: null }); })
      .catch(e => { console.warn('[YAGO][BULUT] kütüphane değişikliği gönderilemedi (sonraki kayıtta / açılışta yeniden denenir):', path, e); useLibSync.setState({ error: errText(e) }); }));
  }, 700));
  useLibSync.setState({ busy: _uploads.size + _pending.size });
}
async function sendListRec(path: string): Promise<void> {
  const t = await getTrace(path); if (!t?.seen || (!t.pend && !t.full)) return;
  const admin = isAdmin(), cloud = await readCloud(path, admin ? 'default' : 'company'), def = admin ? null : await readCloud(path, 'default');
  let out: Rec;
  // Yago'nun kaydı · Yago'da karşılığı olmayan kayıt: tamamı. İzi olmayan tarayıcı buluttakini silmez, yalnız yeniliklerini ekler.
  if (admin || !def) out = !cloud || isFark(cloud) ? t.seen : applyFark(cloud, t.pend ?? farkOfCopy(cloud, t.seen));
  else {
    const mine = isFark(cloud) ? cloud : cloud ? farkOfCopy(def, cloud) : emptyFark(String(t.seen.id));
    out = (t.pend ? joinFark(mine, t.pend) : farkOfCopy(def, t.seen)) as unknown as Rec;
  }
  const f = await files.put(path, await packRecord(out), 'application/x-yago-record');
  // Buluttaki kayıtta başka bir cihazın değişikliği de varsa buradaki hâl eksiktir: sürüm yazılmaz, bir sonraki açılışta yeniden indirilir.
  const all = isFark(out) ? applyFark(def!, out) : out, tag = eq(all, t.seen) ? f.etag ?? '' : '';
  await setTrace(path, { ...t, ...(admin ? { def: tag } : { own: tag }), pend: null, full: false });
}
/** Firmanın sildiği Yago kayıtları (tek dosyalı olanlar: bağlayıcı, model …) — sonraki açılışta geri gelmesin. */
const hidePath = (key: LibKey) => `${FOLDERS.library}/${key}/_gizli.json`;
const readHidden = async (key: LibKey): Promise<string[]> => { const h = await files.getJson<{ paths?: string[] }>(hidePath(key), 'company'); return Array.isArray(h?.paths) ? h!.paths! : []; };
const setHidden = (key: LibKey, path: string, on: boolean): Promise<void> => inTurn(hidePath(key), async () => {
  const was = await readHidden(key); if (was.includes(path) === on) return;
  await files.putJson(hidePath(key), { paths: on ? [...was, path] : was.filter(p => p !== path) });
});

/** Kütüphane çekilirken aynı anda inen kayıt sayısı. */
const PULL_AT_ONCE = 12;
const _hidden: Partial<Record<LibKey, Set<string>>> = {};
/** Liste kayıtları: Yago'nun kaydı + firmanın farkı → yerel kayıt (yalnız ikisinden biri değiştiyse). Gönderilememiş değişiklik korunur, yeniden gönderilir. */
async function pullListRecs(db: IDBDatabase, def: CloudFile[], own: CloudFile[], m: Record<string, string>): Promise<number> {
  const defs = new Map(def.map(f => [f.path, f])), owns = new Map(own.map(f => [f.path, f])), admin = isAdmin();
  const one = async (path: string): Promise<number> => {
    const seg = path.split('/'), store = seg[2], id = decodeURIComponent((seg[3] ?? '').replace(/\.ygr$/, ''));
    const df = defs.get(path), of = owns.get(path), tag = { def: df?.etag ?? '', own: of?.etag ?? '' }, t = await getTrace(path);
    if (t && t.def === tag.def && t.own === tag.own) { if (t.pend || t.full) sendSoon(path); return 0; }
    const [d, o] = await Promise.all([df ? readCloud(path, 'default') : null, of ? readCloud(path, 'company') : null]);
    const local = await idbReq(db.transaction(store).objectStore(store).get(id) as IDBRequest<Rec | undefined>) ?? null;
    let value: Rec, pend = t?.pend ?? null, copy: Fark | null = null;
    if (!d) { if (!o || isFark(o)) return 0; value = o; }
    else if (admin) {
      // Bu tarayıcı kaydı zaten eşitlemişti ama izi yok (fark düzeninden önce): yerelde kalmış değişiklik varsa korunur.
      if (!t && local && [tag.def, `d:${tag.def}`].includes(m[path])) pend = diffRecord(d, plain(local));
      value = d;
    } else { if (o && !isFark(o)) copy = farkOfCopy(d, o); const f = copy ?? (o as Fark | null); value = f ? applyFark(d, f) : d; }
    if (pend) value = applyFark(value, pend);
    if (copy) tag.own = (await files.put(path, await packRecord(copy), 'application/x-yago-record')).etag ?? '';   // eski tam kopya → fark
    const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(value); await idbDone(tx);
    await setTrace(path, { ...tag, seen: plain(value), pend });
    if (pend) sendSoon(path);
    return 1;
  };
  const n = await Promise.all([...new Set([...defs.keys(), ...owns.keys()])].map(p => inTurn(p, () => one(p)).catch(e => { console.warn('[YAGO][BULUT] kütüphane listesi indirilemedi:', p, e); return 0; })));
  return n.reduce((a, x) => a + x, 0);
}
export const cloudLib = {
  /** Bu iş sürerken yazılan kütüphane kayıtları buluta gönderilmez (açılıştaki hazır kayıt ekleme / sürüm yükseltme yazıları). Yago'da hep gönderilir. */
  async quiet<T>(work: Promise<T> | (() => Promise<T>), graceMs = 900): Promise<T> {
    _quiet++;
    try { return await (typeof work === 'function' ? work() : work); }
    finally { setTimeout(() => { _quiet--; }, graceMs); }
  },
  /** Kütüphane kaydı yazıldı → buluta (aynı kayda art arda yazımlar tek gönderime iner). */
  put(key: LibKey, store: string, value: unknown): void {
    const s = sget(), id = (value as { id?: unknown } | null)?.id;
    if (s.phase !== 'in' || typeof id !== 'string') return;
    const quiet = _quiet > 0 && !s.company?.is_admin;
    if (isListRec(key, store)) { putListRec(libPath(key, store, id), value as Rec, quiet); return; }
    if (quiet) return;
    const path = libPath(key, store, id), old = _pending.get(path);
    if (old) clearTimeout(old);
    _pending.set(path, setTimeout(() => {
      _pending.delete(path);
      void track((async () => {
        try {
          const f = await files.put(path, await packRecord(value), 'application/x-yago-record');
          const m = readManifest(key); m[path] = f.etag ?? ''; writeManifest(key, m);
          if (!isAdmin() && _hidden[key]?.has(path)) { await setHidden(key, path, false); _hidden[key]!.delete(path); }
          if (useLibSync.getState().error) useLibSync.setState({ error: null });
        } catch (e) { console.warn('[YAGO][BULUT] kütüphane kaydı gönderilemedi:', path, e); useLibSync.setState({ error: errText(e) }); }
      })());
    }, 700));
    useLibSync.setState({ busy: _uploads.size + _pending.size });
  },
  del(key: LibKey, store: string, id: string): void {
    const s = sget(); if (s.phase !== 'in' || (_quiet > 0 && !s.company?.is_admin)) return;
    const path = libPath(key, store, id), old = _pending.get(path);
    if (old) { clearTimeout(old); _pending.delete(path); }
    const m = readManifest(key);
    if (!(path in m)) return;   // bulutta hiç olmadı
    const mine = sget().company?.is_admin;
    void track(files.remove(path).then(async () => {
      const mm = readManifest(key); delete mm[path]; writeManifest(key, mm);
      // Yago'nun kaydıysa dosyası Yago'nun deposunda durur: firma için gizlenir.
      if (!mine && (await files.list(path, 'default')).some(f => f.path === path)) { await setHidden(key, path, true); (_hidden[key] ??= new Set()).add(path); }
    })
      .catch(e => console.warn('[YAGO][BULUT] kütüphane kaydı silinemedi:', path, e)));
  },
  /** ÇEK: buluttaki kütüphaneyi yerel IndexedDB'ye indirir (yalnız değişenler). CAD kütüphaneleri YÜKLEMEDEN ÖNCE çağrılır. Döner: indirilen kayıt sayısı. */
  async pull(key: LibKey): Promise<number> {
    if (sget().phase !== 'in' || typeof indexedDB === 'undefined') return 0;
    const admin = isAdmin(), prefix = `${FOLDERS.library}/${key}/`;
    let def: CloudFile[], own: CloudFile[], hidden: string[];
    try {
      [def, own] = await Promise.all([files.list(prefix, 'default'), admin ? [] : files.list(prefix, 'company')]);
      hidden = own.some(f => f.path === hidePath(key)) ? await readHidden(key) : [];
    } catch (e) { console.warn('[YAGO][BULUT] kütüphane listesi alınamadı:', e); return 0; }
    _hidden[key] = new Set(hidden);
    const listy = (p: string) => isListRec(key, p.split('/')[2]), mine = new Set(own.map(f => f.path)), skip = new Set([...hidden, hidePath(key)]);
    const list = [...def.filter(f => !mine.has(f.path) && !skip.has(f.path)), ...own.filter(f => f.path !== hidePath(key))].filter(f => !listy(f.path));
    const m = readManifest(key), remote = new Map(list.map(f => [f.path, f]));
    // Sürüm = kapsam + etag: firmanın kaydı silinip varsayılana düşünce de (ya da tersi) yeniden iner.
    const ver = (f: CloudFile) => `${f.scope === 'default' ? 'd' : 'c'}:${f.etag ?? ''}`;
    const changed = list.filter(f => m[f.path] !== ver(f) && m[f.path] !== (f.etag ?? '')), gone = Object.keys(m).filter(p => !remote.has(p) && !listy(p));
    const db = await openLibDb(key); if (!db) return 0;
    const parse = (p: string) => { const seg = p.split('/'); return { store: seg[2], id: decodeURIComponent((seg[3] ?? '').replace(/\.ygr$/, '')) }; };
    const stores = new Set<string>(LIB_DBS[key].stores);
    let done = 0;
    if (changed.length) useLibSync.setState({ pulling: { done: 0, total: changed.length } });
    try {
      done += await pullListRecs(db, def.filter(f => listy(f.path)), own.filter(f => listy(f.path)), m);
      let got = 0;
      // Gruplar halinde (hepsi birden değil): büyük modeller belleği şişirmesin.
      for (let i = 0; i < changed.length; i += PULL_AT_ONCE) {
        await Promise.all(changed.slice(i, i + PULL_AT_ONCE).map(async f => {
          const { store } = parse(f.path); if (!stores.has(store)) return;
          try {
            const buf = await files.get(f.path, 'all'); if (!buf) return;
            const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(unpackRecord(buf)); await idbDone(tx);
            m[f.path] = ver(f); done++; got++;
          } catch (e) { console.warn('[YAGO][BULUT] kütüphane kaydı indirilemedi:', f.path, e); }
          useLibSync.setState({ pulling: { done: got, total: changed.length } });
        }));
        writeManifest(key, m);
      }
      for (const p of gone) {
        const { store, id } = parse(p);
        if (stores.has(store)) { const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).delete(id); await idbDone(tx); }
        delete m[p];
      }
      writeManifest(key, m);
    } finally { db.close(); useLibSync.setState({ pulling: null }); }
    return done;
  },
  /** Bu tarayıcıdaki kütüphanenin TAMAMINI buluta gönderir (bulutta aynı sürümü duranlar atlanır). Yago'da: varsayılanları yayınlar. */
  async pushAll(key: LibKey, onProgress?: (done: number, total: number) => void): Promise<{ sent: number; total: number; failed: number }> {
    const db = await openLibDb(key); if (!db) return { sent: 0, total: 0, failed: 0 };
    const out = { sent: 0, total: 0, failed: 0 };
    try {
      const recs: Array<{ store: string; value: { id: string } }> = [];
      for (const store of LIB_DBS[key].stores) for (const v of (await idbReq(db.transaction(store, 'readonly').objectStore(store).getAll())) ?? []) if (v && typeof (v as { id?: unknown }).id === 'string') recs.push({ store, value: v as { id: string } });
      out.total = recs.length;
      const m = readManifest(key);
      let i = 0;
      for (const r of recs) {
        const path = libPath(key, r.store, r.value.id);
        try {
          const f = await files.put(path, await packRecord(r.value), 'application/x-yago-record'); m[path] = f.etag ?? ''; out.sent++;
          if (isListRec(key, r.store)) await inTurn(path, () => setTrace(path, { def: f.etag ?? '', own: '', seen: plain(r.value), pend: null }));
        }
        catch (e) { out.failed++; console.warn('[YAGO][BULUT] gönderilemedi:', path, e); if (e instanceof CloudError && e.status === 507) throw e; }
        onProgress?.(++i, recs.length);
        if (i % 10 === 0) writeManifest(key, m);
      }
      writeManifest(key, m);
    } finally { db.close(); }
    return out;
  },
  /** Bekleyen gönderimler bitsin (çıkış / sayfa kapanışı öncesi). */
  async flush(): Promise<void> { await new Promise(r => setTimeout(r, _pending.size ? 800 : 0)); await Promise.allSettled([..._uploads]); },
};

/* ───────────────────────────── 5) STOK (panel + çizim programı ortak) ─────────────────────────────
   STOK KARTI   firmanın satın aldığı / stokta tuttuğu her şey: plaka, kenar bandı, aksesuar, hırdavat … ve TAKIM (is_set: içinde alt parçalar).
   BAĞLANTI     çizim programındaki bir kayıt (kind + ref_id) → stok kartları. Üç biçim (mode):
                  parts   ayrı parça kodları — her satır bir kart ve kaydın BİR kullanımındaki adedi
                  set     tek takım kodu — satır bir takım kartıdır; alt parçaları kartın içindedir
                  sheets  malzemenin plaka kartları — birden fazla olabilir, SEÇENEKTİR (panelin kalınlığındaki kart kullanılır)
                variant: boş = her ölçü; çekmece rayında ray boyu (mm) — o boyun kodu; askı borusu / LED'de 'm' — adet METRE başınadır.
   İhtiyaç hesabı sunucudadır (server/worker.js › expandNeeds): çizim yalnız HAM kullanımı yazar (ProjectFile.ts › collectNeeds). */
export type StockKind = 'plaka' | 'bant' | 'aksesuar' | 'hirdavat' | 'takim' | 'sarf' | 'diger';
export type LinkKind = 'hinge' | 'rail' | 'lift' | 'hanger' | 'handle' | 'leg' | 'connector' | 'box' | 'item' | 'material' | 'band';
export type LinkMode = 'parts' | 'set' | 'sheets';
export interface StockCard {
  id: string; code: string; name: string; kind: StockKind; unit: string; group_name: string | null; brand: string | null; supplier_id: string | null; supplier_name: string | null; supplier_code: string | null;
  barcode: string | null; is_set: boolean; min_qty: number; reorder_qty: number; lead_days: number | null; buy_price: number | null; sale_price: number | null; currency: string | null; vat: number | null;
  /** plaka: en · boy · kalınlık (mm) */ sheet_w: number | null; sheet_l: number | null; sheet_t: number | null;
  warehouse_id: string | null; location_id: string | null; notes: string | null; active: boolean; updated_at: number;
  /** eldeki (bütün depolar) · yoldaki (verilmiş siparişlerin kalanı) · kaç kayda bağlı · takımsa kaç alt parçası var */ on_hand: number; incoming: number; link_count: number; part_count: number;
}
export interface StockLinkRow {
  id: string; kind: LinkKind; ref_id: string; ref_name: string | null; mode: LinkMode; variant: string; card_id: string; qty: number; ord: number;
  code: string; name: string; unit: string; is_set: boolean; sheet_w: number | null; sheet_l: number | null; sheet_t: number | null;
}
export interface StockPart { part_id: string; qty: number; code: string; name: string; unit: string }
export interface StockState { loaded: boolean; loading: boolean; error: string | null; cards: StockCard[]; links: StockLinkRow[] }
export const useStock = create<StockState>(() => ({ loaded: false, loading: false, error: null, cards: [], links: [] }));
let _stockLoad: Promise<void> | null = null;
/** Kartlar + bağlantılar (ilk kullanımda; `force` = yeniden oku). Aynı anda tek istek. */
export function loadStock(force = false): Promise<void> {
  if (useStock.getState().loaded && !force) return Promise.resolve();
  return (_stockLoad ??= (async () => {
    useStock.setState({ loading: true, error: null });
    try {
      const [c, k] = await Promise.all([api<{ cards: StockCard[] }>('/stock/cards'), api<{ links: StockLinkRow[] }>('/stock/links')]);
      useStock.setState({ loaded: true, loading: false, cards: c.cards, links: k.links });
    } catch (e) { useStock.setState({ loading: false, error: errText(e) }); }
  })().finally(() => { _stockLoad = null; }));
}
const putCard = (card: StockCard): void => useStock.setState(s => ({ cards: s.cards.some(c => c.id === card.id) ? s.cards.map(c => (c.id === card.id ? card : c)) : [...s.cards, card].sort((a, b) => a.code.localeCompare(b.code, 'tr')) }));
/** Yeni kart (id yok) ya da düzenleme. `parts` verilirse takım içeriği de yazılır. Kod boşsa sunucu verir (STK-0001 · takımda TK-0001). */
export async function saveStockCard(fields: Record<string, unknown>, id?: string): Promise<StockCard> {
  const r = await api<{ card: StockCard }>(id ? `/stock/cards/${id}` : '/stock/cards', { method: id ? 'PATCH' : 'POST', body: fields });
  putCard(r.card);
  return r.card;
}
export async function stockParts(cardId: string): Promise<StockPart[]> { return (await api<{ parts: StockPart[] }>(`/stock/cards/${cardId}`)).parts; }
export const stockLinksOf = (links: StockLinkRow[], kind: LinkKind, refId: string): StockLinkRow[] => links.filter(l => l.kind === kind && l.ref_id === refId);
/** Bir kaydın bağlantıları (tamamı yeniden yazılır; boş liste = bağlantı kalkar). */
export async function putStockLink(kind: LinkKind, refId: string, refName: string, mode: LinkMode, rows: Array<{ card_id: string; qty?: number; variant?: string }>): Promise<StockLinkRow[]> {
  const r = await api<{ links: StockLinkRow[] }>('/stock/links', { method: 'PUT', body: { kind, ref_id: refId, ref_name: refName, mode, rows } });
  useStock.setState(s => ({ links: [...s.links.filter(l => !(l.kind === kind && l.ref_id === refId)), ...r.links], cards: s.cards.map(c => { const n = r.links.filter(l => l.card_id === c.id).length, was = s.links.filter(l => l.kind === kind && l.ref_id === refId && l.card_id === c.id).length; return n === was ? c : { ...c, link_count: Math.max(0, c.link_count - was + n) }; }) }));
  return r.links;
}
/** Adından stok kodu: "Blum Tandem 500" → "BLUM-TANDEM-500". Türkçe harfler kalır (i → İ yalnız Türkçe adda), öteki aksanlar düşer (Häfele → HAFELE). */
export const stockCodeFromName = (name: string): string => (/[çğışöüÇĞİŞÖÜ]/.test(name) ? name.trim().toLocaleUpperCase('tr') : name.trim().toUpperCase())
  .replace(/[^\x20-\x7eÇĞİÖŞÜ°]/g, c => c.normalize('NFD').replace(/[^\x20-\x7e]/g, '')).replace(/\s+/g, '-').replace(/[^0-9A-ZÇĞİÖŞÜ.\-_/+°]/g, '').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
/** KÜTÜPHANEDEN TOPLU KART: programdaki bir kayıt + onun için açılacak kartlar (CadApp.readStockables). `share`: üreticinin kodu — aynı kodlu kart varsa o
 *  bağlanır; değilse kod addan gelir ve doluysa sonuna -2, -3 … eklenir. */
export interface LibraryCard { code: string; share?: boolean; name: string; unit: string; kind: StockKind; brand?: string; variant?: string; qty?: number }
export interface LibraryRef { kind: LinkKind; ref_id: string; ref_name: string; /** başlık (kartın grubu) */ head: string; cards: LibraryCard[] }
/** Bağlantısı OLMAYAN kayıtlara kart açar ve bağlar (bağlı olana dokunulmaz). Parti parti gider. */
export async function openLibraryCards(refs: LibraryRef[], onStep?: (done: number) => void): Promise<{ cards: number; links: number }> {
  const out = { cards: 0, links: 0 };
  try {
    for (let i = 0; i < refs.length; i += 60) {
      const r = await api<{ cards: number; links: number }>('/stock/library', { method: 'POST', body: { rows: refs.slice(i, i + 60) } });
      out.cards += r.cards; out.links += r.links; onStep?.(Math.min(refs.length, i + 60));
    }
  } finally { await loadStock(true); }
  return out;
}
/** Bir başlıkta kütüphaneden açılıp hiç kullanılmamış (hareketi, siparişi, değişikliği olmayan) kartları kaldırır. */
export async function dropLibraryCards(head: string): Promise<number> {
  const r = await api<{ removed: number }>(`/stock/library?head=${encodeURIComponent(head)}`, { method: 'DELETE' });
  await loadStock(true); return r.removed;
}
