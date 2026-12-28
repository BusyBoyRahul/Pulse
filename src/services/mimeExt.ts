/** The file type a picture or video is kept under, from its mime type (a photo is a JPEG). */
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
            : 'jpg';
