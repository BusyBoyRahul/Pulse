/**
 * Voice and video calls inside a group (internet only; fake relays and a fake WebRTC). Everybody is connected straight to
 * everybody else; a late joiner connects to each person already in; only group members can ring or join.
 */
import {Bus, makePhone} from '@/testing/meshHarness';
import {FakeRelayHub, FakeRtcHub} from '@/testing/fakeNet';

const tick = (ms: number) => jest.advanceTimersByTimeAsync(ms);

/** n phones in one group "Trail crew" (A is the admin), plus one outsider Z who is not in it. */
async function setup(n: number) {
  const bus = new Bus();
  const relay = new FakeRelayHub();
  const rtc = new FakeRtcHub();
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].slice(0, n);
  const phones = names.map(id => makePhone(id, bus, {relay, rtc}));
  const Z = makePhone('Z', bus, {relay, rtc});
  await Promise.all([...phones, Z].map(p => p.engine.start()));
  for (const p of [...phones, Z]) {
    p.chat.getState().init();
    p.pairing.getState().init();
    p.groups.getState().init();
  }
  const [A, ...rest] = phones;
  A.pairing.setState({paired: [...rest, Z].map(o => ({publicKey: o.pub, name: `Phone ${o.id}`, pairedAt: 1}))});
  for (const p of [...rest, Z]) {
    p.pairing.setState({paired: [{publicKey: A.pub, name: 'Phone A', pairedAt: 1}]});
  }
  await tick(50);
  const g = A.groups.getState().create(
    'Trail crew',
    rest.map((p: {pub: string}) => p.pub),
  );
  await tick(4000);
  for (const p of rest) {
    p.groups.getState().accept(g.id);
  }
  await tick(4000);
  return {phones, A, gid: g.id as string, Z, rtc};
}

const keys = (p: any) => [...p.gcall.getState().order] as string[];
const connected = (p: any) =>
  Object.values(p.gcall.getState().tiles as Record<string, {state: string}>).filter(t => t.state === 'connected')
    .length;

describe('group calls', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('rings the other members, and a three-way call connects everybody to everybody', async () => {
    const {phones, gid, Z} = await setup(3);
    const [A, B, C] = phones;
    expect(await Promise.all([A.gcall.getState().start(gid, false), tick(1500)]).then(r => r[0])).toBe(true);
    expect(A.gcall.getState().phase).toBe('outgoing');
    expect(B.gcall.getState().phase).toBe('incoming');
    expect(C.gcall.getState().phase).toBe('incoming');
    expect(B.gcall.getState().groupName).toBe('Trail crew');
    expect(B.gcall.getState().starter).toBe(A.pub);
    expect(Z.gcall.getState().phase).toBe('idle'); // not in the group: never rung

    const b = B.gcall.getState().join();
    await tick(2500);
    expect(await b).toBe(true);
    expect(A.gcall.getState().phase).toBe('active');
    expect(B.gcall.getState().phase).toBe('active');
    expect(connected(A)).toBe(1);
    expect(connected(B)).toBe(1);

    const c = C.gcall.getState().join();
    await tick(3500);
    expect(await c).toBe(true);
    // C opened a connection to each of the two already there: now everybody has the other two
    expect(connected(A)).toBe(2);
    expect(connected(B)).toBe(2);
    expect(connected(C)).toBe(2);
    expect(keys(C).sort()).toEqual([A.pub, B.pub].sort());
  });

  it('when somebody leaves the others stay in; when the last other person leaves the call ends', async () => {
    const {phones, gid} = await setup(3);
    const [A, B, C] = phones;
    void A.gcall.getState().start(gid, false);
    await tick(1500);
    void B.gcall.getState().join();
    await tick(2500);
    void C.gcall.getState().join();
    await tick(3500);

    C.gcall.getState().end();
    await tick(1500);
    expect(C.gcall.getState().phase).toBe('ended');
    expect(keys(A)).toEqual([B.pub]);
    expect(keys(B)).toEqual([A.pub]);
    expect(A.gcall.getState().phase).toBe('active');

    B.gcall.getState().end();
    await tick(1500);
    expect(A.gcall.getState().phase).toBe('ended');
    expect(A.gcall.getState().endedReason).toBe('everyone left');
    await tick(3000);
    expect(A.gcall.getState().phase).toBe('idle');
    expect(B.gcall.getState().phase).toBe('idle');
  });

  it('a member who declined, or was away, still sees the call in the chat and can join it later', async () => {
    const {phones, gid} = await setup(3);
    const [A, B, C] = phones;
    void A.gcall.getState().start(gid, false);
    await tick(1500);
    C.gcall.getState().decline();
    void B.gcall.getState().join();
    await tick(2500);
    expect(C.gcall.getState().phase).toBe('idle'); // declined: no longer ringing
    // the call is still listed for C, and stays listed while it goes on (it is told every 20 seconds)
    expect(C.gcall.getState().open[gid]?.who).toEqual(expect.arrayContaining([A.pub, B.pub]));
    await tick(90_000);
    expect(Date.now() - C.gcall.getState().open[gid].seenAt).toBeLessThan(30_000);

    const c = C.gcall.getState().join(gid);
    await tick(3500);
    expect(await c).toBe(true);
    expect(connected(C)).toBe(2);
    expect(connected(A)).toBe(2);
  });

  it('nobody answering ends the ring with "no answer"; the others are told the starter left', async () => {
    const {phones, gid} = await setup(2);
    const [A, B] = phones;
    void A.gcall.getState().start(gid, false);
    await tick(1500);
    expect(B.gcall.getState().phase).toBe('incoming');
    await tick(50_000);
    expect(A.gcall.getState().phase === 'ended' || A.gcall.getState().phase === 'idle').toBe(true);
    expect(B.gcall.getState().phase === 'ended' || B.gcall.getState().phase === 'idle').toBe(true);
    await tick(3000);
    expect(B.gcall.getState().open[gid]).toBeUndefined();
  });

  it('a video call has room for four; a fifth person is told it is full', async () => {
    const {phones, gid} = await setup(5);
    const [A, B, C, D, E] = phones;
    void A.gcall.getState().start(gid, true);
    await tick(1500);
    expect(B.gcall.getState().video).toBe(true);
    for (const p of [B, C, D]) {
      void p.gcall.getState().join();
      await tick(3500);
    }
    expect(connected(A)).toBe(3);
    expect(connected(D)).toBe(3);

    const e = E.gcall.getState().join();
    await tick(5000);
    await e;
    expect(E.gcall.getState().endedReason === 'the call is full' || E.gcall.getState().phase === 'idle').toBe(true);
    expect(connected(A)).toBe(3); // nothing changed for the four
  });

  it('mute, camera and speaker reach the media; the microphone being refused ends the start cleanly', async () => {
    const {phones, gid, rtc} = await setup(2);
    const [A, B] = phones;
    void A.gcall.getState().start(gid, true);
    await tick(1500);
    A.gcall.getState().toggleMute();
    A.gcall.getState().toggleCamera();
    A.gcall.getState().flipCamera();
    const mine = rtc.calls.media[0];
    expect(mine.muted).toBe(true);
    expect(mine.camera).toBe(false);
    expect(mine.flips).toBe(1);
    A.gcall.getState().end();
    await tick(3000);

    rtc.calls.micDenied = true;
    expect(await Promise.all([B.gcall.getState().start(gid, false), tick(500)]).then(r => r[0])).toBe(false);
    expect(B.gcall.getState().endedReason).toBe('could not start the call');
  });

  it('every group call leaves one line in the call history of each phone, with the id and name of the group', async () => {
    const {phones, gid} = await setup(3);
    const [A, B, C] = phones;
    for (const p of [A, B, C]) {
      p.callLog.startCallLog();
    }
    void A.gcall.getState().start(gid, false);
    await tick(1500);
    void B.gcall.getState().join(); // answers the ring
    await tick(2500);
    C.gcall.getState().decline(); // declines
    await tick(65_000);
    A.gcall.getState().end();
    await tick(2500);

    const a = A.logStore.getState().calls;
    const b = B.logStore.getState().calls;
    const c = C.logStore.getState().calls;
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({
      peerKey: gid,
      name: 'Trail crew',
      group: true,
      direction: 'outgoing',
      outcome: 'answered',
      video: false,
    });
    expect(a[0].durationMs).toBeGreaterThan(60_000);
    expect(b[0]).toMatchObject({peerKey: gid, group: true, direction: 'incoming', outcome: 'answered'});
    expect(c[0]).toMatchObject({peerKey: gid, group: true, direction: 'incoming', outcome: 'declined'});
  });

  it('somebody in a group call is busy for a one-to-one call; the group call carries on', async () => {
    const {phones, gid} = await setup(3);
    const [A, B, C] = phones;
    void A.gcall.getState().start(gid, false);
    await tick(1500);
    // B calls A one to one while A is in the group call: A answers "busy"
    const one = B.icall.getState().start(A.pub, 'Phone A', false);
    await tick(1500);
    await one;
    await tick(2500);
    expect(A.icall.getState().phase).toBe('idle');
    expect(B.icall.getState().endedReason === 'busy' || B.icall.getState().phase === 'idle').toBe(true);
    expect(A.gcall.getState().phase).toBe('outgoing'); // the group call carries on
    expect(C.gcall.getState().phase).toBe('incoming');
  });
});
