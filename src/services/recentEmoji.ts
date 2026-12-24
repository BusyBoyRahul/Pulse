import {getJSON, setJSON} from '@/services/storage';

const RECENT_KEY = 'emoji.recent';
const TONE_KEY = 'emoji.tone';

/** The most recently used emoji that are kept. */
export const MAX_RECENT_EMOJI = 32;

/** Recently used emoji, newest first. Anything stored that is not a list of text is ignored. */
export function getRecentEmoji(): string[] {
  const raw = getJSON<unknown>(RECENT_KEY, []);
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && item.length > 0) {
      seen.add(item);
    }
  }
  return [...seen].slice(0, MAX_RECENT_EMOJI);
}

/** This emoji was just used: it moves to the front (once), and only the newest 32 stay. */
export function rememberEmoji(e: string): void {
  if (!e) {
    return;
  }
  setJSON(RECENT_KEY, [e, ...getRecentEmoji().filter(x => x !== e)].slice(0, MAX_RECENT_EMOJI));
}

/** The skin tone chosen as the default (0 to 4, light to dark), or null for the plain yellow one. */
export function getSkinTone(): number | null {
  const raw = getJSON<unknown>(TONE_KEY, null);
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 4 ? raw : null;
}

export function setSkinTone(tone: number | null): void {
  setJSON(TONE_KEY, tone === null || !Number.isInteger(tone) || tone < 0 || tone > 4 ? null : tone);
}
