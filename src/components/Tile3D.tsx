import {themedStyles} from '@/theme/themed';
import React from 'react';
import {StyleSheet, View} from 'react-native';
import {Icon, IconName} from './Icon';

/** Every icon gets a solid colour tile with a white symbol; the colour follows what the icon is about. */
export const BLUE = '#2F8BFF';
const TILE: Partial<Record<IconName, string>> = {
  user: BLUE,
  userPlus: BLUE,
  edit: BLUE,
  at: BLUE,
  globe: BLUE,
  plus: BLUE,
  verified: BLUE,
  check: BLUE,
  checkAll: BLUE,
  chatPlus: BLUE,
  info: '#0EA5E9',
  copy: '#0EA5E9',
  database: '#0EA5E9',
  qr: '#5B6CFF',
  bluetooth: '#5B6CFF',
  moon: '#5B6CFF',
  key: '#8B5CF6',
  swap: '#8B5CF6',
  status: '#8B5CF6',
  eye: '#8B5CF6',
  eyeOff: '#8B5CF6',
  lock: '#22C55E',
  phone: '#22C55E',
  battery: '#22C55E',
  fingerprint: '#22C55E',
  image: '#FF9F1C',
  wallpaper: '#FF9F1C',
  clock: '#FF9F1C',
  pin: '#FF9F1C',
  star: '#F5A524',
  note: '#F5A524',
  archive: '#8B5CF6',
  bell: '#F0457E',
  speaker: '#F0457E',
  palette: '#EC4899',
  tag: '#EC4899',
  camera: '#F0457E',
  users: '#14B8A6',
  radar: '#14B8A6',
  shield: '#14B8A6',
  video: '#14B8A6',
  chat: '#14B8A6',
  sos: '#EF4444',
  ban: '#EF4444',
  trash: '#EF4444',
  userX: '#EF4444',
  mic: '#EF4444',
};
export const tileColor = (icon?: IconName): string => (icon && TILE[icon]) || BLUE;

type Props = {
  /** The one flat colour of the tile. */
  color: string;
  size?: number;
  children?: React.ReactNode;
};

/** A single flat colour round tile. */
export function Tile3D({color, size = 38, children}: Props) {
  return (
    <View style={[styles.base, {width: size, height: size, borderRadius: size / 2, backgroundColor: color}]}>
      {children}
    </View>
  );
}

/** A coloured tile with a white symbol inside, the colour chosen from the symbol. */
export function IconTile({
  icon,
  size = 38,
  color,
  strokeWidth = 2.1,
}: {
  icon: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  const g = Math.round(size * 0.53);
  return (
    <Tile3D color={color ?? tileColor(icon)} size={size}>
      <Icon name={icon} size={g} color="#FFFFFF" strokeWidth={strokeWidth} />
    </Tile3D>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    base: {alignItems: 'center', justifyContent: 'center'},
  }),
);

export default Tile3D;
