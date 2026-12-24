import {themedStyles} from '@/theme/themed';
import React, {useEffect, useState} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {colors, spacing} from '@/theme/theme';
import {timeOn, validTime, whenLabel} from '@/services/schedule';
import {Button} from './Button';
import {Chip} from './Chip';
import {Icon} from './Icon';
import {Pressy} from './Pressy';
import {Sheet} from './Sheet';
import {Txt} from './Text';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** The time to start from (a message's old time when it is being moved). */
  initial?: number;
  confirmLabel?: string;
  onPick: (at: number) => void;
};

const DAYS = 14;

function Stepper({value, onUp, onDown, label}: {value: string; onUp: () => void; onDown: () => void; label: string}) {
  return (
    <View style={styles.stepper}>
      <Pressy onPress={onUp} accessibilityRole="button" accessibilityLabel={`${label} up`} style={styles.round}>
        <Icon name="chevronUp" size={20} color={colors.text} />
      </Pressy>
      <Txt variant="title" style={styles.value}>
        {value}
      </Txt>
      <Pressy onPress={onDown} accessibilityRole="button" accessibilityLabel={`${label} down`} style={styles.round}>
        <Icon name="chevronDown" size={20} color={colors.text} />
      </Pressy>
    </View>
  );
}

/** Pick a day and a time for a message to go out. The time starts one hour from now. */
export function SchedulePicker({visible, onClose, initial, confirmLabel = 'Schedule', onPick}: Props) {
  const [day, setDay] = useState(0);
  const [hour, setHour] = useState(9); // 1..12
  const [minute, setMinute] = useState(0);
  const [pm, setPm] = useState(false);

  useEffect(() => {
    if (!visible) {
      return;
    }
    const base = new Date(initial && initial > Date.now() ? initial : Date.now() + 3600_000);
    base.setMinutes(Math.ceil(base.getMinutes() / 5) * 5, 0, 0);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    setDay(
      Math.max(0, Math.min(DAYS - 1, Math.round((new Date(base).setHours(0, 0, 0, 0) - today.getTime()) / 86400000))),
    );
    const h = base.getHours();
    setPm(h >= 12);
    setHour(h % 12 === 0 ? 12 : h % 12);
    setMinute(base.getMinutes());
  }, [visible, initial]);

  const h24 = (hour % 12) + (pm ? 12 : 0);
  const at = timeOn(day, h24, minute);
  const ok = validTime(at);
  const dayLabel = (i: number) =>
    i === 0
      ? 'Today'
      : i === 1
        ? 'Tomorrow'
        : new Date(timeOn(i, 12, 0)).toLocaleDateString([], {weekday: 'short', day: 'numeric'});

  return (
    <Sheet visible={visible} onClose={onClose} title="Send later">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
        {Array.from({length: DAYS}, (_, i) => (
          <Chip key={i} label={dayLabel(i)} on={day === i} onPress={() => setDay(i)} />
        ))}
      </ScrollView>
      <View style={styles.clock}>
        <Stepper
          label="Hour"
          value={String(hour)}
          onUp={() => setHour(h => (h % 12) + 1)}
          onDown={() => setHour(h => (h === 1 ? 12 : h - 1))}
        />
        <Txt variant="title">:</Txt>
        <Stepper
          label="Minute"
          value={String(minute).padStart(2, '0')}
          onUp={() => setMinute(m => (m + 5) % 60)}
          onDown={() => setMinute(m => (m + 55) % 60)}
        />
        <View style={styles.ampm}>
          <Chip label="AM" on={!pm} onPress={() => setPm(false)} />
          <Chip label="PM" on={pm} onPress={() => setPm(true)} />
        </View>
      </View>
      <Txt variant="caption" tone={ok ? 'secondary' : 'danger'} center style={styles.note}>
        {ok ? whenLabel(at) : 'Pick a time that is still ahead'}
      </Txt>
      <Button label={confirmLabel} disabled={!ok} onPress={() => onPick(at)} />
    </Sheet>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    days: {gap: spacing.sm, paddingBottom: spacing.md},
    clock: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.md,
      paddingVertical: spacing.md,
    },
    stepper: {alignItems: 'center', gap: spacing.xs},
    value: {minWidth: 48, textAlign: 'center'},
    round: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    ampm: {gap: spacing.sm, marginLeft: spacing.sm},
    note: {marginBottom: spacing.md},
  }),
);

export default SchedulePicker;
