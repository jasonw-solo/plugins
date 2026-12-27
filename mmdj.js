export const meta = {
  id: 'mmdj',
  name: '妈妈短剧',
  version: '1.0.0',
  protocol: 1,
  kind: 'source',
  description: '妈妈短剧站内容源（剧场、栏目、已完结、搜索、详情与分集播放）。内容域会换，可在播放线路里切换。',
  author: 'local',
  mature: true,
  linkDomains: [
    'mmdj01.com',
    'kr7mxw2qa.com',
    'mamaduanju.com',
    '34.92.165.122',
  ],
};

// 当前内容域（由导航落地页跳转得到，2026-12-27 实测）。
const DEFAULT_ORIGIN = 'https://kr7mxw2qa.com';
const TIMEOUT_MS = 20000;
const PLAY_TIMEOUT_MS = 25000;
const MAX_TITLE = 200;
const MAX_DESC = 5000;
const MAX_TAG = 30;
const MAX_TAGS = 12;
const MAX_EPISODES = 120;
const PAGE_SIZE = 24;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
  + ' (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

// mamaduanju.com 是 rel=canonical 的品牌域，当前实测本机 DNS 解析失败，仅作备用。
const ENDPOINTS = [
  { id: 'main', label: '主线 kr7mxw2qa', url: 'https://kr7mxw2qa.com' },
  { id: 'brand', label: '品牌域 mamaduanju', url: 'https://mamaduanju.com' },
];

// 栏目取自首页导航（顺序即站点顺序，2026-12-27 实测 10 个）。
const CATEGORIES = [
  { id: 'mama-yuan-chuang', label: '全网原创' },
  { id: 'vip-zhuan-qu', label: 'VIP专区' },
  { id: 'hai-wai-duan-ju', label: '海外短剧' },
  { id: 'zhuan-shu-ding-zhi', label: '专属定制' },
  { id: 'nan-tong-duan-ju', label: '男同短剧' },
  { id: 'quan-wang-man-ju', label: '全网漫剧' },
  { id: 'se-ju-mo-gai', label: '涩剧魔改' },
  { id: 'wu-ye-cheng-ren', label: '午夜成人' },
  { id: 'fei-man-fan-ju', label: '绯漫番剧' },
  { id: 'mama-re-ju', label: 'MaMa热剧' },
];

const FINISHED = { id: 'finished', label: '已完结' };

const HOME_SECTIONS = [
  { id: 'theater', title: '剧场最新', path: '/theater' },
];

function currentOrigin(hg) {
  try {
    const cur = hg.endpoint && hg.endpoint.current;
    if (cur && typeof cur.url === 'string' && /^https:\/\//i.test(cur.url)) {
      return cur.url.replace(/\/+$/, '');
    }
  } catch (err) {
    /* 初始化阶段可能尚无当前线路，回退默认 origin */
  }
  return DEFAULT_ORIGIN;
}

function candidateOrigins(hg) {
  const list = [];
  const seen = {};
  const first = currentOrigin(hg);
  list.push(first);
  seen[first] = 1;
  for (const row of ENDPOINTS) {
    if (!seen[row.url]) {
      list.push(row.url);
      seen[row.url] = 1;
    }
  }
  return list;
}

function parsePage(cursor) {
  const page = Math.floor(Number(cursor));
  return Number.isFinite(page) && page > 1 ? page : 1;
}

function clipText(value, max) {
  if (value === undefined || value === null) return '';
  const text = String(value).trim().replace(/\s+/g, ' ');
  if (!text) return '';
  return text.length > max ? text.slice(0, max) : text;
}

function toInt(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function decodeEntities(text) {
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

function stripTags(html) {
  const body = String(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(body).replace(/\s+/g, ' ').trim();
}

// 属性单双引号都有、顺序不固定，逐个取。
function attrOf(tag, name) {
  const safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('\\b' + safe + '\\s*=\\s*(["\'])([\\s\\S]*?)\\1', 'i');
  const m = re.exec(String(tag || ''));
  return m ? m[2] : '';
}

function imageUrl(raw, base) {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  let url = raw.trim();
  if (url.startsWith('//')) url = 'https:' + url;
  else if (url.startsWith('/')) url = base + url;
  if (!/^https?:\/\//i.test(url)) return undefined;
  return url.split('#')[0];
}

// 站点结构标记：首页卡片 / 剧场卡片 / 栏目卡片 / 搜索结果 / Nuxt 数据。
// 404 兜底页与维护页不带这些标记，据此判断内容域是否还活着。
function pageAlive(html) {
  if (typeof html !== 'string' || html.length < 500) return false;
  return /home-desktop-card|class="fc\b|class="dc\b|result-row|__NUXT_DATA__/.test(html);
}

async function requestText(hg, url, ctx) {
  const res = await hg.http.fetch({
    url: url,
    responseType: 'text',
    charset: 'utf-8',
    credentials: 'omit',
    timeoutMs: TIMEOUT_MS,
    headers: {
      Accept: 'text/html,application/xhtml+xml',
      'User-Agent': UA,
    },
    signal: ctx && ctx.signal ? ctx.signal : undefined,
  });
  if (!res.ok) {
    hg.log.warn('上游请求失败', String(res.status), url.split('?')[0]);
    if (res.status === 404) throw new hg.PluginError('NOT_FOUND', '内容不存在或已下架');
    throw new hg.PluginError('UPSTREAM_ERROR', '上游请求失败（HTTP ' + res.status + '）', {
      retryable: res.status >= 500,
    });
  }
  return typeof res.data === 'string' ? res.data : '';
}

// 取页面：先用当前线路，页面缺结构标记时按顺序试其余候选（内容域会换）。
async function fetchPage(hg, path, ctx) {
  const origins = candidateOrigins(hg);
  let last = '';
  for (const origin of origins) {
    let html = '';
    try {
      html = await requestText(hg, origin + path, ctx);
    } catch (err) {
      last = String(err && err.message ? err.message : err);
      continue;
    }
    if (pageAlive(html)) return { origin: origin, html: html };
    last = '页面结构已变化或已被拦截';
  }
  if (ctx && ctx.signal && ctx.signal.aborted) {
    throw new hg.PluginError('UPSTREAM_ERROR', '请求已取消');
  }
  throw new hg.PluginError('UPSTREAM_CHANGED', last || '上游页面结构已变化或已被拦截');
}

const CARD_CLASS = /(?:^|\s)(?:fc|dc|home-desktop-card|result-row)(?:\s|$)/;

// 卡片：<a href="/drama/{slug}" class="fc|dc|home-desktop-card|result-row" title="标题">
// 剧场页另有一批 row 卡片是侧栏榜单，class 不含上面四项，自然被过滤。
function collectCards(html, base, limit) {
  const list = [];
  const seen = {};
  const src = String(html || '');
  const re = /<a\b[^>]*href="\/drama\/([A-Za-z0-9_-]{1,80})"[^>]*>/gi;
  let m;
  while ((m = re.exec(src))) {
    const slug = m[1];
    const tag = m[0];
    if (!CARD_CLASS.test(attrOf(tag, 'class'))) continue;
    if (seen[slug]) continue;
    // 卡片块只取到 </a>：块内文本属于这一张，避免读到相邻卡片的状态。
    let end = src.indexOf('</a>', m.index);
    if (end < 0 || end > m.index + 2400) end = m.index + 2400;
    const block = src.substring(m.index, Math.min(src.length, end + 4));
    let title = clipText(decodeEntities(attrOf(tag, 'title')), MAX_TITLE);
    if (!title) {
      const inner = /<(?:div|h3|span)\b[^>]*class="[^"]*(?:fc-title|result-title|dc-title)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|h3|span)>/i;
      const im = inner.exec(block);
      if (im) title = clipText(stripTags(im[1]), MAX_TITLE);
    }
    if (!title) continue;
    seen[slug] = 1;
    const row = { id: slug, title: title };
    const remarks = remarksFromText(stripTags(block));
    if (remarks) row.remarks = remarks;
    const img = /<img\b[^>]*>/i.exec(block);
    if (img) {
      const cover = imageUrl(attrOf(img[0], 'src') || attrOf(img[0], 'data-src')
        || attrOf(img[0], 'data-original'), base);
      if (cover) row.cover = cover;
    }
    list.push(row);
    if (list.length >= limit) break;
  }
  return list;
}

// 卡片外层的更新状态写在卡片文本里，各页文案不同（共19集 / 更新至10集 / 全集8集）。
function remarksFromText(text) {
  let m = /更新至\s*(\d{1,4})\s*集/.exec(text);
  if (m) return '更新至' + m[1] + '集';
  m = /全集\s*(\d{1,4})\s*集/.exec(text);
  if (m) return '全' + m[1] + '集';
  m = /共\s*(\d{1,4})\s*集/.exec(text);
  if (m) return '共' + m[1] + '集';
  m = /全\s*(\d{1,4})\s*集/.exec(text);
  if (m) return '全' + m[1] + '集';
  return '';
}

function remarksOf(row) {
  const total = toInt(row && row.totalEpisodes, 0);
  const updated = toInt(row && row.updatedEpisodes, 0);
  if (row && row.finished === true) return total ? '全' + total + '集' : '已完结';
  if (updated > 0) return '更新至' + updated + '集';
  if (total > 0) return '共' + total + '集';
  return '';
}

// 分类/完结/搜索页底部固定是「第 n 页 / 共 m 页」。
function totalPages(html, page) {
  const m = /第\s*(\d{1,4})\s*页\s*\/\s*共\s*(\d{1,4})\s*页/.exec(String(html || ''));
  if (!m) return page;
  const total = toInt(m[2], page);
  return total > page ? total : page;
}

const NUXT_RE = /<script[^>]*\bid="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i;
const WRAP_RE = /^(ShallowReactive|Reactive|Ref)$/;

// Nuxt 的 devalue 结构是「数组 + 下标引用」，这里按下标还原成普通对象。
function readNuxt(html) {
  const m = NUXT_RE.exec(String(html || ''));
  if (!m) return null;
  let data = null;
  try {
    data = JSON.parse(m[1]);
  } catch (err) {
    return null;
  }
  if (!Array.isArray(data)) return null;
  const memoIdx = [];
  const memoVal = [];

  function parse(i, depth) {
    if (typeof i !== 'number') return i;
    if (depth > 16) return undefined;
    for (let k = 0; k < memoIdx.length; k++) {
      if (memoIdx[k] === i) return memoVal[k];
    }
    const v = data[i];
    if (v === null || typeof v !== 'object') return v;
    const slot = memoIdx.length;
    memoIdx.push(i);
    memoVal.push(undefined);
    if (Array.isArray(v)) {
      if (v.length === 2 && typeof v[0] === 'string' && WRAP_RE.test(v[0])) {
        const wrapped = parse(v[1], depth + 1);
        memoVal[slot] = wrapped;
        return wrapped;
      }
      const arr = [];
      memoVal[slot] = arr;
      for (let a = 0; a < v.length; a++) arr.push(parse(v[a], depth + 1));
      return arr;
    }
    const obj = {};
    memoVal[slot] = obj;
    for (const key in v) {
      if (!Object.prototype.hasOwnProperty.call(v, key)) continue;
      obj[key] = parse(v[key], depth + 1);
    }
    return obj;
  }

  let start = 0;
  if (data[1] && typeof data[1] === 'object' && typeof data[1].data === 'number') {
    start = data[1].data;
  }
  return parse(start, 0);
}

// 详情页 payload 里作品对象带 slug + episodes；其余节点是相关推荐与评论。
function isDrama(node, slug) {
  return !!node && typeof node === 'object' && !Array.isArray(node)
    && node.slug === slug && Array.isArray(node.episodes) && !!node.id;
}

function findDrama(payload, slug) {
  if (!payload || typeof payload !== 'object') return null;
  const queue = [payload];
  const seen = [];
  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== 'object') continue;
    if (seen.indexOf(node) !== -1) continue;
    seen.push(node);
    if (isDrama(node, slug)) return node;
    if (Array.isArray(node)) {
      for (const item of node) queue.push(item);
    } else {
      for (const key in node) {
        if (!Object.prototype.hasOwnProperty.call(node, key)) continue;
        queue.push(node[key]);
      }
    }
  }
  return null;
}

function episodeLabel(ep, index) {
  const label = clipText(ep && ep.name, 20) || ('第' + (index + 1) + '集');
  return label.replace(/[#$]/g, ' ');
}

async function fetchDrama(hg, slug, ctx) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(slug)) {
    throw new hg.PluginError('INVALID_ARGUMENT', '作品标识不合法');
  }
  const page = await fetchPage(hg, '/drama/' + slug, ctx);
  const drama = findDrama(readNuxt(page.html), slug);
  if (!drama) throw new hg.PluginError('UPSTREAM_CHANGED', '详情页数据缺失');
  return drama;
}

function episodesOf(slug, drama) {
  const episodes = [];
  const rows = Array.isArray(drama.episodes) ? drama.episodes : [];
  for (let i = 0; i < rows.length && episodes.length < MAX_EPISODES; i++) {
    const ep = rows[i] || {};
    if (ep.hidden === true) continue;
    const idx = toInt(ep.idx, 0);
    if (!idx) continue;
    const row = {
      id: slug + '|' + drama.id + '|' + idx,
      index: episodes.length + 1,
      episodeNumber: idx,
      label: episodeLabel(ep, i),
    };
    if (ep.free === false) {
      row.locked = true;
      row.lockReason = '该集未解锁';
    }
    episodes.push(row);
  }
  return episodes;
}

function toMediaItem(row) {
  const media = { id: row.id, title: row.title, mediaId: row.id };
  if (row.remarks) media.remarks = row.remarks;
  if (row.cover) media.cover = { url: row.cover };
  return media;
}

function listResult(rows, page, html) {
  return {
    items: rows.map(toMediaItem),
    next: page < totalPages(html, page) ? String(page + 1) : null,
  };
}

function pickSlug(params) {
  const raw = params && (params.mediaId !== undefined ? params.mediaId : params.id);
  return clipText(raw, 80);
}

function findCategory(categoryId) {
  const id = typeof categoryId === 'string' ? categoryId.trim() : '';
  if (!id) return null;
  if (id === FINISHED.id) return FINISHED;
  for (const row of CATEGORIES) {
    if (row.id === id) return row;
  }
  return null;
}

function categoryPath(category, page) {
  const base = category.id === FINISHED.id ? '/finished' : '/category/' + category.id;
  // 分页一律 ?page=n；/category/{slug}/page/2 是 404。
  return page > 1 ? base + '?page=' + page : base;
}

// playInfo 是 POST；付费集返回 status:'n'，只报未解锁，不透传上游 error 与价格。
async function playStream(hg, raw, ctx) {
  const parts = String(raw === undefined || raw === null ? '' : raw).split('|');
  const slug = clipText(parts[0], 80);
  const dramaId = (parts[1] || '').replace(/[^0-9]/g, '');
  const idx = (parts[2] || '').replace(/[^0-9]/g, '');
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(slug) || !dramaId || !idx) {
    throw new hg.PluginError('INVALID_ARGUMENT', '分集标识不合法');
  }
  let payload = null;
  let last = '';
  for (const origin of candidateOrigins(hg)) {
    let res = null;
    try {
      res = await hg.http.fetch({
        url: origin + '/api/drama/playInfo',
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': UA,
          Referer: origin + '/',
        },
        body: JSON.stringify({ dramaId: Number(dramaId), episodeIdx: Number(idx) }),
        responseType: 'json',
        timeoutMs: PLAY_TIMEOUT_MS,
        credentials: 'omit',
        signal: ctx && ctx.signal ? ctx.signal : undefined,
      });
    } catch (err) {
      last = String(err && err.message ? err.message : err);
      continue;
    }
    if (!res.ok || !res.data || typeof res.data !== 'object') {
      last = 'HTTP ' + res.status;
      continue;
    }
    payload = res.data;
    break;
  }
  if (!payload) {
    throw new hg.PluginError('UPSTREAM_ERROR', last || '播放信息读取失败', { retryable: true });
  }
  // 免费集：status:'y' + data.episode.hlsUrl；付费集顶层 status:'n' 且无 data。
  if (payload.status !== 'y' || !payload.data || !payload.data.episode) {
    throw new hg.PluginError('CONTENT_LOCKED', '该集未解锁');
  }
  const access = payload.data.access;
  if (access && access.canPlay === false) {
    throw new hg.PluginError('CONTENT_LOCKED', '该集未解锁');
  }
  const url = clipText(payload.data.episode.hlsUrl, 800);
  if (!/^https?:\/\//i.test(url)) {
    throw new hg.PluginError('UPSTREAM_CHANGED', '播放地址缺失');
  }
  return { streams: [{ kind: 'media', format: 'hls', url: url, label: '默认' }] };
}

export default function (hg) {
  return {
    home: {
      async getSections(_params, ctx) {
        const sections = [];
        for (const def of HOME_SECTIONS) {
          const page = await fetchPage(hg, def.path, ctx);
          const rows = collectCards(page.html, page.origin, PAGE_SIZE);
          if (!rows.length) continue;
          sections.push({
            id: def.id,
            title: def.title,
            layout: 'grid',
            imageAspect: 'portrait',
            items: rows.map(toMediaItem),
            more: true,
          });
        }
        if (!sections.length) throw new hg.PluginError('UPSTREAM_CHANGED', '剧场分区为空');
        return { items: sections };
      },
    },

    catalog: {
      async getCategories() {
        const rows = [];
        for (const row of CATEGORIES) rows.push({ id: row.id, label: row.label });
        rows.push({ id: FINISHED.id, label: FINISHED.label });
        return rows;
      },

      async list(params, ctx) {
        const category = findCategory(params && params.categoryId);
        if (!category) throw new hg.PluginError('INVALID_ARGUMENT', '分类标识不合法');
        const page = parsePage(params && params.cursor);
        const res = await fetchPage(hg, categoryPath(category, page), ctx);
        const rows = collectCards(res.html, res.origin, PAGE_SIZE);
        if (!rows.length) throw new hg.PluginError('UPSTREAM_CHANGED', '栏目列表为空');
        return listResult(rows, page, res.html);
      },
    },

    search: {
      async search(params, ctx) {
        const query = params && typeof params.query === 'string' ? params.query.trim() : '';
        if (!query) throw new hg.PluginError('INVALID_ARGUMENT', '搜索关键词为空');
        const page = parsePage(params && params.cursor);
        // 实测搜索参数是 q；keyword 只会得到空结果页。
        let path = '/search?q=' + encodeURIComponent(clipText(query, 100));
        if (page > 1) path += '&page=' + page;
        const res = await fetchPage(hg, path, ctx);
        return listResult(collectCards(res.html, res.origin, PAGE_SIZE), page, res.html);
      },
    },

    media: {
      async getDetail(params, ctx) {
        const slug = pickSlug(params);
        const drama = await fetchDrama(hg, slug, ctx);
        const title = clipText(drama.title, MAX_TITLE);
        if (!title) throw new hg.PluginError('UPSTREAM_CHANGED', '作品标题缺失');
        const detail = {
          id: slug,
          mediaId: slug,
          title: title,
          playlists: [{ id: 'main', label: 'MaMa短剧', kind: 'main', episodes: episodesOf(slug, drama) }],
        };
        const description = clipText(stripTags(drama.description), MAX_DESC);
        if (description) detail.description = description;
        const author = clipText(drama.authorName, MAX_TITLE);
        if (author) detail.author = author;
        const remarks = remarksOf(drama);
        if (remarks) detail.remarks = remarks;
        const cover = imageUrl(drama.cover, currentOrigin(hg));
        if (cover) detail.cover = { url: cover };
        const tags = [];
        for (const raw of Array.isArray(drama.tags) ? drama.tags : []) {
          const name = clipText(raw, MAX_TAG);
          if (name && tags.indexOf(name) === -1) tags.push(name);
          if (tags.length >= MAX_TAGS) break;
        }
        if (tags.length) detail.tags = tags;
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const episodeId = params && params.episodeId !== undefined ? String(params.episodeId) : '';
        return await playStream(hg, episodeId, ctx);
      },

      matchUrl(params) {
        const url = params && typeof params.url === 'string' ? params.url.trim() : '';
        const m = /\/drama\/([A-Za-z0-9_-]{1,80})(?:[/?#]|$)/.exec(url);
        return m ? { mediaId: m[1] } : null;
      },
    },

    endpoints: {
      list() {
        return ENDPOINTS.map(function (row) {
          return { id: row.id, label: row.label, url: row.url };
        });
      },
    },
  };
}