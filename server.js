const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const GH_TOKEN = process.env['FFX-G'] || process.env.FFX_G || '';
const GH_REPO = (process.env['FFX-REPO'] || process.env.FFX_REPO || process.env.RENDER_GIT_REPO_SLUG || '').trim();
const GH_BRANCH = (process.env['FFX-BRANCH'] || process.env.FFX_BRANCH || 'ffx-data').trim();
const GH_API = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '');
const GH_DIR = 'ffx-data';
const USE_GH = !!GH_TOKEN;

const PORT = process.env.PORT || 3000;
const ROOT_DIR = __dirname;

const ADMIN_PASSWORD = process.env['FFX-PASS'] || process.env.FFX_PASS || '';
// Google login (Google Identity Services): Client ID public, secret লাগে না।
// Render Environment এ GOOGLE_CLIENT_ID বসান। SESSION_SECRET দিলে user data
// GitHub storage এ encrypted sync হয় (লম্বা random মান নিজে বসান, চ্যাটে পাঠাবেন না)।
const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || process.env.FFX_GOOGLE_CLIENT_ID || process.env['FFX-GOOGLE-CLIENT-ID'] || '').trim();
const SESSION_SECRET = process.env.SESSION_SECRET || process.env.FFX_SESSION_SECRET || ADMIN_PASSWORD || '';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const USER_SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
 '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon'
};

const BLOCKED_NAMES = new Set(['server.js', 'package.json', 'package-lock.json', 'admin.html']);

const DEFAULT_PACKAGES = [
  { label: '200 FF LIKE- প্রতিদিন ১ আইডিতে ১বার', name: '200 FF LIKE', price: 30 },
  { label: '3000 FF LIKE- 15 দিন এ পাবেন', name: '3000 FF LIKE', price: 450 },
  { label: '6000 FF LIKE- 30 দিন এ পাবেন', name: '6000 FF LIKE', price: 900 },
  { label: '12000 FF LIKE- 60 দিন এ পাবেন', name: '12000 FF LIKE', price: 1800 }
];

const DEFAULT_BANNERS = ['default:Banner 1.jpg', 'default:Banner 2.jpg', 'default:Banner 3.jpg'];
const DEFAULT_QUICK = [
  { label: 'Telegram', url: '' },
  { label: 'Join Group', url: '' },
  { label: 'YouTube', url: '' }
];
const MAX_BANNERS = 10;

const PRODUCTS = [
  { key: 'ff',  view: 'ffView',  hash: 'ff-likes',         grid: 'pkGrid',    img: 'ffBanner' },
  { key: 'uid', view: 'uidView', hash: 'uid-topup',        grid: 'uidPkGrid', img: 'uid' },
  { key: 'wm',  view: 'wmView',  hash: 'weekly-monthly',   grid: 'wmPkGrid',  img: 'wm' },
  { key: 'wl',  view: 'wlView',  hash: 'weekly-lite',      grid: 'wlPkGrid',  img: 'wl' },
  { key: 'lu',  view: 'luView',  hash: 'level-up-pass',    grid: 'luPkGrid',  img: 'lu' },
  { key: 'in',  view: 'inView',  hash: 'indonesia-server', grid: 'inPkGrid',  img: 'in' },
  { key: 'uc',  view: 'ucView',  hash: 'uid-checker',      grid: null,        img: 'uc' }
];

const IMAGES = {
  logo:     { file: 'Main logo.jpg',          prefix: 'logo' },
  ffBanner: { file: 'FF LIKES.jpg',           prefix: 'ff-banner' },
  uid:      { file: 'UID TOPUP (BD).jpg',     prefix: 'img-uid' },
  wm:       { file: 'WEEKLYMONTHLY.jpg',      prefix: 'img-wm' },
  wl:       { file: 'WEEKLY LITE.jpg',        prefix: 'img-wl' },
  lu:       { file: 'LEVEL UP PASS.jpg',      prefix: 'img-lu' },
  in:       { file: 'INDONESIA SERVER.jpg',   prefix: 'img-in' },
  uc:       { file: 'uid checker.jpg',        prefix: 'img-uc' },
  pop:      { file: 'Notification.jpg',       prefix: 'img-pop' }
};
const IMG_KEYS = Object.keys(IMAGES);

const TEXTS = [
  { id: 'siteName', label: 'Website name', def: 'Nickname', max: 40 },
  { id: 'sec1', label: 'Home section title (top)', def: 'FREE FIRE TOPUP', max: 60, wrap: ['<em>', '</em>'] },
  { id: 'sec2', label: 'Home section title (UID Checker)', def: 'UID CHECKER', max: 60, wrap: ['<em>', '</em>'] },
  { id: 'pop', label: 'Popup message', def: 'সবথেকে কম দামে টপ করার জন্য সেরা ওয়েবসাইট\n১০০% বিশ্বস্ত ও দ্রুত ডেলিভারিতে\nঅর্ডার করুন নিশ্চিন্তে 🥰', max: 400, multi: true },
  { id: 'hours', label: 'Support hours', def: 'সকাল ৮টা থেকে রাত ১২টা', max: 60 },
  { id: 'warn', label: 'Footer warning', def: '১৮ বছরের নিচে অভিভাবকের অনুমতি ছাড়া অর্ডার করা সম্পূর্ণ নিষিদ্ধ।', max: 300, multi: true },
  { id: 'dlTitle', label: 'App download title', def: 'DOWNLOAD OUR MOBILE APP', max: 60 },
  { id: 'playUrl', label: 'Google Play link', def: '', max: 300, url: true }
];

function emptyCfg() { return { logo: null, ffBanner: null, banners: null, quick: null, images: null, prod: null, texts: null, sections: null, headings: null }; }
let config = emptyCfg();
function imgGet(c, k) { return (k === 'logo' || k === 'ffBanner') ? c[k] : ((c.images && c.images[k]) || null); }
function imgSet(next, k, v) {
  if (k === 'logo' || k === 'ffBanner') { next[k] = v; return; }
  const m = Object.assign({}, next.images || {});
  if (v) m[k] = v; else delete m[k];
  next.images = Object.keys(m).length ? m : null;
}
function uploadedFiles(c) {
  const out = [c.logo, c.ffBanner].concat(Array.isArray(c.banners) ? c.banners : []);
  if (c.images && typeof c.images === 'object') Object.keys(c.images).forEach(function (k) { out.push(c.images[k]); });
  if (Array.isArray(c.sections)) c.sections.forEach(function (x) { if (x) out.push(x.image); });
  return out.filter(isUploaded);
}
let renderCache = null;
let cfgVersion = 0;

const SAFE_FILE = /^[a-z0-9._-]+$/i;

function sanitizeVideoLinks(list, i) {
  if (!Array.isArray(list)) return [];
  const out = [];
  list.slice(0, 4).forEach(function (v) {
    const url = String((v && v.url) || v || '').trim().slice(0, 500);
    if (!url) return;
    let u;
    try { u = new URL(url); } catch (e) { throw new Error('শুধু সঠিক YouTube link দেওয়া যাবে'); }
    const host = u.hostname.toLowerCase();
    if (u.protocol !== 'https:' || !(host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com'))) {
      throw new Error('শুধু YouTube link দেওয়া যাবে (youtube.com / youtu.be)');
    }
    out.push({ title: String((v && v.title) || '').trim().slice(0, 80), url: u.href });
  });
  return out;
}
function validVideoLinks(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(function (v) {
    try { const u = new URL(String((v && v.url) || '')); const h = u.hostname.toLowerCase();
      return u.protocol === 'https:' && (h === 'youtu.be' || h === 'youtube.com' || h.endsWith('.youtube.com')); }
    catch (e) { return false; }
  }).slice(0, 4).map(function (v) { return { title: String(v.title || '').slice(0, 80), url: String(v.url) }; });
}
function sectionVideo(x) {
  // Section-level config; fall back to first enabled legacy per-package
  // config so an existing setup is not lost after the move outside.
  if (x && (typeof x.videoOn === 'boolean' || Array.isArray(x.videoLinks))) {
    return { videoOn: !!x.videoOn, videoBtnTitle: String(x.videoBtnTitle || '').slice(0, 60), videoLinks: validVideoLinks(x.videoLinks) };
  }
  const pk = ((x && x.packages) || []).filter(function (p) { return p && p.videoOn && validVideoLinks(p.videoLinks).length; })[0]
    || ((x && x.packages) || []).filter(function (p) { return p && (p.videoOn || validVideoLinks(p.videoLinks).length); })[0];
  if (!pk) return { videoOn: false, videoBtnTitle: '', videoLinks: [] };
  return { videoOn: !!pk.videoOn, videoBtnTitle: String(pk.videoBtnTitle || '').slice(0, 60), videoLinks: validVideoLinks(pk.videoLinks) };
}
function sanitizePackages(list) {
  if (!Array.isArray(list)) throw new Error('প্যাকেজ লিস্ট ঠিক নেই');
  if (list.length < 1) throw new Error('কমপক্ষে ১টি প্যাকেজ রাখতে হবে');
  if (list.length > 40) throw new Error('সর্বোচ্চ ৪০টি প্যাকেজ রাখা যাবে');
  const seenPk = {};
  return list.map(function (p, i) {
    const label = String((p && p.label) || '').trim().slice(0, 140);
    let name = String((p && p.name) || '').trim().slice(0, 100);
    const price = Number(p && p.price);
    if (!label) throw new Error('প্যাকেজ ' + (i + 1) + ': নাম/বিবরণ ফাঁকা');
    if (!Number.isFinite(price) || price < 0 || price > 10000000) throw new Error('প্যাকেজ ' + (i + 1) + ': প্রাইস ঠিক নেই');
    if (!name) name = label;
    let pid = String((p && p.id) || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(pid)) {
      pid = 'pk-' + crypto.createHash('sha256').update(label + '|' + name + '|' + price + '|' + i).digest('hex').slice(0, 12);
    }
    if (seenPk[pid]) pid = pid + '-' + (i + 1);
    seenPk[pid] = 1;
    const o = { id: pid, label: label, name: name, price: Math.round(price * 100) / 100 };
    if (p && typeof p.stockBox === 'boolean') o.stockBox = p.stockBox;
    return o;
  });
}

const ORDER_KEYS = ['ff', 'uid', 'wm', 'wl', 'lu', 'in'];
function orderOn(key) { const c = (config.prod || {})[key]; return !c || c.orderOn !== false; }
function builtinPackages(key) {
  const defs = getDefaults(), P = config.prod || {};
  const list = (P[key] && P[key].packages) || (defs[key] && defs[key].packages) || [];
  return pricedPackages(key, list);
}
// Owner rule (2026-12-25): every ucghor-mapped package sells at cost + ৳5.
// Owner rule (2026-12-25): only packages that exist on ucghor stay ON on this
// site; packages with no ucghor mapping stay OFF for now (hidden from users,
// ordering blocked, still visible in Admin). Admin can force a package
// ON/OFF from Auto Top-Up (ucghor); the override wins over the mapping rule.
function packageOn(key, name) {
  try {
    const st = supplierDb().packageState || {};
    const k = String(key || '') + '|' + String(name || '');
    if (typeof st[k] === 'boolean') return st[k];
    return !!supplierCost({ productKey: key, package: name });
  } catch (e) { return false; }
}
function pricedPackages(key, list) {
  return (list || []).map(function (pk) {
    const out = Object.assign({}, pk);
    try {
      const m = supplierCost({ productKey: key, package: pk.name });
      if (m) { out.price = m.cost + SUPPLIER_PROFIT; out.supplierCost = m.cost; }
      out.supplierOn = packageOn(key, pk.name);
    } catch (e) { out.supplierOn = false; }
    return out;
  });
}
function sanitizeProd(c) {
  const o = {};
  if (!c || typeof c !== 'object') return o;
  ['name', 'title', 'pill'].forEach(function (k) { if (typeof c[k] === 'string' && c[k].trim()) o[k] = c[k].trim().slice(0, 80); });
  if (c.packages) o.packages = sanitizePackages(c.packages);
  if (typeof c.orderOn === 'boolean') o.orderOn = c.orderOn;
  if (Array.isArray(c.rules)) o.rules = c.rules.map(function (x) { return String(x == null ? '' : x).trim().slice(0, 300); }).filter(Boolean).slice(0, 20);
  return o;
}

function sanitizeSection(x) {
  if (!x || typeof x !== 'object') throw new Error('সেকশনের তথ্য ঠিক নেই');
  const id = String(x.id || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(id)) throw new Error('সেকশন আইডি ঠিক নেই');
  const name = String(x.name || '').trim().slice(0, 80);
  if (!name) throw new Error('সেকশনের নাম দিন');
  const pkgs = sanitizePackages(x.packages);
  const hasToggle = pkgs.some(function (p) { return typeof p.stockBox === 'boolean'; });
  const anyStock = hasToggle ? pkgs.some(function (p) { return p.stockBox; }) : x.delivery === 'code';
  const o = {
    id: id, name: name,
    title: String(x.title || '').trim().slice(0, 80) || name.toUpperCase(),
    pill: String(x.pill || '').trim().slice(0, 80) || '২ সেকেন্ডে টপআপ',
    image: (typeof x.image === 'string' && SAFE_FILE.test(x.image)) ? x.image : null,
    packages: pkgs,
    rules: Array.isArray(x.rules) ? x.rules.map(function (r) { return String(r == null ? '' : r).trim().slice(0, 300); }).filter(Boolean).slice(0, 20) : [],
    enabled: x.enabled !== false,
    delivery: anyStock ? 'code' : 'manual',
    uidRequired: x.uidRequired === undefined ? !anyStock : !!x.uidRequired
  };
  const legacy = sectionVideo(x);
  const hasSectionVideo = typeof x.videoOn === 'boolean' || Array.isArray(x.videoLinks);
  o.videoOn = hasSectionVideo ? !!x.videoOn : legacy.videoOn;
  const vbt = String((hasSectionVideo ? x.videoBtnTitle : legacy.videoBtnTitle) || '').trim().slice(0, 60);
  if (vbt) o.videoBtnTitle = vbt;
  const vids = sanitizeVideoLinks(hasSectionVideo ? x.videoLinks : legacy.videoLinks);
  if (vids.length) o.videoLinks = vids;
  return o;
}
function sanitizeSections(list) {
  if (!Array.isArray(list)) throw new Error('সেকশন লিস্ট ঠিক নেই');
  if (list.length > 30) throw new Error('সর্বোচ্চ ৩০টি নতুন সেকশন রাখা যাবে');
  const seen = {};
  return list.map(function (x) {
    const o = sanitizeSection(x);
    if (seen[o.id]) throw new Error('একই সেকশন দুইবার আছে');
    seen[o.id] = 1;
    return o;
  });
}
function sectionList() { return Array.isArray(config.sections) ? config.sections : []; }
function sectionImgSrc(x) { return x.image ? '/uploads/' + x.image : '/FF LIKES.jpg'; }

const HEADING_REF = /^(prod:(ff|uid|wm|wl|lu|in|uc)|sec:[a-z0-9][a-z0-9-]{0,40})$/;
function sanitizeHeading(x) {
  if (!x || typeof x !== 'object') throw new Error('Heading-এর তথ্য ঠিক নেই');
  const id = String(x.id || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(id)) throw new Error('Heading আইডি ঠিক নেই');
  const title = String(x.title || '').trim().slice(0, 60);
  if (!title) throw new Error('Heading-এর লেখা দিন');
  const seen = {}, items = [];
  (Array.isArray(x.items) ? x.items : []).forEach(function (r) {
    r = String(r || '').trim().toLowerCase();
    if (HEADING_REF.test(r) && !seen[r]) { seen[r] = 1; items.push(r); }
  });
  return { id: id, title: title, enabled: x.enabled !== false, items: items.slice(0, 60) };
}
function sanitizeHeadings(list) {
  if (!Array.isArray(list)) throw new Error('Heading লিস্ট ঠিক নেই');
  if (list.length > 20) throw new Error('সর্বোচ্চ ২০টি heading রাখা যাবে');
  const seenId = {}, seenRef = {};
  return list.map(function (x) {
    const o = sanitizeHeading(x);
    if (seenId[o.id]) throw new Error('একই heading দুইবার আছে');
    seenId[o.id] = 1;
    o.items = o.items.filter(function (r) { if (seenRef[r]) return false; seenRef[r] = 1; return true; });
    return o;
  });
}
function headingList() { return Array.isArray(config.headings) && config.headings.length ? config.headings : null; }
function effectiveHeadings() {
  const saved = headingList();
  if (saved) return saved.map(function (h) { return { id: h.id, title: h.title, enabled: h.enabled !== false, items: (h.items || []).slice() }; });
  const T = config.texts || {};
  return [
    { id: 'free-fire-topup', title: T.sec1 || 'FREE FIRE TOPUP', enabled: true,
      items: PRODUCTS.filter(function (p) { return p.key !== 'uc'; }).map(function (p) { return 'prod:' + p.key; })
        .concat(sectionList().map(function (x) { return 'sec:' + x.id; })) },
    { id: 'uid-checker', title: T.sec2 || 'UID CHECKER', enabled: true, items: ['prod:uc'] }
  ];
}

function sanitizeBanners(list) {
  if (!Array.isArray(list)) throw new Error('ব্যানার লিস্ট ঠিক নেই');
  if (list.length < 1) throw new Error('কমপক্ষে ১টি ব্যানার রাখতে হবে');
  if (list.length > MAX_BANNERS) throw new Error('সর্বোচ্চ ' + MAX_BANNERS + 'টি ব্যানার রাখা যাবে');
  return list.map(function (e) {
    e = String(e);
    if (DEFAULT_BANNERS.indexOf(e) !== -1 || SAFE_FILE.test(e)) return e;
    throw new Error('ব্যানারের নাম ঠিক নেই');
  });
}

function cleanUrl(u) {
  u = String(u == null ? '' : u).trim().slice(0, 300);
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  if (!/^https?:\/\/[^\s<>"']+$/i.test(u)) throw new Error('লিংক ঠিক নেই');
  return u;
}

function sanitizeQuick(list) {
  if (!Array.isArray(list) || list.length !== 3) throw new Error('বাটনের তথ্য ঠিক নেই');
  return list.map(function (q, i) {
    return {
      label: String((q && q.label) || '').trim().slice(0, 30) || DEFAULT_QUICK[i].label,
      url: cleanUrl(q && q.url)
    };
  });
}

function bannerSrc(e) {
  return e.indexOf('default:') === 0 ? '/' + encodeURI(e.slice(8)) : '/uploads/' + e;
}
function bannerList() { return config.banners || DEFAULT_BANNERS; }
function isUploaded(e) { return typeof e === 'string' && e.indexOf('default:') !== 0 && SAFE_FILE.test(e); }

function loadLocal() {
  config = emptyCfg();
  try {
    const j = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    if (typeof j.logo === 'string' && SAFE_FILE.test(j.logo) && fs.existsSync(path.join(UPLOAD_DIR, j.logo))) config.logo = j.logo;
    if (typeof j.ffBanner === 'string' && SAFE_FILE.test(j.ffBanner) && fs.existsSync(path.join(UPLOAD_DIR, j.ffBanner))) config.ffBanner = j.ffBanner;
    if (j.images && typeof j.images === 'object') {
      const im = {};
      IMG_KEYS.forEach(function (k) {
        const n = j.images[k];
        if (k !== 'logo' && k !== 'ffBanner' && typeof n === 'string' && SAFE_FILE.test(n) && fs.existsSync(path.join(UPLOAD_DIR, n))) im[k] = n;
      });
      if (Object.keys(im).length) config.images = im;
    }
    const pr = {};
    if (j.prod && typeof j.prod === 'object') {
      PRODUCTS.forEach(function (p) {
        if (!j.prod[p.key]) return;
        try { const c = sanitizeProd(j.prod[p.key]); if (Object.keys(c).length) pr[p.key] = c; } catch (e) {}
      });
    }
    if (j.ffPackages) { try { pr.ff = Object.assign({}, pr.ff, { packages: sanitizePackages(j.ffPackages) }); } catch (e) {} }
    if (Object.keys(pr).length) config.prod = pr;
    if (j.texts && typeof j.texts === 'object') {
      const tx = {};
      TEXTS.forEach(function (t) { if (typeof j.texts[t.id] === 'string' && j.texts[t.id].trim()) tx[t.id] = j.texts[t.id].trim().slice(0, t.max); });
      if (Object.keys(tx).length) config.texts = tx;
    }
    if (j.banners) {
      const b = sanitizeBanners(j.banners).filter(function (e) { return !isUploaded(e) || fs.existsSync(path.join(UPLOAD_DIR, e)); });
      config.banners = b.length ? b : null;
    }
    if (j.quick) config.quick = sanitizeQuick(j.quick);
    if (Array.isArray(j.headings) && j.headings.length) {
      try { config.headings = sanitizeHeadings(j.headings); } catch (e) {}
    }
    if (Array.isArray(j.sections) && j.sections.length) {
      try {
        const secs = sanitizeSections(j.sections);
        secs.forEach(function (x) { if (x.image && !fs.existsSync(path.join(UPLOAD_DIR, x.image))) x.image = null; });
        config.sections = secs;
      } catch (e) {}
    }
  } catch (e) {}
  cfgVersion++;
  renderCache = null;
}

function writeLocalConfig(obj) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const tmp = CONFIG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, CONFIG_FILE);
}


// ===== User accounts (Google login): profile + wallet + orders =====
let usersDb = { users: {}, sessions: {}, stock: {}, payments: { settings: {}, records: {} } };
function loadLocalUsers() {
  try {
    const j = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
    if (j && typeof j === 'object') usersDb = { users: j.users || {}, sessions: j.sessions || {}, stock: (j.stock && typeof j.stock === 'object') ? j.stock : {}, payments: (j.payments && typeof j.payments === 'object') ? j.payments : { settings: {}, records: {} } };
  } catch (e) {}
  const now = Date.now();
  Object.keys(usersDb.sessions).forEach(function (k) { if (!usersDb.sessions[k] || usersDb.sessions[k].exp < now) delete usersDb.sessions[k]; });
}
function usersKey() { return crypto.createHash('sha256').update('ffx-users:' + SESSION_SECRET).digest(); }
function encryptUsers() {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', usersKey(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(usersDb), 'utf8'), c.final()]);
  return Buffer.from(JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') }));
}
function decryptUsers(buf) {
  const j = JSON.parse(buf.toString('utf8'));
  const d = crypto.createDecipheriv('aes-256-gcm', usersKey(), Buffer.from(j.iv, 'base64'));
  d.setAuthTag(Buffer.from(j.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(j.data, 'base64')), d.final()]).toString('utf8'));
}
function saveUsers() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = USERS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(usersDb, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, USERS_FILE);
  if (USE_GH && SESSION_SECRET) {
    const blob = encryptUsers();
    enqueue(function () { return ghPut(GH_DIR + '/users.enc.json', blob, 'Update users (encrypted)'); }).catch(function (e) { console.log('Users sync error:', e.message); });
  }
}
async function loadRemoteUsers() {
  loadLocalUsers();
  if (!USE_GH || !SESSION_SECRET) return;
  try {
    const r = await gh('GET', contentsUrl(GH_DIR + '/users.enc.json') + '?ref=' + encodeURIComponent(GH_BRANCH));
    if (r.ok) {
      const j = await r.json();
      shas[GH_DIR + '/users.enc.json'] = j.sha;
      const remote = decryptUsers(Buffer.from(j.content, 'base64'));
      if (remote && typeof remote === 'object') {
        usersDb = { users: remote.users || {}, sessions: remote.sessions || {}, stock: (remote.stock && typeof remote.stock === 'object') ? remote.stock : {}, payments: (remote.payments && typeof remote.payments === 'object') ? remote.payments : { settings: {}, records: {} } };
        loadLocalUsersCleanup();
        fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(USERS_FILE, JSON.stringify(usersDb, null, 2), { mode: 0o600 });
      }
    }
  } catch (e) { console.log('Users load error:', e.message); }
}
function loadLocalUsersCleanup() {
  const now = Date.now();
  Object.keys(usersDb.sessions).forEach(function (k) { if (!usersDb.sessions[k] || usersDb.sessions[k].exp < now) delete usersDb.sessions[k]; });
}
function stockBox(secId, pkgId, create) {
  if (!usersDb.stock || typeof usersDb.stock !== 'object') usersDb.stock = {};
  if (!usersDb.stock[secId]) { if (!create) return []; usersDb.stock[secId] = {}; }
  if (!Array.isArray(usersDb.stock[secId][pkgId])) { if (!create) return []; usersDb.stock[secId][pkgId] = []; }
  return usersDb.stock[secId][pkgId];
}
function stockCount(secId, pkgId) { return stockBox(secId, pkgId, false).length; }
// Per-package stock box ON/OFF (new custom sections only; built-in/old sections have none).
// Legacy sections without a toggle fall back to section delivery (Diamond Card code-stock = ON).
function pkgStockOn(sec, pk) { return pk && typeof pk.stockBox === 'boolean' ? pk.stockBox : !!(sec && sec.delivery === 'code'); }
function sanitizeCodes(v) {
  const lines = Array.isArray(v) ? v : String(v == null ? '' : v).split(/\r?\n/);
  const seen = {}, out = [];
  lines.forEach(function (x) {
    const c = String(x == null ? '' : x).trim().slice(0, 300);
    if (c && !seen[c]) { seen[c] = 1; out.push(c); }
  });
  if (out.length > 5000) throw new Error('এক প্যাকেজে সর্বোচ্চ ৫০০০টি কোড রাখা যাবে');
  return out;
}
function touchStock() { cfgVersion++; renderCache = null; }
function publicUser(u) {
  return {
    loggedIn: true, id: u.id, name: u.name, email: u.email, avatar: u.avatar || '',
    verified: !!u.verified, supportPin: u.supportPin, balance: u.balance || 0,
    orders: (u.orders || []).length, codes: (u.codes || []).length,
    orderList: (u.orders || []).map(function (o) { const c = Object.assign({}, o); delete c.reservedCode; return c; }), codeList: u.codes || [], transactions: u.transactions || []
  };
}
function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach(function (p) {
    const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function sessionHash(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }
function sessionUser(req) {
  const t = parseCookies(req).ffx_session;
  if (!t) return null;
  const sess = usersDb.sessions[sessionHash(t)];
  if (!sess || sess.exp < Date.now()) return null;
  return usersDb.users[sess.userId] || null;
}
function sessionCookie(req, value, maxAgeSec) {
  const https = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  return 'ffx_session=' + encodeURIComponent(value) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAgeSec + (https ? '; Secure' : '');
}
async function verifyGoogleCredential(credential) {
  if (!GOOGLE_CLIENT_ID) throw new Error('Google লগইন সেটআপ বাকি: Render এ GOOGLE_CLIENT_ID বসান');
  if (typeof credential !== 'string' || credential.length < 20 || credential.length > 4096) throw new Error('Google লগইন তথ্য ঠিক নেই');
  let r;
  const isIdToken = credential.split('.').length === 3;
  try {
    r = await fetch('https://oauth2.googleapis.com/tokeninfo?' + (isIdToken ? 'id_token=' : 'access_token=') + encodeURIComponent(credential), { signal: AbortSignal.timeout(15000) });
  } catch (e) { throw new Error('Google এর সাথে যোগাযোগ করা যাচ্ছে না, আবার চেষ্টা করুন'); }
  if (!r.ok) throw new Error('Google লগইন যাচাই হয়নি, আবার চেষ্টা করুন');
  const p = await r.json();
  if (isIdToken) {
    const issOk = p.iss === 'accounts.google.com' || p.iss === 'https://accounts.google.com';
    if (!issOk || p.aud !== GOOGLE_CLIENT_ID || !p.sub || Number(p.exp) * 1000 < Date.now()) throw new Error('Google লগইন যাচাই হয়নি, আবার চেষ্টা করুন');
    if (String(p.email_verified) !== 'true' || !p.email) throw new Error('Google ইমেইল verified নয়');
    return p;
  }
  /* Access token (custom button popup flow): aud + মেয়াদ যাচাই, তারপর userinfo থেকে প্রোফাইল */
  if (p.aud !== GOOGLE_CLIENT_ID || !(Number(p.expires_in) > 0)) throw new Error('Google লগইন যাচাই হয়নি, আবার চেষ্টা করুন');
  let ur;
  try {
    ur = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: 'Bearer ' + credential }, signal: AbortSignal.timeout(15000) });
  } catch (e) { throw new Error('Google এর সাথে যোগাযোগ করা যাচ্ছে না, আবার চেষ্টা করুন'); }
  if (!ur.ok) throw new Error('Google লগইন যাচাই হয়নি, আবার চেষ্টা করুন');
  const u = await ur.json();
  if (!u.sub) throw new Error('Google লগইন যাচাই হয়নি, আবার চেষ্টা করুন');
  if (String(u.email_verified) !== 'true' || !u.email) throw new Error('Google ইমেইল verified নয়');
  return u;
}

// ===== RupantorPay auto payment (bKash + Nagad only) =====
const RUPANTOR_DEFAULT_BASE = (process.env.RUPANTORPAY_BASE_URL || 'https://payment.rupantorpay.com').replace(/\/$/, '');
const PAY_SITE_URL = (process.env.SITE_URL || 'https://bdrubeltopup.cyou').replace(/\/$/, '');
function payDb() {
  if (!usersDb.payments || typeof usersDb.payments !== 'object') usersDb.payments = { settings: {}, records: {} };
  if (!usersDb.payments.settings) usersDb.payments.settings = {};
  if (!usersDb.payments.records) usersDb.payments.records = {};
  return usersDb.payments;
}
function encryptSecret(v) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', usersKey(), iv);
  const data = Buffer.concat([c.update(String(v), 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}
function decryptSecret(o) {
  if (!o || !o.iv || !o.tag || !o.data) return '';
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', usersKey(), Buffer.from(o.iv, 'base64'));
    d.setAuthTag(Buffer.from(o.tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(o.data, 'base64')), d.final()]).toString('utf8');
  } catch (e) { return ''; }
}
function rupantorSettings() {
  const st = payDb().settings || {};
  const envKey = (process.env.RUPANTORPAY_API_KEY || '').trim();
  return {
    enabled: st.enabled === true,
    baseUrl: String(st.baseUrl || RUPANTOR_DEFAULT_BASE).replace(/\/$/, ''),
    apiKey: envKey || decryptSecret(st.apiKeyEnc),
    hasKey: !!(envKey || st.apiKeyEnc)
  };
}
function rupantorReady() { const c = rupantorSettings(); return c.enabled && !!c.apiKey; }
async function rupantorCall(pathname, body) {
  const c = rupantorSettings();
  if (!c.apiKey) throw new Error('Auto payment API key বসানো হয়নি');
  let r;
  try {
    r = await fetch(c.baseUrl + pathname, {
      method: 'POST',
      headers: { 'X-API-KEY': c.apiKey, 'Accept': 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20000)
    });
  } catch (e) { throw new Error('Payment server-এর সাথে যোগাযোগ করা যাচ্ছে না, আবার চেষ্টা করুন'); }
  let j = {};
  try { j = await r.json(); } catch (e) {}
  if (!r.ok) throw new Error(String((j && (j.message || j.error)) || 'Payment তৈরি হয়নি, আবার চেষ্টা করুন').slice(0, 200));
  return j;
}
function pickField(o, keys) {
  if (!o || typeof o !== 'object') return '';
  for (const k of keys) { if (o[k] !== undefined && o[k] !== null && String(o[k]).trim() !== '') return o[k]; }
  for (const k of Object.keys(o)) {
    const v = pickField(o[k], keys);
    if (v !== '') return v;
  }
  return '';
}
async function createRupantorCheckout(u, rec) {
  const j = await rupantorCall('/api/payment/checkout', {
    fullname: u.name || 'Customer', email: u.email || 'customer@bdrubeltopup.cyou',
    amount: rec.amount,
    success_url: PAY_SITE_URL + '/api/payment/return?record=' + encodeURIComponent(rec.id) + '&result=success',
    cancel_url: PAY_SITE_URL + '/api/payment/return?record=' + encodeURIComponent(rec.id) + '&result=cancel',
    webhook_url: PAY_SITE_URL + '/api/payment/webhook',
    metadata: { order_id: rec.id, record_id: rec.id, type: rec.type }
  });
  const url = pickField(j, ['payment_url', 'paymentUrl', 'checkout_url', 'url']);
  if (!url || !/^https:\/\//i.test(String(url))) throw new Error('Payment page তৈরি হয়নি, আবার চেষ্টা করুন');
  const tx = pickField(j, ['transaction_id', 'transactionId', 'invoice_id', 'invoiceId', 'id']);
  if (tx) rec.transactionId = String(tx).slice(0, 120);
  rec.paymentUrl = String(url).slice(0, 1000);
  return rec.paymentUrl;
}
function paymentPaid(j) {
  const st = String(pickField(j, ['status', 'payment_status', 'state']) || '').toLowerCase();
  return ['completed', 'complete', 'success', 'successful', 'paid', 'approved'].indexOf(st) !== -1;
}
function completePayment(rec, txId) {
  if (rec.status === 'completed') return true;
  const dup = Object.values(payDb().records).some(function (x) {
    return x.id !== rec.id && x.status === 'completed' && txId && x.transactionId === txId;
  });
  if (dup) return false;
  const u = usersDb.users[rec.userId];
  if (!u) return false;
  const now = new Date();
  const fmt = function (d) { return d.toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }); };
  if (rec.type === 'add_money') {
    u.balance = Math.round(((u.balance || 0) + rec.amount) * 100) / 100;
    u.transactions = u.transactions || [];
    u.transactions.unshift({ number: rec.id, amount: rec.amount, status: 'Auto Payment (bKash/Nagad)', date: fmt(now) });
  } else if (rec.type === 'order') {
    const o = (u.orders || []).filter(function (x) { return x.id === rec.orderId; })[0];
    if (!o) return false;
    o.paymentStatus = 'Paid';
    o.pay = 'Instant Pay (Auto)';
    o.updated = fmt(now);
    if (o.reservedCode) {
      o.code = o.reservedCode; delete o.reservedCode;
      o.status = 'Completed';
      u.codes = u.codes || [];
      u.codes.unshift({ title: (o.sectionName || 'Diamond Card') + ' - ' + o.package, code: o.code, orderId: o.id, date: fmt(now) });
    }
  }
  if (rec.type === 'order') {
    const oo = (u.orders || []).filter(function (x) { return x.id === rec.orderId; })[0];
    if (oo && oo.status === 'Pending' && oo.deliveryType !== 'code') queueSupplier(u, oo);
  }
  rec.status = 'completed';
  rec.completedAt = now.toISOString();
  // Customer payment received on owner site -> same amount should reach the
  // ucghor wallet (auto attempt without PIN/OTP, else pending for owner).
  try { queueSupplierWalletTopup(rec.amount, rec.type, rec.orderId || rec.id, rec.id); } catch (e) {}
  if (txId) rec.transactionId = txId;
  saveUsers();
  return true;
}
async function verifyAndComplete(rec, txHint) {
  if (!rec) return false;
  if (rec.status === 'completed') return true;
  const tx = String(txHint || rec.transactionId || rec.id).slice(0, 120);
  const j = await rupantorCall('/api/payment/verify-payment', { transaction_id: tx });
  if (!paymentPaid(j)) return false;
  const amtRaw = pickField(j, ['amount', 'paid_amount', 'total_amount', 'total']);
  if (amtRaw !== '' && Math.abs(Number(amtRaw) - Number(rec.amount)) > 0.01) return false;
  const realTx = String(pickField(j, ['transaction_id', 'transactionId', 'trx_id', 'trxId']) || tx).slice(0, 120);
  return completePayment(rec, realTx);
}
function newPaymentRecord(u, type, amount, orderId) {
  const rec = {
    id: 'RP' + Date.now().toString(36).toUpperCase() + crypto.randomInt(1000, 10000),
    userId: u.id, type: type, amount: Math.round(Number(amount) * 100) / 100,
    orderId: orderId || '', status: 'pending', transactionId: '',
    createdAt: new Date().toISOString()
  };
  payDb().records[rec.id] = rec;
  return rec;
}

// ===== ucghor.com auto top-up supplier (no official API) =====
// Owner logs in to ucghor himself (Google), funds its wallet, and pastes the
// session cookie in Admin. Server never does Google login and never asks for
// or uses any PIN/OTP. Auto-buy only via supplier wallet; if anything is
// unclear the order stays Pending for manual Approve/Cancel.
const UCGHOR_BASE = 'https://ucghor.com';
const SUPPLIER_PROFIT = 5; // ৳ profit on every package: sell = ucghor cost + 5
const UCGHOR_PRODUCTS = { uid: 49, wm: 90, wl: 84, lu: 110, in: 61 };
const UCGHOR_COSTS = {
  uid: { 25: 20, 50: 40, 115: 79, 240: 158, 355: 237, 480: 316, 610: 395, 850: 555, 1240: 800, 1850: 1185, 2530: 1605, 3770: 2405, 5060: 3210, 7590: 4815, 10120: 6420 },
  in: { 50: 65, 70: 95, 140: 185, 355: 445, 720: 890, 1455: 1780, 2180: 2670, 3640: 4450, 7300: 8900 }
};
function supplierDb() {
  const p = payDb();
  if (!p.supplier || typeof p.supplier !== 'object') p.supplier = {};
  return p.supplier;
}
// Clean up whatever the owner pastes from his phone/PC browser: a raw cookie
// string, a "Cookie: ..." header, or one cookie per line. Passwords/PIN/OTP
// are never collected here — only the session cookie he pastes himself.
function normalizeSessionCookie(raw) {
  // Keep ONLY valid ASCII name=value cookie pairs. Bengali/other non-ASCII
  // text pasted by mistake must never reach an HTTP header (fetch throws
  // "Cannot convert argument to a ByteString ... value > 255").
  const v = String(raw || '').replace(/^cookie\s*:\s*/i, '');
  const pairs = {};
  const order = [];
  v.split(/[;\r\n]+/).forEach(function (part) {
    const m = String(part).match(/([A-Za-z0-9!#$%&'*+\-.^_`|~]+)\s*=\s*"?([A-Za-z0-9\-._~%+\/:]+={0,2})"?/);
    if (!m) return;
    const name = m[1], value = m[2];
    if (!/^[\x21-\x7E]+$/.test(name + '=' + value)) return;
    if (!Object.prototype.hasOwnProperty.call(pairs, name)) order.push(name);
    pairs[name] = value;
  });
  return order.map(function (n) { return n + '=' + pairs[n]; }).join('; ').slice(0, 8000);
}
function supplierSettings() {
  const s = supplierDb();
  return {
    enabled: s.enabled === true,
    hasSession: !!s.sessionEnc,
    cookie: normalizeSessionCookie(decryptSecret(s.sessionEnc)),
    minProfit: Math.max(SUPPLIER_PROFIT, Number.isFinite(Number(s.minProfit)) ? Number(s.minProfit) : SUPPLIER_PROFIT),
    walletBalance: Number.isFinite(Number(s.walletBalance)) ? Number(s.walletBalance) : null,
    mapping: (s.mapping && typeof s.mapping === 'object') ? s.mapping : {}
  };
}
function supplierWalletState() {
  const s = supplierDb();
  const pending = Array.isArray(s.walletPending) ? s.walletPending : [];
  return {
    balance: Number.isFinite(Number(s.walletBalance)) ? Number(s.walletBalance) : null,
    syncedAt: s.walletSyncedAt || '',
    pendingTotal: Math.round(pending.reduce(function (a, x) { return a + (Number(x.amount) || 0); }, 0) * 100) / 100,
    pending: pending.slice(0, 50),
    log: (Array.isArray(s.walletLog) ? s.walletLog : []).slice(0, 30)
  };
}
function supplierWalletLog(msg) {
  const s = supplierDb();
  s.walletLog = Array.isArray(s.walletLog) ? s.walletLog : [];
  s.walletLog.unshift({ at: new Date().toISOString(), msg: String(msg || '').slice(0, 300) });
  s.walletLog = s.walletLog.slice(0, 30);
}
function parseUcghorWallet(text) {
  const t = String(text || '').replace(/<[^>]+>/g, ' ');
  const m = t.match(/wallet\s*balance[^0-9]{0,40}([0-9][0-9,]*(?:\.[0-9]+)?)/i) || t.match(/balance[^0-9]{0,20}(?:tk|৳)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:tk|৳)/i);
  return m ? Number(m[1].replace(/,/g, '')) : null;
}
async function syncSupplierWallet() {
  const cfg = supplierSettings();
  if (!cfg.cookie) return { ok: false, message: 'ucghor session বসানো হয়নি' };
  const page = await ucghorFetch('/profile/', cfg.cookie);
  if ((page.status >= 300 && page.status < 400 && /login/i.test(page.location)) || (/continue with google/i.test(page.text) && !/logout|my orders/i.test(page.text))) {
    return { ok: false, message: 'ucghor session শেষ/ভুল — আবার login করে session বসান' };
  }
  const bal = parseUcghorWallet(page.text);
  if (bal === null || !Number.isFinite(bal)) return { ok: false, message: 'ucghor পেজে wallet balance পাওয়া যায়নি — Admin-এ নিজে balance লিখুন' };
  const s = supplierDb();
  s.walletBalance = bal; s.walletSyncedAt = new Date().toISOString();
  if (!Number.isFinite(Number(s.depositWatermark)) && !depositDb().some(function (d) { return d.status === 'pending'; })) s.depositWatermark = bal;
  supplierWalletLog('ucghor wallet balance sync: ৳' + bal);
  saveUsers();
  return { ok: true, balance: bal, message: '✅ ucghor wallet balance: ৳' + bal };
}
// Record a received customer payment as money that must reach ucghor wallet.
// Auto attempt only checks the add-money page with the owner session; paying
// there needs bKash/Nagad PIN/OTP, which is never collected, so the entry
// stays Pending for the owner to top up manually, then mark Done in Admin.
function queueSupplierWalletTopup(amount, source, ref, recordId) {
  amount = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const s = supplierDb();
  s.walletPending = Array.isArray(s.walletPending) ? s.walletPending : [];
  if (recordId && s.walletPending.some(function (x) { return x.recordId === recordId; })) return null;
  const entry = {
    id: 'WT' + Date.now().toString(36).toUpperCase() + crypto.randomInt(100, 1000),
    amount: amount, source: String(source || ''), ref: String(ref || ''), recordId: String(recordId || ''),
    state: 'pending', at: new Date().toISOString(),
    msg: 'কাস্টমার পেমেন্ট ৳' + amount + ' — ucghor wallet-এ অ্যাড করা বাকি'
  };
  s.walletPending.unshift(entry);
  s.walletPending = s.walletPending.slice(0, 200);
  supplierWalletLog(entry.msg + ' (' + entry.id + ')');
  saveUsers();
  setImmediate(function () { attemptSupplierWalletTopup(entry.id); });
  return entry;
}
async function attemptSupplierWalletTopup(id) {
  try {
    const s = supplierDb();
    const entry = (s.walletPending || []).filter(function (x) { return x.id === id; })[0];
    if (!entry) return;
    const cfg = supplierSettings();
    if (!cfg.enabled || !cfg.cookie) {
      entry.state = 'pending_manual';
      entry.msg = '৳' + entry.amount + ' ucghor wallet-এ নিজে অ্যাড করুন (session/ON নেই), তারপর Admin-এ Done চাপুন';
      saveUsers(); return;
    }
    const page = await ucghorFetch('/profile/addwallet/', cfg.cookie);
    const bal = parseUcghorWallet(page.text);
    if (bal !== null && Number.isFinite(bal)) { s.walletBalance = bal; s.walletSyncedAt = new Date().toISOString(); }
    // Add-money checkout requires the owner's bKash/Nagad PIN/OTP: never
    // collect or submit it. Leave pending with clear owner instruction.
    entry.state = 'pending_manual';
    entry.msg = '৳' + entry.amount + ' ucghor wallet-এ অ্যাড করতে PIN লাগবে — নিজে Add Money করে Admin-এ Done চাপুন (PIN/OTP সিস্টেম নেয় না)';
    supplierWalletLog(entry.msg + ' (' + entry.id + ')');
    saveUsers();
  } catch (e) { /* stays pending */ }
}
// ===== Deposit via ucghor payment system (owner rule 2026-12-25) =====
// Customer deposits on this site -> ucghor's payment system opens -> real
// money lands in the owner's single ucghor wallet -> once that wallet balance
// is seen to increase, the same amount is credited to that user's profile
// here (separate balance per user). Purchases then buy from that one ucghor
// account. PIN/OTP is never collected here; payment happens on the
// ucghor/gateway page itself. If auto-verification is not possible (no
// session / balance not readable / timeout), the deposit stays Pending for
// Admin manual Approve/Reject. A deposit is credited exactly once.
const UCGHOR_ADD_MONEY_URL = UCGHOR_BASE + '/profile/addwallet/';
function depositDb() {
  const s = supplierDb();
  if (!Array.isArray(s.deposits)) s.deposits = [];
  return s.deposits;
}
function depositLog(dep, msg) {
  dep.log = Array.isArray(dep.log) ? dep.log : [];
  dep.log.unshift({ at: new Date().toISOString(), msg: String(msg || '').slice(0, 300) });
  dep.log = dep.log.slice(0, 20);
  supplierWalletLog('Deposit ' + dep.id + ' ৳' + dep.amount + ': ' + String(msg || '').slice(0, 200));
}
// User-facing deposit state (owner rule): pending while ucghor has not
// confirmed the money, success only after it landed there and was credited
// here, failed when it did not add there / was rejected / timed out.
function depositUiStatus(dep) {
  if (dep.status === 'completed') return 'success';
  if (dep.status === 'rejected' || dep.status === 'expired' || dep.status === 'failed') return 'failed';
  return 'pending';
}
function depositStatusMessage(dep) {
  const ui = depositUiStatus(dep);
  if (ui === 'success') return '✅ Success — ৳' + dep.amount + ' আপনার ওয়ালেটে যোগ হয়েছে';
  if (ui === 'failed') return '❌ Failed — টাকা যোগ হয়নি' + (dep.status === 'expired' ? ' (যাচাইয়ে সময় শেষ; টাকা কেটে থাকলে support/Admin যাচাই করে যোগ করে দেবে)' : '');
  return '⏳ Pending — পেমেন্ট যাচাই চলছে, ucghor-এ টাকা যোগ হলেই এখানে Success দেখাবে ও ওয়ালেটে যোগ হবে';
}
function creditDeposit(dep, how) {
  if (dep.status === 'completed' || dep.credited) { dep.status = 'completed'; return true; }
  const u = usersDb.users[dep.userId];
  if (!u) return false;
  dep.credited = true;
  dep.status = 'completed';
  dep.creditedAt = new Date().toISOString();
  dep.creditedHow = how;
  u.balance = Math.round(((u.balance || 0) + dep.amount) * 100) / 100;
  u.transactions = u.transactions || [];
  u.transactions.unshift({ number: dep.id, amount: dep.amount, status: 'Deposit (ucghor)', date: new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }) });
  depositLog(dep, 'ইউজারের প্রোফাইলে ৳' + dep.amount + ' যোগ হয়েছে (' + how + ')');
  saveUsers();
  return true;
}
// Allocate a seen ucghor wallet balance to pending deposits, oldest first.
// depositWatermark = wallet balance already accounted for (owner top-ups,
// earlier deposits, spending), so the same increase can never credit twice
// and one customer's payment cannot credit another customer's deposit.
function allocateDeposits(balance) {
  const s = supplierDb();
  if (!Number.isFinite(Number(balance))) return 0;
  balance = Number(balance);
  if (!Number.isFinite(Number(s.depositWatermark))) {
    s.depositWatermark = balance;
    depositDb().forEach(function (d) {
      if (d.status === 'pending' && d.baselineBalance == null) {
        d.baselineBalance = balance;
        depositLog(d, 'ucghor wallet balance ৳' + balance + ' থেকে হিসাব শুরু — এরপর balance বাড়লেই credit হবে; আগেই পেমেন্ট হয়ে থাকলে Admin Approve করুন');
      }
    });
    saveUsers();
    return 0;
  }
  let surplus = Math.round((balance - Number(s.depositWatermark)) * 100) / 100;
  if (surplus <= 0) return 0;
  let credited = 0;
  const pending = depositDb().filter(function (d) { return d.status === 'pending'; })
    .sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); });
  for (const dep of pending) {
    if (surplus < dep.amount) break;
    if (!creditDeposit(dep, 'ucghor wallet balance বেড়েছে দেখে auto')) break;
    surplus = Math.round((surplus - dep.amount) * 100) / 100;
    s.depositWatermark = Math.round((Number(s.depositWatermark) + dep.amount) * 100) / 100;
    credited++;
  }
  if (credited) saveUsers();
  return credited;
}
async function pollDeposits() {
  const pending = depositDb().filter(function (d) { return d.status === 'pending'; });
  if (!pending.length) return { ok: true, pending: 0 };
  const now = Date.now();
  let changed = false;
  pending.forEach(function (d) {
    if (d.expiresAt && Date.parse(d.expiresAt) < now) {
      d.status = 'expired'; d.failedAt = new Date().toISOString(); changed = true;
      depositLog(d, 'Failed — সময় শেষ, ucghor-এ টাকা যোগ হওয়া যাচাই হয়নি; ইউজারকে Failed দেখানো হচ্ছে। টাকা সত্যিই ucghor-এ গিয়ে থাকলে Admin Approve করুন (তখন Success হয়ে credit হবে)');
    }
  });
  if (changed) saveUsers();
  if (!depositDb().some(function (d) { return d.status === 'pending'; })) return { ok: true, pending: 0 };
  const r = await syncSupplierWallet().catch(function (e) { return { ok: false, message: String(e.message || e) }; });
  if (r.ok) allocateDeposits(r.balance);
  return r;
}
setInterval(function () { pollDeposits().catch(function () {}); }, 45000).unref();
// Try to open ucghor's own payment system for this amount using the owner
// session: fetch the Add Money page, submit only the amount (never any
// PIN/OTP field), and return the gateway payment URL it redirects to.
// If that is not possible, fall back to the Add Money page itself.
async function ucghorPaymentUrl(amount) {
  // Amount selected on this site is auto-submitted into ucghor with the
  // owner session, so the user only sees the payment page itself (number +
  // Transaction ID submit on the gateway/ucghor page). PIN/OTP/TrxID fields
  // are never read, filled or submitted here. If a gateway URL cannot be
  // obtained, fall back clearly to the ucghor Add Money page.
  const fallback = function (note) {
    return { url: UCGHOR_ADD_MONEY_URL, via: 'addwallet-page', amountAutoFilled: false, fallback: true, note: note };
  };
  const cfg = supplierSettings();
  if (!cfg.cookie) return fallback('ucghor session বসানো নেই — Add Money পেজ খুলবে, ওখানে ৳' + amount + ' বসিয়ে পেমেন্ট করুন; পেমেন্টের পর Admin Approve লাগতে পারে');
  try {
    const page = await ucghorFetch('/profile/addwallet/', cfg.cookie);
    if ((page.status >= 300 && page.status < 400 && /login/i.test(page.location)) || (/continue with google/i.test(page.text) && !/logout|my orders/i.test(page.text))) {
      return fallback('ucghor session শেষ — Add Money পেজ খুলবে, ওখানে ৳' + amount + ' বসিয়ে পেমেন্ট করুন; পেমেন্টের পর Admin Approve লাগতে পারে');
    }
    const forms = page.text.match(/<form[\s\S]*?<\/form>/gi) || [];
    for (const form of forms) {
      if (!/(amount|addwallet|add-money|deposit|recharge)/i.test(form)) continue;
      const fields = new URLSearchParams();
      let hasAmount = false;
      (form.match(/<input[^>]*>/gi) || []).forEach(function (inp) {
        const nm = (inp.match(/name=["']([^"']+)["']/i) || [])[1];
        if (!nm || /password|pin|otp|trx|transaction/i.test(nm)) return;
        const type = ((inp.match(/type=["']([^"']+)["']/i) || [])[1] || '').toLowerCase();
        const val = (inp.match(/value=["']([^"']*)["']/i) || [])[1] || '';
        if (/amount|money|taka|tk/i.test(nm)) { fields.set(nm, String(amount)); hasAmount = true; }
        else if (type === 'radio' || type === 'checkbox') {
          // Payment-method choice only (bKash/Nagad/Rocket/wallet): pick the
          // first such option; never any credential field.
          if (/(pay|method|gateway|bkash|nagad|rocket)/i.test(nm + ' ' + val) && !fields.has(nm)) fields.set(nm, val);
        }
        else fields.set(nm, val);
      });
      if (!hasAmount) continue;
      (form.match(/<select[\s\S]*?<\/select>/gi) || []).forEach(function (sel) {
        const selName = (sel.match(/<select[^>]*name=["']([^"']+)["']/i) || [])[1];
        if (!selName || /password|pin|otp|trx|transaction/i.test(selName) || fields.has(selName)) return;
        const opts = sel.match(/<option[^>]*>[\s\S]*?<\/option>/gi) || [];
        const pick = opts.filter(function (o) { return /bkash|nagad|rocket|wallet/i.test(o); })[0] || opts[0];
        if (pick) { const v = (pick.match(/value=["']([^"']*)["']/i) || [])[1]; if (v !== undefined) fields.set(selName, v); }
      });
      let action = (form.match(/action=["']([^"']*)["']/i) || [])[1] || '/profile/addwallet/';
      if (action.startsWith('http') && !action.startsWith(UCGHOR_BASE)) continue;
      if (!action.startsWith('/')) action = '/' + action.replace(/^\.?\//, '');
      const res = await ucghorFetch(action, cfg.cookie, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': UCGHOR_ADD_MONEY_URL }, body: fields.toString() });
      const gateway = function (url) {
        return { url: url.replace(/&amp;/g, '&'), via: 'ucghor-gateway', amountAutoFilled: true, fallback: false,
          note: '৳' + amount + ' অটোমেটিক বসানো হয়েছে — শুধু নাম্বার আর Transaction ID দিয়ে পেমেন্ট শেষ করুন' };
      };
      if (res.location && /^https:\/\//i.test(res.location) && !/ucghor\.com\/(login|profile\/addwallet)/i.test(res.location)) return gateway(res.location);
      if (res.location && res.location.startsWith('/') && !/(login|addwallet)/i.test(res.location)) return gateway(UCGHOR_BASE + res.location);
      try {
        const j = JSON.parse(res.text);
        const ju = j.payment_url || j.paymentUrl || j.url || j.redirect || j.redirect_url || (j.data && (j.data.payment_url || j.data.url));
        if (ju && /^https:\/\//i.test(String(ju))) return gateway(String(ju));
      } catch (e) { /* not JSON */ }
      const link = (res.text.match(/href=["'](https:\/\/[^"']*(?:bkash|nagad|rocket|payment|checkout|gateway)[^"']*)["']/i) || [])[1]
        || (res.text.match(/(?:window\.location(?:\.href)?\s*=|location\.replace\()\s*["'](https:\/\/[^"']+)["']/i) || [])[1];
      if (link) return gateway(link);
      break;
    }
    return fallback('ucghor Add Money পেজ খুলবে — ওখানে ৳' + amount + ' বসিয়ে পেমেন্ট করুন');
  } catch (e) {
    return fallback('ucghor Add Money পেজ খুলবে — ওখানে ৳' + amount + ' বসিয়ে পেমেন্ট করুন');
  }
}
function supplierCost(order) {
  const key = String(order.productKey || '');
  const name = String(order.package || '');
  const map = supplierSettings().mapping;
  const mk = key + '|' + name;
  if (map[mk] && Number(map[mk].cost) > 0) return { cost: Number(map[mk].cost), productId: Number(map[mk].productId) || UCGHOR_PRODUCTS[key] || 0, label: String(map[mk].label || name) };
  const low = name.toLowerCase();
  if (key === 'wm' || ((key === 'uid') && /weekly|monthly/.test(low))) {
    const wm = low.match(/(\d+)\s*x\s*weekly/), mm = low.match(/(\d+)\s*x\s*monthly/);
    const w = wm ? Number(wm[1]) : (/weekly/.test(low) ? 1 : 0);
    const mo = mm ? Number(mm[1]) : (/monthly/.test(low) ? 1 : 0);
    if (!w && !mo) return null;
    return { cost: w * 158 + mo * 790, productId: 90, label: [w ? w + 'x Weekly' : '', mo ? mo + 'x Monthly' : ''].filter(Boolean).join(' + ') };
  }
  if (key === 'wl') {
    const lite = { 1: 40, 2: 79, 3: 118, 4: 160, 5: 196 };
    const m = low.match(/(\d+)\s*x/);
    const n = m ? Number(m[1]) : 1;
    return lite[n] ? { cost: lite[n], productId: 84, label: n + 'x Weekly Lite' } : null;
  }
  if (key === 'lu') {
    if (/full|bundle/.test(low)) return { cost: 399, productId: 110, label: 'Level Up Pass Bundle' };
    const lv = { 6: 40, 10: 75, 15: 110, 20: 150, 25: 190, 30: 225 };
    const m = low.match(/level\s*(\d+)/) || low.match(/(\d+)/);
    if (m && lv[m[1]]) return { cost: lv[m[1]], productId: 110, label: 'Level ' + m[1] };
    return null;
  }
  const table = UCGHOR_COSTS[key];
  if (!table) return null;
  const nums = (name.replace(/,/g, '').match(/\d+/g) || []).map(Number);
  for (const n of nums) if (table[n]) return { cost: table[n], productId: UCGHOR_PRODUCTS[key], label: n + ' Diamond' };
  return null;
}
function supplierLog(order, state, msg) {
  order.supplier = order.supplier || { log: [] };
  order.supplier.state = state;
  order.supplier.log = order.supplier.log || [];
  order.supplier.log.unshift({ at: new Date().toISOString(), state: state, msg: String(msg || '').slice(0, 300) });
  order.supplier.log = order.supplier.log.slice(0, 20);
  saveUsers();
}
// Owner rule: a diamond order that confirmedly cannot be bought/delivered
// from ucghor is auto-cancelled and the full amount refunded to that user's
// site wallet exactly once (refunded flag), with log + user-visible state.
// Uncertain supplier responses never reach here: they stay Pending manual.
function cancelOrderRefund(u, order, reason) {
  if (!u || !order || order.status === 'Completed') return false;
  if (order.status === 'Cancelled') return !!order.refunded;
  const paid = order.pay === 'Wallet Pay' || order.paymentStatus === 'Paid';
  const amount = Math.round(Number(order.price || 0) * 100) / 100;
  order.status = 'Cancelled';
  order.cancelReason = String(reason || 'ucghor থেকে ডেলিভারি হয়নি').slice(0, 300);
  order.updated = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' });
  if (paid && !order.refunded && amount > 0) {
    order.refunded = true;
    order.refundAmount = amount;
    order.refundedAt = new Date().toISOString();
    u.balance = Math.round(((u.balance || 0) + amount) * 100) / 100;
    u.transactions = u.transactions || [];
    u.transactions.unshift({ number: order.id, amount: amount, status: 'Order Refund (Cancelled)', date: order.updated });
  }
  supplierLog(order, 'cancelled_refunded', 'অর্ডার Cancel হয়েছে — ' + order.cancelReason
    + (order.refunded ? '; পুরো ৳' + amount + ' ইউজারের ওয়ালেটে refund হয়েছে' : '; পেমেন্ট নেওয়া হয়নি, refund লাগেনি'));
  saveUsers();
  return true;
}
async function ucghorFetch(pathname, cookie, opts) {
  opts = opts || {};
  cookie = normalizeSessionCookie(cookie);
  const r = await fetch(UCGHOR_BASE + pathname, {
    method: opts.method || 'GET',
    headers: Object.assign({ 'User-Agent': 'Mozilla/5.0 BD-Rubel-TopUp', 'Accept': 'text/html,application/json', 'Cookie': cookie }, opts.headers || {}),
    body: opts.body, redirect: 'manual', signal: AbortSignal.timeout(25000)
  });
  const text = await r.text().catch(function () { return ''; });
  return { status: r.status, location: r.headers.get('location') || '', text: text.slice(0, 400000) };
}
async function processSupplierOrder(u, order) {
  try {
    const cfg = supplierSettings();
    if (!cfg.enabled || order.status !== 'Pending' || order.deliveryType === 'code' || !order.playerId) return;
    if (order.pay !== 'Wallet Pay' && order.paymentStatus !== 'Paid') return;
    if (order.supplier && order.supplier.submittedUncertain) {
      supplierLog(order, 'uncertain_manual', 'আগের ucghor উত্তর অনিশ্চিত — double-buy এড়াতে auto আবার কেনা বন্ধ, অর্ডার Pending আছে। ucghor-এ ডেলিভারি হয়নি নিশ্চিত হলে Admin Cancel করুন (refund হবে) বা যাচাই করে Auto Retry-তে force দিন');
      return;
    }
    const m = supplierCost(order);
    if (!m) { cancelOrderRefund(u, order, 'এই প্যাকেজ ucghor-এ নেই/কেনা যায় না'); return; }
    order.supplier = order.supplier || { log: [] };
    order.supplier.cost = m.cost; order.supplier.profit = Math.round((Number(order.price) - m.cost) * 100) / 100;
    order.supplier.supplierPackage = m.label;
    if (order.supplier.profit < cfg.minProfit) {
      supplierLog(order, 'blocked_loss', 'লস হবে: sell ৳' + order.price + ' − ucghor cost ৳' + m.cost + ' = profit ৳' + order.supplier.profit + ' (min ৳' + cfg.minProfit + ') — auto কেনা হয়নি, দাম বাড়ান বা manual করুন');
      return;
    }
    if (cfg.walletBalance !== null && cfg.walletBalance < m.cost) {
      supplierLog(order, 'wallet_low', 'ucghor wallet balance কম (৳' + cfg.walletBalance + ' < ৳' + m.cost + ') — wallet-এ টাকা ভরুন');
      return;
    }
    if (!cfg.cookie) { supplierLog(order, 'queued_no_session', 'ucghor session বসানো হয়নি — Admin → Auto Top-Up (ucghor)-এ session বসান, অর্ডার queue-তে আছে'); return; }
    order.supplier.attempts = (order.supplier.attempts || 0) + 1;
    supplierLog(order, 'buying', 'ucghor থেকে ' + m.label + ' (৳' + m.cost + ') UID ' + order.playerId + '-এ কেনার চেষ্টা চলছে');
    const page = await ucghorFetch('/topup/' + m.productId + '/', cfg.cookie);
    if (page.status >= 300 && page.status < 400 && /login/i.test(page.location)) {
      supplierLog(order, 'session_invalid', 'ucghor session শেষ/ভুল — আবার login করে নতুন session বসান'); return;
    }
    if (/please login to purchase|continue with google/i.test(page.text) && !/wallet|logout|my orders/i.test(page.text)) {
      supplierLog(order, 'session_invalid', 'ucghor login পাওয়া যায়নি — session আবার বসান'); return;
    }
    // Find a purchase form containing a player-id-like field; submit wallet pay only.
    const forms = page.text.match(/<form[\s\S]*?<\/form>/gi) || [];
    let done = false, failConfirmed = false, lastMsg = 'ucghor পেজে কেনার form পাওয়া যায়নি';
    for (const form of forms) {
      if (!/(player|uid|idcode|game_id)/i.test(form)) continue;
      const actionM = form.match(/action=["']([^"']*)["']/i);
      let action = actionM ? actionM[1] : '/topup/' + m.productId + '/';
      if (action.startsWith('http') && !action.startsWith(UCGHOR_BASE)) continue;
      if (!action.startsWith('/')) action = '/' + action.replace(/^\.?\//, '');
      const fields = new URLSearchParams();
      const inputs = form.match(/<input[^>]*>/gi) || [];
      let hasUid = false;
      inputs.forEach(function (inp) {
        const nm = (inp.match(/name=["']([^"']+)["']/i) || [])[1];
        if (!nm) return;
        const val = (inp.match(/value=["']([^"']*)["']/i) || [])[1] || '';
        if (/(player|uid|idcode|game_id)/i.test(nm)) { fields.set(nm, order.playerId); hasUid = true; }
        else if (!/password|pin|otp/i.test(nm)) fields.set(nm, val);
      });
      if (!hasUid) continue;
      // select package option whose text/value matches label or cost
      const opts = form.match(/<option[^>]*>[\s\S]*?<\/option>/gi) || [];
      const selName = (form.match(/<select[^>]*name=["']([^"']+)["']/i) || [])[1];
      if (selName && opts.length) {
        const want = opts.filter(function (o) { return o.replace(/<[^>]+>/g, '').replace(/,/g, '').indexOf(String(m.label).replace(/ Diamond/i, '')) !== -1 || o.indexOf(String(m.cost)) !== -1; })[0];
        if (want) { const v = (want.match(/value=["']([^"']*)["']/i) || [])[1]; if (v !== undefined) fields.set(selName, v); }
      }
      fields.set('payment_method', 'wallet'); fields.set('pay', 'wallet');
      const res = await ucghorFetch(action, cfg.cookie, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': UCGHOR_BASE + '/topup/' + m.productId + '/' }, body: fields.toString() });
      const body = res.text.toLowerCase();
      if (/(order|topup|top-up)[^<]{0,80}(success|successful|completed|done)|successfully|payment successful/.test(body)) { done = true; break; }
      // Confirmed failure / no delivery -> auto-cancel + full refund once.
      if (/insufficient|not enough balance|wallet.*(empty|balance.*low)|invalid (uid|player|id)|player (id )?(not found|invalid)|uid (not found|invalid)|out of stock|package (not available|unavailable)|product (not available|unavailable)|order (failed|cancelled|canceled|rejected)|topup failed|top-up failed|payment failed|delivery failed|unsuccessful/.test(body)) {
        failConfirmed = true;
        lastMsg = 'ucghor থেকে কেনা/ডেলিভারি হয়নি (নিশ্চিত ব্যর্থ, HTTP ' + res.status + ')';
        break;
      }
      // Anything else is uncertain: no refund, no double-buy, Pending manual.
      order.supplier.submittedUncertain = true;
      lastMsg = 'ucghor উত্তর নিশ্চিত নয় (HTTP ' + res.status + ') — refund হয়নি, অর্ডার Pending আছে manual যাচাইয়ের জন্য, double order এড়াতে auto retry বন্ধ';
      break;
    }
    if (done) {
      order.status = 'Completed';
      order.updated = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' });
      const sd = supplierDb();
      if (Number.isFinite(Number(sd.walletBalance))) sd.walletBalance = Math.round((Number(sd.walletBalance) - m.cost) * 100) / 100;
      if (Number.isFinite(Number(sd.depositWatermark))) sd.depositWatermark = Math.round((Number(sd.depositWatermark) - m.cost) * 100) / 100;
      supplierWalletLog('ucghor wallet থেকে ৳' + m.cost + ' খরচ, বাকি ৳' + (Number.isFinite(Number(sd.walletBalance)) ? sd.walletBalance : '?'));
      supplierLog(order, 'delivered', 'ucghor থেকে auto top-up সম্পন্ন, UID ' + order.playerId);
    } else if (failConfirmed) {
      cancelOrderRefund(u, order, lastMsg);
    } else {
      supplierLog(order, order.supplier.submittedUncertain ? 'uncertain_manual' : 'manual_fallback', lastMsg + ' — অর্ডার Pending আছে, manual Approve/Cancel করুন');
    }
  } catch (e) {
    try { supplierLog(order, 'manual_fallback', 'Auto top-up হয়নি (নিশ্চিত ব্যর্থ নয়): ' + String(e && e.message || e).slice(0, 160) + ' — refund হয়নি, অর্ডার Pending আছে, manual Approve/Cancel করুন'); } catch (x) {}
  }
}
function queueSupplier(u, order) {
  if (!supplierSettings().enabled) return;
  setImmediate(function () { processSupplierOrder(u, order); });
}

function allPackages() {
  const out = [];
  PRODUCTS.forEach(function (p) {
    builtinPackages(p.key).forEach(function (x) { if (x.supplierOn !== false) out.push(x); });
  });
  sectionList().forEach(function (x) { if (x.enabled) x.packages.forEach(function (pk) { if (packageOn(x.id, pk.name)) out.push(pk); }); });
  return out;
}

const storage = { mode: USE_GH ? 'github' : 'local', ok: !USE_GH, error: null, repo: GH_REPO, branch: GH_BRANCH };
const shas = {};
let chain = Promise.resolve();
function enqueue(fn) { const run = chain.then(fn); chain = run.catch(function () {}); return run; }

function encPath(p) { return p.split('/').map(encodeURIComponent).join('/'); }
function contentsUrl(p) { return '/repos/' + GH_REPO + '/contents/' + encPath(p); }

async function gh(method, urlPath, body, accept) {
  const headers = {
    'Authorization': 'Bearer ' + GH_TOKEN,
    'Accept': accept || 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'ffx-admin'
  };
  if (body) headers['Content-Type'] = 'application/json';
  try {
    return await fetch(GH_API + urlPath, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  } catch (e) {
    throw new Error('GitHub এর সাথে যোগাযোগ করা যাচ্ছে না, একটু পরে আবার চেষ্টা করুন');
  }
}

function ghErr(status) {
  if (status === 401) return new Error('GitHub টোকেন (FFX-G) ঠিক নেই বা মেয়াদ শেষ');
  if (status === 403) return new Error('GitHub: অনুমতি নেই বা রেট লিমিট। টোকেনে Contents → Read and write দিন');
  if (status === 404) return new Error('GitHub: repo (' + GH_REPO + ') পাওয়া যায়নি বা টোকেনের এই repo তে অ্যাক্সেস নেই');
  return new Error('GitHub সমস্যা (' + status + ')');
}

async function ensureBranch() {
  const b = await gh('GET', '/repos/' + GH_REPO + '/branches/' + encodeURIComponent(GH_BRANCH));
  if (b.ok) return;
  if (b.status !== 404) throw ghErr(b.status);

  const rp = await gh('GET', '/repos/' + GH_REPO);
  if (!rp.ok) throw ghErr(rp.status);
  const def = (await rp.json()).default_branch;
  const ref = await gh('GET', '/repos/' + GH_REPO + '/git/ref/heads/' + encodeURIComponent(def));
  if (!ref.ok) throw ghErr(ref.status);
  const sha = (await ref.json()).object.sha;
  const mk = await gh('POST', '/repos/' + GH_REPO + '/git/refs', { ref: 'refs/heads/' + GH_BRANCH, sha: sha });
  if (!mk.ok && mk.status !== 422) throw ghErr(mk.status);
}

async function ghPut(p, buf, msg) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const body = { message: msg, content: buf.toString('base64'), branch: GH_BRANCH };
    if (shas[p]) body.sha = shas[p];
    const r = await gh('PUT', contentsUrl(p), body);
    if (r.ok) { shas[p] = (await r.json()).content.sha; return; }
    if (attempt === 0 && (r.status === 409 || r.status === 422)) {
      const g = await gh('GET', contentsUrl(p) + '?ref=' + encodeURIComponent(GH_BRANCH));
      if (g.ok) shas[p] = (await g.json()).sha; else delete shas[p];
      continue;
    }
    throw ghErr(r.status);
  }
  throw new Error('GitHub এ সেভ করা যায়নি, আবার চেষ্টা করুন');
}

async function ghDelete(p, msg) {
  const g = await gh('GET', contentsUrl(p) + '?ref=' + encodeURIComponent(GH_BRANCH));
  if (g.status === 404) return;
  if (!g.ok) throw ghErr(g.status);
  const sha = (await g.json()).sha;
  const r = await gh('DELETE', contentsUrl(p), { message: msg, sha: sha, branch: GH_BRANCH });
  delete shas[p];
  if (!r.ok && r.status !== 404) throw ghErr(r.status);
}

async function ghDownload(p) {
  const r = await gh('GET', contentsUrl(p) + '?ref=' + encodeURIComponent(GH_BRANCH), null, 'application/vnd.github.raw+json');
  if (!r.ok) throw ghErr(r.status);
  return Buffer.from(await r.arrayBuffer());
}

let retryTimer = null;
async function initStorage() {
  loadLocal();
  loadLocalUsers();
  if (!USE_GH) return;
  if (!GH_REPO) {
    storage.ok = false;
    storage.error = 'repo নাম পাওয়া যায়নি। Render Environment এ FFX-REPO = username/repo দিন';
    return;
  }
  try {
    await ensureBranch();
    await loadRemoteUsers();
    const r = await gh('GET', contentsUrl(GH_DIR + '/config.json') + '?ref=' + encodeURIComponent(GH_BRANCH));
    if (r.ok) {
      const j = await r.json();
      shas[GH_DIR + '/config.json'] = j.sha;
      const remote = JSON.parse(Buffer.from(j.content, 'base64').toString('utf8'));
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      const remoteFiles = uploadedFiles(remote);
      for (const n of remoteFiles) {
        if (typeof n === 'string' && SAFE_FILE.test(n) && !fs.existsSync(path.join(UPLOAD_DIR, n))) {
          fs.writeFileSync(path.join(UPLOAD_DIR, n), await ghDownload(GH_DIR + '/uploads/' + n));
        }
      }
      writeLocalConfig(remote);
      loadLocal();
    } else if (r.status === 404) {

      if (Object.keys(config).some(function (k) { return config[k]; })) {
        await enqueue(async function () {
          const localFiles = uploadedFiles(config);
          for (const n of localFiles) {
            await ghPut(GH_DIR + '/uploads/' + n, fs.readFileSync(path.join(UPLOAD_DIR, n)), 'Initial sync');
          }
          await ghPut(GH_DIR + '/config.json', Buffer.from(JSON.stringify(config, null, 2)), 'Initial sync');
        });
      }
    } else {
      throw ghErr(r.status);
    }
    storage.ok = true;
    storage.error = null;
  } catch (e) {
    storage.ok = false;
    storage.error = e.message || 'GitHub সংযোগ হয়নি';
    console.log('GitHub init error:', storage.error);
    if (!retryTimer) {
      retryTimer = setTimeout(function () { retryTimer = null; ready = initStorage(); }, 30000);
      retryTimer.unref();
    }
  }
}

async function commit(next, msg, add, del) {
  if (USE_GH && !storage.ok) throw new Error('GitHub এর সাথে এখনো সংযোগ হয়নি। উপরের "আবার চেষ্টা করুন" চাপুন।');
  if (USE_GH) {
    await enqueue(async function () {
      const done = [];
      try {
        for (const f of add) { await ghPut(GH_DIR + '/uploads/' + f.name, f.buf, msg); done.push(f.name); }
        await ghPut(GH_DIR + '/config.json', Buffer.from(JSON.stringify(next, null, 2)), msg);
      } catch (e) {
        for (const n of done) { try { await ghDelete(GH_DIR + '/uploads/' + n, 'Rollback'); } catch (_) {} }
        throw e;
      }
    });
  }
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  add.forEach(function (f) { fs.writeFileSync(path.join(UPLOAD_DIR, f.name), f.buf); });
  writeLocalConfig(next);
  config = next;
  cfgVersion++;
  renderCache = null;
  del.forEach(function (n) {
    removeUpload(n);
    if (USE_GH) enqueue(function () { return ghDelete(GH_DIR + '/uploads/' + n, 'Remove old image'); }).catch(function () {});
  });
}

let ready = initStorage();

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function packagesHtml(list) {
  // Only ucghor packages stay ON for users; OFF packages are hidden here
  // (Admin still sees them) and ordering them is blocked server-side.
  const on = (list || []).filter(function (p) { return p.supplierOn !== false; });
  if (!on.length) return '        <button type="button" class="pk" disabled style="opacity:.55;cursor:not-allowed"><span>আপাতত বন্ধ আছে</span><b>OFF</b></button>';
  return on.map(function (p) {
    return '        <button type="button" class="pk" data-name="' + esc(p.name) + '" data-price="' + esc(p.price) +
      '"><span>' + esc(p.label) + '</span><b>BDT ' + esc(p.price) + '</b></button>';
  }).join('\n');
}

function unesc(s) { return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'); }
function stripTags(s) { return String(s).replace(/<[^>]+>/g, ''); }
function jsStr(s) { return JSON.stringify(String(s)).replace(/</g, '\\u003c'); }
function parseDefaults(html) {
  const out = {};
  PRODUCTS.forEach(function (p) {
    const d = { name: '', title: '', pill: '', packages: [], rules: [] };
    const cm = html.match(new RegExp('data-open="' + p.hash + '"[^>]*>[\\s\\S]*?<p>([\\s\\S]*?)</p>'));
    if (cm) d.name = unesc(stripTags(cm[1])).trim();
    const s = html.indexOf('<main class="wrap" id="' + p.view + '"');
    const e = s < 0 ? -1 : html.indexOf('</main>', s);
    if (s >= 0 && e > s) {
      const seg = html.slice(s, e);
      let m = seg.match(/<h1>([\s\S]*?)<\/h1>/); if (m) d.title = unesc(stripTags(m[1])).trim();
      m = seg.match(/<span class="pv-pill">(?:<svg[\s\S]*?<\/svg>)?([\s\S]*?)<\/span>/); if (m) d.pill = unesc(m[1]).trim();
      const gm = p.grid && seg.match(new RegExp('<div class="pk-grid" id="' + p.grid + '">([\\s\\S]*?)</div>'));
      if (gm) {
        const re = /<button[^>]*class="pk"[^>]*data-name="([^"]*)"[^>]*data-price="([^"]*)"[^>]*>\s*<span>([\s\S]*?)<\/span>/g; let b;
        while ((b = re.exec(gm[1]))) d.packages.push({ label: unesc(b[3]).trim(), name: unesc(b[1]), price: Number(b[2]) });
      }
      const rm = seg.match(/<ul class="rl">([\s\S]*?)<\/ul>/);
      if (rm) { const re = /<li>([\s\S]*?)<\/li>/g; let b; while ((b = re.exec(rm[1]))) d.rules.push(unesc(stripTags(b[1])).trim()); }
    }
    out[p.key] = d;
  });
  return out;
}
let defCache = { mtime: 0, v: null };
function getDefaults() {
  try {
    const f = path.join(ROOT_DIR, 'FFX.html');
    const st = fs.statSync(f);
    if (!defCache.v || defCache.mtime !== st.mtimeMs) defCache = { mtime: st.mtimeMs, v: parseDefaults(fs.readFileSync(f, 'utf8')) };
    return defCache.v;
  } catch (e) { return {}; }
}

function applyProducts(html) {
  const P = config.prod || {};
  PRODUCTS.forEach(function (p) {
    const c = P[p.key] || {};
    if (c.name) html = html.replace(new RegExp('(data-open="' + p.hash + '"[^>]*>[\\s\\S]*?<p>)[\\s\\S]*?(</p>)'), function (m, a, b) { return a + esc(c.name) + b; });
    const s = html.indexOf('<main class="wrap" id="' + p.view + '"');
    const e = s < 0 ? -1 : html.indexOf('</main>', s);
    if (s < 0 || e < 0) return;
    let seg = html.slice(s, e);
    if (c.title) seg = seg.replace(/(<h1>)[\s\S]*?(<\/h1>)/, function (m, a, b) { return a + esc(c.title) + b; });
    if (c.pill) seg = seg.replace(/(<span class="pv-pill">(?:<svg[\s\S]*?<\/svg>)?)[\s\S]*?(<\/span>)/, function (m, a, b) { return a + esc(c.pill) + b; });
    if (p.grid) seg = seg.replace(new RegExp('(<div class="pk-grid" id="' + p.grid + '">)[\\s\\S]*?(</div>)'), function (m, a, b) { return a + '\n' + packagesHtml(builtinPackages(p.key)) + '\n      ' + b; });
    if (c.rules) seg = seg.replace(/(<ul class="rl">)[\s\S]*?(<\/ul>)/, function (m, a, b) { return a + '\n' + c.rules.map(function (r) { return '        <li>' + esc(r) + '</li>'; }).join('\n') + '\n      ' + b; });
    html = html.slice(0, s) + seg + html.slice(e);
  });
  return html;
}

function applyCustomSections(html, inj) {
  // Same ucghor rule for custom sections: a package with no ucghor mapping
  // stays OFF for users (Admin sees it and can force it ON); a section with
  // no ON package is not shown to users at all.
  const secs = sectionList().filter(function (x) { return x.enabled; })
    .map(function (x) { return { sec: x, pkgs: x.packages.filter(function (pk) { return packageOn(x.id, pk.name); }) }; })
    .filter(function (e) { return e.pkgs.length; });
  if (!secs.length) return html;
  inj.push('window.__CUSTOM_SECTIONS = ' + JSON.stringify(secs.map(function (e) {
    const x = e.sec, vid = sectionVideo(x);
    return { id: x.id, name: x.name, title: x.title, pill: x.pill, image: sectionImgSrc(x), delivery: x.delivery || 'manual', uidRequired: x.uidRequired === undefined ? x.delivery !== 'code' : !!x.uidRequired,
      videoOn: vid.videoOn, videoBtnTitle: vid.videoBtnTitle, videoLinks: vid.videoLinks,
      packages: e.pkgs.map(function (pk) {
        const on = pkgStockOn(x, pk);
        const m = supplierCost({ productKey: x.id, package: pk.name });
        return { id: pk.id, label: pk.label, name: pk.name, price: m ? m.cost + SUPPLIER_PROFIT : pk.price, stockBox: on,
          stock: on ? stockCount(x.id, pk.id) : null };
      }), rules: x.rules };
  })).replace(/</g, '\\u003c') + ';');
  return html;
}

function applyHeadings(html) {
  const startMark = '<div class="sec"><h2><em>';
  const start = html.indexOf(startMark);
  if (start < 0) return html;
  const end = html.indexOf('</main>', start);
  if (end < 0) return html;
  const region = html.slice(start, end);
  const builtin = {};
  PRODUCTS.forEach(function (p) {
    const m = region.match(new RegExp('<a class="card" href="#' + p.hash + '" data-open="' + p.hash + '">[\\s\\S]*?</a>'));
    if (m) builtin[p.key] = '    ' + m[0];
  });
  const secs = {};
  sectionList().forEach(function (x) { if (x.enabled && x.packages.some(function (pk) { return packageOn(x.id, pk.name); })) secs[x.id] = x; });
  const cardFor = function (r) {
    if (r.indexOf('prod:') === 0) {
      const k = r.slice(5);
      // Hide a built-in card whose packages are all OFF (not on ucghor).
      if (k !== 'uc' && !builtinPackages(k).some(function (pk) { return pk.supplierOn !== false; })) return '';
      return builtin[k] || '';
    }
    const x = secs[r.slice(4)];
    if (!x) return '';
    const vid = sectionVideo(x);
    const card = '<a class="card" href="#sec-' + x.id + '" data-open="sec-' + x.id + '"><div class="thumb ph"><img src="' + esc(sectionImgSrc(x)) + '" alt="' + esc(x.name) + '" loading="lazy" decoding="async"></div><p>' + esc(x.name) + '</p></a>';
    if (!(vid.videoOn && vid.videoLinks.length)) return '    ' + card;
    return '    <div class="card-wrap">' + card + '<button type="button" class="sec-video" data-sec-video="' + esc(x.id) + '">▶ ' + esc(vid.videoBtnTitle || 'টপ আপ ভিডিও সেটআপ') + '</span></button></div>';
  };
  const groupHtml = function (title, cards) {
    return '  <div class="sec"><h2><em>' + esc(title) + '</em></h2></div>\n  <div class="grid">\n' + cards.join('\n') + '\n  </div>';
  };
  // Fixed home order (owner rule): every product/heading group first, then the
  // UID Checker heading+card, then Latest 5 Orders (appended right after this
  // region by applyLatestOrders). Admin assignments/order are kept for all
  // other groups; only prod:uc is pulled out of wherever it was assigned and
  // rendered in its fixed second-last spot. Saved config is not changed, so
  // Admin heading editing keeps working exactly as before.
  const allHeadings = effectiveHeadings();
  let uidTitle = (config.texts && config.texts.sec2) || 'UID CHECKER';
  allHeadings.forEach(function (h) {
    if (h.items.indexOf('prod:uc') !== -1 && (h.items.length === 1 || h.id === 'uid-checker')) uidTitle = h.title;
  });
  const groups = allHeadings.filter(function (h) { return h.enabled; }).map(function (h) {
    const cards = h.items.filter(function (r) { return r !== 'prod:uc'; }).map(cardFor).filter(Boolean);
    if (!cards.length) return '';
    return groupHtml(h.title, cards);
  }).filter(Boolean);
  if (builtin.uc) groups.push(groupHtml(uidTitle, [builtin.uc]));
  return html.slice(0, start) + groups.join('\n\n') + '\n\n' + html.slice(end);
}
function applyTexts(html, inj) {
  const T = config.texts || {};
  if (T.siteName) {
    const v = esc(T.siteName);
    html = html.split('<title>Nickname</title>').join('<title>' + v + '</title>')
      .split('data-site-name>Nickname<').join('data-site-name>' + v + '<')
      .split('alt="Nickname"').join('alt="' + v + '"')
      .split("(typeof website_name !== 'undefined'").join("(window.__SITE ? window.__SITE : typeof website_name !== 'undefined'");
    inj.push('window.__SITE = ' + jsStr(T.siteName) + ';');
  }
  if (T.pop) {
    html = html.split("(typeof notification_text !== 'undefined'").join("(window.__POP ? window.__POP : typeof notification_text !== 'undefined'");
    inj.push('window.__POP = ' + jsStr(T.pop) + ';');
    html = html.replace(/(<p id="popText">)[\s\S]*?(<\/p>)/, function (m, a, b) { return a + esc(T.pop).split(/\r?\n/).join('<br>') + b; });
  }
  TEXTS.forEach(function (t) {
    if (!T[t.id] || t.id === 'siteName' || t.id === 'pop' || t.id === 'playUrl') return;
    const w = t.wrap || ['>', '<'];
    html = html.split(w[0] + t.def + w[1]).join(w[0] + esc(T[t.id]) + w[1]);
  });
  if (T.hours) html = html.split(TEXTS.filter(function (t) { return t.id === 'hours'; })[0].def).join(esc(T.hours));
  if (T.playUrl) html = html.replace('<a class="play" href="#">', '<a class="play" href="' + esc(T.playUrl) + '" target="_blank" rel="noopener noreferrer">');
  return html;
}


const SITE_URL = 'https://bdrubeltopup.cyou/';
const ROBOTS_TXT = 'User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ' + SITE_URL + 'sitemap.xml\n';
const SITEMAP_XML = '<?xml version="1.0" encoding="UTF-8"?>\n'
  + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
  + '  <url>\n    <loc>' + SITE_URL + '</loc>\n    <lastmod>2026-12-22</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n';

function applySeo(html) {
  const title = 'BD Rubel Top Up | Free Fire Diamond Top Up in Bangladesh';
  const description = 'BD Rubel Top Up (BDRubelTopUp) — Free Fire Diamond Top Up and Diamond Top Up in Bangladesh. FF Top Up, UID top-up, weekly/monthly packages, FF likes and more, with easy ordering and support.';
  const keywords = 'BD Rubel Top Up, BDRubelTopUp, BD Rubel Topup, FF, Top Up, Free Fire Diamond Top Up, Diamond Top Up, FF Diamond Top Up, Free Fire top up Bangladesh, FF UID top up, diamond top up BD, weekly monthly top up, FF likes';
  const image = SITE_URL + 'Main%20logo.jpg';
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': SITE_URL + '#website',
        url: SITE_URL,
        name: 'BD Rubel Top Up',
        alternateName: ['BDRubelTopUp', 'BD Rubel Topup', 'bdrubeltopup', 'BD Rubel Top Up'],
        description: description,
        inLanguage: ['bn-BD', 'en']
      },
      {
        '@type': 'Organization',
        '@id': SITE_URL + '#organization',
        url: SITE_URL,
        name: 'BD Rubel Top Up',
        alternateName: ['BDRubelTopUp', 'BD Rubel Topup'],
        logo: image,
        sameAs: ['https://t.me/bdrubeltopup', 'https://www.youtube.com/@bdrubeltopup']
      },
      {
        '@type': 'WebPage',
        '@id': SITE_URL + '#webpage',
        url: SITE_URL,
        name: title,
        description: description,
        isPartOf: { '@id': SITE_URL + '#website' },
        about: { '@id': SITE_URL + '#organization' },
        inLanguage: ['bn-BD', 'en']
      }
    ]
  };
  const head = '<!-- BD Rubel Top Up SEO -->\n'
    + '<title>' + title + '</title>\n'
    + '<meta name="description" content="' + description + '">\n'
    + '<meta name="keywords" content="' + keywords + '">\n'
    + '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">\n'
    + '<meta name="author" content="BD Rubel Top Up">\n'
    + '<link rel="canonical" href="' + SITE_URL + '">\n'
    + '<meta property="og:type" content="website">\n'
    + '<meta property="og:locale" content="bn_BD">\n'
    + '<meta property="og:site_name" content="BD Rubel Top Up">\n'
    + '<meta property="og:title" content="' + title + '">\n'
    + '<meta property="og:description" content="' + description + '">\n'
    + '<meta property="og:url" content="' + SITE_URL + '">\n'
    + '<meta property="og:image" content="' + image + '">\n'
    + '<meta property="og:image:alt" content="BD Rubel Top Up logo">\n'
    + '<meta name="twitter:card" content="summary_large_image">\n'
    + '<meta name="twitter:title" content="' + title + '">\n'
    + '<meta name="twitter:description" content="' + description + '">\n'
    + '<meta name="twitter:image" content="' + image + '">\n'
    + '<script type="application/ld+json">' + JSON.stringify(ld).replace(/</g, '\\u003c') + '</script>\n'
    + '<style>.sec h1{font-size:21px;font-weight:800;letter-spacing:-.5px;margin:0}.sec h1 em{font-style:normal;background:linear-gradient(90deg,#3b82f6,#2563eb);-webkit-background-clip:text;background-clip:text;color:transparent}</style>\n';
  html = html
    .replace(/<title>[\s\S]*?<\/title>\s*/i, '')
    .replace(/<meta\s+name="(?:description|keywords|robots|author)"[^>]*>\s*/gi, '')
    .replace(/<meta\s+name="twitter:[^"]*"[^>]*>\s*/gi, '')
    .replace(/<meta\s+property="og:[^"]*"[^>]*>\s*/gi, '')
    .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '');
  if (html.indexOf('</head>') >= 0) html = html.replace('</head>', head + '</head>');
  html = html.split('document.title = siteName;').join('document.title = ' + JSON.stringify(title) + ';');
  html = html.split('alt="Nickname"').join('alt="BD Rubel Top Up"');
  html = html.replace('<a class="logo" href="#">', '<a class="logo" href="#" aria-label="BD Rubel Top Up — Free Fire Diamond Top Up in Bangladesh">');
  // First home heading becomes the page H1, keeping the exact same visual style.
  html = html.replace('<div class="sec"><h2><em>', '<div class="sec"><h1><em>');
  const h1Close = html.indexOf('</em></h2></div>');
  if (h1Close >= 0) html = html.slice(0, h1Close) + '</em></h1></div>' + html.slice(h1Close + '</em></h2></div>'.length);
  // One visible, natural brand line in the footer (no hidden keyword text).
  if (html.indexOf('class="seo-brand"') < 0) {
    html = html.replace('<p class="copy">',
      '<p class="seo-brand" style="text-align:center;font-size:12.5px;line-height:1.6;color:#666b85;margin:0 0 6px">'
      + '<strong>BD Rubel Top Up</strong> (BDRubelTopUp) — Free Fire Diamond Top Up and Diamond Top Up in Bangladesh: FF Top Up, UID top-up, weekly/monthly packages and FF likes.</p>\n    <p class="copy">');
  }
  return html;
}

function applyLatestOrders(html) {
  const css = '<style>'
    + '.latest-orders{--lo-blue:#2563eb;--lo-blue2:#3b82f6;position:relative;box-sizing:border-box;width:100%;max-width:100%;min-width:0;margin:12px 0 2px;padding:9px;border-radius:16px;overflow:hidden;background:linear-gradient(145deg,#fff 0%,#eef5ff 58%,#dbeafe 100%);border:1px solid #c9daff;box-shadow:0 4px 0 #111827,0 14px 24px -16px rgba(37,99,235,.75);transform:perspective(900px) rotateX(1.2deg);transform-style:preserve-3d;animation:loFloat 5s ease-in-out infinite}'
    + '.latest-orders:before{content:"";position:absolute;inset:-45% -20%;background:linear-gradient(115deg,transparent 42%,rgba(255,255,255,.72) 50%,transparent 58%);transform:translateX(-65%) rotate(4deg);animation:loShine 4.8s ease-in-out infinite;pointer-events:none}'
    + '@keyframes loFloat{0%,100%{transform:perspective(900px) rotateX(1.2deg) translateY(0)}50%{transform:perspective(900px) rotateX(-.6deg) translateY(-3px)}}'
    + '@keyframes loShine{0%,55%{transform:translateX(-65%) rotate(4deg)}85%,100%{transform:translateX(65%) rotate(4deg)}}'
    + '.lo-head{position:relative;display:flex;align-items:center;gap:7px;min-width:0;transform:translateZ(24px)}'
    + '.lo-ic{width:28px;height:28px;flex:0 0 28px;border-radius:9px;background:linear-gradient(135deg,var(--lo-blue2),#1d4ed8);color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;box-shadow:0 3px 0 #111827,0 8px 14px -8px rgba(37,99,235,.9);transform:rotate(-4deg)}'
    + '.lo-head h2{margin:0;font-size:15px;line-height:1.1;color:#0f172a;letter-spacing:-.3px}'
    + '.lo-live{margin-top:1px;color:var(--lo-blue);font-weight:800;font-size:9.5px;text-transform:uppercase;letter-spacing:.7px;animation:loLivePulse 1.5s ease-in-out infinite}.lo-live i{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--lo-blue);margin-right:6px;box-shadow:0 0 0 0 rgba(37,99,235,.55);animation:loPulse 1.5s infinite}'
    + '@keyframes loPulse{70%{box-shadow:0 0 0 7px rgba(37,99,235,0)}100%{box-shadow:0 0 0 0 rgba(37,99,235,0)}}'
    + '@keyframes loLivePulse{0%,100%{opacity:.72;text-shadow:0 0 0 rgba(37,99,235,0)}50%{opacity:1;text-shadow:0 0 9px rgba(37,99,235,.65)}}'
    + '.lo-refresh{margin-left:auto;width:28px;height:28px;flex:0 0 28px;border-radius:50%;border:1px solid #c9daff;background:#fff;color:var(--lo-blue);font-size:15px;cursor:pointer;box-shadow:0 3px 0 #111827;transition:.2s}.lo-refresh:active{transform:translateY(2px);box-shadow:0 1px 0 #111827}'
    + '.lo-refresh.spin{animation:loSpin .7s linear infinite}@keyframes loSpin{to{transform:rotate(360deg)}}'
    + '.lo-list{position:relative;margin-top:7px;display:grid;gap:5px;min-width:0;transform:translateZ(16px)}'
    + '.lo-row{display:flex;align-items:center;gap:6px;box-sizing:border-box;width:100%;max-width:100%;min-width:0;background:rgba(255,255,255,.94);border:1px solid #e1e8f5;border-radius:11px;padding:5px 7px;box-shadow:0 2px 0 rgba(17,24,39,.9),0 8px 15px -12px rgba(20,40,90,.7);animation:loIn .55s cubic-bezier(.2,1.35,.3,1) both;animation-delay:calc(var(--i)*70ms);transition:transform .25s,box-shadow .25s}'
    + '.lo-row:hover{transform:perspective(600px) rotateX(-2deg) translateY(-2px);box-shadow:0 5px 0 rgba(17,24,39,.9),0 16px 22px -14px rgba(37,99,235,.75)}'
    + '@keyframes loIn{from{opacity:0;transform:perspective(600px) rotateX(18deg) translateY(12px) scale(.97)}to{opacity:1;transform:perspective(600px) rotateX(0) translateY(0) scale(1)}}'
    + '.lo-av{position:relative;width:28px;height:28px;flex:0 0 28px;border-radius:50%;border:2px solid var(--lo-blue);background:linear-gradient(135deg,#eff6ff,#dbeafe);color:var(--lo-blue);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;overflow:hidden;box-shadow:0 4px 10px -5px rgba(37,99,235,.9)}'
    + '.lo-av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}'
    + '.lo-main{min-width:0;flex:1 1 auto}.lo-top{display:flex;gap:2px 6px;align-items:baseline;min-width:0;flex-wrap:wrap}.lo-name{font-size:11.5px;font-weight:800;color:#0f172a;overflow-wrap:anywhere}.lo-date{color:#666b85;font-size:9px;overflow-wrap:anywhere}'
    + '.lo-pkg{color:#666b85;font-size:10px;margin-top:1px;overflow-wrap:anywhere}'
    + '.lo-side{display:flex;flex-direction:column;align-items:flex-end;gap:2px;flex:0 0 auto;min-width:0}.lo-price{font-size:11px;font-weight:800;color:var(--lo-blue);white-space:nowrap}'
    + '.lo-status{border-radius:999px;padding:2px 5px;font-weight:800;font-size:9px;line-height:1.25;white-space:nowrap;background:#fff4d6;color:#9a6a00}'
    + '.lo-status.completed{background:#dcf7e5;color:#14914d}.lo-status.cancelled,.lo-status.rejected{background:#ffe1e1;color:#c62828}'
    + '.lo-empty{background:#fff;border:1px solid #e1e8f5;border-radius:11px;padding:9px;text-align:center;color:#666b85;font-size:11.5px}'
    + '@media(max-width:560px){.latest-orders{padding:8px;border-radius:15px;margin-top:10px}.lo-head h2{font-size:14.5px}.lo-ic{width:26px;height:26px;flex-basis:26px}.lo-refresh{width:26px;height:26px;flex-basis:26px}.lo-row{gap:5px;padding:5px 6px}.lo-av{width:26px;height:26px;flex-basis:26px}.lo-name{font-size:11px}.lo-date{font-size:8.5px}.lo-pkg{font-size:9.5px}.lo-price{font-size:10.5px}.lo-status{padding:2px 5px;font-size:8.5px}.lo-top{gap:1px 5px}}'
    + '@media(prefers-reduced-motion:reduce){.latest-orders,.latest-orders:before,.lo-live,.lo-live i,.lo-row{animation:none!important}.latest-orders{transform:none}}'
    + '</style>';
  const box = css
    + '<section class="latest-orders" aria-label="Latest 5 Orders">'
    + '<div class="lo-head"><div class="lo-ic">▤</div><div><h2>Latest 5 Orders</h2>'
    + '<div class="lo-live"><i></i>Live Updates</div></div>'
    + '<button class="lo-refresh" id="loRefresh" type="button" aria-label="Refresh latest orders">↻</button></div>'
    + '<div class="lo-list" id="loList"><div class="lo-empty">Loading orders...</div></div></section>'
    + '<script>(function(){'
    + 'var list=document.getElementById("loList"),btn=document.getElementById("loRefresh");'
    + 'function esc(x){return String(x==null?"":x).replace(/[&<>"\']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",\'"\':"&quot;","\'":"&#39;"}[c]})}'
    + 'function when(o){var d=o.createdAt?new Date(o.createdAt):null;if(d&&!isNaN(d))return d.toLocaleString("en-GB",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit",hour12:true,timeZone:"Asia/Dhaka"});return o.date||""}'
    + 'function load(){btn.classList.add("spin");fetch("/api/latest-orders",{cache:"no-store"}).then(function(r){return r.json()}).then(function(j){'
    + 'var a=(j&&j.orders)||[];if(!a.length){list.innerHTML=\'<div class="lo-empty">এখনো কোনো অর্ডার নেই</div>\';return}'
    + 'list.innerHTML=a.map(function(o,i){var st=String(o.status||"Pending");var av=o.avatar?\'<img src="\'+esc(o.avatar)+\'" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">\':"";return \'<div class="lo-row" style="--i:\'+i+\'"><div class="lo-av">\'+esc(o.initial||"U")+av+\'</div><div class="lo-main"><div class="lo-top"><span class="lo-name">\'+esc(o.name)+\'</span><span class="lo-date">\'+esc(when(o))+\'</span></div><div class="lo-pkg">\'+esc(o.package)+\'</div></div><div class="lo-side"><div class="lo-price">- \'+Number(o.price||0).toFixed(2)+\' ৳</div><div class="lo-status \'+esc(st.toLowerCase())+\'">\'+(st==="Completed"?"✓ ":"")+esc(st)+\'</div></div></div>\'}).join("");'
    + '}).catch(function(){list.innerHTML=\'<div class="lo-empty">Orders load করা যায়নি</div>\'}).then(function(){btn.classList.remove("spin")})}'
    + 'btn.addEventListener("click",load);load();setInterval(load,15000);})();</script>';
  const homeStart = html.indexOf('<main class="wrap" id="homeView">');
  const homeEnd = homeStart < 0 ? -1 : html.indexOf('</main>', homeStart);
  if (homeEnd < 0) return html;
  return html.slice(0, homeEnd) + '  ' + box + '\n' + html.slice(homeEnd);
}

function applySiteConfig(html) {
  const inj = [];

  if (config.banners) {
    const slides = config.banners.map(function (e, i) {
      return '      <div class="slide"><img src="' + esc(bannerSrc(e)) + '" alt="Banner ' + (i + 1) + '" draggable="false" decoding="async"></div>';
    }).join('\n');
    const dots = config.banners.map(function (e, i) { return '<i' + (i === 0 ? ' class="on"' : '') + '></i>'; }).join('');
    html = html.replace(/(<div class="track" id="track">)[\s\S]*?(<\/div>\s*<div class="dots" id="dots">)[\s\S]*?(<\/div>)/, function (m, a, b, c) {
      return a + '\n' + slides + '\n    ' + b + dots + c;
    });
  }

  if (config.quick) {
    const icons = ['tg', 'grp', 'yt'], keys = ['telegram-channel', 'telegram-group', 'youtube-channel'], small = ['Support', 'Group', 'Channel'];
    const items = config.quick.map(function (x, i) {
      return '    <a class="q" href="#" data-link="' + keys[i] + '"><span class="ic"><svg class="f"><use href="#' + icons[i] + '"/></svg></span><span><small>' + small[i] + '</small><b>' + esc(x.label) + '</b></span></a>';
    }).join('\n');
    html = html.replace(/(<div class="quick">)[\s\S]*?(<\/div>)/, function (m, a, b) { return a + '\n' + items + '\n  ' + b; });
    const L = { tgCh: config.quick[0].url, tgGrp: config.quick[1].url, yt: config.quick[2].url };
    if (L.tgCh || L.tgGrp || L.yt) {
      inj.push('window.__LINKS = ' + JSON.stringify(L).replace(/</g, '\\u003c') + ';');
      html = html.split("bindLinks('[data-link=\"telegram-channel\"]', validTgCh);").join("bindLinks('[data-link=\"telegram-channel\"]', (window.__LINKS && window.__LINKS.tgCh) || validTgCh);");
      html = html.split("bindLinks('[data-link=\"telegram-group\"]', validTgGrp);").join("bindLinks('[data-link=\"telegram-group\"]', (window.__LINKS && window.__LINKS.tgGrp) || validTgGrp);");
      html = html.split("bindLinks('[data-link=\"youtube-channel\"]', validYtCh);").join("bindLinks('[data-link=\"youtube-channel\"]', (window.__LINKS && window.__LINKS.yt) || validYtCh);");
    }
  }
  inj.push('window.__ORDER_ON = ' + JSON.stringify(Object.fromEntries(ORDER_KEYS.map(function (k) { return [k, orderOn(k)]; }))) + ';');
  html = applyProducts(html);
  html = applyCustomSections(html, inj);
  html = applyTexts(html, inj);
  html = applyHeadings(html);
  html = applyLatestOrders(html);
  html = applySeo(html);
  if (inj.length) html = html.replace('window.ACCOUNT_CONFIG = window.ACCOUNT_CONFIG || {};', function (m) { return m + '\n' + inj.join('\n'); });
  return html;
}

function getHomePage(cb) {
  const file = path.join(ROOT_DIR, 'FFX.html');
  fs.stat(file, function (err, st) {
    if (err || !st.isFile()) return cb(null);
    if (renderCache && renderCache.mtime === st.mtimeMs && renderCache.cfgVersion === cfgVersion) return cb(renderCache);
    fs.readFile(file, 'utf8', function (e2, html) {
      if (e2) return cb(null);
      IMG_KEYS.forEach(function (k) {
        const f = imgGet(config, k);
        if (f) html = html.split(IMAGES[k].file).join('/uploads/' + f);
      });
      html = applySiteConfig(html);
      const raw = Buffer.from(html, 'utf8');
      zlib.gzip(raw, function (e3, gz) {
        renderCache = { mtime: st.mtimeMs, cfgVersion: cfgVersion, raw: raw, gz: e3 ? null : gz };
        cb(renderCache);
      });
    });
  });
}

function sendHome(req, res) {
  getHomePage(function (page) {
    if (!page) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    const headers = {
      'Content-Type': MIME_TYPES['.html'],
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
      'Vary': 'Accept-Encoding'
    };
    const wantsGzip = page.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (wantsGzip) headers['Content-Encoding'] = 'gzip';
    res.writeHead(200, headers);
    res.end(wantsGzip ? page.gz : page.raw);
  });
}

const SECRET = crypto.createHash('sha256').update('ffx-admin-secret:' + ADMIN_PASSWORD).digest();

function safeEq(a, b) {
  const A = crypto.createHash('sha256').update(String(a)).digest();
  const B = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(A, B);
}
function sign(exp) { return crypto.createHmac('sha256', SECRET).update(String(exp)).digest('hex'); }
function makeToken() { const exp = Date.now() + SESSION_MS; return { token: exp + '.' + sign(exp), expires: exp }; }
function checkToken(t) {
  if (!ADMIN_PASSWORD || typeof t !== 'string') return false;
  const parts = t.split('.');
  if (parts.length !== 2 || !/^\d+$/.test(parts[0])) return false;
  if (Number(parts[0]) < Date.now()) return false;
  return safeEq(parts[1], sign(parts[0]));
}
function isAuthed(req) {
  const h = req.headers['authorization'] || '';
  return checkToken(h.startsWith('Bearer ') ? h.slice(7).trim() : '');
}

const LOCK_MS = 15 * 60 * 1000;
const fails = new Map();
let globalFails = { n: 0, first: Date.now() };
function clientIp(req) {
  return ((req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || 'unknown';
}
function lockedFor(ip) {
  const now = Date.now();
  if (now - globalFails.first > LOCK_MS) globalFails = { n: 0, first: now };
  if (globalFails.n >= 40) return LOCK_MS - (now - globalFails.first);
  const f = fails.get(ip);
  if (!f) return 0;
  if (now - f.first > LOCK_MS) { fails.delete(ip); return 0; }
  return f.n >= 5 ? LOCK_MS - (now - f.first) : 0;
}
function recordFail(ip) {
  const f = fails.get(ip);
  if (!f || Date.now() - f.first > LOCK_MS) fails.set(ip, { n: 1, first: Date.now() });
  else f.n++;
  globalFails.n++;
}
setInterval(function () {
  const now = Date.now();
  fails.forEach(function (v, k) { if (now - v.first > LOCK_MS) fails.delete(k); });
}, 5 * 60 * 1000).unref();

function sendJson(res, code, obj, headers) {
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {}));
  res.end(JSON.stringify(obj));
}

function readBody(req, limit) {
  return new Promise(function (resolve, reject) {
    let size = 0; const chunks = [];
    req.on('data', function (c) {
      size += c.length;
      if (size > limit) { reject(new Error('too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', function () { resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', reject);
  });
}

async function readJson(req, limit) {
  const txt = await readBody(req, limit || 64 * 1024);
  try { return JSON.parse(txt || '{}'); } catch (e) { throw new Error('bad_json'); }
}

function currentView() {
  const defs = getDefaults();
  const images = {};
  IMG_KEYS.forEach(function (k) {
    const f = imgGet(config, k);
    images[k] = { src: f ? '/uploads/' + f : null, def: '/' + IMAGES[k].file, custom: !!f };
  });
  const P = config.prod || {}, T = config.texts || {};
  return {
    images: images,
    products: PRODUCTS.map(function (p) {
      const c = P[p.key] || {}, d = defs[p.key] || { name: '', title: '', pill: '', packages: [], rules: [] };
      return {
        key: p.key, img: p.img, hasGrid: !!p.grid, hasRules: d.rules.length > 0 || !!c.rules,
        name: c.name || d.name, title: c.title || d.title, pill: c.pill || d.pill,
        packages: builtinPackages(p.key), rules: c.rules || d.rules, orderOn: p.key === 'uc' ? null : orderOn(p.key),
        defaults: d, anyCustom: Object.keys(c).length > 0,
        custom: { packages: !!c.packages, rules: !!c.rules }
      };
    }),
    texts: TEXTS.map(function (t) {
      return { id: t.id, label: t.label, def: t.def, value: T[t.id] || t.def, custom: !!T[t.id], multi: !!t.multi, url: !!t.url, max: t.max };
    }),
    banners: bannerList().map(function (e) { return { id: e, src: bannerSrc(e), isDefault: !isUploaded(e) }; }),
    bannersCustom: !!config.banners,
    quick: config.quick || DEFAULT_QUICK,
    quickCustom: !!config.quick,
    customSections: sectionList().map(function (x) {
      const vid = sectionVideo(x);
      return { id: x.id, name: x.name, title: x.title, pill: x.pill, image: x.image ? '/uploads/' + x.image : null,
        delivery: x.delivery || 'manual', uidRequired: x.uidRequired === undefined ? x.delivery !== 'code' : !!x.uidRequired, rules: x.rules, enabled: x.enabled,
        videoOn: vid.videoOn, videoBtnTitle: vid.videoBtnTitle, videoLinks: vid.videoLinks,
        packages: x.packages.map(function (pk) {
          const codes = stockBox(x.id, pk.id, false).slice();
          return { id: pk.id, label: pk.label, name: pk.name, price: pk.price, supplierOn: packageOn(x.id, pk.name), stockBox: pkgStockOn(x, pk), stock: codes.length, stockCodes: codes };
        }) };
    }),
    headings: effectiveHeadings(),
    headingsCustom: !!headingList(),
    maxBanners: MAX_BANNERS,
    storage: { mode: storage.mode, ok: storage.ok, error: storage.error, repo: storage.repo, branch: storage.branch },
    persistent: USE_GH || !!process.env.DATA_DIR
  };
}

function detectImage(buf) {
  if (buf.length > 12 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'png';
  if (buf.length > 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'jpg';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function removeUpload(name) {
  if (name && SAFE_FILE.test(name)) fs.unlink(path.join(UPLOAD_DIR, name), function () {});
}


function publicAvatar(url) {
  const u = String(url || '').trim().slice(0, 500);
  return /^https:\/\/[a-z0-9.-]+\.googleusercontent\.com\//i.test(u) ? u : '';
}
function latestOrders() {
  const list = [];
  Object.values(usersDb.users).forEach(function (u) {
    (u.orders || []).forEach(function (o) {
      list.push({
        id: String(o.id || ''),
        name: String(u.name || 'User').trim().slice(0, 80) || 'User',
        avatar: publicAvatar(u.avatar),
        initial: (String(u.name || 'U').trim().charAt(0) || 'U').toUpperCase(),
        package: String(o.package || '').slice(0, 80),
        price: Number(o.price) || 0,
        status: String(o.status || 'Pending').slice(0, 20),
        date: String(o.date || ''),
        createdAt: o.createdAt || null
      });
    });
  });
  list.sort(function (a, b) { return String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || b.id.localeCompare(a.id); });
  return list.slice(0, 5);
}

async function handleApi(req, res, pathname) {
  try {
    if (req.method === 'GET' && pathname === '/api/auth/config') {
      return sendJson(res, 200, { configured: !!GOOGLE_CLIENT_ID, clientId: GOOGLE_CLIENT_ID });
    }
    if (req.method === 'GET' && pathname === '/api/auth/me') {
      const u = sessionUser(req);
      return sendJson(res, 200, u ? publicUser(u) : { loggedIn: false });
    }
    if (req.method === 'POST' && pathname === '/api/auth/google') {
      const body = await readJson(req, 8192);
      const p = await verifyGoogleCredential(body.credential);
      let u = usersDb.users[p.sub];
      if (!u) {
        u = usersDb.users[p.sub] = {
          id: p.sub, name: '', email: '', avatar: '', verified: true,
          supportPin: String(crypto.randomInt(1000000, 10000000)),
          balance: 0, orders: [], codes: [], transactions: [],
          createdAt: new Date().toISOString()
        };
      }
      u.name = String(p.name || p.email.split('@')[0]).slice(0, 80);
      u.email = String(p.email).slice(0, 160);
      u.avatar = String(p.picture || '').slice(0, 500);
      u.verified = true;
      u.lastLogin = new Date().toISOString();
      const token = crypto.randomBytes(32).toString('base64url');
      usersDb.sessions[sessionHash(token)] = { userId: u.id, exp: Date.now() + USER_SESSION_MS };
      saveUsers();
      return sendJson(res, 200, publicUser(u), { 'Set-Cookie': sessionCookie(req, token, Math.floor(USER_SESSION_MS / 1000)) });
    }
    if (req.method === 'POST' && pathname === '/api/auth/logout') {
      const t = parseCookies(req).ffx_session;
      if (t) { delete usersDb.sessions[sessionHash(t)]; saveUsers(); }
      return sendJson(res, 200, { loggedIn: false }, { 'Set-Cookie': sessionCookie(req, '', 0) });
    }
    if (req.method === 'GET' && pathname === '/api/latest-orders') {
      return sendJson(res, 200, { orders: latestOrders() });
    }

    if (req.method === 'GET' && pathname === '/api/payment/config') {
      return sendJson(res, 200, { autoPayment: rupantorReady(), depositViaUcghor: true, methods: ['bKash', 'Nagad', 'Rocket'] });
    }
    // Deposit: pending record (user + amount) -> ucghor payment system opens
    // -> real money lands in owner's ucghor wallet -> balance increase seen
    // by polling credits this user once. No PIN/OTP is ever collected here.
    if (req.method === 'POST' && pathname === '/api/payment/deposit/start') {
      const u = sessionUser(req);
      if (!u) return sendJson(res, 401, { error: 'আগে Google দিয়ে লগইন করুন' });
      const body = await readJson(req, 4096);
      const amount = Math.round(Number(body.amount) * 100) / 100;
      if (!isFinite(amount) || amount < 10 || amount > 100000) return sendJson(res, 400, { error: 'কমপক্ষে ১০ ৳ লিখুন' });
      const s = supplierDb();
      const dep = {
        id: 'DEP' + Date.now().toString(36).toUpperCase() + crypto.randomInt(1000, 10000),
        userId: u.id, userName: u.name || '', userEmail: u.email || '',
        amount: amount, status: 'pending',
        baselineBalance: Number.isFinite(Number(s.walletBalance)) ? Number(s.walletBalance) : null,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
        log: []
      };
      if (!Number.isFinite(Number(s.depositWatermark)) && dep.baselineBalance != null) s.depositWatermark = dep.baselineBalance;
      depositDb().unshift(dep);
      s.deposits = depositDb().slice(0, 500);
      depositLog(dep, 'ডিপোজিট শুরু — ucghor payment system খুলছে, ৳' + amount + ' ওখানে যোগ হলেই প্রোফাইলে যোগ হবে');
      saveUsers();
      const pay = await ucghorPaymentUrl(amount);
      dep.paymentVia = pay.via;
      dep.amountAutoFilled = !!pay.amountAutoFilled;
      dep.fallback = !!pay.fallback;
      depositLog(dep, pay.note);
      saveUsers();
      return sendJson(res, 200, { ok: true, depositId: dep.id, amount: amount, status: dep.status, uiStatus: depositUiStatus(dep),
        payment_url: pay.url, via: pay.via, amountAutoFilled: !!pay.amountAutoFilled, fallback: !!pay.fallback,
        message: '⏳ Pending — ' + pay.note });
    }
    if (req.method === 'GET' && pathname === '/api/payment/deposit/status') {
      const u = sessionUser(req);
      if (!u) return sendJson(res, 401, { error: 'আগে Google দিয়ে লগইন করুন' });
      const id = String(new URL(req.url, 'http://x').searchParams.get('id') || '');
      const dep = depositDb().filter(function (d) { return d.id === id && d.userId === u.id; })[0];
      if (!dep) return sendJson(res, 404, { error: 'ডিপোজিট পাওয়া যায়নি' });
      if (dep.status === 'pending') await pollDeposits().catch(function () {});
      return sendJson(res, 200, { ok: true, depositId: dep.id, amount: dep.amount, status: dep.status, uiStatus: depositUiStatus(dep),
        balance: u.balance || 0, message: depositStatusMessage(dep) });
    }
    if (req.method === 'POST' && pathname === '/api/payment/add-money') {
      const u = sessionUser(req);
      if (!u) return sendJson(res, 401, { error: 'আগে Google দিয়ে লগইন করুন' });
      if (!rupantorReady()) return sendJson(res, 400, { error: 'Auto payment এখনও চালু হয়নি' });
      const body = await readJson(req, 4096);
      const amount = Math.round(Number(body.amount) * 100) / 100;
      if (!isFinite(amount) || amount < 10 || amount > 100000) return sendJson(res, 400, { error: 'কমপক্ষে ১০ ৳ লিখুন' });
      const rec = newPaymentRecord(u, 'add_money', amount, '');
      saveUsers();
      try {
        const url = await createRupantorCheckout(u, rec);
        saveUsers();
        return sendJson(res, 200, { ok: true, payment_url: url, record: rec.id });
      } catch (e) {
        rec.status = 'failed'; saveUsers();
        return sendJson(res, 400, { error: e.message });
      }
    }
    if (req.method === 'POST' && pathname === '/api/payment/webhook') {
      const body = await readJson(req, 32768).catch(function () { return {}; });
      const recId = String(pickField(body, ['record_id', 'order_id']) || '');
      const tx = String(pickField(body, ['transaction_id', 'transactionId', 'invoice_id', 'invoiceId']) || '');
      let rec = payDb().records[recId] || null;
      if (!rec && tx) rec = Object.values(payDb().records).filter(function (x) { return x.transactionId === tx; })[0] || null;
      if (rec) { try { await verifyAndComplete(rec, tx || rec.transactionId); } catch (e) {} }
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && pathname === '/api/orders') {
      const u = sessionUser(req);
      if (!u) return sendJson(res, 401, { error: 'আগে Google দিয়ে লগইন করুন' });
      const body = await readJson(req, 4096);
      let name = String(body.package || '').slice(0, 100);
      let price = Number(body.price);
      const playerId = String(body.playerId || '').replace(/\D/g, '').slice(0, 20);
      const pay = body.pay === 'Instant Pay' ? 'Instant Pay' : 'Wallet Pay';
      let sec = null, spk = null;
      if (body.sectionId || body.packageId) {
        sec = sectionList().filter(function (x) { return x.enabled && x.id === String(body.sectionId || ''); })[0] || null;
        if (sec) spk = sec.packages.filter(function (x) { return x.id === String(body.packageId || ''); })[0] || null;
        if (!sec || !spk) return sendJson(res, 400, { error: 'প্যাকেজ পাওয়া যায়নি, পেজ রিফ্রেশ করে আবার চেষ্টা করুন' });
        if (!packageOn(sec.id, spk.name)) return sendJson(res, 403, { error: 'এই প্যাকেজ আপাতত বন্ধ আছে (ucghor-এ নেই)' });
        name = spk.name;
        const sm = supplierCost({ productKey: sec.id, package: spk.name });
        price = sm ? sm.cost + SUPPLIER_PROFIT : Number(spk.price);
      }
      let prodKey = ORDER_KEYS.indexOf(String(body.productKey || '')) !== -1 ? String(body.productKey) : '';
      if (!sec && prodKey) {
        const bp = builtinPackages(prodKey).filter(function (x) { return x.name === name && Number(x.price) === price; })[0];
        if (!bp) return sendJson(res, 400, { error: 'প্যাকেজ/প্রাইস ঠিক নেই, পেজ রিফ্রেশ করে আবার চেষ্টা করুন' });
        if (bp.supplierOn === false) return sendJson(res, 403, { error: 'এই প্যাকেজ আপাতত বন্ধ আছে (ucghor-এ নেই)' });
        if (!orderOn(prodKey)) return sendJson(res, 403, { error: 'এই section-এর order আপাতত বন্ধ আছে। পরে আবার চেষ্টা করুন বা support-এ যোগাযোগ করুন' });
      }
      const isCode = !!(sec && spk && pkgStockOn(sec, spk));
      const uidRequired = sec ? (sec.uidRequired === undefined ? !isCode : !!sec.uidRequired) : true;
      if (uidRequired && playerId.length < 6) return sendJson(res, 400, { error: 'সঠিক প্লেয়ার আইডি দিন' });
      if (!spk && !prodKey) {
        const pkg = allPackages().filter(function (x) { return x.name === name && Number(x.price) === price; })[0];
        if (!pkg) return sendJson(res, 400, { error: 'প্যাকেজ/প্রাইস ঠিক নেই, পেজ রিফ্রেশ করে আবার চেষ্টা করুন' });
        const matched = ORDER_KEYS.filter(function (k) { return builtinPackages(k).some(function (x) { return x.name === name && Number(x.price) === price; }); });
        if (matched.length && !matched.some(orderOn)) return sendJson(res, 403, { error: 'এই section-এর order আপাতত বন্ধ আছে। পরে আবার চেষ্টা করুন বা support-এ যোগাযোগ করুন' });
        if (matched.length) prodKey = matched.filter(orderOn)[0];
      }
      if (pay === 'Wallet Pay' && (u.balance || 0) < price) return sendJson(res, 400, { error: 'ওয়ালেটে ব্যালেন্স কম। আগে Add Money করুন' });
      let box = null;
      if (isCode) {
        box = stockBox(sec.id, spk.id, false);
        if (!box.length) return sendJson(res, 400, { error: 'এই প্যাকেজের stock শেষ, অন্য প্যাকেজ নিন বা পরে চেষ্টা করুন' });
      }
      const now = new Date();
      const fmt = function (d) { return d.toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }); };
      const order = {
        id: Date.now().toString(36).toUpperCase() + crypto.randomInt(100, 1000),
        status: 'Pending', date: fmt(now), updated: fmt(now), createdAt: now.toISOString(),
        package: name, price: price, playerId: uidRequired ? playerId : '', pay: pay, deliveryType: isCode ? 'code' : 'manual'
      };
      if (sec) { order.sectionId = sec.id; order.packageId = spk.id; order.sectionName = sec.name; }
      if (prodKey) order.productKey = prodKey;
      if (pay === 'Wallet Pay') {
        u.balance = Math.round(((u.balance || 0) - price) * 100) / 100;
        u.transactions = u.transactions || [];
        u.transactions.unshift({ number: order.id, amount: -price, status: 'Order', date: order.date });
      }
      if (isCode) {
        const code = box.shift();
        touchStock();
        if (pay === 'Wallet Pay') {
          order.status = 'Completed';
          order.code = code;
          u.codes = u.codes || [];
          u.codes.unshift({ title: sec.name + ' - ' + spk.label, code: code, orderId: order.id, date: order.date });
        } else {
          order.reservedCode = code;
        }
      }
      u.orders = u.orders || [];
      u.orders.unshift(order);
      saveUsers();
      if (pay === 'Wallet Pay' && !isCode) queueSupplier(u, order);
      const pubOrder = Object.assign({}, order); delete pubOrder.reservedCode;
      if (pay === 'Instant Pay' && rupantorReady()) {
        const rec = newPaymentRecord(u, 'order', price, order.id);
        order.paymentStatus = 'Pending';
        saveUsers();
        try {
          const url = await createRupantorCheckout(u, rec);
          saveUsers();
          return sendJson(res, 200, { ok: true, order: pubOrder, user: publicUser(u), payment_url: url });
        } catch (e) {
          rec.status = 'failed';
          if (order.reservedCode && order.sectionId && order.packageId) {
            stockBox(order.sectionId, order.packageId, true).unshift(order.reservedCode);
            delete order.reservedCode; touchStock();
          }
          order.status = 'Cancelled';
          saveUsers();
          return sendJson(res, 400, { error: e.message });
        }
      }
      return sendJson(res, 200, { ok: true, order: pubOrder, user: publicUser(u) });
    }

    if (req.method === 'POST' && pathname === '/api/admin/login') {
      if (!ADMIN_PASSWORD) return sendJson(res, 503, { error: 'Render এ FFX-PASS সেট করা নেই। Environment এ FFX-PASS যোগ করে আবার Deploy করুন।' });
      const ip = clientIp(req);
      const wait = lockedFor(ip);
      if (wait > 0) return sendJson(res, 429, { error: 'অনেকবার ভুল হয়েছে। ' + Math.ceil(wait / 60000) + ' মিনিট পরে আবার চেষ্টা করুন।' });
      const body = await readJson(req, 4096);
      if (typeof body.password === 'string' && safeEq(body.password, ADMIN_PASSWORD)) {
        fails.delete(ip);
        const t = makeToken();
        return sendJson(res, 200, { token: t.token, expires: t.expires });
      }
      recordFail(ip);
      await new Promise(function (r) { setTimeout(r, 500); });
      return sendJson(res, 401, { error: 'পাসওয়ার্ড ঠিক নেই' });
    }

    if (!pathname.startsWith('/api/admin/')) return sendJson(res, 404, { error: 'Not found' });
    if (!isAuthed(req)) return sendJson(res, 401, { error: 'লগইন করুন' });

    if (req.method === 'GET' && pathname === '/api/admin/orders') {
      const list = [];
      Object.values(usersDb.users).forEach(function (u) {
        (u.orders || []).forEach(function (o) {
          const c = Object.assign({}, o); const hasReserved = !!c.reservedCode; delete c.reservedCode;
          list.push(Object.assign(c, { userId: u.id, userName: u.name || '', userEmail: u.email || '', hasReserved: hasReserved, isCodeStock: !!(hasReserved || c.code || c.deliveryType === 'code') }));
        });
      });
      list.sort(function (a, b) { return String(b.id).localeCompare(String(a.id)); });
      return sendJson(res, 200, { orders: list.slice(0, 500), total: list.length });
    }
    if (req.method === 'POST' && pathname === '/api/admin/orders/action') {
      const body = await readJson(req, 4096);
      const u = usersDb.users[String(body.userId || '')];
      if (!u) return sendJson(res, 404, { error: 'ইউজার পাওয়া যায়নি' });
      const o = (u.orders || []).filter(function (x) { return x.id === String(body.orderId || ''); })[0];
      if (!o) return sendJson(res, 404, { error: 'অর্ডার পাওয়া যায়নি' });
      if (o.status !== 'Pending') {
        if ((body.action === 'approve' && o.status === 'Completed') || ((body.action === 'reject' || body.action === 'cancel') && o.status === 'Cancelled'))
          return sendJson(res, 200, { ok: true, orderId: o.id, status: o.status, already: true });
        return sendJson(res, 400, { error: 'এই অর্ডার ইতিমধ্যে ' + o.status });
      }
      const fmt2 = function (d) { return d.toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }); };
      if (body.action === 'approve') {
        if (o.reservedCode) {
          o.code = o.reservedCode; delete o.reservedCode;
          u.codes = u.codes || [];
          if (!(u.codes || []).some(function (x) { return x.orderId === o.id; })) u.codes.unshift({ title: (o.sectionName || 'Diamond Card') + ' - ' + o.package, code: o.code, orderId: o.id, date: fmt2(new Date()) });
        }
        o.status = 'Completed'; o.updated = fmt2(new Date());
      } else if (body.action === 'reject' || body.action === 'cancel') {
        if (o.reservedCode && o.sectionId && o.packageId) {
          stockBox(o.sectionId, o.packageId, true).unshift(o.reservedCode);
          touchStock();
        }
        delete o.reservedCode;
        cancelOrderRefund(u, o, 'Admin Cancel করেছেন');
        o.updated = fmt2(new Date());
      } else return sendJson(res, 400, { error: 'ভুল কাজ' });
      saveUsers();
      return sendJson(res, 200, { ok: true, orderId: o.id, status: o.status });
    }
    if (req.method === 'GET' && pathname === '/api/admin/users') {
      const list = Object.values(usersDb.users).map(function (u) {
        return { id: u.id, name: u.name || '', email: u.email || '', avatar: u.avatar || '',
          balance: u.balance || 0, orders: (u.orders || []).length, supportPin: u.supportPin || '',
          createdAt: u.createdAt || '', lastLogin: u.lastLogin || '',
          transactions: (u.transactions || []).slice(0, 50) };
      }).sort(function (a, b) { return String(b.lastLogin).localeCompare(String(a.lastLogin)); });
      return sendJson(res, 200, { users: list, total: list.length,
        totalBalance: Math.round(list.reduce(function (a, u) { return a + u.balance; }, 0) * 100) / 100 });
    }
    if (req.method === 'POST' && pathname === '/api/admin/users/balance') {
      const body = await readJson(req, 4096);
      const u = usersDb.users[String(body.id || '')];
      if (!u) return sendJson(res, 404, { error: 'ইউজার পাওয়া যায়নি' });
      const amt = Math.round(Number(body.amount) * 100) / 100;
      if (!isFinite(amt) || amt === 0 || Math.abs(amt) > 1000000) return sendJson(res, 400, { error: 'সঠিক পরিমাণ দিন' });
      const next = Math.round(((u.balance || 0) + amt) * 100) / 100;
      if (next < 0) return sendJson(res, 400, { error: 'ব্যালেন্স শূন্যের নিচে নামানো যাবে না (বর্তমান ৳' + (u.balance || 0) + ')' });
      u.balance = next;
      u.transactions = u.transactions || [];
      const now = new Date();
      u.transactions.unshift({ number: 'ADM' + Date.now().toString(36).toUpperCase(), amount: amt,
        status: amt > 0 ? 'Admin Add' : 'Admin Deduct',
        date: now.toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }) });
      saveUsers();
      return sendJson(res, 200, { ok: true, id: u.id, balance: u.balance, transactions: u.transactions.slice(0, 50) });
    }


    if (req.method === 'GET' && pathname === '/api/admin/rupantorpay') {
      const c = rupantorSettings();
      return sendJson(res, 200, { enabled: c.enabled, hasKey: c.hasKey, baseUrl: c.baseUrl, methods: ['bKash', 'Nagad'] });
    }
    if (req.method === 'POST' && pathname === '/api/admin/rupantorpay') {
      const body = await readJson(req, 8192);
      const st = payDb().settings;
      st.enabled = body.enabled === true;
      if (typeof body.baseUrl === 'string' && body.baseUrl.trim()) {
        const b = body.baseUrl.trim().replace(/\/$/, '');
        if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(b)) return sendJson(res, 400, { error: 'Base URL ঠিক নেই' });
        st.baseUrl = b;
      }
      if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
        st.apiKeyEnc = encryptSecret(body.apiKey.trim());
      }
      if (body.clearKey === true) delete st.apiKeyEnc;
      saveUsers();
      const c = rupantorSettings();
      return sendJson(res, 200, { ok: true, enabled: c.enabled, hasKey: c.hasKey, baseUrl: c.baseUrl });
    }
    if (req.method === 'GET' && pathname === '/api/admin/supplier') {
      const c = supplierSettings();
      const rows = [];
      ORDER_KEYS.forEach(function (k) {
        builtinPackages(k).forEach(function (p) {
          const m = supplierCost({ productKey: k, package: p.name });
          rows.push({ productKey: k, package: p.name, sell: Number(p.price), cost: m ? m.cost : null, supplierPackage: m ? m.label : '', profit: m ? Math.round((Number(p.price) - m.cost) * 100) / 100 : null, on: p.supplierOn !== false, mapped: !!m });
        });
      });
      sectionList().forEach(function (x) {
        x.packages.forEach(function (p) {
          const m = supplierCost({ productKey: x.id, package: p.name });
          rows.push({ productKey: x.id, package: p.name, sell: m ? m.cost + SUPPLIER_PROFIT : Number(p.price), cost: m ? m.cost : null, supplierPackage: m ? m.label : '', profit: m ? SUPPLIER_PROFIT : null, on: packageOn(x.id, p.name), mapped: !!m, customSection: x.name });
        });
      });
      const deposits = depositDb().slice(0, 100).map(function (d) {
        return { id: d.id, userId: d.userId, userName: d.userName || '', userEmail: d.userEmail || '', amount: d.amount, status: d.status, uiStatus: depositUiStatus(d), paymentVia: d.paymentVia || '', amountAutoFilled: !!d.amountAutoFilled, fallback: !!d.fallback, createdAt: d.createdAt, creditedAt: d.creditedAt || '', creditedHow: d.creditedHow || '', log: (d.log || []).slice(0, 3) };
      });
      return sendJson(res, 200, { enabled: c.enabled, hasSession: c.hasSession, minProfit: c.minProfit, profitPerPackage: SUPPLIER_PROFIT, walletBalance: c.walletBalance, wallet: supplierWalletState(), mapping: c.mapping, rows: rows, deposits: deposits });
    }
    if (req.method === 'POST' && pathname === '/api/admin/supplier') {
      const body = await readJson(req, 32768);
      const s = supplierDb();
      s.enabled = body.enabled === true;
      if (Number.isFinite(Number(body.minProfit))) s.minProfit = Math.max(SUPPLIER_PROFIT, Number(body.minProfit));
      if (body.walletBalance === null || body.walletBalance === '') delete s.walletBalance;
      else if (Number.isFinite(Number(body.walletBalance))) { s.walletBalance = Number(body.walletBalance); s.depositWatermark = Number(body.walletBalance); }
      let sessionWarning = '';
      if (typeof body.session === 'string' && body.session.trim()) {
        const cleanSession = normalizeSessionCookie(body.session);
        if (cleanSession) {
          s.sessionEnc = encryptSecret(cleanSession);
          // document.cookie cannot read HttpOnly cookies, so a phone-copied
          // cookie may miss the real session cookie. Warn, never block.
          if (!/(^|;\s*)[^=;]*session[^=;]*=/i.test(cleanSession)) sessionWarning = '⚠️ Paste করা cookie-তে session cookie দেখা যাচ্ছে না — Test Session করে দেখুন; fail হলে PC browser থেকে cookie লাগবে (HttpOnly হতে পারে)';
        } else sessionWarning = '❌ এটা cookie না — বাংলা/অন্য লেখা paste হয়েছে, session save হয়নি। ucghor profile পেজে Cookie Copy bookmark চালিয়ে cookie copy করে আবার paste করুন';
      }
      if (body.clearSession === true) delete s.sessionEnc;
      if (body.mapping && typeof body.mapping === 'object') {
        const clean = {};
        Object.keys(body.mapping).slice(0, 100).forEach(function (k) {
          const v = body.mapping[k] || {};
          if (Number(v.cost) > 0) clean[String(k).slice(0, 160)] = { cost: Number(v.cost), productId: Number(v.productId) || 0, label: String(v.label || '').slice(0, 80) };
        });
        s.mapping = clean;
      }
      saveUsers();
      const c = supplierSettings();
      return sendJson(res, 200, { ok: true, enabled: c.enabled, hasSession: c.hasSession, minProfit: c.minProfit, walletBalance: c.walletBalance, sessionWarning: sessionWarning });
    }
    if (req.method === 'POST' && pathname === '/api/admin/supplier/test') {
      const c = supplierSettings();
      if (!c.cookie) return sendJson(res, 200, { ok: false, message: 'Session বসানো হয়নি — আগে ucghor-এ Google login করে session cookie বসান' });
      try {
        const page = await ucghorFetch('/topup/49/', c.cookie);
        const logged = !(page.status >= 300 && page.status < 400 && /login/i.test(page.location)) && !(/please login to purchase/i.test(page.text) && !/wallet|logout|my orders/i.test(page.text));
        return sendJson(res, 200, { ok: logged, http: page.status, message: logged ? '✅ ucghor session কাজ করছে (কোনো টাকা খরচ হয়নি)' : '❌ Session কাজ করছে না — আবার login করে নতুন session বসান' });
      } catch (e) { return sendJson(res, 200, { ok: false, message: 'ucghor-এ যোগাযোগ হয়নি: ' + String(e.message || e).slice(0, 120) }); }
    }
    if (req.method === 'POST' && pathname === '/api/admin/supplier/wallet-sync') {
      const r = await syncSupplierWallet().catch(function (e) { return { ok: false, message: String(e.message || e).slice(0, 160) }; });
      if (r.ok) allocateDeposits(r.balance);
      return sendJson(res, 200, Object.assign({}, r, { wallet: supplierWalletState() }));
    }
    if (req.method === 'POST' && pathname === '/api/admin/supplier/package-state') {
      const body = await readJson(req, 4096);
      const key = String(body.productKey || '').slice(0, 60), name = String(body.package || '').slice(0, 100);
      if (!key || !name || typeof body.on !== 'boolean') return sendJson(res, 400, { error: 'প্যাকেজ ON/OFF তথ্য ঠিক নেই' });
      const s = supplierDb();
      s.packageState = (s.packageState && typeof s.packageState === 'object') ? s.packageState : {};
      s.packageState[key + '|' + name] = body.on;
      supplierWalletLog('প্যাকেজ ' + key + ' · ' + name + ' Admin ' + (body.on ? 'ON' : 'OFF') + ' করেছেন');
      saveUsers(); cfgVersion++; renderCache = null;
      return sendJson(res, 200, { ok: true, productKey: key, package: name, on: body.on });
    }
    if (req.method === 'POST' && pathname === '/api/admin/supplier/deposit-action') {
      const body = await readJson(req, 4096);
      const dep = depositDb().filter(function (d) { return d.id === String(body.id || ''); })[0];
      if (!dep) return sendJson(res, 404, { error: 'ডিপোজিট পাওয়া যায়নি' });
      if (body.action === 'approve') {
        if (dep.status === 'completed') return sendJson(res, 200, { ok: true, status: dep.status, already: true });
        if (!creditDeposit(dep, 'Admin manual Approve')) return sendJson(res, 404, { error: 'ইউজার পাওয়া যায়নি' });
      } else if (body.action === 'reject') {
        if (dep.status === 'completed') return sendJson(res, 400, { error: 'এই ডিপোজিট ইতিমধ্যে credit হয়েছে' });
        dep.status = 'rejected';
        depositLog(dep, 'Admin Reject করেছেন — credit হয়নি');
        saveUsers();
      } else return sendJson(res, 400, { error: 'ভুল কাজ' });
      return sendJson(res, 200, { ok: true, status: dep.status });
    }
    if (req.method === 'POST' && pathname === '/api/admin/supplier/wallet-done') {
      const body = await readJson(req, 4096);
      const s = supplierDb();
      const list = Array.isArray(s.walletPending) ? s.walletPending : [];
      const entry = list.filter(function (x) { return x.id === String(body.id || ''); })[0];
      if (!entry) return sendJson(res, 404, { error: 'Pending wallet top-up পাওয়া যায়নি' });
      s.walletPending = list.filter(function (x) { return x.id !== entry.id; });
      if (Number.isFinite(Number(s.walletBalance))) s.walletBalance = Math.round((Number(s.walletBalance) + Number(entry.amount)) * 100) / 100;
      if (Number.isFinite(Number(s.depositWatermark))) s.depositWatermark = Math.round((Number(s.depositWatermark) + Number(entry.amount)) * 100) / 100;
      supplierWalletLog('Owner ucghor wallet-এ ৳' + entry.amount + ' অ্যাড করেছেন (' + entry.id + '), balance ৳' + (Number.isFinite(Number(s.walletBalance)) ? s.walletBalance : '?'));
      saveUsers();
      return sendJson(res, 200, { ok: true, wallet: supplierWalletState() });
    }
    if (req.method === 'POST' && pathname === '/api/admin/supplier/retry') {
      const body = await readJson(req, 4096);
      const u = usersDb.users[String(body.userId || '')];
      const o = u && (u.orders || []).filter(function (x) { return x.id === String(body.orderId || ''); })[0];
      if (!o) return sendJson(res, 404, { error: 'অর্ডার পাওয়া যায়নি' });
      if (o.status !== 'Pending') return sendJson(res, 400, { error: 'অর্ডার ইতিমধ্যে ' + o.status });
      if (body.force === true && o.supplier) delete o.supplier.submittedUncertain;
      await processSupplierOrder(u, o);
      return sendJson(res, 200, { ok: true, status: o.status, supplier: o.supplier || null });
    }
    if (req.method === 'GET' && pathname === '/api/admin/config') {
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/packages') {
      const body = await readJson(req, 128 * 1024);
      const cur = Object.assign({}, (config.prod || {}).ff, { packages: body.packages });
      const prod = Object.assign({}, config.prod, { ff: sanitizeProd(cur) });
      await commit(Object.assign({}, config, { prod: prod }), 'Update FF Like packages', [], []);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/product') {
      const body = await readJson(req, 128 * 1024);
      const p = PRODUCTS.filter(function (x) { return x.key === body.key; })[0];
      if (!p) return sendJson(res, 400, { error: 'প্রোডাক্ট পাওয়া যায়নি' });
      const patch = (body.patch && typeof body.patch === 'object') ? body.patch : {};
      const cur = Object.assign({}, (config.prod || {})[p.key]);
      if ('orderOn' in patch && patch.orderOn !== null && typeof patch.orderOn !== 'boolean') return sendJson(res, 400, { error: 'Order ON/OFF ঠিক নেই' });
      ['name', 'title', 'pill', 'packages', 'rules', 'orderOn'].forEach(function (f) {
        if (!(f in patch)) return;
        if (patch[f] === null || patch[f] === '') delete cur[f]; else cur[f] = patch[f];
      });
      const clean = sanitizeProd(cur);
      const prod = Object.assign({}, config.prod);
      if (Object.keys(clean).length) prod[p.key] = clean; else delete prod[p.key];
      await commit(Object.assign({}, config, { prod: Object.keys(prod).length ? prod : null }), 'Update product ' + p.key, [], []);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/texts') {
      const body = await readJson(req, 32 * 1024);
      const T = Object.assign({}, config.texts);
      Object.keys(body.texts || {}).forEach(function (id) {
        const t = TEXTS.filter(function (x) { return x.id === id; })[0];
        if (!t) throw new Error('ভুল ফিল্ড');
        let v = String(body.texts[id] == null ? '' : body.texts[id]).trim().slice(0, t.max);
        if (t.url) v = cleanUrl(v);
        if (v) T[id] = v; else delete T[id];
      });
      await commit(Object.assign({}, config, { texts: Object.keys(T).length ? T : null }), 'Update texts', [], []);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/upload') {
      const body = await readJson(req, Math.ceil(MAX_UPLOAD_BYTES * 1.4) + 1024);
      if (IMG_KEYS.indexOf(body.kind) === -1) return sendJson(res, 400, { error: 'ভুল ধরন' });
      const kind = IMAGES[body.kind];
      const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.dataUrl || ''));
      if (!m) return sendJson(res, 400, { error: 'শুধু PNG, JPG বা WEBP ছবি দিন' });
      const buf = Buffer.from(m[2], 'base64');
      if (buf.length > MAX_UPLOAD_BYTES) return sendJson(res, 413, { error: 'ছবি ৩MB এর বেশি বড়' });
      const ext = detectImage(buf);
      if (!ext) return sendJson(res, 400, { error: 'ছবিটা ঠিক নেই' });
      const fname = kind.prefix + '-' + Date.now() + '.' + ext;
      const old = imgGet(config, body.kind);
      const next = Object.assign({}, config);
      imgSet(next, body.kind, fname);
      await commit(next, 'Update ' + kind.prefix, [{ name: fname, buf: buf }], old ? [old] : []);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/quick') {
      const body = await readJson(req, 8 * 1024);
      const next = Object.assign({}, config, { quick: sanitizeQuick(body.items) });
      await commit(next, 'Update quick buttons', [], []);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/banner') {
      const body = await readJson(req, Math.ceil(MAX_UPLOAD_BYTES * 1.4) + 1024);
      const act = body.action;
      const list = bannerList().slice();
      const add = [], del = [];
      const idx = Number(body.index);
      const readImg = function () {
        const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.dataUrl || ''));
        if (!m) throw new Error('শুধু PNG, JPG বা WEBP ছবি দিন');
        const buf = Buffer.from(m[2], 'base64');
        if (buf.length > MAX_UPLOAD_BYTES) throw new Error('ছবি ৩MB এর বেশি বড়');
        const ext = detectImage(buf);
        if (!ext) throw new Error('ছবিটা ঠিক নেই');
        return { name: 'banner-' + Date.now() + '-' + Math.floor(Math.random() * 10000) + '.' + ext, buf: buf };
      };
      const okIdx = function (i) { return Number.isInteger(i) && i >= 0 && i < list.length; };
      if (act === 'add') {
        if (list.length >= MAX_BANNERS) throw new Error('সর্বোচ্চ ' + MAX_BANNERS + 'টি ব্যানার রাখা যাবে');
        const f = readImg(); add.push(f); list.push(f.name);
      } else if (act === 'replace') {
        if (!okIdx(idx)) throw new Error('ব্যানার পাওয়া যায়নি');
        const f = readImg(); add.push(f);
        const old = list[idx]; list[idx] = f.name;
        if (isUploaded(old)) del.push(old);
      } else if (act === 'delete') {
        if (list.length <= 1) throw new Error('কমপক্ষে ১টি ব্যানার রাখতে হবে');
        if (!okIdx(idx)) throw new Error('ব্যানার পাওয়া যায়নি');
        const old = list.splice(idx, 1)[0];
        if (isUploaded(old)) del.push(old);
      } else if (act === 'move') {
        const to = idx + (body.dir === 'up' ? -1 : 1);
        if (!okIdx(idx) || to < 0 || to >= list.length) throw new Error('সরানো যাচ্ছে না');
        const t = list[idx]; list[idx] = list[to]; list[to] = t;
      } else {
        throw new Error('ভুল কাজ');
      }
      const next = Object.assign({}, config, { banners: list });
      await commit(next, 'Update banners', add, del);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/sections') {
      const body = await readJson(req, Math.ceil(MAX_UPLOAD_BYTES * 1.4) + 2097152);
      const list = sectionList().map(function (x) { return Object.assign({}, x); });
      const add = [], del = [];
      const readImg = function () {
        if (!body.imageDataUrl) return null;
        const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.imageDataUrl));
        if (!m) throw new Error('শুধু PNG, JPG বা WEBP ছবি দিন');
        const buf = Buffer.from(m[2], 'base64');
        if (buf.length > MAX_UPLOAD_BYTES) throw new Error('ছবি ৩MB এর বেশি বড়');
        const ext = detectImage(buf);
        if (!ext) throw new Error('ছবিটা ঠিক নেই');
        const f = { name: 'section-' + Date.now() + '-' + Math.floor(Math.random() * 10000) + '.' + ext, buf: buf };
        add.push(f);
        return f.name;
      };
      const idxOf = function () { return list.findIndex(function (x) { return x.id === body.id; }); };
      if (body.action === 'add') {
        if (list.length >= 30) throw new Error('সর্বোচ্চ ৩০টি নতুন সেকশন রাখা যাবে');
        let base = String(body.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'section';
        let id = base, n = 2;
        while (list.some(function (x) { return x.id === id; })) id = base + '-' + (n++);
        list.push(sanitizeSection({ id: id, name: body.name, title: body.title, pill: body.pill, image: readImg(), packages: body.packages, rules: body.rules, enabled: body.enabled !== false, delivery: body.delivery, uidRequired: body.uidRequired }));
      } else if (body.action === 'update') {
        const i = idxOf(); if (i < 0) throw new Error('সেকশন পাওয়া যায়নি');
        const cur = Object.assign({}, list[i]);
        ['name', 'title', 'pill', 'packages', 'rules', 'delivery', 'uidRequired'].forEach(function (f) { if (f in body) cur[f] = body[f]; });
        if (body.enabled !== undefined) cur.enabled = !!body.enabled;
        const img = readImg();
        if (img) { if (cur.image) del.push(cur.image); cur.image = img; }
        else if (body.removeImage) { if (cur.image) del.push(cur.image); cur.image = null; }
        list[i] = sanitizeSection(cur);
      } else if (body.action === 'delete') {
        const i = idxOf(); if (i < 0) throw new Error('সেকশন পাওয়া যায়নি');
        const old = list.splice(i, 1)[0];
        if (old.image) del.push(old.image);
      } else if (body.action === 'move') {
        const i = idxOf(); const to = i + (body.dir === 'up' ? -1 : 1);
        if (i < 0 || to < 0 || to >= list.length) throw new Error('সরানো যাচ্ছে না');
        const t = list[i]; list[i] = list[to]; list[to] = t;
      } else if (body.action === 'toggle') {
        const i = idxOf(); if (i < 0) throw new Error('সেকশন পাওয়া যায়নি');
        list[i].enabled = !list[i].enabled;
      } else throw new Error('ভুল কাজ');
      const clean = sanitizeSections(list);
      let headingsNext = config.headings;
      const targetSecId = body.action === 'add' ? (list.length ? list[list.length - 1].id : null) : body.id;
      const wantHeading = typeof body.headingId === 'string' && body.headingId ? body.headingId : null;
      if (targetSecId && (wantHeading || headingList())) {
        const hs = effectiveHeadings();
        const ref = 'sec:' + targetSecId;
        hs.forEach(function (h) { h.items = h.items.filter(function (r) { return r !== ref; }); });
        if (body.action !== 'delete') {
          // No heading chosen: default to the first non-UID-Checker heading so
          // new products land above UID Checker (which stays second-last).
          const dest = hs.filter(function (h) { return h.id === wantHeading; })[0]
            || hs.filter(function (h) { return h.id !== 'uid-checker' && h.items.indexOf('prod:uc') === -1; })[0]
            || hs[0];
          if (dest) dest.items.push(ref);
        }
        headingsNext = sanitizeHeadings(hs);
      }
      await commit(Object.assign({}, config, { sections: clean.length ? clean : null, headings: headingsNext }), 'Update custom sections', add, del);
      if (body.action === 'add' || body.action === 'update') {
        const target = clean.filter(function (x) { return body.action === 'add' ? x.id === clean[clean.length - 1].id : x.id === body.id; })[0];
        if (target && Array.isArray(body.packages)) {
          if (!usersDb.stock || typeof usersDb.stock !== 'object') usersDb.stock = {};
          const keep = {};
          target.packages.forEach(function (pk, i) {
            keep[pk.id] = 1;
            const src = body.packages[i];
            if (src && src.stockCodes !== undefined) {
              if (!usersDb.stock[target.id]) usersDb.stock[target.id] = {};
              usersDb.stock[target.id][pk.id] = sanitizeCodes(src.stockCodes);
            }
          });
          if (usersDb.stock[target.id]) {
            Object.keys(usersDb.stock[target.id]).forEach(function (k) { if (!keep[k]) delete usersDb.stock[target.id][k]; });
          }
          touchStock(); saveUsers();
        }
      } else if (body.action === 'delete') {
        if (usersDb.stock) delete usersDb.stock[body.id];
        touchStock(); saveUsers();
      }
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/headings') {
      const body = await readJson(req, 64 * 1024);
      const list = effectiveHeadings();
      const idxOf = function () { return list.findIndex(function (h) { return h.id === body.id; }); };
      const steal = function (items, selfId) {
        list.forEach(function (h) { if (h.id !== selfId) h.items = h.items.filter(function (r) { return items.indexOf(r) === -1; }); });
      };
      if (body.action === 'add') {
        if (list.length >= 20) throw new Error('সর্বোচ্চ ২০টি heading রাখা যাবে');
        let base = String(body.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'heading';
        let id = base, n = 2;
        while (list.some(function (h) { return h.id === id; })) id = base + '-' + (n++);
        const h = sanitizeHeading({ id: id, title: body.title, enabled: body.enabled !== false, items: body.items });
        steal(h.items, id);
        list.push(h);
      } else if (body.action === 'update') {
        const i = idxOf(); if (i < 0) throw new Error('Heading পাওয়া যায়নি');
        const h = sanitizeHeading({ id: list[i].id, title: body.title, enabled: body.enabled !== false, items: body.items });
        steal(h.items, h.id);
        list[i] = h;
      } else if (body.action === 'delete') {
        const i = idxOf(); if (i < 0) throw new Error('Heading পাওয়া যায়নি');
        const old = list.splice(i, 1)[0];
        // Orphaned cards go to the first non-UID-Checker heading when there
        // is one, so products never end up under the UID Checker heading.
        const destH = list.filter(function (h) { return h.id !== 'uid-checker' && h.items.indexOf('prod:uc') === -1; })[0] || list[0];
        if (destH) old.items.forEach(function (r) { if (destH.items.indexOf(r) === -1) destH.items.push(r); });
      } else if (body.action === 'move') {
        const i = idxOf(); const to = i + (body.dir === 'up' ? -1 : 1);
        if (i < 0 || to < 0 || to >= list.length) throw new Error('সরানো যাচ্ছে না');
        const t = list[i]; list[i] = list[to]; list[to] = t;
      } else if (body.action === 'toggle') {
        const i = idxOf(); if (i < 0) throw new Error('Heading পাওয়া যায়নি');
        list[i].enabled = !list[i].enabled;
      } else throw new Error('ভুল কাজ');
      const cleanH = sanitizeHeadings(list);
      await commit(Object.assign({}, config, { headings: cleanH.length ? cleanH : null }), 'Update headings', [], []);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/reset') {
      const body = await readJson(req, 4096);
      const next = Object.assign({}, config);
      let del = [];
      if (body.kind === 'packages' || body.kind === 'product') {
        const key = body.kind === 'packages' ? 'ff' : body.key;
        const prod = Object.assign({}, config.prod);
        if (body.kind === 'packages') { const c = Object.assign({}, prod.ff); delete c.packages; if (Object.keys(c).length) prod.ff = c; else delete prod.ff; }
        else delete prod[key];
        next.prod = Object.keys(prod).length ? prod : null;
      } else if (body.kind === 'text') {
        const T = Object.assign({}, config.texts); delete T[body.id];
        next.texts = Object.keys(T).length ? T : null;
      } else if (body.kind === 'quick') {
        next.quick = null;
      } else if (body.kind === 'banners') {
        del = (config.banners || []).filter(isUploaded);
        next.banners = null;
      } else {
        if (IMG_KEYS.indexOf(body.kind) === -1) return sendJson(res, 400, { error: 'ভুল ধরন' });
        const old = imgGet(config, body.kind);
        if (old) del = [old];
        imgSet(next, body.kind, null);
      }
      await commit(next, 'Reset ' + String(body.kind), [], del);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/resync') {
      ready = initStorage();
      await ready;
      return sendJson(res, 200, currentView());
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (e) {
    if (e && e.message === 'too_large') return sendJson(res, 413, { error: 'ডাটা অনেক বড়' });
    if (e && e.message === 'bad_json') return sendJson(res, 400, { error: 'ভুল ডাটা' });
    return sendJson(res, 400, { error: (e && e.message) || 'কিছু একটা সমস্যা হয়েছে' });
  }
}


const POLICY_CSS = 'body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#06122e;color:#eaf2ff;line-height:1.7}main{max-width:860px;margin:0 auto;padding:28px 20px 60px}h1{color:#38bdf8;font-size:30px}h2{color:#7dd3fc;margin-top:28px}a{color:#38bdf8}.card{background:#0b1d45;border:1px solid #1d4ed8;border-radius:16px;padding:20px}small{color:#a8c3e8}';
function policyPage(title, body) {
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + ' | BD RUBEL TOP UP</title><meta name="description" content="' + title + ' for BD RUBEL TOP UP (bdrubeltopup.cyou)"><style>' + POLICY_CSS + '</style></head><body><main><p><a href="/">← BD RUBEL TOP UP</a></p>' + body + '</main></body></html>';
}
const PRIVACY_POLICY_HTML = policyPage('Privacy Policy', `
<h1>Privacy Policy</h1><p><small>Last updated: 22 December 2026 · BD RUBEL TOP UP · bdrubeltopup.cyou</small></p>
<div class="card"><strong>বাংলা সারসংক্ষেপ:</strong> আমরা শুধু অ্যাকাউন্ট, ওয়ালেট ও অর্ডার চালানোর জন্য দরকারি তথ্য রাখি। আমরা কখনো আপনার bKash/Nagad PIN বা OTP চাই না বা সংগ্রহ করি না। আপনার তথ্য বিক্রি করা হয় না। অ্যাকাউন্ট ও তথ্য মুছতে Telegram সাপোর্টে মেসেজ করুন: <a href="https://t.me/bdrubeltopup">t.me/bdrubeltopup</a></div>
<h2>1. Information we collect</h2><ul>
<li><strong>Google sign-in:</strong> when you sign in with Google we receive your name, email address and profile picture from Google to create and identify your account. We do not receive your Google password.</li>
<li><strong>Account and wallet:</strong> your account ID, support PIN, wallet balance, transaction history and order history.</li>
<li><strong>Orders:</strong> the package you buy, price, order status, and the Free Fire Player UID you enter for delivery (where a package needs one). Diamond Card codes delivered to you are stored with your order.</li>
<li><strong>Payments:</strong> payments are made through bKash / Nagad via our payment provider RupantorPay. We receive payment status, amount and transaction reference. <strong>We never ask for, see or store your bKash/Nagad PIN or OTP.</strong> Never share your PIN or OTP with anyone claiming to be us.</li>
<li><strong>Cookies/session:</strong> a secure session cookie keeps you signed in. We do not use advertising trackers.</li>
<li><strong>Support messages:</strong> information you send us on Telegram support.</li></ul>
<h2>2. How we use information</h2><p>To create your account, credit your wallet, deliver top-ups and Diamond Cards, prevent fraud and duplicate payments, show your order history, provide support, and keep the service secure. The homepage may show recent orders with buyer name, profile picture, package, price and time; email, Player UID and codes are never shown publicly.</p>
<h2>3. Sharing</h2><p>We do not sell personal information. Data is shared only with service providers needed to run the service: Google (sign-in), RupantorPay and bKash/Nagad (payments), Render (hosting), and GitHub (encrypted backup storage). Each provider processes data under its own privacy policy.</p>
<h2>4. Security and retention</h2><p>Passwords/secrets are never stored in plain text; account data is stored server-side with encrypted backup sync. We keep account and order records while your account is active and as needed for fraud prevention and legal/accounting purposes.</p>
<h2>5. Your rights and account deletion</h2><p>You may request access, correction or deletion of your account and personal data. See <a href="/account-deletion">Account Deletion</a> or message Telegram support: <a href="https://t.me/bdrubeltopup">https://t.me/bdrubeltopup</a>. After verification we delete your account, wallet record and personal data, except records we must keep for fraud/legal reasons. Remaining wallet balance should be used before deletion; deletion is permanent.</p>
<h2>6. Children</h2><p>This service involves payments and is intended for users aged 18 or older, or younger users only with a parent/guardian's permission and supervision. We do not knowingly collect data from children without such permission.</p>
<h2>7. Changes and contact</h2><p>We may update this policy; the updated date above will change. Questions: Telegram <a href="https://t.me/bdrubeltopup">t.me/bdrubeltopup</a>. BD RUBEL TOP UP is an independent top-up service and is not affiliated with Garena or Free Fire.</p>`);
const TERMS_HTML = policyPage('Terms of Service', `
<h1>Terms of Service</h1><p><small>Last updated: 22 December 2026 · BD RUBEL TOP UP</small></p>
<h2>Service</h2><p>BD RUBEL TOP UP sells game top-up packages and Diamond Cards for delivery to the Player UID or account you provide. We are an independent service, not affiliated with Garena/Free Fire.</p>
<h2>Your responsibilities</h2><ul><li>Enter the correct Player UID. Delivery to a wrong UID you provided cannot be reversed.</li><li>Keep your Google account secure. Never share any PIN or OTP — we never ask for them.</li><li>Users under 18 need parent/guardian permission.</li></ul>
<h2>Payments and wallet</h2><p>Prices are in BDT. Wallet balance can be used for purchases on this site and is not withdrawable as cash unless we agree otherwise in support. A payment is credited only after provider verification; the same transaction cannot be credited twice.</p>
<h2>Delivery and refunds</h2><p>Code-stock products deliver instantly after successful payment. Manual orders are delivered after payment confirmation. If we fail to deliver a paid order, contact Telegram support with your order details for redelivery or refund to wallet/original method as applicable. Completed deliveries to the UID provided are final.</p>
<h2>Fair use</h2><p>Fraud, fake payment proof, chargeback abuse or attempts to exploit the wallet may lead to account restriction and cancellation of pending orders.</p>
<h2>Contact</h2><p>Telegram: <a href="https://t.me/bdrubeltopup">t.me/bdrubeltopup</a> · Privacy: <a href="/privacy-policy">Privacy Policy</a></p>`);
const ACCOUNT_DELETION_HTML = policyPage('Account Deletion', `
<h1>Delete Your Account</h1><p><small>BD RUBEL TOP UP · bdrubeltopup.cyou</small></p>
<p>You can request deletion of your BD RUBEL TOP UP account and associated personal data at any time.</p>
<h2>How to request</h2><ol><li>Message our Telegram support: <a href="https://t.me/bdrubeltopup">https://t.me/bdrubeltopup</a></li><li>Write: "Account delete" and the email address of your Google account used on the site, plus your Support PIN if you know it.</li><li>We verify ownership, then delete your account.</li></ol>
<h2>What is deleted</h2><p>Your profile (name, email, picture), wallet record, order history and delivered codes are deleted. Limited payment/fraud-prevention records may be retained where legally required. <strong>Use any remaining wallet balance before requesting deletion — deletion is permanent and balance cannot be restored.</strong></p>
<p>বাংলা: অ্যাকাউন্ট মুছতে Telegram সাপোর্টে "Account delete" লিখে আপনার Google email পাঠান।</p>`);

const server = http.createServer((req, res) => {
  ready.then(function () { handle(req, res); }).catch(function () {
    try { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('500 Internal Server Error'); } catch (e) {}
  });
});

function handle(req, res) {
  let pathname;
  try {
    pathname = decodeURI(req.url.split('?')[0]);
  } catch (e) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('400 Bad Request');
  }


  if (pathname === '/api/payment/return') {
    const q = new URLSearchParams(req.url.split('?')[1] || '');
    const rec = payDb().records[String(q.get('record') || '')] || null;
    const dest = rec && rec.type === 'order' ? '/#my-orders' : '/#add-money';
    const done = function () { res.writeHead(302, { Location: dest }); res.end(); };
    if (rec && q.get('result') === 'success') {
      verifyAndComplete(rec, rec.transactionId).then(done).catch(done);
    } else done();
    return;
  }
  if (pathname.startsWith('/api/')) {
    return handleApi(req, res, pathname);
  }

  if (pathname === '/admin' || pathname === '/admin/') {
    const f = path.join(ROOT_DIR, 'admin.html');
    return fs.readFile(f, function (err, data) {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('admin.html পাওয়া যায়নি');
      }
      res.writeHead(200, {
        'Content-Type': MIME_TYPES['.html'],
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer'
      });
      res.end(data);
    });
  }

  if (pathname.startsWith('/uploads/')) {
    const name = pathname.slice('/uploads/'.length);
    if (!SAFE_FILE.test(name)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    return serveFile(path.join(UPLOAD_DIR, name), res, 'public, max-age=31536000, immutable');
  }

  if (pathname === '/app.apk' || pathname === '/download/app.apk') {
    const apkPath = path.join(ROOT_DIR, 'app.apk');
    return fs.stat(apkPath, function (err, st) {
      if (err || !st.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('404 Not Found');
      }
      res.writeHead(200, {
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Disposition': 'attachment; filename="BD-RUBEL-TOP-UP.apk"',
        'Content-Length': st.size,
        'Cache-Control': 'public, max-age=3600'
      });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(apkPath).pipe(res);
    });
  }

  if (pathname === '/privacy-policy' || pathname === '/privacy-policy/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    return res.end(req.method === 'HEAD' ? undefined : PRIVACY_POLICY_HTML);
  }
  if (pathname === '/terms' || pathname === '/terms/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    return res.end(req.method === 'HEAD' ? undefined : TERMS_HTML);
  }
  if (pathname === '/account-deletion' || pathname === '/account-deletion/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    return res.end(req.method === 'HEAD' ? undefined : ACCOUNT_DELETION_HTML);
  }

  if (pathname === '/robots.txt') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    return res.end(req.method === 'HEAD' ? undefined : ROBOTS_TXT);
  }

  if (pathname === '/sitemap.xml') {
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    return res.end(req.method === 'HEAD' ? undefined : SITEMAP_XML);
  }

  if (pathname === '/' || pathname === '' || pathname === '/index.html' || pathname === '/FFX.html') {
    return sendHome(req, res);
  }

  const filePath = path.normalize(path.join(ROOT_DIR, pathname));
  const rel = path.relative(ROOT_DIR, filePath);
  const base = path.basename(filePath).toLowerCase();
  const insideData = filePath === DATA_DIR || filePath.startsWith(DATA_DIR + path.sep);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('403 Forbidden');
  }
  if (insideData || BLOCKED_NAMES.has(base) || base.startsWith('.') || rel.split(path.sep).some(function (p) { return p === 'node_modules' || p.startsWith('.'); })) {
    return sendHome(req, res);
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {

      return sendHome(req, res);
    }
    serveFile(filePath, res, 'public, max-age=3600');
  });
}

function serveFile(filePath, res, cache) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  const stream = fs.createReadStream(filePath);
  stream.on('open', () => {
    res.setHeader('Content-Type', contentType);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', cache || 'public, max-age=3600');
    stream.pipe(res);
  });
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
    } else {
      res.end();
    }
  });
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
  if (!ADMIN_PASSWORD) console.log('⚠️  FFX-PASS সেট করা নেই — /admin লগইন বন্ধ থাকবে');
  if (!GOOGLE_CLIENT_ID) console.log('⚠️  GOOGLE_CLIENT_ID সেট করা নেই — Google লগইন বন্ধ থাকবে (GOOGLE-LOGIN-SETUP.md দেখুন)');
  console.log(USE_GH ? 'Storage: GitHub (' + (GH_REPO || '?') + ' @ ' + GH_BRANCH + ')' : 'Storage: লোকাল (FFX-G সেট করা নেই)');
});
