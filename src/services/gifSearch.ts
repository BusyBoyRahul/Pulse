/**
 * Online GIF and sticker search (GIPHY).
 *
 * Docs used: https://developers.giphy.com/docs/api/endpoint/ (search, trending, parameters),
 * https://developers.giphy.com/docs/api/schema/ (image object) and
 * https://developers.giphy.com/docs/optional-settings/ (bundle `messaging_non_clips`).
 *
 *   GET https://api.giphy.com/v1/{gifs|stickers}/{search|trending}?api_key&q&limit&offset&rating&bundle&customer_id
 *   -> {data: [{id, title, images: {fixed_width_small|fixed_width|downsized|original|...:
 *        {url, width, height, size, webp, webp_size}}}],
 *      pagination: {total_count, count, offset}, meta: {status, msg, response_id}}
 *
 * Widths, heights and sizes arrive as strings. Free beta keys allow roughly 100 requests an hour (HTTP 429).
 * With no key in `config.gifApiKey` (or the setting off) nothing here touches the network.
 * The key only ever appears inside the request address. The UI must show "Powered by GIPHY".
 */
import nacl from 'tweetnacl';
import naclUtil from 'tweetnacl-util';
import {config} from '@/config';
import {getJSON, setJSON} from '@/services/storage';
import {useSettingsStore} from '@/store/settingsStore';

export type OnlinePicture = {
  id: string;
  kind: 'gif' | 'sticker';
  previewUrl: string;
  url: string;
  width: number;
  height: number;
  title?: string;
  bytes?: number;
};

/** next = what to pass as `page` (the next offset as text) for the following call, null when there is nothing more. */
export type SearchPage = {items: OnlinePicture[]; next: string | null};

type Kind = OnlinePicture['kind'];

export class GifSearchError extends Error {
  code: 'not-configured' | 'offline' | 'rate-limited' | 'server' | 'bad-response';
  constructor(code: GifSearchError['code']) {
    super(code);
    this.name = 'GifSearchError';
    this.code = code;
  }
}

const API_BASE = 'https://api.giphy.com/v1';
const PER_PAGE = 24; // default is 25, beta keys allow up to 50
/** Documented values: g, pg, pg-13, r. */
const RATING = 'pg';
/** Smaller set of renditions meant for messaging apps (no clips). */
const BUNDLE = 'messaging_non_clips';
const MAX_QUERY = 50; // documented limit for q
const MAX_OFFSET_SEARCH = 4999;
const MAX_OFFSET_TRENDING = 499;
const CACHE_MS = 10 * 60 * 1000;
const CACHE_MAX = 80;
const MAX_PER_SECOND = 5;
const CUSTOMER_KEY = 'gif.customerId';

/** Largest file we pick for sharing: GIFs a few MB at most, stickers a few hundred KB. */
const MAX_FILE_BYTES: Record<Kind, number> = {gif: 3_000_000, sticker: 250_000};

type Fetch = (url: string, init?: {signal?: AbortSignal}) => Promise<Response>;
let fetchImpl: Fetch | null = null;

/** Tests only: replace the network. */
export function __setFetch(f: Fetch | null): void {
  fetchImpl = f;
}

const doFetch: Fetch = (url, init) => (fetchImpl ?? (globalThis.fetch as unknown as Fetch))(url, init);

const cache = new Map<string, {at: number; page: SearchPage}>();
const inflight = new Map<string, Promise<SearchPage>>();
let stamps: number[] = [];
let customerId: string | null = null;

/** Tests only: forget the cache, pending requests, throttle and the remembered install id. */
export function __resetGifSearch(): void {
  cache.clear();
  inflight.clear();
  stamps = [];
  customerId = null;
}

function apiKey(): string {
  return String(config.gifApiKey).trim();
}

/** True when a key is set and the person allows online GIF search. */
export const gifSearchConfigured = (): boolean => apiKey().length > 0 && useSettingsStore.getState().app.onlineGifs;

/** Random id for this install only (not linked to the identity key or the name). */
function getCustomerId(): string {
  if (customerId) {
    return customerId;
  }
  const saved = getJSON<string | null>(CUSTOMER_KEY, null);
  if (typeof saved === 'string' && /^[0-9a-f]{32}$/.test(saved)) {
    customerId = saved;
    return saved;
  }
  const fresh = Array.from(nacl.randomBytes(16), b => b.toString(16).padStart(2, '0')).join('');
  setJSON(CUSTOMER_KEY, fresh);
  customerId = fresh;
  return fresh;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function throttle(): Promise<void> {
  for (;;) {
    const now = Date.now();
    stamps = stamps.filter(t => now - t < 1000);
    if (stamps.length < MAX_PER_SECOND) {
      stamps.push(now);
      return;
    }
    await sleep(1000 - (now - stamps[0]) + 5);
  }
}

function abortError(): Error {
  const e = new Error('aborted');
  e.name = 'AbortError';
  return e;
}

/** Lets one caller walk away from a shared request without cancelling it for others. */
function withAbort<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) {
    return p;
  }
  if (signal.aborted) {
    return Promise.reject(abortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort);
    p.then(
      v => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      e => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

// ---- mapping (the only place that knows the response layout) --------------------------------

type Rendition = {
  url?: unknown;
  width?: unknown;
  height?: unknown;
  size?: unknown;
  webp?: unknown;
  webp_size?: unknown;
};
type File = {url: string; bytes?: number};

const isHttps = (u: unknown): u is string => typeof u === 'string' && /^https:\/\//i.test(u);

/** GIPHY sends numbers as text ("320"); accept both, ignore anything that is not a positive number. */
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined;
};

const asRendition = (v: unknown): Rendition | null => (v && typeof v === 'object' ? (v as Rendition) : null);

/** Renditions to try for the full file, best first. `original` is last and only used when its size is stated and small. */
const FULL_RENDITIONS = [
  'fixed_width',
  'downsized',
  'downsized_medium',
  'fixed_width_downsampled',
  'fixed_width_small',
  'fixed_height',
  'fixed_height_small',
  'original',
];
const PREVIEW_RENDITIONS = ['fixed_width_small', 'fixed_width', 'fixed_width_downsampled', 'fixed_height_small'];

/** The animated WebP and the GIF of one rendition, each only when it has an https address. */
function files(r: Rendition): {webp?: File; gif?: File} {
  return {
    webp: isHttps(r.webp) ? {url: r.webp, bytes: num(r.webp_size)} : undefined,
    gif: isHttps(r.url) ? {url: r.url, bytes: num(r.size)} : undefined,
  };
}

/**
 * Walk the renditions in the given order and return the first one with a usable file: https address and no
 * bigger than maxBytes when its size is stated (`original` must state its size). WebP is preferred; for GIFs
 * the GIF is used instead when its stated size is smaller than the WebP's.
 */
function pickFile(
  images: Record<string, unknown>,
  names: string[],
  maxBytes: number | undefined,
  gifIfSmaller: boolean,
): (File & {width?: number; height?: number}) | null {
  for (const name of names) {
    const r = asRendition(images[name]);
    if (!r) {
      continue;
    }
    const fits = (f?: File): File | undefined => {
      if (!f || (name === 'original' && f.bytes === undefined)) {
        return undefined;
      }
      return maxBytes !== undefined && f.bytes !== undefined && f.bytes > maxBytes ? undefined : f;
    };
    const {webp, gif} = files(r);
    const w = fits(webp);
    const g = fits(gif);
    const chosen = w && g ? (gifIfSmaller && w.bytes && g.bytes && g.bytes < w.bytes ? g : w) : (w ?? g);
    if (chosen) {
      return {...chosen, width: num(r.width), height: num(r.height)};
    }
  }
  return null;
}

/** Turn one result item into a picture, or null when it has no file we want. */
export function mapItem(kind: Kind, raw: unknown): OnlinePicture | null {
  const item = raw as {id?: unknown; title?: unknown; images?: unknown} | null;
  if (!item || typeof item !== 'object' || !item.images || typeof item.images !== 'object') {
    return null;
  }
  const id = typeof item.id === 'number' || typeof item.id === 'string' ? String(item.id) : '';
  if (!id) {
    return null;
  }
  const images = item.images as Record<string, unknown>;
  const full = pickFile(images, FULL_RENDITIONS, MAX_FILE_BYTES[kind], kind === 'gif');
  if (!full) {
    return null;
  }
  const preview = pickFile(images, PREVIEW_RENDITIONS, undefined, false);
  if (!preview) {
    return null;
  }
  const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : undefined;
  return {
    id,
    kind,
    previewUrl: preview.url,
    url: full.url,
    width: full.width ?? preview.width ?? 200,
    height: full.height ?? preview.height ?? 200,
    title,
    bytes: full.bytes,
  };
}

/** Turn the whole response body into a page. */
export function mapResponse(kind: Kind, body: unknown): SearchPage {
  const b = body as {
    data?: unknown;
    pagination?: {total_count?: unknown; count?: unknown; offset?: unknown};
    meta?: {status?: unknown};
  } | null;
  if (!b || typeof b !== 'object') {
    throw new GifSearchError('bad-response');
  }
  const status = b.meta && typeof b.meta === 'object' ? b.meta.status : undefined;
  if (typeof status === 'number' && (status < 200 || status >= 300)) {
    throw new GifSearchError(status === 429 ? 'rate-limited' : 'server');
  }
  if (!Array.isArray(b.data)) {
    throw new GifSearchError('bad-response');
  }
  const items: OnlinePicture[] = [];
  const seen = new Set<string>();
  for (const raw of b.data) {
    const p = mapItem(kind, raw);
    if (p && !seen.has(p.id)) {
      seen.add(p.id);
      items.push(p);
    }
  }
  const pg = b.pagination && typeof b.pagination === 'object' ? b.pagination : {};
  const count = typeof pg.count === 'number' && pg.count >= 0 ? pg.count : b.data.length;
  const offset = typeof pg.offset === 'number' && pg.offset >= 0 ? pg.offset : 0;
  // total_count is not sent by every endpoint (trending): without it, a full page means there may be more.
  const more = typeof pg.total_count === 'number' ? offset + count < pg.total_count : count >= PER_PAGE;
  return {items, next: more && count > 0 ? String(offset + count) : null};
}

// ---- requests -------------------------------------------------------------------------------

const cleanQuery = (q: string): string => q.trim().slice(0, MAX_QUERY).trim();

function offsetNumber(page: string | null | undefined, max: number): number {
  const n = page ? Number.parseInt(page, 10) : 0;
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0;
}

function buildUrl(kind: Kind, q: string, offset: number): string {
  const parts = [
    `api_key=${encodeURIComponent(apiKey())}`,
    `limit=${PER_PAGE}`,
    `offset=${offset}`,
    `rating=${RATING}`,
    `bundle=${BUNDLE}`,
    `customer_id=${encodeURIComponent(getCustomerId())}`,
  ];
  if (q) {
    parts.push(`q=${encodeURIComponent(q)}`);
  }
  return `${API_BASE}/${kind === 'gif' ? 'gifs' : 'stickers'}/${q ? 'search' : 'trending'}?${parts.join('&')}`;
}

async function request(kind: Kind, q: string, offset: number): Promise<SearchPage> {
  await throttle();
  let res: Response;
  try {
    res = await doFetch(buildUrl(kind, q, offset));
  } catch {
    throw new GifSearchError('offline');
  }
  if (res.status === 429) {
    throw new GifSearchError('rate-limited');
  }
  if (!res.ok) {
    throw new GifSearchError('server'); // includes 401/403 for a missing or wrong key
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new GifSearchError('bad-response');
  }
  const page = mapResponse(kind, body);
  // GIPHY refuses offsets past these limits, so stop offering more there.
  const limit = q ? MAX_OFFSET_SEARCH : MAX_OFFSET_TRENDING;
  return page.next !== null && Number(page.next) > limit ? {items: page.items, next: null} : page;
}

async function load(kind: Kind, rawQuery: string, page?: string | null, signal?: AbortSignal): Promise<SearchPage> {
  if (!gifSearchConfigured()) {
    throw new GifSearchError('not-configured');
  }
  const q = cleanQuery(rawQuery);
  const n = offsetNumber(page, q ? MAX_OFFSET_SEARCH : MAX_OFFSET_TRENDING);
  const key = `${kind}|${q}|${n}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    return hit.page;
  }
  let pending = inflight.get(key);
  if (!pending) {
    pending = request(kind, q, n)
      .then(result => {
        cache.set(key, {at: Date.now(), page: result});
        while (cache.size > CACHE_MAX) {
          cache.delete(cache.keys().next().value as string);
        }
        return result;
      })
      .finally(() => {
        inflight.delete(key);
      });
    inflight.set(key, pending);
  }
  return withAbort(pending, signal);
}

export function searchPictures(
  kind: Kind,
  query: string,
  page?: string | null,
  signal?: AbortSignal,
): Promise<SearchPage> {
  return load(kind, query, page, signal);
}

export function trendingPictures(kind: Kind, page?: string | null, signal?: AbortSignal): Promise<SearchPage> {
  return load(kind, '', page, signal);
}

// ---- download -------------------------------------------------------------------------------

/** The real type of an image from its first bytes (GIF, PNG, WebP, JPEG), or null. */
function sniffMime(b: Uint8Array): string | null {
  const ascii = (from: number, text: string) => text.split('').every((c, i) => b[from + i] === c.charCodeAt(0));
  if (b.length >= 6 && ascii(0, 'GIF8')) {
    return 'image/gif';
  }
  if (b.length >= 8 && b[0] === 0x89 && ascii(1, 'PNG')) {
    return 'image/png';
  }
  if (b.length >= 12 && ascii(0, 'RIFF') && ascii(8, 'WEBP')) {
    return 'image/webp';
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return 'image/jpeg';
  }
  return null;
}

/** Hermes has no arrayBuffer() on some builds: fall back to blob + FileReader (gives base64 directly). */
async function readBase64(res: Response): Promise<{b64: string; head: Uint8Array; bytes: number}> {
  if (typeof res.arrayBuffer === 'function') {
    const data = new Uint8Array(await res.arrayBuffer());
    return {b64: naclUtil.encodeBase64(data), head: data.subarray(0, 16), bytes: data.length};
  }
  const blob = await res.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('read'));
    reader.readAsDataURL(blob);
  });
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bytes = Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
  return {b64, head: naclUtil.decodeBase64(b64.slice(0, 24)), bytes};
}

/**
 * Download one picture (the full file, not the preview) as base64 text with its real type.
 * `{tooLarge: true}` when it is over maxBytes, null when it can't be fetched or isn't a GIF/PNG/WebP/JPEG.
 */
export async function downloadPicture(
  p: OnlinePicture,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<{b64: string; mime: string} | {tooLarge: true} | null> {
  if (!isHttps(p.url)) {
    return null;
  }
  if (p.bytes !== undefined && p.bytes > maxBytes) {
    return {tooLarge: true};
  }
  try {
    const res = await doFetch(p.url, {signal});
    if (!res.ok) {
      return null;
    }
    const declared = Number(res.headers?.get?.('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {tooLarge: true};
    }
    const {b64, head, bytes} = await readBase64(res);
    if (bytes > maxBytes) {
      return {tooLarge: true};
    }
    const mime = sniffMime(head);
    return mime ? {b64, mime} : null;
  } catch (e) {
    if (signal?.aborted || (e as Error)?.name === 'AbortError') {
      throw e;
    }
    return null;
  }
}
