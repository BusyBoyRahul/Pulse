/** Telegram's animated stickers (.tgs): a gzipped Lottie file. A plain Lottie .json is kept under the same type. */
export const TGS_MIME = 'application/x-tgsticker';
export const isLottieMime = (m: string | undefined): boolean => m === TGS_MIME;

/** The file type a picture, video or animation is kept under, from its mime type (a photo is a JPEG). */
export const extOfMime = (mime?: string): string =>
  mime === 'image/png'
    ? 'png'
    : mime === 'image/webp'
      ? 'webp'
      : mime === 'image/gif'
        ? 'gif'
        : mime === 'video/webm'
          ? 'webm'
          : mime === 'video/mp4'
            ? 'mp4'
            : mime === TGS_MIME
              ? 'tgs'
              : 'jpg';
