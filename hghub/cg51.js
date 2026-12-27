export const meta = {
  id: 'cg51',
  name: '51吃瓜',
  version: '1.0.1',
  protocol: 1,
  kind: 'source',
  description: '51吃瓜公开页面内容源（首页、栏目、搜索、正文与文内视频多线路播放）。站点常换内容域名，可在线路里切换。',
  author: 'local',
  mature: true,
  // 图床与视频 CDN 同站群，带站点 Referer 与桌面 UA 最稳妥（MarcoMovie 侧同样这么做）。
  defaultHeaders: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      + ' (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    'Referer': 'https://baby.ydnhqwhl.cc/',
  },
  linkDomains: [
    'aacg10.com',
    'www.rsphyhnmn.cc',
    'baby.ydnhqwhl.cc',
    'buy.ydnhqwhl.cc',
    'ally.ydnhqwhl.cc',
    'd2bklv1j32lvpc.cloudfront.net',
  ],
};

const DEFAULT_ORIGIN = 'https://baby.ydnhqwhl.cc';
const TIMEOUT_MS = 20000;
const MAX_TITLE = 200;
const MAX_DESC = 5000;
const MAX_TAG = 30;
const MAX_TAGS = 20;
const MAX_VIDEOS = 48;
const PAGE_SIZE = 25;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
  + ' (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

// 图床 pic.ksfwni.cn 的封面是 AES-128-CBC/Pkcs7 密文（站点前端 CryptoJS 解密，
// 密钥与黄果同站群一致），交给宿主原生 aes-cbc 变换，避免把密文当图片。
const IMG_HOSTS = ['pic.ksfwni.cn'];
const IMG_TRANSFORM = {
  type: 'aes-cbc',
  key: 'ZjVkOTY1ZGY3NTMzNjI3MA==',
  iv: 'OTdiNjAzOTRhYmMyZmJlMQ==',
};

// 封面统一去掉会过期的 query，再交给宿主解密；非图床地址原样保留。
// imageOnly=true 时只接受图床地址（详情页 og:image 恒定是站点默认社交图，不能当封面）。
function imageRef(url, imageOnly) {
  if (!url) return undefined;
  const hostMatch = /^https?:\/\/([^/?#]+)/i.exec(url);
  const host = hostMatch ? hostMatch[1].toLowerCase() : '';
  if (IMG_HOSTS.indexOf(host) < 0) return imageOnly ? undefined : { url: url };
  return {
    url: url.split('?')[0].split('#')[0],
    transform: { type: IMG_TRANSFORM.type, key: IMG_TRANSFORM.key, iv: IMG_TRANSFORM.iv },
  };
}

// 2026-12-27 实测四条内容线路全部可用（25 张卡/页）；入口发布页只用于人肉找新域名。
const ENDPOINTS = [
  { id: 'baby', label: '主线 baby', url: 'https://baby.ydnhqwhl.cc' },
  { id: 'buy', label: '备用 buy', url: 'https://buy.ydnhqwhl.cc' },
  { id: 'ally', label: '备用 ally', url: 'https://ally.ydnhqwhl.cc' },
  { id: 'cf', label: 'CloudFront 镜像', url: 'https://d2bklv1j32lvpc.cloudfront.net' },
];

// 栏目取自首页导航（顺序即站点顺序）。
const CATEGORIES = [
  { id: 'mrds', label: '每日大赛' },
  { id: 'whhj', label: '网黄合集' },
  { id: 'mrdg', label: '吃瓜榜单' },
  { id: 'qghj', label: '瓜友点播' },
  { id: 'rdsj', label: '热门大瓜' },
  { id: 'bkdg', label: '必看大瓜' },
  { id: 'ysyl', label: '成人视频' },
  { id: 'lldd', label: '伦理道德' },
  { id: 'jpdm', label: '精品动漫' },
  { id: 'thjx', label: '探花精选' },
  { id: 'xsxy', label: '学生校园' },
  { id: 'whhl', label: '网红黑料' },
  { id: 'snsn', label: '骚男骚女' },
  { id: 'whmx', label: '明星爆料' },
  { id: 'hwcg', label: '海外吃瓜' },
  { id: 'rrcg', label: '人人吃瓜' },
  { id: 'ldcg', label: '领导干部' },
  { id: 'jpll', label: '软萌甜妹' },
  { id: 'sjb', label: '竞技吃瓜' },
  { id: 'qubk', label: '吃瓜看戏' },
  { id: 'dcbq', label: '擦边撩骚' },
  { id: 'zzs', label: '性爱技巧' },
  { id: 'cgxw', label: '吃瓜新闻' },
  { id: '51djc', label: '51原创短剧' },
  { id: 'yczq', label: '原创博主' },
  { id: '51hd', label: '往期活动' },
  { id: 'wpcz', label: '今日吃瓜' },
  { id: 'cbdj', label: 'AI成人短剧' },
];

const HOME_SECTIONS = [
  { id: 'latest', title: '最新更新', path: '/' },
  { id: 'mrds', title: '每日大赛', path: '/category/mrds/' },
];

function apiUrl(hg, path) {
  let origin = DEFAULT_ORIGIN;
  try {
    const cur = hg.endpoint && hg.endpoint.current;
    if (cur && typeof cur.url === 'string' && /^https:\/\//i.test(cur.url)) {
      origin = cur.url.replace(/\/+$/, '');
    }
  } catch (err) {
    /* 初始化阶段回退默认 origin */
  }
  return origin + (path.startsWith('/') ? path : '/' + path);
}

function clipText(value, max) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text) return undefined;
  return text.length > max ? text.slice(0, max) : text;
}

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function textOf(node) {
  return node ? node.text() : '';
}

function parsePage(cursor) {
  const page = Math.floor(Number(cursor));
  return Number.isFinite(page) && page > 1 ? page : 1;
}

function findCategory(categoryId) {
  const id = typeof categoryId === 'string' ? categoryId.trim() : '';
  if (!id) return null;
  for (const row of CATEGORIES) {
    if (row.id === id) return row;
  }
  return null;
}

async function fetchHtml(hg, path, ctx) {
  const res = await hg.http.fetch({
    url: apiUrl(hg, path),
    responseType: 'text',
    charset: 'utf-8',
    credentials: 'omit',
    timeoutMs: TIMEOUT_MS,
    headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': UA },
    signal: ctx && ctx.signal ? ctx.signal : undefined,
  });
  if (!res.ok) {
    hg.log.warn('上游请求失败', String(res.status), path.split('?')[0]);
    if (res.status === 404) throw new hg.PluginError('NOT_FOUND', '内容不存在或已下架');
    throw new hg.PluginError('UPSTREAM_ERROR', '上游请求失败（HTTP ' + res.status + '）', {
      retryable: res.status >= 500,
    });
  }
  const html = typeof res.data === 'string' ? res.data : '';
  // 拦截页/维护页返回 200 但没有主题结构标记，按上游结构变化处理。
  if (html.length < 500 || !/post-card-|post-title|post-card/.test(html)) {
    throw new hg.PluginError('UPSTREAM_CHANGED', '上游页面结构已变化或已被拦截');
  }
  return html;
}

function removeSimpleBlocks(html, tag) {
  const re = new RegExp('<' + tag + '\\b[^>]*>[\\s\\S]*?<\\/' + tag + '>', 'gi');
  return html.replace(re, '');
}

// 删除带指定 class 的 div 及其完整子块（按 div 嵌套层级配对）。
function removeDivBlocks(html, classPattern) {
  let out = '';
  let pos = 0;
  const openRe = new RegExp('<div\\b[^>]*class="[^"]*(?:' + classPattern + ')[^"]*"[^>]*>', 'gi');
  while (pos < html.length) {
    openRe.lastIndex = pos;
    const m = openRe.exec(html);
    if (!m) {
      out += html.slice(pos);
      break;
    }
    out += html.slice(pos, m.index);
    const tagRe = /<(\/?)div\b[^>]*>/gi;
    let depth = 0;
    let i = m.index;
    let closed = false;
    while (i < html.length) {
      tagRe.lastIndex = i;
      const t = tagRe.exec(html);
      if (!t) break;
      depth += t[1] ? -1 : 1;
      i = t.index + t[0].length;
      if (depth === 0) {
        closed = true;
        break;
      }
    }
    pos = closed ? i : html.length;
  }
  return out;
}

// 正文开头挂着站点推广条（div.txt-apps 内按钮 + 最新地址/交流群），只留真正正文。
// 51吃瓜正文图片是普通 <img>，不需要像 911 那样剔除。
function cleanContent(rawHtml) {
  if (typeof rawHtml !== 'string') return '';
  let html = rawHtml;
  html = removeSimpleBlocks(html, 'script');
  html = removeSimpleBlocks(html, 'style');
  html = removeSimpleBlocks(html, 'ins');
  html = removeSimpleBlocks(html, 'iframe');
  html = removeDivBlocks(html, 'txt-apps');
  html = html.replace(/<a\b[^>]*class="[^"]*btn-app[^"]*"[^>]*>[\s\S]*?<\/a>/gi, '');
  html = html.replace(/<blockquote\b[^>]*>[\s\S]*?<\/blockquote>/gi, function (block) {
    return /最新地址|永久地址|回家地址|交流群|电报群/.test(block) ? '' : block;
  });
  html = html.replace(/<p>\s*<\/p>/gi, '');
  html = html.replace(/<div[^>]*>\s*<\/div>/gi, '');
  html = html.replace(/\n{3,}/g, '\n\n');
  return html.trim();
}

// 推广文案里常连着出现「加入交流群 / 官方QQ群」，描述只保留最后一处之后的正文首段。
function contentDigest(text) {
  const raw = typeof text === 'string' ? text : '';
  const lead = /(?:官方QQ群|交流群|电报群)/g;
  let m;
  let cutAt = -1;
  while ((m = lead.exec(raw))) {
    // 推广块在正文前段（实测群关键词落在 300 字符附近），超过 600 视为正文提及。
    if (m.index >= 600) break;
    cutAt = m.index + m[0].length;
  }
  const body = cutAt >= 0 ? raw.slice(cutAt) : raw;
  return clipText(body.replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' '), MAX_DESC);
}

function pushTags(raw, tags) {
  if (typeof raw !== 'string') return;
  for (const part of raw.split(/[,，、\/]/)) {
    const name = clipText(part, MAX_TAG);
    if (!name || tags.indexOf(name) !== -1) continue;
    tags.push(name);
    if (tags.length >= MAX_TAGS) break;
  }
}

function cardTags(card) {
  const info = card.select('.post-card-info')[0];
  if (!info) return undefined;
  const spans = info.select('span');
  const tags = [];
  if (spans.length) pushTags(textOf(spans[spans.length - 1]), tags);
  return tags.length ? tags : undefined;
}

function firstHttp() {
  for (let i = 0; i < arguments.length; i++) {
    const raw = arguments[i];
    if (typeof raw === 'string' && /^https?:\/\//i.test(raw.trim())) return raw.trim();
  }
  return undefined;
}

// 列表卡片封面是懒加载背景（div.blog-background[x-bg-loader-url]）；卡片里唯一的 <img>
// 是评论数图标，所以背景优先、img 只作兜底；详情页封面在 meta[property=image]。
// imageOnly=true 用于详情页：只认图床地址，丢弃 og:image 里的站点默认社交图。
function coverOf(node, imageOnly) {
  if (!node) return undefined;
  const lazy = node.select('[x-bg-loader-url^="http"]')[0] || node.select('[data-bg^="http"]')[0];
  if (lazy) {
    const src = firstHttp(lazy.attr('x-bg-loader-url'), lazy.attr('data-bg'));
    if (src) {
      const ref = imageRef(src, imageOnly);
      if (ref) return ref;
    }
  }
  const img = node.select('img')[0];
  if (img) {
    const src = firstHttp(img.attr('data-src'), img.attr('src'));
    if (src) {
      const ref = imageRef(src, imageOnly);
      if (ref) return ref;
    }
  }
  const meta = node.select('meta[property="image"]')[0]
    || node.select('meta[property="og:image"]')[0];
  if (meta) {
    const src = firstHttp(meta.attr('content'));
    if (src) {
      const ref = imageRef(src, imageOnly);
      if (ref) return ref;
    }
  }
  return undefined;
}

function listItemFromCard(card) {
  const idMatch = /^post-card-(\d+)$/.exec(card.attr('id') || '');
  if (!idMatch) return null;
  const title = clipText(textOf(card.select('h2.post-card-title')[0]), MAX_TITLE);
  if (!title) return null;
  const item = { id: idMatch[1], title: title, mediaId: idMatch[1] };
  const cover = coverOf(card);
  if (cover) item.cover = cover;
  const tags = cardTags(card);
  if (tags) item.tags = tags;
  const published = card.select('[itemprop="datePublished"]')[0];
  const stamp = published ? (published.attr('content') || textOf(published)) : '';
  const parsed = stamp ? Date.parse(stamp) : NaN;
  if (Number.isFinite(parsed)) item.publishedAt = parsed;
  return item;
}

function collectCards(root, limit) {
  const items = [];
  const seen = {};
  for (const card of root.select('div.post-card')) {
    const item = listItemFromCard(card);
    if (!item || seen[item.id]) continue;
    seen[item.id] = 1;
    items.push(item);
    if (limit && items.length >= limit) break;
  }
  return items;
}

// 列表页拿不到分集 id，不设 entryEpisodeId，由宿主取播放列表首集。
function toMediaItem(item) {
  const media = { id: item.id, title: item.title, mediaId: item.id };
  if (item.cover) media.cover = item.cover;
  if (item.tags) media.tags = item.tags;
  if (item.publishedAt !== undefined) media.publishedAt = item.publishedAt;
  return media;
}

function parseJsonAttr(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch (err) {
    /* 再尝试反转义后解析 */
  }
  const fixed = raw.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  try {
    return JSON.parse(fixed);
  } catch (err) {
    return null;
  }
}

// auth_key 首段是签名签发时刻而不是过期时刻，不能据此推算有效期；不声明 expiresAt，
// 交给宿主在 401/403 时按协议刷新（MarcoMovie 侧同样不声明）。

function addLine(lines, video, codec, label, id) {
  if (!video || typeof video.url !== 'string') return;
  if (!/^https?:\/\//i.test(video.url)) return;
  for (const item of lines) {
    if (item.url === video.url) return;
  }
  const format = video.type === 'hls' ? 'hls' : 'progressive';
  lines.push({ id: id, url: video.url, format: format, codec: codec, label: label });
}

// 一篇正文可能内嵌多个 div.dplayer（合集帖最多几十个），每个都单独算一集。
// 单视频：video.url 主线路，video.urls[] 备用域名，video_h265 为 H.265。
function extractVideos(root) {
  if (!root || !root.select) return [];
  const videos = [];
  const seenVideoIds = {};
  for (const node of root.select('div.dplayer')) {
    const cfg = parseJsonAttr(node.attr('data-config'));
    if (!cfg || !cfg.video) continue;
    const lines = [];
    addLine(lines, cfg.video, 'h264', '默认', 'default');
    if (Array.isArray(cfg.video.urls)) {
      for (let i = 0; i < cfg.video.urls.length; i++) {
        const u = cfg.video.urls[i];
        addLine(lines, { url: u.url, type: cfg.video.type }, 'h264',
          u.name || ('线路' + (i + 1)), u.id || ('l' + (i + 1)));
      }
    }
    addLine(lines, cfg.video_h265, 'hevc', 'H.265', 'h265');
    if (!lines.length) continue;
    const seenLineIds = {};
    for (let i = 0; i < lines.length; i++) {
      let lid = lines[i].id || ('l' + (i + 1));
      while (seenLineIds[lid]) lid = lid + '_' + i;
      seenLineIds[lid] = 1;
      lines[i].id = lid;
    }
    const order = videos.length + 1;
    let videoId = clipText(node.attr('data-video_id'), 64) || ('v' + order);
    if (seenVideoIds[videoId]) videoId = videoId + '-' + order;
    seenVideoIds[videoId] = 1;
    const rawTitle = clipText(node.attr('data-video_title'), MAX_TITLE) || '';
    const numMatch = /(\d{1,4})\s*$/.exec(rawTitle);
    videos.push({ id: videoId, title: rawTitle, number: numMatch ? numMatch[1] : '', lines: lines });
    if (videos.length >= MAX_VIDEOS) break;
  }
  return videos;
}

function lineToStream(line) {
  return { url: line.url, kind: 'media', format: line.format, codec: line.codec, label: line.label };
}

function hasNextPage(root) {
  return !!root.first('.page-navigator .next a') || !!root.first('.page-navigator li.next a');
}

// 正文容器 div[itemprop=articleBody]（兜底 div.post-content）。
function articleContent(root) {
  return root.first('div[itemprop="articleBody"]') || root.first('div.post-content') || null;
}

async function fetchArticleDetail(hg, id, ctx) {
  if (!/^\d{1,12}$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', '文章标识不合法');
  const html = await fetchHtml(hg, '/archives/' + id + '/', ctx);
  const root = hg.html.parse(html);
  const title = clipText(textOf(root.first('h1.post-title')), MAX_TITLE);
  if (!title) throw new hg.PluginError('UPSTREAM_CHANGED', '文章结构已变化');
  const content = articleContent(root);
  if (!content) throw new hg.PluginError('UPSTREAM_CHANGED', '文章正文缺失');
  const detail = { id: id, title: title, mediaId: id };
  const cover = coverOf(content.parent(), true) || coverOf(root, true);
  if (cover) detail.cover = cover;
  const authorName = clipText(textOf(root.first('ul.post-meta a[href^="/author/"]')), MAX_TITLE);
  if (authorName) detail.author = { id: 'author', name: authorName };
  const tags = [];
  for (const node of root.select('ul.post-meta a[href^="/category/"]')) {
    const tag = clipText(textOf(node), MAX_TAG);
    if (tag && tags.indexOf(tag) === -1) tags.push(tag);
    if (tags.length >= MAX_TAGS) break;
  }
  if (tags.length) detail.tags = tags;
  const videos = extractVideos(root);
  if (videos.length) {
    detail.videos = videos;
    detail.streams = videos[0].lines.slice(0, 16).map(lineToStream);

  }
  const contentHtml = cleanContent(content.outerHtml());
  if (!contentHtml) throw new hg.PluginError('UPSTREAM_CHANGED', '文章正文为空');
  detail.contentHtml = contentHtml;
  const digest = contentDigest(content.text());
  if (digest) detail.contentText = digest;
  return detail;
}

export default function (hg) {
  return {
    home: {
      async getSections(_params, ctx) {
        const sections = [];
        for (const def of HOME_SECTIONS) {
          const html = await fetchHtml(hg, def.path, ctx);
          const root = hg.html.parse(html);
          const cards = collectCards(root, PAGE_SIZE);
          if (!cards.length) continue;
          sections.push({
            id: def.id,
            title: def.title,
            layout: 'grid',
            imageAspect: 'portrait',
            items: cards.map(toMediaItem),
            more: true,
          });
        }
        if (!sections.length) throw new hg.PluginError('UPSTREAM_CHANGED', '首页分区缺失');
        return { items: sections };
      },
    },

    catalog: {
      async getCategories() {
        return CATEGORIES.map(function (row) {
          return { id: row.id, label: row.label };
        });
      },

      async list(params, ctx) {
        const category = findCategory(params && params.categoryId);
        if (!category) throw new hg.PluginError('INVALID_ARGUMENT', '分类标识不合法');
        const page = parsePage(params && params.cursor);
        // 实测分页是 /category/{slug}/{n}/；/category/{slug}/page/{n}/ 是 410。
        const path = page === 1
          ? '/category/' + category.id + '/'
          : '/category/' + category.id + '/' + page + '/';
        const html = await fetchHtml(hg, path, ctx);
        const root = hg.html.parse(html);
        const items = collectCards(root, PAGE_SIZE);
        if (!items.length) throw new hg.PluginError('UPSTREAM_CHANGED', '栏目列表为空');
        return {
          items: items.map(toMediaItem),
          next: hasNextPage(root) ? String(page + 1) : null,
        };
      },
    },

    articles: {
      async list(params, ctx) {
        const category = findCategory(params && params.categoryId);
        if ((params && params.categoryId) && !category) {
          throw new hg.PluginError('INVALID_ARGUMENT', '分类标识不合法');
        }
        const page = parsePage(params && params.cursor);
        const path = category
          ? (page === 1 ? '/category/' + category.id + '/' : '/category/' + category.id + '/' + page + '/')
          : (page === 1 ? '/' : '/page/' + page + '/');
        const html = await fetchHtml(hg, path, ctx);
        const root = hg.html.parse(html);
        const items = collectCards(root, PAGE_SIZE);
        if (!items.length) throw new hg.PluginError('UPSTREAM_CHANGED', '列表为空');
        return { items: items, next: hasNextPage(root) ? String(page + 1) : null };
      },

      async getDetail(params, ctx) {
        const id = pickArticleId(params);
        return await fetchArticleDetail(hg, id, ctx);
      },
    },

    search: {
      async search(params, ctx) {
        const query = params && typeof params.query === 'string' ? params.query.trim() : '';
        if (!query) throw new hg.PluginError('INVALID_ARGUMENT', '搜索关键词为空');
        const page = parsePage(params && params.cursor);
        const base = '/search/' + encodeURIComponent(query) + '/';
        const path = page === 1 ? base : base + page + '/';
        const html = await fetchHtml(hg, path, ctx);
        const root = hg.html.parse(html);
        return {
          items: collectCards(root, PAGE_SIZE).map(toMediaItem),
          next: hasNextPage(root) ? String(page + 1) : null,
        };
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = pickArticleId(params);
        const detail = await fetchArticleDetail(hg, id, ctx);
        // 每个内嵌视频映射为一集；纯图文文章作为单集并标记不可播放。
        const videos = detail.videos || [];
        const episodes = [];
        if (videos.length) {
          for (let i = 0; i < videos.length; i++) {
            const video = videos[i];
            episodes.push({
              id: video.id,
              index: i + 1,
              episodeNumber: i + 1,
              label: video.number || ('第' + (i + 1) + '集'),
            });
          }
        } else {
          episodes.push({
            id: id,
            index: 1,
            episodeNumber: 1,
            label: '正文',
            locked: true,
            lockReason: '该内容无视频',
          });
        }
        const result = {
          id: detail.id,
          title: detail.title,
          playlists: [{ id: 'main', label: '正文', kind: 'main', episodes: episodes }],
        };
        if (detail.cover !== undefined) result.cover = detail.cover;
        if (detail.contentText) result.description = detail.contentText;
        if (detail.tags) result.tags = detail.tags;
        if (detail.author) result.author = detail.author;
        if (detail.publishedAt !== undefined) result.publishedAt = detail.publishedAt;
        return result;
      },

      async resolvePlayback(params, ctx) {
        const mediaId = pickArticleId(params);
        const episodeId = params && params.episodeId !== undefined ? String(params.episodeId) : '';
        const serverId = params && params.serverId !== undefined ? String(params.serverId) : '';
        const detail = await fetchArticleDetail(hg, mediaId, ctx);
        const videos = detail.videos || [];
        if (!videos.length) throw new hg.PluginError('UNSUPPORTED', '该内容无视频');
        // episodeId 是内嵌视频 id；缺失或不匹配（如旧入口）时回退首个视频。
        let video = null;
        for (const row of videos) {
          if (row.id === episodeId) { video = row; break; }
        }
        if (!video) video = videos[0];
        const lines = video.lines;
        let picked = lines[0];
        for (const row of lines) {
          if (row.id === serverId) { picked = row; break; }
        }
        const servers = [];
        for (const row of lines) servers.push({ id: row.id, label: row.label });
        const result = { streams: [lineToStream(picked)], servers: servers };

        return result;
      },

      matchUrl(params) {
        const url = params && typeof params.url === 'string' ? params.url : '';
        const m = /\/archives\/(\d{1,12})\/?/.exec(url);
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

function pickArticleId(params) {
  if (!params || typeof params !== 'object') return '';
  for (const key of ['mediaId', 'id', 'articleId']) {
    const value = params[key];
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return '';
}