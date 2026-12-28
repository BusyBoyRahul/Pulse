import {launchImageLibrary} from 'react-native-image-picker';
import {mediaFiles} from '@/services/mediaFiles';
import {markExternal} from '@/services/appLifecycle';
import {
  MAX_GIFS,
  MAX_GIF_CHARS,
  MAX_PER_PACK,
  MAX_STICKER_CHARS,
  AddResult,
  fitsAsSticker,
  useStickerStore,
} from '@/store/stickerStore';

/**
 * The steps that put a picture into My stickers or Saved GIFs, shared by the chat menu, the sticker panel and the Share
 * screen so they all behave (and speak) the same way. Every function answers with a short sentence for a toast.
 */

/** A sticker's long side. */
export const STICKER_DIM = 512;
/** Biggest picture file read from the phone, in bytes (a GIF can be a few MB; anything bigger is refused). */
const MAX_READ_BYTES = 6_000_000;

const sayNo = (r: Extract<AddResult, {ok: false}>, what: 'sticker' | 'GIF'): string =>
  r.reason === 'dup'
    ? what === 'GIF'
      ? 'That GIF is already saved'
      : 'That sticker is already there'
    : r.reason === 'full'
      ? what === 'GIF'
        ? `You can keep ${MAX_GIFS} GIFs. Remove one first`
        : `A pack holds ${MAX_PER_PACK} stickers. Pick another pack`
      : r.reason === 'big'
        ? what === 'GIF'
          ? 'That GIF is too big (3 MB at most)'
          : 'That picture is too big for a sticker'
        : `That can’t be used as a ${what}`;

/** Is this base64 text a GIF? (A GIF file starts with "GIF8", which is "R0lGOD" in base64.) */
export const looksLikeGif = (data: string): boolean => data.startsWith('R0lGOD');

/**
 * Add one picture as a sticker. A PNG or WebP that is small enough is kept exactly as it is (its see-through parts and
 * all); anything else (a photo) is shrunk and made into a sticker first.
 */
export async function addToStickers(data: string, mime: string | undefined, packId?: string): Promise<string> {
  let useData = data;
  let useMime = mime;
  if (!useMime || !fitsAsSticker(data, useMime)) {
    const made = await mediaFiles.fitSticker(data, STICKER_DIM, MAX_STICKER_CHARS);
    if (!made) {
      return 'That can’t be used as a sticker';
    }
    useData = made.b64;
    useMime = made.mime;
  }
  const r = await useStickerStore.getState().addSticker(useData, useMime, packId);
  return r.ok ? 'Added to stickers' : sayNo(r, 'sticker');
}

/** Save a GIF to Saved GIFs. */
export async function saveGif(data: string, mime?: string): Promise<string> {
  const r = await useStickerStore.getState().addGif(data, mime);
  return r.ok ? 'GIF saved' : sayNo(r, 'GIF');
}

/** One picture read from the phone, ready to be saved: its bytes as base64 and its real format. */
type Picture = {data: string; mime: string};

async function readPictures(uris: string[]): Promise<{pictures: Picture[]; tooBig: number; failed: number}> {
  const pictures: Picture[] = [];
  let tooBig = 0;
  let failed = 0;
  for (const uri of uris) {
    const r = await mediaFiles.readUri(uri, MAX_READ_BYTES);
    if (!r) {
      failed += 1;
    } else if ('tooLarge' in r) {
      tooBig += 1;
    } else {
      pictures.push({data: r.b64, mime: r.mime});
    }
  }
  return {pictures, tooBig, failed};
}

/** Save these pictures: GIFs go to Saved GIFs, everything else becomes a sticker in `packId`. One sentence for what happened. */
export async function saveMany(
  uris: string[],
  opts: {packId?: string; stickers?: boolean; gifs?: boolean; onProgress?: (done: number, total: number) => void},
): Promise<string> {
  const wantStickers = opts.stickers !== false;
  const wantGifs = opts.gifs !== false;
  const {pictures, tooBig, failed} = await readPictures(uris);
  let stickers = 0;
  let gifs = 0;
  let already = 0;
  let skipped = tooBig + failed;
  let firstNo: string | null = null;
  let done = 0;
  for (const p of pictures) {
    opts.onProgress?.(done++, pictures.length);
    if (looksLikeGif(p.data) && p.mime === 'image/gif') {
      if (!wantGifs) {
        skipped += 1;
        continue;
      }
      const r = await useStickerStore.getState().addGif(p.data);
      if (r.ok) {
        gifs += 1;
      } else if (r.reason === 'dup') {
        already += 1;
      } else {
        skipped += 1;
        firstNo ??= sayNo(r, 'GIF');
      }
    } else if (wantStickers) {
      let data = p.data;
      let mime = p.mime;
      if (!fitsAsSticker(data, mime)) {
        const made = await mediaFiles.fitSticker(data, STICKER_DIM, MAX_STICKER_CHARS);
        if (!made) {
          skipped += 1;
          continue;
        }
        data = made.b64;
        mime = made.mime;
      }
      const r = await useStickerStore.getState().addSticker(data, mime, opts.packId);
      if (r.ok) {
        stickers += 1;
      } else if (r.reason === 'dup') {
        already += 1;
      } else {
        skipped += 1;
        firstNo ??= sayNo(r, 'sticker');
      }
    } else {
      skipped += 1;
    }
  }
  opts.onProgress?.(pictures.length, pictures.length);
  const parts: string[] = [];
  if (stickers) {
    parts.push(stickers === 1 ? '1 sticker added' : `${stickers} stickers added`);
  }
  if (gifs) {
    parts.push(gifs === 1 ? '1 GIF saved' : `${gifs} GIFs saved`);
  }
  if (parts.length === 0) {
    return firstNo ?? (already ? 'Already saved' : 'Nothing could be added');
  }
  if (skipped) {
    parts.push(`${skipped} left out`);
  }
  return parts.join(' · ');
}

/**
 * Choose pictures from the phone and save them. Android's own picker is used with no resizing, so a PNG keeps its see-through
 * parts and a GIF keeps moving. `null` means nothing was chosen.
 */
export async function importFromPhone(opts: {
  packId?: string;
  stickers?: boolean;
  gifs?: boolean;
  onProgress?: (done: number, total: number) => void;
}): Promise<string | null> {
  markExternal();
  const res = await launchImageLibrary({mediaType: 'photo', selectionLimit: MAX_PER_PACK});
  if (res.didCancel) {
    return null;
  }
  if (res.errorCode) {
    return 'Couldn’t open your pictures';
  }
  const uris = (res.assets ?? []).map(a => a.uri).filter((u): u is string => !!u);
  return uris.length ? saveMany(uris, opts) : null;
}

/** What a picture's text length allows: used to tell people about the limits. */
export const LIMITS = {stickerChars: MAX_STICKER_CHARS, gifChars: MAX_GIF_CHARS};
