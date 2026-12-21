import {createNavigationContainerRef} from '@react-navigation/native';
import type {RootStackParamList} from './types';

/**
 * Lets code OUTSIDE a screen (notification taps, call handling) move the user
 * around — e.g. tapping a message notification opens that chat.
 */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();
