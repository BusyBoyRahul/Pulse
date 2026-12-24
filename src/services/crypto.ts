import nacl from 'tweetnacl';
import naclUtil from 'tweetnacl-util';

/**
 * End-to-end payload encryption for the mesh.
 *
 * `seal` implements an anonymous sealed box: the sender uses a throwaway
 * (ephemeral) keypair, so only the holder of the recipient's secret key can
 * open the message, and the sender leaves no identity in the ciphertext. This
 * is what lets relay phones carry an SOS without being able to read the
 * victim's location.
 *
 * Wire format of a sealed blob: base64(JSON({e, n, c})) where
 *   e = ephemeral public key, n = nonce, c = box ciphertext (all base64).
 *
 * The implementation is pure tweetnacl, so the server opens SOS payloads with
 * byte-for-byte the same code (see server/src/services/seal.ts).
 */

const {box, randomBytes} = nacl;
const {decodeBase64, encodeBase64, decodeUTF8, encodeUTF8} = naclUtil;

type SealedBlob = {e: string; n: string; c: string};

/** Encrypt `message` so only `recipientPublicKey` (base64) can read it. */
export function seal(message: string, recipientPublicKey: string): string {
  const ephemeral = box.keyPair();
  const nonce = randomBytes(box.nonceLength);
  const cipher = box(decodeUTF8(message), nonce, decodeBase64(recipientPublicKey), ephemeral.secretKey);
  const blob: SealedBlob = {
    e: encodeBase64(ephemeral.publicKey),
    n: encodeBase64(nonce),
    c: encodeBase64(cipher),
  };
  return encodeBase64(decodeUTF8(JSON.stringify(blob)));
}

/** Decrypt a sealed blob with the recipient's secret key (base64). */
export function open(sealed: string, recipientSecretKey: string): string | null {
  try {
    const blob = JSON.parse(encodeUTF8(decodeBase64(sealed))) as SealedBlob;
    const message = box.open(
      decodeBase64(blob.c),
      decodeBase64(blob.n),
      decodeBase64(blob.e),
      decodeBase64(recipientSecretKey),
    );
    return message ? encodeUTF8(message) : null;
  } catch {
    return null;
  }
}

/**
 * The key two people share (their Curve25519 agreement). Working it out is the slow part of a box (tens of
 * milliseconds in plain JavaScript), and it is the same every time for the same two keys, so it is kept in memory.
 */
const SHARED_MAX = 64;
const shared = new Map<string, Uint8Array>();
function sharedKey(publicKey: string, secretKey: string): Uint8Array {
  const id = `${publicKey}|${secretKey}`;
  const hit = shared.get(id);
  if (hit) {
    return hit;
  }
  const key = box.before(decodeBase64(publicKey), decodeBase64(secretKey));
  if (shared.size >= SHARED_MAX) {
    shared.delete(shared.keys().next().value as string); // forget the oldest
  }
  shared.set(id, key);
  return key;
}

/** Authenticated box for known-sender directed messages (e.g. 1:1 chat). */
export function boxTo(
  message: string,
  recipientPublicKey: string,
  senderSecretKey: string,
): {cipher: string; nonce: string} {
  const nonce = randomBytes(box.nonceLength);
  const cipher = box.after(decodeUTF8(message), nonce, sharedKey(recipientPublicKey, senderSecretKey));
  return {cipher: encodeBase64(cipher), nonce: encodeBase64(nonce)};
}

export function openBox(
  cipher: string,
  nonce: string,
  senderPublicKey: string,
  recipientSecretKey: string,
): string | null {
  const message = box.open.after(
    decodeBase64(cipher),
    decodeBase64(nonce),
    sharedKey(senderPublicKey, recipientSecretKey),
  );
  return message ? encodeUTF8(message) : null;
}

// Group encryption: a symmetric secretbox with one key shared by every member (delivered
// sealed in the group invite), so a group message is readable by members and opaque to others.

const {secretbox} = nacl;

/** Generate a fresh 32-byte group key (base64). */
export function generateGroupKey(): string {
  return encodeBase64(randomBytes(secretbox.keyLength));
}

export function sealGroup(message: string, groupKey: string): {cipher: string; nonce: string} {
  const nonce = randomBytes(secretbox.nonceLength);
  const cipher = secretbox(decodeUTF8(message), nonce, decodeBase64(groupKey));
  return {cipher: encodeBase64(cipher), nonce: encodeBase64(nonce)};
}

export function openGroup(cipher: string, nonce: string, groupKey: string): string | null {
  const message = secretbox.open(decodeBase64(cipher), decodeBase64(nonce), decodeBase64(groupKey));
  return message ? encodeUTF8(message) : null;
}
