import nacl from 'tweetnacl';
import naclUtil from 'tweetnacl-util';
import {seal, open, boxTo, openBox} from '../crypto';
import {sealSosPayload, openSosPayload} from '@/sos/sosPacket';

// The dev server sealing keypair (mirrors config.serverPublicKey +
// SERVER_SEAL_SECRET). Regenerated for production.
const SERVER_PUB = 'bIlyAH2kjGQQd/sFW5IcATCEkWvuz37jU5nGqqiIFHc=';
const SERVER_SEC = 'DyhLGtTvcjxr12WwiVBEytxWWCeheMpVYyHXDajELQc=';

describe('crypto — anonymous sealed box', () => {
  it('round-trips a message the intended recipient can read', () => {
    const msg = 'lat=40.7128,lng=-74.0060';
    const sealed = seal(msg, SERVER_PUB);
    expect(sealed).not.toContain(msg); // opaque on the wire
    expect(open(sealed, SERVER_SEC)).toBe(msg);
  });

  it('a relay with the WRONG key cannot open it', () => {
    const attacker = nacl.box.keyPair();
    const sealed = seal('secret location', SERVER_PUB);
    expect(open(sealed, naclUtil.encodeBase64(attacker.secretKey))).toBeNull();
  });

  it('rejects a tampered ciphertext', () => {
    const sealed = seal('help me', SERVER_PUB);
    const raw = JSON.parse(naclUtil.encodeUTF8(naclUtil.decodeBase64(sealed)));
    raw.c = naclUtil.encodeBase64(naclUtil.decodeBase64(raw.c).reverse());
    const tampered = naclUtil.encodeBase64(naclUtil.decodeUTF8(JSON.stringify(raw)));
    expect(open(tampered, SERVER_SEC)).toBeNull();
  });

  it('produces different ciphertext each time (fresh ephemeral key + nonce)', () => {
    const a = seal('same', SERVER_PUB);
    const b = seal('same', SERVER_PUB);
    expect(a).not.toBe(b);
    expect(open(a, SERVER_SEC)).toBe('same');
    expect(open(b, SERVER_SEC)).toBe('same');
  });
});

describe('crypto — SOS payload sealing (app -> server)', () => {
  it('seals a real SOS payload that only the server can open', () => {
    const sealed = sealSosPayload({lat: 51.5074, lng: -0.1278, accuracy: 12, name: '+15550001111'});
    expect(sealed).not.toContain('51.5074');

    const opened = openSosPayload(sealed, SERVER_SEC);
    expect(opened).not.toBeNull();
    expect(opened!.lat).toBeCloseTo(51.5074);
    expect(opened!.lng).toBeCloseTo(-0.1278);
    expect(opened!.name).toBe('+15550001111');
  });
});

describe('crypto — authenticated directed box', () => {
  it('round-trips between a known sender and recipient', () => {
    const sender = nacl.box.keyPair();
    const recipient = nacl.box.keyPair();
    const {cipher, nonce} = boxTo(
      'meet at the north exit',
      naclUtil.encodeBase64(recipient.publicKey),
      naclUtil.encodeBase64(sender.secretKey),
    );
    const plain = openBox(
      cipher,
      nonce,
      naclUtil.encodeBase64(sender.publicKey),
      naclUtil.encodeBase64(recipient.secretKey),
    );
    expect(plain).toBe('meet at the north exit');
  });
});

describe('crypto — the shared key is kept', () => {
  it('many messages between the same two people all open, in both directions, and agree with plain tweetnacl', () => {
    const a = nacl.box.keyPair();
    const b = nacl.box.keyPair();
    const aPub = naclUtil.encodeBase64(a.publicKey);
    const bPub = naclUtil.encodeBase64(b.publicKey);
    const aSec = naclUtil.encodeBase64(a.secretKey);
    const bSec = naclUtil.encodeBase64(b.secretKey);
    for (let i = 0; i < 5; i++) {
      const out = boxTo(`hello ${i}`, bPub, aSec);
      expect(openBox(out.cipher, out.nonce, aPub, bSec)).toBe(`hello ${i}`);
      const back = boxTo(`reply ${i}`, aPub, bSec);
      expect(openBox(back.cipher, back.nonce, bPub, aSec)).toBe(`reply ${i}`);
    }
    // Something sealed by plain tweetnacl opens with ours, and the other way round.
    const nonce = nacl.randomBytes(nacl.box.nonceLength);
    const plain = nacl.box(naclUtil.decodeUTF8('from the library'), nonce, b.publicKey, a.secretKey);
    expect(openBox(naclUtil.encodeBase64(plain), naclUtil.encodeBase64(nonce), aPub, bSec)).toBe('from the library');
    const ours = boxTo('from us', bPub, aSec);
    const opened = nacl.box.open(
      naclUtil.decodeBase64(ours.cipher),
      naclUtil.decodeBase64(ours.nonce),
      a.publicKey,
      b.secretKey,
    );
    expect(naclUtil.encodeUTF8(opened as Uint8Array)).toBe('from us');
  });

  it('a different key still cannot open it (the kept key is per pair)', () => {
    const a = nacl.box.keyPair();
    const b = nacl.box.keyPair();
    const eve = nacl.box.keyPair();
    const out = boxTo('private', naclUtil.encodeBase64(b.publicKey), naclUtil.encodeBase64(a.secretKey));
    expect(
      openBox(out.cipher, out.nonce, naclUtil.encodeBase64(a.publicKey), naclUtil.encodeBase64(eve.secretKey)),
    ).toBeNull();
  });
});
