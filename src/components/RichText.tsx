import {themedStyles} from '@/theme/themed';
import React, {useMemo, useState} from 'react';
import {StyleProp, StyleSheet, Text, TextStyle} from 'react-native';
import {clipSpans, parseRichText} from '@/services/richText';
import {splitMentions} from '@/services/mentions';
import {typography} from '@/theme/theme';

type Props = {
  text: string;
  /** Base text style (colour, size). */
  style?: StyleProp<TextStyle>;
  /** Colour of the text — also used for the blocks that hide a spoiler. */
  color: string;
  /** A long text is cut short, ending in a bold "Read more" that opens the rest. */
  clip?: boolean;
};

/**
 * Message text with *bold*, _italic_, ~strikethrough~, `monospace` and ||spoiler||.
 * A spoiler is a solid block until the reader taps it.
 */
export function RichText({text, style, color, clip}: Props) {
  const all = useMemo(() => parseRichText(text), [text]);
  const short = useMemo(() => (clip ? clipSpans(all) : null), [all, clip]);
  const [shown, setShown] = useState<Record<number, boolean>>({});
  const [opened, setOpened] = useState(false);
  const cut = !!short?.clipped && !opened;
  const spans = cut && short ? short.spans : all;

  return (
    <Text style={[typography.body, {color}, style]}>
      {spans.map((s, i) => {
        const hidden = s.spoiler && !shown[i];
        return (
          <Text
            key={i}
            onPress={s.spoiler ? () => setShown(prev => ({...prev, [i]: !prev[i]})) : undefined}
            style={[
              s.bold && styles.bold,
              s.italic && styles.italic,
              s.strike && styles.strike,
              s.mono && styles.mono,
              s.spoiler && (hidden ? {backgroundColor: color, color: 'transparent'} : styles.revealed),
            ]}
          >
            {splitMentions(s.text).map((p, j) =>
              p.mention ? (
                <Text key={j} style={styles.mention}>
                  {p.text}
                </Text>
              ) : (
                p.text
              ),
            )}
          </Text>
        );
      })}
      {cut ? (
        <Text onPress={() => setOpened(true)} accessibilityRole="button" accessibilityLabel="Read more">
          {'… '}
          <Text style={styles.more}>Read more</Text>
        </Text>
      ) : null}
    </Text>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    bold: {fontWeight: '800'},
    more: {fontWeight: '800'},
    italic: {fontStyle: 'italic'},
    strike: {textDecorationLine: 'line-through'},
    mono: {fontFamily: 'monospace', backgroundColor: 'rgba(128,128,128,0.22)'},
    revealed: {backgroundColor: 'rgba(128,128,128,0.22)'},
    // "@Rahul" in a group message: bold, so it stands out from the sentence
    mention: {fontWeight: '800', textDecorationLine: 'underline'},
  }),
);

export default RichText;
