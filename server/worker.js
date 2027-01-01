/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   YAGO BULUT — Cloudflare Worker (tek dosya, bağımlılık yok)
   ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
   Bağlamalar (wrangler.toml / panel › Settings › Bindings):
     DB      D1 veritabanı  (zorunlu)   — firmalar, kullanıcılar, oturumlar, müşteri / proje / iş kayıtları, dosya dizini,
                                             stok kartları, depolar / raflar, stok hareketleri, tedarikçiler, satın alma, iş ihtiyaçları, görüşmeler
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
/* ŞEMA 3 — STOK · DEPO · SATIN ALMA · MÜŞTERİ TAKİBİ. Ayrı liste: yükseltmede YALNIZ bunlar çalışır (bkz. ensureSchema). */
const SCHEMA_3 = [
  `CREATE TABLE IF NOT EXISTS suppliers (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, contact_name TEXT, phone TEXT, email TEXT, tax_office TEXT, tax_no TEXT,
     address TEXT, city TEXT, payment_terms TEXT, currency TEXT, lead_days INTEGER, notes TEXT, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ix_suppliers_company ON suppliers(company_id, name)`,
  /* STOK KARTI. kind: plaka · bant · aksesuar · hirdavat · takim · sarf · diger. is_set = takım kartı (içindeki alt parçalar: stock_parts). */
  `CREATE TABLE IF NOT EXISTS stock_cards (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'aksesuar', unit TEXT NOT NULL DEFAULT 'adet',
     group_name TEXT, brand TEXT, supplier_id TEXT, supplier_code TEXT, barcode TEXT, is_set INTEGER NOT NULL DEFAULT 0,
     min_qty REAL NOT NULL DEFAULT 0, reorder_qty REAL NOT NULL DEFAULT 0, lead_days INTEGER, buy_price REAL, sale_price REAL, currency TEXT, vat REAL,
     sheet_w REAL, sheet_l REAL, sheet_t REAL, warehouse_id TEXT, location_id TEXT, notes TEXT, active INTEGER NOT NULL DEFAULT 1,
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, created_by TEXT, UNIQUE(company_id, code))`,
  `CREATE TABLE IF NOT EXISTS stock_parts (set_id TEXT NOT NULL, part_id TEXT NOT NULL, company_id TEXT NOT NULL, qty REAL NOT NULL DEFAULT 1, ord INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(set_id, part_id))`,
  /* BAĞLANTI: çizim programındaki bir kayıt (kind + ref_id: menteşe, ray, kalkar, askı, kulp, ayak, bağlayıcı, kasa, sahne aksesuarı, malzeme, bant)
     → stok kartları. mode: parts = ayrı parça kodları · set = tek takım kodu · sheets = malzemenin plaka kartları (seçenek; toplanmaz).
     variant: boş = her ölçü · rayda boy (mm). qty: kaydın BİR kullanımı için adet. */
  `CREATE TABLE IF NOT EXISTS stock_links (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, kind TEXT NOT NULL, ref_id TEXT NOT NULL, ref_name TEXT, mode TEXT NOT NULL DEFAULT 'parts', variant TEXT NOT NULL DEFAULT '',
     card_id TEXT NOT NULL, qty REAL NOT NULL DEFAULT 1, ord INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ix_stock_links ON stock_links(company_id, kind, ref_id)`,
  `CREATE INDEX IF NOT EXISTS ix_stock_links_card ON stock_links(card_id)`,
  `CREATE TABLE IF NOT EXISTS warehouses (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'ana', address TEXT, notes TEXT,
     is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  /* RAF ADRESİ: koridor (aisle) · raf (rack) · kat (level). code = "A-03-2". kind: raf · zemin · plaka (dik levha stoğu) · sevk · kabul. */
  `CREATE TABLE IF NOT EXISTS locations (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, warehouse_id TEXT NOT NULL, code TEXT NOT NULL, aisle TEXT, rack INTEGER, level INTEGER, kind TEXT NOT NULL DEFAULT 'raf',
     capacity REAL, notes TEXT, UNIQUE(warehouse_id, code))`,
  `CREATE TABLE IF NOT EXISTS stock_levels (company_id TEXT NOT NULL, card_id TEXT NOT NULL, warehouse_id TEXT NOT NULL, location_id TEXT NOT NULL DEFAULT '', qty REAL NOT NULL DEFAULT 0,
     PRIMARY KEY(card_id, warehouse_id, location_id))`,
  `CREATE INDEX IF NOT EXISTS ix_stock_levels ON stock_levels(company_id, warehouse_id)`,
  /* HAREKET. type: giris · cikis · transfer · sayim (qty = sayım farkı). ref_type: purchase · job · null (elle). */
  `CREATE TABLE IF NOT EXISTS stock_moves (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, no INTEGER NOT NULL, at INTEGER NOT NULL, type TEXT NOT NULL, card_id TEXT NOT NULL, qty REAL NOT NULL,
     warehouse_id TEXT NOT NULL, location_id TEXT NOT NULL DEFAULT '', to_warehouse_id TEXT, to_location_id TEXT, unit_price REAL, ref_type TEXT, ref_id TEXT,
     note TEXT, user_id TEXT, user_name TEXT)`,
  `CREATE INDEX IF NOT EXISTS ix_stock_moves ON stock_moves(company_id, at)`,
  `CREATE INDEX IF NOT EXISTS ix_stock_moves_card ON stock_moves(card_id, at)`,
  /* SATIN ALMA. status: taslak · siparis · kismi · teslim · iptal. */
  `CREATE TABLE IF NOT EXISTS purchases (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, no INTEGER NOT NULL, supplier_id TEXT, status TEXT NOT NULL DEFAULT 'taslak', order_date TEXT, due_date TEXT,
     warehouse_id TEXT, currency TEXT, notes TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, created_by TEXT)`,
  `CREATE INDEX IF NOT EXISTS ix_purchases_company ON purchases(company_id, no)`,
  `CREATE TABLE IF NOT EXISTS purchase_lines (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, purchase_id TEXT NOT NULL, card_id TEXT NOT NULL, qty REAL NOT NULL, received REAL NOT NULL DEFAULT 0, unit_price REAL,
     job_id TEXT, note TEXT, ord INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS ix_purchase_lines ON purchase_lines(purchase_id)`,
  `CREATE INDEX IF NOT EXISTS ix_purchase_lines_card ON purchase_lines(card_id)`,
  /* İŞ İHTİYACI. source 'cad': çizim kaydedilince yazılan HAM kullanım (kind + ref_id + variant + qty) — stok kartına bağlantılardan OKURKEN çevrilir
     (sonradan bağlanan kayıt çizim yeniden kaydedilmeden görünür). source 'manual': panelden elle eklenen satır (card_id dolu). */
  `CREATE TABLE IF NOT EXISTS job_needs (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, job_id TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'cad', kind TEXT, ref_id TEXT, ref_name TEXT, variant TEXT NOT NULL DEFAULT '',
     card_id TEXT, qty REAL NOT NULL, unit TEXT, note TEXT, ord INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS ix_job_needs ON job_needs(company_id, job_id)`,
  /* Görüşme / takip. type: arama · toplanti · ziyaret · eposta · teklif · gorev · not. due_at = yapılacağı gün; done_at doluysa tamamlandı. */
  `CREATE TABLE IF NOT EXISTS activities (
     id TEXT PRIMARY KEY, company_id TEXT NOT NULL, customer_id TEXT, job_id TEXT, type TEXT NOT NULL DEFAULT 'arama', subject TEXT NOT NULL, note TEXT,
     due_at TEXT, done_at INTEGER, user_id TEXT, user_name TEXT, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ix_activities ON activities(company_id, due_at)`,
];
const SCHEMA_V = '3';
let schemaReady = null;
/** Şema adım adım kurulur, her istekte EN ÇOK BİR adım: D1'de istek başına sorgu sayısı sınırlıdır (ücretsiz planda 50) — bütün tabloları tek istekte
 *  (yeniden) kurmak sınıra dayanır. Boş veritabanı / şema 1 → temel tablolar (şema 2); sonraki istek → şema 3 ekleri. Yarım kalan adım sonraki
 *  istekte yeniden denenir (CREATE … IF NOT EXISTS). Adımlar arasında gelen istekler yalnız temel tabloları kullanır (durum, kurulum, giriş). */
function ensureSchema(env) {
  return (schemaReady ??= (async () => {
    let v = null;
    try { v = (await env.DB.prepare(`SELECT v FROM meta WHERE k='schema'`).first())?.v ?? null; } catch { /* tablo yok: kurulacak */ }
    if (v === SCHEMA_V) return;
    const step = v === '2' ? [SCHEMA_3, '3'] : [SCHEMA, '2'];
    await env.DB.batch(step[0].map(s => env.DB.prepare(s)));
    await env.DB.prepare(`INSERT INTO meta (k, v) VALUES ('schema', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(step[1]).run();
    if (step[1] !== SCHEMA_V) schemaReady = null;   // sıradaki adım sonraki istekte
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
  await env.DB.batch(['activities', 'job_needs', 'purchase_lines', 'purchases', 'stock_moves', 'stock_levels', 'locations', 'warehouses', 'stock_links', 'stock_parts', 'stock_cards', 'suppliers', 'job_events', 'jobs', 'projects', 'customers', 'sessions', 'users'].map(tb => env.DB.prepare(`DELETE FROM ${tb} WHERE company_id = ?`).bind(id)).concat(env.DB.prepare(`DELETE FROM companies WHERE id = ?`).bind(id)));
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

/* ───────────────────────────── müşteriler / projeler / işler ───────────────────────────── */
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
  await env.DB.batch([env.DB.prepare(`DELETE FROM job_events WHERE job_id = ?`).bind(id), env.DB.prepare(`DELETE FROM job_needs WHERE job_id = ?`).bind(id),
    env.DB.prepare(`UPDATE activities SET job_id = NULL WHERE job_id = ?`).bind(id), env.DB.prepare(`DELETE FROM jobs WHERE id = ?`).bind(id)]);
  return { ok: true };
}
/** Panel özeti: süreç başına iş sayısı + son hareketler. */
async function dashboard(env, me) {
  const [byStatus, counts, recent] = await Promise.all([
    env.DB.prepare(`SELECT status, COUNT(*) AS n FROM jobs WHERE company_id = ? GROUP BY status`).bind(me.company_id).all(),
    env.DB.prepare(`SELECT (SELECT COUNT(*) FROM customers WHERE company_id = ?1) AS customers, (SELECT COUNT(*) FROM projects WHERE company_id = ?1) AS projects, (SELECT COUNT(*) FROM jobs WHERE company_id = ?1) AS jobs`).bind(me.company_id).first(),
    env.DB.prepare(`SELECT e.*, j.name AS job_name, j.no AS job_no FROM job_events e JOIN jobs j ON j.id = e.job_id WHERE e.company_id = ? ORDER BY e.at DESC LIMIT 12`).bind(me.company_id).all(),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const stock = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM stock_cards WHERE company_id = ?1 AND active = 1) AS cards,
            (SELECT COUNT(*) FROM stock_cards c WHERE c.company_id = ?1 AND c.active = 1 AND c.min_qty > 0 AND COALESCE((SELECT SUM(qty) FROM stock_levels l WHERE l.card_id = c.id), 0) < c.min_qty) AS low,
            (SELECT COUNT(*) FROM purchases WHERE company_id = ?1 AND status IN ('siparis', 'kismi')) AS open_purchases,
            (SELECT COUNT(*) FROM activities WHERE company_id = ?1 AND done_at IS NULL AND due_at IS NOT NULL AND due_at <= ?2) AS due_activities`).bind(me.company_id, today).first();
  return { by_status: Object.fromEntries(byStatus.results.map(r => [r.status, r.n])), counts, recent: recent.results, statuses: JOB_STATUSES, stock };
}

/* ═════════════════════════════ STOK · DEPO · SATIN ALMA · EKSİK MALZEME · MÜŞTERİ TAKİBİ ═════════════════════════════
   AKIŞ: görüşme / teklif (activities + ana liste süreçleri) → sipariş → çizim kaydedilince işin HAM ihtiyacı (job_needs) → bağlantılarla (stock_links)
   stok kartına çevrilir → Eksik Malzemeler (shortagePlan: ihtiyaç − eldeki − yoldaki) → satın alma siparişi → teslim alma (giriş hareketi, rafıyla)
   → üretime verme (jobIssue) → stok. Hepsi firmaya özeldir (company_id). */
const CARD_KINDS = ['plaka', 'bant', 'aksesuar', 'hirdavat', 'takim', 'sarf', 'diger'];
const LINK_KINDS = ['hinge', 'rail', 'lift', 'hanger', 'handle', 'leg', 'connector', 'box', 'item', 'material', 'band'];
const LINK_MODES = ['parts', 'set', 'sheets'];
const MOVE_TYPES = ['giris', 'cikis', 'transfer', 'sayim'];
const PURCHASE_STATUSES = ['taslak', 'siparis', 'kismi', 'teslim', 'iptal'];
const ACTIVITY_TYPES = ['arama', 'toplanti', 'ziyaret', 'eposta', 'teklif', 'gorev', 'not'];
const LOCATION_KINDS = ['raf', 'zemin', 'plaka', 'kabul', 'sevk'];
/** Plaka ihtiyacı: alan × fire payı / plaka alanı (kesim yerleşimi yapılmadan TAHMİN). */
const SHEET_WASTE = 1.15;
/** Eksik hesabının varsayılan süreçleri: onaylanmış ve üretimdeki işler. */
const SHORTAGE_STATUSES = ['siparis_onay', 'uretim'];
const CARD_TEXT = [['name', 200], ['unit', 20], ['group_name', 80], ['brand', 80], ['supplier_code', 80], ['barcode', 80], ['currency', 8], ['notes', 2000]];
const CARD_NUM = ['min_qty', 'reorder_qty', 'lead_days', 'buy_price', 'sale_price', 'vat', 'sheet_w', 'sheet_l', 'sheet_t'];
const SUPPLIER_FIELDS = [['name', 160], ['contact_name', 120], ['phone', 40], ['email', 160], ['tax_office', 80], ['tax_no', 30], ['address', 400], ['city', 60], ['payment_terms', 80], ['currency', 8], ['notes', 2000]];
const WAREHOUSE_FIELDS = [['name', 120], ['address', 400], ['notes', 1000]];
const r3 = n => Math.round(n * 1000) / 1000;
const today = () => new Date().toISOString().slice(0, 10);
/** Bölünmeyen birimler (adet, takım, plaka …): öneri miktarı yukarı yuvarlanır. */
const wholeUnit = u => !['m', 'mt', 'mtül', 'm²', 'm2', 'kg', 'lt', 'gr'].includes(trLower(u || ''));
async function ownRow(env, me, table, id, msg) {
  const r = id ? await env.DB.prepare(`SELECT * FROM ${table} WHERE id = ? AND company_id = ?`).bind(String(id), me.company_id).first() : null;
  if (!r) fail(400, msg);
  return r;
}
const inList = n => Array.from({ length: n }, () => '?').join(',');
async function runBatches(env, stmts, size = 40) { for (let i = 0; i < stmts.length; i += size) await env.DB.batch(stmts.slice(i, i + size)); }

/* ───────── tedarikçiler ───────── */
async function suppliersList(env, me) {
  return { suppliers: (await env.DB.prepare(
    `SELECT s.*, (SELECT COUNT(*) FROM stock_cards c WHERE c.supplier_id = s.id) AS card_count, (SELECT COUNT(*) FROM purchases p WHERE p.supplier_id = s.id) AS purchase_count
     FROM suppliers s WHERE s.company_id = ? ORDER BY s.name COLLATE NOCASE`).bind(me.company_id).all()).results.map(s => ({ ...s, active: !!s.active })) };
}
function supplierCheck(x) { if ('name' in x && !x.name) fail(400, 'Tedarikçi adı zorunlu.'); if (x.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.email)) fail(400, 'E-posta adresi geçersiz.'); }
async function supplierCreate(req, env, me) {
  const b = await body(req), x = pick(b, SUPPLIER_FIELDS); supplierCheck(x);
  if (!x.name) fail(400, 'Tedarikçi adı zorunlu.');
  const id = uid(), t = now(), code = str(b.code, 40) || await nextCode(env, 'suppliers', me.company_id, 'T');
  if (await env.DB.prepare(`SELECT 1 FROM suppliers WHERE company_id = ? AND code = ?`).bind(me.company_id, code).first()) fail(409, 'Bu tedarikçi kodu kullanılıyor.');
  const cols = ['id', 'company_id', 'code', 'lead_days', 'active', 'created_at', 'updated_at', ...Object.keys(x)];
  await env.DB.prepare(`INSERT INTO suppliers (${cols.join(', ')}) VALUES (${inList(cols.length)})`).bind(id, me.company_id, code, num(b.lead_days), 1, t, t, ...Object.values(x)).run();
  return { id, code };
}
async function supplierDelete(env, me, id) {
  const n = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM purchases WHERE supplier_id = ?1 AND company_id = ?2) AS p, (SELECT COUNT(*) FROM stock_cards WHERE supplier_id = ?1 AND company_id = ?2) AS c`).bind(id, me.company_id).first();
  if (n.p) fail(409, `Bu tedarikçinin ${n.p} satın alma siparişi var. Silmek yerine pasife alın.`);
  await env.DB.batch([env.DB.prepare(`UPDATE stock_cards SET supplier_id = NULL WHERE supplier_id = ? AND company_id = ?`).bind(id, me.company_id), env.DB.prepare(`DELETE FROM suppliers WHERE id = ? AND company_id = ?`).bind(id, me.company_id)]);
  return { ok: true };
}

/* ───────── stok kartları ───────── */
const CARD_SELECT = `SELECT c.*, s.name AS supplier_name,
    COALESCE((SELECT SUM(l.qty) FROM stock_levels l WHERE l.card_id = c.id), 0) AS on_hand,
    COALESCE((SELECT SUM(pl.qty - pl.received) FROM purchase_lines pl JOIN purchases p ON p.id = pl.purchase_id WHERE pl.card_id = c.id AND p.status IN ('siparis', 'kismi') AND pl.qty > pl.received), 0) AS incoming,
    (SELECT COUNT(*) FROM stock_links k WHERE k.card_id = c.id) AS link_count, (SELECT COUNT(*) FROM stock_parts sp WHERE sp.set_id = c.id) AS part_count
  FROM stock_cards c LEFT JOIN suppliers s ON s.id = c.supplier_id`;
const cardView = c => ({ ...c, is_set: !!c.is_set, active: !!c.active });
async function cardsList(env, me) { return { cards: (await env.DB.prepare(`${CARD_SELECT} WHERE c.company_id = ? ORDER BY c.code COLLATE NOCASE`).bind(me.company_id).all()).results.map(cardView), kinds: CARD_KINDS }; }
const PART_SELECT = `SELECT sp.part_id, sp.qty, sp.ord, c.code, c.name, c.unit FROM stock_parts sp JOIN stock_cards c ON c.id = sp.part_id`;
const LINK_SELECT = `SELECT k.id, k.kind, k.ref_id, k.ref_name, k.mode, k.variant, k.card_id, k.qty, k.ord, c.code, c.name, c.unit, c.is_set, c.sheet_w, c.sheet_l, c.sheet_t
  FROM stock_links k JOIN stock_cards c ON c.id = k.card_id`;
const linkView = k => ({ ...k, is_set: !!k.is_set });
const LEVEL_SELECT = `SELECT l.card_id, l.warehouse_id, l.location_id, l.qty, w.name AS warehouse_name, w.code AS warehouse_code, o.code AS location_code, c.code, c.name, c.unit, c.kind, c.min_qty
  FROM stock_levels l JOIN stock_cards c ON c.id = l.card_id JOIN warehouses w ON w.id = l.warehouse_id LEFT JOIN locations o ON o.id = l.location_id`;
const MOVE_SELECT = `SELECT m.*, c.code, c.name, c.unit, w.name AS warehouse_name, o.code AS location_code, tw.name AS to_warehouse_name, t.code AS to_location_code
  FROM stock_moves m JOIN stock_cards c ON c.id = m.card_id LEFT JOIN warehouses w ON w.id = m.warehouse_id LEFT JOIN locations o ON o.id = m.location_id
  LEFT JOIN warehouses tw ON tw.id = m.to_warehouse_id LEFT JOIN locations t ON t.id = m.to_location_id`;
async function cardGet(env, me, id) {
  const card = await env.DB.prepare(`${CARD_SELECT} WHERE c.id = ? AND c.company_id = ?`).bind(id, me.company_id).first();
  if (!card) fail(404, 'Stok kartı bulunamadı.');
  const [parts, levels, moves, links, inSets] = await Promise.all([
    env.DB.prepare(`${PART_SELECT} WHERE sp.set_id = ? ORDER BY sp.ord`).bind(id).all(),
    env.DB.prepare(`${LEVEL_SELECT} WHERE l.card_id = ? AND l.qty <> 0 ORDER BY w.name, o.code`).bind(id).all(),
    env.DB.prepare(`${MOVE_SELECT} WHERE m.card_id = ? ORDER BY m.at DESC, m.no DESC LIMIT 40`).bind(id).all(),
    env.DB.prepare(`${LINK_SELECT} WHERE k.card_id = ? ORDER BY k.kind, k.ref_name`).bind(id).all(),
    env.DB.prepare(`SELECT c.id, c.code, c.name, sp.qty FROM stock_parts sp JOIN stock_cards c ON c.id = sp.set_id WHERE sp.part_id = ? ORDER BY c.code`).bind(id).all(),
  ]);
  return { card: cardView(card), parts: parts.results, levels: levels.results, moves: moves.results, links: links.results.map(linkView), in_sets: inSets.results };
}
async function cardFields(b, env, me) {
  const set = pick(b, CARD_TEXT);
  if ('name' in set && !set.name) fail(400, 'Stok adı zorunlu.');
  if ('unit' in set && !set.unit) set.unit = 'adet';
  for (const k of CARD_NUM) if (k in b) set[k] = num(b[k]);
  for (const k of ['min_qty', 'reorder_qty']) if (k in set) set[k] = Math.max(0, set[k] ?? 0);
  if ('kind' in b) { if (!CARD_KINDS.includes(b.kind)) fail(400, 'Stok türü geçersiz.'); set.kind = b.kind; }
  if ('is_set' in b) set.is_set = b.is_set ? 1 : 0;
  if (set.kind === 'takim') set.is_set = 1;
  if ('active' in b) set.active = b.active ? 1 : 0;
  if ('supplier_id' in b) set.supplier_id = b.supplier_id ? (await ownRow(env, me, 'suppliers', b.supplier_id, 'Tedarikçi bulunamadı.')).id : null;
  if ('warehouse_id' in b) set.warehouse_id = b.warehouse_id ? (await ownRow(env, me, 'warehouses', b.warehouse_id, 'Depo bulunamadı.')).id : null;
  if ('location_id' in b) set.location_id = b.location_id ? (await ownRow(env, me, 'locations', b.location_id, 'Raf bulunamadı.')).id : null;
  return set;
}
/** Takımın içindeki alt parçalar (tamamı yeniden yazılır). Takımın içine takım konmaz (iç içe açılım yok). */
async function partsWrite(env, me, setId, rows) {
  if (!Array.isArray(rows)) fail(400, 'Takım içeriği geçersiz.');
  if (rows.length > 80) fail(400, 'Bir takımda en fazla 80 alt parça olabilir.');
  const seen = new Set(), stmts = [env.DB.prepare(`DELETE FROM stock_parts WHERE set_id = ? AND company_id = ?`).bind(setId, me.company_id)];
  let ord = 0;
  for (const r of rows) {
    const part = await ownRow(env, me, 'stock_cards', r && r.part_id, 'Alt parçanın stok kartı bulunamadı.');
    if (part.id === setId) fail(400, 'Takım kendi içine eklenemez.');
    if (part.is_set) fail(400, `“${part.code}” bir takım kartı: takımın içine başka takım eklenemez.`);
    if (seen.has(part.id)) continue; seen.add(part.id);
    const q = num(r.qty); if (q === null || q <= 0) fail(400, `“${part.code}” için miktar geçersiz.`);
    stmts.push(env.DB.prepare(`INSERT INTO stock_parts (set_id, part_id, company_id, qty, ord) VALUES (?, ?, ?, ?, ?)`).bind(setId, part.id, me.company_id, q, ord++));
  }
  if (ord) stmts.push(env.DB.prepare(`UPDATE stock_cards SET is_set = 1 WHERE id = ? AND company_id = ?`).bind(setId, me.company_id));
  await runBatches(env, stmts);
}
async function cardCreate(req, env, me) {
  const b = await body(req), set = await cardFields(b, env, me);
  if (!set.name) fail(400, 'Stok adı zorunlu.');
  if (set.is_set && !set.kind) set.kind = 'takim';
  if (set.is_set && !('unit' in set)) set.unit = 'takım';
  const code = str(b.code, 60) || await nextCode(env, 'stock_cards', me.company_id, set.is_set ? 'TK' : 'STK');
  if (await env.DB.prepare(`SELECT 1 FROM stock_cards WHERE company_id = ? AND code = ?`).bind(me.company_id, code).first()) fail(409, `Bu stok kodu kullanılıyor: ${code}`);
  const id = uid(), t = now(), cols = ['id', 'company_id', 'code', 'created_at', 'updated_at', 'created_by', ...Object.keys(set)];
  await env.DB.prepare(`INSERT INTO stock_cards (${cols.join(', ')}) VALUES (${inList(cols.length)})`).bind(id, me.company_id, code, t, t, me.user_id, ...Object.values(set)).run();
  if (Array.isArray(b.parts)) await partsWrite(env, me, id, b.parts);
  return { id, code, card: cardView(await env.DB.prepare(`${CARD_SELECT} WHERE c.id = ?`).bind(id).first()) };
}
async function cardPatch(req, env, me, id) {
  const b = await body(req), card = await ownRow(env, me, 'stock_cards', id, 'Stok kartı bulunamadı.'), set = await cardFields(b, env, me);
  if ('code' in b) {
    const code = str(b.code, 60); if (!code) fail(400, 'Stok kodu boş olamaz.');
    if (code !== card.code && await env.DB.prepare(`SELECT 1 FROM stock_cards WHERE company_id = ? AND code = ? AND id <> ?`).bind(me.company_id, code, id).first()) fail(409, `Bu stok kodu kullanılıyor: ${code}`);
    set.code = code;
  }
  if (set.is_set === 1 && !card.is_set && (await env.DB.prepare(`SELECT COUNT(*) AS n FROM stock_parts WHERE part_id = ?`).bind(id).first()).n) fail(400, `“${card.code}” başka bir takımın içinde: takıma çevrilemez.`);
  if (set.is_set === 0 && !Array.isArray(b.parts) && (await env.DB.prepare(`SELECT COUNT(*) AS n FROM stock_parts WHERE set_id = ?`).bind(id).first()).n) fail(400, 'Bu kartın içinde alt parçalar var. Önce takım içeriğini boşaltın.');
  const keys = Object.keys(set);
  if (keys.length) await env.DB.prepare(`UPDATE stock_cards SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...keys.map(k => set[k]), now(), id).run();
  if (Array.isArray(b.parts)) await partsWrite(env, me, id, b.parts);
  return { ok: true, card: cardView(await env.DB.prepare(`${CARD_SELECT} WHERE c.id = ?`).bind(id).first()) };
}
async function cardDelete(env, me, id) {
  await ownRow(env, me, 'stock_cards', id, 'Stok kartı bulunamadı.');
  const n = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM stock_moves WHERE card_id = ?1) AS moves, (SELECT COUNT(*) FROM purchase_lines WHERE card_id = ?1) AS lines, (SELECT COUNT(*) FROM stock_parts WHERE part_id = ?1) AS sets,
            (SELECT COUNT(*) FROM job_needs WHERE card_id = ?1) AS needs`).bind(id).first();
  if (n.moves || n.lines || n.needs) fail(409, 'Bu kartın stok hareketi, satın alma satırı ya da iş ihtiyacı var. Silmek yerine pasife alın.');
  if (n.sets) fail(409, `Bu kart ${n.sets} takımın içinde. Önce o takımlardan çıkarın.`);
  await env.DB.batch(['stock_links WHERE card_id', 'stock_parts WHERE set_id', 'stock_levels WHERE card_id', 'stock_cards WHERE id'].map(w => env.DB.prepare(`DELETE FROM ${w} = ? AND company_id = ?`).bind(id, me.company_id)));
  return { ok: true };
}

/* ───────── bağlantılar (çizim programındaki kayıt → stok kartları) ───────── */
async function linksList(url, env, me) {
  const kind = url.searchParams.get('kind'), ref = url.searchParams.get('ref_id');
  const rows = kind && ref
    ? await env.DB.prepare(`${LINK_SELECT} WHERE k.company_id = ? AND k.kind = ? AND k.ref_id = ? ORDER BY k.ord`).bind(me.company_id, kind, ref).all()
    : await env.DB.prepare(`${LINK_SELECT} WHERE k.company_id = ? ORDER BY k.kind, k.ref_id, k.ord`).bind(me.company_id).all();
  return { links: rows.results.map(linkView) };
}
/** Bir kaydın bağlantıları tamamı yeniden yazılır. rows boşsa bağlantı kalkar. */
async function linkPut(req, env, me) {
  const b = await body(req), kind = String(b.kind ?? ''), ref = str(b.ref_id, 160), mode = LINK_MODES.includes(b.mode) ? b.mode : 'parts', rows = Array.isArray(b.rows) ? b.rows : [];
  if (!LINK_KINDS.includes(kind) || !ref) fail(400, 'Bağlanacak kayıt geçersiz.');
  if (rows.length > 120) fail(400, 'Bir kayda en fazla 120 stok satırı bağlanabilir.');
  const t = now(), name = str(b.ref_name, 200), stmts = [env.DB.prepare(`DELETE FROM stock_links WHERE company_id = ? AND kind = ? AND ref_id = ?`).bind(me.company_id, kind, ref)];
  const seen = new Set(); let ord = 0;
  for (const r of rows) {
    const card = await ownRow(env, me, 'stock_cards', r && r.card_id, 'Stok kartı bulunamadı.'), variant = str(r.variant, 24) ?? '';
    if (mode === 'set' && !card.is_set) fail(400, `“${card.code}” takım kartı değil. Takım kodu için takım kartı seçin.`);
    const key = `${card.id}|${variant}`; if (seen.has(key)) continue; seen.add(key);
    const q = mode === 'sheets' ? 1 : num(r.qty) ?? 1; if (!(q > 0)) fail(400, `“${card.code}” için miktar geçersiz.`);
    stmts.push(env.DB.prepare(`INSERT INTO stock_links (id, company_id, kind, ref_id, ref_name, mode, variant, card_id, qty, ord, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(uid(), me.company_id, kind, ref, name, mode, variant, card.id, q, ord++, t));
  }
  await runBatches(env, stmts);
  return { links: (await env.DB.prepare(`${LINK_SELECT} WHERE k.company_id = ? AND k.kind = ? AND k.ref_id = ? ORDER BY k.ord`).bind(me.company_id, kind, ref).all()).results.map(linkView) };
}

/* ───────── kütüphaneden toplu kart ─────────
   POST /stock/library { rows: [{ kind, ref_id, ref_name, head, cards: [{ code, share, name, unit, kind, brand, variant, qty }] }] }: bağlantısı olmayan kayıtlara
   stok kartı açar ve bağlar (hangi kart: CadApp.readStockables). Satır sayısı ne olursa olsun DÖRT sorgu: listeler json_each ile tek parametrede gider.
   Kartın created_by'ı 'library': dokunulmamış olanlar başlığıyla geri kaldırılabilir (DELETE ?head=). */
const LIBRARY = 'library';
async function libraryCards(req, env, me) {
  const b = await body(req), rows = Array.isArray(b.rows) ? b.rows.slice(0, 200) : [], cid = me.company_id, t = now();
  const [have, linked] = await env.DB.batch([env.DB.prepare(`SELECT id, code FROM stock_cards WHERE company_id = ?`).bind(cid), env.DB.prepare(`SELECT DISTINCT kind, ref_id FROM stock_links WHERE company_id = ?`).bind(cid)]);
  const codes = new Map(have.results.map(c => [c.code, c.id])), done = new Set(linked.results.map(l => `${l.kind}|${l.ref_id}`)), cards = [], links = [];
  for (const r of rows) {
    const kind = String(r?.kind ?? ''), ref = str(r?.ref_id, 160), key = `${kind}|${ref}`;
    if (!LINK_KINDS.includes(kind) || !ref || done.has(key) || !Array.isArray(r.cards)) continue;
    done.add(key);
    r.cards.slice(0, 60).forEach((c, ord) => {
      const name = str(c?.name, 200), base = str(c?.code, 54); if (!name || !base) return;
      let code = base; if (!c.share) for (let n = 2; codes.has(code); n++) code = `${base}-${n}`;
      let id = codes.get(code);
      if (!id) { id = uid(); codes.set(code, id); cards.push([id, code, name, CARD_KINDS.includes(c.kind) ? c.kind : 'aksesuar', str(c.unit, 20) || 'adet', str(r.head, 80), str(c.brand, 80)]); }
      const q = num(c.qty) ?? 1;
      links.push([uid(), kind, ref, str(r.ref_name, 200), str(c.variant, 24) ?? '', id, q > 0 ? q : 1, ord]);
    });
  }
  if (links.length) await env.DB.batch([
    env.DB.prepare(`INSERT INTO stock_cards (id, company_id, code, name, kind, unit, group_name, brand, created_at, updated_at, created_by)
      SELECT json_extract(value, '$[0]'), ?1, json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), json_extract(value, '$[6]'), ?2, ?2, '${LIBRARY}' FROM json_each(?3)`)
      .bind(cid, t, JSON.stringify(cards)),
    env.DB.prepare(`INSERT INTO stock_links (id, company_id, kind, ref_id, ref_name, mode, variant, card_id, qty, ord, updated_at)
      SELECT json_extract(value, '$[0]'), ?1, json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), 'parts', json_extract(value, '$[4]'), json_extract(value, '$[5]'), json_extract(value, '$[6]'), json_extract(value, '$[7]'), ?2 FROM json_each(?3)`)
      .bind(cid, t, JSON.stringify(links)),
  ]);
  return { cards: cards.length, links: links.length };
}
async function libraryDrop(url, env, me) {
  const head = str(url.searchParams.get('head'), 80); if (!head) fail(400, 'Başlık gerekli.');
  const untouched = `SELECT c.id FROM stock_cards c WHERE c.company_id = ?1 AND c.group_name = ?2 AND c.created_by = '${LIBRARY}' AND c.updated_at = c.created_at
    AND NOT EXISTS (SELECT 1 FROM stock_moves m WHERE m.card_id = c.id) AND NOT EXISTS (SELECT 1 FROM purchase_lines l WHERE l.card_id = c.id)
    AND c.id NOT IN (SELECT part_id FROM stock_parts WHERE company_id = ?1) AND c.id NOT IN (SELECT card_id FROM job_needs WHERE company_id = ?1 AND card_id IS NOT NULL)`;
  const [, r] = await env.DB.batch([env.DB.prepare(`DELETE FROM stock_links WHERE company_id = ?1 AND card_id IN (${untouched})`).bind(me.company_id, head), env.DB.prepare(`DELETE FROM stock_cards WHERE id IN (${untouched})`).bind(me.company_id, head)]);
  return { removed: r.meta?.changes ?? 0 };
}

/* ───────── depolar ve raf adresleri (depo planı) ───────── */
async function warehousesList(env, me) {
  return { warehouses: (await env.DB.prepare(
    `SELECT w.*, (SELECT COUNT(*) FROM locations l WHERE l.warehouse_id = w.id) AS location_count,
            (SELECT COUNT(DISTINCT s.card_id) FROM stock_levels s WHERE s.warehouse_id = w.id AND s.qty <> 0) AS card_count
     FROM warehouses w WHERE w.company_id = ? ORDER BY w.is_default DESC, w.name COLLATE NOCASE`).bind(me.company_id).all()).results.map(w => ({ ...w, is_default: !!w.is_default, active: !!w.active })) };
}
async function warehouseCreate(req, env, me, preset) {
  const b = preset ?? await body(req), x = pick(b, WAREHOUSE_FIELDS);
  if (!x.name) fail(400, 'Depo adı zorunlu.');
  const first = !(await env.DB.prepare(`SELECT 1 FROM warehouses WHERE company_id = ?`).bind(me.company_id).first());
  const id = uid(), t = now(), code = str(b.code, 40) || await nextCode(env, 'warehouses', me.company_id, 'D');
  if (await env.DB.prepare(`SELECT 1 FROM warehouses WHERE company_id = ? AND code = ?`).bind(me.company_id, code).first()) fail(409, 'Bu depo kodu kullanılıyor.');
  const cols = ['id', 'company_id', 'code', 'kind', 'is_default', 'active', 'created_at', 'updated_at', ...Object.keys(x)];
  await env.DB.prepare(`INSERT INTO warehouses (${cols.join(', ')}) VALUES (${inList(cols.length)})`).bind(id, me.company_id, code, str(b.kind, 20) || 'ana', first ? 1 : 0, 1, t, t, ...Object.values(x)).run();
  return { id, code };
}
/** Depo seçilmeden yapılan işler varsayılan depoya gider; hiç depo yoksa "Ana Depo" kendiliğinden açılır. */
async function defaultWarehouse(env, me) {
  let w = await env.DB.prepare(`SELECT * FROM warehouses WHERE company_id = ? AND active = 1 ORDER BY is_default DESC, created_at LIMIT 1`).bind(me.company_id).first();
  if (!w) { const r = await warehouseCreate(null, env, me, { name: 'Ana Depo' }); w = await env.DB.prepare(`SELECT * FROM warehouses WHERE id = ?`).bind(r.id).first(); }
  return w;
}
async function warehousePatch(req, env, me, id) {
  const b = await body(req); await ownRow(env, me, 'warehouses', id, 'Depo bulunamadı.');
  const set = pick(b, WAREHOUSE_FIELDS);
  if ('name' in set && !set.name) fail(400, 'Depo adı zorunlu.');
  if ('kind' in b) set.kind = str(b.kind, 20) || 'ana';
  if ('active' in b) set.active = b.active ? 1 : 0;
  const stmts = [];
  if (b.is_default) { set.is_default = 1; stmts.push(env.DB.prepare(`UPDATE warehouses SET is_default = 0 WHERE company_id = ?`).bind(me.company_id)); }
  const keys = Object.keys(set);
  if (keys.length) stmts.push(env.DB.prepare(`UPDATE warehouses SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...keys.map(k => set[k]), now(), id));
  if (stmts.length) await env.DB.batch(stmts);
  return { ok: true };
}
async function warehouseDelete(env, me, id) {
  const w = await ownRow(env, me, 'warehouses', id, 'Depo bulunamadı.');
  const n = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM stock_levels WHERE warehouse_id = ?1 AND qty <> 0) AS stock, (SELECT COUNT(*) FROM stock_moves WHERE warehouse_id = ?1 OR to_warehouse_id = ?1) AS moves`).bind(id).first();
  if (n.stock) fail(409, 'Bu depoda stok var. Önce başka depoya aktarın.');
  if (n.moves) fail(409, 'Bu deponun stok hareketi var. Silmek yerine pasife alın.');
  await env.DB.batch([env.DB.prepare(`DELETE FROM stock_levels WHERE warehouse_id = ?`).bind(id), env.DB.prepare(`DELETE FROM locations WHERE warehouse_id = ?`).bind(id), env.DB.prepare(`DELETE FROM warehouses WHERE id = ?`).bind(id)]);
  if (w.is_default) await env.DB.prepare(`UPDATE warehouses SET is_default = 1 WHERE id = (SELECT id FROM warehouses WHERE company_id = ? ORDER BY created_at LIMIT 1)`).bind(me.company_id).run();
  return { ok: true };
}
async function locationsList(env, me, whId) {
  await ownRow(env, me, 'warehouses', whId, 'Depo bulunamadı.');
  return { locations: (await env.DB.prepare(
    `SELECT l.*, (SELECT COUNT(*) FROM stock_levels s WHERE s.location_id = l.id AND s.qty <> 0) AS card_count, COALESCE((SELECT SUM(s.qty) FROM stock_levels s WHERE s.location_id = l.id), 0) AS qty
     FROM locations l WHERE l.warehouse_id = ? ORDER BY l.aisle, l.rack, l.level, l.code`).bind(whId).all()).results,
    loose: (await env.DB.prepare(`SELECT COUNT(*) AS n FROM stock_levels WHERE warehouse_id = ? AND location_id = '' AND qty <> 0`).bind(whId).first()).n };
}
const pad2 = n => String(n).padStart(2, '0');
/** Tek raf ya da toplu üretim: { generate: { aisles: "A,B,C", racks: 8, levels: 4, kind } } → A-01-1 … (var olan atlanır). */
async function locationCreate(req, env, me, whId) {
  const b = await body(req); await ownRow(env, me, 'warehouses', whId, 'Depo bulunamadı.');
  const kindOf = k => (LOCATION_KINDS.includes(k) ? k : 'raf');
  const have = new Set((await env.DB.prepare(`SELECT code FROM locations WHERE warehouse_id = ?`).bind(whId).all()).results.map(r => r.code));
  const ins = (code, aisle, rack, level, kind, capacity, notes) => env.DB.prepare(`INSERT INTO locations (id, company_id, warehouse_id, code, aisle, rack, level, kind, capacity, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(uid(), me.company_id, whId, code, aisle, rack, level, kind, capacity, notes);
  if (b.generate && typeof b.generate === 'object') {
    const g = b.generate, aisles = String(g.aisles ?? '').split(/[,;\s]+/).map(a => a.trim().toLocaleUpperCase('tr').slice(0, 6)).filter(Boolean);
    const racks = Math.round(num(g.racks) ?? 0), levels = Math.round(num(g.levels) ?? 0);
    if (!aisles.length || racks < 1 || levels < 1) fail(400, 'Koridor adları, raf sayısı ve kat sayısı gerekli.');
    if (aisles.length * racks * levels > 2000) fail(400, 'Bir seferde en fazla 2000 raf oluşturulabilir.');
    const stmts = [];
    for (const a of [...new Set(aisles)]) for (let r = 1; r <= racks; r++) for (let l = 1; l <= levels; l++) {
      const code = `${a}-${pad2(r)}-${l}`; if (have.has(code)) continue; have.add(code);
      stmts.push(ins(code, a, r, l, kindOf(g.kind), num(g.capacity), null));
    }
    await runBatches(env, stmts);
    return { created: stmts.length };
  }
  const code = str(b.code, 40); if (!code) fail(400, 'Raf kodu zorunlu.');
  if (have.has(code)) fail(409, 'Bu raf kodu bu depoda zaten var.');
  await ins(code, str(b.aisle, 6), num(b.rack), num(b.level), kindOf(b.kind), num(b.capacity), str(b.notes, 400)).run();
  return { created: 1 };
}
async function locationPatch(req, env, me, id) {
  const b = await body(req), loc = await ownRow(env, me, 'locations', id, 'Raf bulunamadı.'), set = {};
  if ('code' in b) { const c = str(b.code, 40); if (!c) fail(400, 'Raf kodu zorunlu.'); if (c !== loc.code && await env.DB.prepare(`SELECT 1 FROM locations WHERE warehouse_id = ? AND code = ?`).bind(loc.warehouse_id, c).first()) fail(409, 'Bu raf kodu bu depoda zaten var.'); set.code = c; }
  if ('kind' in b) set.kind = LOCATION_KINDS.includes(b.kind) ? b.kind : 'raf';
  if ('capacity' in b) set.capacity = num(b.capacity);
  if ('notes' in b) set.notes = str(b.notes, 400);
  const keys = Object.keys(set);
  if (keys.length) await env.DB.prepare(`UPDATE locations SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...keys.map(k => set[k]), id).run();
  return { ok: true };
}
async function locationDelete(env, me, id) {
  await ownRow(env, me, 'locations', id, 'Raf bulunamadı.');
  if ((await env.DB.prepare(`SELECT COUNT(*) AS n FROM stock_levels WHERE location_id = ? AND qty <> 0`).bind(id).first()).n) fail(409, 'Bu rafta stok var. Önce başka rafa aktarın.');
  await env.DB.batch([env.DB.prepare(`DELETE FROM stock_levels WHERE location_id = ?`).bind(id), env.DB.prepare(`UPDATE stock_cards SET location_id = NULL WHERE location_id = ?`).bind(id), env.DB.prepare(`DELETE FROM locations WHERE id = ?`).bind(id)]);
  return { ok: true };
}

/* ───────── stok durumu ve hareketler ───────── */
async function levelsList(url, env, me) {
  const wh = url.searchParams.get('warehouse_id'), loc = url.searchParams.get('location_id');
  const rows = await env.DB.prepare(`${LEVEL_SELECT} WHERE l.company_id = ?1 AND l.qty <> 0 AND (?2 IS NULL OR l.warehouse_id = ?2) AND (?3 IS NULL OR l.location_id = ?3) ORDER BY c.code COLLATE NOCASE, w.name, o.code LIMIT 5000`)
    .bind(me.company_id, wh || null, loc === null ? null : loc).all();
  return { levels: rows.results };
}
const levelStmt = (env, me, cardId, whId, locId, delta) => env.DB.prepare(
  `INSERT INTO stock_levels (company_id, card_id, warehouse_id, location_id, qty) VALUES (?, ?, ?, ?, ?) ON CONFLICT(card_id, warehouse_id, location_id) DO UPDATE SET qty = ROUND(qty + excluded.qty, 4)`)
  .bind(me.company_id, cardId, whId, locId || '', delta);
const levelQty = async (env, cardId, whId, locId) => (await env.DB.prepare(`SELECT qty FROM stock_levels WHERE card_id = ? AND warehouse_id = ? AND location_id = ?`).bind(cardId, whId, locId || '').first())?.qty ?? 0;
const nextMoveNo = async (env, me) => (await env.DB.prepare(`SELECT COALESCE(MAX(no), 0) + 1 AS no FROM stock_moves WHERE company_id = ?`).bind(me.company_id).first()).no;
const moveStmt = (env, me, m) => env.DB.prepare(
  `INSERT INTO stock_moves (id, company_id, no, at, type, card_id, qty, warehouse_id, location_id, to_warehouse_id, to_location_id, unit_price, ref_type, ref_id, note, user_id, user_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  .bind(uid(), me.company_id, m.no, m.at ?? now(), m.type, m.card_id, m.qty, m.warehouse_id, m.location_id || '', m.to_warehouse_id ?? null, m.to_location_id ?? null, m.unit_price ?? null, m.ref_type ?? null, m.ref_id ?? null,
    m.note ?? null, me.user_id, me.display_name || me.username);
/** Adres deponun kendisine ait olmalı. Boş = depoda adressiz. */
async function ownLocation(env, me, locId, whId) {
  if (!locId) return '';
  const l = await ownRow(env, me, 'locations', locId, 'Raf bulunamadı.');
  if (l.warehouse_id !== whId) fail(400, 'Seçilen raf bu depoda değil.');
  return l.id;
}
async function movesList(url, env, me) {
  const g = k => url.searchParams.get(k) || null, limit = Math.min(1000, Math.max(1, Math.round(num(g('limit')) ?? 300)));
  const rows = await env.DB.prepare(
    `${MOVE_SELECT} WHERE m.company_id = ?1 AND (?2 IS NULL OR m.card_id = ?2) AND (?3 IS NULL OR m.warehouse_id = ?3 OR m.to_warehouse_id = ?3) AND (?4 IS NULL OR m.type = ?4) AND (?5 IS NULL OR m.ref_id = ?5)
     ORDER BY m.at DESC, m.no DESC LIMIT ${limit}`).bind(me.company_id, g('card_id'), g('warehouse_id'), g('type'), g('ref_id')).all();
  return { moves: rows.results, types: MOVE_TYPES };
}
async function moveCreate(req, env, me) {
  const b = await body(req), type = String(b.type ?? '');
  if (!MOVE_TYPES.includes(type)) fail(400, 'Hareket türü geçersiz.');
  const card = await ownRow(env, me, 'stock_cards', b.card_id, 'Stok kartı seçilmeli.');
  const wh = b.warehouse_id ? await ownRow(env, me, 'warehouses', b.warehouse_id, 'Depo bulunamadı.') : await defaultWarehouse(env, me);
  const loc = await ownLocation(env, me, b.location_id, wh.id), q = num(b.qty), note = str(b.note, 400), price = num(b.unit_price);
  if (q === null || (type === 'sayim' ? q < 0 : q <= 0)) fail(400, 'Miktar geçersiz.');
  const have = await levelQty(env, card.id, wh.id, loc), no = await nextMoveNo(env, me), stmts = [];
  const short = () => fail(409, `Yetersiz stok: ${card.code} · bu rafta ${r3(have)} ${card.unit} var.`);
  if (type === 'giris') {
    stmts.push(levelStmt(env, me, card.id, wh.id, loc, q), moveStmt(env, me, { no, type, card_id: card.id, qty: q, warehouse_id: wh.id, location_id: loc, unit_price: price, note }));
    if (price !== null && price >= 0) stmts.push(env.DB.prepare(`UPDATE stock_cards SET buy_price = ? WHERE id = ?`).bind(price, card.id));
  } else if (type === 'cikis') {
    if (have + 1e-6 < q) short();
    stmts.push(levelStmt(env, me, card.id, wh.id, loc, -q), moveStmt(env, me, { no, type, card_id: card.id, qty: q, warehouse_id: wh.id, location_id: loc, note, ref_type: b.ref_type === 'job' ? 'job' : null, ref_id: b.ref_type === 'job' ? str(b.ref_id, 60) : null }));
  } else if (type === 'transfer') {
    const to = b.to_warehouse_id ? await ownRow(env, me, 'warehouses', b.to_warehouse_id, 'Hedef depo bulunamadı.') : wh, toLoc = await ownLocation(env, me, b.to_location_id, to.id);
    if (to.id === wh.id && toLoc === loc) fail(400, 'Kaynak ve hedef raf aynı.');
    if (have + 1e-6 < q) short();
    stmts.push(levelStmt(env, me, card.id, wh.id, loc, -q), levelStmt(env, me, card.id, to.id, toLoc, q),
      moveStmt(env, me, { no, type, card_id: card.id, qty: q, warehouse_id: wh.id, location_id: loc, to_warehouse_id: to.id, to_location_id: toLoc, note }));
  } else {
    const delta = r3(q - have);
    if (!delta) return { ok: true, same: true };
    stmts.push(levelStmt(env, me, card.id, wh.id, loc, delta), moveStmt(env, me, { no, type, card_id: card.id, qty: delta, warehouse_id: wh.id, location_id: loc, note: note || `Sayım: ${r3(have)} → ${r3(q)}` }));
  }
  await env.DB.batch(stmts);
  return { ok: true, no };
}

/* ───────── satın alma ───────── */
const PURCHASE_SELECT = `SELECT p.*, s.name AS supplier_name, w.name AS warehouse_name,
    (SELECT COUNT(*) FROM purchase_lines l WHERE l.purchase_id = p.id) AS line_count,
    COALESCE((SELECT SUM(l.qty * COALESCE(l.unit_price, 0)) FROM purchase_lines l WHERE l.purchase_id = p.id), 0) AS total,
    COALESCE((SELECT SUM(l.qty) FROM purchase_lines l WHERE l.purchase_id = p.id), 0) AS qty_total, COALESCE((SELECT SUM(l.received) FROM purchase_lines l WHERE l.purchase_id = p.id), 0) AS qty_received
  FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN warehouses w ON w.id = p.warehouse_id`;
const PLINE_SELECT = `SELECT l.*, c.code, c.name, c.unit, j.no AS job_no, j.name AS job_name FROM purchase_lines l JOIN stock_cards c ON c.id = l.card_id LEFT JOIN jobs j ON j.id = l.job_id`;
async function purchasesList(env, me) { return { purchases: (await env.DB.prepare(`${PURCHASE_SELECT} WHERE p.company_id = ? ORDER BY p.no DESC LIMIT 2000`).bind(me.company_id).all()).results, statuses: PURCHASE_STATUSES }; }
async function purchaseGet(env, me, id) {
  const purchase = await env.DB.prepare(`${PURCHASE_SELECT} WHERE p.id = ? AND p.company_id = ?`).bind(id, me.company_id).first();
  if (!purchase) fail(404, 'Satın alma siparişi bulunamadı.');
  return { purchase, lines: (await env.DB.prepare(`${PLINE_SELECT} WHERE l.purchase_id = ? ORDER BY l.ord`).bind(id).all()).results };
}
async function purchaseHead(b, env, me) {
  const set = {};
  if ('supplier_id' in b) set.supplier_id = b.supplier_id ? (await ownRow(env, me, 'suppliers', b.supplier_id, 'Tedarikçi bulunamadı.')).id : null;
  if ('warehouse_id' in b) set.warehouse_id = b.warehouse_id ? (await ownRow(env, me, 'warehouses', b.warehouse_id, 'Depo bulunamadı.')).id : null;
  for (const k of ['order_date', 'due_date']) if (k in b) set[k] = str(b[k], 10);
  if ('currency' in b) set.currency = str(b.currency, 8);
  if ('notes' in b) set.notes = str(b.notes, 2000);
  return set;
}
async function purchaseLineStmts(env, me, purchaseId, lines) {
  if (!Array.isArray(lines) || !lines.length) fail(400, 'Siparişe en az bir satır ekleyin.');
  if (lines.length > 300) fail(400, 'Bir siparişte en fazla 300 satır olabilir.');
  const stmts = []; let ord = 0;
  for (const l of lines) {
    const card = await ownRow(env, me, 'stock_cards', l && l.card_id, 'Satırdaki stok kartı bulunamadı.'), q = num(l.qty);
    if (q === null || q <= 0) fail(400, `“${card.code}” için miktar geçersiz.`);
    const jobId = l.job_id ? (await ownRow(env, me, 'jobs', l.job_id, 'Satırdaki iş bulunamadı.')).id : null;
    stmts.push(env.DB.prepare(`INSERT INTO purchase_lines (id, company_id, purchase_id, card_id, qty, received, unit_price, job_id, note, ord) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`)
      .bind(uid(), me.company_id, purchaseId, card.id, q, num(l.unit_price) ?? card.buy_price ?? null, jobId, str(l.note, 300), ord++));
  }
  return stmts;
}
async function purchaseCreate(req, env, me, preset) {
  const b = preset ?? await body(req), set = await purchaseHead(b, env, me), id = uid(), t = now();
  const lineStmts = await purchaseLineStmts(env, me, id, b.lines);
  const r = await env.DB.prepare(`SELECT COALESCE(MAX(no), 0) + 1 AS no FROM purchases WHERE company_id = ?`).bind(me.company_id).first();
  const status = b.status === 'siparis' ? 'siparis' : 'taslak';
  await runBatches(env, [env.DB.prepare(`INSERT INTO purchases (id, company_id, no, supplier_id, status, order_date, due_date, warehouse_id, currency, notes, created_at, updated_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, me.company_id, r.no, set.supplier_id ?? null, status, set.order_date ?? today(), set.due_date ?? null, set.warehouse_id ?? null, set.currency ?? null, set.notes ?? null, t, t, me.user_id), ...lineStmts]);
  return { id, no: r.no };
}
async function purchasePatch(req, env, me, id) {
  const b = await body(req), po = await ownRow(env, me, 'purchases', id, 'Satın alma siparişi bulunamadı.'), set = await purchaseHead(b, env, me), stmts = [];
  const got = (await env.DB.prepare(`SELECT COALESCE(SUM(received), 0) AS n FROM purchase_lines WHERE purchase_id = ?`).bind(id).first()).n;
  if ('status' in b) {
    if (!PURCHASE_STATUSES.includes(b.status)) fail(400, 'Durum geçersiz.');
    if (b.status === 'iptal' && got > 0) fail(409, 'Teslim alınmış satırı olan sipariş iptal edilemez.');
    if (['kismi', 'teslim'].includes(b.status) && b.status !== po.status) fail(400, 'Teslim durumu, sipariş teslim alınınca kendiliğinden değişir.');
    set.status = b.status;
  }
  if (Array.isArray(b.lines)) {
    if (got > 0) fail(409, 'Teslim alınmış satırı olan siparişin satırları değiştirilemez.');
    stmts.push(env.DB.prepare(`DELETE FROM purchase_lines WHERE purchase_id = ?`).bind(id), ...(await purchaseLineStmts(env, me, id, b.lines)));
  }
  const keys = Object.keys(set);
  if (keys.length) stmts.unshift(env.DB.prepare(`UPDATE purchases SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...keys.map(k => set[k]), now(), id));
  await runBatches(env, stmts);
  return { ok: true };
}
async function purchaseDelete(env, me, id) {
  await ownRow(env, me, 'purchases', id, 'Satın alma siparişi bulunamadı.');
  if ((await env.DB.prepare(`SELECT COALESCE(SUM(received), 0) AS n FROM purchase_lines WHERE purchase_id = ?`).bind(id).first()).n > 0) fail(409, 'Teslim alınmış satırı olan sipariş silinemez.');
  await env.DB.batch([env.DB.prepare(`DELETE FROM purchase_lines WHERE purchase_id = ?`).bind(id), env.DB.prepare(`DELETE FROM purchases WHERE id = ?`).bind(id)]);
  return { ok: true };
}
/** MAL KABUL: { warehouse_id?, location_id?, lines?: [{ line_id, qty, location_id? }] } — satır verilmezse kalanların tamamı. Stok girişi + alış fiyatı güncellenir. */
async function purchaseReceive(req, env, me, id) {
  const b = await body(req), po = await ownRow(env, me, 'purchases', id, 'Satın alma siparişi bulunamadı.');
  if (['iptal', 'teslim'].includes(po.status)) fail(409, po.status === 'iptal' ? 'İptal edilmiş sipariş teslim alınamaz.' : 'Bu sipariş tamamen teslim alınmış.');
  const wh = b.warehouse_id ? await ownRow(env, me, 'warehouses', b.warehouse_id, 'Depo bulunamadı.') : po.warehouse_id ? await ownRow(env, me, 'warehouses', po.warehouse_id, 'Depo bulunamadı.') : await defaultWarehouse(env, me);
  const lines = (await env.DB.prepare(`SELECT l.*, c.code, c.location_id AS card_location FROM purchase_lines l JOIN stock_cards c ON c.id = l.card_id WHERE l.purchase_id = ?`).bind(id).all()).results;
  const ask = Array.isArray(b.lines) ? new Map(b.lines.map(x => [String(x.line_id), x])) : null, stmts = [], t = now();
  let no = await nextMoveNo(env, me), n = 0, open = 0;
  for (const l of lines) {
    const rest = r3(l.qty - l.received), a = ask ? ask.get(l.id) : { qty: rest };
    const q = a ? num(a.qty) ?? 0 : 0;
    if (q < 0) fail(400, `“${l.code}” için miktar geçersiz.`);
    if (q > 0) {
      // Adres: satırda verilen → istekte verilen → kartın varsayılan rafı (bu depodaysa) → adressiz.
      let loc = '';
      for (const cand of [a.location_id, b.location_id, l.card_location]) { if (!cand) continue; const o = await env.DB.prepare(`SELECT id FROM locations WHERE id = ? AND warehouse_id = ? AND company_id = ?`).bind(cand, wh.id, me.company_id).first(); if (o) { loc = o.id; break; } }
      stmts.push(levelStmt(env, me, l.card_id, wh.id, loc, q),
        moveStmt(env, me, { no: no++, at: t, type: 'giris', card_id: l.card_id, qty: q, warehouse_id: wh.id, location_id: loc, unit_price: l.unit_price, ref_type: 'purchase', ref_id: id, note: `Satın alma #${po.no}` }),
        env.DB.prepare(`UPDATE purchase_lines SET received = ROUND(received + ?, 4) WHERE id = ?`).bind(q, l.id));
      if (l.unit_price !== null && l.unit_price >= 0) stmts.push(env.DB.prepare(`UPDATE stock_cards SET buy_price = ? WHERE id = ?`).bind(l.unit_price, l.card_id));
      n++;
    }
    if (rest - q > 1e-6) open++;
  }
  if (!n) fail(400, 'Teslim alınacak miktar girilmedi.');
  stmts.push(env.DB.prepare(`UPDATE purchases SET status = ?, warehouse_id = COALESCE(warehouse_id, ?), updated_at = ? WHERE id = ?`).bind(open ? 'kismi' : 'teslim', wh.id, t, id));
  await runBatches(env, stmts, 60);
  return { ok: true, received: n, status: open ? 'kismi' : 'teslim' };
}

/* ───────── iş ihtiyaçları ve eksik malzemeler ───────── */
/** Çizim işin BİR tanesini anlatır: miktar "adet / takım" ise ihtiyaç miktarla çarpılır; m², mtül, modül gibi birimlerde çizim işin tamamıdır. */
const jobMult = j => (['adet', 'takım', 'takim'].includes(trLower(j.unit || '')) ? Math.max(1, Number(j.quantity) || 1) : 1);
async function linkIndex(env, me) {
  const m = new Map();
  for (const k of (await env.DB.prepare(`SELECT kind, ref_id, mode, variant, card_id, qty FROM stock_links WHERE company_id = ? ORDER BY ord`).bind(me.company_id).all()).results) {
    const key = `${k.kind}|${k.ref_id}`; if (!m.has(key)) m.set(key, []); m.get(key).push(k);
  }
  return m;
}
async function cardIndex(env, me) { return new Map((await env.DB.prepare(`${CARD_SELECT} WHERE c.company_id = ?`).bind(me.company_id).all()).results.map(c => [c.id, c])); }
/** HAM ihtiyaç satırları (bir işin) → stok kartı başına miktar + bağlanamayanlar. `mult` = işin çarpanı. */
function expandNeeds(rows, mult, links, cards) {
  const byCard = new Map(), unlinked = [];
  const add = (cardId, q, from) => { const x = byCard.get(cardId) ?? { qty: 0, from: [] }; x.qty = r3(x.qty + q); if (from && !x.from.includes(from) && x.from.length < 6) x.from.push(from); byCard.set(cardId, x); };
  const miss = (r, why) => unlinked.push({ kind: r.kind, ref_id: r.ref_id, ref_name: r.ref_name, variant: r.variant, qty: r3(r.qty * mult), unit: r.unit, why });
  for (const r of rows) {
    if (r.card_id) { if (cards.has(r.card_id)) add(r.card_id, r.qty * mult, r.note || 'Elle eklendi'); continue; }
    const ls = (links.get(`${r.kind}|${r.ref_id}`) ?? []).filter(l => cards.has(l.card_id));
    if (r.kind === 'item') {
      // Askı borusu / LED iki satır yazar: adet ('') ve toplam boy ('m'). Metre başına bağlanan kart boyu, öteki adedi okur; bağlı değilse yalnız boy satırı görünür.
      const metre = r.variant === 'm', pair = !metre && rows.some(x => x.kind === 'item' && x.ref_id === r.ref_id && x.variant === 'm'), fit = ls.filter(l => (l.variant === 'm') === metre);
      if (!ls.length) { if (!pair) miss(r, 'Stok kartına bağlı değil'); }
      else if (!fit.length) { if (!metre && !pair) miss(r, 'Boyu bilinmiyor: çizimi yeniden kaydedin'); }
      else for (const l of fit) add(l.card_id, r.qty * mult * l.qty, r.ref_name);
      continue;
    }
    if (!ls.length) { miss(r, 'Stok kartına bağlı değil'); continue; }
    if (r.kind === 'material') {
      // Plaka kartları SEÇENEKTİR: panelin kalınlığındaki kart; yoksa kalınlığı yazılmamış ilk kart.
      const t = Number(r.variant), cs = ls.map(l => cards.get(l.card_id));
      const c = cs.find(x => x.sheet_t !== null && t > 0 && Math.abs(x.sheet_t - t) <= 0.6) ?? cs.find(x => x.sheet_t === null);
      if (!c) { miss(r, `${r.variant} mm kalınlıkta plaka kartı bağlı değil`); continue; }
      const area = r.qty * mult, sheet = (c.sheet_w ?? 0) * (c.sheet_l ?? 0) / 1e6;
      add(c.id, sheet > 0 ? Math.ceil(area * SHEET_WASTE / sheet - 1e-9) : area, r.ref_name);
      continue;
    }
    const fit = ls.filter(l => l.variant === '' || l.variant === (r.variant ?? ''));
    if (!fit.length) { miss(r, `${r.variant} ölçüsü için kod bağlı değil`); continue; }
    for (const l of fit) add(l.card_id, r.qty * mult * l.qty, r.ref_name);
  }
  return { byCard, unlinked };
}
async function jobNeedsGet(env, me, jobId) {
  const job = await ownRow(env, me, 'jobs', jobId, 'İş bulunamadı.');
  const [rows, links, cards, issued] = await Promise.all([
    env.DB.prepare(`SELECT * FROM job_needs WHERE job_id = ? AND company_id = ? ORDER BY source, ord`).bind(jobId, me.company_id).all(), linkIndex(env, me), cardIndex(env, me),
    env.DB.prepare(`SELECT card_id, SUM(qty) AS q FROM stock_moves WHERE company_id = ? AND ref_type = 'job' AND ref_id = ? AND type = 'cikis' GROUP BY card_id`).bind(me.company_id, jobId).all(),
  ]);
  const mult = jobMult(job), ex = expandNeeds(rows.results, mult, links, cards), out = new Map(issued.results.map(r => [r.card_id, r.q]));
  const lines = [...ex.byCard].map(([id, x]) => { const c = cards.get(id); return { card_id: id, code: c.code, name: c.name, unit: c.unit, kind: c.kind, qty: x.qty, issued: r3(out.get(id) ?? 0), on_hand: c.on_hand, incoming: c.incoming,
    buy_price: c.buy_price, currency: c.currency, cost: c.buy_price === null ? null : r3(c.buy_price * x.qty), from: x.from }; }).sort((a, b) => (a.code < b.code ? -1 : 1));
  const cost = {}; for (const l of lines) if (l.cost !== null) { const k = l.currency || '—'; cost[k] = r3((cost[k] ?? 0) + l.cost); }
  return { job: { id: job.id, no: job.no, name: job.name, quantity: job.quantity, unit: job.unit, status: job.status }, mult, lines, unlinked: ex.unlinked, cost,
    manual: rows.results.filter(r => r.source === 'manual').map(r => ({ id: r.id, card_id: r.card_id, qty: r.qty, note: r.note })), cad_rows: rows.results.filter(r => r.source === 'cad').length, sheet_waste: SHEET_WASTE };
}
/** Çizim kaydedilince: işin ham kullanımı (çizim programı sayar). Elle eklenen satırlara dokunulmaz. */
async function jobNeedsPut(req, env, me, jobId) {
  const b = await body(req); await ownRow(env, me, 'jobs', jobId, 'İş bulunamadı.');
  const rows = Array.isArray(b.rows) ? b.rows.slice(0, 3000) : [], stmts = [env.DB.prepare(`DELETE FROM job_needs WHERE job_id = ? AND company_id = ? AND source = 'cad'`).bind(jobId, me.company_id)];
  let ord = 0;
  for (const r of rows) {
    const kind = String(r?.kind ?? ''), ref = str(r?.ref_id, 160), q = num(r?.qty);
    if (!LINK_KINDS.includes(kind) || !ref || q === null || q <= 0) continue;
    stmts.push(env.DB.prepare(`INSERT INTO job_needs (id, company_id, job_id, source, kind, ref_id, ref_name, variant, qty, unit, ord) VALUES (?, ?, ?, 'cad', ?, ?, ?, ?, ?, ?, ?)`)
      .bind(uid(), me.company_id, jobId, kind, ref, str(r.ref_name, 200), str(r.variant, 24) ?? '', r3(q), str(r.unit, 20), ord++));
  }
  await runBatches(env, stmts);
  return { ok: true, rows: ord };
}
async function jobNeedAdd(req, env, me, jobId) {
  const b = await body(req); await ownRow(env, me, 'jobs', jobId, 'İş bulunamadı.');
  const card = await ownRow(env, me, 'stock_cards', b.card_id, 'Stok kartı seçilmeli.'), q = num(b.qty);
  if (q === null || q <= 0) fail(400, 'Miktar geçersiz.');
  const id = uid();
  await env.DB.prepare(`INSERT INTO job_needs (id, company_id, job_id, source, card_id, qty, unit, note, ord) VALUES (?, ?, ?, 'manual', ?, ?, ?, ?, 0)`).bind(id, me.company_id, jobId, card.id, q, card.unit, str(b.note, 300)).run();
  return { id };
}
async function jobNeedDelete(env, me, jobId, id) {
  await env.DB.prepare(`DELETE FROM job_needs WHERE id = ? AND job_id = ? AND company_id = ? AND source = 'manual'`).bind(id, jobId, me.company_id).run();
  return { ok: true };
}
/** ÜRETİME ÇIKIŞ: işin kalan ihtiyacı depodan düşülür (dolu adreslerden sırayla). Yetmeyen kalemler `short` listesinde döner. */
async function jobIssue(req, env, me, jobId) {
  const b = await body(req), need = await jobNeedsGet(env, me, jobId);
  const wh = b.warehouse_id ? await ownRow(env, me, 'warehouses', b.warehouse_id, 'Depo bulunamadı.') : await defaultWarehouse(env, me);
  const only = Array.isArray(b.card_ids) ? new Set(b.card_ids.map(String)) : null, stmts = [], short = [];
  let no = await nextMoveNo(env, me), done = 0;
  for (const l of need.lines) {
    if (only && !only.has(l.card_id)) continue;
    let rest = r3(l.qty - l.issued); if (rest <= 0) continue;
    const levels = (await env.DB.prepare(`SELECT location_id, qty FROM stock_levels WHERE card_id = ? AND warehouse_id = ? AND qty > 0 ORDER BY qty DESC`).bind(l.card_id, wh.id).all()).results;
    let took = 0;
    for (const lv of levels) {
      if (rest <= 1e-6) break;
      const q = r3(Math.min(rest, lv.qty));
      stmts.push(levelStmt(env, me, l.card_id, wh.id, lv.location_id, -q), moveStmt(env, me, { no: no++, type: 'cikis', card_id: l.card_id, qty: q, warehouse_id: wh.id, location_id: lv.location_id, ref_type: 'job', ref_id: jobId, note: `İş #${need.job.no} · ${need.job.name}`.slice(0, 300) }));
      rest = r3(rest - q); took = r3(took + q);
    }
    if (took > 0) done++;
    if (rest > 1e-6) short.push({ card_id: l.card_id, code: l.code, name: l.name, unit: l.unit, missing: rest });
  }
  await runBatches(env, stmts, 60);
  return { ok: true, issued: done, short, warehouse: wh.name };
}
/** EKSİK MALZEMELER: ?statuses=siparis_onay,uretim → kart başına ihtiyaç (kalan) · eldeki · yoldaki · eksik · öneri; + en az stoğun altındaki kartlar. */
async function shortagePlan(url, env, me) {
  const asked = (url.searchParams.get('statuses') || '').split(',').filter(s => JOB_STATUSES.includes(s)), statuses = asked.length ? asked : SHORTAGE_STATUSES;
  const jobs = (await env.DB.prepare(`${JOB_SELECT} WHERE j.company_id = ? AND j.status IN (${inList(statuses.length)}) ORDER BY j.due_date IS NULL, j.due_date, j.no`).bind(me.company_id, ...statuses).all()).results;
  const [links, cards] = await Promise.all([linkIndex(env, me), cardIndex(env, me)]);
  const needs = new Map(), issued = new Map();
  for (let i = 0; i < jobs.length; i += 80) {
    const ids = jobs.slice(i, i + 80).map(j => j.id);
    for (const r of (await env.DB.prepare(`SELECT * FROM job_needs WHERE company_id = ? AND job_id IN (${inList(ids.length)}) ORDER BY ord`).bind(me.company_id, ...ids).all()).results) { if (!needs.has(r.job_id)) needs.set(r.job_id, []); needs.get(r.job_id).push(r); }
    for (const r of (await env.DB.prepare(`SELECT ref_id, card_id, SUM(qty) AS q FROM stock_moves WHERE company_id = ? AND ref_type = 'job' AND type = 'cikis' AND ref_id IN (${inList(ids.length)}) GROUP BY ref_id, card_id`).bind(me.company_id, ...ids).all()).results) issued.set(`${r.ref_id}|${r.card_id}`, r.q);
  }
  const demand = new Map(), unlinked = [], jobRows = [];
  for (const j of jobs) {
    const rows = needs.get(j.id) ?? [], ex = expandNeeds(rows, jobMult(j), links, cards);
    jobRows.push({ id: j.id, no: j.no, name: j.name, customer_name: j.customer_name, status: j.status, due_date: j.due_date, quantity: j.quantity, unit: j.unit, has_needs: rows.length > 0, unlinked: ex.unlinked.length });
    for (const u of ex.unlinked) unlinked.push({ ...u, job_id: j.id, job_no: j.no, job_name: j.name });
    for (const [cardId, x] of ex.byCard) {
      const rest = r3(x.qty - (issued.get(`${j.id}|${cardId}`) ?? 0)); if (rest <= 0) continue;
      const d = demand.get(cardId) ?? { qty: 0, jobs: [] }; d.qty = r3(d.qty + rest); d.jobs.push({ id: j.id, no: j.no, name: j.name, qty: rest, due_date: j.due_date }); demand.set(cardId, d);
    }
  }
  const rows = [];
  for (const c of cards.values()) {
    if (!c.active) continue;
    const d = demand.get(c.id), need = d ? d.qty : 0;
    if (!need && !(c.min_qty > 0 && c.on_hand + c.incoming < c.min_qty)) continue;
    let shortage = Math.max(0, r3(need + c.min_qty - c.on_hand - c.incoming)), suggest = shortage > 0 ? Math.max(shortage, c.reorder_qty || 0) : 0;
    if (wholeUnit(c.unit)) { shortage = Math.ceil(shortage - 1e-9); suggest = Math.ceil(suggest - 1e-9); }
    rows.push({ card_id: c.id, code: c.code, name: c.name, unit: c.unit, kind: c.kind, supplier_id: c.supplier_id, supplier_name: c.supplier_name, buy_price: c.buy_price, currency: c.currency, lead_days: c.lead_days,
      demand: need, on_hand: c.on_hand, incoming: c.incoming, min_qty: c.min_qty, shortage, suggest, jobs: d ? d.jobs : [] });
  }
  rows.sort((a, b) => (b.shortage > 0) - (a.shortage > 0) || (a.code < b.code ? -1 : 1));
  return { statuses, all_statuses: JOB_STATUSES, jobs: jobRows, rows, unlinked };
}
/** Seçilen eksikler için satın alma TASLAKLARI — tedarikçi başına bir sipariş. { lines: [{ card_id, qty }], warehouse_id? } */
async function shortageOrder(req, env, me) {
  const b = await body(req), lines = Array.isArray(b.lines) ? b.lines : [];
  if (!lines.length) fail(400, 'Sipariş verilecek kalem seçilmedi.');
  const wh = b.warehouse_id ? (await ownRow(env, me, 'warehouses', b.warehouse_id, 'Depo bulunamadı.')).id : (await defaultWarehouse(env, me)).id, groups = new Map();
  for (const l of lines) {
    const card = await ownRow(env, me, 'stock_cards', l && l.card_id, 'Stok kartı bulunamadı.'), q = num(l.qty);
    if (q === null || q <= 0) continue;
    const k = card.supplier_id || ''; if (!groups.has(k)) groups.set(k, { lead: 0, lines: [] });
    const g = groups.get(k); g.lead = Math.max(g.lead, card.lead_days || 0); g.lines.push({ card_id: card.id, qty: q, unit_price: card.buy_price });
  }
  const made = [];
  for (const [supplierId, g] of groups) {
    const sup = supplierId ? await env.DB.prepare(`SELECT name, lead_days, currency FROM suppliers WHERE id = ?`).bind(supplierId).first() : null, lead = g.lead || sup?.lead_days || 0;
    const r = await purchaseCreate(null, env, me, { supplier_id: supplierId || null, warehouse_id: wh, currency: sup?.currency ?? null, order_date: today(),
      due_date: lead ? new Date(Date.now() + lead * 864e5).toISOString().slice(0, 10) : null, notes: 'Eksik Malzemeler’den oluşturuldu', lines: g.lines });
    made.push({ ...r, supplier_name: sup?.name ?? null, lines: g.lines.length });
  }
  if (!made.length) fail(400, 'Sipariş verilecek miktar girilmedi.');
  return { purchases: made };
}

/* ───────── görüşmeler ve takip ───────── */
const ACTIVITY_SELECT = `SELECT a.*, c.name AS customer_name, j.no AS job_no, j.name AS job_name FROM activities a LEFT JOIN customers c ON c.id = a.customer_id LEFT JOIN jobs j ON j.id = a.job_id`;
async function activitiesList(url, env, me) {
  const g = k => url.searchParams.get(k) || null;
  const rows = await env.DB.prepare(
    `${ACTIVITY_SELECT} WHERE a.company_id = ?1 AND (?2 IS NULL OR a.customer_id = ?2) AND (?3 IS NULL OR a.job_id = ?3) AND (?4 IS NULL OR a.done_at IS NULL)
     ORDER BY a.done_at IS NOT NULL, a.due_at IS NULL, a.due_at, a.created_at DESC LIMIT 1500`).bind(me.company_id, g('customer_id'), g('job_id'), g('open')).all();
  return { activities: rows.results, types: ACTIVITY_TYPES, today: today() };
}
async function activityFields(b, env, me) {
  const set = {};
  if ('type' in b) set.type = ACTIVITY_TYPES.includes(b.type) ? b.type : 'not';
  if ('subject' in b) { set.subject = str(b.subject, 200); if (!set.subject) fail(400, 'Konu zorunlu.'); }
  if ('note' in b) set.note = str(b.note, 4000);
  if ('due_at' in b) set.due_at = str(b.due_at, 10);
  if ('customer_id' in b) set.customer_id = b.customer_id ? (await ownRow(env, me, 'customers', b.customer_id, 'Müşteri bulunamadı.')).id : null;
  if ('job_id' in b) { const j = b.job_id ? await ownRow(env, me, 'jobs', b.job_id, 'İş bulunamadı.') : null; set.job_id = j ? j.id : null; if (j && !('customer_id' in set)) set.customer_id = j.customer_id; }
  if ('done' in b) set.done_at = b.done ? now() : null;
  return set;
}
async function activityCreate(req, env, me) {
  const b = await body(req), set = await activityFields(b, env, me);
  if (!set.subject) fail(400, 'Konu zorunlu.');
  const id = uid(), cols = ['id', 'company_id', 'user_id', 'user_name', 'created_at', ...Object.keys(set)];
  await env.DB.prepare(`INSERT INTO activities (${cols.join(', ')}) VALUES (${inList(cols.length)})`).bind(id, me.company_id, me.user_id, me.display_name || me.username, now(), ...Object.values(set)).run();
  return { id };
}
async function activityPatch(req, env, me, id) {
  const b = await body(req); await ownRow(env, me, 'activities', id, 'Kayıt bulunamadı.');
  const set = await activityFields(b, env, me), keys = Object.keys(set);
  if (keys.length) await env.DB.prepare(`UPDATE activities SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...keys.map(k => set[k]), id).run();
  return { ok: true };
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

  // Stok · depo · satın alma · eksik malzeme · müşteri takibi
  if (at('suppliers') && m === 'GET') return suppliersList(env, me);
  if (at('suppliers') && m === 'POST') return supplierCreate(req, env, me);
  if (at('suppliers', '*') && m === 'PATCH') return rowPatch(req, env, me, 'suppliers', seg[1], SUPPLIER_FIELDS, supplierCheck, b => ('lead_days' in b ? { lead_days: num(b.lead_days) } : {}));
  if (at('suppliers', '*') && m === 'DELETE') return supplierDelete(env, me, seg[1]);
  if (at('stock', 'cards') && m === 'GET') return cardsList(env, me);
  if (at('stock', 'cards') && m === 'POST') return cardCreate(req, env, me);
  if (at('stock', 'cards', '*') && m === 'GET') return cardGet(env, me, seg[2]);
  if (at('stock', 'cards', '*') && m === 'PATCH') return cardPatch(req, env, me, seg[2]);
  if (at('stock', 'cards', '*') && m === 'DELETE') return cardDelete(env, me, seg[2]);
  if (at('stock', 'links') && m === 'GET') return linksList(url, env, me);
  if (at('stock', 'links') && m === 'PUT') return linkPut(req, env, me);
  if (at('stock', 'library') && m === 'POST') return libraryCards(req, env, me);
  if (at('stock', 'library') && m === 'DELETE') return libraryDrop(url, env, me);
  if (at('stock', 'levels') && m === 'GET') return levelsList(url, env, me);
  if (at('stock', 'moves') && m === 'GET') return movesList(url, env, me);
  if (at('stock', 'moves') && m === 'POST') return moveCreate(req, env, me);
  if (at('warehouses') && m === 'GET') return warehousesList(env, me);
  if (at('warehouses') && m === 'POST') return warehouseCreate(req, env, me);
  if (at('warehouses', '*') && m === 'PATCH') return warehousePatch(req, env, me, seg[1]);
  if (at('warehouses', '*') && m === 'DELETE') return warehouseDelete(env, me, seg[1]);
  if (at('warehouses', '*', 'locations') && m === 'GET') return locationsList(env, me, seg[1]);
  if (at('warehouses', '*', 'locations') && m === 'POST') return locationCreate(req, env, me, seg[1]);
  if (at('locations', '*') && m === 'PATCH') return locationPatch(req, env, me, seg[1]);
  if (at('locations', '*') && m === 'DELETE') return locationDelete(env, me, seg[1]);
  if (at('purchases') && m === 'GET') return purchasesList(env, me);
  if (at('purchases') && m === 'POST') return purchaseCreate(req, env, me);
  if (at('purchases', '*') && m === 'GET') return purchaseGet(env, me, seg[1]);
  if (at('purchases', '*') && m === 'PATCH') return purchasePatch(req, env, me, seg[1]);
  if (at('purchases', '*') && m === 'DELETE') return purchaseDelete(env, me, seg[1]);
  if (at('purchases', '*', 'receive') && m === 'POST') return purchaseReceive(req, env, me, seg[1]);
  if (at('jobs', '*', 'needs') && m === 'GET') return jobNeedsGet(env, me, seg[1]);
  if (at('jobs', '*', 'needs') && m === 'PUT') return jobNeedsPut(req, env, me, seg[1]);
  if (at('jobs', '*', 'needs') && m === 'POST') return jobNeedAdd(req, env, me, seg[1]);
  if (at('jobs', '*', 'needs', '*') && m === 'DELETE') return jobNeedDelete(env, me, seg[1], seg[3]);
  if (at('jobs', '*', 'issue') && m === 'POST') return jobIssue(req, env, me, seg[1]);
  if (at('shortages') && m === 'GET') return shortagePlan(url, env, me);
  if (at('shortages', 'order') && m === 'POST') return shortageOrder(req, env, me);
  if (at('activities') && m === 'GET') return activitiesList(url, env, me);
  if (at('activities') && m === 'POST') return activityCreate(req, env, me);
  if (at('activities', '*') && m === 'PATCH') return activityPatch(req, env, me, seg[1]);
  if (at('activities', '*') && m === 'DELETE') { await env.DB.prepare(`DELETE FROM activities WHERE id = ? AND company_id = ?`).bind(seg[1], me.company_id).run(); return { ok: true }; }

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
