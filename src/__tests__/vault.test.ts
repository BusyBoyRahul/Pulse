import AsyncStorage from '@react-native-async-storage/async-storage';
import {NativeModules} from 'react-native';

/**
 * The picture vault: pictures are encrypted files that open straight into small cache files, so showing one never moves its
 * bytes through JavaScript. This stands in for the Android side with in-memory maps.
 */
const vault = new Map<string, string>(); // name -> base64 (stands for the encrypted file)
const opened: string[] = [];
const fake = {
  // the same plain stand-in cipher the other storage tests use (not under test here)
  encrypt: async (plain: string) => `ENC(${plain})`,
  decrypt: async (blob: string) => blob.replace(/^ENC\(/, '').replace(/\)$/, ''),
  vaultPut: jest.fn(async (name: string, b64: string) => {
    vault.set(name, b64);
    return true;
  }),
  vaultGet: jest.fn(async (name: string) => vault.get(name) ?? null),
  vaultOpen: jest.fn(async (name: string, ext: string) => {
    if (!vault.has(name)) {
      return null;
    }
    opened.push(name);
    return `file:///cache/pics/${name}.${ext}`;
  }),
  vaultDelete: jest.fn(async (name: string) => {
    vault.delete(name);
    return true;
  }),
  vaultNames: jest.fn(async () => [...vault.keys()]),
};
(NativeModules as Record<string, unknown>).SecureStore = fake;

// Loaded only now, so the storage module sees the stand-in.
const S = require('@/services/storage') as typeof import('@/services/storage');

describe('picture vault', () => {
  beforeEach(async () => {
    vault.clear();
    opened.length = 0;
    Object.values(fake).forEach(f => typeof f === 'function' && 'mockClear' in f && (f as jest.Mock).mockClear());
    await AsyncStorage.clear();
    S._simulateRelaunch();
    await S.initStorage();
  });

  it('saves a picture in the vault, not in AsyncStorage, and reads it back', async () => {
    expect(await S.saveBlob('img.1', 'AAAA-photo')).toBeGreaterThan(0);
    expect(vault.get('pulsemedia_img.1')).toBe('AAAA-photo');
    expect(await AsyncStorage.getItem('pulsemedia:img.1')).toBeNull();
    expect(await S.loadBlob('img.1')).toBe('AAAA-photo');
    await S.removeBlob('img.1');
    expect(await S.loadBlob('img.1')).toBeNull();
    expect(vault.size).toBe(0);
  });

  it('opens a picture as a short file address without reading its text', async () => {
    await S.saveBlob('img.2', 'BBBB-photo');
    fake.vaultGet.mockClear();
    const address = await S.blobFile('img.2', 'jpg');
    expect(address).toBe('file:///cache/pics/pulsemedia_img.2.jpg');
    expect(fake.vaultGet).not.toHaveBeenCalled();
    expect(await S.blobFile('img.404', 'jpg')).toBeNull();
  });

  it('gives the bytes back from that address when they are really needed', async () => {
    await S.saveBlob('img.3', 'CCCC-photo');
    const address = (await S.blobFile('img.3', 'gif')) as string;
    expect(await S.pictureBytes(address)).toBe('CCCC-photo');
    expect(await S.pictureBytes('plain-base64-text')).toBe('plain-base64-text');
    expect(S.pictureUri(address)).toBe(address);
    expect(S.pictureUri('abc', 'image/png')).toBe('data:image/png;base64,abc');
  });

  it('moves a picture saved by an earlier version into the vault the first time it is opened', async () => {
    await AsyncStorage.setItem('pulsemedia:img.old', 'enc1:ENC(DDDD-old-photo)');
    const address = await S.blobFile('img.old', 'jpg');
    expect(address).toBe('file:///cache/pics/pulsemedia_img.old.jpg');
    expect(vault.get('pulsemedia_img.old')).toBe('DDDD-old-photo');
    expect(await AsyncStorage.getItem('pulsemedia:img.old')).toBeNull();
  });

  it('keeps the old copy if it cannot be moved', async () => {
    await AsyncStorage.setItem('pulsemedia:img.keep', 'enc1:ENC(EEEE)');
    fake.vaultPut.mockRejectedValueOnce(new Error('disk full'));
    expect(await S.blobFile('img.keep', 'jpg')).toBeNull();
    expect(await AsyncStorage.getItem('pulsemedia:img.keep')).toBe('enc1:ENC(EEEE)');
    // and it can still be read the old way
    expect(await S.loadBlob('img.keep')).toBe('EEEE');
  });

  it('reads an old picture as text and moves it over at the same time', async () => {
    await AsyncStorage.setItem('pulsemedia:img.txt', 'enc1:ENC(FFFF)');
    expect(await S.loadBlob('img.txt')).toBe('FFFF');
    await Promise.resolve();
    await new Promise<void>(r => setTimeout(() => r(), 0));
    expect(vault.get('pulsemedia_img.txt')).toBe('FFFF');
  });

  it("erasing an account erases its pictures but not another account's", async () => {
    await S.saveBlob('img.main', 'MAIN');
    const id = await S.createAccount();
    vault.set(`pulsemedia_${id}_img.x`, 'OTHER');
    expect(await S.deleteAccount(id)).toBe(true);
    expect(vault.has(`pulsemedia_${id}_img.x`)).toBe(false);
    expect(vault.get('pulsemedia_img.main')).toBe('MAIN');
  });
});
