export type DetectedFileType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'application/pdf';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(buffer: Buffer, bytes: number[], offset = 0): boolean {
  if (buffer.length < offset + bytes.length) return false;
  return bytes.every((byte, index) => buffer[offset + index] === byte);
}

function asciiBytes(value: string): number[] {
  return [...value].map((char) => char.charCodeAt(0));
}

/**
 * Identifies an upload from its first bytes. The `Content-Type` sent by the
 * client is only a claim: it must never be the only thing deciding what lands
 * in storage.
 */
export function detectFileType(buffer: Buffer): DetectedFileType | null {
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buffer, PNG_SIGNATURE)) return 'image/png';
  if (
    startsWith(buffer, asciiBytes('RIFF')) &&
    startsWith(buffer, asciiBytes('WEBP'), 8)
  ) {
    return 'image/webp';
  }
  if (startsWith(buffer, asciiBytes('%PDF-'))) return 'application/pdf';
  return null;
}

/** True when the real content of `buffer` matches the declared MIME type. */
export function matchesDeclaredFileType(
  buffer: Buffer,
  declaredMimeType: string,
): boolean {
  return detectFileType(buffer) === declaredMimeType;
}
