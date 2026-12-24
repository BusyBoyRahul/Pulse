import AsyncStorage from '@react-native-async-storage/async-storage';
import {NativeModules} from 'react-native';
import {ENC, seal, sealVerified, open, shouldEncrypt, type Cipher} from '@/services/envelope';

// The project has no Node type definitions; the tests run in Node, so these two are used untyped.
const crypto = require('crypto');
declare const Buffer: any;

/** A stand-in for the Android Keystore module: the same AES-256-GCM, base64(iv || ciphertext || tag). */
const fake = {
  key: crypto.randomBytes(32),
  broken: false,
  async encrypt(plain: string): Promise<string> {
    if (fake.broken) {
      throw new Error('keystore unavailable');
    }
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', fake.key, iv);
    const ct = Buffer.concat([c.update(plain, 'utf8'), c.final(), c.getAuthTag()]);
    return Buffer.concat([iv, ct]).toString('base64');
  },
  async decrypt(blob: string): Promise<string> {
    if (fake.broken) {
      throw new Error('keystore unavailable');
    }
    const raw = Buffer.from(blob, 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', fake.key, raw.subarray(0, 12), {authTagLength: 16});
    d.setAuthTag(raw.subarray(raw.length - 16));
    return Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString('utf8');
  },
};
(NativeModules as Record<string, unknown>).SecureStore = fake;

// Loaded only now, so the storage module sees the stand-in Keystore.
const S = require('@/services/storage') as typeof import('@/services/storage');
const B = require('@/services/backup') as typeof import('@/services/backup');

// Changes one character inside the ciphertext (not the padding, where some changes would not alter the bytes).
const damage = (s: string) => {
  const i = s.length - 12;
  return s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1);
};
const rawOf = (k: string) => AsyncStorage.getItem(k);
const keysLike = async (prefix: string) => (await AsyncStorage.getAllKeys()).filter(k => k.startsWith(prefix));

async function relaunch() {
  await S.flushStorage();
  S._simulateRelaunch();
  await S.initStorage();
}

describe('envelope', () => {
  const cipher: Cipher = fake;
  beforeEach(() => {
    fake.key = crypto.randomBytes(32);
    fake.broken = false;
  });

  it('round-trips, hides the text and uses a fresh nonce every time', async () => {
    const a = await seal(cipher, 'meet me at the bridge');
    const b = await seal(cipher, 'meet me at the bridge');
    expect(a.startsWith(ENC)).toBe(true);
    expect(a).not.toContain('bridge');
    expect(a).not.toBe(b);
    expect(await open(cipher, a)).toEqual({kind: 'ok', value: 'meet me at the bridge'});
  });

  it('round-trips big values and unicode', async () => {
    const big = JSON.stringify({photo: 'A'.repeat(2_000_000), note: 'héllo ✓ 😀'});
    expect(await open(cipher, await seal(cipher, big))).toEqual({kind: 'ok', value: big});
  });

  it('detects tampering instead of returning changed text', async () => {
    const sealed = await seal(cipher, 'amount: 100');
    expect(await open(cipher, damage(sealed))).toEqual({kind: 'failed'});
    const bytes = Buffer.from(sealed.slice(ENC.length), 'base64');
    bytes[14] ^= 1;
    expect(await open(cipher, ENC + bytes.toString('base64'))).toEqual({kind: 'failed'});
    expect(await open(cipher, `${ENC}not-base64-at-all!!`)).toEqual({kind: 'failed'});
    expect(await open(cipher, ENC)).toEqual({kind: 'failed'});
  });

  it('accepts old plain values as they are', async () => {
    expect(await open(cipher, '{"a":1}')).toEqual({kind: 'plain', value: '{"a":1}'});
    expect(await open(undefined, 'hello')).toEqual({kind: 'plain', value: 'hello'});
  });

  it('a wrong key (or no Keystore at all) fails safely and never throws', async () => {
    const sealed = await seal(cipher, 'secret');
    fake.key = crypto.randomBytes(32);
    expect(await open(cipher, sealed)).toEqual({kind: 'failed'});
    expect(await open(undefined, sealed)).toEqual({kind: 'failed'});
  });

  it('retries once when the Keystore is briefly not ready', async () => {
    const sealed = await seal(cipher, 'secret');
    let calls = 0;
    const flaky: Cipher = {
      encrypt: fake.encrypt,
      decrypt: b => (calls++ === 0 ? Promise.reject(new Error('not ready')) : fake.decrypt(b)),
    };
    expect(await open(flaky, sealed)).toEqual({kind: 'ok', value: 'secret'});
  });

  it('read-back check refuses a cipher that does not give the text back', async () => {
    const liar: Cipher = {encrypt: fake.encrypt, decrypt: async () => 'something else'};
    await expect(sealVerified(liar, 'real')).rejects.toThrow();
    await expect(sealVerified(cipher, 'real')).resolves.toMatch(/^enc1:/);
  });

  it('encrypts everything except a few harmless interface flags', () => {
    for (const k of [
      'chat.history',
      'profile.name',
      'profile.avatar',
      'auth.phone',
      'sos.relayQueue',
      'net.dirState',
      'notes.cache',
      'settings.app',
    ]) {
      expect(shouldEncrypt(k)).toBe(true);
    }
    expect(shouldEncrypt('settings.theme')).toBe(false);
  });
});

describe('storage on the phone', () => {
  beforeEach(async () => {
    fake.key = crypto.randomBytes(32);
    fake.broken = false;
    await AsyncStorage.clear();
    S._simulateRelaunch();
    await S.initStorage();
  });

  it('writes every value encrypted, and the files never contain the text', async () => {
    S.storage.set('profile.name', 'Priya Sharma');
    S.storage.set('chat.history', JSON.stringify({m: 'the vault code is 4821'}));
    S.storage.set('sos.relayQueue', '[{"lat":12.97,"lng":77.59}]');
    S.storage.set('settings.theme', 'dark');
    await S.flushStorage();
    for (const k of ['profile.name', 'chat.history', 'sos.relayQueue']) {
      const raw = (await rawOf(`pulse:${k}`))!;
      expect(raw.startsWith(ENC)).toBe(true);
      expect(raw).not.toMatch(/Priya|vault|12\.97/);
    }
    expect(await rawOf('pulse:settings.theme')).toBe('dark');
    await relaunch();
    expect(S.storage.getString('profile.name')).toBe('Priya Sharma');
    expect(S.storage.getString('chat.history')).toContain('4821');
  });

  it('migrates old plain data on first launch, and nothing is lost', async () => {
    await AsyncStorage.multiSet([
      ['pulse:profile.name', 'Old Me'],
      ['pulse:chat.history', '{"byConversation":{"x":[{"text":"hi"}]}}'],
      ['pulse:settings.theme', 'light'],
      [
        'pulse.meta',
        JSON.stringify({active: 'main', accounts: [{id: 'main', name: 'Old Me', phone: '9990001111', createdAt: 1}]}),
      ],
    ]);
    await relaunch();
    expect(S.storage.getString('profile.name')).toBe('Old Me');
    expect(S.storage.getString('chat.history')).toContain('"hi"');
    expect(S.activeAccount().phone).toBe('9990001111');
    expect((await rawOf('pulse:profile.name'))!.startsWith(ENC)).toBe(true);
    expect((await rawOf('pulse:chat.history'))!.startsWith(ENC)).toBe(true);
    expect((await rawOf('pulse.meta'))!.startsWith(ENC)).toBe(true);
    expect(await rawOf('pulse:settings.theme')).toBe('light');
    expect(await keysLike('pulselost:')).toEqual([]);
    // Second launch reads the encrypted copies and sees the same thing.
    await relaunch();
    expect(S.storage.getString('profile.name')).toBe('Old Me');
    expect(S.activeAccount().phone).toBe('9990001111');
  });

  it('a Keystore that fails during migration leaves the plain value untouched, and it migrates next time', async () => {
    await AsyncStorage.setItem('pulse:profile.name', 'Old Me');
    fake.broken = true;
    await relaunch();
    expect(await rawOf('pulse:profile.name')).toBe('Old Me');
    expect(S.storage.getString('profile.name')).toBe('Old Me');
    fake.broken = false;
    await relaunch();
    expect((await rawOf('pulse:profile.name'))!.startsWith(ENC)).toBe(true);
    expect(S.storage.getString('profile.name')).toBe('Old Me');
  });

  it('never replaces a plain value with a copy that does not read back correctly', async () => {
    await AsyncStorage.setItem('pulse:profile.name', 'Old Me');
    const real = fake.decrypt;
    fake.decrypt = async () => 'garbled';
    try {
      await relaunch();
    } finally {
      fake.decrypt = real;
    }
    expect(await rawOf('pulse:profile.name')).toBe('Old Me');
  });

  it('a damaged value does not crash, is kept aside, and is not lost when new data is saved', async () => {
    S.storage.set('chat.history', 'precious history');
    await S.flushStorage();
    const good = (await rawOf('pulse:chat.history'))!;
    const damaged = damage(good);
    await AsyncStorage.setItem('pulse:chat.history', damaged);
    await relaunch();
    expect(S.storage.getString('chat.history')).toBeUndefined();
    expect(await rawOf('pulselost:pulse:chat.history')).toBe(damaged);
    // The app carries on and saves fresh data over it: the kept copy is still there.
    S.storage.set('chat.history', 'new history');
    await relaunch();
    expect(S.storage.getString('chat.history')).toBe('new history');
    expect(await rawOf('pulselost:pulse:chat.history')).toBe(damaged);
    // Launching again does not pile up more copies of the same thing.
    await relaunch();
    expect(await keysLike('pulselost:')).toHaveLength(1);
  });

  it('a lost key keeps the raw data, and a value comes back by itself if the key returns', async () => {
    S.storage.set('profile.name', 'Asha');
    S.storage.set('groups.list', '["g1"]');
    await S.flushStorage();
    const keyThen = fake.key;
    fake.key = crypto.randomBytes(32);
    await relaunch();
    expect(S.storage.getString('profile.name')).toBeUndefined();
    expect((await keysLike('pulselost:')).sort()).toEqual([
      'pulselost:pulse:groups.list',
      'pulselost:pulse:profile.name',
    ]);
    // The app saves a new name meanwhile; groups were not touched.
    S.storage.set('profile.name', 'Asha 2');
    await S.flushStorage();
    fake.key = keyThen;
    await relaunch();
    // The old key opens the old groups value again, and it is brought home.
    expect(S.storage.getString('groups.list')).toBe('["g1"]');
    // The new name was sealed with the other key: it is the one that cannot be read now, and it is kept.
    expect(S.storage.getString('profile.name')).toBe('Asha');
    expect(await rawOf('pulselost:pulse:groups.list')).toBeNull();
    expect((await keysLike('pulselost:pulse:profile.name')).length).toBeGreaterThanOrEqual(1);
  });

  it('an undecryptable account list is kept and does not stop the app starting', async () => {
    await S.createAccount();
    await S.flushStorage();
    const meta = (await rawOf('pulse.meta'))!;
    expect(meta.startsWith(ENC)).toBe(true);
    await AsyncStorage.setItem('pulse.meta', damage(meta));
    await relaunch();
    expect(S.getAccounts().active).toBe('main');
    expect(await rawOf('pulselost:pulse.meta')).toBe(damage(meta));
  });

  it('a photo that will not open reads as missing and is left on disk', async () => {
    await S.saveBlob('img.1', 'AAAA-photo');
    expect(await S.loadBlob('img.1')).toBe('AAAA-photo');
    const raw = (await rawOf('pulsemedia:img.1'))!;
    expect(raw.startsWith(ENC)).toBe(true);
    await AsyncStorage.setItem('pulsemedia:img.1', damage(raw));
    expect(await S.loadBlob('img.1')).toBeNull();
    expect(await rawOf('pulsemedia:img.1')).toBe(damage(raw));
  });

  it('deleting an account also deletes the copies kept for it', async () => {
    const id = await S.createAccount();
    await S.setActiveAccount(id);
    await relaunch();
    S.storage.set('profile.name', 'Second');
    await S.flushStorage();
    const raw = (await rawOf(`pulse:${id}:profile.name`))!;
    await AsyncStorage.setItem(`pulse:${id}:profile.name`, damage(raw));
    await relaunch();
    expect(await keysLike(`pulselost:pulse:${id}:`)).toHaveLength(1);
    await S.setActiveAccount('main');
    expect(await S.deleteAccount(id)).toBe(true);
    expect(await keysLike('pulselost:')).toEqual([]);
    expect(await keysLike(`pulse:${id}:`)).toEqual([]);
  });
});

describe('backup with encrypted storage', () => {
  beforeEach(async () => {
    fake.key = crypto.randomBytes(32);
    fake.broken = false;
    await AsyncStorage.clear();
    S._simulateRelaunch();
    await S.initStorage();
  });

  it('exports readable data, restores it encrypted, and secret chats stay out', async () => {
    S.storage.set('profile.name', 'Meera');
    S.storage.set('contacts.trusted', '[{"name":"Mum","phone":"1234567890"}]');
    S.storage.set('chat.secrets', '{"sc:1":"key"}');
    S.storage.set(
      'chat.history',
      JSON.stringify({byConversation: {a: [{text: 'hello'}], 'sc:1': [{text: 'hush'}]}, outbox: {}}),
    );
    await S.flushStorage();

    const text = B.sealBackup('correct horse battery');
    expect(text).not.toContain('Meera');
    const opened = B.openBackup(text, 'correct horse battery');
    expect(opened.ok).toBe(true);
    expect(B.openBackup(text, 'wrong passphrase!').ok).toBe(false);
    if (!opened.ok) {
      return;
    }
    expect(opened.data['profile.name']).toBe('Meera');
    expect(opened.data['chat.secrets']).toBeUndefined();
    expect(opened.data['chat.history']).not.toContain('hush');

    // A different, empty phone with its own Keystore key.
    await AsyncStorage.clear();
    S._simulateRelaunch();
    fake.key = crypto.randomBytes(32);
    await S.initStorage();
    await S.restoreStorage(opened.data);
    for (const k of ['profile.name', 'contacts.trusted', 'chat.history']) {
      expect((await rawOf(`pulse:${k}`))!.startsWith(ENC)).toBe(true);
    }
    await relaunch();
    expect(S.storage.getString('profile.name')).toBe('Meera');
    expect(S.storage.getString('contacts.trusted')).toContain('Mum');
    expect(S.storage.getString('chat.history')).toContain('hello');
    expect(await keysLike('pulselost:')).toEqual([]);
  });
});
