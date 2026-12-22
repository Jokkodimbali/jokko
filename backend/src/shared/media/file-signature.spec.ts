import {
  detectFileType,
  isSafeUploadContent,
  matchesDeclaredFileType,
} from './file-signature';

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

describe('isSafeUploadContent', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const exe = Buffer.from('MZ\x90\x00\x03\x00\x00\x00');

  it('accepts genuine files of each declared type', () => {
    expect(isSafeUploadContent(jpeg, 'image/jpeg')).toBe(true);
    expect(isSafeUploadContent(Buffer.from('GIF89a....'), 'image/gif')).toBe(
      true,
    );
    expect(
      isSafeUploadContent(Buffer.from('%PDF-1.7\n1 0 obj'), 'application/pdf'),
    ).toBe(true);
    expect(
      isSafeUploadContent(
        Buffer.from('Bonjour, voici ma réponse.'),
        'text/plain',
      ),
    ).toBe(true);
    expect(isSafeUploadContent(Buffer.from('OggS\x00\x02'), 'audio/ogg')).toBe(
      true,
    );
    expect(
      isSafeUploadContent(
        Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f]),
        'audio/webm',
      ),
    ).toBe(true);
    expect(isSafeUploadContent(Buffer.from('....ftypM4A '), 'audio/mp4')).toBe(
      true,
    );
    expect(isSafeUploadContent(Buffer.from('ID3\x04\x00'), 'audio/mpeg')).toBe(
      true,
    );
    expect(
      isSafeUploadContent(
        Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>',
        ),
        'image/svg+xml',
      ),
    ).toBe(true);
  });

  it('refuses an executable or a page that claims to be an image', () => {
    expect(isSafeUploadContent(exe, 'image/png')).toBe(false);
    expect(isSafeUploadContent(exe, 'application/pdf')).toBe(false);
    expect(
      isSafeUploadContent(
        Buffer.from('<html><script>1</script></html>'),
        'image/jpeg',
      ),
    ).toBe(false);
    expect(isSafeUploadContent(jpeg, 'application/pdf')).toBe(false);
    expect(isSafeUploadContent(Buffer.alloc(0), 'image/png')).toBe(false);
  });

  it('refuses a PDF that carries JavaScript or launches a program', () => {
    expect(
      isSafeUploadContent(
        Buffer.from(
          '%PDF-1.7\n/OpenAction << /S /JavaScript /JS (app.alert(1)) >>',
        ),
        'application/pdf',
      ),
    ).toBe(false);
    expect(
      isSafeUploadContent(
        Buffer.from('%PDF-1.7\n<< /S /Launch >>'),
        'application/pdf',
      ),
    ).toBe(false);
  });

  it('refuses an SVG with a script or an event handler', () => {
    expect(
      isSafeUploadContent(
        Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        ),
        'image/svg+xml',
      ),
    ).toBe(false);
    expect(
      isSafeUploadContent(
        Buffer.from('<svg onload="alert(1)"></svg>'),
        'image/svg+xml',
      ),
    ).toBe(false);
    expect(
      isSafeUploadContent(Buffer.from('<html></html>'), 'image/svg+xml'),
    ).toBe(false);
  });

  it('refuses an Office file with macros and binary content posing as text', () => {
    expect(
      isSafeUploadContent(
        Buffer.from('PK\x03\x04....word/vbaProject.bin'),
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ),
    ).toBe(false);
    expect(
      isSafeUploadContent(
        Buffer.from('PK\x03\x04....word/document.xml'),
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ),
    ).toBe(true);
    expect(
      isSafeUploadContent(Buffer.from([0x4d, 0x5a, 0x00, 0x01]), 'text/plain'),
    ).toBe(false);
  });

  it('never trusts a type it does not know', () => {
    expect(isSafeUploadContent(jpeg, 'application/x-msdownload')).toBe(false);
  });
});
