import {NativeEventEmitter, NativeModules, Platform} from 'react-native';
import {markExternal} from '@/services/appLifecycle';

/**
 * Real files on the phone: pick any file/video, read and write it in pieces,
 * save it somewhere the user can find it, open it in another app, record and play
 * voice notes, fingerprint unlock, restart. Thin typed wrapper over the native
 * MediaFiles module; where that isn't present (tests, iOS) everything reports
 * "unavailable" instead of crashing.
 */
type NativeMedia = {
  filesDir(): Promise<string>;
  allocate(path: string, size: number): Promise<boolean>;
  readChunk(path: string, offset: number, length: number): Promise<string>;
  writeChunk(path: string, offset: number, b64: string): Promise<boolean>;
  fileInfo(path: string): Promise<{exists: boolean; size: number}>;
  deleteFile(path: string): Promise<boolean>;
  copyFile(path: string): Promise<string>;
  usage(): Promise<{count: number; bytes: number}>;
  clearAll(): Promise<boolean>;
  pickFile(mime: string | null, maxBytes: number): Promise<PickedFile>;
  pickFiles(
    mime: string | null,
    maxBytes: number,
    limit: number,
    startAt: string | null,
  ): Promise<{files: PickedFile[]; skipped: number}>;
  storageRoots(): Promise<StorageRoot[]>;
  rotateJpeg(b64: string, degrees: number): Promise<string>;
  fitJpeg(b64: string, maxChars: number): Promise<string>;
  composePhoto(b64: string, spec: string): Promise<string>;
  saveAs(path: string, name: string, mime: string | null): Promise<boolean>;
  saveImageToGallery(b64: string, name: string): Promise<boolean>;
  openFile(path: string, mime: string | null): Promise<boolean>;
  mediaInfo(path: string): Promise<{durationMs?: number; thumb?: string}>;
  recentMedia(limit: number): Promise<GalleryItem[]>;
  galleryPhoto(uri: string, maxDim: number, quality: number): Promise<string>;
  importUri(uri: string, maxBytes: number): Promise<PickedFile>;
  readUri(uri: string, maxBytes: number): Promise<{b64: string; mime: string; size: number}>;
  stickerFit(b64: string, maxDim: number, maxChars: number): Promise<{b64: string; mime: string}>;
  takeShared(): Promise<{uri: string; mime: string; name?: string}[]>;
  cachedPicture(name: string): Promise<string | null>;
  cachePicture(name: string, b64: string): Promise<string>;
  zipList(uri: string): Promise<{name: string; size: number}[]>;
  unzipEntries(
    uri: string,
    names: string[],
    maxEntryBytes: number,
    maxTotalBytes: number,
  ): Promise<{name: string; size: number; b64: string}[]>;
  shareFile(path: string, mime: string, title: string): Promise<boolean>;
  voiceStart(): Promise<boolean>;
  voiceStop(): Promise<{path: string; durationMs: number; size: number}>;
  voiceCancel(): Promise<boolean>;
  voicePause(): Promise<boolean>;
  voiceResume(): Promise<boolean>;
  voiceLevel(): Promise<number>;
  playStart(path: string): Promise<boolean>;
  playStop(): Promise<boolean>;
  biometricAvailable(): Promise<boolean>;
  biometricAuth(title: string): Promise<boolean>;
  restartApp(): void;
  addListener(event: string): void;
  removeListeners(count: number): void;
};

const Native = NativeModules.MediaFiles as NativeMedia | undefined;

/** Bytes per piece. A multiple of 3, so base64 pieces glue together cleanly (12 000 characters each). */
export const CHUNK_BYTES = 9000;
/** Biggest file that can be sent over the mesh. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export type PickedFile = {path: string; name: string; size: number; mime: string};
/** What the photo editor made, every number a fraction of the original picture. */
export type PhotoEdits = {
  crop?: {x: number; y: number; w: number; h: number};
  strokes?: {c: string; w: number; p: number[]}[];
  texts?: {t: string; c: string; x: number; y: number; s: number}[];
};
/** A place to browse for files: internal storage, an SD card, Downloads… `key` is where Android's file browser opens. */
export type StorageRoot = {key: string; label: string; kind: 'volume' | 'folder'};
/** One photo or video on the phone, as listed for the attach panel's grid. */
export type GalleryItem = {id: string; uri: string; kind: 'image' | 'video'; durationMs: number};
export type FileKind = 'file' | 'video' | 'audio' | 'voice';

export type PickResult = {ok: true; file: PickedFile} | {ok: false; reason: 'cancelled' | 'too-large' | 'error'};

export function kindOfMime(mime: string): FileKind {
  if (mime.startsWith('video/')) {
    return 'video';
  }
  if (mime.startsWith('audio/')) {
    return 'audio';
  }
  return 'file';
}

export function formatBytes(n: number): string {
  if (n < 1024) {
    return `${n} B`;
  }
  if (n < 1024 * 1024) {
    return `${Math.round(n / 1024)} KB`;
  }
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export function formatDuration(ms?: number): string {
  const s = Math.max(0, Math.round((ms ?? 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

let dirCache: string | null = null;

export const mediaFiles = {
  get available(): boolean {
    return Platform.OS === 'android' && !!Native;
  },

  async dir(): Promise<string | null> {
    if (!Native) {
      return null;
    }
    if (!dirCache) {
      try {
        dirCache = await Native.filesDir();
      } catch {
        return null;
      }
    }
    return dirCache;
  },

  /** The saved folder (once known) — lets stores build file paths synchronously. */
  dirSync: () => dirCache,

  /** Pick one file (copied into Pulse's folder). `maxBytes` defaults to the biggest file that can be sent. */
  async pick(mime?: string, maxBytes: number = MAX_FILE_BYTES): Promise<PickResult> {
    if (!Native) {
      return {ok: false, reason: 'error'};
    }
    try {
      markExternal();
      return {ok: true, file: await Native.pickFile(mime ?? null, maxBytes)};
    } catch (e) {
      const code = (e as {code?: string}).code;
      return {ok: false, reason: code === 'CANCELLED' ? 'cancelled' : code === 'TOO_LARGE' ? 'too-large' : 'error'};
    }
  },

  /** Pick several files at once. `skipped` counts the ones that were too large or could not be read. */
  async pickMany(
    mime: string | undefined,
    limit: number,
    startAt?: string,
  ): Promise<{ok: true; files: PickedFile[]; skipped: number} | {ok: false; reason: 'cancelled' | 'error'}> {
    if (!Native) {
      return {ok: false, reason: 'error'};
    }
    try {
      markExternal();
      const r = await Native.pickFiles(mime ?? null, MAX_FILE_BYTES, limit, startAt ?? null);
      return {ok: true, files: r.files, skipped: r.skipped};
    } catch (e) {
      return {ok: false, reason: (e as {code?: string}).code === 'CANCELLED' ? 'cancelled' : 'error'};
    }
  },

  /** Internal storage, any SD card or USB drive, Downloads and Documents: where Android's file browser can open. */
  async roots(): Promise<StorageRoot[]> {
    if (!Native) {
      return [];
    }
    try {
      return await Native.storageRoots();
    } catch {
      return [];
    }
  },

  /** Bake the editor's drawing, text and crop into a photo (see MediaFilesModule.composePhoto for the spec). */
  async composePhoto(b64: string, spec: PhotoEdits): Promise<string | null> {
    if (!Native) {
      return null;
    }
    try {
      return await Native.composePhoto(b64, JSON.stringify(spec));
    } catch {
      return null;
    }
  },

  /** The picture shrunk (size, then quality) until its text is at most maxChars long. null if it cannot be done. */
  async fitPhoto(b64: string, maxChars: number): Promise<string | null> {
    if (!Native) {
      return null;
    }
    try {
      return await Native.fitJpeg(b64, maxChars);
    } catch {
      return null;
    }
  },

  /** A photo turned a quarter turn (90 = clockwise), as base64 JPEG; null if it could not be done. */
  async rotatePhoto(b64: string, degrees = 90): Promise<string | null> {
    if (!Native) {
      return null;
    }
    try {
      return await Native.rotateJpeg(b64, degrees);
    } catch {
      return null;
    }
  },

  /** Newest photos and videos first. null = Pulse is not allowed to see them (or this phone cannot list them). */
  async recent(limit: number): Promise<GalleryItem[] | null> {
    if (!Native) {
      return null;
    }
    try {
      return await Native.recentMedia(limit);
    } catch {
      return null;
    }
  },

  /** A gallery photo ready to send (base64 JPEG, upright, long side at most `maxDim`), or null if it cannot be read. */
  async galleryPhoto(uri: string, maxDim = 1280, quality = 70): Promise<string | null> {
    if (!Native) {
      return null;
    }
    try {
      return await Native.galleryPhoto(uri, maxDim, quality);
    } catch {
      return null;
    }
  },

  /** Copy a gallery video into Pulse so it can be sent in pieces. null = too large or unreadable. */
  async importUri(uri: string): Promise<PickedFile | null> {
    if (!Native) {
      return null;
    }
    try {
      return await Native.importUri(uri, MAX_FILE_BYTES);
    } catch {
      return null;
    }
  },

  /** The file's own bytes (base64, never re-encoded, so a GIF stays animated). {tooLarge: true} if over maxBytes; null if unreadable. */
  async readUri(
    uri: string,
    maxBytes: number,
  ): Promise<{b64: string; mime: string; size: number} | {tooLarge: true} | null> {
    if (!Native) {
      return null;
    }
    try {
      return await Native.readUri(uri, maxBytes);
    } catch (e) {
      return (e as {code?: string}).code === 'TOO_LARGE' ? {tooLarge: true} : null;
    }
  },

  /** A picture as a sticker: long side at most maxDim, see-through parts kept, shrunk until its text fits maxChars if it can. */
  async fitSticker(b64: string, maxDim: number, maxChars: number): Promise<{b64: string; mime: string} | null> {
    if (!Native) {
      return null;
    }
    try {
      return await Native.stickerFit(b64, maxDim, maxChars);
    } catch {
      return null;
    }
  },

  /**
   * Pictures and sticker pack files (.pulsestickers, .wastickers, .zip) other apps shared into Pulse or opened with it
   * since the last call. Each is handed over once. `name` is the file name for a pack file, empty for a picture.
   */
  async takeShared(): Promise<{uri: string; mime: string; name?: string}[]> {
    if (!Native) {
      return [];
    }
    try {
      return (await Native.takeShared()) ?? [];
    } catch {
      return [];
    }
  },

  /**
   * What is inside a ZIP (content://, file:// or a path in Pulse's folder) without keeping any of it in memory: the bare
   * file name and real size of every file (folders, hidden files and __MACOSX are left out). {tooLarge: true} if it is
   * absurdly big (thousands of files, or hundreds of MB unpacked); null if it is not a zip, cannot be read, or this phone
   * cannot do it.
   */
  async zipList(uri: string): Promise<{name: string; size: number}[] | {tooLarge: true} | null> {
    if (!Native) {
      return null;
    }
    try {
      return (await Native.zipList(uri)) ?? null;
    } catch (e) {
      return (e as {code?: string}).code === 'TOO_LARGE' ? {tooLarge: true} : null;
    }
  },

  /**
   * Some files out of a ZIP, unpacked in memory and never written to disk: [{name (bare file name), size, b64}] for the
   * `names` that exist. A single file over `entryBytes` is left out. {tooLarge: true} if the files add up to more than
   * `totalBytes` (ask for fewer names); null if it is not a zip, cannot be read, or this phone cannot do it.
   */
  async unzipEntries(
    uri: string,
    names: string[],
    limits?: {entryBytes?: number; totalBytes?: number},
  ): Promise<{name: string; size: number; b64: string}[] | {tooLarge: true} | null> {
    if (!Native) {
      return null;
    }
    try {
      return (
        (await Native.unzipEntries(uri, names, limits?.entryBytes ?? 4_000_000, limits?.totalBytes ?? 12_000_000)) ??
        null
      );
    } catch (e) {
      return (e as {code?: string}).code === 'TOO_LARGE' ? {tooLarge: true} : null;
    }
  },

  /** Hand a file from Pulse's folder to Android's Share sheet. false if it could not be shared. */
  async shareFile(path: string, mime: string, title: string): Promise<boolean> {
    if (!Native) {
      return false;
    }
    try {
      markExternal();
      return (await Native.shareFile(path, mime, title)) === true;
    } catch {
      return false;
    }
  },

  /** Called when pictures or pack files are shared into Pulse while it is already open; call takeShared() then. */
  onShared(cb: () => void): () => void {
    if (!Native) {
      return () => {};
    }
    const sub = new NativeEventEmitter(NativeModules.MediaFiles).addListener('PulseShare', cb);
    return () => sub.remove();
  },

  allocate: (path: string, size: number) =>
    Native ? Native.allocate(path, size).catch(() => false) : Promise.resolve(false),
  readChunk: (path: string, offset: number, length: number) =>
    Native ? Native.readChunk(path, offset, length) : Promise.resolve(''),
  writeChunk: (path: string, offset: number, b64: string) =>
    Native ? Native.writeChunk(path, offset, b64).catch(() => false) : Promise.resolve(false),
  info: (path: string) =>
    Native ? Native.fileInfo(path).catch(() => ({exists: false, size: 0})) : Promise.resolve({exists: false, size: 0}),
  /** The file:// address of a picture kept in the cache folder under this name, or null. */
  cachedPicture: (name: string): Promise<string | null> =>
    Native ? Native.cachedPicture(name).catch(() => null) : Promise.resolve(null),
  /** Keep a picture (base64) as a file in the cache folder and get its file:// address (null if that is not possible). */
  cachePicture: (name: string, b64: string): Promise<string | null> =>
    Native ? Native.cachePicture(name, b64).catch(() => null) : Promise.resolve(null),
  copy: (path: string): Promise<string | null> =>
    Native ? Native.copyFile(path).catch(() => null) : Promise.resolve(null),
  remove: (path: string) => (Native ? Native.deleteFile(path).catch(() => false) : Promise.resolve(false)),
  usage: () => (Native ? Native.usage().catch(() => ({count: 0, bytes: 0})) : Promise.resolve({count: 0, bytes: 0})),
  clearAll: () => (Native ? Native.clearAll().catch(() => false) : Promise.resolve(false)),
  mediaInfo: (path: string): Promise<{durationMs?: number; thumb?: string}> =>
    Native ? Native.mediaInfo(path).catch(() => ({}) as {durationMs?: number; thumb?: string}) : Promise.resolve({}),

  /** Save a file where the user can find it (Android's own "save as" screen). */
  saveAs: (path: string, name: string, mime: string) => {
    markExternal();
    return Native ? Native.saveAs(path, name, mime).catch(() => false) : Promise.resolve(false);
  },

  /** Save a photo to the gallery. Older phones fall back to the "save as" screen. */
  async saveImage(b64: string, name: string): Promise<boolean> {
    if (!Native) {
      return false;
    }
    try {
      if (await Native.saveImageToGallery(b64, name)) {
        return true;
      }
      const dir = await mediaFiles.dir();
      if (!dir) {
        return false;
      }
      const tmp = `${dir}/save-${Date.now()}.jpg`;
      await Native.writeChunk(tmp, 0, b64);
      const ok = await Native.saveAs(tmp, name, 'image/jpeg');
      void Native.deleteFile(tmp);
      return ok;
    } catch {
      return false;
    }
  },

  /** Open in another app. Resolves to an error code ('NO_APP', 'NO_FILE') or null on success. */
  async open(path: string, mime: string): Promise<string | null> {
    if (!Native) {
      return 'NO_APP';
    }
    try {
      markExternal();
      await Native.openFile(path, mime);
      return null;
    } catch (e) {
      return (e as {code?: string}).code ?? 'ERROR';
    }
  },

  voice: {
    start: () => (Native ? Native.voiceStart() : Promise.reject(new Error('unavailable'))),
    stop: () => (Native ? Native.voiceStop() : Promise.reject(new Error('unavailable'))),
    cancel: () => (Native ? Native.voiceCancel().catch(() => false) : Promise.resolve(false)),
    pause: () => (Native ? Native.voicePause().catch(() => false) : Promise.resolve(false)),
    resume: () => (Native ? Native.voiceResume().catch(() => false) : Promise.resolve(false)),
    /** Current loudness, 0..32767. */
    level: () => (Native ? Native.voiceLevel().catch(() => 0) : Promise.resolve(0)),
  },

  play: {
    start: (path: string) => (Native ? Native.playStart(path).catch(() => false) : Promise.resolve(false)),
    stop: () => (Native ? Native.playStop().catch(() => false) : Promise.resolve(false)),
  },

  /** Progress of the voice note being played: {path, state, pos, dur}. */
  onPlayer(
    cb: (e: {path: string; state: 'playing' | 'done' | 'stopped' | 'error'; pos: number; dur: number}) => void,
  ): () => void {
    if (!Native) {
      return () => {};
    }
    const sub = new NativeEventEmitter(NativeModules.MediaFiles).addListener('PlayerState', cb);
    return () => sub.remove();
  },

  biometricAvailable: () => (Native ? Native.biometricAvailable().catch(() => false) : Promise.resolve(false)),
  biometricAuth: (title: string) => {
    markExternal();
    return Native ? Native.biometricAuth(title).catch(() => false) : Promise.resolve(false);
  },

  restart: () => Native?.restartApp(),
};

export default mediaFiles;
