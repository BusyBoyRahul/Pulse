/** Online GIF / sticker search: off without a key, mapping of the GIPHY response, paging, cache, errors and downloads. */
const mockConfig = {gifApiKey: ''};
const mockStore: Record<string, unknown> = {};
const mockKeysRead: string[] = [];

jest.mock('@/config', () => ({
  config: {
    get gifApiKey() {
      return mockConfig.gifApiKey;
    },
  },
}));
jest.mock('@/services/storage', () => ({
  getJSON: (k: string, fallback: unknown) => {
    mockKeysRead.push(k);
    return k in mockStore ? mockStore[k] : fallback;
  },
  setJSON: (k: string, v: unknown) => {
    mockStore[k] = v;
  },
}));

import naclUtil from 'tweetnacl-util';
import {DEFAULT_APP_SETTINGS, useSettingsStore} from '@/store/settingsStore';
import {
  GifSearchError,
  __resetGifSearch,
  __setFetch,
  downloadPicture,
  gifSearchConfigured,
  searchPictures,
  trendingPictures,
  type OnlinePicture,
} from '@/services/gifSearch';

const CDN = 'https://media1.giphy.com/media/v1.Y2lk/abc';

/** One rendition as GIPHY sends it: every number is text, `size` can be missing. */
const rendition = (name: string, w: number, h: number, gifSize?: number, webpSize?: number) => ({
  url: `${CDN}/${name}.gif`,
  width: String(w),
  height: String(h),
  ...(gifSize === undefined ? {} : {size: String(gifSize)}),
  ...(webpSize === undefined ? {} : {webp: `${CDN}/${name}.webp`, webp_size: String(webpSize)}),
});

const gifItem = (id: number) => ({
  type: 'gif',
  id: `gif${id}`,
  title: 'Hello GIF by Someone',
  images: {
    original: {...rendition(`original${id}`, 480, 270, 9_400_000, 1_200_000), frames: '60'},
    fixed_width: rendition(`w${id}`, 200, 113, 1_100_000, 140_000),
    fixed_width_small: rendition(`ws${id}`, 100, 56, 280_000, 45_000),
    fixed_height: rendition(`h${id}`, 356, 200, 2_100_000, 260_000),
    fixed_height_small: rendition(`hs${id}`, 178, 100, 500_000, 70_000),
    fixed_width_still: {url: `${CDN}/w${id}_s.gif`, width: '200', height: '113'},
    preview_gif: {url: `${CDN}/p${id}.gif`, width: '100', height: '56'},
  },
});

const stickerItem = (id: number) => ({
  type: 'sticker',
  id: `st${id}`,
  title: 'Grrr Rawr Sticker',
  images: {
    original: {...rendition(`original${id}`, 480, 508, 3_900_000, 900_000)},
    fixed_width: rendition(`w${id}`, 200, 212, 700_000, 400_000),
    fixed_width_small: rendition(`ws${id}`, 100, 106, 200_000, 60_000),
    fixed_height: rendition(`h${id}`, 189, 200, 650_000, 380_000),
    fixed_height_small: rendition(`hs${id}`, 94, 100, 180_000, 50_000),
  },
});

/** A search page: `offset` and `total` as GIPHY reports them. */
const body = (items: unknown[], offset = 0, total = 500) => ({
  data: items,
  pagination: {total_count: total, count: items.length, offset},
  meta: {status: 200, msg: 'OK', response_id: 'abc123'},
});

const json = (data: unknown, status = 200) =>
  ({ok: status >= 200 && status < 300, status, json: async () => data}) as unknown as Response;

const bytesResponse = (bytes: number[], headers: Record<string, string> = {}, status = 200) =>
  ({
    ok: status === 200,
    status,
    headers: {get: (k: string) => headers[k.toLowerCase()] ?? null},
    arrayBuffer: async () => new Uint8Array(bytes).buffer,
  }) as unknown as Response;

let mockFetch: jest.Mock;
const calledUrl = (i = 0): string => String(mockFetch.mock.calls[i][0]);

beforeEach(() => {
  mockConfig.gifApiKey = 'TESTKEY123';
  Object.keys(mockStore).forEach(k => delete mockStore[k]);
  mockKeysRead.length = 0;
  useSettingsStore.setState({app: {...DEFAULT_APP_SETTINGS}});
  __resetGifSearch();
  mockFetch = jest.fn(async () => json(body([gifItem(1)])));
  __setFetch(mockFetch as never);
});

afterAll(() => __setFetch(null));

describe('switched off', () => {
  it('does nothing without a key', async () => {
    mockConfig.gifApiKey = '';
    expect(gifSearchConfigured()).toBe(false);
    await expect(searchPictures('gif', 'hi')).rejects.toMatchObject({code: 'not-configured'});
    await expect(trendingPictures('sticker')).rejects.toBeInstanceOf(GifSearchError);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('does nothing when the setting is off', async () => {
    useSettingsStore.setState({app: {...DEFAULT_APP_SETTINGS, onlineGifs: false}});
    expect(gifSearchConfigured()).toBe(false);
    await expect(searchPictures('gif', 'hi')).rejects.toMatchObject({code: 'not-configured'});
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('is on with a key and the default setting', () => {
    expect(gifSearchConfigured()).toBe(true);
  });
});

describe('mapping', () => {
  it('maps a GIF to a small preview and a fixed-width animated file under 3 MB', async () => {
    const page = await searchPictures('gif', 'hello');
    expect(page.items).toHaveLength(1);
    const p = page.items[0];
    expect(p).toMatchObject({
      id: 'gif1',
      kind: 'gif',
      title: 'Hello GIF by Someone',
      previewUrl: `${CDN}/ws1.webp`,
      url: `${CDN}/w1.webp`,
      width: 200,
      height: 113,
      bytes: 140_000,
    });
    expect(p.bytes).toBeLessThan(3_000_000);
  });

  it('parses widths, heights and sizes given as text', async () => {
    const p = (await searchPictures('gif', 'x')).items[0];
    expect(typeof p.width).toBe('number');
    expect(typeof p.height).toBe('number');
    expect(typeof p.bytes).toBe('number');
  });

  it('copes with a missing size', async () => {
    const item = gifItem(5) as {images: Record<string, Record<string, unknown>>};
    delete item.images.fixed_width.size;
    delete item.images.fixed_width.webp_size;
    mockFetch.mockResolvedValue(json(body([item])));
    const p = (await searchPictures('gif', 'nosize')).items[0];
    expect(p.url).toBe(`${CDN}/w5.webp`);
    expect(p.bytes).toBeUndefined();
    expect(p.width).toBe(200);
  });

  it('uses the GIF when it is stated smaller than the WebP, and the WebP otherwise', async () => {
    const item = gifItem(6) as {images: Record<string, Record<string, unknown>>};
    item.images.fixed_width.size = '90000';
    mockFetch.mockResolvedValue(json(body([item])));
    expect((await searchPictures('gif', 'smallgif')).items[0].url).toBe(`${CDN}/w6.gif`);
  });

  it('falls back to GIF when there is no WebP, and skips renditions that are too big', async () => {
    const item = gifItem(2) as {images: Record<string, Record<string, unknown>>};
    for (const r of Object.values(item.images)) {
      delete r.webp;
      delete r.webp_size;
    }
    item.images.fixed_width.size = '3500000';
    mockFetch.mockResolvedValue(json(body([item])));
    const p = (await searchPictures('gif', 'x')).items[0];
    // fixed_width (3.5 MB) is over the cap, so the next one that fits is used; never `original` (9.4 MB)
    expect(p.url).toBe(`${CDN}/ws2.gif`);
    expect(p.bytes).toBe(280_000);
  });

  it('never uses `original` unless its size is stated and small enough', async () => {
    const item = gifItem(8) as {images: Record<string, Record<string, unknown>>};
    item.images = {original: rendition('o8', 480, 270), fixed_width_small: rendition('p8', 100, 56, 5_000_000)};
    mockFetch.mockResolvedValue(json(body([item])));
    expect((await searchPictures('gif', 'orig')).items).toHaveLength(0);
    item.images.original = rendition('o8', 480, 270, 800_000);
    mockFetch.mockResolvedValue(json(body([item])));
    expect((await searchPictures('gif', 'orig2')).items[0].url).toBe(`${CDN}/o8.gif`);
  });

  it('maps a sticker to an animated WebP under 250 KB, marked as a sticker', async () => {
    mockFetch.mockResolvedValue(json(body([stickerItem(7)])));
    const p = (await searchPictures('sticker', 'grr')).items[0];
    expect(p).toMatchObject({
      id: 'st7',
      kind: 'sticker',
      previewUrl: `${CDN}/ws7.webp`,
      // fixed_width webp is 400 KB and fixed_height 380 KB: too big, so the next one that fits is used
      url: `${CDN}/ws7.webp`,
      width: 100,
      height: 106,
      bytes: 60_000,
    });
    expect(p.bytes).toBeLessThanOrEqual(250_000);
  });

  it('uses the GIF of a sticker when no WebP fits, and drops a sticker with nothing under 250 KB', async () => {
    const item = stickerItem(9) as {images: Record<string, Record<string, unknown>>};
    for (const r of Object.values(item.images)) {
      delete r.webp;
      delete r.webp_size;
    }
    mockFetch.mockResolvedValue(json(body([item])));
    const p = (await searchPictures('sticker', 'gifonly')).items[0];
    expect(p.url).toBe(`${CDN}/ws9.gif`);
    expect(p.bytes).toBe(200_000);
    for (const r of Object.values(item.images)) {
      r.size = '900000';
    }
    mockFetch.mockResolvedValue(json(body([item])));
    expect((await searchPictures('sticker', 'toobig')).items).toHaveLength(0);
  });

  it('uses the right address: key and rating sent, search vs trending, kind, bundle', async () => {
    await searchPictures('gif', 'hello world');
    expect(calledUrl(0)).toMatch(/^https:\/\/api\.giphy\.com\/v1\/gifs\/search\?/);
    expect(calledUrl(0)).toContain('api_key=TESTKEY123');
    expect(calledUrl(0)).toContain('q=hello%20world');
    expect(calledUrl(0)).toContain('offset=0');
    expect(calledUrl(0)).toContain('limit=24');
    expect(calledUrl(0)).toContain('bundle=messaging_non_clips');
    await trendingPictures('sticker');
    expect(calledUrl(1)).toMatch(/^https:\/\/api\.giphy\.com\/v1\/stickers\/trending\?/);
    expect(calledUrl(1)).toContain('api_key=TESTKEY123');
    expect(calledUrl(1)).not.toContain('&q=');
    await searchPictures('sticker', 'cat');
    expect(calledUrl(2)).toMatch(/\/v1\/stickers\/search\?/);
    await trendingPictures('gif');
    expect(calledUrl(3)).toMatch(/\/v1\/gifs\/trending\?/);
  });

  it('sends the content rating on every request', async () => {
    await searchPictures('gif', 'a');
    await trendingPictures('gif');
    await searchPictures('sticker', 'b');
    await trendingPictures('sticker');
    for (let i = 0; i < 4; i++) {
      expect(calledUrl(i)).toContain('rating=pg&');
    }
  });

  it('drops items with no https file and items without images', async () => {
    const bad = gifItem(3) as {images: Record<string, Record<string, string>>};
    for (const r of Object.values(bad.images)) {
      for (const k of ['url', 'webp']) {
        if (r[k]) {
          r[k] = r[k].replace('https://', 'http://');
        }
      }
    }
    mockFetch.mockResolvedValue(json(body([bad, {id: 'ad1', type: 'ad'}, null, gifItem(4)])));
    const page = await searchPictures('gif', 'x');
    expect(page.items.map(i => i.id)).toEqual(['gif4']);
  });

  it('treats an unexpected body as bad-response', async () => {
    mockFetch.mockResolvedValue(json({meta: {status: 200}}));
    await expect(searchPictures('gif', 'x')).rejects.toMatchObject({code: 'bad-response'});
  });

  it('maps an error status inside the body', async () => {
    mockFetch.mockResolvedValueOnce(json({data: [], meta: {status: 429, msg: 'Too Many Requests'}}));
    await expect(searchPictures('gif', 'm1')).rejects.toMatchObject({code: 'rate-limited'});
    mockFetch.mockResolvedValueOnce(json({data: [], meta: {status: 403, msg: 'Forbidden'}}));
    await expect(searchPictures('gif', 'm2')).rejects.toMatchObject({code: 'server'});
  });
});

describe('paging', () => {
  it('moves the offset on by the number of results and gives null at the end', async () => {
    mockFetch.mockResolvedValueOnce(json(body([gifItem(1), gifItem(2), gifItem(3)], 0, 5)));
    const first = await searchPictures('gif', 'cats');
    expect(first.next).toBe('3');
    mockFetch.mockResolvedValueOnce(json(body([gifItem(4), gifItem(5)], 3, 5)));
    const second = await searchPictures('gif', 'cats', first.next);
    expect(calledUrl(1)).toContain('offset=3');
    expect(second.next).toBeNull();
  });

  it('is done when offset + count reaches total_count, and not before', async () => {
    mockFetch.mockResolvedValueOnce(json(body([gifItem(1), gifItem(2)], 22, 25)));
    expect((await searchPictures('gif', 'p1', '22')).next).toBe('24');
    mockFetch.mockResolvedValueOnce(json(body([gifItem(3), gifItem(4)], 23, 25)));
    expect((await searchPictures('gif', 'p2', '23')).next).toBeNull();
    mockFetch.mockResolvedValueOnce(json(body([], 0, 0)));
    expect((await searchPictures('gif', 'p3')).next).toBeNull();
  });

  it('counts what GIPHY returned, not what was dropped', async () => {
    const bad = {id: 'x', images: {}};
    mockFetch.mockResolvedValueOnce(json(body([bad, gifItem(1)], 0, 100)));
    const page = await searchPictures('gif', 'drops');
    expect(page.items).toHaveLength(1);
    expect(page.next).toBe('2');
  });

  it('without total_count (trending), a full page means there may be more', async () => {
    const full = Array.from({length: 24}, (_, i) => gifItem(i + 1));
    mockFetch.mockResolvedValueOnce(json({data: full, pagination: {count: 24, offset: 0}, meta: {status: 200}}));
    expect((await trendingPictures('gif')).next).toBe('24');
    mockFetch.mockResolvedValueOnce(
      json({data: [gifItem(1)], pagination: {count: 1, offset: 24}, meta: {status: 200}}),
    );
    expect((await trendingPictures('gif', '24')).next).toBeNull();
  });

  it('stops at the offsets GIPHY allows', async () => {
    mockFetch.mockResolvedValueOnce(json(body([gifItem(1)], 498, 9999)));
    expect((await trendingPictures('gif', '498')).next).toBe('499');
    mockFetch.mockResolvedValueOnce(json(body([gifItem(2)], 499, 9999)));
    expect((await trendingPictures('gif', '499')).next).toBeNull();
    mockFetch.mockResolvedValueOnce(json(body([gifItem(3)], 4998, 9999)));
    expect((await searchPictures('gif', 'deep', '4998')).next).toBe('4999');
  });
});

describe('cache and limits', () => {
  it('serves a repeat from memory with one request', async () => {
    await searchPictures('gif', 'cats');
    await searchPictures('gif', 'cats');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('shares one request between identical calls made together', async () => {
    await Promise.all([searchPictures('gif', 'dogs'), searchPictures('gif', 'dogs')]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('asks again after ten minutes', async () => {
    const now = jest.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000);
    await searchPictures('gif', 'cats');
    now.mockReturnValue(1_000_000 + 10 * 60 * 1000 + 1);
    await searchPictures('gif', 'cats');
    expect(mockFetch).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });

  it('trims and caps the query; an empty one is trending', async () => {
    await searchPictures('gif', `   ${'a'.repeat(100)}   `);
    expect(calledUrl(0).endsWith(`&q=${'a'.repeat(50)}`)).toBe(true);
    expect(calledUrl(0)).not.toContain('a'.repeat(51));
    await searchPictures('gif', '   ');
    expect(calledUrl(1)).toContain('/gifs/trending?');
  });

  it('maps 429, other failures, and network errors', async () => {
    mockFetch.mockResolvedValueOnce(json({}, 429));
    await expect(searchPictures('gif', 'a1')).rejects.toMatchObject({code: 'rate-limited'});
    mockFetch.mockResolvedValueOnce(json({}, 500));
    await expect(searchPictures('gif', 'a2')).rejects.toMatchObject({code: 'server'});
    mockFetch.mockRejectedValueOnce(new TypeError('Network request failed'));
    await expect(searchPictures('gif', 'a3')).rejects.toMatchObject({code: 'offline'});
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => {
        throw new Error('bad json');
      },
    } as unknown as Response);
    await expect(searchPictures('gif', 'a4')).rejects.toMatchObject({code: 'bad-response'});
  });

  it('does not cache failures', async () => {
    mockFetch.mockResolvedValueOnce(json({}, 500));
    await expect(searchPictures('gif', 'retry')).rejects.toBeInstanceOf(GifSearchError);
    await expect(searchPictures('gif', 'retry')).resolves.toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('stays at five requests per second', async () => {
    const t0 = Date.now();
    for (let i = 0; i < 6; i++) {
      await searchPictures('gif', `q${i}`);
    }
    expect(mockFetch).toHaveBeenCalledTimes(6);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(900);
  });
});

describe('anonymous id', () => {
  it('is made once, kept, sent with each request and read from nowhere else', async () => {
    await searchPictures('gif', 'one');
    await searchPictures('gif', 'two');
    const id = mockStore['gif.customerId'] as string;
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(calledUrl(0)).toContain(`customer_id=${id}`);
    expect(calledUrl(1)).toContain(`customer_id=${id}`);
    expect(new Set(mockKeysRead)).toEqual(new Set(['gif.customerId']));
    // after a restart the saved one is reused
    __resetGifSearch();
    await searchPictures('gif', 'three');
    expect(calledUrl(2)).toContain(`customer_id=${id}`);
    // a different install gets a different random one
    delete mockStore['gif.customerId'];
    __resetGifSearch();
    await searchPictures('gif', 'four');
    expect(mockStore['gif.customerId']).not.toBe(id);
  });
});

describe('downloadPicture', () => {
  const pic: OnlinePicture = {
    id: '1',
    kind: 'gif',
    previewUrl: 'https://media1.giphy.com/p.gif',
    url: 'https://media1.giphy.com/f.gif',
    width: 10,
    height: 10,
  };
  const GIF = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0, 0x3b];
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
  const WEBP = [0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20];
  const JPG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46];

  it('returns base64 and the real type from the first bytes', async () => {
    for (const [bytes, mime] of [
      [GIF, 'image/gif'],
      [PNG, 'image/png'],
      [WEBP, 'image/webp'],
      [JPG, 'image/jpeg'],
    ] as const) {
      mockFetch.mockResolvedValueOnce(bytesResponse([...bytes]));
      const r = await downloadPicture({...pic, url: 'https://media1.giphy.com/x.bin'}, 1000);
      expect(r).toEqual({b64: naclUtil.encodeBase64(new Uint8Array(bytes)), mime});
    }
  });

  it('refuses what is not a picture', async () => {
    mockFetch.mockResolvedValueOnce(bytesResponse([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e, 0, 0, 0, 0, 0, 0]));
    expect(await downloadPicture(pic, 1000)).toBeNull();
  });

  it('refuses too big, by stated size, by Content-Length, and by actual bytes', async () => {
    expect(await downloadPicture({...pic, bytes: 5000}, 1000)).toEqual({tooLarge: true});
    expect(mockFetch).not.toHaveBeenCalled();
    mockFetch.mockResolvedValueOnce(bytesResponse(GIF, {'content-length': '999999'}));
    expect(await downloadPicture(pic, 1000)).toEqual({tooLarge: true});
    mockFetch.mockResolvedValueOnce(bytesResponse([...GIF, ...new Array(2000).fill(0)]));
    expect(await downloadPicture(pic, 1000)).toEqual({tooLarge: true});
  });

  it('returns null for a failed download, and for a non-https address without asking', async () => {
    mockFetch.mockResolvedValueOnce(bytesResponse(GIF, {}, 404));
    expect(await downloadPicture(pic, 1000)).toBeNull();
    mockFetch.mockRejectedValueOnce(new TypeError('Network request failed'));
    expect(await downloadPicture(pic, 1000)).toBeNull();
    mockFetch.mockClear();
    expect(await downloadPicture({...pic, url: 'http://media1.giphy.com/f.gif'}, 1000)).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
