/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   YAGO BULUT — kayıt mekanizmasının istemci tarafı (CAD ve ERP ortak kullanır)
   ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
   1) OTURUM      firma adı + kullanıcı adı + şifre → belirteç (token). Yago firması = yönetici (admin).
   2) API         müşteri / proje / iş kayıtları ve admin uçları için tek `api()` çağrısı.
   3) DOSYALAR    firmanın bulut klasörü (kota: firmanın tüm kullanıcılarının ortak alanı). Alt klasörler dosya tipine göre (FOLDERS).
                  Okumada "varsayılan" katman (Yago'nun klasörü) firmanın altına serilir: firmada yoksa varsayılandan gelir.
   4) KÜTÜPHANE   CAD'in tarayıcıdaki kütüphaneleri (IndexedDB) bulutla eşitlenir: açılışta buluttan çekilir, her kayıt buluta da yazılır.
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
} as const;
export const FOLDER_LABEL: Record<string, string> = {
  cizimler: 'Çizimler', katalog: 'Dolap kataloğu', kutuphane: 'Kütüphaneler', gorseller: 'Görseller', belgeler: 'Belgeler', '': 'Diğer',
};

export interface CloudUser { id: string; username: string; display_name: string | null; role: 'owner' | 'user' }
export interface CloudCompany { id: string; name: string; slug: string; is_admin: boolean; quota_bytes: number; used_bytes: number; license_until: string | null }
export interface CloudFile { path: string; size: number; content_type: string | null; etag: string | null; updated_at: number; scope: 'company' | 'default' }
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
export function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'], i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024))), v = n / 1024 ** i;
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(v >= 10 ? 1 : 2).replace(/\.?0+$/, '')} ${u[i]}`;
}
/** Dosya / klasör adı olarak güvenli metin (Türkçe harfler korunur). */
export const safeName = (s: string, fallback = 'adsiz'): string =>
  // eslint-disable-next-line no-control-regex
  (String(s ?? '').replace(/[\u0000-\u001f\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || fallback);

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
/** Kütüphane çekilirken aynı anda inen kayıt sayısı. */
const PULL_AT_ONCE = 12;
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
    if (s.phase !== 'in' || typeof id !== 'string' || (_quiet > 0 && !s.company?.is_admin)) return;
    const path = libPath(key, store, id), old = _pending.get(path);
    if (old) clearTimeout(old);
    _pending.set(path, setTimeout(() => {
      _pending.delete(path);
      void track((async () => {
        try {
          const f = await files.put(path, await packRecord(value), 'application/x-yago-record');
          const m = readManifest(key); m[path] = f.etag ?? ''; writeManifest(key, m);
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
    void track(files.remove(path).then(() => { const mm = readManifest(key); delete mm[path]; writeManifest(key, mm); })
      .catch(e => console.warn('[YAGO][BULUT] kütüphane kaydı silinemedi:', path, e)));
  },
  /** ÇEK: buluttaki kütüphaneyi yerel IndexedDB'ye indirir (yalnız değişenler). CAD kütüphaneleri YÜKLEMEDEN ÖNCE çağrılır. Döner: indirilen kayıt sayısı. */
  async pull(key: LibKey): Promise<number> {
    if (sget().phase !== 'in' || typeof indexedDB === 'undefined') return 0;
    let list: CloudFile[];
    try { list = await files.list(`${FOLDERS.library}/${key}/`, 'all'); } catch (e) { console.warn('[YAGO][BULUT] kütüphane listesi alınamadı:', e); return 0; }
    const m = readManifest(key), remote = new Map(list.map(f => [f.path, f]));
    // Sürüm = kapsam + etag: firmanın kaydı silinip varsayılana düşünce de (ya da tersi) yeniden iner.
    const ver = (f: CloudFile) => `${f.scope === 'default' ? 'd' : 'c'}:${f.etag ?? ''}`;
    const changed = list.filter(f => m[f.path] !== ver(f) && m[f.path] !== (f.etag ?? '')), gone = Object.keys(m).filter(p => !remote.has(p));
    if (!changed.length && !gone.length) return 0;
    const db = await openLibDb(key); if (!db) return 0;
    const parse = (p: string) => { const seg = p.split('/'); return { store: seg[2], id: decodeURIComponent((seg[3] ?? '').replace(/\.ygr$/, '')) }; };
    const stores = new Set<string>(LIB_DBS[key].stores);
    let done = 0;
    useLibSync.setState({ pulling: { done: 0, total: changed.length } });
    try {
      // Gruplar halinde (hepsi birden değil): büyük modeller belleği şişirmesin.
      for (let i = 0; i < changed.length; i += PULL_AT_ONCE) {
        await Promise.all(changed.slice(i, i + PULL_AT_ONCE).map(async f => {
          const { store } = parse(f.path); if (!stores.has(store)) return;
          try {
            const buf = await files.get(f.path, 'all'); if (!buf) return;
            const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(unpackRecord(buf)); await idbDone(tx);
            m[f.path] = ver(f); done++;
          } catch (e) { console.warn('[YAGO][BULUT] kütüphane kaydı indirilemedi:', f.path, e); }
          useLibSync.setState({ pulling: { done, total: changed.length } });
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
        try { const f = await files.put(path, await packRecord(r.value), 'application/x-yago-record'); m[path] = f.etag ?? ''; out.sent++; }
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
