export const meta = {
  id: 'ai2048',
  name: '2048ai',
  version: '1.0.0',
  protocol: 1,
  kind: 'source',
  description: '2048ai 公开 JSON 接口内容源（最新、分类、搜索、详情与播放）。媒体直链在 madou.ymkizv84.work，部分上游文件本身返回 403。',
  author: 'local',
  mature: true,
  linkDomains: [
    '2048ai.vip',
    'mdaiapi.2346dv1m.work',
    'madou.ymkizv84.work',
  ],
};

// 接口基址（来自站点打包 JS 的 axios baseURL）；媒体域用于补全根相对/裸相对地址。
const DEFAULT_ORIGIN = 'https://mdaiapi.2346dv1m.work';
const API_PATH = '/api/v1';
const MEDIA_ORIGIN = 'https://madou.ymkizv84.work';
const TIMEOUT_MS = 20000;
const PAGE_SIZE = 20;
const MAX_TITLE = 200;
const MAX_DESC = 5000;
const MAX_TAG = 30;
const MAX_TAGS = 20;

// 接口不可用时至少保证首页/图文入口可用。
const FALLBACK_CATEGORIES = [
  { id: 'latest', label: '最新' },
  { id: 'posts', label: '社区图文' },
];

function apiBase(hg) {
  try {
    const cur = hg.endpoint && hg.endpoint.current;
    if (cur && typeof cur.url === 'string' && /^https:\/\//i.test(cur.url)) {
      const origin = cur.url.replace(/\/+$/, '');
      return origin.endsWith(API_PATH) ? origin : origin + API_PATH;
    }
  } catch (err) {
    /* 初始化阶段回退默认接口 */
  }
  return DEFAULT_ORIGIN + API_PATH;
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

function parsePage(cursor) {
  const page = Math.floor(Number(cursor));
  return Number.isFinite(page) && page > 1 ? page : 1;
}

// 媒体地址有三种形态：绝对、根相对（/jpd/…）、无前导斜杠（jpe/…）。
function mediaUrl(raw) {
  const url = typeof raw === 'string' ? raw.trim() : '';
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  if (url.charAt(0) === '/') return MEDIA_ORIGIN + url;
  return MEDIA_ORIGIN + '/' + url;
}

function mediaIdOf(kind, rawId) {
  const num = String(rawId === undefined || rawId === null ? '' : rawId).replace(/[^0-9]/g, '');
  return num ? kind + num : '';
}

async function request(hg, path, ctx, init) {
  const options = Object.assign({}, init || {});
  options.url = apiBase(hg) + path;
  options.responseType = 'json';
  options.timeoutMs = TIMEOUT_MS;
  // 公开接口按匿名请求处理，避免宿主带上站点 Cookie 触发风控。
  options.credentials = 'omit';
  options.headers = Object.assign({ Accept: 'application/json' }, options.headers || {});
  if (ctx && ctx.signal) options.signal = ctx.signal;
  const res = await hg.http.fetch(options);
  if (!res.ok) {
    hg.log.warn('上游请求失败', String(res.status), path.split('?')[0]);
    if (res.status === 401 || res.status === 403) {
      throw new hg.PluginError('AUTH_REQUIRED', '上游要求登录后才能访问');
    }
    if (res.status === 404) throw new hg.PluginError('NOT_FOUND', '内容不存在或已下架');
    throw new hg.PluginError('UPSTREAM_ERROR', '上游请求失败（HTTP ' + res.status + '）', {
      retryable: res.status >= 500,
    });
  }
  const body = res.data;
  // 外层统一是 {code:200,data:…}；code 不是 200（含 401 未登录）一律当失败。
  if (!body || typeof body !== 'object' || Number(body.code) !== 200) {
    const msg = body && typeof body.msg === 'string' ? body.msg : '';
    if (Number(body && body.code) === 401) {
      throw new hg.PluginError('AUTH_REQUIRED', '上游要求登录后才能访问');
    }
    throw new hg.PluginError('UPSTREAM_CHANGED', msg || '上游响应结构已变化');
  }
  return body.data;
}

function listFrom(data) {
  if (!data || typeof data !== 'object') return { items: [], page: 1, totalPages: 1, total: 0 };
  return {
    items: Array.isArray(data.items) ? data.items : [],
    page: toNumber(data.page) || 1,
    totalPages: toNumber(data.totalPages) || 1,
    total: toNumber(data.total) || 0,
  };
}

function toMediaItem(row, kind) {
  if (!row || row.id === undefined || row.id === null) return null;
  const title = clipText(row.title, MAX_TITLE);
  const id = mediaIdOf(kind, row.id);
  if (!title || !id) return null;
  const item = { id: id, title: title, mediaId: id };
  const cover = mediaUrl(row.coverUrl);
  if (/^https:\/\//i.test(cover)) item.cover = { url: cover };
  const duration = toNumber(row.durationSec);
  if (duration !== undefined && duration > 0) item.durationSec = duration;
  const views = toNumber(row.viewCount);
  if (views !== undefined) item.stats = { hot: views };
  const author = clipText(row.authorName, MAX_TITLE);
  if (author) item.author = { id: 'author', name: author };
  const tags = [];
  if (Array.isArray(row.tags)) {
    for (const raw of row.tags) {
      const tag = clipText(raw, MAX_TAG);
      if (tag && tags.indexOf(tag) === -1) tags.push(tag);
      if (tags.length >= MAX_TAGS) break;
    }
  }
  if (tags.length) item.tags = tags;
  return item;
}

function categorySpec(categoryId) {
  const id = typeof categoryId === 'string' ? categoryId.trim() : '';
  if (id === 'latest') return { kind: 'v', path: '/videos' };
  if (id === 'posts') return { kind: 'p', path: '/posts' };
  let m = /^cat:(\d{1,12})$/.exec(id);
  if (m) return { kind: 'v', path: '/videos?categoryId=' + m[1] };
  m = /^post:(\d{1,12})$/.exec(id);
  if (m) return { kind: 'p', path: '/posts?categoryId=' + m[1] };
  return null;
}

function appendParams(path, page) {
  return path + (path.indexOf('?') === -1 ? '?' : '&') + 'page=' + page + '&size=' + PAGE_SIZE;
}

function pickKindByType(row, fallback) {
  if (row && typeof row.contentType === 'string') {
    return row.contentType === 'post' ? 'p' : 'v';
  }
  return fallback;
}

// 详情：视频与图文帖是两套接口；图文帖正文是纯文本，图片单独给。
async function fetchItem(hg, mediaId, ctx) {
  const m = /^([vp])(\d{1,12})$/.exec(typeof mediaId === 'string' ? mediaId.trim() : '');
  if (!m) throw new hg.PluginError('INVALID_ARGUMENT', '作品标识不合法');
  const kind = m[1];
  const data = await request(hg, (kind === 'p' ? '/posts/' : '/videos/') + m[2], ctx);
  if (!data || typeof data !== 'object') throw new hg.PluginError('UPSTREAM_CHANGED', '作品结构已变化');
  const title = clipText(data.title, MAX_TITLE);
  if (!title) throw new hg.PluginError('UPSTREAM_CHANGED', '作品标题缺失');
  const item = { id: mediaId, title: title, mediaId: mediaId, kind: kind, row: data };
  return item;
}

function detailOf(item) {
  const row = item.row || {};
  const result = { id: item.id, title: item.title };
  const cover = mediaUrl(row.coverUrl);
  if (/^https:\/\//i.test(cover)) result.cover = { url: cover };
  const desc = clipText(row.content || row.description, MAX_DESC);
  if (desc) result.description = desc;
  const author = clipText(row.authorName, MAX_TITLE);
  if (author) result.author = { id: 'author', name: author };
  const category = clipText(row.categoryName, MAX_TAG);
  if (category) result.tags = [category];
  const duration = toNumber(row.durationSec);
  if (duration !== undefined && duration > 0) result.durationSec = duration;
  // 图文帖的图片是绝对地址；正文本身是纯文本，图片按段落拼进 contentHtml。
  if (item.kind === 'p' && Array.isArray(row.images)) {
    const parts = [];
    for (const raw of row.images) {
      const url = mediaUrl(raw);
      if (/^https:\/\//i.test(url)) parts.push('<p><img src="' + url.replace(/"/g, '%22') + '"></p>');
      if (parts.length >= 30) break;
    }
    if (parts.length) result.contentHtml = parts.join('');
  }
  const videoUrl = mediaUrl(row.videoUrl);
  const episode = {
    id: item.id,
    index: 1,
    episodeNumber: 1,
    label: item.kind === 'p' ? '图文' : '正片',
  };
  if (duration !== undefined && duration > 0) episode.durationSec = duration;
  if (!/^https:\/\//i.test(videoUrl)) {
    episode.locked = true;
    episode.lockReason = item.kind === 'p' ? '该图文无视频' : '该内容无播放地址';
  }
  result.playlists = [{ id: 'main', label: item.kind === 'p' ? '图文' : '正片', kind: 'main', episodes: [episode] }];
  return result;
}

export default function (hg) {
  return {
    home: {
      async getSections(_params, ctx) {
        const data = listFrom(await request(hg, appendParams('/videos', 1), ctx));
        const items = [];
        for (const row of data.items) {
          const item = toMediaItem(row, 'v');
          if (item) items.push(item);
        }
        if (!items.length) return { items: [] };
        return {
          items: [{
            id: 'latest',
            title: '最新更新',
            layout: 'grid',
            imageAspect: 'landscape',
            items: items,
            more: true,
          }],
          next: null,
        };
      },
    },

    search: {
      async search(params, ctx) {
        const query = params && typeof params.query === 'string' ? params.query.trim() : '';
        if (!query) return { items: [], next: null };
        const page = parsePage(params && params.cursor);
        const data = listFrom(await request(hg, appendParams(
          '/search?keyword=' + encodeURIComponent(query), page), ctx));
        const items = [];
        for (const row of data.items) {
          const item = toMediaItem(row, pickKindByType(row, 'v'));
          if (item) items.push(item);
        }
        return {
          items: items,
          next: page < data.totalPages ? String(page + 1) : null,
          total: data.total,
        };
      },
    },

    catalog: {
      async getCategories(_params, ctx) {
        const rows = [];
        try {
          const data = await request(hg, '/categories', ctx);
          if (Array.isArray(data)) {
            for (const cat of data) {
              if (!cat || cat.enabled === false) continue;
              const label = clipText(cat.name, MAX_TAG);
              const id = toNumber(cat.id);
              if (!label || id === undefined) continue;
              rows.push({ id: (cat.type === 'post' ? 'post:' : 'cat:') + id, label: label });
            }
          }
        } catch (err) {
          hg.log.warn('分类接口不可用，使用内置分类', String(err && err.code ? err.code : ''));
        }
        if (!rows.length) return FALLBACK_CATEGORIES.map(function (row) {
          return { id: row.id, label: row.label };
        });
        return [FALLBACK_CATEGORIES[0]].concat(rows, [FALLBACK_CATEGORIES[1]]);
      },

      async list(params, ctx) {
        const spec = categorySpec(params && params.categoryId);
        if (!spec) throw new hg.PluginError('INVALID_ARGUMENT', '分类标识不合法');
        const page = parsePage(params && params.cursor);
        const data = listFrom(await request(hg, appendParams(spec.path, page), ctx));
        const items = [];
        for (const row of data.items) {
          const item = toMediaItem(row, pickKindByType(row, spec.kind));
          if (item) items.push(item);
        }
        return {
          items: items,
          next: page < data.totalPages ? String(page + 1) : null,
          total: data.total,
        };
      },
    },

    media: {
      async getDetail(params, ctx) {
        // 宿主可能传 mediaId（旧入口只传 id），两者都认。
        const raw = params && params.mediaId !== undefined ? params.mediaId
          : (params && params.id !== undefined ? params.id : '');
        const item = await fetchItem(hg, String(raw), ctx);
        return detailOf(item);
      },

      async resolvePlayback(params, ctx) {
        const mediaId = params && params.mediaId !== undefined ? String(params.mediaId) : '';
        const item = await fetchItem(hg, mediaId, ctx);
        const url = mediaUrl(item.row.videoUrl);
        if (!/^https:\/\//i.test(url)) throw new hg.PluginError('CONTENT_LOCKED', '该内容暂无播放地址');
        const current = params && params.serverId !== undefined ? String(params.serverId) : '';
        if (current && current !== 'default') throw new hg.PluginError('INVALID_ARGUMENT', '未知播放线路');
        const format = /\.m3u8(\?|$)/i.test(url) ? 'hls' : 'progressive';
        return { streams: [{ kind: 'media', format: format, url: url, label: '默认' }] };
      },

      matchUrl(params) {
        const url = params && typeof params.url === 'string' ? params.url.trim() : '';
        let m = /\/(?:video|videos)\/(\d{1,12})(?:[/?#]|$)/i.exec(url);
        if (m) return { mediaId: 'v' + m[1] };
        m = /\/(?:post|posts)\/(\d{1,12})(?:[/?#]|$)/i.exec(url);
        if (m) return { mediaId: 'p' + m[1] };
        return null;
      },
    },

    endpoints: {
      list() {
        return [{ id: 'api', label: '公开接口 mdaiapi', url: DEFAULT_ORIGIN + API_PATH }];
      },
    },
  };
}