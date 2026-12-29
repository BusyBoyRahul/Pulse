/** Sticker pack files: Pulse's own, WhatsApp's, and ZIPs of stickers. Nothing in a file is trusted. */
const mockBlobs = new Map<string, string>();
const mockJson: Record<string, unknown> = {};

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

import naclUtil from 'tweetnacl-util';
import {mediaFiles} from '@/services/mediaFiles';
import {
  addPackFile,
  decodePack,
  encodePack,
  fileNameFor,
  importedText,
  openPackFrom,
  PACK_EXT,
  partName,
  planZip,
  zipTextNames,
} from '@/services/stickerPack';
import {MAX_PACKS, MAX_PER_PACK, MAX_STICKER_CHARS, useStickerStore} from '@/store/stickerStore';

const pic = (n: number) => `UklGRg${n}`.padEnd(40, 'A');
const text = (t: string) => naclUtil.encodeBase64(naclUtil.decodeUTF8(t));

describe('Pulse pack files', () => {
  it('a pack written out reads back the same', () => {
    const file = decodePack(
      encodePack('Cats', [
        {data: pic(1), mime: 'image/webp'},
        {data: pic(2), mime: 'image/png'},
      ]),
    );
    expect(file).toEqual({
      name: 'Cats',
      pictures: [
        {data: pic(1), mime: 'image/webp'},
        {data: pic(2), mime: 'image/png'},
      ],
    });
  });

  it('refuses anything that is not a Pulse pack', () => {
    expect(decodePack('not json')).toBeNull();
    expect(decodePack('{"app":"other","v":1,"stickers":[]}')).toBeNull();
    expect(decodePack('{"app":"pulse-stickers","v":2,"stickers":[]}')).toBeNull();
    expect(decodePack('{"app":"pulse-stickers","v":1,"stickers":[]}')).toBeNull();
    expect(decodePack('[]')).toBeNull();
  });

  it('drops stickers that are the wrong kind, not base64, or too big, and keeps the good ones', () => {
    const file = decodePack(
      JSON.stringify({
        app: 'pulse-stickers',
        v: 1,
        name: '  Mixed  ',
        stickers: [
          {m: 'image/jpeg', d: pic(1)},
          {m: 'image/png', d: 'not base64!!'},
          {m: 'image/png', d: 'A'.repeat(MAX_STICKER_CHARS + 1)},
          {m: 'image/webp', d: pic(2)},
          null,
          {m: 5, d: 5},
        ],
      }),
    );
    expect(file).toEqual({name: 'Mixed', pictures: [{data: pic(2), mime: 'image/webp'}]});
  });

  it('keeps at most 30 stickers and a name of at most 30 characters', () => {
    const many = Array.from({length: 50}, (_, i) => ({data: pic(i), mime: 'image/png'}));
    const file = decodePack(encodePack('x'.repeat(80), many));
    expect(file?.pictures).toHaveLength(MAX_PER_PACK);
    expect(file?.name).toHaveLength(30);
  });

  it('a nameless pack is called "Stickers"', () => {
    expect(decodePack(encodePack('', [{data: pic(1), mime: 'image/png'}]))?.name).toBe('Stickers');
  });

  it('makes a safe file name', () => {
    expect(fileNameFor('Cats & dogs / 2024?')).toBe(`Cats dogs 2024${PACK_EXT}`);
    expect(fileNameFor('///')).toBe(`Stickers${PACK_EXT}`);
    expect(fileNameFor('x'.repeat(100)).length).toBe(40 + PACK_EXT.length);
  });
});

const file = (name: string, size = 1000) => ({name, size});

describe('WhatsApp packs and ZIPs of stickers: what is in the file', () => {
  it('takes the name from title.txt, leaves out the tray icon, and keeps webp and png', () => {
    const plan = planZip(
      [
        file('title.txt', 9),
        file('author.txt', 7),
        file('tray.png'),
        file('01.webp'),
        file('02.webp'),
        file('03.png'),
        file('readme.jpg'),
      ],
      'happy.wastickers',
      {'title.txt': 'Happy Cat\n'},
    );
    expect(plan?.name).toBe('Happy Cat');
    expect(plan?.stickers.map(s => [s.name, s.mime])).toEqual([
      ['01.webp', 'image/webp'],
      ['02.webp', 'image/webp'],
      ['03.png', 'image/png'],
      ['readme.jpg', 'image/jpeg'],
    ]);
  });

  it('without a title it uses the file name', () => {
    expect(planZip([file('a.webp')], 'my_cool-pack.zip', {})?.name).toBe('my cool pack');
  });

  it("uses the name and order in WhatsApp's contents.json, and leaves out the icon it names", () => {
    const contents = JSON.stringify({
      sticker_packs: [
        {name: 'Baadshah', tray_image_file: 'icon.png', stickers: [{image_file: 'b.webp'}, {image_file: 'a.webp'}]},
      ],
    });
    const plan = planZip([file('a.webp'), file('b.webp'), file('icon.png'), file('c.webp')], 'x.wastickers', {
      'contents.json': contents,
    });
    expect(plan?.name).toBe('Baadshah');
    expect(plan?.stickers.map(s => s.name)).toEqual(['b.webp', 'a.webp', 'c.webp']);
  });

  it('puts 2.webp before 10.webp', () => {
    const plan = planZip([file('10.webp'), file('2.webp'), file('1.webp')], 'a.zip', {});
    expect(plan?.stickers.map(s => s.name)).toEqual(['1.webp', '2.webp', '10.webp']);
  });

  it('a ZIP with no stickers in it is nothing', () => {
    expect(planZip([file('title.txt'), file('x.doc')], 'a.zip', {})).toBeNull();
  });

  it('keeps every kind of sticker file: Telegram .tgs, GIF, HEIC, AVIF, APNG, JPEG', () => {
    const plan = planZip(
      [file('1.tgs'), file('2.gif'), file('3.heic'), file('4.avif'), file('5.apng'), file('6.jpeg')],
      'mixed.zip',
      {},
    );
    expect(plan?.stickers.map(s => s.mime)).toEqual([
      'application/x-tgsticker',
      'image/gif',
      'image/heic',
      'image/avif',
      'image/png',
      'image/jpeg',
    ]);
  });

  it('video stickers (WebM and MP4) are stickers too, in order, with their own type', () => {
    const plan = planZip([file('10.webm'), file('2.webm'), file('clip.mp4'), file('tray.png')], 'spider.zip', {});
    expect(plan?.stickers.map(s => [s.name, s.mime])).toEqual([
      ['2.webm', 'video/webm'],
      ['10.webm', 'video/webm'],
      ['clip.mp4', 'video/mp4'],
    ]);
  });

  it('leaves out empty files and ones too big to be a sticker, but has no limit on how many stickers', () => {
    const many = Array.from({length: 150}, (_, i) => file(`${i}.webp`));
    expect(
      planZip([...many, file('empty.webp', 0), file('huge.webp', 9_000_000)], 'big.zip', {})?.stickers,
    ).toHaveLength(150);
  });

  it('asks only for the small text files', () => {
    expect(zipTextNames([file('Title.TXT', 10), file('contents.json', 300_000), file('a.webp')])).toEqual([
      'Title.TXT',
    ]);
    expect(zipTextNames([file('contents.json', 500)])).toEqual(['contents.json']);
  });

  it('splits a big pack into numbered packs within 30 letters', () => {
    expect(partName('Cats', 0, 1)).toBe('Cats');
    expect(partName('Cats', 1, 4)).toBe('Cats 2/4');
    expect(partName('x'.repeat(30), 2, 12)).toHaveLength(30);
    expect(partName('x'.repeat(30), 2, 12).endsWith(' 3/12')).toBe(true);
  });

  it('says in words what was added', () => {
    expect(importedText({ok: true, name: 'Cats', saved: 1, packId: 'p', packs: 1, of: 1})).toBe(
      'Added “Cats” · 1 sticker',
    );
    expect(importedText({ok: true, name: 'Cats', saved: 90, packId: 'p', packs: 3, of: 3})).toBe(
      'Added “Cats” · 90 stickers in 3 packs',
    );
    expect(importedText({ok: true, name: 'Cats', saved: 60, packId: 'p', packs: 2, of: 3})).toContain('2 of 3 packs');
    expect(importedText({ok: false, message: 'nope'})).toBe('nope');
  });
});

describe('keeping a pack file', () => {
  beforeEach(() => {
    mockBlobs.clear();
    Object.keys(mockJson).forEach(k => delete mockJson[k]);
    useStickerStore.setState({packs: [], gifs: [], recent: [], hydrated: false});
  });

  it('a pack file becomes a pack on the phone, with its stickers', async () => {
    const r = await addPackFile({
      name: 'Cats',
      pictures: [
        {data: pic(1), mime: 'image/webp'},
        {data: pic(2), mime: 'image/png'},
      ],
    });
    expect(r.ok && r.saved).toBe(2);
    const pack = useStickerStore.getState().packs[0];
    expect(pack.name).toBe('Cats');
    expect(pack.items).toHaveLength(2);
  });

  describe('opening a pack from a ZIP', () => {
    const files = (n: number) => Array.from({length: n}, (_, i) => ({name: `${i + 1}.webp`, size: 50_000}));
    const serve = (list: {name: string; size: number}[]) => {
      jest.spyOn(mediaFiles, 'zipList').mockResolvedValue(list);
      jest.spyOn(mediaFiles, 'unzipEntries').mockImplementation(async (_uri, names) =>
        names.map(n => ({
          name: n,
          size: 10,
          b64: n.toLowerCase() === 'title.txt' ? text('Baadshah') : pic(parseInt(n, 10) || 0),
        })),
      );
    };
    afterEach(() => jest.restoreAllMocks());

    it('shows the name, count and cover before anything is saved, then adds all of a big pack in packs of 30', async () => {
      serve([...files(70), {name: 'title.txt', size: 8}]);
      const r = await openPackFrom('content://x/b.wastickers', 'b.wastickers');
      if (!r.ok) {
        throw new Error(r.message);
      }
      expect(r.pack.name).toBe('Baadshah');
      expect(r.pack.count).toBe(70);
      expect(r.pack.parts).toBe(3);
      expect(r.pack.covers).toHaveLength(4);
      expect(useStickerStore.getState().packs).toHaveLength(0);
      const done = await r.pack.add();
      expect(done.ok && done.saved).toBe(70);
      expect(useStickerStore.getState().packs.map(p => [p.name, p.items.length])).toEqual([
        ['Baadshah 1/3', 30],
        ['Baadshah 2/3', 30],
        ['Baadshah 3/3', 10],
      ]);
    });

    it('reads a big pack in groups, never all at once', async () => {
      serve(Array.from({length: 40}, (_, i) => ({name: `${i + 1}.webp`, size: 1_000_000})));
      const r = await openPackFrom('content://x/b.zip', 'b.zip');
      if (!r.ok) {
        throw new Error(r.message);
      }
      (mediaFiles.unzipEntries as jest.Mock).mockClear();
      await r.pack.add();
      const asked = (mediaFiles.unzipEntries as jest.Mock).mock.calls.map(c => c[1].length);
      expect(Math.max(...asked)).toBeLessThanOrEqual(8);
      expect(asked.reduce((a, b) => a + b, 0)).toBe(40);
    });

    it('says when a file has no stickers in it, and a full list of packs is full', async () => {
      serve([
        {name: '0.txt', size: 90_000},
        {name: '1.txt', size: 90_000},
      ]);
      const v = await openPackFrom('content://x/v.zip', 'v.zip');
      expect(!v.ok && v.message).toContain('No stickers found');
      serve(files(3));
      useStickerStore.setState({
        hydrated: true,
        packs: Array.from({length: MAX_PACKS}, (_, i) => ({id: `p${i}`, name: `P${i}`, items: [], at: 0})),
      });
      const full = await openPackFrom('content://x/f.zip', 'f.zip');
      expect(!full.ok && full.message).toContain('Delete one');
    });

    it('loads the saved packs first, so a pack opened by Share does not replace them', async () => {
      mockJson['chat.stickers'] = {packs: [{id: 'old', name: 'Old', items: [], at: 1}], gifs: [], recent: []};
      serve(files(2));
      const r = await openPackFrom('content://x/n.zip', 'n.zip');
      if (!r.ok) {
        throw new Error(r.message);
      }
      await r.pack.add();
      expect(useStickerStore.getState().packs.map(p => p.name)).toEqual(['Old', 'n']);
    });
  });

  it('a second pack with the same name gets a free name instead of mixing in', async () => {
    await addPackFile({name: 'Cats', pictures: [{data: pic(1), mime: 'image/png'}]});
    await addPackFile({name: 'Cats', pictures: [{data: pic(2), mime: 'image/png'}]});
    expect(useStickerStore.getState().packs.map(p => p.name)).toEqual(['Cats', 'Cats 2']);
  });
});
