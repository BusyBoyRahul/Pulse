import {NativeModules} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {shouldEncrypt, seal, sealVerified, open, type Cipher} from '@/services/envelope';

/**
 * On-device key/value store.
 *
 * Backed by AsyncStorage (pure Java on Android — no NDK toolchain needed), but
 * exposes a SYNCHRONOUS API via an in-memory cache so the rest of the app can
 * read settings, contacts and the mesh keypair without awaiting. The cache is
 * hydrated once at startup by `initStorage()` (awaited in App.tsx); writes
 * update the cache immediately and persist in the background.
 *
 * Every value (except a few harmless interface flags, see envelope.ts) is
 * encrypted at rest with AES-256-GCM using a key that lives inside the Android
 * Keystore (see SecureStoreModule.kt) — the data folder alone is useless to
 * anyone who copies it. Old plain values are encrypted on first launch, and only
 * replaced once the encrypted copy has been read back and matches. A value that
 * cannot be decrypted is never overwritten without a copy being kept first.
 * Where the native module is unavailable (tests, other platforms) values are
 * stored as before.
 */
/**
 * ACCOUNTS. Every account on this phone has its own namespace, so identity keys,
 * chats, settings and media never mix. The first account ("main") keeps the
 * original 'pulse:' prefix, so nothing already saved has to move. Others use
 * 'pulse:<id>:'. Which account is active lives in one small meta record; only the
 * active account is loaded into memory. Switching = save, set active, restart.
 */
const BASE = 'pulse:';
const META_KEY = 'pulse.meta';
const MAIN = 'main';
const OTHER_ACCOUNT = /^pulse:a\d+:/;

export type AccountMeta = {
  id: string;
  name: string;
  /** Small profile picture (base64 JPEG) for the account switcher. */
  thumb?: string;
  createdAt: number;
  /** Phone number was verified by SMS code. */
  phoneVerified?: boolean;
  /** The verified number (digits only), so the same number cannot be added to a second account on this phone. */
  phone?: string;
};
type Meta = {
  active: string;
  accounts: AccountMeta[];
  /** The account that was active when "add account" was tapped, so it can be cancelled. */ prev?: string;
};

let meta: Meta = {active: MAIN, accounts: [{id: MAIN, name: '', createdAt: 0}]};
let PREFIX = BASE;
let BLOB = 'pulsemedia:';

const prefixFor = (id: string) => (id === MAIN ? BASE : `${BASE}${id}:`);
const blobFor = (id: string) => (id === MAIN ? 'pulsemedia:' : `pulsemedia:${id}:`);

function useMeta(m: Meta) {
  meta = m;
  PREFIX = prefixFor(m.active);
  BLOB = blobFor(m.active);
}

const cache = new Map<string, string>();

const Secure = NativeModules.SecureStore as Cipher | undefined;

/** The picture vault in the same native module: encrypted files that open straight into small cache files (see SecureStoreModule). */
type VaultNative = {
  vaultPut(name: string, b64: string): Promise<boolean>;
  vaultGet(name: string): Promise<string | null>;
  vaultOpen(name: string, ext: string): Promise<string | null>;
  vaultDelete(name: string): Promise<boolean>;
  vaultNames(): Promise<string[]>;
};
const Vault = (NativeModules.SecureStore as Partial<VaultNative> | undefined)?.vaultPut
  ? (NativeModules.SecureStore as VaultNative)
  : undefined;
/** A plain file name for a blob key (and its account): letters, digits, dot, dash, underscore. */
const vaultName = (key: string, prefix = BLOB) => (prefix + key).replace(/[^A-Za-z0-9._-]/g, '_');

// Meta saves run one after another (encrypting is async), always writing the newest meta.
let metaChain: Promise<void> = Promise.resolve();
function saveMeta(): Promise<void> {
  const job = async () => {
    try {
      const json = JSON.stringify(meta);
      await AsyncStorage.setItem(META_KEY, Secure ? await sealVerified(Secure, json) : json);
    } catch {
      /* disk full / keystore hiccup: the in-memory copy still works this session */
    }
  };
  metaChain = metaChain.then(job, job);
  return metaChain;
}

/** Where a value that could not be decrypted is kept (full key appended), so it is never lost. */
const LOST = 'pulselost:';

// Writes to one key are serialised so a slow encrypt can't land after a newer value.
const chains = new Map<string, Promise<void>>();
function enqueue(key: string, job: () => Promise<void>): void {
  const next = (chains.get(key) ?? Promise.resolve()).then(job, job);
  chains.set(key, next);
}

async function writeRaw(key: string, value: string): Promise<void> {
  try {
    if (Secure && shouldEncrypt(key)) {
      await AsyncStorage.setItem(PREFIX + key, await seal(Secure, value));
    } else {
      await AsyncStorage.setItem(PREFIX + key, value);
    }
  } catch {
    /* disk full / keystore hiccup — the in-memory copy still serves this session */
  }
}

let initPromise: Promise<void> | null = null;

/** Load persisted values into the sync cache. Safe to call more than once. */
export function initStorage(): Promise<void> {
  if (!initPromise) {
    initPromise = loadAll();
  }
  return initPromise;
}

/** Keep a copy of a value that could not be decrypted, before anything can overwrite it. */
async function keepLost(all: readonly string[], entries: [string, string][]): Promise<void> {
  const writes: [string, string][] = [];
  for (const [fullKey, raw] of entries) {
    const slots = all.filter(a => a === LOST + fullKey || a.startsWith(`${LOST}${fullKey}#`));
    const saved = slots.length ? await AsyncStorage.multiGet(slots) : [];
    if (!saved.some(([, v]) => v === raw)) {
      writes.push([slots.length ? `${LOST}${fullKey}#${Date.now()}` : LOST + fullKey, raw]);
    }
  }
  if (writes.length) {
    await AsyncStorage.multiSet(writes);
  }
}

async function loadAll(): Promise<void> {
  try {
    const all = await AsyncStorage.getAllKeys();
    const lost: [string, string][] = [];
    try {
      const raw = await AsyncStorage.getItem(META_KEY);
      if (raw) {
        const opened = await open(Secure, raw);
        if (opened.kind === 'failed') {
          lost.push([META_KEY, raw]);
        } else {
          const m = JSON.parse(opened.value) as Meta;
          if (m?.accounts?.length && m.accounts.some(a => a.id === m.active)) {
            useMeta(m);
            if (opened.kind === 'plain' && Secure) {
              void saveMeta();
            }
          }
        }
      }
    } catch {
      /* no / damaged meta: start as the main account */
    }
    const mine = (k: string) =>
      meta.active === MAIN ? k.startsWith(BASE) && !OTHER_ACCOUNT.test(k) : k.startsWith(PREFIX);
    const keys = all.filter(mine);
    // Copies kept by an earlier launch (read before this launch adds new ones).
    const kept = all.filter(k => k.startsWith(LOST) && mine(k.slice(LOST.length)));
    const entries = keys.length ? await AsyncStorage.multiGet(keys) : [];
    const upgrades: [string, string][] = [];
    await Promise.all(
      entries.map(async ([k, v]) => {
        if (v == null) {
          return;
        }
        const name = k.slice(PREFIX.length);
        const opened = await open(Secure, v);
        if (opened.kind === 'failed') {
          // Key lost / corrupted / tampered: leave it out of memory, but keep the raw text.
          lost.push([k, v]);
          return;
        }
        cache.set(name, opened.value);
        // A value saved by an older build in plaintext: encrypt it now.
        if (opened.kind === 'plain' && Secure && shouldEncrypt(name)) {
          upgrades.push([name, v]);
        }
      }),
    );
    for (const [name, v] of upgrades) {
      enqueue(name, async () => {
        // Skip if the value changed meanwhile; the new write already encrypted it.
        if (cache.get(name) !== v) {
          return;
        }
        try {
          await AsyncStorage.setItem(PREFIX + name, await sealVerified(Secure!, v));
        } catch {
          /* the plain copy stays and this is retried next launch */
        }
      });
    }
    await flushStorage();
    // A key that was unavailable once may be back: bring such a value home if nothing newer exists.
    for (const k of kept) {
      const raw = await AsyncStorage.getItem(k);
      const name = k.slice(LOST.length + PREFIX.length).replace(/#\d+$/, '');
      const opened = raw == null ? null : await open(Secure, raw);
      if (opened?.kind !== 'ok') {
        continue;
      }
      if (!cache.has(name)) {
        cache.set(name, opened.value);
        storage.set(name, opened.value);
        await AsyncStorage.removeItem(k);
      } else if (cache.get(name) === opened.value) {
        // The value reads fine again, so the kept copy is only a duplicate.
        await AsyncStorage.removeItem(k);
      }
    }
    await flushStorage();
    await keepLost(all, lost);
  } catch {
    // Fresh install / storage unavailable — start with an empty cache.
  }
}

/** Everything saved on this phone (for backups). */
export function snapshotStorage(): Record<string, string> {
  return Object.fromEntries(cache.entries());
}

/** Wait until every pending write has reached the disk. */
export async function flushStorage(): Promise<void> {
  await Promise.all([...chains.values()]);
}

/** Replace everything saved here with a backup's contents. */
export async function restoreStorage(data: Record<string, string>): Promise<void> {
  for (const key of [...cache.keys()]) {
    if (!(key in data)) {
      storage.delete(key);
    }
  }
  for (const [key, value] of Object.entries(data)) {
    storage.set(key, value);
  }
  await flushStorage();
}

export function getAccounts(): {active: string; accounts: AccountMeta[]} {
  return meta;
}

export function activeAccount(): AccountMeta {
  return meta.accounts.find(a => a.id === meta.active) ?? meta.accounts[0];
}

/** Update the active account's card in the switcher (name, picture, verified). */
export function updateActiveAccount(patch: Partial<Omit<AccountMeta, 'id' | 'createdAt'>>): void {
  meta = {
    ...meta,
    accounts: meta.accounts.map(a => (a.id === meta.active ? {...a, ...patch} : a)),
  };
  void saveMeta();
}

/** Create an empty account and make it the active one (call restart afterwards). */
export async function createAccount(): Promise<string> {
  const n = Math.max(1, ...meta.accounts.map(a => Number(a.id.replace(/\D/g, '')) || 1)) + 1;
  const id = `a${n}`;
  meta = {...meta, prev: meta.active, accounts: [...meta.accounts, {id, name: '', createdAt: Date.now()}]};
  await saveMeta();
  return id;
}

/** The account to go back to if adding the new one is cancelled (only set right after "add account"). */
export function addOrigin(): string | undefined {
  return meta.prev && meta.accounts.some(a => a.id === meta.prev) && meta.prev !== meta.active ? meta.prev : undefined;
}

export async function clearAddOrigin(): Promise<void> {
  meta = {...meta, prev: undefined};
  await saveMeta();
}

const digitsOf = (n: string): string => n.replace(/\D/g, '');

/** Is this number already the verified number of ANOTHER account on this phone? */
export function numberUsedByOtherAccount(phone: string): boolean {
  const d = digitsOf(phone);
  return d.length > 0 && meta.accounts.some(a => a.id !== meta.active && !!a.phone && digitsOf(a.phone) === d);
}

/** Make another account the active one. Takes effect after the app restarts. */
export async function setActiveAccount(id: string): Promise<boolean> {
  if (!meta.accounts.some(a => a.id === id)) {
    return false;
  }
  await flushStorage();
  meta = {...meta, active: id};
  await saveMeta();
  return true;
}

/** Erase an account that is NOT the active one: every key it ever saved. */
export async function deleteAccount(id: string): Promise<boolean> {
  if (id === meta.active || !meta.accounts.some(a => a.id === id) || meta.accounts.length < 2) {
    return false;
  }
  // Kept copies of undecryptable values go with the account they belonged to.
  const mineKey = (key: string) => {
    const k = key.startsWith(LOST) ? key.slice(LOST.length) : key;
    return id === MAIN
      ? (k.startsWith(BASE) && !OTHER_ACCOUNT.test(k)) || (k.startsWith('pulsemedia:') && !/^pulsemedia:a\d+:/.test(k))
      : k.startsWith(prefixFor(id)) || k.startsWith(blobFor(id));
  };
  try {
    const doomed = (await AsyncStorage.getAllKeys()).filter(mineKey);
    await AsyncStorage.multiRemove(doomed);
  } catch {
    /* best effort */
  }
  // Its pictures in the vault go too: the vault names start with the account's blob prefix.
  try {
    if (Vault) {
      const mine = vaultName('', blobFor(id));
      const other = /^pulsemedia_ad+_/;
      for (const name of await Vault.vaultNames()) {
        if (name.startsWith(mine) && (id !== MAIN || !other.test(name))) {
          await Vault.vaultDelete(name);
        }
      }
    }
  } catch {
    /* best effort */
  }
  meta = {...meta, accounts: meta.accounts.filter(a => a.id !== id)};
  await saveMeta();
  return true;
}

/** Tests only: forget everything in memory, as if the app had just been launched. */
export function _simulateRelaunch(): void {
  cache.clear();
  chains.clear();
  initPromise = null;
  useMeta({active: MAIN, accounts: [{id: MAIN, name: '', createdAt: 0}]});
}

export const storage = {
  getString(key: string): string | undefined {
    return cache.get(key);
  },
  getNumber(key: string): number | undefined {
    const v = cache.get(key);
    return v == null ? undefined : Number(v);
  },
  getBoolean(key: string): boolean | undefined {
    const v = cache.get(key);
    return v == null ? undefined : v === 'true';
  },
  set(key: string, value: string | number | boolean): void {
    const s = String(value);
    cache.set(key, s);
    enqueue(key, () => writeRaw(key, s));
  },
  delete(key: string): void {
    cache.delete(key);
    enqueue(key, () => AsyncStorage.removeItem(PREFIX + key).catch(() => {}));
  },
};

export const StorageKeys = {
  jwt: 'auth.jwt',
  userId: 'auth.userId',
  phone: 'auth.phone',
  profileName: 'profile.name',
  avatarUri: 'profile.avatar',
  avatarThumb: 'profile.avatarThumb',
  bio: 'profile.bio',
  onboarded: 'app.onboarded',
  welcomeDismissed: 'app.welcomeDismissed',
  pinSortHintSeen: 'app.pinSortHintSeen',
  /** What was searched for in the Chats search (the "chat." prefix keeps it encrypted at rest). */
  recentSearches: 'chat.recentSearches',
  phoneVerified: 'auth.phoneVerified',
  /** Fingerprint of the SIM that was in the phone when the number was verified. */
  simSig: 'auth.simSig',
  attestation: 'auth.attestation',
  trustedContacts: 'contacts.trusted',
  meshSecretKey: 'mesh.secretKey',
  meshPublicKey: 'mesh.publicKey',
  safetyNotes: 'notes.cache',
  responderMode: 'settings.responderMode',
} as const;

export function getJSON<T>(key: string, fallback: T): T {
  const raw = storage.getString(key);
  if (!raw) {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function setJSON(key: string, value: unknown): void {
  storage.set(key, JSON.stringify(value));
}

// Large encrypted blobs (chat photos, stickers, GIFs). Kept OUT of the sync cache so a few MB of pictures never sit in
// memory. On Android each is an encrypted file in the vault (see SecureStoreModule) and is opened straight into a small
// cache file for the screen (blobFile), so its bytes never pass through JavaScript just to be shown. Pictures saved by
// earlier versions sit in AsyncStorage; they are moved into the vault the first time they are used.

/** The picture as it was saved by earlier versions (in AsyncStorage), or null. */
async function loadLegacy(key: string): Promise<string | null> {
  const v = await AsyncStorage.getItem(BLOB + key);
  if (v == null) {
    return null;
  }
  // A photo that cannot be opened is left on disk untouched and simply shows as unavailable.
  const opened = await open(Secure, v);
  return opened.kind === 'failed' ? null : opened.value;
}

/** Move an old picture into the vault; the old copy is only removed once the new one is saved. */
async function moveToVault(key: string, data: string): Promise<boolean> {
  try {
    if (Vault && (await Vault.vaultPut(vaultName(key), data))) {
      await AsyncStorage.removeItem(BLOB + key);
      return true;
    }
  } catch {
    /* stays where it was */
  }
  return false;
}

export async function saveBlob(key: string, value: string): Promise<number> {
  try {
    if (Vault && (await Vault.vaultPut(vaultName(key), value))) {
      void AsyncStorage.removeItem(BLOB + key); // an older copy of the same picture
      return value.length;
    }
  } catch {
    /* fall back to the old way */
  }
  try {
    const stored = Secure ? await seal(Secure, value) : value;
    await AsyncStorage.setItem(BLOB + key, stored);
    return stored.length;
  } catch {
    return 0;
  }
}

/** The picture's bytes as base64 text. Only for what really needs the bytes (saving, forwarding): to show it use blobFile. */
export async function loadBlob(key: string): Promise<string | null> {
  try {
    if (Vault) {
      const v = await Vault.vaultGet(vaultName(key));
      if (v != null) {
        return v;
      }
    }
    const old = await loadLegacy(key);
    if (old != null) {
      void moveToVault(key, old);
    }
    return old;
  } catch {
    return null;
  }
}

/**
 * A picture ready for the screen: the file:// address of its decrypted copy in the cache folder, made natively without its
 * bytes passing through JavaScript. `ext` is the file type (jpg, png, webp, gif). null if there is no such picture, or this
 * phone cannot do it (then use loadBlob).
 */
export async function blobFile(key: string, ext: string): Promise<string | null> {
  if (!Vault) {
    return null;
  }
  try {
    const have = await Vault.vaultOpen(vaultName(key), ext);
    if (have) {
      return have;
    }
    const old = await loadLegacy(key);
    if (old == null || !(await moveToVault(key, old))) {
      return null;
    }
    return await Vault.vaultOpen(vaultName(key), ext);
  } catch {
    return null;
  }
}

/**
 * A picture's bytes as base64 text, given what a message holds in `image`: either the text itself, or (once a chat has been
 * opened) the short file:// address blobFile made. For saving, forwarding and the like. null if it cannot be read.
 */
export async function pictureBytes(image: string): Promise<string | null> {
  if (!image.startsWith('file://')) {
    return image;
  }
  if (!Vault) {
    return null;
  }
  const file = image.slice(image.lastIndexOf('/') + 1);
  try {
    return await Vault.vaultGet(file.slice(0, file.lastIndexOf('.')));
  } catch {
    return null;
  }
}

/** What an Image needs for a message's `image`: the file address as it is, or the base64 text as a data address. */
export const pictureUri = (image: string, mime = 'image/jpeg'): string =>
  image.startsWith('file://') ? image : `data:${mime};base64,${image}`;

export async function removeBlob(key: string): Promise<void> {
  try {
    await Vault?.vaultDelete(vaultName(key));
  } catch {
    /* already gone */
  }
  try {
    await AsyncStorage.removeItem(BLOB + key);
  } catch {
    /* already gone */
  }
}
