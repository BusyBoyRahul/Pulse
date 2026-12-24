import {launchImageLibrary, launchCamera, ImageLibraryOptions} from 'react-native-image-picker';
import {markExternal} from '@/services/appLifecycle';
import {askProfileCrop} from '@/services/avatarCrop';
import {mediaFiles} from '@/services/mediaFiles';
import {STATUS_PHOTO_MAX} from '@/store/statusStore';

/**
 * Profile-picture picking. Uses the OS photo picker (no storage permission on modern Android). The photo is picked at a size
 * that can be framed well, the person fits it into the square (see AvatarCropper), and only then is it shrunk so it stays
 * small enough to ride the presence broadcast (peers see your photo) yet still crisp at avatar sizes.
 */
const opts: ImageLibraryOptions = {
  mediaType: 'photo',
  quality: 0.9,
  maxWidth: 1600,
  maxHeight: 1600,
  includeBase64: true,
  selectionLimit: 1,
};

// Cap so the avatar stays well under the mesh frame limit when broadcast.
const MAX_AVATAR_THUMB = 14000;

export type ProfilePhoto = {uri: string; thumb: string | null};

async function toProfilePhoto(res: Awaited<ReturnType<typeof launchImageLibrary>>): Promise<ProfilePhoto | null> {
  if (res.didCancel || res.errorCode) {
    return null;
  }
  const asset = res.assets?.[0];
  if (!asset?.uri) {
    return null;
  }
  const b64 = asset.base64;
  if (b64) {
    const box = await askProfileCrop(b64);
    if (!box) {
      return null; // backed out of the framing screen
    }
    const square = await mediaFiles.composePhoto(b64, {crop: box});
    const small = square ? await mediaFiles.fitPhoto(square, MAX_AVATAR_THUMB) : null;
    if (small) {
      return {uri: 'data:image/jpeg;base64,' + small, thumb: small.length <= MAX_AVATAR_THUMB ? small : null};
    }
  }
  // It could not be framed (no native part here): use the picked file as it is.
  return {uri: asset.uri, thumb: b64 && b64.length <= MAX_AVATAR_THUMB ? b64 : null};
}

export async function pickProfilePhoto(): Promise<ProfilePhoto | null> {
  markExternal();
  return toProfilePhoto(await launchImageLibrary(opts));
}

export async function takeProfilePhoto(): Promise<ProfilePhoto | null> {
  markExternal();
  return toProfilePhoto(await launchCamera({...opts, saveToPhotos: false}));
}

/** A small photo for a Status update (must fit one encrypted message). */
type StatusPhotoResult = {ok: true; base64: string} | {ok: false; reason: 'cancelled' | 'too-large' | 'error'};

export async function pickStatusPhoto(): Promise<StatusPhotoResult> {
  markExternal();
  return toStatusPhoto(
    await launchImageLibrary({
      mediaType: 'photo',
      quality: 0.8,
      maxWidth: 1000,
      maxHeight: 1000,
      includeBase64: true,
      selectionLimit: 1,
    }),
  );
}

/** Take a Status photo with the camera. */
export async function takeStatusPhoto(): Promise<StatusPhotoResult> {
  markExternal();
  return toStatusPhoto(
    await launchCamera({
      mediaType: 'photo',
      quality: 0.8,
      maxWidth: 1000,
      maxHeight: 1000,
      includeBase64: true,
      saveToPhotos: false,
    }),
  );
}

async function toStatusPhoto(res: Awaited<ReturnType<typeof launchImageLibrary>>): Promise<StatusPhotoResult> {
  if (res.didCancel) {
    return {ok: false, reason: 'cancelled'};
  }
  const b64 = res.assets?.[0]?.base64;
  if (res.errorCode || !b64) {
    return {ok: false, reason: 'error'};
  }
  // Any picture is fine: it is shrunk until it fits a Status (never "too detailed").
  const limit = Math.floor(STATUS_PHOTO_MAX * 0.92);
  if (b64.length <= limit) {
    return {ok: true, base64: b64};
  }
  const fitted = await mediaFiles.fitPhoto(b64, limit);
  return fitted && fitted.length <= STATUS_PHOTO_MAX ? {ok: true, base64: fitted} : {ok: false, reason: 'too-large'};
}

// Generous ceiling — media is streamed in chunks over the mesh (Nearby upgrades
// to Wi-Fi for bandwidth), so full photos are fine; this just avoids absurd
// multi-MB sends that would take too long.
export const MAX_PHOTO_BYTES = 2_500_000;

/** HD photos: the original re-encoded larger and sharper. Tried in this order until one fits `MAX_HD_PHOTO_BYTES`. */
export const MAX_HD_PHOTO_BYTES = 8_000_000;
export const HD_STEPS: {maxDim: number; quality: number}[] = [
  {maxDim: 2560, quality: 88},
  {maxDim: 2048, quality: 82},
  {maxDim: 1600, quality: 78},
];

const chatPhotoOpts: ImageLibraryOptions = {
  mediaType: 'photo',
  quality: 0.7,
  maxWidth: 1280,
  maxHeight: 1280,
  includeBase64: true,
  selectionLimit: 1,
};

/** Result of picking a chat photo: "cancelled" needs no message, "too-large" does. */
export type ChatPhotoResult =
  {ok: true; base64: string; uri?: string} | {ok: false; reason: 'cancelled' | 'too-large' | 'error'};

async function toChatPhoto(res: Awaited<ReturnType<typeof launchImageLibrary>>): Promise<ChatPhotoResult> {
  if (res.didCancel) {
    return {ok: false, reason: 'cancelled'};
  }
  if (res.errorCode) {
    return {ok: false, reason: 'error'};
  }
  const b64 = res.assets?.[0]?.base64;
  if (!b64) {
    return {ok: false, reason: 'error'};
  }
  if (b64.length > MAX_PHOTO_BYTES) {
    return {ok: false, reason: 'too-large'};
  }
  return {ok: true, base64: b64, uri: res.assets?.[0]?.uri};
}

/** Pick a full-quality chat photo from the library, streamed in chunks. */
export async function pickChatPhoto(): Promise<ChatPhotoResult> {
  markExternal();
  return toChatPhoto(await launchImageLibrary(chatPhotoOpts));
}

/** Pick up to `limit` full-quality photos at once. `skipped` counts the ones that were too large or unreadable. */
export async function pickChatPhotos(
  limit: number,
): Promise<
  | {ok: true; photos: string[]; uris: (string | undefined)[]; skipped: number}
  | {ok: false; reason: 'cancelled' | 'error'}
> {
  markExternal();
  const res = await launchImageLibrary({...chatPhotoOpts, selectionLimit: limit});
  if (res.didCancel) {
    return {ok: false, reason: 'cancelled'};
  }
  if (res.errorCode) {
    return {ok: false, reason: 'error'};
  }
  const assets = res.assets ?? [];
  const fit = assets.filter(a => !!a.base64 && a.base64.length <= MAX_PHOTO_BYTES);
  return {
    ok: true,
    photos: fit.map(a => a.base64 as string),
    uris: fit.map(a => a.uri),
    skipped: assets.length - fit.length,
  };
}

/** Take a chat photo with the camera. */
export async function takeChatPhoto(): Promise<ChatPhotoResult> {
  markExternal();
  return toChatPhoto(await launchCamera({...chatPhotoOpts, saveToPhotos: false}));
}
