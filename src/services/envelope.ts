/**
 * The at-rest envelope: every stored value is either plain text (saved by an old
 * build) or `enc1:` + base64(iv || ciphertext || tag) from an authenticated cipher
 * (AES-256-GCM with a key that lives in the Android Keystore, a fresh random IV
 * for every write). Reading accepts both, so nothing saved earlier is ever lost.
 *
 * This file knows nothing about React Native: the cipher is passed in, which is
 * what lets the tests run it with a stand-in cipher.
 */
export const ENC = 'enc1:';

export type Cipher = {
  encrypt(plain: string): Promise<string>;
  decrypt(blob: string): Promise<string>;
};

export type Opened = {kind: 'plain'; value: string} | {kind: 'ok'; value: string} | {kind: 'failed'};

/** Tiny interface flags with nothing personal in them stay plain, which keeps start-up quick. */
const PLAIN_KEYS = new Set(['settings.theme', 'perm.galleryAsked', 'app.welcomeDismissed', 'app.pinSortHintSeen']);

/** Everything else is encrypted, so a key added later is protected without anyone remembering to list it. */
export const shouldEncrypt = (key: string): boolean => !PLAIN_KEYS.has(key);

export const isEnvelope = (stored: string): boolean => stored.startsWith(ENC);

/** Encrypt `plain` into an envelope. */
export async function seal(cipher: Cipher, plain: string): Promise<string> {
  return ENC + (await cipher.encrypt(plain));
}

/**
 * Encrypt, then decrypt the result and compare. Used when an old plain value is
 * being replaced, so the plain copy is only given up once the new one is proven.
 * Throws if anything is off.
 */
export async function sealVerified(cipher: Cipher, plain: string): Promise<string> {
  const stored = await seal(cipher, plain);
  const back = await cipher.decrypt(stored.slice(ENC.length));
  if (back !== plain) {
    throw new Error('read-back mismatch');
  }
  return stored;
}

/**
 * Read a stored value. Never throws. A damaged or tampered envelope, or one the
 * key no longer opens, is reported as `failed` so the caller can keep the raw text.
 * One retry covers a Keystore that is briefly not ready right after boot.
 */
export async function open(cipher: Cipher | undefined, stored: string): Promise<Opened> {
  if (!isEnvelope(stored)) {
    return {kind: 'plain', value: stored};
  }
  if (!cipher) {
    return {kind: 'failed'};
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return {kind: 'ok', value: await cipher.decrypt(stored.slice(ENC.length))};
    } catch {
      /* try once more, then give up */
    }
  }
  return {kind: 'failed'};
}
