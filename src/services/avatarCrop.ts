import {create} from 'zustand';

/** The part of a picture inside the square frame, as fractions of the whole picture. */
export type CropBox = {x: number; y: number; w: number; h: number};

type Job = {b64: string; resolve: (box: CropBox | null) => void};

/** The picture waiting to be framed (shown by <AvatarCropHost/>). */
export const useCrop = create<{job: Job | null}>(() => ({job: null}));

/**
 * Ask the person to fit a picture into the square used for profile and group pictures: they drag and pinch, and the answer
 * is the part they chose, or null if they backed out.
 */
export function askProfileCrop(b64: string): Promise<CropBox | null> {
  return new Promise(resolve => {
    useCrop.getState().job?.resolve(null);
    useCrop.setState({job: {b64, resolve}});
  });
}
