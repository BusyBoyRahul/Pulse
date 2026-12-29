import naclUtil from 'tweetnacl-util';
import {mediaFiles} from '@/services/mediaFiles';
import {STICKER_DIM} from '@/services/stickerFlow';
import {
  MAX_PACKS,
  MAX_PER_PACK,
  MAX_STICKER_CHARS,
  StickerPack,
  fitsAsSticker,
  isAnimatedWebp,
  TGS_MIME,
  isLottieMime,
  isVideoMime,
  looksLikeLottie,
  useStickerStore,
} from '@/store/stickerStore';

/**
 * Sticker packs as files: save a pack, share it through Android, bring one in. Everything here is on the phone; no account
 * or server is involved.
 *
 *  - A Pulse pack is a small text file, `Name.pulsestickers`: JSON with the pack's name and every sticker's picture.
 *  - A WhatsApp pack (`.wastickers`) is a ZIP with `title.txt` (or `contents.json`) and WebP stickers; a plain ZIP of
 *    pictures works too. This is how stickers from WhatsApp, Telegram and other apps come in: share or save the pack as a
 *    file and open it in Pulse. Any size: a pack is read in small groups and split into packs of 30 stickers.
 */
export const PACK_EXT = '.pulsestickers';
const FORMAT = 'pulse-stickers';

export type PackPicture = {data: string; mime: string};
export type PackFile = {name: string; pictures: PackPicture[]};

const MAX_FILE_BYTES = 32_000_000;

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
      typeof s.d === 'string' &&
      s.d.length > 0 &&
      /^[A-Za-z0-9+/=]+$/.test(s.d) &&
      fitsAsSticker(s.d, s.m)
    ) {
      pictures.push({data: s.d, mime: s.m});
    }
  }
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, 30) : '';
  return pictures.length > 0 ? {name: name || 'Stickers', pictures} : null;
}

const IMAGE = /\.(webp|png|apng|gif|jpe?g|heic|heif|avif|bmp|webm|mp4|tgs)$/i;
/** A pack's own icon (WhatsApp's tray image): not a sticker. */
const TRAY = /(^|[^a-z])tray([^a-z]|$)/i;
/** One sticker file may be this big (a picture is shrunk to fit if needed); bigger ones are left out. */
const ENTRY_MAX = 6_000_000;
/** Stickers are read out of a ZIP in groups of at most this many bytes, so a big pack never fills the phone's memory. */
const GROUP_BYTES = 8_000_000;
/** How many stickers make up the cover picture of a pack. */
const COVERS = 4;

export type ZipFile = {name: string; size: number};
export type ZipSticker = {name: string; mime: string; size: number};

/** What a sticker file is, from its name. Kinds Pulse cannot keep as they are (JPEG, HEIC, AVIF, BMP) are turned into a picture. */
const mimeOfName = (name: string): string => {
  const ext = (name.match(/\.([A-Za-z0-9]+)$/)?.[1] ?? '').toLowerCase();
  const kinds: Record<string, string> = {
    png: 'image/png',
    apng: 'image/png',
    gif: 'image/gif',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    heic: 'image/heic',
    heif: 'image/heic',
    avif: 'image/avif',
    bmp: 'image/bmp',
    webm: 'video/webm',
    mp4: 'video/mp4',
    tgs: TGS_MIME,
    json: TGS_MIME,
    lottie: TGS_MIME,
  };
  return kinds[ext] ?? 'image/webp';
};

/** A single sticker file (not a pack): opened as a pack of one. */
const SINGLE = /\.(webp|png|apng|gif|jpe?g|heic|heif|avif|bmp|webm|mp4|tgs|json|lottie)$/i;

/** The small text files of a pack worth reading: `title.txt` and WhatsApp's `contents.json`. */
export const zipTextNames = (list: ZipFile[]): string[] =>
  list.filter(f => /^(title\.txt|contents\.json)$/i.test(f.name) && f.size <= 200_000).map(f => f.name);

/** "2.webp" before "10.webp". */
const natural = (name: string): string => name.toLowerCase().replace(/\d+/g, d => d.padStart(9, '0'));

/** What WhatsApp's `contents.json` says about the first pack in it: its name, its icon file and its stickers in order. */
function readContents(text: string | undefined): {name: string; tray: string; order: string[]} {
  const none = {name: '', tray: '', order: [] as string[]};
  if (!text) {
    return none;
  }
  try {
    const p = (JSON.parse(text) as {sticker_packs?: unknown}).sticker_packs;
    const first = (Array.isArray(p) ? p[0] : null) as {
      name?: unknown;
      tray_image_file?: unknown;
      stickers?: unknown;
    } | null;
    if (!first) {
      return none;
    }
    const order = Array.isArray(first.stickers)
      ? (first.stickers as {image_file?: unknown}[]).flatMap(s =>
          typeof s?.image_file === 'string' ? [s.image_file] : [],
        )
      : [];
    return {
      name: typeof first.name === 'string' ? first.name.trim() : '',
      tray: typeof first.tray_image_file === 'string' ? first.tray_image_file : '',
      order,
    };
  } catch {
    return none;
  }
}

/**
 * A pack from the file list of a ZIP (a WhatsApp `.wastickers` or any ZIP of pictures) and its small text files (keyed by
 * lower-case file name): its name comes from `title.txt`, else `contents.json`, else the file's name. The pack's own icon
 * is left out; only WebP and PNG count as stickers. They keep WhatsApp's order when `contents.json` gives one, else go by
 * file name (1, 2, … 10). null when there are no stickers.
 */
export function planZip(
  list: ZipFile[],
  fileName: string,
  texts: Record<string, string>,
): {name: string; stickers: ZipSticker[]} | null {
  const contents = readContents(texts['contents.json']);
  const names = [
    texts['title.txt']?.trim(),
    contents.name,
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim(),
  ];
  const name = (names.find(n => !!n) ?? '').slice(0, 30);
  const rank = new Map(contents.order.map((n, i) => [n.replace(/^.*\//, ''), i]));
  const stickers: ZipSticker[] = list
    .filter(
      f => IMAGE.test(f.name) && !TRAY.test(f.name) && f.name !== contents.tray && f.size > 0 && f.size <= ENTRY_MAX,
    )
    .map(f => ({
      name: f.name,
      size: f.size,
      mime: mimeOfName(f.name),
    }))
    .sort(
      (a, b) => (rank.get(a.name) ?? 1e9) - (rank.get(b.name) ?? 1e9) || (natural(a.name) < natural(b.name) ? -1 : 1),
    );
  return stickers.length > 0 ? {name: name || 'Stickers', stickers} : null;
}

export type ImportResult =
  | {ok: true; name: string; saved: number; packId: string; packs: number; of: number; still?: number}
  | {ok: false; message: string};

/** What to tell the person after an import. */
export function importedText(r: ImportResult): string {
  if (!r.ok) {
    return r.message;
  }
  const n = `${r.saved} sticker${r.saved === 1 ? '' : 's'}`;
  const still = r.still ? ` · ${r.still} too big to keep moving` : '';
  if (r.of <= 1) {
    return `Added “${r.name}” · ${n}${still}`;
  }
  return r.packs === r.of
    ? `Added “${r.name}” · ${n} in ${r.packs} packs${still}`
    : `Added ${r.packs} of ${r.of} packs of “${r.name}” · ${n}. The rest could not be saved${still}`;
}

/** Keep what a pack file holds as a new pack. Pictures too big for a sticker are shrunk; the rest are skipped. */
export async function addPackFile(file: PackFile): Promise<ImportResult> {
  const fitted: PackPicture[] = [];
  let still = 0;
  for (const p of file.pictures) {
    if (fitsAsSticker(p.data, p.mime)) {
      fitted.push(p);
    } else if (!isVideoMime(p.mime) && !isLottieMime(p.mime)) {
      // An animated sticker that is too big can only be kept as a still picture.
      if (isAnimatedWebp(p.data)) {
        still += 1;
      }
      const made = await mediaFiles.fitSticker(p.data, STICKER_DIM, MAX_STICKER_CHARS);
      if (made) {
        fitted.push({data: made.b64, mime: made.mime});
      }
    }
  }
  const r = await useStickerStore.getState().addPack(file.name, fitted);
  return r
    ? {ok: true, name: file.name, saved: r.saved, packId: r.id, packs: 1, of: 1, still}
    : {ok: false, message: 'No stickers could be added'};
}

const decodeText = (b64: string): string => naclUtil.encodeUTF8(naclUtil.decodeBase64(b64));

/** A pack that was opened from a file, ready to be shown and then added. */
export type OpenedPack = {
  name: string;
  /** How many stickers it will add. */
  count: number;
  /** How many packs they make: a pack holds 30 stickers, so a big one is split ("Name 1/3"…). */
  parts: number;
  /** The first stickers (up to 4), to show as the pack's cover. */
  covers: PackPicture[];
  /** Keep it. `onProgress(done, total)` says how far it is. Says in words what happened when it fails. */
  add: (onProgress?: (done: number, total: number) => void) => Promise<ImportResult>;
};
export type OpenResult = {ok: true; pack: OpenedPack} | {ok: false; message: string};

/** The name of part `i` (0-based) of `parts`: "Cats", or "Cats 2/4", always within the 30 letters a pack name may have. */
export function partName(name: string, i: number, parts: number): string {
  if (parts <= 1) {
    return name;
  }
  const tail = ` ${i + 1}/${parts}`;
  return name.slice(0, 30 - tail.length).trimEnd() + tail;
}

/** Split into runs of at most `max` items. */
const chunk = <T>(items: T[], max: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += max) {
    out.push(items.slice(i, i + max));
  }
  return out;
};

/** Split into runs that stay under GROUP_BYTES in size (a single file is never split). */
const groupBySize = (items: ZipSticker[]): ZipSticker[][] => {
  const out: ZipSticker[][] = [];
  let bytes = 0;
  for (const s of items) {
    if (out.length === 0 || bytes + s.size > GROUP_BYTES) {
      out.push([]);
      bytes = 0;
    }
    out[out.length - 1].push(s);
    bytes += s.size;
  }
  return out;
};

/** Read some stickers out of a ZIP, in the order asked. null when it cannot be read. */
async function readStickers(uri: string, wanted: ZipSticker[]): Promise<PackPicture[] | null> {
  const got = await mediaFiles.unzipEntries(
    uri,
    wanted.map(s => s.name),
    {entryBytes: ENTRY_MAX, totalBytes: GROUP_BYTES + ENTRY_MAX},
  );
  if (!got || 'tooLarge' in got) {
    return null;
  }
  const byName = new Map(got.map(e => [e.name, e.b64]));
  return wanted.flatMap(s => {
    const data = byName.get(s.name);
    return data ? [{data, mime: s.mime}] : [];
  });
}

/** Is there room for `parts` more packs? Says in words if not. */
function roomFor(parts: number): string | null {
  const room = MAX_PACKS - useStickerStore.getState().packs.length;
  if (room >= parts) {
    return null;
  }
  return parts === 1
    ? `You already have ${MAX_PACKS} sticker packs. Delete one to add another`
    : `This pack makes ${parts} packs but there is room for ${Math.max(room, 0)} more. Delete some packs first`;
}

async function openZip(uri: string, fileName: string): Promise<OpenResult> {
  const list = await mediaFiles.zipList(uri);
  if (!list) {
    return {ok: false, message: 'Couldn’t open that file'};
  }
  if ('tooLarge' in list) {
    return {ok: false, message: 'That file is too big to be a sticker pack'};
  }
  const texts: Record<string, string> = {};
  const textNames = zipTextNames(list);
  const small = textNames.length > 0 ? await mediaFiles.unzipEntries(uri, textNames) : null;
  if (small && !('tooLarge' in small)) {
    for (const e of small) {
      try {
        texts[e.name.toLowerCase()] = decodeText(e.b64);
      } catch {
        // a text file that is not text: ignored
      }
    }
  }
  const plan = planZip(list, fileName, texts);
  if (!plan) {
    return {
      ok: false,
      message: 'No stickers found in that file',
    };
  }
  const parts = chunk(plan.stickers, MAX_PER_PACK);
  const full = roomFor(parts.length);
  if (full) {
    return {ok: false, message: full};
  }
  const covers = await readStickers(uri, plan.stickers.slice(0, COVERS));
  if (!covers || covers.length === 0) {
    return {ok: false, message: 'Couldn’t open that file'};
  }
  return {
    ok: true,
    pack: {
      name: plan.name,
      count: plan.stickers.length,
      parts: parts.length,
      covers,
      add: async onProgress => {
        let saved = 0;
        let still = 0;
        let packs = 0;
        let first = '';
        let done = 0;
        for (let p = 0; p < parts.length; p++) {
          const pictures: PackPicture[] = [];
          for (const group of groupBySize(parts[p])) {
            const read = await readStickers(uri, group);
            pictures.push(...(read ?? []));
            done += group.length;
            onProgress?.(done, plan.stickers.length);
          }
          const r = await addPackFile({name: partName(plan.name, p, parts.length), pictures});
          if (r.ok) {
            saved += r.saved;
            still += r.still ?? 0;
            packs += 1;
            first = first || r.packId;
          }
        }
        return packs > 0
          ? {ok: true, name: plan.name, saved, packId: first, packs, of: parts.length, still}
          : {ok: false, message: 'No stickers could be added'};
      },
    },
  };
}

/**
 * Open a pack file from a place on the phone (`content://`, `file://`) so it can be shown (name, cover, how many) before it
 * is added. `name` is the file's name, which tells the kinds apart. Says in words what happened when it fails. Nothing is
 * kept until `add()`.
 */
export async function openPackFrom(uri: string, name: string): Promise<OpenResult> {
  useStickerStore.getState().hydrate();
  if (name.toLowerCase().endsWith(PACK_EXT)) {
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
    if (!file) {
      return {ok: false, message: 'That is not a Pulse sticker pack'};
    }
    const full = roomFor(1);
    if (full) {
      return {ok: false, message: full};
    }
    const pack = file;
    return {
      ok: true,
      pack: {
        name: pack.name,
        count: pack.pictures.length,
        parts: 1,
        covers: pack.pictures.slice(0, COVERS),
        add: () => addPackFile(pack),
      },
    };
  }
  if (SINGLE.test(name) && !/\.zip$/i.test(name)) {
    return openSingle(uri, name);
  }
  return openZip(uri, name);
}

/** One sticker file (a picture, GIF, video, .tgs or Lottie .json) opened as a pack of one. */
async function openSingle(uri: string, fileName: string): Promise<OpenResult> {
  const r = await mediaFiles.readUri(uri, ENTRY_MAX);
  if (!r) {
    return {ok: false, message: 'Couldn’t open that file'};
  }
  if ('tooLarge' in r) {
    return {ok: false, message: 'That file is too big to be a sticker'};
  }
  const mime = mimeOfName(fileName);
  if (isLottieMime(mime) && !looksLikeLottie(r.b64)) {
    return {ok: false, message: 'That is not a sticker'};
  }
  const full = roomFor(1);
  if (full) {
    return {ok: false, message: full};
  }
  const pack: PackFile = {
    name:
      fileName
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim()
        .slice(0, 30) || 'Stickers',
    pictures: [{data: r.b64, mime}],
  };
  return {
    ok: true,
    pack: {name: pack.name, count: 1, parts: 1, covers: pack.pictures, add: () => addPackFile(pack)},
  };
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
