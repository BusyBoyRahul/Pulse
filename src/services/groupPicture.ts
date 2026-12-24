import {alertDialog} from '@/components/Dialog';
import {pickProfilePhoto, takeProfilePhoto} from '@/services/imagePicker';

/** The "Group picture" dialog: choose or take a photo (`thumb` is null when it is too detailed), or remove the current one. */
export function chooseGroupPicture({
  hasPicture,
  onPick,
  onRemove,
}: {
  hasPicture: boolean;
  onPick: (thumb: string | null) => void;
  onRemove: () => void;
}) {
  alertDialog('Group picture', undefined, [
    {text: 'Choose a photo', onPress: () => void pickProfilePhoto().then(p => p && onPick(p.thumb))},
    {text: 'Take a photo', onPress: () => void takeProfilePhoto().then(p => p && onPick(p.thumb))},
    ...(hasPicture ? [{text: 'Remove picture', style: 'destructive' as const, onPress: onRemove}] : []),
    {text: 'Cancel', style: 'cancel' as const},
  ]);
}
