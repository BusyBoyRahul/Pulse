import {
  addRecent,
  canBrowse,
  createIndexWarmer,
  fold,
  globalSearch,
  highlight,
  removeRecent,
  searchTerms,
} from '@/services/globalSearch';
import type {SearchChat} from '@/services/globalSearch';
import type {ChatMessage} from '@/types';

let n = 0;
const msg = (conversationId: string, p: Partial<ChatMessage>): ChatMessage => ({
  id: `m${++n}`,
  conversationId,
  convKind: 'direct',
  type: 'text',
  from: 'x',
  fromName: 'X',
  timestamp: n * 1000,
  mine: false,
  ...p,
});

const chat = (id: string, title: string, p: Partial<SearchChat> = {}): SearchChat => ({
  id,
  kind: 'direct',
  title,
  secret: false,
  self: false,
  last: 0,
  ...p,
});

const maya = chat('maya', 'Maya Rao', {last: 5000});
const team = chat('team', 'Café Team', {kind: 'group', last: 9000});
const secret = chat('sc:1', 'Secret Sam', {secret: true, last: 100});

const data = () => ({
  maya: [
    msg('maya', {text: 'Lunch at the new café tomorrow?'}),
    msg('maya', {text: 'See https://example.com/menu for the menu', mine: true}),
    msg('maya', {type: 'image', image: 'AAAA'.repeat(1000), caption: 'Menu board'}),
    msg('maya', {type: 'image', image: 'BBBB'}),
    msg('maya', {
      type: 'file',
      file: {name: 'Budget 2026.pdf', size: 10, mime: 'application/pdf', kind: 'file', done: true},
    }),
    msg('maya', {
      type: 'file',
      file: {name: 'voice_001.m4a', size: 10, mime: 'audio/mp4', kind: 'voice', done: true},
    }),
    msg('maya', {
      type: 'file',
      file: {name: 'clip.mp4', size: 10, mime: 'video/mp4', kind: 'video', thumb: 'T', done: true},
      caption: 'Birthday clip',
    }),
    msg('maya', {type: 'poll', poll: {question: 'Where to eat?', options: ['Pizza', 'Sushi']}}),
    msg('maya', {type: 'contact', contact: {key: 'k', name: 'Priya Nair'}}),
    msg('maya', {text: 'Starred idea about lunch', starred: true}),
  ],
  team: [msg('team', {text: 'CAFE opens at nine', convKind: 'group', fromName: 'Dev'})],
  'sc:1': [msg('sc:1', {text: 'cafe secret words'})],
});

const run = (query: string, filter: Parameters<typeof globalSearch>[0]['filter'] = 'all', extra = {}) =>
  globalSearch({query, filter, chats: [maya, team, secret], byConversation: data(), ...extra});

describe('folding and words', () => {
  it('ignores capitals and accents', () => {
    expect(fold('CAFÉ Ünï')).toBe('cafe uni');
    expect(searchTerms('  Café   CAFE  menu ')).toEqual(['cafe', 'menu']);
  });

  it('keeps at most six words', () => {
    expect(searchTerms('a b c d e f g h')).toHaveLength(6);
  });
});

describe('searching every chat', () => {
  it('finds chat names and messages whatever the accents or capitals', () => {
    const r = run('CAFE');
    expect(r.chats.map(c => c.id)).toEqual(['team']);
    expect(r.messages.map(h => h.chat.id).sort()).toEqual(['maya', 'team']);
  });

  it('needs every word, in any order', () => {
    expect(run('menu tomorrow').messages).toHaveLength(0);
    expect(run('tomorrow lunch').messages).toHaveLength(1);
    expect(run('lunch cafe').messages.map(h => h.msg.text)).toEqual(['Lunch at the new café tomorrow?']);
  });

  it('puts files, photos and videos in their own lists, newest first', () => {
    const r = run('birthday');
    expect(r.photos.map(h => h.msg.file?.name)).toEqual(['clip.mp4']); // a video sits with the photos
    const f = run('budget');
    expect(f.files.map(h => h.msg.file?.name)).toEqual(['Budget 2026.pdf']);
    const p = run('menu');
    expect(p.photos.map(h => h.msg.caption)).toEqual(['Menu board']);
    expect(p.messages.map(h => h.msg.text)).toEqual(['See https://example.com/menu for the menu']);
  });

  it('finds poll questions, options and shared contacts', () => {
    expect(run('sushi').messages.map(h => h.msg.type)).toEqual(['poll']);
    expect(run('where eat').messages).toHaveLength(1);
    expect(run('priya').messages.map(h => h.msg.type)).toEqual(['contact']);
  });

  it('never lists what was said in a secret chat, only its name', () => {
    const r = run('secret');
    expect(r.chats.map(c => c.id)).toEqual(['sc:1']);
    expect(r.messages.map(h => h.chat.id)).not.toContain('sc:1');
    expect(run('words').messages).toHaveLength(0);
  });

  it('cannot find words hidden behind a spoiler', () => {
    const list = {maya: [msg('maya', {text: 'the code is ||swordfish||'})]};
    const r = globalSearch({query: 'swordfish', filter: 'all', chats: [maya], byConversation: list});
    expect(r.messages).toHaveLength(0);
    const ok = globalSearch({query: 'code', filter: 'all', chats: [maya], byConversation: list});
    expect(ok.messages[0].snippet).toBe('the code is ••••');
  });

  it('skips disappeared and view-once messages, but keeps starred ones that outlived their timer', () => {
    const list = {
      maya: [
        msg('maya', {text: 'gone soon', expiresAt: 500}),
        msg('maya', {text: 'gone soon but starred', expiresAt: 500, starred: true}),
        msg('maya', {type: 'image', caption: 'gone soon once', viewOnce: true}),
      ],
    };
    const r = globalSearch({query: 'gone', filter: 'all', chats: [maya], byConversation: list, now: 1000});
    expect(r.messages.map(h => h.msg.text)).toEqual(['gone soon but starred']);
    expect(r.photos).toHaveLength(0);
  });

  it('does not read photo data or huge fields', () => {
    const huge = 'a'.repeat(5000) + ' needle';
    const list = {maya: [msg('maya', {text: huge}), msg('maya', {type: 'image', image: 'needle'})]};
    const r = globalSearch({query: 'needle', filter: 'all', chats: [maya], byConversation: list});
    expect(r.messages).toHaveLength(0);
    expect(r.photos).toHaveLength(0);
  });
});

describe('filters', () => {
  it('Chats lists only chat names', () => {
    const r = run('cafe', 'chats');
    expect(r.chats).toHaveLength(1);
    expect(r.messages).toHaveLength(0);
  });

  it('Messages includes captions but not bare files', () => {
    const r = run('menu', 'messages');
    expect(r.messages.map(h => h.msg.type).sort()).toEqual(['image', 'text']);
    expect(run('budget', 'messages').messages).toHaveLength(0);
  });

  it('Links finds messages with a web address and matches inside it', () => {
    expect(run('', 'links').messages.map(h => h.msg.text)).toEqual(['See https://example.com/menu for the menu']);
    expect(run('example', 'links').messages).toHaveLength(1);
    expect(run('lunch', 'links').messages).toHaveLength(0);
  });

  it('Starred finds starred messages', () => {
    expect(run('', 'starred').messages.map(h => h.msg.text)).toEqual(['Starred idea about lunch']);
    expect(run('lunch', 'starred').messages).toHaveLength(1);
  });

  it('From me / From others', () => {
    expect(run('menu', 'all', {from: 'me'}).messages.map(h => h.msg.mine)).toEqual([true]);
    expect(run('menu', 'all', {from: 'others'}).messages).toHaveLength(0);
    expect(run('cafe', 'all', {from: 'me'}).chats).toHaveLength(0); // a chat name has no sender
  });

  it('files, photos, links and starred can be listed with nothing typed; the rest cannot', () => {
    expect(canBrowse('files') && canBrowse('photos') && canBrowse('links') && canBrowse('starred')).toBe(true);
    expect(canBrowse('all') || canBrowse('chats') || canBrowse('messages')).toBe(false);
    expect(run('', 'files').files.map(h => h.msg.file?.kind)).toEqual(['voice', 'file']);
    expect(run('', 'photos').photos).toHaveLength(3); // photo with caption, photo without, video
    const nothing = run('   ', 'all');
    expect(nothing.chats.length + nothing.messages.length + nothing.files.length + nothing.photos.length).toBe(0);
  });
});

describe('limits and snippets', () => {
  it('cuts each list at the limit, keeps the newest, and says there is more', () => {
    const many = Array.from({length: 250}, (_, i) => msg('maya', {text: `hello ${i}`}));
    const r = globalSearch({query: 'hello', filter: 'all', chats: [maya], byConversation: {maya: many}, limit: 100});
    expect(r.messages).toHaveLength(100);
    expect(r.more.messages).toBe(true);
    expect(r.messages[0].msg.text).toBe('hello 249');
    const all = globalSearch({query: 'hello', filter: 'all', chats: [maya], byConversation: {maya: many}, limit: 300});
    expect(all.messages).toHaveLength(250);
    expect(all.more.messages).toBe(false);
  });

  it('merges chats newest first', () => {
    const a = [msg('maya', {text: 'ping 1'}), msg('maya', {text: 'ping 3'})];
    const b = [msg('team', {text: 'ping 2'})];
    b[0].timestamp = a[0].timestamp + 1;
    const r = globalSearch({query: 'ping', filter: 'all', chats: [maya, team], byConversation: {maya: a, team: b}});
    expect(r.messages.map(h => h.msg.text)).toEqual(['ping 3', 'ping 2', 'ping 1']);
  });

  it('shows a short piece around the match, on one line', () => {
    const long = `${'word '.repeat(40)}treasure ${'more '.repeat(40)}`;
    const r = globalSearch({
      query: 'treasure',
      filter: 'all',
      chats: [maya],
      byConversation: {maya: [msg('maya', {text: long})]},
    });
    const s = r.messages[0].snippet;
    expect(s.length).toBeLessThan(130);
    expect(s).toContain('treasure');
    expect(s.startsWith('…') && s.endsWith('…')).toBe(true);
    expect(s).not.toContain('\n');
  });

  it('uses the file name for a file result and the caption when the caption matched', () => {
    expect(run('budget').files[0].snippet).toBe('Budget 2026.pdf');
    expect(run('board').photos[0].snippet).toBe('Menu board');
  });

  it('stays quick on 50 chats of 2000 messages', () => {
    const chats: SearchChat[] = [];
    const by: Record<string, ChatMessage[]> = {};
    for (let c = 0; c < 50; c++) {
      chats.push(chat(`c${c}`, `Chat ${c}`));
      by[`c${c}`] = Array.from({length: 2000}, (_, i) =>
        msg(`c${c}`, {text: `message number ${i} about topic ${i % 97} in room ${c}`}),
      );
    }
    const first = Date.now();
    const r = globalSearch({query: 'topic 42 room 7', filter: 'all', chats, byConversation: by});
    const cold = Date.now() - first;
    const t = Date.now();
    for (let i = 0; i < 5; i++) {
      globalSearch({query: 'topic 42 room 7', filter: 'all', chats, byConversation: by});
    }
    const warm = (Date.now() - t) / 5;
    expect(r.messages.length).toBeGreaterThan(0);
    expect(cold).toBeLessThan(5000);
    expect(warm).toBeLessThan(500);
  });
});

describe('highlighting', () => {
  it('marks every matched word, ignoring capitals and accents', () => {
    expect(highlight('Lunch at the new café', ['cafe', 'lunch'])).toEqual([
      {text: 'Lunch', hit: true},
      {text: ' at the new ', hit: false},
      {text: 'café', hit: true},
    ]);
  });

  it('joins overlapping matches and leaves text alone when nothing matches', () => {
    expect(highlight('banana', ['ban', 'nan'])).toEqual([
      {text: 'banan', hit: true},
      {text: 'a', hit: false},
    ]);
    expect(highlight('hello', ['xyz'])).toEqual([{text: 'hello', hit: false}]);
    expect(highlight('hello', [])).toEqual([{text: 'hello', hit: false}]);
  });
});

describe('warming the index', () => {
  it('reads everything a little at a time and then says it is done', () => {
    const w = createIndexWarmer([maya, team, secret], data());
    let steps = 0;
    while (!w.step(3)) {
      steps++;
      expect(steps).toBeLessThan(50);
    }
    expect(steps).toBeGreaterThan(1);
  });
});

describe('recent searches', () => {
  it('puts the newest first, drops repeats and keeps ten', () => {
    let l: string[] = [];
    l = addRecent(l, ' cafe  menu ');
    l = addRecent(l, 'budget');
    l = addRecent(l, 'Café Menu');
    expect(l).toEqual(['Café Menu', 'budget']);
    for (let i = 0; i < 15; i++) {
      l = addRecent(l, `q${i}`);
    }
    expect(l).toHaveLength(10);
    expect(l[0]).toBe('q14');
  });

  it('ignores empty searches and removes one entry', () => {
    expect(addRecent(['a'], '   ')).toEqual(['a']);
    expect(removeRecent(['a', 'b'], 'a')).toEqual(['b']);
  });
});
