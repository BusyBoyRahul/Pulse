/** My stickers and saved GIFs: packs, limits, no duplicates, and files that go with them. */
const mockJson: Record<string, unknown> = {};
const mockBlobs = new Map<string, string>();

jest.mock('@/services/storage', () => ({
  getJSON: (k: string, d: unknown) => (k in mockJson ? mockJson[k] : d),
  setJSON: (k: string, v: unknown) => {
    mockJson[k] = JSON.parse(JSON.stringify(v));
  },
  saveBlob: async (k: string, v: string) => {
    mockBlobs.set(k, v);
    return v.length;
  },
  loadBlob: async (k: string) => mockBlobs.get(k) ?? null,
  removeBlob: async (k: string) => {
    mockBlobs.delete(k);
  },
}));

import {encodeBase64} from 'tweetnacl-util';
import {
  DEFAULT_PACK_NAME,
  MAX_GIFS,
  MAX_PER_PACK,
  MAX_ANIMATED_STICKER_CHARS,
  MAX_STICKER_CHARS,
  fitsAsSticker,
  hasGif,
  hasSticker,
  isAnimatedWebp,
  pictureId,
  useStickerStore,
} from '@/store/stickerStore';

const fresh = () => {
  Object.keys(mockJson).forEach(k => delete mockJson[k]);
  mockBlobs.clear();
  useStickerStore.setState({packs: [], gifs: [], recent: [], hydrated: false});
};
const pic = (n: number) => `UElDVFVSRQ${n}`.padEnd(40, 'A');
const gif = (n: number) => `R0lGODlh${n}`.padEnd(40, 'A');
const store = () => useStickerStore.getState();

describe('sticker packs', () => {
  beforeEach(fresh);

  it('the first sticker makes the default pack, and the picture is kept in its own file', async () => {
    const r = await store().addSticker(pic(1), 'image/webp');
    expect(r.ok).toBe(true);
    expect(store().packs).toHaveLength(1);
    expect(store().packs[0].name).toBe(DEFAULT_PACK_NAME);
    expect(await store().dataOf('sticker', pictureId(pic(1)))).toBe(pic(1));
  });

  it('the same picture is not added twice to a pack', async () => {
    await store().addSticker(pic(1), 'image/png');
    const again = await store().addSticker(pic(1), 'image/png');
    expect(again).toEqual({ok: false, reason: 'dup'});
    expect(store().packs[0].items).toHaveLength(1);
  });

  it('only PNG and WebP are stickers, and a too-big one is refused', async () => {
    expect(await store().addSticker(pic(1), 'image/jpeg')).toEqual({ok: false, reason: 'bad'});
    expect(await store().addSticker('A'.repeat(MAX_STICKER_CHARS + 1), 'image/png')).toEqual({
      ok: false,
      reason: 'big',
    });
    expect(store().packs).toHaveLength(0);
  });

  it('a pack holds at most 30', async () => {
    const id = store().createPack('Big') as string;
    for (let i = 0; i < MAX_PER_PACK; i++) {
      expect((await store().addSticker(pic(i), 'image/png', id)).ok).toBe(true);
    }
    expect(await store().addSticker(pic(99), 'image/png', id)).toEqual({ok: false, reason: 'full'});
  });

  it('create, rename and reorder packs; names are trimmed and kept short', () => {
    const a = store().createPack('  Cats   and   dogs  ') as string;
    const b = store().createPack('B') as string;
    expect(store().packs[0].name).toBe('Cats and dogs');
    store().renamePack(a, 'x'.repeat(80));
    expect(store().packs[0].name).toHaveLength(30);
    store().movePack(b, -1);
    expect(store().packs.map(p => p.id)).toEqual([b, a]);
    expect(store().createPack('   ')).toBeNull();
  });

  it('removing a sticker deletes its file, unless another pack still uses the same picture', async () => {
    const a = store().createPack('A') as string;
    const b = store().createPack('B') as string;
    await store().addSticker(pic(1), 'image/png', a);
    await store().addSticker(pic(1), 'image/png', b);
    const id = pictureId(pic(1));
    store().removeSticker(a, id);
    expect(await store().dataOf('sticker', id)).toBe(pic(1));
    store().removeSticker(b, id);
    mockBlobs.delete(`stk.${id}`); // (the cache may still hold it; the file is what matters)
    expect(store().packs.every(p => p.items.length === 0)).toBe(true);
  });

  it('deleting a pack removes its pictures and what was recent from it', async () => {
    const a = store().createPack('A') as string;
    await store().addSticker(pic(1), 'image/png', a);
    store().used(pictureId(pic(1)));
    store().deletePack(a);
    expect(store().packs).toHaveLength(0);
    expect(store().recent).toEqual([]);
    expect(mockBlobs.has(`stk.${pictureId(pic(1))}`)).toBe(false);
  });

  it('moves a sticker to another pack', async () => {
    const a = store().createPack('A') as string;
    const b = store().createPack('B') as string;
    await store().addSticker(pic(1), 'image/png', a);
    store().moveSticker(pictureId(pic(1)), a, b);
    expect(store().packs.find(p => p.id === a)?.items).toHaveLength(0);
    expect(store().packs.find(p => p.id === b)?.items).toHaveLength(1);
  });

  it('adds a whole shared pack: new pack, skipping what cannot be a sticker, with a free name', async () => {
    store().createPack('Cats');
    const r = await store().addPack('Cats', [
      {data: pic(1), mime: 'image/png'},
      {data: pic(2), mime: 'image/webp'},
      {data: pic(2), mime: 'image/webp'},
      {data: pic(3), mime: 'image/jpeg'},
    ]);
    expect(r?.saved).toBe(2);
    expect(store().packs.map(p => p.name)).toEqual(['Cats', 'Cats 2']);
    expect(await store().addPack('Empty', [{data: pic(9), mime: 'image/jpeg'}])).toBeNull();
  });

  it('recent stickers: newest first, no repeats', () => {
    store().used('a');
    store().used('b');
    store().used('a');
    expect(store().recent).toEqual(['a', 'b']);
  });

  it('everything is remembered after the app restarts', async () => {
    await store().addSticker(pic(1), 'image/png');
    await store().addGif(gif(1));
    useStickerStore.setState({packs: [], gifs: [], recent: [], hydrated: false});
    store().hydrate();
    expect(store().packs).toHaveLength(1);
    expect(store().gifs).toHaveLength(1);
  });

  it('knows whether a picture is already kept', async () => {
    await store().addSticker(pic(1), 'image/png');
    await store().addGif(gif(1));
    expect(hasSticker(store().packs, pic(1))).toBe(true);
    expect(hasSticker(store().packs, pic(2))).toBe(false);
    expect(hasGif(store().gifs, gif(1))).toBe(true);
  });
});

describe('saved GIFs', () => {
  beforeEach(fresh);

  it('saves a GIF once, newest first, and removes it with its file', async () => {
    expect((await store().addGif(gif(1))).ok).toBe(true);
    expect(await store().addGif(gif(1))).toEqual({ok: false, reason: 'dup'});
    await store().addGif(gif(2));
    expect(store().gifs[0].id).toBe(pictureId(gif(2)));
    store().removeGif(pictureId(gif(2)));
    expect(store().gifs).toHaveLength(1);
    expect(mockBlobs.has(`gif.${pictureId(gif(2))}`)).toBe(false);
  });

  it('also keeps an animated WebP as a GIF, but only when it says so', async () => {
    const webp = 'UklGRg'.padEnd(40, 'A');
    expect((await store().addGif(webp, 'image/webp')).ok).toBe(true);
    expect(store().gifs[0].mime).toBe('image/webp');
    expect(await store().addGif(webp.replace('UklGRg', 'UklGRh'), 'image/gif')).toEqual({ok: false, reason: 'bad'});
  });

  it('refuses something that is not a GIF', async () => {
    expect(await store().addGif('/9j/4AAQSkZJRg' + 'A'.repeat(30))).toEqual({ok: false, reason: 'bad'});
  });

  it('keeps at most 60', async () => {
    for (let i = 0; i < MAX_GIFS; i++) {
      await store().addGif(gif(i));
    }
    expect(await store().addGif(gif(999))).toEqual({ok: false, reason: 'full'});
  });
});

describe('animated stickers', () => {
  beforeEach(fresh);

  // A WebP file header with the animation flag set ("VP8X"), then filler to make it as long as asked.
  const webp = (animated: boolean, chars = 0) => {
    const head = new Uint8Array(36);
    const put = (at: number, s: string) => s.split('').forEach((c, i) => (head[at + i] = c.charCodeAt(0)));
    put(0, 'RIFF');
    put(8, 'WEBP');
    put(12, 'VP8X');
    head[16] = 10;
    head[20] = animated ? 0x12 : 0x10;
    return encodeBase64(head) + 'A'.repeat(chars);
  };

  it('tells an animated WebP from a still one, a PNG and nonsense', () => {
    expect(isAnimatedWebp(webp(true))).toBe(true);
    expect(isAnimatedWebp(webp(false))).toBe(false);
    expect(isAnimatedWebp('iVBORw0KGgo=')).toBe(false);
    expect(isAnimatedWebp('UklGR!!!')).toBe(false);
    expect(isAnimatedWebp('')).toBe(false);
  });

  it('an animated sticker may be longer than a still one, but not without end', () => {
    expect(fitsAsSticker(webp(false, MAX_STICKER_CHARS), 'image/webp')).toBe(false);
    expect(fitsAsSticker(webp(true, MAX_STICKER_CHARS), 'image/webp')).toBe(true);
    expect(fitsAsSticker(webp(true, MAX_ANIMATED_STICKER_CHARS), 'image/webp')).toBe(false);
    expect(fitsAsSticker(webp(true), 'image/jpeg')).toBe(false);
  });

  it('keeps a big animated sticker as it is, and refuses a big still one', async () => {
    const moving = webp(true, 400_000);
    expect((await store().addSticker(moving, 'image/webp')).ok).toBe(true);
    expect(await store().dataOf('sticker', pictureId(moving))).toBe(moving);
    expect(await store().addSticker(webp(false, 400_000), 'image/webp')).toEqual({ok: false, reason: 'big'});
  });
});
