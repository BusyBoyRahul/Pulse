/** Waiting messages go out when they are due, stay if the chat can't be reached, and respect the limits. */
const mockSend = jest.fn();
const mockCan = jest.fn(() => true);
let mockSaved: unknown = [];

jest.mock('@/store/chatStore', () => ({
  canSendTo: (...a: unknown[]) => (mockCan as (...x: unknown[]) => boolean)(...a),
  useChatStore: {getState: () => ({sendText: mockSend})},
}));
jest.mock('@/services/storage', () => ({
  getJSON: (_k: string, fallback: unknown) => mockSaved ?? fallback,
  setJSON: (_k: string, v: unknown) => {
    mockSaved = v;
  },
}));

import {MAX_SCHEDULED, scheduledFor, useScheduleStore} from '@/store/scheduleStore';

const HOUR = 3600_000;
const base = {conversationId: 'peer', kind: 'direct' as const, text: 'hello later'};

describe('scheduled messages', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 5, 10, 12, 0, 0));
    mockSend.mockClear();
    mockCan.mockReturnValue(true);
    mockSaved = [];
    useScheduleStore.setState({items: [], hydrated: false});
  });
  afterEach(() => jest.useRealTimers());

  it('refuses empty text and times that are not ahead', () => {
    const s = useScheduleStore.getState();
    expect(s.add({...base, text: '   ', at: Date.now() + HOUR})).toBeNull();
    expect(s.add({...base, at: Date.now() - HOUR})).toBeNull();
    expect(s.add({...base, at: Date.now() + HOUR})).not.toBeNull();
  });

  it('keeps them soonest first and per chat', () => {
    const s = useScheduleStore.getState();
    s.add({...base, at: Date.now() + 3 * HOUR});
    s.add({...base, conversationId: 'other', at: Date.now() + HOUR});
    s.add({...base, at: Date.now() + 2 * HOUR});
    const mine = scheduledFor(useScheduleStore.getState().items, 'peer');
    expect(mine.map(x => x.at)).toEqual([Date.now() + 2 * HOUR, Date.now() + 3 * HOUR]);
  });

  it('sends what is due, once, and keeps the rest', () => {
    const s = useScheduleStore.getState();
    s.add({...base, text: 'soon', at: Date.now() + HOUR});
    s.add({...base, text: 'later', at: Date.now() + 5 * HOUR});
    s.init();
    jest.advanceTimersByTime(HOUR + 20_000);
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledWith('peer', 'direct', 'soon', undefined);
    jest.advanceTimersByTime(60_000);
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(useScheduleStore.getState().items.map(x => x.text)).toEqual(['later']);
  });

  it('a message that came due while the app was closed goes out when it opens', () => {
    const at = Date.now() - 2 * HOUR;
    mockSaved = [{id: 'x1', ...base, text: 'overdue', at}];
    useScheduleStore.getState().init();
    expect(mockSend).toHaveBeenCalledWith('peer', 'direct', 'overdue', undefined);
    expect(useScheduleStore.getState().items).toHaveLength(0);
  });

  it('a chat that cannot be reached keeps the message, marked as stuck, instead of losing it', () => {
    mockCan.mockReturnValue(false);
    const s = useScheduleStore.getState();
    s.add({...base, at: Date.now() + 1000 * 61});
    jest.setSystemTime(Date.now() + 2 * HOUR);
    s.runDue();
    expect(mockSend).not.toHaveBeenCalled();
    expect(useScheduleStore.getState().items[0].stuck).toBe(true);
    mockCan.mockReturnValue(true);
    s.sendNow(useScheduleStore.getState().items[0].id);
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(useScheduleStore.getState().items).toHaveLength(0);
  });

  it('can be moved and deleted, and has a limit', () => {
    const s = useScheduleStore.getState();
    const a = s.add({...base, at: Date.now() + HOUR});
    expect(s.retime(a!.id, Date.now() - HOUR)).toBe(false);
    expect(s.retime(a!.id, Date.now() + 4 * HOUR)).toBe(true);
    expect(useScheduleStore.getState().items[0].at).toBe(Date.now() + 4 * HOUR);
    s.remove(a!.id);
    expect(useScheduleStore.getState().items).toHaveLength(0);
    for (let i = 0; i < MAX_SCHEDULED; i++) {
      expect(s.add({...base, at: Date.now() + HOUR + i})).not.toBeNull();
    }
    expect(s.add({...base, at: Date.now() + HOUR})).toBeNull();
  });
});
