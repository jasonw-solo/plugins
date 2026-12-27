/**
 * 2048ai — MarcoMovie 桌面端（Windows / iOS / macOS）async 脚本源
 *
 * 站点是 SPA（<div id="app"> 空壳），内容全部走公开 JSON 接口：
 *   GET /api/v1/categories                           分类（enabled/type=video|post）
 *   GET /api/v1/videos?page=&size=                   最新视频
 *   GET /api/v1/videos?categoryId=&page=&size=       视频分类
 *   GET /api/v1/videos/{id}                          视频详情（含 videoUrl m3u8）
 *   GET /api/v1/posts?[categoryId=]&page=&size=      社区图文
 *   GET /api/v1/posts/{id}                           帖子详情（image_text_video 才有 videoUrl）
 *   GET /api/v1/search?keyword=&page=&size=          搜索（结果只有 id/contentType）
 *
 * 接口基址来自前端包 index-DuMqBZqi.js 的 axios create(baseURL)，实测无需鉴权。
 * /recommended、/media 需要登录（401），不采用。
 *
 * 线路：用户给的 2048ai3.com / 2048dj01.com 实测连不上（301 到一次性域名后失败），
 * 实际工作的是 2048ai.vip 与 h5.w0f50nmh.work（同一份 SPA）+ mdaiapi 接口域。
 * 三条线路都保留在 A2_LINES 里做记录与 Referer；ext.host 可覆盖接口域。
 *
 * 媒体：videoUrl 形如 /jpd/... 或 jpg/... 的 m3u8，相对路径要补 A2_MEDIA；
 * 抽样 20 条里只有 4 条返回 200，其余 403（上游未同步或需登录），脚本照原样下发。
 * 封面是 webp 明文，但宿主不渲染 vod_pic，一律不填。
 *
 * 桌面端 req 是 async（js_source_host.dart:1034），所以全部 async/await。
 */

var A2_VERSION = '1.0.0';
var A2_API = 'https://mdaiapi.2346dv1m.work/api/v1';
var A2_SITE = 'https://2048ai.vip';
// 用户给的入口线路，全部保留；两条独立站实测不通，当前靠 A2_SITE + 接口域工作。
var A2_LINES = [
  'https://2048ai.vip',
  'https://2048ai3.com',
  'https://2048dj01.com'
];
// m3u8 相对路径的前缀域。
var A2_MEDIA = 'https://madou.ymkizv84.work';
var A2_TIMEOUT = 5000;
var A2_BUDGET = 10500;
var A2_DEAD = 0;
var A2_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
  + ' (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
var A2_MAIN = '2048ai';
var A2_PAGE_SIZE = 20;

// /categories 拉不到时的兜底分类（2026-12-27 实测 enabled 的视频分类）。
var A2_FALLBACK_CLASS = [
  { type_id: 'latest', type_name: '最新更新' },
  { type_id: 'cat:1', type_name: '国产自拍' },
  { type_id: 'cat:27', type_name: '每日更新' },
  { type_id: 'cat:2', type_name: 'AV-中文字幕' },
  { type_id: 'cat:8', type_name: 'AV-无码流出' },
  { type_id: 'cat:21', type_name: '反差母狗' },
  { type_id: 'cat:26', type_name: '每日吃瓜' },
  { type_id: 'posts', type_name: '社区图文' }
];

var A2_GLOBAL = typeof globalThis !== 'undefined'
  ? globalThis
  : (function () { return this; })();

function a2Log(msg) {
  try {
    if (typeof log === 'function') log('[2048ai] ' + msg);
  } catch (e) { /* 忽略 */ }
}

function a2Now() { return (new Date()).getTime(); }

function a2Begin() { A2_DEAD = a2Now() + A2_BUDGET; }

// 剩余预算内可等待的时间；不足 500ms 直接放弃，别再发新请求。
function a2Wait(want) {
  var left = A2_DEAD ? A2_DEAD - a2Now() : A2_BUDGET;
  var cap = want && want < left ? want : left;
  return cap >= 500 ? cap : 0;
}

function a2Clip(value, max) {
  if (value === undefined || value === null) return '';
  var text = String(value).replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' ');
  if (!text) return '';
  return text.length > max ? text.substring(0, max) : text;
}

function a2Int(value, fallback) {
  var n = parseInt(value, 10);
  return isFinite(n) && n > 0 ? n : fallback;
}

function a2IsArray(value) {
  return Object.prototype.toString.call(value) === '[object Array]';
}

function a2DecodeEntities(text) {
  return String(text === undefined || text === null ? '' : text)
    .replace(/&#x([0-9a-f]+);/gi, function (_m, hex) {
      return String.fromCharCode(parseInt(hex, 16));
    })
    .replace(/&#(\d+);/g, function (_m, dec) {
      return String.fromCharCode(parseInt(dec, 10));
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function a2StripTags(html) {
  var body = String(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return a2DecodeEntities(body).replace(/\s+/g, ' ');
}

function a2Qs(params) {
  var parts = [];
  for (var k in params) {
    if (!Object.prototype.hasOwnProperty.call(params, k)) continue;
    var v = params[k];
    if (v === undefined || v === null || v === '') continue;
    parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
  }
  return parts.length ? '?' + parts.join('&') : '';
}

function a2HostFn() {
  var fn = null;
  try {
    if (typeof req === 'function') fn = req;
  } catch (e) { fn = null; }
  if (!fn) {
    try {
      if (typeof request === 'function') fn = request;
    } catch (e) { fn = null; }
  }
  return fn;
}

async function a2Fetch(url, init) {
  var fn = a2HostFn();
  if (!fn) return { code: 0, body: '' };
  var opts = init || {};
  var headers = opts.headers || {};
  headers['User-Agent'] = headers['User-Agent'] || A2_UA;
  // 接口要按站点的 Referer 走，否则部分环境返回 401。
  headers['Referer'] = headers['Referer'] || A2_SITE + '/';
  headers.Accept = headers.Accept || 'application/json';
  opts.headers = headers;
  opts.method = opts.method || 'GET';
  var wait = a2Wait(opts.timeout || A2_TIMEOUT);
  if (!wait) return { code: 0, body: '' };
  opts.timeout = wait;
  var raw = null;
  try {
    raw = await fn(url, opts);
  } catch (e) {
    a2Log('请求异常 ' + e);
    return { code: 0, body: '' };
  }
  var code = 0;
  if (raw && typeof raw === 'object') {
    var n = Number(raw.code);
    code = isFinite(n) ? n : 0;
    if (typeof raw.content === 'string') raw = raw.content;
    else if (typeof raw.body === 'string') raw = raw.body;
    else raw = '';
  }
  return { code: code, body: typeof raw === 'string' ? raw : '' };
}

// 统一取 data：接口外层是 {code:200,data:...}；code 不是 200（含 401）一律当失败。
async function a2Json(path) {
  var res = await a2Fetch(A2_API + path);
  if (!res.body) return null;
  try {
    var payload = JSON.parse(res.body);
    if (!payload || Number(payload.code) !== 200) return null;
    return payload.data;
  } catch (e) {
    return null;
  }
}

// 列表项没有类型字段时按 contentType/postType 判断；视频 'v'、帖子 'p'。
function a2KindOf(item) {
  var t = String((item && (item.contentType || item.postType)) || '');
  if (t === 'post' || t.indexOf('image_text') === 0) return 'p';
  return 'v';
}

function a2Duration(sec) {
  var n = parseInt(sec, 10);
  if (!isFinite(n) || n <= 0) return '';
  var mm = Math.floor(n / 60);
  var ss = n % 60;
  return (mm > 0 ? mm + '分' : '') + ss + '秒';
}

function a2List(data, kind) {
  var items = data && a2IsArray(data.items) ? data.items : [];
  var out = [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    if (!it.id) continue;
    var k = kind || a2KindOf(it);
    var remark = k === 'p' ? '图文' : a2Duration(it.durationSec);
    var row = { vod_id: k + it.id, vod_name: a2Clip(it.title, 120) };
    if (remark) row.vod_remarks = remark;
    out.push(row);
  }
  return out;
}

function a2Page(data, page, kind) {
  var list = a2List(data, kind);
  var pages = data ? a2Int(data.totalPages, page) : page;
  var pagecount = pages > page ? pages : page;
  return { list: list, page: page, pagecount: pagecount, limit: list.length };
}

// m3u8 可能是绝对地址，也可能是 jpd/... 这种相对路径，统一补 A2_MEDIA。
function a2PlayUrl(raw) {
  var url = a2Clip(raw, 600);
  if (!url) return '';
  if (url.charAt(0) === '/') return A2_MEDIA + url;
  if (/^https?:\/\//i.test(url)) return url;
  return A2_MEDIA + '/' + url;
}

function a2SplitId(raw) {
  var text = a2Clip(raw, 40);
  var kind = text.charAt(0) === 'p' ? 'p' : 'v';
  var id = text.replace(/^[a-z]/i, '').replace(/[^0-9]/g, '');
  return { kind: kind, id: id, path: kind === 'p' ? '/posts/' : '/videos/' };
}

async function a2Classes() {
  var cats = await a2Json('/categories');
  if (!a2IsArray(cats) || !cats.length) return A2_FALLBACK_CLASS;
  var cls = [{ type_id: 'latest', type_name: '最新更新' }];
  var seen = { latest: 1 };
  for (var i = 0; i < cats.length; i++) {
    var c = cats[i] || {};
    if (!c.enabled || !c.id) continue;
    var tid = (c.type === 'post' ? 'post:' : 'cat:') + c.id;
    if (seen[tid]) continue;
    seen[tid] = 1;
    cls.push({ type_id: tid, type_name: a2Clip(c.name, 20) });
  }
  cls.push({ type_id: 'posts', type_name: '社区图文' });
  return cls;
}

async function a2HomeVod() {
  return { list: a2List(await a2Json('/videos' + a2Qs({ page: 1, size: A2_PAGE_SIZE })), 'v') };
}

async function a2Category(tid, pg) {
  var page = a2Int(pg, 1);
  var raw = a2Clip(tid, 40) || 'latest';
  if (raw === 'latest' || raw === 'home') {
    return a2Page(await a2Json('/videos' + a2Qs({ page: page, size: A2_PAGE_SIZE })), page, 'v');
  }
  if (raw === 'posts') {
    return a2Page(await a2Json('/posts' + a2Qs({ page: page, size: A2_PAGE_SIZE })), page, 'p');
  }
  var parts = a2SplitId(raw);
  if (!parts.id || raw.indexOf(':') < 0) {
    return { list: [], page: page, pagecount: page, limit: 0 };
  }
  // 详情路径带尾斜杠拼 id，列表接口不能带：/videos?categoryId=... 而不是 /videos/?...
  var listPath = parts.kind === 'p' ? '/posts' : '/videos';
  var data = await a2Json(listPath + a2Qs({
    categoryId: parts.id, page: page, size: A2_PAGE_SIZE
  }));
  return a2Page(data, page, parts.kind);
}

async function a2Search(wd, quick, pg) {
  var word = a2Clip(wd, 100);
  var page = a2Int(pg, 1);
  if (!word) return { list: [], page: page, pagecount: page, limit: 0 };
  var data = await a2Json('/search' + a2Qs({ keyword: word, page: page, size: A2_PAGE_SIZE }));
  return a2Page(data, page, '');
}

async function a2Detail(ids) {
  var list = [];
  var parts = String(ids === undefined || ids === null ? '' : ids).split(',');
  for (var i = 0; i < parts.length; i++) {
    var one = a2SplitId(parts[i]);
    if (!one.id) continue;
    var d = await a2Json(one.path + one.id);
    if (!d || !d.id) continue;
    var vod = { vod_id: one.kind + one.id, vod_name: a2Clip(d.title, 120) };
    var desc = a2Clip(a2StripTags(d.content || d.description || ''), 800);
    if (desc) vod.vod_content = desc;
    var actor = a2Clip(d.authorName, 60);
    if (actor) vod.vod_actor = actor;
    var cls = a2Clip(d.categoryName, 24);
    if (cls) vod.vod_class = cls;
    var remark = one.kind === 'p' ? '图文' : a2Duration(d.durationSec);
    if (remark) vod.vod_remarks = remark;
    if (a2PlayUrl(d.videoUrl)) {
      vod.vod_play_from = '2048ai';
      vod.vod_play_url = '正片$' + one.kind + one.id;
    }
    list.push(vod);
  }
  return { list: list };
}

async function a2Play(raw) {
  var one = a2SplitId(raw);
  if (!one.id) return { parse: 0, jx: 0, url: '', msg: '作品标识不合法' };
  var d = await a2Json(one.path + one.id);
  if (!d || !d.id) return { parse: 0, jx: 0, url: '', msg: '详情读取失败' };
  var url = a2PlayUrl(d.videoUrl);
  if (!url) return { parse: 0, jx: 0, url: '', msg: '该内容没有视频' };
  return {
    parse: 0,
    jx: 0,
    url: url,
    header: { 'User-Agent': A2_UA, 'Referer': A2_SITE + '/' }
  };
}

function a2ToString(value) {
  try {
    return JSON.stringify(value);
  } catch (e) {
    return '{"list":[]}';
  }
}

// ext.host 可指向接口域（含 /api/v1）或站点首页域（自动补 /api/v1）。
function a2UseHost(host) {
  if (typeof host !== 'string' || !/^https:\/\//i.test(host)) return false;
  var h = host.replace(/\/+$/, '');
  A2_API = /\/api\/v\d+$/i.test(h) ? h : h + '/api/v1';
  return true;
}

function init(cfg) {
  try {
    var ext = cfg && typeof cfg === 'object' && cfg.ext !== undefined ? cfg.ext : cfg;
    if (ext && typeof ext === 'object') {
      a2UseHost(ext.host);
    } else if (typeof ext === 'string' && ext) {
      var obj = JSON.parse(ext);
      if (obj && typeof obj === 'object') a2UseHost(obj.host);
    }
  } catch (e) { /* ext 不是 JSON 时忽略 */ }
  return '';
}

async function homeContent(filter) {
  a2Begin();
  return a2ToString({ class: await a2Classes(), filters: {} });
}
async function home(filter) { return homeContent(filter); }
async function homeVod() { a2Begin(); return a2ToString(await a2HomeVod()); }
async function categoryContent(tid, pg, filter, extend) { a2Begin(); return a2ToString(await a2Category(tid, pg)); }
async function detailContent(ids) { a2Begin(); return a2ToString(await a2Detail(ids)); }
async function searchContent(wd, quick, pg) { a2Begin(); return a2ToString(await a2Search(wd, quick, pg)); }
async function playerContent(flag, id) { a2Begin(); return a2ToString(await a2Play(id)); }

function category(tid, pg, filter, extend) { return categoryContent(tid, pg, filter, extend); }
function detail(ids) { return detailContent(ids); }
function search(wd, quick, pg) { return searchContent(wd, quick, pg); }
function play(flag, id) { return playerContent(flag, id); }

var A2_SPIDER = {
  init: init, home: home, homeContent: homeContent, homeVod: homeVod,
  category: category, categoryContent: categoryContent,
  detail: detail, detailContent: detailContent,
  search: search, searchContent: searchContent,
  play: play, playerContent: playerContent
};

if (typeof module !== 'undefined' && module && typeof module === 'object') {
  try { module.exports = A2_SPIDER; } catch (e) { /* 隔离环境忽略 */ }
}
if (typeof globalThis !== 'undefined') {
  try { globalThis.__JS_SPIDER__ = A2_SPIDER; } catch (e) { /* 忽略 */ }
}
try {
  if (typeof __jsEvalReturn === 'function') {
    __jsEvalReturn(function () { return A2_SPIDER; });
  }
} catch (e) { /* 非 CatVod 环境忽略 */ }

A2_GLOBAL.init = init;
A2_GLOBAL.homeContent = homeContent;
A2_GLOBAL.home = home;
A2_GLOBAL.homeVod = homeVod;
A2_GLOBAL.categoryContent = categoryContent;
A2_GLOBAL.detailContent = detailContent;
A2_GLOBAL.searchContent = searchContent;
A2_GLOBAL.playerContent = playerContent;
