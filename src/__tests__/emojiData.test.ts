/** The built-in emoji: categories, search, skin tones, and the recently used list. */
const mockJson: Record<string, unknown> = {};

jest.mock('@/services/storage', () => ({
  getJSON: (k: string, d: unknown) => (k in mockJson ? mockJson[k] : d),
  setJSON: (k: string, v: unknown) => {
    mockJson[k] = JSON.parse(JSON.stringify(v));
  },
}));

import {EMOJI_CATEGORIES, SKIN_TONES, emojiName, hasSkinTone, searchEmoji, withSkinTone} from '@/services/emojiData';
import {MAX_RECENT_EMOJI, getRecentEmoji, getSkinTone, rememberEmoji, setSkinTone} from '@/services/recentEmoji';

const clear = () => Object.keys(mockJson).forEach(k => delete mockJson[k]);

describe('emoji categories', () => {
  it('has the nine categories in order, none empty', () => {
    expect(EMOJI_CATEGORIES.map(c => c.id)).toEqual([
      'smileys',
      'people',
      'animals',
      'food',
      'travel',
      'activities',
      'objects',
      'symbols',
      'flags',
    ]);
    for (const c of EMOJI_CATEGORIES) {
      expect(c.emojis.length).toBeGreaterThan(0);
      expect(c.icon).not.toBe('');
    }
  });

  it('never repeats an emoji, inside or across categories', () => {
    const all = EMOJI_CATEGORIES.flatMap(c => c.emojis);
    expect(new Set(all).size).toBe(all.length);
  });

  it('names every emoji', () => {
    for (const c of EMOJI_CATEGORIES) {
      for (const e of c.emojis) {
        expect(emojiName(e)).not.toBe('');
      }
    }
    expect(emojiName('👍')).toBe('thumbs up');
  });
});

describe('search', () => {
  it('finds hearts, word-start matches first', () => {
    const found = searchEmoji('heart');
    expect(found).toContain('❤️');
    const first = emojiName(found[0]).split(' ');
    expect(first.some(w => w.startsWith('heart'))).toBe(true);
    const lastNameMatch = found.findIndex(
      e =>
        !emojiName(e)
          .split(' ')
          .some(w => w.startsWith('heart')),
    );
    if (lastNameMatch >= 0) {
      for (const e of found.slice(0, lastNameMatch)) {
        expect(
          emojiName(e)
            .split(' ')
            .some(w => w.startsWith('heart')),
        ).toBe(true);
      }
    }
  });

  it('puts names that start with the query before names that contain it', () => {
    const found = searchEmoji('face');
    const starts = (e: string) => emojiName(e).startsWith('face');
    const firstOther = found.findIndex(e => !starts(e));
    expect(firstOther).toBeGreaterThan(0);
    expect(found.slice(firstOther).some(starts)).toBe(false);
  });

  it('ignores case and accents, needs every word, and has no duplicates', () => {
    expect(searchEmoji('HEART')).toEqual(searchEmoji('heart'));
    expect(searchEmoji('sao tome')).toContain('🇸🇹');
    const two = searchEmoji('red heart');
    expect(two).toContain('❤️');
    expect(two.length).toBeLessThan(searchEmoji('heart').length);
    const found = searchEmoji('a');
    expect(new Set(found).size).toBe(found.length);
  });

  it('returns nothing for an empty or unmatched query', () => {
    expect(searchEmoji('')).toEqual([]);
    expect(searchEmoji('   ')).toEqual([]);
    expect(searchEmoji('qzxwv')).toEqual([]);
  });
});

describe('skin tones', () => {
  it('puts the modifier on hands and people, not on faces', () => {
    expect(SKIN_TONES).toHaveLength(5);
    expect(withSkinTone('👍', 2)).toBe('👍' + SKIN_TONES[2]);
    expect(withSkinTone('😀', 2)).toBe('😀');
    expect(withSkinTone('👍', null)).toBe('👍');
    expect(withSkinTone('👍🏿', 0)).toBe('👍' + SKIN_TONES[0]);
    expect(withSkinTone('👍🏿', null)).toBe('👍');
  });

  it('handles variation selectors and couples', () => {
    expect(withSkinTone('☝️', 1)).toBe('☝' + SKIN_TONES[1]);
    const couple = withSkinTone('👩‍❤️‍💋‍👨', 3);
    expect(couple.split(SKIN_TONES[3])).toHaveLength(3);
  });

  it('says which emoji take a tone', () => {
    expect(hasSkinTone('👍')).toBe(true);
    expect(hasSkinTone('🧑')).toBe(true);
    expect(hasSkinTone('😀')).toBe(false);
    expect(hasSkinTone('🇮🇳')).toBe(false);
    expect(hasSkinTone('🏁')).toBe(false);
  });
});

describe('recently used', () => {
  beforeEach(clear);

  it('is empty at first', () => {
    expect(getRecentEmoji()).toEqual([]);
  });

  it('keeps the newest first, without repeats', () => {
    rememberEmoji('😀');
    rememberEmoji('👍');
    rememberEmoji('😀');
    expect(getRecentEmoji()).toEqual(['😀', '👍']);
  });

  it('keeps at most 32', () => {
    const all = EMOJI_CATEGORIES.flatMap(c => c.emojis).slice(0, 40);
    all.forEach(rememberEmoji);
    const got = getRecentEmoji();
    expect(got).toHaveLength(MAX_RECENT_EMOJI);
    expect(got[0]).toBe(all[39]);
    expect(got[31]).toBe(all[8]);
  });

  it('survives corrupted stored data', () => {
    mockJson['emoji.recent'] = 'nope';
    expect(getRecentEmoji()).toEqual([]);
    mockJson['emoji.recent'] = ['😀', 5, null, '😀', '', {a: 1}, '👍'];
    expect(getRecentEmoji()).toEqual(['😀', '👍']);
    rememberEmoji('🎉');
    expect(getRecentEmoji()).toEqual(['🎉', '😀', '👍']);
  });

  it('remembers the default skin tone and rejects bad values', () => {
    expect(getSkinTone()).toBeNull();
    setSkinTone(3);
    expect(getSkinTone()).toBe(3);
    setSkinTone(null);
    expect(getSkinTone()).toBeNull();
    mockJson['emoji.tone'] = 'dark';
    expect(getSkinTone()).toBeNull();
    mockJson['emoji.tone'] = 9;
    expect(getSkinTone()).toBeNull();
  });
});
