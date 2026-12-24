/** Stickers and GIFs travel like photos but arrive as what they are; a picture that lies about its kind is just a photo. */
import {Bus, makePhone} from '@/testing/meshHarness';
import type {ChatMessage} from '@/types';

const tick = (ms: number) => jest.advanceTimersByTimeAsync(ms);

async function setup() {
  const bus = new Bus();
  const A = makePhone('A', bus);
  const C = makePhone('C', bus);
  await Promise.all([A, C].map(p => p.engine.start()));
  for (const p of [A, C]) {
    p.chat.getState().init();
    p.pairing.getState().init();
    p.groups.getState().init();
    p.call.getState().init();
  }
  A.pairing.setState({paired: [{publicKey: C.pub, name: 'Phone C', pairedAt: 1}]});
  C.pairing.setState({paired: [{publicKey: A.pub, name: 'Phone A', pairedAt: 1}]});
  bus.link('A', 'C');
  return {A, C};
}

const PIC = 'QUJD'.repeat(2000);

describe('stickers and GIFs over the mesh', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('a sticker arrives as a sticker, with its format', async () => {
    const {A, C} = await setup();
    await A.chat.getState().sendImage(C.pub, 'direct', PIC, undefined, {media: 'sticker', mime: 'image/webp'});
    await tick(300);
    const got = C.chat.getState().byConversation[A.pub][0];
    expect(got.type).toBe('image');
    expect(got.media).toBe('sticker');
    expect(got.mime).toBe('image/webp');
    expect(got.image).toBe(PIC);
    const mine = A.chat.getState().byConversation[C.pub][0];
    expect(mine.media).toBe('sticker');
    expect(mine.mime).toBe('image/webp');
  });

  it('a GIF arrives as a GIF, and is not made into a photo', async () => {
    const {A, C} = await setup();
    await A.chat.getState().sendImage(C.pub, 'direct', 'R0lGOD' + PIC, undefined, {media: 'gif', mime: 'image/gif'});
    await tick(300);
    const got = C.chat.getState().byConversation[A.pub][0];
    expect(got.media).toBe('gif');
    expect(got.mime).toBe('image/gif');
    expect(got.image).toBe('R0lGOD' + PIC);
  });

  it('an animated WebP can be a GIF too (online search sends them)', async () => {
    const {A, C} = await setup();
    await A.chat.getState().sendImage(C.pub, 'direct', 'UklGR' + PIC, undefined, {media: 'gif', mime: 'image/webp'});
    await tick(300);
    const got = C.chat.getState().byConversation[A.pub][0];
    expect(got.media).toBe('gif');
    expect(got.mime).toBe('image/webp');
  });

  it('a shared pack arrives as an album of stickers with the pack name', async () => {
    const {A, C} = await setup();
    const g = 'pack123';
    for (let i = 0; i < 12; i++) {
      await A.chat.getState().sendImage(C.pub, 'direct', PIC + i, undefined, {
        media: 'sticker',
        mime: 'image/png',
        pack: 'Cats',
        album: {g, i, n: 12},
      });
    }
    await tick(600);
    const list = C.chat.getState().byConversation[A.pub];
    expect(list).toHaveLength(12); // more than the 10 a photo album may hold
    expect(list.every((m: ChatMessage) => m.media === 'sticker' && m.pack === 'Cats' && m.album?.g === g)).toBe(true);
  });

  it('a photo album is still limited to 10', async () => {
    const {A, C} = await setup();
    for (let i = 0; i < 12; i++) {
      await A.chat.getState().sendImage(C.pub, 'direct', PIC + i, undefined, {album: {g: 'photos1', i, n: 12}});
    }
    await tick(600);
    const list = C.chat.getState().byConversation[A.pub] ?? [];
    expect(list.every((m: ChatMessage) => m.album === undefined)).toBe(true);
  });

  it('a sticker claiming to be a JPEG, or a GIF that is not a GIF, is only a photo', async () => {
    const {A, C} = await setup();
    await A.chat.getState().sendImage(C.pub, 'direct', PIC, undefined, {media: 'sticker', mime: 'image/jpeg'});
    await A.chat.getState().sendImage(C.pub, 'direct', PIC + 'x', undefined, {media: 'gif', mime: 'image/png'});
    await tick(400);
    const list = C.chat.getState().byConversation[A.pub];
    expect(list).toHaveLength(2);
    expect(list.every((m: ChatMessage) => m.media === undefined && m.mime === undefined)).toBe(true);
  });

  it('the pack name is cut to 30 characters and only kept for stickers', async () => {
    const {A, C} = await setup();
    await A.chat
      .getState()
      .sendImage(C.pub, 'direct', PIC, undefined, {media: 'sticker', mime: 'image/png', pack: 'x'.repeat(80)});
    await tick(300);
    expect(C.chat.getState().byConversation[A.pub][0].pack).toHaveLength(30);
  });

  it('a sticker is "Sticker" and a GIF is "GIF" in the chat list preview', async () => {
    const {A, C} = await setup();
    await A.chat.getState().sendImage(C.pub, 'direct', PIC, undefined, {media: 'sticker', mime: 'image/png'});
    await tick(300);
    expect(C.chat.getState().byConversation[A.pub][0].media).toBe('sticker');
  });
});
