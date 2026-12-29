import {create} from 'zustand';
import nacl from 'tweetnacl';
import {decodeBase64, decodeUTF8} from 'tweetnacl-util';
import {getJSON, setJSON, saveBlob, loadBlob, blobFile, removeBlob} from '@/services/storage';
import {TGS_MIME, extOfMime, isLottieMime} from '@/services/mimeExt';

export {TGS_MIME, isLottieMime};

/**
 * My stickers and saved GIFs, kept on this phone (and nowhere else). The list lives in the encrypted "chat." storage; each
 * picture is its own encrypted file, apart from the chat photos, so a busy chat can never push a sticker out.
 *
 * A sticker is a PNG, WebP or GIF picture (animated ones too), a short video (WebM or MP4) that plays over and over, or a
 * Telegram animated sticker (.tgs / Lottie); a saved GIF is a GIF. All are stored exactly as they will be sent (a video
 * sticker stays the small video it came as).
 */
export type StickerMime = 'image/png' | 'image/webp' | 'image/gif' | 'video/webm' | 'video/mp4' | typeof TGS_MIME;

export type StickerItem = {id: string; mime: StickerMime};
export type StickerPack = {id: string; name: string; items: StickerItem[]; at: number};
/** A saved GIF: a GIF file, or an animated WebP (what the online search sends). `mime` is missing on older saves, which are GIFs. */
export type SavedGif = {id: string; at: number; mime?: GifMime};
export type GifMime = 'image/gif' | 'image/webp';

/** Most packs, most stickers in a pack (a shared pack travels as one album, so this is also its size), most saved GIFs. */
export const MAX_PACKS = 40;
export const MAX_PER_PACK = 30;
export const MAX_GIFS = 60;
/** Biggest stickers and GIFs, as base64 text (about 190 KB and 3 MB of picture). */
export const MAX_STICKER_CHARS = 250_000;
/** An animated WebP sticker may be bigger (about 525 KB, WhatsApp's own limit is 500 KB): it cannot be shrunk without stopping. */
export const MAX_ANIMATED_STICKER_CHARS = 700_000;
/** A video sticker may be bigger still (about 6 MB): a video cannot be shrunk here, and it is far smaller than the same moving picture as WebP. */
export const MAX_VIDEO_STICKER_CHARS = 8_000_000;
export const MAX_GIF_CHARS = 4_000_000;
/** A Telegram animated sticker is at most 64 KB; this leaves room for any Lottie file (about 2 MB). */
export const MAX_LOTTIE_STICKER_CHARS = 3_000_000;
export const DEFAULT_PACK_NAME = 'My stickers';

const KEY = 'chat.stickers';
const RECENT = 24;

type Saved = {packs: StickerPack[]; gifs: SavedGif[]; recent: string[]};

export type AddResult = {ok: true; id: string; packId?: string} | {ok: false; reason: 'full' | 'big' | 'bad' | 'dup'};

type StickerState = {
  packs: StickerPack[];
  gifs: SavedGif[];
  /** Sticker ids sent lately, newest first. */
  recent: string[];
  hydrated: boolean;

  hydrate: () => void;
  createPack: (name: string) => string | null;
  renamePack: (id: string, name: string) => void;
  deletePack: (id: string) => void;
  /** Move a pack one place left (-1) or right (+1) in the tab row. */
  movePack: (id: string, by: -1 | 1) => void;
  /** Save a sticker into a pack (the default pack when none is given). */
  addSticker: (data: string, mime: string, packId?: string) => Promise<AddResult>;
  /** Save a whole pack someone shared: a new pack with these stickers (the ones that cannot be saved are skipped). */
  addPack: (name: string, pictures: {data: string; mime: string}[]) => Promise<{id: string; saved: number} | null>;
  removeSticker: (packId: string, stickerId: string) => void;
  moveSticker: (stickerId: string, fromPack: string, toPack: string) => void;
  addGif: (data: string, mime?: string) => Promise<AddResult>;
  removeGif: (id: string) => void;
  /** A sticker was just sent: it goes to the front of "Recent". */
  used: (stickerId: string) => void;
  /** The picture text of a sticker or saved GIF, or null if it is gone. */
  dataOf: (kind: 'sticker' | 'gif', id: string) => Promise<string | null>;
  /** What to draw a sticker or saved GIF from: the short file address of its decrypted copy (no picture text is moved), or its text on a phone that cannot do that; null if it is gone. */
  fileOf: (kind: 'sticker' | 'gif', id: string, mime: string) => Promise<string | null>;
};

/** A short id from the picture itself, so saving the same picture twice finds the first one. */
export function pictureId(data: string): string {
  const h = nacl.hash(decodeUTF8(data));
  let out = '';
  for (let i = 0; i < 10; i++) {
    out += h[i].toString(16).padStart(2, '0');
  }
  return out;
}

export const isVideoMime = (m: string | undefined): m is 'video/webm' | 'video/mp4' =>
  m === 'video/webm' || m === 'video/mp4';

export const isStickerMime = (m: string): m is StickerMime =>
  m === 'image/png' || m === 'image/webp' || m === 'image/gif' || isVideoMime(m) || isLottieMime(m);

/** Is this base64 text a Lottie animation: gzipped (a .tgs starts with the bytes 1F 8B) or plain JSON (starts with "{")? */
export function looksLikeLottie(data: string): boolean {
  try {
    const b = decodeBase64(data.slice(0, 16));
    if (b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b) {
      return true;
    }
    let i = b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0;
    while (i < b.length && (b[i] === 0x20 || b[i] === 0x0a || b[i] === 0x0d || b[i] === 0x09)) {
      i++;
    }
    return i < b.length && b[i] === 0x7b;
  } catch {
    return false;
  }
}

/** Does this base64 text start like the video type it says it is? (WebM starts with the bytes 1A 45 DF A3, MP4 has "ftyp" at 4.) */
export function looksLikeVideo(data: string, mime: string): boolean {
  try {
    const b = decodeBase64(data.slice(0, 16));
    if (mime === 'video/webm') {
      return b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
    }
    return mime === 'video/mp4' && b.length >= 8 && String.fromCharCode(b[4], b[5], b[6], b[7]) === 'ftyp';
  } catch {
    return false;
  }
}

/** Is this base64 text an animated WebP? (A WebP file with the "VP8X" header and its animation flag set.) */
export function isAnimatedWebp(data: string): boolean {
  if (!data.startsWith('UklGR')) {
    return false;
  }
  try {
    const b = decodeBase64(data.slice(0, 44));
    const at = (i: number, s: string) => s.split('').every((c, k) => b[i + k] === c.charCodeAt(0));
    return b.length >= 21 && at(8, 'WEBP') && at(12, 'VP8X') && (b[20] & 0x02) !== 0;
  } catch {
    return false;
  }
}

/** Can this be a sticker just as it is? A picture of a fitting size (an animated one may be bigger), a video, or a Lottie file. */
export const fitsAsSticker = (data: string, mime: string): mime is StickerMime =>
  isStickerMime(mime) &&
  (isVideoMime(mime)
    ? data.length <= MAX_VIDEO_STICKER_CHARS && looksLikeVideo(data, mime)
    : isLottieMime(mime)
      ? data.length <= MAX_LOTTIE_STICKER_CHARS && looksLikeLottie(data)
      : mime === 'image/gif'
        ? data.length <= MAX_GIF_CHARS && data.startsWith('R0lGOD')
        : data.length <= (isAnimatedWebp(data) ? MAX_ANIMATED_STICKER_CHARS : MAX_STICKER_CHARS));

const newPackId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const cleanName = (n: string) => n.trim().replace(/\s+/g, ' ').slice(0, 30);

// The newest pictures stay in memory so scrolling the panel is smooth; the rest are read from their files.
const CACHE_MAX = 80;
const cache = new Map<string, string>();
const remember = (key: string, data: string) => {
  cache.delete(key);
  cache.set(key, data);
  if (cache.size > CACHE_MAX) {
    cache.delete(cache.keys().next().value as string);
  }
};

function persist(s: Pick<StickerState, 'packs' | 'gifs' | 'recent'>) {
  setJSON(KEY, {packs: s.packs, gifs: s.gifs, recent: s.recent} satisfies Saved);
}

export const useStickerStore = create<StickerState>((set, get) => {
  const change = (next: Partial<Pick<StickerState, 'packs' | 'gifs' | 'recent'>>) => {
    set(next);
    persist(get());
  };

  /** Is this picture still used by another sticker (in any pack)? Then its file must stay. */
  const stillUsed = (id: string, packs: StickerPack[]) => packs.some(p => p.items.some(i => i.id === id));

  return {
    packs: [],
    gifs: [],
    recent: [],
    hydrated: false,

    hydrate: () => {
      if (get().hydrated) {
        return;
      }
      const saved = getJSON<Saved | null>(KEY, null);
      set({
        hydrated: true,
        packs: Array.isArray(saved?.packs) ? saved.packs : [],
        gifs: Array.isArray(saved?.gifs) ? saved.gifs : [],
        recent: Array.isArray(saved?.recent) ? saved.recent : [],
      });
    },

    createPack: name => {
      const n = cleanName(name);
      if (!n || get().packs.length >= MAX_PACKS) {
        return null;
      }
      const id = newPackId();
      change({packs: [...get().packs, {id, name: n, items: [], at: Date.now()}]});
      return id;
    },

    renamePack: (id, name) => {
      const n = cleanName(name);
      if (n) {
        change({packs: get().packs.map(p => (p.id === id ? {...p, name: n} : p))});
      }
    },

    deletePack: id => {
      const pack = get().packs.find(p => p.id === id);
      if (!pack) {
        return;
      }
      const packs = get().packs.filter(p => p.id !== id);
      change({packs, recent: get().recent.filter(r => stillUsed(r, packs))});
      pack.items.filter(i => !stillUsed(i.id, packs)).forEach(i => void removeBlob(`stk.${i.id}`));
    },

    movePack: (id, by) => {
      const list = [...get().packs];
      const i = list.findIndex(p => p.id === id);
      const j = i + by;
      if (i < 0 || j < 0 || j >= list.length) {
        return;
      }
      [list[i], list[j]] = [list[j], list[i]];
      change({packs: list});
    },

    addSticker: async (data, mime, packId) => {
      if (!isStickerMime(mime) || !data) {
        return {ok: false, reason: 'bad'};
      }
      if (!fitsAsSticker(data, mime)) {
        return {ok: false, reason: 'big'};
      }
      let packs = get().packs;
      let target =
        packs.find(p => p.id === packId) ?? (packId ? undefined : packs.find(p => p.name === DEFAULT_PACK_NAME));
      if (packId && !target) {
        return {ok: false, reason: 'bad'};
      }
      if (!target) {
        if (packs.length >= MAX_PACKS) {
          return {ok: false, reason: 'full'};
        }
        target = {id: newPackId(), name: DEFAULT_PACK_NAME, items: [], at: Date.now()};
        packs = [...packs, target];
      }
      const id = pictureId(data);
      if (target.items.some(i => i.id === id)) {
        return {ok: false, reason: 'dup'};
      }
      if (target.items.length >= MAX_PER_PACK) {
        return {ok: false, reason: 'full'};
      }
      if ((await saveBlob(`stk.${id}`, data)) === 0) {
        return {ok: false, reason: 'bad'};
      }
      remember(`stk.${id}`, data);
      const tid = target.id;
      const base = packs.some(p => p.id === tid) ? packs : [...packs, target];
      change({packs: base.map(p => (p.id === tid ? {...p, items: [{id, mime}, ...p.items]} : p))});
      return {ok: true, id, packId: tid};
    },

    addPack: async (name, pictures) => {
      const n = cleanName(name) || 'Stickers';
      if (get().packs.length >= MAX_PACKS) {
        return null;
      }
      const taken = new Set(get().packs.map(p => p.name.toLowerCase()));
      let finalName = n;
      for (let k = 2; taken.has(finalName.toLowerCase()); k++) {
        finalName = `${n.slice(0, 26)} ${k}`;
      }
      const id = newPackId();
      const items: StickerItem[] = [];
      for (const pic of pictures.slice(0, MAX_PER_PACK)) {
        if (!pic.data || !fitsAsSticker(pic.data, pic.mime)) {
          continue;
        }
        const sid = pictureId(pic.data);
        if (items.some(i => i.id === sid) || (await saveBlob(`stk.${sid}`, pic.data)) === 0) {
          continue;
        }
        remember(`stk.${sid}`, pic.data);
        items.push({id: sid, mime: pic.mime});
      }
      if (items.length === 0) {
        return null;
      }
      change({packs: [...get().packs, {id, name: finalName, items, at: Date.now()}]});
      return {id, saved: items.length};
    },

    removeSticker: (packId, stickerId) => {
      const packs = get().packs.map(p =>
        p.id === packId ? {...p, items: p.items.filter(i => i.id !== stickerId)} : p,
      );
      const gone = !stillUsed(stickerId, packs);
      change({packs, recent: gone ? get().recent.filter(r => r !== stickerId) : get().recent});
      if (gone) {
        cache.delete(`stk.${stickerId}`);
        void removeBlob(`stk.${stickerId}`);
      }
    },

    moveSticker: (stickerId, fromPack, toPack) => {
      const packs = get().packs;
      const item = packs.find(p => p.id === fromPack)?.items.find(i => i.id === stickerId);
      const to = packs.find(p => p.id === toPack);
      if (
        !item ||
        !to ||
        fromPack === toPack ||
        to.items.length >= MAX_PER_PACK ||
        to.items.some(i => i.id === stickerId)
      ) {
        return;
      }
      change({
        packs: packs.map(p =>
          p.id === fromPack
            ? {...p, items: p.items.filter(i => i.id !== stickerId)}
            : p.id === toPack
              ? {...p, items: [item, ...p.items]}
              : p,
        ),
      });
    },

    addGif: async (data, mime = 'image/gif') => {
      // A GIF file starts "GIF8" ("R0lGOD" in base64); an animated WebP starts "RIFF" ("UklGR").
      const okGif = mime === 'image/gif' && !!data && data.startsWith('R0lGOD');
      const okWebp = mime === 'image/webp' && !!data && data.startsWith('UklGR');
      if (!okGif && !okWebp) {
        return {ok: false, reason: 'bad'};
      }
      if (data.length > MAX_GIF_CHARS) {
        return {ok: false, reason: 'big'};
      }
      const id = pictureId(data);
      if (get().gifs.some(g => g.id === id)) {
        return {ok: false, reason: 'dup'};
      }
      if (get().gifs.length >= MAX_GIFS) {
        return {ok: false, reason: 'full'};
      }
      if ((await saveBlob(`gif.${id}`, data)) === 0) {
        return {ok: false, reason: 'bad'};
      }
      remember(`gif.${id}`, data);
      change({gifs: [{id, at: Date.now(), mime: mime as GifMime}, ...get().gifs]});
      return {ok: true, id};
    },

    removeGif: id => {
      change({gifs: get().gifs.filter(g => g.id !== id)});
      cache.delete(`gif.${id}`);
      void removeBlob(`gif.${id}`);
    },

    used: stickerId => {
      change({recent: [stickerId, ...get().recent.filter(r => r !== stickerId)].slice(0, RECENT)});
    },

    fileOf: async (kind, id, mime) => {
      const key = `${kind === 'sticker' ? 'stk' : 'gif'}.${id}`;
      const file = await blobFile(key, extOfMime(mime));
      return file ?? get().dataOf(kind, id);
    },

    dataOf: async (kind, id) => {
      const key = `${kind === 'sticker' ? 'stk' : 'gif'}.${id}`;
      const hit = cache.get(key);
      if (hit) {
        remember(key, hit);
        return hit;
      }
      const data = await loadBlob(key);
      if (data) {
        remember(key, data);
      }
      return data;
    },
  };
});

/** Is this sticker (by its picture) already in one of my packs? */
export const hasSticker = (packs: StickerPack[], data: string): boolean => {
  const id = pictureId(data);
  return packs.some(p => p.items.some(i => i.id === id));
};

/** Is this GIF already saved? */
export const hasGif = (gifs: SavedGif[], data: string): boolean => gifs.some(g => g.id === pictureId(data));
