/**
 * Keys that must never be published. This file is committed EMPTY on purpose.
 *
 * - On this PC the real value is typed in locally and git is told to ignore that change
 *   (`git update-index --skip-worktree src/secrets.ts`), so it is never committed or pushed.
 * - On GitHub the real value is the Actions secret GIPHY_API_KEY, written into this file only while a build runs.
 */

/** GIPHY key for the online GIF / sticker search. Empty = the online search stays switched off. */
export const GIF_API_KEY = '';
