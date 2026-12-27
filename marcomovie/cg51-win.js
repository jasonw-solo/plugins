/**
 * 51吃瓜 — MarcoMovie 桌面端（Windows / iOS / macOS）async 脚本源
 *
 * 站点与 911爆料网同属一套 Typecho 主题（/usr/themes/Mirages/），选择器一致：
 * 卡片 div#post-card-{id} / h2.post-card-title / 详情 h1.post-title / div.dplayer。
 *
 * 线路：入口 aacg10.com 是跳转页，指向官方发布页 https://www.rsphyhnmn.cc，
 * 发布页给出 4 条内容线路（2026-12-26 实测全部 200）。线路会换，所以脚本启动时
 * 并发探测这 4 条，命中即锁定；4 条全挂时回发布页解析当日换域再试一次。
 * 已知死站 51cg1.com / cg51.com / 52cgchigua.cn（超时或连接重置）不进候选。
 *
 * 桌面端 req 是 async（js_source_host.dart:1034），所以全部 async/await。
 * 站点结构与选择器细节见 cg51-spider.js（Android 同步版）。
 */

var C5_VERSION = '1.0.0';
// 发布页给出的 4 条线路，顺序即探测顺序。
var C5_LINES = [
  'https://baby.ydnhqwhl.cc',
  'https://buy.ydnhqwhl.cc',
  'https://ally.ydnhqwhl.cc',
  'https://d2bklv1j32lvpc.cloudfront.net'
];
// 跳转页最终落地的官方发布页：4 条线路都失效时从这里解析当日站群。
var C5_PUBLISH = 'https://www.rsphyhnmn.cc/';
// 发布页里会出现的死站与自身域名，永远不进候选。
var C5_DEAD_HOSTS = ['www.rsphyhnmn.cc', '51cg1.com', 'cg51.com', '52cgchigua.cn'];
var C5_ORIGIN = C5_LINES[0];
// 桌面端单次调用预算 12s；单请求 5s，探测请求 4s，C5_BUDGET 兜住整次调用。
var C5_TIMEOUT = 5000;
var C5_PROBE_TIMEOUT = 4000;
var C5_BUDGET = 10500;
var C5_DEAD = 0;
var C5_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
  + ' (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
var C5_MAIN = '51吃瓜';
// 每页实测 25 张卡；15 是保守阈值，只用来判断「还有没有下一页」。
var C5_PAGE_SIZE = 15;
var C5_MAX_CARDS = 60;
var C5_MAX_VIDEOS = 48;

// 分类取首页导航出现顺序（2026-12-26 实测 28 个）。
var C5_CATEGORIES = [
  { id: 'mrds', name: '每日大赛' },
  { id: 'whhj', name: '网黄合集' },
  { id: 'mrdg', name: '吃瓜榜单' },
  { id: 'qghj', name: '瓜友点播' },
  { id: 'rdsj', name: '热门大瓜' },
  { id: 'bkdg', name: '必看大瓜' },
  { id: 'ysyl', name: '成人视频' },
  { id: 'lldd', name: '伦理道德' },
  { id: 'jpdm', name: '精品动漫' },
  { id: 'thjx', name: '探花精选' },
  { id: 'xsxy', name: '学生校园' },
  { id: 'whhl', name: '网红黑料' },
  { id: 'snsn', name: '骚男骚女' },
  { id: 'whmx', name: '明星爆料' },
  { id: 'hwcg', name: '海外吃瓜' },
  { id: 'rrcg', name: '人人吃瓜' },
  { id: 'ldcg', name: '领导干部' },
  { id: 'jpll', name: '软萌甜妹' },
  { id: 'sjb', name: '竞技吃瓜' },
  { id: 'qubk', name: '吃瓜看戏' },
  { id: 'dcbq', name: '擦边撩骚' },
  { id: 'zzs', name: '性爱技巧' },
  { id: 'cgxw', name: '吃瓜新闻' },
  { id: '51djc', name: '51原创短剧' },
  { id: 'yczq', name: '原创博主' },
  { id: '51hd', name: '往期活动' },
  { id: 'wpcz', name: '今日吃瓜' },
  { id: 'cbdj', name: 'AI成人短剧' }
];

var C5_GLOBAL = typeof globalThis !== 'undefined'
  ? globalThis
  : (function () { return this; })();

function c5Log(msg) {
  try {
    if (typeof log === 'function') log('[51cg] ' + msg);
  } catch (e) { /* 忽略 */ }
}

function c5Now() { return (new Date()).getTime(); }

function c5Begin() { C5_DEAD = c5Now() + C5_BUDGET; }

// 剩余预算内可等待的时间；不足 500ms 直接放弃，别再发新请求。
function c5Wait(want) {
  var left = C5_DEAD ? C5_DEAD - c5Now() : C5_BUDGET;
  var cap = want && want < left ? want : left;
  return cap >= 500 ? cap : 0;
}

function c5Clip(value, max) {
  if (value === undefined || value === null) return '';
  var text = String(value).replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' ');
  if (!text) return '';
  return text.length > max ? text.substring(0, max) : text;
}

function c5Int(value, fallback) {
  var n = parseInt(value, 10);
  return isFinite(n) && n > 0 ? n : fallback;
}

function c5IsArray(value) {
  return Object.prototype.toString.call(value) === '[object Array]';
}

function c5DecodeEntities(text) {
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

function c5StripTags(html) {
  var body = String(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return c5DecodeEntities(body).replace(/\s+/g, ' ');
}

function c5HostFn() {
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

async function c5Fetch(url, init) {
  var fn = c5HostFn();
  if (!fn) return { code: 0, body: '' };
  var opts = init || {};
  var headers = opts.headers || {};
  headers['User-Agent'] = headers['User-Agent'] || C5_UA;
  // 候选线路各在不同域，Referer 跟随本次请求的目标域，避免跨域被拒。
  var ref = /^(https?:\/\/[^\/]+)/.exec(String(url));
  headers['Referer'] = headers['Referer'] || (ref ? ref[1] + '/' : C5_ORIGIN + '/');
  headers.Accept = headers.Accept || 'text/html,application/xhtml+xml';
  opts.headers = headers;
  opts.method = opts.method || 'GET';
  var wait = c5Wait(opts.timeout || C5_TIMEOUT);
  if (!wait) return { code: 0, body: '' };
  opts.timeout = wait;
  var raw = null;
  try {
    raw = await fn(url, opts);
  } catch (e) {
    c5Log('请求异常 ' + e);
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

// 线路返回 200 也可能是反诈/停机提示页，必须见到主题自身的结构标记才算有效。
function c5PageOk(html) {
  if (!html) return false;
  return /post-card-|post-title|page-navigator|dplayer/.test(html);
}

function c5Candidates() {
  var out = [];
  var seen = {};
  if (C5_ORIGIN) { out.push(C5_ORIGIN); seen[C5_ORIGIN] = 1; }
  for (var i = 0; i < C5_LINES.length; i++) {
    if (!seen[C5_LINES[i]]) { out.push(C5_LINES[i]); seen[C5_LINES[i]] = 1; }
  }
  return out;
}

async function c5TryBase(base, path, timeout) {
  var res = await c5Fetch(base + path, { timeout: timeout });
  return { base: base, body: c5PageOk(res.body) ? res.body : '' };
}

// 并发探测多条线路的同一个 path，返回第一个有效结果。
async function c5Race(bases, path, timeout) {
  if (!bases.length) return null;
  var tasks = [];
  for (var i = 0; i < bases.length; i++) tasks.push(c5TryBase(bases[i], path, timeout));
  var results = await Promise.all(tasks);
  for (var j = 0; j < results.length; j++) {
    if (results[j].body) return results[j];
  }
  return null;
}

function c5DeadHost(host) {
  if (!host || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return true;
  for (var i = 0; i < C5_DEAD_HOSTS.length; i++) {
    if (host === C5_DEAD_HOSTS[i]) return true;
  }
  // 统计、CDN、社交与外链域都不是内容站。
  return /(?:google|gstatic|baidu|cnzz|51\.la|telegram|t\.me|twitter|x\.com|facebook|jquery|jsdelivr|cloudflare|w3\.org)/i.test(host);
}

// 4 条固定线路全挂时，回发布页解析当日站群（域名会换，所以这里不能写死后缀）。
async function c5PublishLines() {
  var res = await c5Fetch(C5_PUBLISH, { timeout: C5_PROBE_TIMEOUT });
  if (!res.body) return [];
  var out = [];
  var seen = {};
  var re = /https?:\/\/([a-z0-9][a-z0-9.-]{3,60})/gi;
  var m;
  while ((m = re.exec(res.body))) {
    var host = m[1].toLowerCase();
    if (c5DeadHost(host)) continue;
    var base = 'https://' + host;
    if (seen[base]) continue;
    seen[base] = 1;
    out.push(base);
    if (out.length >= 8) break;
  }
  return out;
}

// 取页面：先用已锁定线路，失败后并发试其余候选，最后回发布页换域。
async function c5Page(path) {
  var res = await c5Fetch(C5_ORIGIN + path, { timeout: C5_PROBE_TIMEOUT });
  if (c5PageOk(res.body)) return res.body;
  var cands = c5Candidates();
  var rest = [];
  for (var i = 0; i < cands.length; i++) {
    if (cands[i] !== C5_ORIGIN) rest.push(cands[i]);
  }
  var hit = await c5Race(rest, path, C5_PROBE_TIMEOUT);
  if (hit) {
    C5_ORIGIN = hit.base;
    c5Log('锁定线路 ' + C5_ORIGIN);
    return hit.body;
  }
  var fresh = await c5PublishLines();
  var extra = [];
  for (var j = 0; j < fresh.length; j++) {
    if (fresh[j] !== C5_ORIGIN) extra.push(fresh[j]);
  }
  var hit2 = await c5Race(extra, path, C5_PROBE_TIMEOUT);
  if (hit2) {
    C5_ORIGIN = hit2.base;
    c5Log('发布页换域 ' + C5_ORIGIN);
    return hit2.body;
  }
  return '';
}

// 从 start 处的 div 开标签按嵌套层级配对，取出完整块。
function c5DivBlock(html, start) {
  var tagRe = /<(\/?)div\b[^>]*>/gi;
  var depth = 0;
  var i = start;
  var closed = false;
  while (i < html.length) {
    tagRe.lastIndex = i;
    var t = tagRe.exec(html);
    if (!t) break;
    depth += t[1] ? -1 : 1;
    i = t.index + t[0].length;
    if (depth === 0) { closed = true; break; }
  }
  return { text: html.substring(start, closed ? i : html.length), end: closed ? i : html.length };
}

function c5CardTitle(block) {
  var m = /<h2\b[^>]*post-card-title[^>]*>([\s\S]*?)<\/h2>/i.exec(block);
  if (!m) return '';
  return c5Clip(c5StripTags(m[1]), 200);
}

// 卡片外层以 id="post-card-{文章id}" 定位，标题在 h2.post-card-title。
function c5Cards(html, limit) {
  var list = [];
  var seen = {};
  var re = /<div\b[^>]*id="post-card-(\d{1,12})"[^>]*>/gi;
  var pos = 0;
  while (pos < html.length) {
    re.lastIndex = pos;
    var m = re.exec(html);
    if (!m) break;
    var block = c5DivBlock(html, m.index);
    pos = block.end > m.index ? block.end : m.index + m[0].length;
    var id = m[1];
    if (seen[id]) continue;
    var title = c5CardTitle(block.text);
    if (!title) continue;
    seen[id] = 1;
    list.push({ vod_id: id, vod_name: title });
    if (list.length >= limit) break;
  }
  return list;
}

function c5HasNext(html) {
  return /class="[^"]*page-navigator[^"]*"[\s\S]*?(?:class="[^"]*\bnext\b|>\s*下一页)/i.test(html);
}

// 页面属性单引号、双引号都有：data-config 常见单引号包裹的 JSON。
function c5Attr(tag, name) {
  var safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  var re = new RegExp('\\b' + safe + '\\s*=\\s*(["\'])([\\s\\S]*?)\\1', 'i');
  var m = re.exec(tag);
  return m ? m[2] : '';
}

function c5JsonAttr(tag, name) {
  var raw = c5Attr(tag, name);
  if (!raw) return null;
  var text = c5DecodeEntities(raw);
  try {
    var value = JSON.parse(text);
    return value && typeof value === 'object' ? value : null;
  } catch (e) {
    return null;
  }
}

// 视频线路：video.url 为主线路，video.urls[] 为不同域名的备用线路，video_h265 为 H.265。
function c5Lines(video, h265) {
  var rows = [];
  var seenUrl = {};
  function add(url, label, id) {
    if (!url || !/^https?:\/\//i.test(url) || seenUrl[url]) return;
    seenUrl[url] = 1;
    rows.push({ id: id, label: label, url: url });
  }
  if (video && typeof video.url === 'string') add(video.url, '默认', 'default');
  if (video && c5IsArray(video.urls)) {
    for (var i = 0; i < video.urls.length; i++) {
      var u = video.urls[i] || {};
      add(u.url, c5Clip(u.name, 30) || ('线路' + (i + 1)),
        c5Clip(u.id, 30) || ('l' + (i + 1)));
    }
  }
  if (h265 && typeof h265.url === 'string') add(h265.url, 'H.265', 'h265');
  var seenId = {};
  for (var j = 0; j < rows.length; j++) {
    var lid = rows[j].id || ('l' + (j + 1));
    while (seenId[lid]) lid = lid + '_' + j;
    seenId[lid] = 1;
    rows[j].id = lid;
  }
  return rows;
}

// 一篇正文可能内嵌多个 div.dplayer，每个视频算一集（合集帖最多几十个）。
function c5Videos(html) {
  var out = [];
  var seen = {};
  var re = /<div\b[^>]*class=["'][^"']*\bdplayer\b[^"']*["'][^>]*>/gi;
  var m;
  while ((m = re.exec(html))) {
    var tag = m[0];
    if (tag.indexOf('data-config=') === -1) continue;
    var cfg = c5JsonAttr(tag, 'data-config');
    if (!cfg || !cfg.video) continue;
    var lines = c5Lines(cfg.video, cfg.video_h265);
    if (!lines.length) continue;
    var vid = c5Clip(c5Attr(tag, 'data-video_id'), 64) || ('v' + (out.length + 1));
    if (seen[vid]) vid = vid + '-' + (out.length + 1);
    seen[vid] = 1;
    var rawTitle = c5Clip(c5Attr(tag, 'data-video_title'), 200);
    var num = /(\d{1,4})\s*$/.exec(rawTitle);
    out.push({ id: vid, title: rawTitle, number: num ? num[1] : '', lines: lines });
    if (out.length >= C5_MAX_VIDEOS) break;
  }
  return out;
}

// 以首个出现的线路 id 定义列顺序；不同集的线路集合可能不完全一致。
function c5Cols(videos) {
  var cols = [];
  var seen = {};
  for (var i = 0; i < videos.length; i++) {
    var lines = videos[i].lines;
    for (var j = 0; j < lines.length; j++) {
      if (seen[lines[j].id]) continue;
      seen[lines[j].id] = 1;
      cols.push({ id: lines[j].id, label: lines[j].label });
    }
  }
  return cols;
}

function c5LineOf(lines, lineId, index) {
  for (var i = 0; i < lines.length; i++) {
    if (lines[i].id === lineId) return lines[i];
  }
  return index < lines.length ? lines[index] : null;
}

function c5EpLabel(video, index) {
  var label = c5Clip(video.number, 20) || ('第' + (index + 1) + '集');
  return label.replace(/[#$]/g, ' ');
}

// 正文容器是 div[itemprop=articleBody]；开头挂着站点的推广条（内链按钮 + 最新地址/交流群），
// 只保留实际正文，否则详情页简介里全是推广文案。
function c5ContentText(html) {
  var m = /<div\b[^>]*itemprop="articleBody"[^>]*>/i.exec(html)
    || /<div\b[^>]*class="[^"]*post-content[^"]*"[^>]*>/i.exec(html);
  if (!m) return '';
  var block = c5DivBlock(html, m.index).text;
  // div.txt-apps 里全是推广按钮，整块连嵌套 div 一起删掉。
  var ad = /<div\b[^>]*class="[^"]*txt-apps[^"]*"[^>]*>/i.exec(block);
  while (ad) {
    var cut = c5DivBlock(block, ad.index);
    if (cut.end <= ad.index) break;
    block = block.substring(0, ad.index) + block.substring(cut.end);
    ad = /<div\b[^>]*class="[^"]*txt-apps[^"]*"[^>]*>/i.exec(block);
  }
  // 兜底：不在 txt-apps 里的裸推广按钮也一并去掉。
  block = block.replace(/<a\b[^>]*class="[^"]*btn-app[^"]*"[^>]*>[\s\S]*?<\/a>/gi, ' ');
  var text = c5StripTags(block)
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, ' ');
  // 推广语常连着出现两段（加入交流群 -> 官方QQ群），取最后一个再截正文首句。
  var lead = /(?:官方QQ群|交流群|电报群)/g;
  var lm, cutAt = -1;
  while ((lm = lead.exec(text))) {
    if (lm.index >= 200) break;
    cutAt = lm.index + lm[0].length;
  }
  if (cutAt >= 0) text = text.substring(cutAt);
  text = text.replace(/^[^0-9A-Za-z\u4e00-\u9fa5]+/, '').replace(/\s+/g, ' ');
  return c5Clip(text, 800);
}

async function c5Detail(ids) {
  var list = [];
  var parts = String(ids === undefined || ids === null ? '' : ids).split(',');
  for (var i = 0; i < parts.length; i++) {
    var id = parts[i].replace(/[^0-9]/g, '');
    if (!id) continue;
    var html = await c5Page('/archives/' + id + '/');
    if (!html) continue;
    var h1 = /<h1\b[^>]*post-title[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
    if (!h1) continue;
    var title = c5Clip(c5StripTags(h1[1]), 200);
    if (!title) continue;
    var vod = { vod_id: id, vod_name: title };
    var content = c5ContentText(html);
    if (content) vod.vod_content = content;
    var author = /<a\b[^>]*href="\/author\/[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(html);
    if (author) {
      var name = c5Clip(c5StripTags(author[1]), 60);
      if (name) vod.vod_actor = name;
    }
    var videos = c5Videos(html);
    if (videos.length) {
      var cols = c5Cols(videos);
      var from = [];
      var urls = [];
      for (var k = 0; k < cols.length; k++) {
        var eps = [];
        for (var v = 0; v < videos.length; v++) {
          var line = c5LineOf(videos[v].lines, cols[k].id, k);
          if (!line) continue;
          eps.push(c5EpLabel(videos[v], v) + '$' + id + '|' + videos[v].id + '|' + line.id);
        }
        if (!eps.length) continue;
        from.push(cols[k].label);
        urls.push(eps.join('#'));
      }
      if (from.length) {
        vod.vod_play_from = from.join('$$$');
        vod.vod_play_url = urls.join('$$$');
      }
    }
    list.push(vod);
  }
  return { list: list };
}

async function c5Play(id) {
  var parts = String(id === undefined || id === null ? '' : id).split('|');
  var articleId = (parts[0] || '').replace(/[^0-9]/g, '');
  var videoId = parts[1] || '';
  var lineId = parts[2] || '';
  if (!articleId) return { parse: 0, jx: 0, url: '', msg: '作品标识不合法' };
  var html = await c5Page('/archives/' + articleId + '/');
  if (!html) return { parse: 0, jx: 0, url: '', msg: '正文页读取失败' };
  var videos = c5Videos(html);
  if (!videos.length) return { parse: 0, jx: 0, url: '', msg: '该内容没有视频' };
  var video = videos[0];
  for (var i = 0; i < videos.length; i++) {
    if (videos[i].id === videoId) { video = videos[i]; break; }
  }
  var chosen = video.lines[0];
  for (var j = 0; j < video.lines.length; j++) {
    if (video.lines[j].id === lineId) { chosen = video.lines[j]; break; }
  }
  return {
    parse: 0,
    jx: 0,
    url: chosen.url,
    header: { 'User-Agent': C5_UA, 'Referer': C5_ORIGIN + '/' }
  };
}

function c5Home() {
  var cls = [{ type_id: 'latest', type_name: '最新吃瓜' }];
  for (var i = 0; i < C5_CATEGORIES.length; i++) {
    cls.push({
      type_id: 'cat:' + C5_CATEGORIES[i].id,
      type_name: C5_CATEGORIES[i].name
    });
  }
  return { class: cls, filters: {} };
}

async function c5HomeVod() {
  return { list: c5Cards(await c5Page('/'), C5_MAX_CARDS) };
}

async function c5Category(tid, pg) {
  var page = c5Int(pg, 1);
  var id = tid === undefined || tid === null ? '' : String(tid);
  var path;
  if (id === '' || id === 'latest' || id === 'home') {
    path = page <= 1 ? '/' : '/page/' + page + '/';
  } else {
    var slug = id.indexOf('cat:') === 0 ? id.substring(4) : id;
    if (!/^[a-z0-9-]{1,32}$/i.test(slug)) {
      return { list: [], page: page, pagecount: page, limit: 0 };
    }
    // 实测分类分页是 /category/{slug}/{n}/；带 page 段的 /category/{slug}/page/{n}/ 是 410。
    path = page <= 1 ? '/category/' + slug + '/' : '/category/' + slug + '/' + page + '/';
  }
  var html = await c5Page(path);
  var list = c5Cards(html, C5_MAX_CARDS);
  var pagecount = (list.length >= C5_PAGE_SIZE && c5HasNext(html)) ? page + 1 : page;
  return { list: list, page: page, pagecount: pagecount, limit: list.length };
}

async function c5Search(wd, quick, pg) {
  var word = c5Clip(wd, 100);
  var page = c5Int(pg, 1);
  if (!word) return { list: [], page: page, pagecount: page, limit: 0 };
  var base = '/search/' + encodeURIComponent(word) + '/';
  var html = await c5Page(page <= 1 ? base : base + page + '/');
  var list = c5Cards(html, C5_MAX_CARDS);
  var pagecount = (list.length >= C5_PAGE_SIZE && c5HasNext(html)) ? page + 1 : page;
  return { list: list, page: page, pagecount: pagecount, limit: list.length };
}

function c5ToString(value) {
  try {
    return JSON.stringify(value);
  } catch (e) {
    return '{"list":[]}';
  }
}

function c5UseHost(host) {
  if (typeof host === 'string' && /^https:\/\//i.test(host)) {
    C5_ORIGIN = host.replace(/\/+$/, '');
    return true;
  }
  return false;
}

function init(cfg) {
  try {
    var ext = cfg && typeof cfg === 'object' && cfg.ext !== undefined ? cfg.ext : cfg;
    if (ext && typeof ext === 'object') {
      c5UseHost(ext.host);
    } else if (typeof ext === 'string' && ext) {
      var obj = JSON.parse(ext);
      if (obj && typeof obj === 'object') c5UseHost(obj.host);
    }
  } catch (e) { /* ext 不是 JSON 时忽略 */ }
  return '';
}

async function homeContent(filter) { c5Begin(); return c5ToString(c5Home()); }
async function home(filter) { return homeContent(filter); }
async function homeVod() { c5Begin(); return c5ToString(await c5HomeVod()); }
async function categoryContent(tid, pg, filter, extend) { c5Begin(); return c5ToString(await c5Category(tid, pg)); }
async function detailContent(ids) { c5Begin(); return c5ToString(await c5Detail(ids)); }
async function searchContent(wd, quick, pg) { c5Begin(); return c5ToString(await c5Search(wd, quick, pg)); }
async function playerContent(flag, id) { c5Begin(); return c5ToString(await c5Play(id)); }

function category(tid, pg, filter, extend) { return categoryContent(tid, pg, filter, extend); }
function detail(ids) { return detailContent(ids); }
function search(wd, quick, pg) { return searchContent(wd, quick, pg); }
function play(flag, id) { return playerContent(flag, id); }

var C5_SPIDER = {
  init: init, home: home, homeContent: homeContent, homeVod: homeVod,
  category: category, categoryContent: categoryContent,
  detail: detail, detailContent: detailContent,
  search: search, searchContent: searchContent,
  play: play, playerContent: playerContent
};

if (typeof module !== 'undefined' && module && typeof module === 'object') {
  try { module.exports = C5_SPIDER; } catch (e) { /* 隔离环境忽略 */ }
}
if (typeof globalThis !== 'undefined') {
  try { globalThis.__JS_SPIDER__ = C5_SPIDER; } catch (e) { /* 忽略 */ }
}
try {
  if (typeof __jsEvalReturn === 'function') {
    __jsEvalReturn(function () { return C5_SPIDER; });
  }
} catch (e) { /* 非 CatVod 环境忽略 */ }

C5_GLOBAL.init = init;
C5_GLOBAL.homeContent = homeContent;
C5_GLOBAL.home = home;
C5_GLOBAL.homeVod = homeVod;
C5_GLOBAL.categoryContent = categoryContent;
C5_GLOBAL.detailContent = detailContent;
C5_GLOBAL.searchContent = searchContent;
C5_GLOBAL.playerContent = playerContent;