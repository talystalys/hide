import { describe, expect, it } from 'vitest';
import { inspectJpegMetadata, isCleanJpegExport } from '../src/core/exif';
import {
  buildCommentSegment,
  buildExifApp1Segment,
  buildMinimalJpeg,
  buildXmpApp1Segment,
} from './fixture-builder';

describe('inspectJpegMetadata', () => {
  it('detects clean minimal JPEG with no metadata', () => {
    const bytes = buildMinimalJpeg();
    const report = inspectJpegMetadata(bytes);

    expect(report.isJpeg).toBe(true);
    expect(report.orientation).toBe(1);
    expect(report.hasExif).toBe(false);
    expect(report.hasGps).toBe(false);
    expect(report.hasXmp).toBe(false);
    expect(report.hasIcc).toBe(false);
    expect(report.hasIptc).toBe(false);
    expect(report.hasComment).toBe(false);
    expect(isCleanJpegExport(report)).toBe(true);
  });

  it.each([1, 3, 6, 8] as const)(
    'reads little-endian EXIF orientation %i',
    (orientation) => {
      const bytes = buildMinimalJpeg([
        buildExifApp1Segment({ orientation, littleEndian: true }),
      ]);
      const report = inspectJpegMetadata(bytes);

      expect(report.isJpeg).toBe(true);
      expect(report.hasExif).toBe(true);
      expect(report.hasGps).toBe(false);
      expect(report.orientation).toBe(orientation);
      expect(isCleanJpegExport(report)).toBe(false);
    },
  );

  it('reads big-endian EXIF orientation and GPS IFD pointer', () => {
    const bytes = buildMinimalJpeg([
      buildExifApp1Segment({ orientation: 6, littleEndian: false, includeGps: true }),
    ]);
    const report = inspectJpegMetadata(bytes);

    expect(report.hasExif).toBe(true);
    expect(report.hasGps).toBe(true);
    expect(report.orientation).toBe(6);
    expect(isCleanJpegExport(report)).toBe(false);
  });

  it('detects XMP and COM comment segments', () => {
    const bytes = buildMinimalJpeg([
      buildXmpApp1Segment('Synthetic User'),
      buildCommentSegment('Camera Serial XYZ'),
    ]);
    const report = inspectJpegMetadata(bytes);

    expect(report.hasXmp).toBe(true);
    expect(report.hasComment).toBe(true);
    expect(isCleanJpegExport(report)).toBe(false);
  });

  it('rejects non-JPEG bytes such as PNG header', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const report = inspectJpegMetadata(pngBytes);

    expect(report.isJpeg).toBe(false);
    expect(isCleanJpegExport(report)).toBe(false);
  });

  it('handles truncated buffers safely without throwing', () => {
    expect(() => inspectJpegMetadata(new Uint8Array([]))).not.toThrow();
    expect(() => inspectJpegMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe1]))).not.toThrow();
    const truncated = inspectJpegMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10]));
    expect(truncated.isJpeg).toBe(true);
    expect(truncated.orientation).toBe(1);
    expect(truncated.hasTrailingData).toBe(true);
    expect(isCleanJpegExport(truncated)).toBe(false);
  });

  it('flags Extended XMP APP1, non-ICC APP2 (MPF), unknown APP14, and trailing bytes after EOI', () => {
    const extXmpPayload = new TextEncoder().encode(
      'http://ns.adobe.com/xmp/extension/\0GUID<x:xmpmeta/>',
    );
    const extXmp = new Uint8Array(4 + extXmpPayload.length);
    extXmp.set([0xff, 0xe1, ((extXmpPayload.length + 2) >> 8) & 0xff, (extXmpPayload.length + 2) & 0xff], 0);
    extXmp.set(extXmpPayload, 4);
    const extReport = inspectJpegMetadata(buildMinimalJpeg([extXmp]));
    expect(extReport.hasXmp).toBe(true);
    expect(isCleanJpegExport(extReport)).toBe(false);

    const mpfPayload = new TextEncoder().encode('MPF\0fake-thumbnail');
    const mpfSeg = new Uint8Array(4 + mpfPayload.length);
    mpfSeg.set([0xff, 0xe2, ((mpfPayload.length + 2) >> 8) & 0xff, (mpfPayload.length + 2) & 0xff], 0);
    mpfSeg.set(mpfPayload, 4);
    const mpfReport = inspectJpegMetadata(buildMinimalJpeg([mpfSeg]));
    expect(mpfReport.hasIcc).toBe(false);
    expect(mpfReport.hasUnknownApp).toBe(true);
    expect(isCleanJpegExport(mpfReport)).toBe(false);

    const app14Seg = new Uint8Array([0xff, 0xee, 0x00, 0x07, 0x41, 0x64, 0x6f, 0x62, 0x65]);
    const app14Report = inspectJpegMetadata(buildMinimalJpeg([app14Seg]));
    expect(app14Report.hasUnknownApp).toBe(true);
    expect(isCleanJpegExport(app14Report)).toBe(false);

    const clean = buildMinimalJpeg();
    const withTrailing = new Uint8Array(clean.length + 4);
    withTrailing.set(clean, 0);
    withTrailing.set([0xde, 0xad, 0xbe, 0xef], clean.length);
    const trailReport = inspectJpegMetadata(withTrailing);
    expect(trailReport.hasTrailingData).toBe(true);
    expect(isCleanJpegExport(trailReport)).toBe(false);
  });

  it('allows standard APP2 ICC_PROFILE color profiles and caps hostile TIFF entry counts', () => {
    const iccPayload = new TextEncoder().encode('ICC_PROFILE\0\x01\x01sRGB');
    const iccSeg = new Uint8Array(4 + iccPayload.length);
    iccSeg.set([0xff, 0xe2, ((iccPayload.length + 2) >> 8) & 0xff, (iccPayload.length + 2) & 0xff], 0);
    iccSeg.set(iccPayload, 4);
    const iccReport = inspectJpegMetadata(buildMinimalJpeg([iccSeg]));
    expect(iccReport.hasIcc).toBe(true);
    expect(iccReport.hasUnknownApp).toBe(false);
    expect(isCleanJpegExport(iccReport)).toBe(true);

    // Hostile APP1 declaring 0xFFFF TIFF entries with tiny payload
    const hostile = new Uint8Array([
      0xff, 0xe1, 0x00, 0x12,
      0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
      0xff, 0xff,
    ]);
    const hostileReport = inspectJpegMetadata(buildMinimalJpeg([hostile]));
    expect(hostileReport.hasExif).toBe(true);
    expect(hostileReport.orientation).toBe(1);
    expect(isCleanJpegExport(hostileReport)).toBe(false);
  });
});
