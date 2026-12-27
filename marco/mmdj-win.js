/**
 * MaMa短剧 — MarcoMovie 桌面端（Windows / iOS / macOS）async 脚本源
 *
 * 站点是 Nuxt3 SSR（rel=canonical 固定写 mamaduanju.com，实际服务域会换）：
 *   GET /                             首页（hero + 分区卡片 a.home-desktop-card title=）
 *   GET /theater                      剧场全量列表（a.fc，卡片里 "第1集 / 共19集"）
 *   GET /category/{slug}?page=n       栏目（a.dc，页面底部 "第 n 页 / 共 m 页"）
 *   GET /finished?page=n              已完结（同上）
 *   GET /search?q={kw}&page=n         搜索（a.result-row title=，参数名是 q 不是 keyword）
 *   GET /drama/{slug}                 详情（__NUXT_DATA__ 里的作品对象，含 id 与分集 free 标记）
 *   POST /api/drama/playInfo          {"dramaId":..,"episodeIdx":..} → data.episode.hlsUrl
 *
 * 线路：入口是 mama009/010.com 的落地页，/lp/xmtdj/go?to=h5 302 → 34.92.165.122:23004
 * → 当前内容域 kr7mxw2qa.com（会换）。mamaduanju.com 是品牌域，本机 DNS 解析失败。
 * ext.host 可直接钉内容域，换域时不必改脚本。
 *
 * 播放：playInfo 给出 /api/hls/vod.m3u8?t=... 直链（实测裸 curl 200，无需 Referer）。
 * 付费集：接口返回 status:'n' + payType/errorCode，脚本只报「该集未解锁」，不做绕过。
 */

var MM_VERSION = '1.0.1';
// 当前内容域（从 mama009.com 落地页跳转得到）。
var MM_ORIGIN = 'https://kr7mxw2qa.com';
// 品牌域与备用域：内容域换掉时按顺序探测。
var MM_LINES = [
  'https://kr7mxw2qa.com',
  'https://mamaduanju.com'
];
var MM_TIMEOUT = 5000;
var MM_BUDGET = 10500;
var MM_DEAD = 0;
var MM_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
  + ' (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
var MM_MAIN = 'MaMa短剧';
// 每页实测 24 张卡。
var MM_PAGE_SIZE = 24;
var MM_MAX_CARDS = 60;
var MM_MAX_EPISODES = 120;

// 栏目取自首页导航（2026-12-27 实测 10 个）。
var MM_CATEGORIES = [
  { slug: 'mama-yuan-chuang', name: '全网原创' },
  { slug: 'vip-zhuan-qu', name: 'VIP专区' },
  { slug: 'hai-wai-duan-ju', name: '海外短剧' },
  { slug: 'zhuan-shu-ding-zhi', name: '专属定制' },
  { slug: 'nan-tong-duan-ju', name: '男同短剧' },
  { slug: 'quan-wang-man-ju', name: '全网漫剧' },
  { slug: 'se-ju-mo-gai', name: '涩剧魔改' },
  { slug: 'wu-ye-cheng-ren', name: '午夜成人' },
  { slug: 'fei-man-fan-ju', name: '绯漫番剧' },
  { slug: 'mama-re-ju', name: 'MaMa热剧' }
];

var MM_GLOBAL = typeof globalThis !== 'undefined'
  ? globalThis
  : (function () { return this; })();

function mmLog(msg) {
  try {
    if (typeof log === 'function') log('[MaMa] ' + msg);
  } catch (e) { /* 忽略 */ }
}

function mmNow() { return (new Date()).getTime(); }

function mmBegin() { MM_DEAD = mmNow() + MM_BUDGET; }

// 剩余预算内可等待的时间；不足 500ms 直接放弃，别再发新请求。
function mmWait(want) {
  var left = MM_DEAD ? MM_DEAD - mmNow() : MM_BUDGET;
  var cap = want && want < left ? want : left;
  return cap >= 500 ? cap : 0;
}

function mmClip(value, max) {
  if (value === undefined || value === null) return '';
  var text = String(value).replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' ');
  if (!text) return '';
  return text.length > max ? text.substring(0, max) : text;
}

function mmInt(value, fallback) {
  var n = parseInt(value, 10);
  return isFinite(n) && n > 0 ? n : fallback;
}

function mmIsArray(value) {
  return Object.prototype.toString.call(value) === '[object Array]';
}

function mmDecodeEntities(text) {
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

function mmStripTags(html) {
  var body = String(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return mmDecodeEntities(body).replace(/\s+/g, ' ');
}

// 标签属性单引号、双引号都有；属性顺序不固定，逐个取。
function mmAttr(tag, name) {
  var safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  var re = new RegExp('\\b' + safe + '\\s*=\\s*(["\'])([\\s\\S]*?)\\1', 'i');
  var m = re.exec(tag);
  return m ? m[2] : '';
}

function mmHostFn() {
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

async function mmFetch(url, init) {
  var fn = mmHostFn();
  if (!fn) return { code: 0, body: '' };
  var opts = init || {};
  var headers = opts.headers || {};
  headers['User-Agent'] = headers['User-Agent'] || MM_UA;
  // 候选线路各在不同域，Referer 跟随本次请求的目标域，避免跨域被拒。
  var ref = /^(https?:\/\/[^\/]+)/.exec(String(url));
  headers['Referer'] = headers['Referer'] || (ref ? ref[1] + '/' : MM_ORIGIN + '/');
  headers.Accept = headers.Accept || 'text/html,application/xhtml+xml';
  opts.headers = headers;
  opts.method = opts.method || 'GET';
  var wait = mmWait(opts.timeout || MM_TIMEOUT);
  if (!wait) return { code: 0, body: '' };
  opts.timeout = wait;
  var raw = null;
  try {
    raw = await fn(url, opts);
  } catch (e) {
    mmLog('请求异常 ' + e);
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

// 站点结构标记：首页卡片 / 剧场卡片 / 栏目卡片 / 搜索结果 / Nuxt 数据。
// 只有 404 兜底页、维护页的名字里没有这些标记。
function mmPageOk(html) {
  if (!html) return false;
  return /home-desktop-card|class="fc\b|class="dc\b|result-row|__NUXT_DATA__/.test(html);
}

function mmCandidates() {
  var out = [];
  var seen = {};
  if (MM_ORIGIN) { out.push(MM_ORIGIN); seen[MM_ORIGIN] = 1; }
  for (var i = 0; i < MM_LINES.length; i++) {
    if (!seen[MM_LINES[i]]) { out.push(MM_LINES[i]); seen[MM_LINES[i]] = 1; }
  }
  return out;
}

async function mmTryBase(base, path, timeout) {
  var res = await mmFetch(base + path, { timeout: timeout });
  return { base: base, body: mmPageOk(res.body) ? res.body : '' };
}

// 桌面端单方法预算 12s：候选线路并发探测，取第一个有效响应。
function mmRace(bases, path, timeout) {
  return new Promise(function (resolve) {
    var left = bases.length;
    var settled = false;
    if (!left) { resolve(null); return; }
    for (var i = 0; i < bases.length; i++) {
      (function (base) {
        mmTryBase(base, path, timeout).then(function (hit) {
          if (settled) return;
          if (hit.body) { settled = true; resolve(hit); return; }
          left -= 1;
          if (left === 0) resolve(null);
        }, function () {
          if (settled) return;
          left -= 1;
          if (left === 0) resolve(null);
        });
      })(bases[i]);
    }
  });
}

// 取页面：先用已锁定线路，失败后并发试其余候选线路。
async function mmPage(path) {
  var res = await mmFetch(MM_ORIGIN + path, { timeout: MM_TIMEOUT });
  if (mmPageOk(res.body)) return res.body;
  var cands = mmCandidates();
  var rest = [];
  for (var i = 0; i < cands.length; i++) {
    if (cands[i] !== MM_ORIGIN) rest.push(cands[i]);
  }
  var hit = await mmRace(rest, path, MM_TIMEOUT);
  if (hit) {
    MM_ORIGIN = hit.base;
    mmLog('锁定线路 ' + MM_ORIGIN);
    return hit.body;
  }
  return '';
}

var MM_NUXT_RE = /<script[^>]*\bid="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i;
var MM_WRAP = /^(ShallowReactive|Reactive|Ref)$/;

// Nuxt 的 devalue 结构是「数组 + 下标引用」，这里按下标还原成普通对象。
function mmReadNuxt(html) {
  var m = MM_NUXT_RE.exec(String(html || ''));
  if (!m) return null;
  var data = null;
  try {
    data = JSON.parse(m[1]);
  } catch (e) {
    return null;
  }
  if (!mmIsArray(data)) return null;
  var memoIdx = [];
  var memoVal = [];

  function parse(i, depth) {
    if (typeof i !== 'number') return i;
    if (depth > 16) return undefined;
    for (var k = 0; k < memoIdx.length; k++) {
      if (memoIdx[k] === i) return memoVal[k];
    }
    var v = data[i];
    if (v === null || typeof v !== 'object') return v;
    var slot = memoIdx.length;
    memoIdx.push(i);
    memoVal.push(undefined);
    if (mmIsArray(v)) {
      if (v.length === 2 && typeof v[0] === 'string' && MM_WRAP.test(v[0])) {
        var wrapped = parse(v[1], depth + 1);
        memoVal[slot] = wrapped;
        return wrapped;
      }
      var arr = [];
      memoVal[slot] = arr;
      for (var a = 0; a < v.length; a++) arr.push(parse(v[a], depth + 1));
      return arr;
    }
    var obj = {};
    memoVal[slot] = obj;
    for (var key in v) {
      if (!Object.prototype.hasOwnProperty.call(v, key)) continue;
      obj[key] = parse(v[key], depth + 1);
    }
    return obj;
  }

  var start = 0;
  if (data[1] && typeof data[1] === 'object' && typeof data[1].data === 'number') {
    start = data[1].data;
  }
  return parse(start, 0);
}

// 详情页 payload 里作品对象带 slug + episodes；其余节点是相关推荐与评论。
function mmIsDrama(node, slug) {
  return !!node && typeof node === 'object' && !mmIsArray(node)
    && node.slug === slug && mmIsArray(node.episodes) && node.id;
}

function mmFindDrama(payload, slug) {
  if (!payload || typeof payload !== 'object') return null;
  var queue = [payload];
  var seen = [];
  while (queue.length) {
    var node = queue.shift();
    if (!node || typeof node !== 'object') continue;
    var dup = false;
    for (var s = 0; s < seen.length; s++) {
      if (seen[s] === node) { dup = true; break; }
    }
    if (dup) continue;
    seen.push(node);
    if (mmIsDrama(node, slug)) return node;
    if (mmIsArray(node)) {
      for (var i = 0; i < node.length; i++) queue.push(node[i]);
    } else {
      for (var key in node) {
        if (!Object.prototype.hasOwnProperty.call(node, key)) continue;
        queue.push(node[key]);
      }
    }
  }
  return null;
}

function mmRemarksOf(row) {
  var total = mmInt(row.totalEpisodes, 0);
  var updated = mmInt(row.updatedEpisodes, 0);
  if (row.finished === true) return total ? '全' + total + '集' : '已完结';
  if (updated > 0) return '更新至' + updated + '集';
  if (total > 0) return '共' + total + '集';
  return '';
}

// 卡片外层的更新状态写在卡片文本里（不同页面文案不同）。
function mmRemarksFromText(text) {
  var m = /更新至\s*(\d{1,4})\s*集/.exec(text);
  if (m) return '更新至' + m[1] + '集';
  m = /全集\s*(\d{1,4})\s*集/.exec(text);
  if (m) return '全' + m[1] + '集';
  m = /共\s*(\d{1,4})\s*集/.exec(text);
  if (m) return '共' + m[1] + '集';
  m = /全\s*(\d{1,4})\s*集/.exec(text);
  if (m) return '全' + m[1] + '集';
  return '';
}

var MM_CARD_CLASS = /(?:^|\s)(?:fc|dc|home-desktop-card|result-row)(?:\s|$)/;

// 列表卡片：<a href="/drama/{slug}" class="fc|dc|home-desktop-card|result-row" title="标题">
// 剧场页的 fc 卡片没有 title 属性，标题在 .fc-title 里，需要取块内文本兜底。
function mmCards(html, limit) {
  var list = [];
  var seen = {};
  var re = /<a\b[^>]*href="\/drama\/([A-Za-z0-9_-]{1,80})"[^>]*>/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var slug = m[1];
    var tag = m[0];
    var cls = mmAttr(tag, 'class');
    if (!MM_CARD_CLASS.test(cls)) continue;
    if (seen[slug]) continue;
    // 卡片块只取到 </a>：块内文本是这一张自己的状态，避免读到相邻卡片。
    var end = String(html).indexOf('</a>', m.index);
    if (end < 0 || end > m.index + 2400) end = m.index + 2400;
    var block = String(html).substring(m.index, Math.min(String(html).length, end + 4));
    var title = mmClip(mmDecodeEntities(mmAttr(tag, 'title')), 200);
    if (!title) {
      var inner = /<(?:div|h3|span)\b[^>]*class="[^"]*(?:fc-title|result-title)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|h3|span)>/i;
      var im = inner.exec(block);
      if (im) title = mmClip(mmStripTags(im[1]), 200);
    }
    if (!title) continue;
    seen[slug] = 1;
    var row = { vod_id: slug, vod_name: title };
    var remarks = mmRemarksFromText(mmStripTags(block));
    if (remarks) row.vod_remarks = remarks;
    list.push(row);
    if (list.length >= limit) break;
  }
  return list;
}

// 分类/完结/搜索页底部固定是「第 n 页 / 共 m 页」。
function mmTotalPages(html, page) {
  var m = /第\s*(\d{1,4})\s*页\s*\/\s*共\s*(\d{1,4})\s*页/.exec(String(html || ''));
  if (!m) return page;
  var total = mmInt(m[2], page);
  return total > page ? total : page;
}

// 分集地址形如 /drama/{slug}/ep-{n}；详情页 payload 已给 idx，这里只作为兜底。
// 分集名带付费标记：详情页不用点开播放就知道哪些集锁定。
function mmEpLabel(ep, index) {
  var label = mmClip(ep && ep.name, 20) || ('第' + (index + 1) + '集');
  label = label.replace(/[#$]/g, ' ');
  if (ep && ep.free === false) label += '·付费';
  return label;
}


async function mmDetailAsync(ids) {
  var list = [];
  var parts = String(ids === undefined || ids === null ? '' : ids).split(',');
  for (var i = 0; i < parts.length; i++) {
    var slug = mmClip(parts[i], 80);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(slug)) continue;
    var html = await mmPage('/drama/' + slug);
    if (!html) continue;
    var drama = mmFindDrama(mmReadNuxt(html), slug);
    if (!drama) continue;
    var vod = { vod_id: slug, vod_name: mmClip(drama.title, 200) };
    if (!vod.vod_name) continue;
    var desc = mmClip(mmStripTags(drama.description), 800);
    if (desc) vod.vod_content = desc;
    var author = mmClip(drama.authorName, 60);
    if (author) vod.vod_actor = author;
    var remarks = mmRemarksOf(drama);
    if (remarks) vod.vod_remarks = remarks;
    var eps = mmIsArray(drama.episodes) ? drama.episodes : [];
    var urls = [];
    var freeCount = 0;
    for (var e = 0; e < eps.length && urls.length < MM_MAX_EPISODES; e++) {
      var ep = eps[e] || {};
      if (ep.hidden === true) continue;
      var idx = mmInt(ep.idx, 0);
      if (!idx) continue;
      if (ep.free === true) freeCount++;
      urls.push(mmEpLabel(ep, e) + '$' + slug + '|' + drama.id + '|' + idx);
    }
    // 备注里补免费集数（只在部分锁定时提示，全免费不必提示）。
    if (urls.length && freeCount > 0 && freeCount < urls.length) {
      vod.vod_remarks = remarks
        ? remarks + ' · 免费' + freeCount + '集'
        : '免费' + freeCount + '集';
    }
    if (urls.length) {
      vod.vod_play_from = 'MaMa短剧';
      vod.vod_play_url = urls.join('#');
    }
    list.push(vod);
  }
  return { list: list };
}

// playInfo 是 POST；付费集返回 status:'n'，只报未解锁，不显示价格也不做绕过。
async function mmPlay(raw) {
  var parts = String(raw === undefined || raw === null ? '' : raw).split('|');
  var slug = mmClip(parts[0], 80);
  var dramaId = (parts[1] || '').replace(/[^0-9]/g, '');
  var idx = (parts[2] || '').replace(/[^0-9]/g, '');
  if (!slug || !dramaId || !idx) {
    return { parse: 0, jx: 0, url: '', msg: '作品标识不合法' };
  }
  var res = await mmFetch(MM_ORIGIN + '/api/drama/playInfo', {
    method: 'POST',
    headers: { 'content-type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ dramaId: Number(dramaId), episodeIdx: Number(idx) })
  });
  var payload = null;
  try {
    payload = JSON.parse(res.body);
  } catch (e) {
    return { parse: 0, jx: 0, url: '', msg: '播放信息读取失败' };
  }
  // 付费集：顶层 status:'n'、无 data，error 是上游英文（coin required），不透传。
  if (!payload || payload.status !== 'y' || !payload.data || !payload.data.episode) {
    return { parse: 0, jx: 0, url: '', msg: '该集未解锁' };
  }
  var access = payload.data.access;
  if (access && access.canPlay === false) {
    return { parse: 0, jx: 0, url: '', msg: '该集未解锁' };
  }
  var url = mmClip(payload.data.episode.hlsUrl, 800);
  if (!/^https?:\/\//i.test(url)) {
    return { parse: 0, jx: 0, url: '', msg: '播放地址缺失' };
  }
  return {
    parse: 0,
    jx: 0,
    url: url,
    header: { 'User-Agent': MM_UA }
  };
}

function mmHome() {
  var cls = [{ type_id: 'latest', type_name: '剧场最新' }];
  for (var i = 0; i < MM_CATEGORIES.length; i++) {
    cls.push({
      type_id: 'cat:' + MM_CATEGORIES[i].slug,
      type_name: MM_CATEGORIES[i].name
    });
  }
  cls.push({ type_id: 'finished', type_name: '已完结' });
  return { class: cls, filters: {} };
}

async function mmHomeVod() {
  return { list: mmCards(await mmPage('/theater'), MM_MAX_CARDS) };
}

async function mmCategory(tid, pg) {
  var page = mmInt(pg, 1);
  var id = tid === undefined || tid === null ? '' : String(tid);
  var path;
  if (id === '' || id === 'latest' || id === 'home') {
    path = '/theater';
    var home = await mmPage(path);
    var homeList = mmCards(home, MM_MAX_CARDS);
    return { list: homeList, page: 1, pagecount: 1, limit: homeList.length };
  }
  if (id === 'finished') {
    path = page <= 1 ? '/finished' : '/finished?page=' + page;
  } else {
    var slug = id.indexOf('cat:') === 0 ? id.substring(4) : id;
    if (!/^[a-z0-9-]{1,40}$/i.test(slug)) {
      return { list: [], page: page, pagecount: page, limit: 0 };
    }
    path = page <= 1 ? '/category/' + slug : '/category/' + slug + '?page=' + page;
  }
  var html = await mmPage(path);
  var list = mmCards(html, MM_MAX_CARDS);
  return { list: list, page: page, pagecount: mmTotalPages(html, page), limit: list.length };
}

async function mmSearch(wd, quick, pg) {
  var word = mmClip(wd, 100);
  var page = mmInt(pg, 1);
  if (!word) return { list: [], page: page, pagecount: page, limit: 0 };
  // 实测搜索页参数是 q；用 keyword 只会得到空结果页。
  var path = '/search?q=' + encodeURIComponent(word);
  if (page > 1) path += '&page=' + page;
  var html = await mmPage(path);
  var list = mmCards(html, MM_MAX_CARDS);
  return { list: list, page: page, pagecount: mmTotalPages(html, page), limit: list.length };
}

function mmToString(value) {
  try {
    return JSON.stringify(value);
  } catch (e) {
    return '{"list":[]}';
  }
}

function mmUseHost(host) {
  if (typeof host === 'string' && /^https:\/\//i.test(host)) {
    MM_ORIGIN = host.replace(/\/+$/, '');
    return true;
  }
  return false;
}

function init(cfg) {
  try {
    var ext = cfg && typeof cfg === 'object' && cfg.ext !== undefined ? cfg.ext : cfg;
    if (ext && typeof ext === 'object') {
      mmUseHost(ext.host);
    } else if (typeof ext === 'string' && ext) {
      var obj = JSON.parse(ext);
      if (obj && typeof obj === 'object') mmUseHost(obj.host);
    }
  } catch (e) { /* ext 不是 JSON 时忽略 */ }
  return '';
}

async function homeContent(filter) {
  mmBegin();
  return mmToString(mmHome());
}
async function home(filter) { return homeContent(filter); }
async function homeVod() { mmBegin(); return mmToString(await mmHomeVod()); }
async function categoryContent(tid, pg, filter, extend) {
  mmBegin();
  return mmToString(await mmCategory(tid, pg));
}
async function detailContent(ids) { mmBegin(); return mmToString(await mmDetailAsync(ids)); }
async function searchContent(wd, quick, pg) { mmBegin(); return mmToString(await mmSearch(wd, quick, pg)); }
async function playerContent(flag, id) { mmBegin(); return mmToString(await mmPlay(id)); }

function category(tid, pg, filter, extend) { return categoryContent(tid, pg, filter, extend); }
function detail(ids) { return detailContent(ids); }
function search(wd, quick, pg) { return searchContent(wd, quick, pg); }
function play(flag, id) { return playerContent(flag, id); }

var MM_SPIDER = {
  init: init, home: home, homeContent: homeContent, homeVod: homeVod,
  category: category, categoryContent: categoryContent,
  detail: detail, detailContent: detailContent,
  search: search, searchContent: searchContent,
  play: play, playerContent: playerContent
};

if (typeof module !== 'undefined' && module && typeof module === 'object') {
  try { module.exports = MM_SPIDER; } catch (e) { /* 隔离环境忽略 */ }
}
if (typeof globalThis !== 'undefined') {
  try { globalThis.__JS_SPIDER__ = MM_SPIDER; } catch (e) { /* 忽略 */ }
}
try {
  if (typeof __jsEvalReturn === 'function') {
    __jsEvalReturn(function () { return MM_SPIDER; });
  }
} catch (e) { /* 非 CatVod 环境忽略 */ }

MM_GLOBAL.init = init;
MM_GLOBAL.homeContent = homeContent;
MM_GLOBAL.home = home;
MM_GLOBAL.homeVod = homeVod;
MM_GLOBAL.categoryContent = categoryContent;
MM_GLOBAL.detailContent = detailContent;
MM_GLOBAL.searchContent = searchContent;
MM_GLOBAL.playerContent = playerContent;