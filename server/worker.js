/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   YAGO BULUT — Cloudflare Worker (tek dosya, bağımlılık yok)
   ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
   Bağlamalar (wrangler.toml / panel › Settings › Bindings):
     DB      D1 veritabanı  (zorunlu)   — firmalar, kullanıcılar, oturumlar, müşteri / proje / iş kayıtları, dosya dizini
     BUCKET  R2 kovası      (isteğe bağlı) — dosya içerikleri. Bağlı değilse içerik D1'de parçalar halinde durur (başlangıç kipi);
                                             R2 bağlandıktan sonra Admin › Depolama'dan tek tuşla R2'ye taşınır.
     ASSETS  statik dosyalar (isteğe bağlı) — uygulamanın kendisi (vite build çıktısı); 25 MiB'ı aşan dosyalar parçalı (bkz. serveApp).

   Klasör düzeni (R2 anahtarı = klasör + '/' + yol):
     varsayilan/…                 Yago (admin firma) klasörü = programın varsayılan verileri; her firma OKUR, yalnız Yago yazar
       └ hazir/…                  programla gelen modeller ve levha dokuları; yayından buraya aktarılır (bkz. HAZIR DOSYALAR), herkese buradan gider
     firmalar/<firma>/…           firmanın kendi alanı (tüm kullanıcılarının ortak kotası)
        cizimler/ · katalog/ · kutuphane/ · gorseller/ · belgeler/   ← dosya tipine göre alt klasörler (istemci belirler)

   Şema ilk istekte kendiliğinden kurulur (CREATE TABLE IF NOT EXISTS) — panelden SQL çalıştırmak gerekmez.
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */

const VERSION = '1.0.0';
const GB = 1024 * 1024 * 1024;
const SESSION_MS = 30 * 24 * 3600 * 1000;
const PBKDF2_ITER = 100000;          // Workers üst sınırı
const CHUNK = 1000000;               // D1 kipinde parça boyu (satır sınırı 2 MB)
const D1_FILE_MAX = 40 * 1024 * 1024;
const FILE_MAX = 95 * 1024 * 1024;   // tek istek gövdesi (Workers 100 MB)

/** İş süreçleri (ana liste) — sıra önemlidir. */
const JOB_STATUSES = ['gorusme', 'sunum', 'teklif_bekliyor', 'teklif_onay', 'siparis', 'siparis_onay', 'uretim', 'sevkiyat', 'montaj', 'teslim', 'iptal'];

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS companies (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, folder TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0,
     active INTEGER NOT NULL DEFAULT 1, quota_bytes INTEGER NOT NULL, used_bytes INTEGER NOT NULL DEFAULT 0, max_users INTEGER NOT NULL DEFAULT 5,
     license_until TEXT, contact_name TEXT, phone TEXT, email TEXT, tax_office TEXT, tax_no TEXT, address TEXT, city TEXT, notes TEXT,
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS users (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, username TEXT NOT NULL, display_name TEXT, role TEXT NOT NULL DEFAULT 'user',
     pass_hash TEXT NOT NULL, pass_salt TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, last_login INTEGER,
     UNIQUE(company_id, username))`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, company_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS login_attempts (k TEXT PRIMARY KEY, n INTEGER NOT NULL, first_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS customers (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, code TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'kurumsal', name TEXT NOT NULL, contact_name TEXT,
     phone TEXT, phone2 TEXT, email TEXT, website TEXT, tax_office TEXT, tax_no TEXT, address TEXT, district TEXT, city TEXT, country TEXT, postal_code TEXT,
     delivery_address TEXT, group_code TEXT, payment_terms TEXT, currency TEXT, discount REAL, notes TEXT, active INTEGER NOT NULL DEFAULT 1,
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, created_by TEXT)`,
  `CREATE INDEX IF NOT EXISTS ix_customers_company ON customers(company_id, name)`,
  `CREATE TABLE IF NOT EXISTS projects (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, customer_id TEXT NOT NULL, code TEXT, name TEXT NOT NULL, address TEXT, city TEXT, contact_name TEXT,
     phone TEXT, notes TEXT, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, created_by TEXT)`,
  `CREATE INDEX IF NOT EXISTS ix_projects_company ON projects(company_id, customer_id)`,
  `CREATE TABLE IF NOT EXISTS jobs (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, no INTEGER NOT NULL, customer_id TEXT NOT NULL, project_id TEXT, name TEXT NOT NULL,
     quantity REAL NOT NULL DEFAULT 1, unit TEXT NOT NULL DEFAULT 'adet', status TEXT NOT NULL DEFAULT 'gorusme', amount REAL, currency TEXT,
     due_date TEXT, notes TEXT, drawing_path TEXT, drawing_at INTEGER, thumb_path TEXT,
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, created_by TEXT, updated_by TEXT)`,
  `CREATE INDEX IF NOT EXISTS ix_jobs_company ON jobs(company_id, no)`,
  `CREATE TABLE IF NOT EXISTS job_events (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, job_id TEXT NOT NULL, from_status TEXT, to_status TEXT NOT NULL, note TEXT, user_id TEXT, user_name TEXT, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ix_job_events ON job_events(job_id, at)`,
  `CREATE TABLE IF NOT EXISTS files (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, path TEXT NOT NULL, size INTEGER NOT NULL, content_type TEXT, storage TEXT NOT NULL, etag TEXT,
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT, UNIQUE(company_id, path))`,
  `CREATE TABLE IF NOT EXISTS file_chunks (file_id TEXT NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(file_id, idx))`,
  /* programla gelen dosyanın depoya EN SON aktarılan sürümü (dosya sonradan silinse de satır durur → kendiliğinden geri gelmez) */
  `CREATE TABLE IF NOT EXISTS seed_files (path TEXT PRIMARY KEY, h TEXT NOT NULL, at INTEGER NOT NULL)`,
];
const SCHEMA_V = '2';
let schemaReady = null;
function ensureSchema(env) {
  return (schemaReady ??= (async () => {
    try {
      const row = await env.DB.prepare(`SELECT v FROM meta WHERE k='schema'`).first();
      if (row && row.v === SCHEMA_V) return;
    } catch { /* tablo yok: kurulacak */ }
    await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s)));
    await env.DB.prepare(`INSERT INTO meta (k, v) VALUES ('schema', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(SCHEMA_V).run();
  })().catch(e => { schemaReady = null; throw e; }));
}

/* ───────────────────────────── yardımcılar ───────────────────────────── */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-File-Type',
  'Access-Control-Expose-Headers': 'ETag,X-File-Size,X-File-Scope',
  'Access-Control-Max-Age': '86400',
  'Cross-Origin-Resource-Policy': 'cross-origin',
};
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS } });
class HttpError extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };
const now = () => Date.now();
const uid = () => crypto.randomUUID();
const str = (v, max = 400) => (v === null || v === undefined ? null : String(v).trim().slice(0, max) || null);
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function sha256Hex(data) { return hex(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? new TextEncoder().encode(data) : data)); }
/** Firma adı → klasör / eşleştirme anahtarı ("Göker İnşaat A.Ş." → "goker-insaat-a-s"). */
const TR_MAP = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
/** Türkçe küçük harf (yerel ayardan bağımsız): İ → i, I → ı. */
const trLower = v => String(v ?? '').replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase().replace(/i\u0307/g, 'i');
function slugify(name) {
  return trLower(name).trim().replace(/[çğıöşüâîû]/g, c => TR_MAP[c] ?? c)
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}
/** Giriş eşleştirme anahtarı: ayraçsız ("Göker İnşaat A.Ş." = "goker insaat as"). */
const companyKey = name => slugify(name).replace(/-/g, '');
const normUser = u => trLower(u).trim().replace(/\s+/g, '').slice(0, 60);
async function hashPassword(password, saltB64) {
  const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITER }, key, 256);
  return { hash: b64(bits), salt: b64(salt) };
}
function safeEqual(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
function checkPassword(p) { if (typeof p !== 'string' || p.length < 8) fail(400, 'Şifre en az 8 karakter olmalı.'); if (p.length > 200) fail(400, 'Şifre çok uzun.'); }
async function body(req) { try { const b = await req.json(); return b && typeof b === 'object' ? b : {}; } catch { return {}; } }
/** Dosya yolu: göreli, '..' yok, denetim karakteri yok. */
function cleanPath(p) {
  const s = String(p ?? '').replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/^\/+|\/+$/g, '').trim();
  if (!s || s.length > 400) fail(400, 'Dosya yolu geçersiz.');
  if (/[\u0000-\u001f]/.test(s) || s.split('/').some(seg => seg === '..' || seg === '.' || !seg.trim())) fail(400, 'Dosya yolu geçersiz.');
  return s;
}
const cleanPrefix = p => { const s = String(p ?? '').replace(/\\/g, '/').replace(/^\/+/, '').trim(); return s ? cleanPath(s) : ''; };
/** SQL koşulu: yol, bağlanan önekle başlar. LIKE KULLANILMAZ — D1 50 bayttan uzun kalıbı reddeder (iş kimliği tek başına 36), iş silme bu yüzden 500 veriyordu. */
const PATH_STARTS = `substr(path, 1, length(?)) = ?`;
const pick = (src, fields) => { const out = {}; for (const [k, max] of fields) if (k in src) out[k] = str(src[k], max); return out; };
const num = v => { if (v === null || v === undefined || v === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };

/* ───────────────────────────── oturum ───────────────────────────── */
async function auth(req, env) {
  const h = req.headers.get('Authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token) fail(401, 'Oturum açılmamış.');
  const th = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT s.expires_at, u.id AS user_id, u.username, u.display_name, u.role, u.active AS user_active,
            c.id AS company_id, c.name AS company_name, c.slug, c.folder, c.is_admin, c.active AS company_active, c.quota_bytes, c.used_bytes, c.license_until, c.max_users
     FROM sessions s JOIN users u ON u.id = s.user_id JOIN companies c ON c.id = s.company_id WHERE s.token_hash = ?`).bind(th).first();
  if (!row || row.expires_at < now()) fail(401, 'Oturum süresi doldu, yeniden giriş yapın.');
  if (!row.user_active || !row.company_active) fail(403, 'Hesap kapalı. Yago ile iletişime geçin.');
  if (licenseExpired(row.license_until) && !row.is_admin) fail(403, 'Lisans süresi doldu. Yago ile iletişime geçin.');
  // Kayan süre: son haftaya girilince uzatılır.
  if (row.expires_at - now() < SESSION_MS - 24 * 3600 * 1000) await env.DB.prepare(`UPDATE sessions SET expires_at = ? WHERE token_hash = ?`).bind(now() + SESSION_MS, th).run();
  return { ...row, token_hash: th, is_admin: !!row.is_admin };
}
const licenseExpired = d => !!d && new Date(`${d}T23:59:59Z`).getTime() < now();
const requireAdmin = me => { if (!me.is_admin) fail(403, 'Bu işlem yalnız Yago yöneticisine açık.'); };
const sessionView = me => ({
  user: { id: me.user_id, username: me.username, display_name: me.display_name, role: me.role },
  company: { id: me.company_id, name: me.company_name, slug: me.slug, is_admin: me.is_admin, quota_bytes: me.quota_bytes, used_bytes: me.used_bytes, license_until: me.license_until },
});
async function openSession(env, userId, companyId) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO sessions (token_hash, user_id, company_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`).bind(await sha256Hex(token), userId, companyId, now(), now() + SESSION_MS),
    env.DB.prepare(`UPDATE users SET last_login = ? WHERE id = ?`).bind(now(), userId),
    env.DB.prepare(`DELETE FROM sessions WHERE expires_at < ?`).bind(now()),
  ]);
  return token;
}

/* ───────────────────────────── giriş / kurulum ───────────────────────────── */
async function setupStatus(env) { const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM companies`).first(); return { needs_setup: !r || r.n === 0 }; }
/** İLK KURULUM: veritabanı boşken bir kez çalışır — Yago (admin) firması ve ilk yönetici hesabı. */
async function setup(req, env) {
  const b = await body(req);
  if (!(await setupStatus(env)).needs_setup) fail(409, 'Kurulum daha önce yapılmış.');
  const name = str(b.company, 80) || 'Yago', username = normUser(b.username);
  if (!username) fail(400, 'Kullanıcı adı gerekli.');
  checkPassword(b.password);
  const { hash, salt } = await hashPassword(b.password);
  const cid = uid(), id = uid(), t = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO companies (id, name, slug, folder, is_admin, quota_bytes, max_users, created_at, updated_at) VALUES (?, ?, ?, 'varsayilan', 1, ?, 50, ?, ?)`).bind(cid, name, companyKey(name), 100 * GB, t, t),
    env.DB.prepare(`INSERT INTO users (id, company_id, username, display_name, role, pass_hash, pass_salt, created_at) VALUES (?, ?, ?, ?, 'owner', ?, ?, ?)`).bind(id, cid, username, str(b.display_name, 80) || username, hash, salt, t),
  ]);
  const token = await openSession(env, id, cid);
  return { token, ...sessionView(await auth(new Request(req.url, { headers: { Authorization: `Bearer ${token}` } }), env)) };
}
async function login(req, env) {
  const b = await body(req), slug = companyKey(b.company), username = normUser(b.username), password = String(b.password ?? '');
  if (!slug || !username || !password) fail(400, 'Firma adı, kullanıcı adı ve şifre gerekli.');
  const key = `${slug}|${username}`, t = now();
  const att = await env.DB.prepare(`SELECT n, first_at FROM login_attempts WHERE k = ?`).bind(key).first();
  if (att && att.n >= 8 && t - att.first_at < 15 * 60000) fail(429, 'Çok fazla hatalı deneme. 15 dakika sonra yeniden deneyin.');
  const row = await env.DB.prepare(
    `SELECT u.id, u.pass_hash, u.pass_salt, u.active, c.id AS company_id, c.active AS company_active, c.license_until, c.is_admin
     FROM users u JOIN companies c ON c.id = u.company_id WHERE c.slug = ? AND u.username = ?`).bind(slug, username).first();
  // Kullanıcı yoksa da aynı süre harcansın (var / yok ayrımı sızmasın).
  const probe = await hashPassword(password, row ? row.pass_salt : 'AAAAAAAAAAAAAAAAAAAAAA==');
  if (!row || !safeEqual(probe.hash, row.pass_hash)) {
    if (att && t - att.first_at < 15 * 60000) await env.DB.prepare(`UPDATE login_attempts SET n = n + 1 WHERE k = ?`).bind(key).run();
    else await env.DB.prepare(`INSERT INTO login_attempts (k, n, first_at) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = 1, first_at = excluded.first_at`).bind(key, t).run();
    fail(401, 'Firma adı, kullanıcı adı ya da şifre hatalı.');
  }
  if (!row.active || !row.company_active) fail(403, 'Hesap kapalı. Yago ile iletişime geçin.');
  if (licenseExpired(row.license_until) && !row.is_admin) fail(403, 'Lisans süresi doldu. Yago ile iletişime geçin.');
  if (att) await env.DB.prepare(`DELETE FROM login_attempts WHERE k = ?`).bind(key).run();
  const token = await openSession(env, row.id, row.company_id);
  return { token, ...sessionView(await auth(new Request(req.url, { headers: { Authorization: `Bearer ${token}` } }), env)) };
}
async function changePassword(req, env, me) {
  const b = await body(req);
  const u = await env.DB.prepare(`SELECT pass_hash, pass_salt FROM users WHERE id = ?`).bind(me.user_id).first();
  if (!safeEqual((await hashPassword(String(b.current ?? ''), u.pass_salt)).hash, u.pass_hash)) fail(400, 'Mevcut şifre hatalı.');
  checkPassword(b.password);
  const { hash, salt } = await hashPassword(b.password);
  await env.DB.batch([
    env.DB.prepare(`UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?`).bind(hash, salt, me.user_id),
    env.DB.prepare(`DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?`).bind(me.user_id, me.token_hash),
  ]);
  return { ok: true };
}

/* ───────────────────────────── DEPOLAMA ───────────────────────────── */
const backend = env => (env.BUCKET ? 'r2' : 'd1');
const objectKey = (folder, path) => `${folder}/${path}`;
async function blobPut(env, storage, folder, file, bytes, contentType) {
  if (storage === 'r2') { await env.BUCKET.put(objectKey(folder, file.path), bytes, { httpMetadata: { contentType: contentType || 'application/octet-stream' } }); return; }
  await env.DB.prepare(`DELETE FROM file_chunks WHERE file_id = ?`).bind(file.id).run();
  const u8 = new Uint8Array(bytes), stmts = [];
  for (let i = 0, idx = 0; i < u8.length || idx === 0; i += CHUNK, idx++) {
    stmts.push(env.DB.prepare(`INSERT INTO file_chunks (file_id, idx, data) VALUES (?, ?, ?)`).bind(file.id, idx, u8.slice(i, i + CHUNK)));
    if (u8.length === 0) break;
  }
  for (let i = 0; i < stmts.length; i += 4) await env.DB.batch(stmts.slice(i, i + 4));
}
async function blobGet(env, storage, folder, file) {
  if (storage === 'r2') {
    if (!env.BUCKET) fail(503, 'Depolama (R2) bağlı değil.');
    const o = await env.BUCKET.get(objectKey(folder, file.path));
    if (!o) fail(404, 'Dosya içeriği bulunamadı.');
    return o.body;
  }
  const n = Math.max(1, Math.ceil(file.size / CHUNK)), parts = [];
  for (let i = 0; i < n; i++) {
    const r = await env.DB.prepare(`SELECT data FROM file_chunks WHERE file_id = ? AND idx = ?`).bind(file.id, i).first();
    if (!r) break;
    parts.push(r.data instanceof ArrayBuffer ? new Uint8Array(r.data) : ArrayBuffer.isView(r.data) ? new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength) : Uint8Array.from(r.data));
  }
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let off = 0; for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}
async function blobDelete(env, storage, folder, file) {
  if (storage === 'r2') { if (env.BUCKET) await env.BUCKET.delete(objectKey(folder, file.path)); return; }
  await env.DB.prepare(`DELETE FROM file_chunks WHERE file_id = ?`).bind(file.id).run();
}
/** Varsayılan (Yago) klasörünün sahibi. */
async function adminCompany(env) { return env.DB.prepare(`SELECT id, folder FROM companies WHERE is_admin = 1 ORDER BY created_at LIMIT 1`).first(); }
/** Listede `over`: firmanın dosyası Yago'nun aynı yoldaki dosyasını örtüyor → Yago'nunkinin sürümü (firmanınki silinirse o geri görünür). */
const fileView = (f, scope) => ({ path: f.path, size: f.size, content_type: f.content_type, etag: f.etag, updated_at: f.updated_at, scope });

/** LİSTE: ?prefix=kutuphane/&scope=company|default|all  — "all": önce varsayılanlar, firmanın aynı yoldaki dosyası onu örter. */
async function filesList(url, env, me) {
  const prefix = cleanPrefix(url.searchParams.get('prefix')), scope = url.searchParams.get('scope') || 'company';
  const q = async (cid, tag) => (await env.DB.prepare(`SELECT path, size, content_type, etag, updated_at FROM files WHERE company_id = ? AND ${PATH_STARTS} ORDER BY path LIMIT 5000`)
    .bind(cid, prefix, prefix).all()).results.map(f => fileView(f, tag));
  // Yago'nun kendi klasörü varsayılanların ta kendisidir.
  if (me.is_admin) return { files: await q(me.company_id, 'default') };
  if (scope === 'company') return { files: await q(me.company_id, 'company') };
  const adm = await adminCompany(env), def = adm ? await q(adm.id, 'default') : [];
  if (scope === 'default') return { files: def };
  const own = await q(me.company_id, 'company'), mine = new Set(own.map(f => f.path)), base = new Map(def.map(f => [f.path, f]));
  for (const f of own) { const b = base.get(f.path); if (b) f.over = `${b.etag || ''}|${b.updated_at}`; }
  return { files: [...def.filter(f => !mine.has(f.path)), ...own].sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0)) };
}
/** OKU: ?path=…&scope=company|default|all ("all": firmada yoksa varsayılandan). */
async function fileGet(url, env, me) {
  const path = cleanPath(url.searchParams.get('path')), scope = url.searchParams.get('scope') || 'all';
  let f = null, folder = me.folder, from = 'company';
  if (scope !== 'default') f = await env.DB.prepare(`SELECT * FROM files WHERE company_id = ? AND path = ?`).bind(me.company_id, path).first();
  if (!f && scope !== 'company') {
    const adm = await adminCompany(env);
    if (adm) { f = await env.DB.prepare(`SELECT * FROM files WHERE company_id = ? AND path = ?`).bind(adm.id, path).first(); folder = adm.folder; from = 'default'; }
  }
  if (!f) fail(404, 'Dosya bulunamadı.');
  const data = await blobGet(env, f.storage, folder, f);
  return new Response(data, { headers: { 'Content-Type': f.content_type || 'application/octet-stream', 'ETag': `"${f.etag || ''}"`, 'X-File-Size': String(f.size), 'X-File-Scope': from, 'Cache-Control': 'private, no-cache', ...CORS } });
}
/** YAZ: PUT ?path=… gövde = dosya. Kota: firmanın TÜM kullanıcılarının ortak alanı. */
async function filePut(req, url, env, me) {
  const path = cleanPath(url.searchParams.get('path'));
  const bytes = await req.arrayBuffer(), size = bytes.byteLength, storage = backend(env);
  if (size > FILE_MAX) fail(413, 'Dosya çok büyük (en fazla 95 MB).');
  if (storage === 'd1' && size > D1_FILE_MAX) fail(413, 'Dosya çok büyük: R2 depolama etkinleştirilene kadar en fazla 40 MB.');
  const old = await env.DB.prepare(`SELECT * FROM files WHERE company_id = ? AND path = ?`).bind(me.company_id, path).first();
  const delta = size - (old ? old.size : 0);
  const co = await env.DB.prepare(`SELECT quota_bytes, used_bytes FROM companies WHERE id = ?`).bind(me.company_id).first();
  if (delta > 0 && co.used_bytes + delta > co.quota_bytes) fail(507, 'Depolama alanı doldu. Yer açın ya da Yago ile iletişime geçip alanınızı büyütün.', { used_bytes: co.used_bytes, quota_bytes: co.quota_bytes });
  const etag = (await sha256Hex(bytes)).slice(0, 32), t = now(), ctype = str(req.headers.get('X-File-Type') || req.headers.get('Content-Type'), 120) || 'application/octet-stream';
  const file = { id: old ? old.id : uid(), path };
  if (old && old.storage !== storage) await blobDelete(env, old.storage, me.folder, old);
  await blobPut(env, storage, me.folder, file, bytes, ctype);
  await env.DB.batch([
    old
      ? env.DB.prepare(`UPDATE files SET size = ?, content_type = ?, storage = ?, etag = ?, updated_at = ?, updated_by = ? WHERE id = ?`).bind(size, ctype, storage, etag, t, me.user_id, old.id)
      : env.DB.prepare(`INSERT INTO files (id, company_id, path, size, content_type, storage, etag, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(file.id, me.company_id, path, size, ctype, storage, etag, t, t, me.user_id),
    env.DB.prepare(`UPDATE companies SET used_bytes = MAX(0, used_bytes + ?) WHERE id = ?`).bind(delta, me.company_id),
  ]);
  return { file: fileView({ path, size, content_type: ctype, etag, updated_at: t }, me.is_admin ? 'default' : 'company'), used_bytes: Math.max(0, co.used_bytes + delta), quota_bytes: co.quota_bytes };
}
async function removeFiles(env, company, rows) {
  let freed = 0;
  for (const f of rows) { await blobDelete(env, f.storage, company.folder, f); freed += f.size; }
  for (let i = 0; i < rows.length; i += 40) await env.DB.batch(rows.slice(i, i + 40).map(f => env.DB.prepare(`DELETE FROM files WHERE id = ?`).bind(f.id)));
  if (freed) await env.DB.prepare(`UPDATE companies SET used_bytes = MAX(0, used_bytes - ?) WHERE id = ?`).bind(freed, company.id).run();
  return freed;
}
/** SİL: ?path=… (tek dosya) ya da ?prefix=klasor/ (klasör, içindekilerle). */
async function fileDelete(url, env, me) {
  const p = url.searchParams.get('path'), pre = url.searchParams.get('prefix');
  let rows;
  if (p) rows = (await env.DB.prepare(`SELECT * FROM files WHERE company_id = ? AND path = ?`).bind(me.company_id, cleanPath(p)).all()).results;
  else if (pre) { const c = `${cleanPath(pre)}/`; rows = (await env.DB.prepare(`SELECT * FROM files WHERE company_id = ? AND ${PATH_STARTS}`).bind(me.company_id, c, c).all()).results; }
  else fail(400, 'path ya da prefix gerekli.');
  const freed = await removeFiles(env, { id: me.company_id, folder: me.folder }, rows);
  const co = await env.DB.prepare(`SELECT quota_bytes, used_bytes FROM companies WHERE id = ?`).bind(me.company_id).first();
  return { deleted: rows.length, freed_bytes: freed, ...co };
}
/** KULLANIM: toplam + ilk klasöre (dosya tipine) göre döküm. */
async function storageInfo(env, me) {
  const co = await env.DB.prepare(`SELECT quota_bytes, used_bytes FROM companies WHERE id = ?`).bind(me.company_id).first();
  const rows = (await env.DB.prepare(
    `SELECT CASE WHEN instr(path, '/') > 0 THEN substr(path, 1, instr(path, '/') - 1) ELSE '' END AS folder, COUNT(*) AS n, SUM(size) AS bytes
     FROM files WHERE company_id = ? GROUP BY folder ORDER BY bytes DESC`).bind(me.company_id).all()).results;
  return { ...co, backend: backend(env), file_count: rows.reduce((a, r) => a + r.n, 0), folders: rows.map(r => ({ folder: r.folder, count: r.n, bytes: r.bytes || 0 })) };
}
/* ───────────────────────────── HAZIR DOSYALAR (dağıtım deposu) ─────────────────────────────
   Programla gelen aksesuar modelleri ve levha dokuları (public/boards, public/decor, *.pack) Yago'nun deposunda durur: varsayilan/hazir/<yol>.
   Yönetici depoda görür, bütün firmalar oradan okur. Yayının içindeki kopya yalnız KAYNAK ve YEDEKTİR: depoda olmayan dosya oradan verilir.
   · Liste derlemede yazılır: dist/_hazir.json → [[yol, boy, md5], …] (vite.config.ts › hazirList).
   · Aktarma: yönetici panele girince istemci POST /admin/hazir'i `remaining` 0 olana dek çağırır (Workers alt istek sınırı → her çağrıda birkaç dosya).
   · Yeni yayında değişen dosya yeniden aktarılır; yöneticinin elle değiştirdiği (updated_by ≠ 'program') ya da sildiği dosyaya dokunulmaz. */
const HAZIR = 'hazir/', HAZIR_BATCH = 12, PROGRAM = 'program';
const HAZIR_MIME = { webp: 'image/webp', glb: 'model/gltf-binary', json: 'application/json', txt: 'text/plain; charset=utf-8' };
const mimeOf = path => HAZIR_MIME[path.split('.').pop()] || 'application/octet-stream';
let hazirList = null;
const hazirManifest = (env, origin) => (hazirList ??= (env.ASSETS ? env.ASSETS.fetch(new URL('/_hazir.json', origin)).then(r => (r.ok ? r.json() : [])) : Promise.resolve([]))
  .then(l => (Array.isArray(l) ? l : [])).catch(() => { hazirList = null; return []; }));
const assetUrl = (path, origin) => new URL(`/${path.split('/').map(encodeURIComponent).join('/')}`, origin);
/** Dizin: { yol: sürüm } — istemci adrese sürümü yazar, dosya tarayıcıda kalıcı saklanır (değişince adres de değişir). Yeni yayınla gelip henüz
 *  aktarılmamış dosya dizine girmez: istemci onu yayının içinden okur (yeni program eski dosyayla karşılaşmasın). */
async function hazirIndex(env, url) {
  const adm = env.BUCKET ? await adminCompany(env) : null; if (!adm) return { files: {} };
  const rows = (await env.DB.prepare(`SELECT path, etag, updated_by FROM files WHERE company_id = ? AND ${PATH_STARTS} AND storage = 'r2'`).bind(adm.id, HAZIR, HAZIR).all()).results;
  const now_ = new Map((await hazirManifest(env, url)).map(([path, , h]) => [path, h]));
  const fresh = f => { const h = now_.get(f.path.slice(HAZIR.length)); return f.updated_by !== PROGRAM || h === undefined || h === f.etag; };
  return { files: Object.fromEntries(rows.filter(fresh).map(f => [f.path.slice(HAZIR.length), f.etag || ''])) };
}
/** Herkese açık okuma (yalnız hazir/): dosyalar zaten yayının içinde de açıktır; <img> ve doku yükleyicisi oturum başlığı gönderemez. */
async function hazirGet(env, url, path) {
  const head = v => ({ 'Content-Type': mimeOf(path), 'Cache-Control': v ? 'public, max-age=31536000, immutable' : 'no-cache', ...CORS });
  const o = env.BUCKET ? await env.BUCKET.get(objectKey('varsayilan', HAZIR + path)) : null;
  if (o) return new Response(o.body, { headers: { ...head(url.searchParams.get('v')), 'Content-Length': String(o.size) } });
  if (env.ASSETS && (await hazirManifest(env, url)).some(f => f[0] === path)) { const a = await env.ASSETS.fetch(assetUrl(path, url)); if (a.ok) return new Response(a.body, { headers: head(false) }); }
  fail(404, 'Dosya bulunamadı.');
}
/** Bir parti dosyayı yayından depoya aktarır. Döner: { total, moved, remaining }. */
async function hazirSync(env, url, me) {
  if (!env.BUCKET) fail(400, 'R2 kovası bağlı değil: hazır dosyalar depoya aktarılamaz.');
  const list = await hazirManifest(env, url);
  const seen = new Map((await env.DB.prepare(`SELECT path, h FROM seed_files`).all()).results.map(r => [r.path, r.h]));
  const todo = list.filter(([path, , h]) => seen.get(path) !== h), part = todo.slice(0, HAZIR_BATCH);
  if (part.length) {
    const have = new Map((await env.DB.prepare(`SELECT * FROM files WHERE company_id = ? AND path IN (${part.map(() => '?').join(',')})`).bind(me.company_id, ...part.map(f => HAZIR + f[0])).all()).results.map(f => [f.path, f]));
    const co = await env.DB.prepare(`SELECT quota_bytes, used_bytes FROM companies WHERE id = ?`).bind(me.company_id).first();
    const need = part.reduce((a, [path, size]) => a + size - (have.get(HAZIR + path)?.size ?? 0), 0);
    if (need > 0 && co.used_bytes + need > co.quota_bytes) fail(507, 'Dağıtım deposunun alanı doldu.');
    const t = now(), stmts = []; let delta = 0;
    await Promise.all(part.map(async ([path, size, h]) => {
      const full = HAZIR + path, old = have.get(full);
      if (!old || old.updated_by === PROGRAM) {
        const a = await env.ASSETS.fetch(assetUrl(path, url)); if (!a.ok) throw new Error(`hazır dosya okunamadı: ${path} (${a.status})`);
        const bytes = await a.arrayBuffer(); if (bytes.byteLength !== size) throw new Error(`hazır dosya eksik geldi: ${path}`);
        await env.BUCKET.put(objectKey(me.folder, full), bytes, { httpMetadata: { contentType: mimeOf(path) } });
        stmts.push(env.DB.prepare(`INSERT INTO files (id, company_id, path, size, content_type, storage, etag, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, 'r2', ?, ?, ?, ?)
          ON CONFLICT(company_id, path) DO UPDATE SET size = excluded.size, content_type = excluded.content_type, storage = 'r2', etag = excluded.etag, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
          .bind(old ? old.id : uid(), me.company_id, full, size, mimeOf(path), h, t, t, PROGRAM));
        delta += size - (old ? old.size : 0);
      }
      stmts.push(env.DB.prepare(`INSERT INTO seed_files (path, h, at) VALUES (?, ?, ?) ON CONFLICT(path) DO UPDATE SET h = excluded.h, at = excluded.at`).bind(path, h, t));
    }));
    await env.DB.batch([...stmts, env.DB.prepare(`UPDATE companies SET used_bytes = MAX(0, used_bytes + ?) WHERE id = ?`).bind(delta, me.company_id)]);
  }
  if (part.length && todo.length === part.length) await recountUsage(env, me.company_id);
  return { total: list.length, moved: part.length, remaining: todo.length - part.length };
}
/** Sayaç onarımı: kullanılan alan dosya dizininden yeniden toplanır. */
async function recountUsage(env, companyId) {
  await env.DB.prepare(`UPDATE companies SET used_bytes = COALESCE((SELECT SUM(size) FROM files WHERE company_id = ?), 0) WHERE id = ?`).bind(companyId, companyId).run();
}

/* ───────────────────────────── ADMIN: firmalar / kullanıcılar ───────────────────────────── */
const COMPANY_FIELDS = [['contact_name', 120], ['phone', 40], ['email', 160], ['tax_office', 80], ['tax_no', 30], ['address', 400], ['city', 60], ['notes', 2000]];
async function adminCompanies(env) {
  const rows = (await env.DB.prepare(
    `SELECT c.*, (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) AS user_count, (SELECT COUNT(*) FROM files f WHERE f.company_id = c.id) AS file_count,
            (SELECT COUNT(*) FROM jobs j WHERE j.company_id = c.id) AS job_count, (SELECT MAX(last_login) FROM users u WHERE u.company_id = c.id) AS last_login
     FROM companies c ORDER BY c.is_admin DESC, c.name COLLATE NOCASE`).all()).results;
  return { companies: rows.map(c => ({ ...c, is_admin: !!c.is_admin, active: !!c.active })), backend: backend(env) };
}
async function adminCompanyCreate(req, env) {
  const b = await body(req), name = str(b.name, 80), slug = companyKey(name);
  if (!name || !slug) fail(400, 'Firma adı gerekli.');
  if (await env.DB.prepare(`SELECT 1 FROM companies WHERE slug = ?`).bind(slug).first()) fail(409, 'Bu adla bir firma zaten var.');
  const quota = Math.max(0.001, num(b.quota_gb) ?? 50), id = uid(), t = now(), x = pick(b, COMPANY_FIELDS);
  await env.DB.prepare(
    `INSERT INTO companies (id, name, slug, folder, is_admin, active, quota_bytes, max_users, license_until, contact_name, phone, email, tax_office, tax_no, address, city, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, name, slug, `firmalar/${slugify(name)}`, Math.round(quota * GB), Math.max(1, Math.round(num(b.max_users) ?? 5)), str(b.license_until, 10),
      x.contact_name ?? null, x.phone ?? null, x.email ?? null, x.tax_office ?? null, x.tax_no ?? null, x.address ?? null, x.city ?? null, x.notes ?? null, t, t).run();
  return { id };
}
async function adminCompanyPatch(req, env, id) {
  const b = await body(req), co = await env.DB.prepare(`SELECT * FROM companies WHERE id = ?`).bind(id).first();
  if (!co) fail(404, 'Firma bulunamadı.');
  const set = pick(b, COMPANY_FIELDS);
  if ('name' in b) { const n = str(b.name, 80); if (!n) fail(400, 'Firma adı gerekli.'); set.name = n; const s = companyKey(n); if (s !== co.slug) { if (await env.DB.prepare(`SELECT 1 FROM companies WHERE slug = ? AND id <> ?`).bind(s, id).first()) fail(409, 'Bu adla bir firma zaten var.'); set.slug = s; } }
  if ('quota_gb' in b) { const q = num(b.quota_gb); if (q === null || q <= 0) fail(400, 'Kota geçersiz.'); set.quota_bytes = Math.round(q * GB); }
  if ('max_users' in b) set.max_users = Math.max(1, Math.round(num(b.max_users) ?? 5));
  if ('license_until' in b) set.license_until = str(b.license_until, 10);
  if ('active' in b && !co.is_admin) set.active = b.active ? 1 : 0;
  const keys = Object.keys(set); if (!keys.length) return { ok: true };
  await env.DB.prepare(`UPDATE companies SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...keys.map(k => set[k]), now(), id).run();
  if (set.active === 0) await env.DB.prepare(`DELETE FROM sessions WHERE company_id = ?`).bind(id).run();
  return { ok: true };
}
/** Firmayı TÜM verisiyle siler (dosyalar, kayıtlar, kullanıcılar). Geri alınamaz — istemci adını yazdırarak onaylatır. */
async function adminCompanyDelete(env, id) {
  const co = await env.DB.prepare(`SELECT * FROM companies WHERE id = ?`).bind(id).first();
  if (!co) fail(404, 'Firma bulunamadı.');
  if (co.is_admin) fail(400, 'Yago firması silinemez.');
  const files = (await env.DB.prepare(`SELECT * FROM files WHERE company_id = ?`).bind(id).all()).results;
  await removeFiles(env, co, files);
  await env.DB.batch(['job_events', 'jobs', 'projects', 'customers', 'sessions', 'users'].map(tb => env.DB.prepare(`DELETE FROM ${tb} WHERE company_id = ?`).bind(id)).concat(env.DB.prepare(`DELETE FROM companies WHERE id = ?`).bind(id)));
  return { ok: true, deleted_files: files.length };
}
async function adminUsers(env, companyId) {
  return { users: (await env.DB.prepare(`SELECT id, company_id, username, display_name, role, active, created_at, last_login FROM users WHERE company_id = ? ORDER BY created_at`).bind(companyId).all()).results.map(u => ({ ...u, active: !!u.active })) };
}
async function adminUserCreate(req, env, companyId) {
  const b = await body(req), username = normUser(b.username);
  const co = await env.DB.prepare(`SELECT max_users, (SELECT COUNT(*) FROM users WHERE company_id = companies.id) AS n FROM companies WHERE id = ?`).bind(companyId).first();
  if (!co) fail(404, 'Firma bulunamadı.');
  if (!username) fail(400, 'Kullanıcı adı gerekli.');
  if (co.n >= co.max_users) fail(409, `Bu firmanın kullanıcı hakkı dolu (${co.max_users}). Önce kullanıcı sayısını artırın.`);
  if (await env.DB.prepare(`SELECT 1 FROM users WHERE company_id = ? AND username = ?`).bind(companyId, username).first()) fail(409, 'Bu kullanıcı adı bu firmada zaten var.');
  checkPassword(b.password);
  const { hash, salt } = await hashPassword(b.password), id = uid();
  await env.DB.prepare(`INSERT INTO users (id, company_id, username, display_name, role, pass_hash, pass_salt, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, companyId, username, str(b.display_name, 80) || username, b.role === 'owner' ? 'owner' : 'user', hash, salt, now()).run();
  return { id };
}
async function adminUserPatch(req, env, me, id) {
  const b = await body(req), u = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(id).first();
  if (!u) fail(404, 'Kullanıcı bulunamadı.');
  const set = {};
  if ('display_name' in b) set.display_name = str(b.display_name, 80);
  if ('role' in b) set.role = b.role === 'owner' ? 'owner' : 'user';
  if ('active' in b) { if (id === me.user_id && !b.active) fail(400, 'Kendi hesabınızı kapatamazsınız.'); set.active = b.active ? 1 : 0; }
  if (b.password) { checkPassword(b.password); const h = await hashPassword(b.password); set.pass_hash = h.hash; set.pass_salt = h.salt; }
  const keys = Object.keys(set); if (!keys.length) return { ok: true };
  await env.DB.prepare(`UPDATE users SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...keys.map(k => set[k]), id).run();
  if (set.active === 0 || set.pass_hash) await env.DB.prepare(`DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?`).bind(id, me.token_hash).run();
  return { ok: true };
}
async function adminUserDelete(env, me, id) {
  if (id === me.user_id) fail(400, 'Kendi hesabınızı silemezsiniz.');
  await env.DB.batch([env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(id), env.DB.prepare(`DELETE FROM users WHERE id = ?`).bind(id)]);
  return { ok: true };
}
/** D1'de duran dosya içeriklerini R2'ye taşır (R2 sonradan bağlandıysa). Her çağrıda en çok 25 dosya; `remaining` 0 olana dek yinelenir. */
async function adminMigrate(env) {
  if (!env.BUCKET) fail(400, 'R2 kovası bağlı değil. Önce R2\'yi etkinleştirip BUCKET bağlamasını ekleyin.');
  const rows = (await env.DB.prepare(`SELECT f.*, c.folder FROM files f JOIN companies c ON c.id = f.company_id WHERE f.storage = 'd1' LIMIT 25`).all()).results;
  for (const f of rows) {
    const data = await blobGet(env, 'd1', f.folder, f);
    await env.BUCKET.put(objectKey(f.folder, f.path), data, { httpMetadata: { contentType: f.content_type || 'application/octet-stream' } });
    await env.DB.batch([env.DB.prepare(`UPDATE files SET storage = 'r2' WHERE id = ?`).bind(f.id), env.DB.prepare(`DELETE FROM file_chunks WHERE file_id = ?`).bind(f.id)]);
  }
  const left = await env.DB.prepare(`SELECT COUNT(*) AS n FROM files WHERE storage = 'd1'`).first();
  return { moved: rows.length, remaining: left.n };
}

/* ───────────────────────────── ERP: müşteriler / projeler / işler ───────────────────────────── */
const CUSTOMER_FIELDS = [['type', 20], ['name', 160], ['contact_name', 120], ['phone', 40], ['phone2', 40], ['email', 160], ['website', 160], ['tax_office', 80], ['tax_no', 30],
  ['address', 400], ['district', 60], ['city', 60], ['country', 60], ['postal_code', 12], ['delivery_address', 400], ['group_code', 40], ['payment_terms', 80], ['currency', 8], ['notes', 2000]];
const PROJECT_FIELDS = [['code', 40], ['name', 160], ['address', 400], ['city', 60], ['contact_name', 120], ['phone', 40], ['notes', 2000]];
async function nextCode(env, table, companyId, prefix) {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE company_id = ?`).bind(companyId).first();
  for (let n = (r?.n ?? 0) + 1; ; n++) { const code = `${prefix}-${String(n).padStart(4, '0')}`; if (!(await env.DB.prepare(`SELECT 1 FROM ${table} WHERE company_id = ? AND code = ?`).bind(companyId, code).first())) return code; }
}
async function customersList(env, me) {
  return { customers: (await env.DB.prepare(
    `SELECT c.*, (SELECT COUNT(*) FROM projects p WHERE p.customer_id = c.id) AS project_count, (SELECT COUNT(*) FROM jobs j WHERE j.customer_id = c.id) AS job_count
     FROM customers c WHERE c.company_id = ? ORDER BY c.name COLLATE NOCASE`).bind(me.company_id).all()).results.map(c => ({ ...c, active: !!c.active })) };
}
function customerCheck(x, partial) {
  if (!partial || 'name' in x) if (!x.name) fail(400, 'Müşteri adı / unvanı zorunlu.');
  if (!partial || 'phone' in x) if (!x.phone) fail(400, 'Telefon zorunlu.');
  if (!partial || 'address' in x) if (!x.address) fail(400, 'Adres zorunlu.');
  if (!partial || 'city' in x) if (!x.city) fail(400, 'İl zorunlu.');
  if (x.type && !['kurumsal', 'bireysel'].includes(x.type)) fail(400, 'Müşteri tipi geçersiz.');
  if (x.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.email)) fail(400, 'E-posta adresi geçersiz.');
}
async function customerCreate(req, env, me) {
  const b = await body(req), x = pick(b, CUSTOMER_FIELDS); customerCheck(x, false);
  const id = uid(), t = now(), code = str(b.code, 40) || await nextCode(env, 'customers', me.company_id, 'M');
  if (await env.DB.prepare(`SELECT 1 FROM customers WHERE company_id = ? AND code = ?`).bind(me.company_id, code).first()) fail(409, 'Bu müşteri kodu kullanılıyor.');
  const cols = ['id', 'company_id', 'code', 'discount', 'active', 'created_at', 'updated_at', 'created_by', ...Object.keys(x)];
  await env.DB.prepare(`INSERT INTO customers (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(id, me.company_id, code, num(b.discount), 1, t, t, me.user_id, ...Object.values(x)).run();
  return { id, code };
}
async function rowPatch(req, env, me, table, id, fields, check, extra) {
  const b = await body(req), row = await env.DB.prepare(`SELECT * FROM ${table} WHERE id = ? AND company_id = ?`).bind(id, me.company_id).first();
  if (!row) fail(404, 'Kayıt bulunamadı.');
  const set = pick(b, fields); check?.(set, true);
  if ('active' in b) set.active = b.active ? 1 : 0;
  if (extra) Object.assign(set, await extra(b, row));
  const keys = Object.keys(set); if (!keys.length) return { ok: true };
  await env.DB.prepare(`UPDATE ${table} SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...keys.map(k => set[k]), now(), id).run();
  return { ok: true };
}
async function customerDelete(env, me, id) {
  const n = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM jobs WHERE customer_id = ?1 AND company_id = ?2) AS jobs, (SELECT COUNT(*) FROM projects WHERE customer_id = ?1 AND company_id = ?2) AS projects`).bind(id, me.company_id).first();
  if (n.jobs || n.projects) fail(409, `Bu müşterinin ${n.projects} projesi ve ${n.jobs} işi var. Önce onları silin ya da müşteriyi pasife alın.`);
  await env.DB.prepare(`DELETE FROM customers WHERE id = ? AND company_id = ?`).bind(id, me.company_id).run();
  return { ok: true };
}
async function projectsList(url, env, me) {
  const cid = url.searchParams.get('customer_id');
  const rows = (await env.DB.prepare(
    `SELECT p.*, c.name AS customer_name, (SELECT COUNT(*) FROM jobs j WHERE j.project_id = p.id) AS job_count
     FROM projects p LEFT JOIN customers c ON c.id = p.customer_id WHERE p.company_id = ?1 AND (?2 IS NULL OR p.customer_id = ?2) ORDER BY p.created_at DESC`).bind(me.company_id, cid || null).all()).results;
  return { projects: rows.map(p => ({ ...p, active: !!p.active })) };
}
async function ownCustomer(env, me, id) { if (!id || !(await env.DB.prepare(`SELECT 1 FROM customers WHERE id = ? AND company_id = ?`).bind(id, me.company_id).first())) fail(400, 'Müşteri seçilmeli.'); return id; }
async function projectCreate(req, env, me) {
  const b = await body(req), x = pick(b, PROJECT_FIELDS);
  if (!x.name) fail(400, 'Proje adı zorunlu.');
  const customerId = await ownCustomer(env, me, b.customer_id), id = uid(), t = now();
  x.code = x.code || await nextCode(env, 'projects', me.company_id, 'P');
  const cols = ['id', 'company_id', 'customer_id', 'active', 'created_at', 'updated_at', 'created_by', ...Object.keys(x)];
  await env.DB.prepare(`INSERT INTO projects (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(id, me.company_id, customerId, 1, t, t, me.user_id, ...Object.values(x)).run();
  return { id, code: x.code };
}
async function projectDelete(env, me, id) {
  const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE project_id = ? AND company_id = ?`).bind(id, me.company_id).first();
  if (n.n) fail(409, `Bu projeye bağlı ${n.n} iş var. Önce işleri silin ya da başka projeye taşıyın.`);
  await env.DB.prepare(`DELETE FROM projects WHERE id = ? AND company_id = ?`).bind(id, me.company_id).run();
  return { ok: true };
}
const JOB_SELECT = `SELECT j.*, c.name AS customer_name, c.code AS customer_code, p.name AS project_name FROM jobs j
  LEFT JOIN customers c ON c.id = j.customer_id LEFT JOIN projects p ON p.id = j.project_id`;
async function jobsList(env, me) { return { jobs: (await env.DB.prepare(`${JOB_SELECT} WHERE j.company_id = ? ORDER BY j.no DESC`).bind(me.company_id).all()).results, statuses: JOB_STATUSES }; }
async function jobGet(env, me, id) {
  const job = await env.DB.prepare(`${JOB_SELECT} WHERE j.id = ? AND j.company_id = ?`).bind(id, me.company_id).first();
  if (!job) fail(404, 'İş bulunamadı.');
  const events = (await env.DB.prepare(`SELECT * FROM job_events WHERE job_id = ? ORDER BY at DESC LIMIT 200`).bind(id).all()).results;
  return { job, events };
}
async function ownProject(env, me, projectId, customerId) {
  if (!projectId) return null;
  const p = await env.DB.prepare(`SELECT customer_id FROM projects WHERE id = ? AND company_id = ?`).bind(projectId, me.company_id).first();
  if (!p) fail(400, 'Proje bulunamadı.');
  if (p.customer_id !== customerId) fail(400, 'Seçilen proje bu müşteriye ait değil.');
  return projectId;
}
function jobFields(b) {
  const set = {};
  if ('name' in b) { set.name = str(b.name, 200); if (!set.name) fail(400, 'İşin adı zorunlu.'); }
  if ('quantity' in b) { const q = num(b.quantity); if (q === null || q <= 0) fail(400, 'Miktar geçersiz.'); set.quantity = q; }
  if ('unit' in b) set.unit = str(b.unit, 20) || 'adet';
  if ('amount' in b) set.amount = num(b.amount);
  if ('currency' in b) set.currency = str(b.currency, 8);
  if ('due_date' in b) set.due_date = str(b.due_date, 10);
  if ('notes' in b) set.notes = str(b.notes, 4000);
  if ('status' in b) { if (!JOB_STATUSES.includes(b.status)) fail(400, 'Süreç geçersiz.'); set.status = b.status; }
  return set;
}
async function jobCreate(req, env, me) {
  const b = await body(req), set = jobFields(b);
  if (!set.name) fail(400, 'İşin adı zorunlu.');
  const customerId = await ownCustomer(env, me, b.customer_id), projectId = await ownProject(env, me, b.project_id, customerId);
  const r = await env.DB.prepare(`SELECT COALESCE(MAX(no), 0) + 1 AS no FROM jobs WHERE company_id = ?`).bind(me.company_id).first();
  const id = uid(), t = now(), status = set.status || 'gorusme';
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO jobs (id, company_id, no, customer_id, project_id, name, quantity, unit, status, amount, currency, due_date, notes, created_at, updated_at, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, me.company_id, r.no, customerId, projectId, set.name, set.quantity ?? 1, set.unit ?? 'adet', status, set.amount ?? null, set.currency ?? null, set.due_date ?? null, set.notes ?? null, t, t, me.user_id, me.user_id),
    env.DB.prepare(`INSERT INTO job_events (id, company_id, job_id, from_status, to_status, note, user_id, user_name, at) VALUES (?, ?, ?, NULL, ?, 'İş açıldı', ?, ?, ?)`).bind(uid(), me.company_id, id, status, me.user_id, me.display_name || me.username, t),
  ]);
  return { id, no: r.no };
}
async function jobPatch(req, env, me, id) {
  const b = await body(req), job = await env.DB.prepare(`SELECT * FROM jobs WHERE id = ? AND company_id = ?`).bind(id, me.company_id).first();
  if (!job) fail(404, 'İş bulunamadı.');
  const set = jobFields(b);
  if ('customer_id' in b) set.customer_id = await ownCustomer(env, me, b.customer_id);
  if ('project_id' in b) set.project_id = await ownProject(env, me, b.project_id, set.customer_id ?? job.customer_id);
  else if (set.customer_id && set.customer_id !== job.customer_id) set.project_id = null;   // müşteri değişti: eski proje ona ait değil
  if ('drawing_path' in b) { set.drawing_path = b.drawing_path ? cleanPath(b.drawing_path) : null; set.drawing_at = b.drawing_path ? now() : null; }
  if ('thumb_path' in b) set.thumb_path = b.thumb_path ? cleanPath(b.thumb_path) : null;
  const keys = Object.keys(set), t = now(), stmts = [];
  if (keys.length) stmts.push(env.DB.prepare(`UPDATE jobs SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = ?, updated_by = ? WHERE id = ?`).bind(...keys.map(k => set[k]), t, me.user_id, id));
  if (set.status && set.status !== job.status) stmts.push(env.DB.prepare(`INSERT INTO job_events (id, company_id, job_id, from_status, to_status, note, user_id, user_name, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(uid(), me.company_id, id, job.status, set.status, str(b.status_note, 400), me.user_id, me.display_name || me.username, t));
  if (stmts.length) await env.DB.batch(stmts);
  return { ok: true };
}
/** İş silinince çizim klasörü de silinir (alan geri kazanılır). */
async function jobDelete(env, me, id) {
  const job = await env.DB.prepare(`SELECT id FROM jobs WHERE id = ? AND company_id = ?`).bind(id, me.company_id).first();
  if (!job) fail(404, 'İş bulunamadı.');
  const drawings = `cizimler/${id}/`, thumbs = `gorseller/isler/${id}.`;
  const files = (await env.DB.prepare(`SELECT * FROM files WHERE company_id = ? AND (${PATH_STARTS} OR ${PATH_STARTS})`).bind(me.company_id, drawings, drawings, thumbs, thumbs).all()).results;
  await removeFiles(env, { id: me.company_id, folder: me.folder }, files);
  await env.DB.batch([env.DB.prepare(`DELETE FROM job_events WHERE job_id = ?`).bind(id), env.DB.prepare(`DELETE FROM jobs WHERE id = ?`).bind(id)]);
  return { ok: true };
}
/** Panel özeti: süreç başına iş sayısı + son hareketler. */
async function dashboard(env, me) {
  const [byStatus, counts, recent] = await Promise.all([
    env.DB.prepare(`SELECT status, COUNT(*) AS n FROM jobs WHERE company_id = ? GROUP BY status`).bind(me.company_id).all(),
    env.DB.prepare(`SELECT (SELECT COUNT(*) FROM customers WHERE company_id = ?1) AS customers, (SELECT COUNT(*) FROM projects WHERE company_id = ?1) AS projects, (SELECT COUNT(*) FROM jobs WHERE company_id = ?1) AS jobs`).bind(me.company_id).first(),
    env.DB.prepare(`SELECT e.*, j.name AS job_name, j.no AS job_no FROM job_events e JOIN jobs j ON j.id = e.job_id WHERE e.company_id = ? ORDER BY e.at DESC LIMIT 12`).bind(me.company_id).all(),
  ]);
  return { by_status: Object.fromEntries(byStatus.results.map(r => [r.status, r.n])), counts, recent: recent.results, statuses: JOB_STATUSES };
}

/* ───────────────────────────── yönlendirme ───────────────────────────── */
async function route(req, env) {
  const url = new URL(req.url), m = req.method, p = url.pathname.replace(/\/+$/, '');
  const seg = p.split('/').slice(2);   // '', 'api', …
  const at = (...parts) => seg.length === parts.length && parts.every((x, i) => x === '*' || x === seg[i]);
  if (at('health')) return { ok: true, version: VERSION, storage: backend(env), ...(await setupStatus(env)) };
  if (at('setup') && m === 'POST') return setup(req, env);
  if (at('auth', 'login') && m === 'POST') return login(req, env);
  if (at('hazir') && m === 'GET') return hazirIndex(env, url);
  if (seg[0] === 'hazir' && seg.length > 1 && m === 'GET') return hazirGet(env, url, cleanPath(seg.slice(1).map(decodeURIComponent).join('/')));

  const me = await auth(req, env);
  if (at('auth', 'me')) return sessionView(me);
  if (at('auth', 'logout') && m === 'POST') { await env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(me.token_hash).run(); return { ok: true }; }
  if (at('auth', 'password') && m === 'POST') return changePassword(req, env, me);
  if (at('users') && m === 'GET') return adminUsers(env, me.company_id);   // firmanın kendi kullanıcı listesi (salt okunur)

  if (at('storage')) return storageInfo(env, me);
  if (at('files') && m === 'GET') return filesList(url, env, me);
  if (at('files') && m === 'DELETE') return fileDelete(url, env, me);
  if (at('files', 'content') && m === 'GET') return fileGet(url, env, me);
  if (at('files', 'content') && m === 'PUT') return filePut(req, url, env, me);

  if (at('dashboard')) return dashboard(env, me);
  if (at('customers') && m === 'GET') return customersList(env, me);
  if (at('customers') && m === 'POST') return customerCreate(req, env, me);
  if (at('customers', '*') && m === 'PATCH') return rowPatch(req, env, me, 'customers', seg[1], CUSTOMER_FIELDS, customerCheck, b => ('discount' in b ? { discount: num(b.discount) } : {}));
  if (at('customers', '*') && m === 'DELETE') return customerDelete(env, me, seg[1]);
  if (at('projects') && m === 'GET') return projectsList(url, env, me);
  if (at('projects') && m === 'POST') return projectCreate(req, env, me);
  if (at('projects', '*') && m === 'PATCH') return rowPatch(req, env, me, 'projects', seg[1], PROJECT_FIELDS, x => { if ('name' in x && !x.name) fail(400, 'Proje adı zorunlu.'); });
  if (at('projects', '*') && m === 'DELETE') return projectDelete(env, me, seg[1]);
  if (at('jobs') && m === 'GET') return jobsList(env, me);
  if (at('jobs') && m === 'POST') return jobCreate(req, env, me);
  if (at('jobs', '*') && m === 'GET') return jobGet(env, me, seg[1]);
  if (at('jobs', '*') && m === 'PATCH') return jobPatch(req, env, me, seg[1]);
  if (at('jobs', '*') && m === 'DELETE') return jobDelete(env, me, seg[1]);

  if (seg[0] === 'admin') {
    requireAdmin(me);
    if (at('admin', 'companies') && m === 'GET') return adminCompanies(env);
    if (at('admin', 'companies') && m === 'POST') return adminCompanyCreate(req, env);
    if (at('admin', 'companies', '*') && m === 'PATCH') return adminCompanyPatch(req, env, seg[2]);
    if (at('admin', 'companies', '*') && m === 'DELETE') return adminCompanyDelete(env, seg[2]);
    if (at('admin', 'companies', '*', 'users') && m === 'GET') return adminUsers(env, seg[2]);
    if (at('admin', 'companies', '*', 'users') && m === 'POST') return adminUserCreate(req, env, seg[2]);
    if (at('admin', 'companies', '*', 'recount') && m === 'POST') { await recountUsage(env, seg[2]); return { ok: true }; }
    if (at('admin', 'users', '*') && m === 'PATCH') return adminUserPatch(req, env, me, seg[2]);
    if (at('admin', 'users', '*') && m === 'DELETE') return adminUserDelete(env, me, seg[2]);
    if (at('admin', 'hazir') && m === 'POST') return hazirSync(env, url, me);
    if (at('admin', 'migrate-storage') && m === 'POST') return adminMigrate(env);
  }
  fail(404, 'Bulunamadı.');
}

/* ───────────────────────────── uygulamanın statik dosyaları ─────────────────────────────
   Dosyası olan adresleri Cloudflare doğrudan verir; buraya yalnız EŞLEŞMEYEN istekler düşer:
     · bölünmüş büyük dosya (vite.config.ts › splitBigAssets: 25 MiB sınırını aşan OpenCascade wasm) → parçaları sırayla akıtılır
     · gerisi → uygulamanın kendisi (index.html) */
const ISOLATION = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
const MIME = { wasm: 'application/wasm', js: 'text/javascript', json: 'application/json', pack: 'application/octet-stream' };
let bigAssets = null;
async function serveApp(req, env, ctx, url) {
  if (!env.ASSETS) return new Response('YAGO bulut servisi çalışıyor. API: /api/health', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  bigAssets ??= env.ASSETS.fetch(new URL('/_big-assets.json', url)).then(r => (r.ok ? r.json() : {})).catch(() => ({}));
  const big = (await bigAssets)[url.pathname];
  if (big && (req.method === 'GET' || req.method === 'HEAD')) {
    const headers = { 'Content-Type': MIME[url.pathname.split('.').pop()] || 'application/octet-stream', 'Content-Length': String(big.size),
      'Cache-Control': 'public, max-age=31536000, immutable', 'Cross-Origin-Resource-Policy': 'same-origin' };
    if (req.method === 'HEAD') return new Response(null, { headers });
    const { readable, writable } = new FixedLengthStream(big.size);
    ctx.waitUntil((async () => {
      try {
        for (let i = 0; i < big.parts; i++) {
          const part = await env.ASSETS.fetch(new URL(`${url.pathname}.part${i}`, url));
          if (!part.ok || !part.body) throw new Error(`parça ${i} okunamadı (${part.status})`);
          await part.body.pipeTo(writable, { preventClose: true });
        }
        await writable.close();
      } catch (e) { console.error('[YAGO] büyük dosya akıtılamadı:', url.pathname, e); await writable.abort(e).catch(() => undefined); }
    })());
    return new Response(readable, { headers });
  }
  // Dosya uzantılı ama bulunmayan adres (eski sürümün parçası vb.) sayfa değil 404 alır.
  if (/\.[a-z0-9]{2,5}$/i.test(url.pathname)) return new Response('Bulunamadı', { status: 404 });
  const page = await env.ASSETS.fetch(new Request(new URL('/', url), { method: 'GET', headers: req.headers }));
  const out = new Response(page.body, page);
  for (const [k, v] of Object.entries(ISOLATION)) out.headers.set(k, v);
  out.headers.set('Cache-Control', 'no-cache');
  return out;
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/') && url.pathname !== '/api') return serveApp(req, env, ctx, url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      if (!env.DB) fail(503, 'Veritabanı (D1) bağlı değil: Worker ayarlarından DB bağlamasını ekleyin.');
      await ensureSchema(env);
      const out = await route(req, env);
      return out instanceof Response ? out : json(out);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...(e.extra || {}) }, e.status);
      console.error('[YAGO] istek hatası:', e && e.stack ? e.stack : e);
      return json({ error: 'Sunucu hatası. Biraz sonra yeniden deneyin.' }, 500);
    }
  },
};
