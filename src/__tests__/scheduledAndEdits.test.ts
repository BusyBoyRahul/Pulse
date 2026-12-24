/** Scheduled messages go out when due, and an edited message keeps its older versions. */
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

describe('edit history', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('keeps every older text on both phones', async () => {
    const {A, C} = await setup();
    await A.chat.getState().sendText(C.pub, 'direct', 'first');
    await tick(100);
    const id = A.chat.getState().byConversation[C.pub][0].id;
    expect(A.chat.getState().editMessage(C.pub, 'direct', id, 'second')).toBe(true);
    await tick(100);
    expect(A.chat.getState().editMessage(C.pub, 'direct', id, 'third')).toBe(true);
    await tick(100);
    for (const m of [A.chat.getState().byConversation[C.pub][0], C.chat.getState().byConversation[A.pub][0]]) {
      expect(m.text).toBe('third');
      expect(m.edits?.map((e: {text: string}) => e.text)).toEqual(['first', 'second']);
      expect(m.editedAt).toBeGreaterThan(0);
    }
  });
});
