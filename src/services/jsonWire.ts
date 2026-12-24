import naclUtil from 'tweetnacl-util';

/** A value as base64 JSON, the form small packets travel in over the mesh. */
export const encodeJson = (value: unknown): string => naclUtil.encodeBase64(naclUtil.decodeUTF8(JSON.stringify(value)));

/** The value inside base64 JSON, or null when it is not valid. The caller must still check its shape. */
export function decodeJson<T>(text: string): T | null {
  try {
    return JSON.parse(naclUtil.encodeUTF8(naclUtil.decodeBase64(text))) as T;
  } catch {
    return null;
  }
}
