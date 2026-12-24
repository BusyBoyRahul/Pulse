import naclUtil from 'tweetnacl-util';
import {mediaFiles} from '@/services/mediaFiles';
import {STICKER_DIM} from '@/services/stickerFlow';
import {MAX_PER_PACK, MAX_STICKER_CHARS, StickerPack, isStickerMime, useStickerStore} from '@/store/stickerStore';

/**
 * Sticker packs as files: save a pack, share it through Android, bring one in. Everything here is on the phone; no account
 * or server is involved.
 *
 *  - A Pulse pack is a small text file, `Name.pulsestickers`: JSON with the pack's name and every sticker's picture.
 *  - A WhatsApp pack (`.wastickers`) is a ZIP with `title.txt` and WebP stickers; a plain ZIP of pictures works too. This is
 *    how stickers from WhatsApp, Telegram and other apps come in: share or save the pack as a file and open it in Pulse.
 */
export const PACK_EXT = '.pulsestickers';
const FORMAT = 'pulse-stickers';

export type PackPicture = {data: string; mime: string};
export type PackFile = {name: string; pictures: PackPicture[]};

const MAX_FILE_BYTES = 12_000_000;

/** Make a safe file name from a pack's name. */
export const fileNameFor = (name: string): string =>
  (name
    .replace(/[^\p{L}\p{N} _-]+/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 40) || 'Stickers') + PACK_EXT;

/** The text of a Pulse pack file. */
export function encodePack(name: string, pictures: PackPicture[]): string {
  return JSON.stringify({
    app: FORMAT,
    v: 1,
    name,
    stickers: pictures.map(p => ({m: p.mime, d: p.data})),
  });
}

/** What a Pulse pack file holds, or null when it is not one (or not safe to use). Nothing in it is trusted. */
export function decodePack(text: string): PackFile | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const o = raw as {app?: unknown; v?: unknown; name?: unknown; stickers?: unknown};
  if (!o || o.app !== FORMAT || o.v !== 1 || !Array.isArray(o.stickers)) {
    return null;
  }
  const pictures: PackPicture[] = [];
  for (const s of o.stickers.slice(0, MAX_PER_PACK) as {m?: unknown; d?: unknown}[]) {
    if (
      s &&
      typeof s.m === 'string' &&
      isStickerMime(s.m) &&
      typeof s.d === 'string' &&
      s.d.length > 0 &&
      s.d.length <= MAX_STICKER_CHARS &&
      /^[A-Za-z0-9+/=]+$/.test(s.d)
    ) {
      pictures.push({data: s.d, mime: s.m});
    }
  }
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, 30) : '';
  return pictures.length > 0 ? {name: name || 'Stickers', pictures} : null;
}

const IMAGE = /\.(webp|png)$/i;

/**
 * A pack from the entries of a ZIP (a WhatsApp `.wastickers` or any ZIP of pictures): its name comes from `title.txt`,
 * else the file's name. The tray icon (`tray…`) is left out. Only WebP and PNG count as stickers.
 */
export function packFromZip(entries: {name: string; b64: string}[], fileName: string): PackFile | null {
  const title = entries.find(e => e.name.toLowerCase() === 'title.txt');
  let name = '';
  if (title) {
    try {
      name = naclUtil.encodeUTF8(naclUtil.decodeBase64(title.b64)).trim();
    } catch {
      name = '';
    }
  }
  if (!name) {
    name = fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim();
  }
  const pictures: PackPicture[] = entries
    .filter(e => IMAGE.test(e.name) && !/^tray/i.test(e.name))
    .slice(0, MAX_PER_PACK)
    .map(e => ({data: e.b64, mime: /\.png$/i.test(e.name) ? 'image/png' : 'image/webp'}));
  return pictures.length > 0 ? {name: name.slice(0, 30) || 'Stickers', pictures} : null;
}

export type ImportResult = {ok: true; name: string; saved: number; packId: string} | {ok: false; message: string};

/** Keep what a pack file holds as a new pack. Pictures too big for a sticker are shrunk; the rest are skipped. */
export async function addPackFile(file: PackFile): Promise<ImportResult> {
  const fitted: PackPicture[] = [];
  for (const p of file.pictures) {
    if (p.data.length <= MAX_STICKER_CHARS && isStickerMime(p.mime)) {
      fitted.push(p);
    } else {
      const made = await mediaFiles.fitSticker(p.data, STICKER_DIM, MAX_STICKER_CHARS);
      if (made) {
        fitted.push({data: made.b64, mime: made.mime});
      }
    }
  }
  const r = await useStickerStore.getState().addPack(file.name, fitted);
  return r
    ? {ok: true, name: file.name, saved: r.saved, packId: r.id}
    : {ok: false, message: 'No stickers could be added'};
}

const decodeText = (b64: string): string => naclUtil.encodeUTF8(naclUtil.decodeBase64(b64));

/**
 * Open a pack file from a place on the phone (`content://`, `file://`) and add it. `name` is the file's name, which tells
 * the kinds apart. Says in words what happened when it fails.
 */
export async function importPackFrom(uri: string, name: string): Promise<ImportResult> {
  const lower = name.toLowerCase();
  if (lower.endsWith(PACK_EXT)) {
    const r = await mediaFiles.readUri(uri, MAX_FILE_BYTES);
    if (!r) {
      return {ok: false, message: 'Couldn’t open that file'};
    }
    if ('tooLarge' in r) {
      return {ok: false, message: 'That pack file is too big'};
    }
    let file: PackFile | null = null;
    try {
      file = decodePack(decodeText(r.b64));
    } catch {
      file = null;
    }
    return file ? addPackFile(file) : {ok: false, message: 'That is not a Pulse sticker pack'};
  }
  const entries = await mediaFiles.unzipEntries(uri);
  if (!entries) {
    return {ok: false, message: 'Couldn’t open that file'};
  }
  if ('tooLarge' in entries) {
    return {ok: false, message: 'That pack is too big'};
  }
  const file = packFromZip(entries, name);
  return file ? addPackFile(file) : {ok: false, message: 'No stickers found in that file'};
}

/** Write a pack to a file in Pulse's own folder, ready to be saved or shared. Returns where, or null. */
export async function writePackFile(pack: StickerPack): Promise<{path: string; name: string} | null> {
  const dir = await mediaFiles.dir();
  if (!dir) {
    return null;
  }
  const pictures: PackPicture[] = [];
  for (const item of pack.items) {
    const data = await useStickerStore.getState().dataOf('sticker', item.id);
    if (data) {
      pictures.push({data, mime: item.mime});
    }
  }
  if (pictures.length === 0) {
    return null;
  }
  const bytes = naclUtil.decodeUTF8(encodePack(pack.name, pictures));
  const name = fileNameFor(pack.name);
  const path = `${dir}/${Date.now()}-${name}`;
  if (!(await mediaFiles.allocate(path, bytes.length))) {
    return null;
  }
  // Written in pieces (a multiple of 3 bytes each, so the pieces join as plain base64).
  const PIECE = 192 * 1024;
  for (let at = 0; at < bytes.length; at += PIECE) {
    if (!(await mediaFiles.writeChunk(path, at, naclUtil.encodeBase64(bytes.subarray(at, at + PIECE))))) {
      void mediaFiles.remove(path);
      return null;
    }
  }
  return {path, name};
}

/** Save a pack as a file through Android's own "save to…" dialog. */
export async function exportPack(pack: StickerPack): Promise<'saved' | 'cancelled' | 'failed'> {
  const file = await writePackFile(pack);
  if (!file) {
    return 'failed';
  }
  const ok = await mediaFiles.saveAs(file.path, file.name, 'application/octet-stream');
  void mediaFiles.remove(file.path);
  return ok ? 'saved' : 'cancelled';
}

/** Send a pack to any app (WhatsApp, e-mail, Drive…) as a file. */
export async function sharePackFile(pack: StickerPack): Promise<boolean> {
  const file = await writePackFile(pack);
  if (!file) {
    return false;
  }
  return mediaFiles.shareFile(file.path, 'application/octet-stream', `Sticker pack “${pack.name}”`);
}
