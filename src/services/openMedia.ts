import {ToastAndroid} from 'react-native';
import {mediaFiles} from '@/services/mediaFiles';
import type {MediaVisual} from '@/services/sharedMedia';

/** Tap on a photo or video in a media strip: photos open in the viewer, videos in another app. */
export function openVisualMedia(it: MediaVisual, showPhoto: (image: string) => void) {
  if (it.kind === 'photo') {
    showPhoto(it.image);
  } else if (it.msg.file?.path) {
    void mediaFiles
      .open(it.msg.file.path, it.msg.file.mime)
      .then(err => err && ToastAndroid.show('Can’t open this video', ToastAndroid.SHORT));
  }
}
