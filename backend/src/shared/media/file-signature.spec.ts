import { detectFileType, matchesDeclaredFileType } from './file-signature';

describe('file-signature', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const png = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00,
  ]);
  const webp = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from('WEBPVP8 '),
  ]);
  const pdf = Buffer.from('%PDF-1.7\n%...');

  it('recognises every accepted format from its first bytes', () => {
    expect(detectFileType(jpeg)).toBe('image/jpeg');
    expect(detectFileType(png)).toBe('image/png');
    expect(detectFileType(webp)).toBe('image/webp');
    expect(detectFileType(pdf)).toBe('application/pdf');
  });

  it('rejects content that is not an accepted format', () => {
    expect(detectFileType(Buffer.from('<script>alert(1)</script>'))).toBeNull();
    expect(detectFileType(Buffer.from('MZ\x90\x00'))).toBeNull();
    expect(detectFileType(Buffer.alloc(0))).toBeNull();
  });

  it('does not mistake a RIFF file that is not WebP for an image', () => {
    const wav = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0x24, 0x00, 0x00, 0x00]),
      Buffer.from('WAVEfmt '),
    ]);
    expect(detectFileType(wav)).toBeNull();
  });

  it('refuses a payload that lies about its Content-Type', () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    expect(matchesDeclaredFileType(html, 'image/png')).toBe(false);
    expect(matchesDeclaredFileType(pdf, 'image/png')).toBe(false);
    expect(matchesDeclaredFileType(png, 'image/png')).toBe(true);
  });
});
