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
import {addPackFile, decodePack, encodePack, fileNameFor, packFromZip, PACK_EXT} from '@/services/stickerPack';
import {MAX_PER_PACK, MAX_STICKER_CHARS, useStickerStore} from '@/store/stickerStore';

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

describe('WhatsApp packs and ZIPs of stickers', () => {
  it('takes the name from title.txt, leaves out the tray icon, and keeps webp and png', () => {
    const file = packFromZip(
      [
        {name: 'title.txt', b64: text('Happy Cat\n')},
        {name: 'author.txt', b64: text('someone')},
        {name: 'tray.png', b64: pic(0)},
        {name: '01.webp', b64: pic(1)},
        {name: '02.webp', b64: pic(2)},
        {name: '03.png', b64: pic(3)},
        {name: 'readme.jpg', b64: pic(4)},
      ],
      'happy.wastickers',
    );
    expect(file?.name).toBe('Happy Cat');
    expect(file?.pictures).toEqual([
      {data: pic(1), mime: 'image/webp'},
      {data: pic(2), mime: 'image/webp'},
      {data: pic(3), mime: 'image/png'},
    ]);
  });

  it('without a title it uses the file name', () => {
    expect(packFromZip([{name: 'a.webp', b64: pic(1)}], 'my_cool-pack.zip')?.name).toBe('my cool pack');
  });

  it('a ZIP with no stickers in it is nothing', () => {
    expect(
      packFromZip(
        [
          {name: 'title.txt', b64: text('T')},
          {name: 'x.jpg', b64: pic(1)},
        ],
        'a.zip',
      ),
    ).toBeNull();
  });

  it('holds at most 30 stickers', () => {
    const entries = Array.from({length: 45}, (_, i) => ({name: `${i}.webp`, b64: pic(i)}));
    expect(packFromZip(entries, 'big.zip')?.pictures).toHaveLength(MAX_PER_PACK);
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

  it('a second pack with the same name gets a free name instead of mixing in', async () => {
    await addPackFile({name: 'Cats', pictures: [{data: pic(1), mime: 'image/png'}]});
    await addPackFile({name: 'Cats', pictures: [{data: pic(2), mime: 'image/png'}]});
    expect(useStickerStore.getState().packs.map(p => p.name)).toEqual(['Cats', 'Cats 2']);
  });
});
