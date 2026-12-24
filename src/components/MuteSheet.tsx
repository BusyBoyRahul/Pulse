import {themedStyles} from '@/theme/themed';
import React from 'react';
import {Pressable, StyleSheet} from 'react-native';
import {spacing} from '@/theme/theme';
import {MUTE_FOREVER} from '@/store/prefsStore';
import {Sheet} from './Sheet';
import {Txt} from './Text';

const HOUR = 3600_000;
const MUTE_CHOICES: {label: string; ms: number | typeof MUTE_FOREVER}[] = [
  {label: 'For 1 hour', ms: HOUR},
  {label: 'For 8 hours', ms: 8 * HOUR},
  {label: 'For 1 week', ms: 7 * 24 * HOUR},
  {label: 'Until I turn it back on', ms: MUTE_FOREVER},
];

type Props = {
  visible: boolean;
  onClose: () => void;
  onPick: (ms: number | typeof MUTE_FOREVER) => void;
  note?: string;
};

/** Choose how long to mute a chat or group. */
export function MuteSheet({visible, onClose, onPick, note}: Props) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Mute notifications">
      {MUTE_CHOICES.map(c => (
        <Pressable key={c.label} style={styles.choice} onPress={() => onPick(c.ms)}>
          <Txt variant="body">{c.label}</Txt>
        </Pressable>
      ))}
      {note ? (
        <Txt variant="caption" tone="muted" style={{marginTop: spacing.sm}}>
          {note}
        </Txt>
      ) : null}
    </Sheet>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    choice: {paddingVertical: spacing.md},
  }),
);

export default MuteSheet;
