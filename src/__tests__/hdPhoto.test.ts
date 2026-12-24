/** An HD photo goes out as a small preview; the sharp copy is sent only when the other phone asks for it. */
import {Bus, makePhone} from '@/testing/meshHarness';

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

describe('HD photos: preview first, sharp copy on request', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('the receiver gets the preview and a pending HD copy, then the sharp one after asking', async () => {
    const {A, C} = await setup();
    const preview = 'QUJD'.repeat(3000);
    const sharp = 'WFla'.repeat(20000); // 80k chars -> 7 pieces
    await A.chat.getState().sendImage(C.pub, 'direct', preview, undefined, {hd: true, hdData: sharp});
    await tick(200);

    const mine = A.chat.getState().byConversation[C.pub][0];
    expect(mine.image).toBe(sharp); // the sender sees the sharp one
    const got = C.chat.getState().byConversation[A.pub][0];
    expect(got.image).toBe(preview);
    expect(got.hd).toBe(true);
    expect(got.hdPending).toEqual({n: 7, size: sharp.length});

    C.chat.getState().requestHd(A.pub, 'direct', got.id);
    await tick(500);
    const after = C.chat.getState().byConversation[A.pub][0];
    expect(after.image).toBe(sharp);
    expect(after.hdPending).toBeUndefined();
    expect(after.hdProgress).toBeUndefined();
  });

  it('an HD photo without a separate preview arrives whole', async () => {
    const {A, C} = await setup();
    const photo = 'QUJD'.repeat(3000);
    await A.chat.getState().sendImage(C.pub, 'direct', photo, undefined, {hd: true});
    await tick(200);
    const got = C.chat.getState().byConversation[A.pub][0];
    expect(got.image).toBe(photo);
    expect(got.hdPending).toBeUndefined();
  });

  it('nothing is sent until it is asked for, and one request fills the photo only once', async () => {
    const {A, C} = await setup();
    await A.chat
      .getState()
      .sendImage(C.pub, 'direct', 'QUJD'.repeat(3000), undefined, {hd: true, hdData: 'WFla'.repeat(9000)});
    await tick(200);
    const id = C.chat.getState().byConversation[A.pub][0].id;
    expect(C.chat.getState().byConversation[A.pub][0].hdProgress).toBeUndefined();
    C.chat.getState().requestHd(A.pub, 'direct', id);
    C.chat.getState().requestHd(A.pub, 'direct', id); // a second tap does nothing
    await tick(500);
    expect(C.chat.getState().byConversation[A.pub][0].hdPending).toBeUndefined();
  });
});
