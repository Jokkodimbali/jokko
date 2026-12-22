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

const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const SCAN_WINDOW = 8192;

/** Active content that has no place in a document uploaded by a user. */
const ACTIVE_PDF_CONTENT = /\/(JavaScript|JS|Launch|EmbeddedFile|RichMedia)\b/;
const ACTIVE_MARKUP =
  /<\s*(script|iframe|object|embed|foreignObject)\b|\bon[a-z]+\s*=|javascript:|<!ENTITY|<!DOCTYPE[^>]*\[/i;

function isPlainText(buffer: Buffer): boolean {
  const head = buffer.subarray(0, SCAN_WINDOW);
  if (head.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(head);
  } catch {
    // A multi-byte character may be cut at the end of the window.
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(head.subarray(0, -3));
    } catch {
      return false;
    }
  }
  return !ACTIVE_MARKUP.test(head.toString('utf8'));
}

function isSafeSvg(buffer: Buffer): boolean {
  const text = buffer.toString('utf8').trimStart();
  if (!/^(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text)) {
    return false;
  }
  return !ACTIVE_MARKUP.test(text);
}

/**
 * True when the real bytes of an upload match the type it declares AND the
 * content carries no active payload (script in a PDF or SVG, macros in an
 * Office file, an executable renamed to an image). The declared MIME type is
 * only a claim made by the client.
 */
export function isSafeUploadContent(
  buffer: Buffer,
  declaredMimeType: string,
): boolean {
  if (buffer.length === 0) return false;

  switch (declaredMimeType) {
    case 'image/jpeg':
    case 'image/png':
    case 'image/webp':
      return detectFileType(buffer) === declaredMimeType;
    case 'image/gif':
      return (
        startsWith(buffer, asciiBytes('GIF87a')) ||
        startsWith(buffer, asciiBytes('GIF89a'))
      );
    case 'image/svg+xml':
      return isSafeSvg(buffer);
    case 'application/pdf':
      return (
        detectFileType(buffer) === 'application/pdf' &&
        !ACTIVE_PDF_CONTENT.test(buffer.toString('latin1'))
      );
    case 'application/msword':
    case 'application/vnd.ms-excel':
      return (
        startsWith(buffer, OLE_SIGNATURE) &&
        !buffer.includes(Buffer.from('_VBA_PROJECT', 'utf16le'))
      );
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
      return (
        startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) &&
        !buffer.includes('vbaProject.bin', 0, 'latin1')
      );
    case 'text/plain':
      return isPlainText(buffer);
    case 'audio/webm':
      return startsWith(buffer, [0x1a, 0x45, 0xdf, 0xa3]);
    case 'audio/ogg':
      return startsWith(buffer, asciiBytes('OggS'));
    case 'audio/mp4':
      return startsWith(buffer, asciiBytes('ftyp'), 4);
    case 'audio/wav':
      return (
        startsWith(buffer, asciiBytes('RIFF')) &&
        startsWith(buffer, asciiBytes('WAVE'), 8)
      );
    case 'audio/mpeg':
      return (
        startsWith(buffer, asciiBytes('ID3')) ||
        (buffer.length > 1 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
      );
    default:
      // A type this function does not know is never trusted.
      return false;
  }
}
