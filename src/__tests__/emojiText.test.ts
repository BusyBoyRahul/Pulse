import {deleteBefore, insertAt} from '@/services/emojiText';

describe('putting an emoji in the message', () => {
  it('goes where the cursor is, and moves the cursor after it', () => {
    expect(insertAt('hello world', 5, 5, '😀', 500)).toEqual({text: 'hello😀 world', cursor: 7});
  });

  it('replaces a selection', () => {
    expect(insertAt('hello world', 0, 5, '👋', 500)).toEqual({text: '👋 world', cursor: 2});
  });

  it('does not fit past the limit', () => {
    expect(insertAt('abc', 3, 3, '😀', 4)).toBeNull();
  });
});

describe('the delete button', () => {
  it('removes one letter', () => {
    expect(deleteBefore('hello', 5, 5)).toEqual({text: 'hell', cursor: 4});
  });

  it('removes a whole emoji, even one made of several characters', () => {
    expect(deleteBefore('hi 👍🏽', 'hi 👍🏽'.length, 'hi 👍🏽'.length).text).toBe('hi ');
    expect(deleteBefore('a❤️', 'a❤️'.length, 'a❤️'.length).text).toBe('a');
    expect(deleteBefore('x1️⃣', 'x1️⃣'.length, 'x1️⃣'.length).text).toBe('x');
  });

  it('removes a joined emoji (a family) as one', () => {
    const fam = '👨‍👩‍👧';
    expect(deleteBefore('go' + fam, ('go' + fam).length, ('go' + fam).length).text).toBe('go');
  });

  it('removes a whole flag, and only one flag when there are two', () => {
    const two = '🇮🇳🇺🇸';
    expect(deleteBefore(two, two.length, two.length).text).toBe('🇮🇳');
  });

  it('removes what is selected', () => {
    expect(deleteBefore('hello', 1, 3)).toEqual({text: 'hlo', cursor: 1});
  });

  it('works in the middle and keeps what follows', () => {
    expect(deleteBefore('a😀b', 3, 3)).toEqual({text: 'ab', cursor: 1});
  });

  it('does nothing at the start', () => {
    expect(deleteBefore('abc', 0, 0)).toEqual({text: 'abc', cursor: 0});
  });
});
