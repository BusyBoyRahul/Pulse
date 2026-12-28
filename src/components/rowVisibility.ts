import {create} from 'zustand';

/**
 * Which chat rows are on screen right now. A GIF or sticker only plays while its row is in view: every animated picture in
 * the part of the list that is loaded keeps decoding frames otherwise, and a chat with a few dozen of them starved the phone.
 * `null` means no list is reporting (the picture is shown somewhere else): everything counts as visible.
 */
const useVisible = create<{ids: Record<string, true> | null}>(() => ({ids: null}));

export const setVisibleRows = (ids: string[]): void => {
  const map: Record<string, true> = {};
  ids.forEach(id => (map[id] = true));
  useVisible.setState({ids: map});
};

export const clearVisibleRows = (): void => useVisible.setState({ids: null});

/** Is this row on screen? Redraws only when the answer for this row changes. */
export const useRowVisible = (id: string): boolean => useVisible(s => s.ids === null || !!s.ids[id]);
