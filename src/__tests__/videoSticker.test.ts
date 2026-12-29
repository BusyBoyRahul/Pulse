/** Video stickers (WebM and MP4): kept as the small video they came as, accepted from the wire and from files. */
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
  blobFile: async (k: string, ext: string) => (mockBlobs.has(k) ? `file:///cache/${k}.${ext}` : null),
  removeBlob: async (k: string) => {
    mockBlobs.delete(k);
  },
}));

import {decodeUTF8, encodeBase64} from 'tweetnacl-util';
import {
  MAX_VIDEO_STICKER_CHARS,
  fitsAsSticker,
  isLottieMime,
  isStickerMime,
  isVideoMime,
  looksLikeLottie,
  looksLikeVideo,
  TGS_MIME,
  useStickerStore,
} from '@/store/stickerStore';
import {extOfMime} from '@/services/mimeExt';

const bytes = (...b: number[]) => encodeBase64(new Uint8Array([...b, ...new Array(40).fill(7)]));
const webm = bytes(0x1a, 0x45, 0xdf, 0xa3);
const mp4 = bytes(0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70); // "ftyp" at byte 4

describe('Telegram animated (.tgs), Lottie and GIF stickers', () => {
  const gz = bytes(0x1f, 0x8b, 0x08);
  const json = encodeBase64(decodeUTF8('  {"v":"5.5.7","fr":60,"layers":[]}'));

  beforeEach(() => {
    Object.keys(mockJson).forEach(k => delete mockJson[k]);
    mockBlobs.clear();
    useStickerStore.setState({packs: [], gifs: [], recent: [], hydrated: false});
  });

  it('knows a gzipped .tgs and a plain Lottie file, and nothing else', () => {
    expect(looksLikeLottie(gz)).toBe(true);
    expect(looksLikeLottie(json)).toBe(true);
    expect(looksLikeLottie(webm)).toBe(false);
    expect(looksLikeLottie('!!!')).toBe(false);
    expect(isLottieMime(TGS_MIME) && !isLottieMime('image/png')).toBe(true);
    expect(extOfMime(TGS_MIME)).toBe('tgs');
  });

  it('keeps a .tgs sticker as it is, but not a made-up one', async () => {
    expect(fitsAsSticker(gz, TGS_MIME)).toBe(true);
    expect(fitsAsSticker(webm, TGS_MIME)).toBe(false);
    const r = await useStickerStore.getState().addSticker(gz + 'AAAA', TGS_MIME);
    expect(r.ok).toBe(true);
    expect(useStickerStore.getState().packs[0].items[0].mime).toBe(TGS_MIME);
  });

  it('a GIF can be a sticker, and keeps its moving frames', async () => {
    const gif = 'R0lGODlhAQABAAAAACw=' + 'A'.repeat(200);
    expect(isStickerMime('image/gif')).toBe(true);
    expect(fitsAsSticker(gif, 'image/gif')).toBe(true);
    expect(fitsAsSticker('UklGR' + 'A'.repeat(50), 'image/gif')).toBe(false);
    expect((await useStickerStore.getState().addSticker(gif, 'image/gif')).ok).toBe(true);
  });
});

describe('video stickers', () => {
  beforeEach(() => {
    Object.keys(mockJson).forEach(k => delete mockJson[k]);
    mockBlobs.clear();
    useStickerStore.setState({packs: [], gifs: [], recent: [], hydrated: false});
  });

  it('knows the video types and their file endings', () => {
    expect(isVideoMime('video/webm') && isVideoMime('video/mp4')).toBe(true);
    expect(isVideoMime('image/webp')).toBe(false);
    expect(isStickerMime('video/webm')).toBe(true);
    expect(extOfMime('video/webm')).toBe('webm');
    expect(extOfMime('video/mp4')).toBe('mp4');
    expect(extOfMime('image/png')).toBe('png');
    expect(extOfMime(undefined)).toBe('jpg');
  });

  it('checks that the bytes really are that kind of video', () => {
    expect(looksLikeVideo(webm, 'video/webm')).toBe(true);
    expect(looksLikeVideo(mp4, 'video/mp4')).toBe(true);
    expect(looksLikeVideo(mp4, 'video/webm')).toBe(false);
    expect(looksLikeVideo(webm, 'video/mp4')).toBe(false);
    expect(looksLikeVideo('not base64 !!', 'video/webm')).toBe(false);
  });

  it('a real-size video sticker fits as it is, far past the picture limits, but not past its own', () => {
    const big = webm + 'A'.repeat(1_000_000);
    expect(fitsAsSticker(big, 'video/webm')).toBe(true);
    expect(fitsAsSticker(webm + 'A'.repeat(MAX_VIDEO_STICKER_CHARS), 'video/webm')).toBe(false);
    expect(fitsAsSticker(mp4, 'video/webm')).toBe(false);
  });

  it('is saved as it is, with its video type, and is read back from a file address of the right type', async () => {
    const r = await useStickerStore.getState().addSticker(webm, 'video/webm');
    expect(r.ok).toBe(true);
    const item = useStickerStore.getState().packs[0].items[0];
    expect(item.mime).toBe('video/webm');
    expect(await useStickerStore.getState().dataOf('sticker', item.id)).toBe(webm);
    expect(await useStickerStore.getState().fileOf('sticker', item.id, 'video/webm')).toMatch(/\.webm$/);
  });

  it('a pack of video stickers keeps them all', async () => {
    const pics = [webm, webm + 'AAAA', mp4].map((data, i) => ({data, mime: i === 2 ? 'video/mp4' : 'video/webm'}));
    const r = await useStickerStore.getState().addPack('Spider', pics);
    expect(r?.saved).toBe(3);
  });
});
