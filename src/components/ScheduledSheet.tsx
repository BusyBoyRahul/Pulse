import {themedStyles} from '@/theme/themed';
import React from 'react';
import {StyleSheet, View} from 'react-native';
import {colors, spacing} from '@/theme/theme';
import {whenLabel} from '@/services/schedule';
import type {Scheduled} from '@/store/scheduleStore';
import {IconButton} from './IconButton';
import {Reveal} from './Reveal';
import {Sheet} from './Sheet';
import {Txt} from './Text';

type Props = {
  visible: boolean;
  onClose: () => void;
  items: Scheduled[];
  onSendNow: (id: string) => void;
  onMove: (id: string) => void;
  onDelete: (id: string) => void;
};

/** The messages of this chat that are waiting to go out: send one now, move it to another time, or delete it. */
export function ScheduledSheet({visible, onClose, items, onSendNow, onMove, onDelete}: Props) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Scheduled messages">
      {items.length === 0 ? (
        <Txt variant="body" tone="muted" center style={styles.empty}>
          Nothing is waiting
        </Txt>
      ) : (
        items.map((x, i) => (
          <Reveal key={x.id} index={i}>
            <View style={styles.item}>
              <View style={styles.text}>
                <Txt variant="caption" tone={x.stuck ? 'danger' : 'accent'}>
                  {x.stuck ? 'Could not send · ' : ''}
                  {whenLabel(x.at)}
                </Txt>
                <Txt variant="body" numberOfLines={3}>
                  {x.text}
                </Txt>
              </View>
              <View style={styles.actions}>
                <IconButton icon="send" label="Send now" size="sm" onPress={() => onSendNow(x.id)} />
                <IconButton icon="clock" label="Change time" size="sm" onPress={() => onMove(x.id)} />
                <IconButton icon="trash" label="Delete" size="sm" tone="danger" onPress={() => onDelete(x.id)} />
              </View>
            </View>
          </Reveal>
        ))
      )}
    </Sheet>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    empty: {paddingVertical: spacing.lg},
    item: {
      gap: spacing.sm,
      paddingVertical: spacing.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    text: {gap: 2},
    actions: {flexDirection: 'row', gap: spacing.sm},
  }),
);

export default ScheduledSheet;
