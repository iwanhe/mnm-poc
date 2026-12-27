import { describe, expect, it } from 'vitest';
import { downloadOf, inspectUpload } from './upload.js';

const latin1 = (name: string) => Buffer.from(name, 'utf8').toString('latin1');
const PDF = Buffer.from('%PDF-1.7 isi');

describe('inspectUpload', () => {
  it('membaca jenis berkas dari isinya', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
    expect(inspectUpload({ originalname: 'a.pdf', buffer: png }).mimeType).toBe('image/png');
    expect(inspectUpload({ originalname: 'a', buffer: PDF })).toMatchObject({
      mimeType: 'application/pdf',
      sizeBytes: 12,
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it.each([
    ['<html>', 'FILE_TYPE'],
    [' %PDF-1.7', 'FILE_TYPE'],
    ['', 'FILE_REQUIRED'],
  ])('menolak isi %j', (text, code) => {
    expect(() => inspectUpload({ originalname: 'a.pdf', buffer: Buffer.from(text) })).toThrow(
      expect.objectContaining({ response: expect.objectContaining({ code }) }),
    );
  });

  it.each([
    ['foto é.jpg', 'foto é.jpg'],
    ['../../etc/passwd', 'passwd'],
    ['C:\\\\data\\\\bast.pdf', 'bast.pdf'],
    ['a\r\nb\u202e.pdf', 'ab.pdf'],
    ['/', 'berkas'],
  ])('membersihkan nama %j', (name, expected) => {
    expect(inspectUpload({ originalname: latin1(name), buffer: PDF }).fileName).toBe(expected);
  });
});

describe('downloadOf', () => {
  it('selalu mengunduh, dan nama berkas tidak bisa menyisipkan header', () => {
    const { disposition } = downloadOf({
      fileName: `a "b"; x'(1).pdf`,
      mimeType: 'application/pdf',
    });
    expect(disposition).toBe("attachment; filename*=UTF-8''a%20%22b%22%3B%20x%27%281%29.pdf");
  });
});
