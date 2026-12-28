import {NativeModules} from 'react-native';

type Media = typeof import('@/services/mediaFiles').mediaFiles;

/** mediaFiles reads NativeModules.MediaFiles once when it loads, so each case loads a fresh copy. */
function load(native?: Record<string, unknown>): Media {
  let media!: Media;
  jest.isolateModules(() => {
    (NativeModules as Record<string, unknown>).MediaFiles = native;
    media = require('@/services/mediaFiles').mediaFiles;
  });
  return media;
}

afterEach(() => {
  delete (NativeModules as Record<string, unknown>).MediaFiles;
});

describe('sticker and share helpers without the native module', () => {
  it('report "nothing" instead of throwing', async () => {
    const media = load(undefined);
    expect(await media.readUri('content://x/1', 1000)).toBeNull();
    expect(await media.fitSticker('AAAA', 512, 1000)).toBeNull();
    expect(await media.takeShared()).toEqual([]);
    expect(await media.unzipEntries('content://x/pack.zip', ['a.webp'])).toBeNull();
    expect(await media.zipList('content://x/pack.zip')).toBeNull();
    expect(await media.shareFile('/files/a.pulsestickers', 'application/json', 'Share pack')).toBe(false);
    const off = media.onShared(() => {});
    expect(typeof off).toBe('function');
    expect(() => off()).not.toThrow();
  });
});

describe('sticker and share helpers with the native module', () => {
  it('maps a too-large file to {tooLarge: true} and other failures to null', async () => {
    const readUri = jest
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('big'), {code: 'TOO_LARGE'}))
      .mockRejectedValueOnce(Object.assign(new Error('no'), {code: 'NO_ACCESS'}))
      .mockResolvedValueOnce({b64: 'R0lG', mime: 'image/gif', size: 3});
    const media = load({readUri});
    expect(await media.readUri('content://x/1', 10)).toEqual({tooLarge: true});
    expect(await media.readUri('content://x/1', 10)).toBeNull();
    expect(await media.readUri('content://x/1', 10)).toEqual({b64: 'R0lG', mime: 'image/gif', size: 3});
    expect(readUri).toHaveBeenCalledWith('content://x/1', 10);
  });

  it('returns the fitted sticker, or null when the call fails', async () => {
    const stickerFit = jest
      .fn()
      .mockResolvedValueOnce({b64: 'UklGRg==', mime: 'image/webp'})
      .mockRejectedValueOnce(new Error('boom'));
    const media = load({stickerFit});
    expect(await media.fitSticker('AAAA', 512, 90000)).toEqual({b64: 'UklGRg==', mime: 'image/webp'});
    expect(stickerFit).toHaveBeenCalledWith('AAAA', 512, 90000);
    expect(await media.fitSticker('AAAA', 512, 90000)).toBeNull();
  });

  it('hands over shared pictures, and [] when the call fails', async () => {
    const takeShared = jest
      .fn()
      .mockResolvedValueOnce([{uri: 'content://x/1', mime: 'image/png'}])
      .mockRejectedValueOnce(new Error('boom'));
    const media = load({takeShared});
    expect(await media.takeShared()).toEqual([{uri: 'content://x/1', mime: 'image/png'}]);
    expect(await media.takeShared()).toEqual([]);
  });

  it('hands over shared pack files with their names', async () => {
    const takeShared = jest.fn().mockResolvedValueOnce([
      {uri: 'content://x/1', mime: 'image/png', name: ''},
      {uri: 'content://x/2', mime: 'application/octet-stream', name: 'Cats.wastickers'},
    ]);
    const media = load({takeShared});
    expect(await media.takeShared()).toEqual([
      {uri: 'content://x/1', mime: 'image/png', name: ''},
      {uri: 'content://x/2', mime: 'application/octet-stream', name: 'Cats.wastickers'},
    ]);
  });

  it('lists a zip, maps TOO_LARGE to {tooLarge: true}, other failures to null', async () => {
    const files = [{name: 'a.webp', size: 3}];
    const zipList = jest
      .fn()
      .mockResolvedValueOnce(files)
      .mockRejectedValueOnce(Object.assign(new Error('big'), {code: 'TOO_LARGE'}))
      .mockRejectedValueOnce(Object.assign(new Error('nope'), {code: 'NOT_A_ZIP'}));
    const media = load({zipList});
    expect(await media.zipList('content://x/pack.zip')).toEqual(files);
    expect(await media.zipList('content://x/pack.zip')).toEqual({tooLarge: true});
    expect(await media.zipList('content://x/pack.zip')).toBeNull();
  });

  it('unzips the named files with default limits, maps TOO_LARGE to {tooLarge: true}, other failures to null', async () => {
    const entries = [{name: 'a.webp', size: 3, b64: 'UklG'}];
    const unzipEntries = jest
      .fn()
      .mockResolvedValueOnce(entries)
      .mockRejectedValueOnce(Object.assign(new Error('big'), {code: 'TOO_LARGE'}))
      .mockRejectedValueOnce(Object.assign(new Error('nope'), {code: 'NOT_A_ZIP'}))
      .mockRejectedValueOnce(Object.assign(new Error('refused'), {code: 'NO_ACCESS'}))
      .mockResolvedValueOnce([]);
    const media = load({unzipEntries});
    expect(await media.unzipEntries('content://x/pack.zip', ['a.webp'])).toEqual(entries);
    expect(unzipEntries).toHaveBeenLastCalledWith('content://x/pack.zip', ['a.webp'], 4_000_000, 12_000_000);
    expect(await media.unzipEntries('content://x/pack.zip', ['a.webp'])).toEqual({tooLarge: true});
    expect(await media.unzipEntries('content://x/pack.zip', ['a.webp'])).toBeNull();
    expect(await media.unzipEntries('content://x/pack.zip', ['a.webp'])).toBeNull();
    expect(await media.unzipEntries('file:///a.zip', ['b.png'], {entryBytes: 10, totalBytes: 100})).toEqual([]);
    expect(unzipEntries).toHaveBeenLastCalledWith('file:///a.zip', ['b.png'], 10, 100);
  });

  it('shares a file through Android and reports false when it fails', async () => {
    const shareFile = jest
      .fn()
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(Object.assign(new Error('gone'), {code: 'NO_FILE'}));
    const media = load({shareFile});
    expect(await media.shareFile('/files/a.pulsestickers', 'application/json', 'Share pack')).toBe(true);
    expect(shareFile).toHaveBeenCalledWith('/files/a.pulsestickers', 'application/json', 'Share pack');
    expect(await media.shareFile('/files/a.pulsestickers', 'application/json', 'Share pack')).toBe(false);
  });
});
