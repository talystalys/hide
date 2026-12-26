import type { ExifOrientation } from '../src/types';

export interface TiffSegmentOptions {
  orientation?: ExifOrientation;
  littleEndian?: boolean;
  includeGps?: boolean;
}

/**
 * Builds a syntactically valid APP1 Exif segment with synthetic IFD0 entries
 * (and optional fake Manila GPS IFD pointer) for testing metadata stripping
 * and orientation handling.
 */
export function buildExifApp1Segment(opts: TiffSegmentOptions = {}): Uint8Array {
  const littleEndian = opts.littleEndian ?? true;
  const orientation = opts.orientation ?? 1;
  const includeGps = opts.includeGps ?? false;

  const entryCount = includeGps ? 2 : 1;
  // TIFF header (8) + entryCount (2) + entries (12 * n) + nextIFD (4)
  const gpsIfdOffset = 8 + 2 + entryCount * 12 + 4;
  // GPS IFD: count (2) + 2 entries (24) + nextIFD (4) + 2 rationals? keep pointer valid & simple
  // GPSVersionID (tag 0x0000, BYTE[4]) + GPSLatitudeRef (tag 0x0001, ASCII "N\0") + GPSLatitude (tag 0x0002, RATIONAL[3])
  const gpsIfdSize = includeGps ? 2 + 3 * 12 + 4 + 24 : 0;
  const tiffSize = gpsIfdOffset + gpsIfdSize;
  const tiff = new Uint8Array(tiffSize);
  const view = new DataView(tiff.buffer);

  // Byte order mark
  if (littleEndian) {
    tiff[0] = 0x49;
    tiff[1] = 0x49;
  } else {
    tiff[0] = 0x4d;
    tiff[1] = 0x4d;
  }
  view.setUint16(2, 0x002a, littleEndian);
  view.setUint32(4, 8, littleEndian); // IFD0 offset

  view.setUint16(8, entryCount, littleEndian);
  let offset = 10;

  // Tag 0x0112: Orientation (SHORT, count 1)
  view.setUint16(offset, 0x0112, littleEndian);
  view.setUint16(offset + 2, 3, littleEndian);
  view.setUint32(offset + 4, 1, littleEndian);
  view.setUint16(offset + 8, orientation, littleEndian);
  offset += 12;

  if (includeGps) {
    // Tag 0x8825: GPSInfoIFDPointer (LONG, count 1)
    view.setUint16(offset, 0x8825, littleEndian);
    view.setUint16(offset + 2, 4, littleEndian);
    view.setUint32(offset + 4, 1, littleEndian);
    view.setUint32(offset + 8, gpsIfdOffset, littleEndian);
    offset += 12;
  }

  // nextIFD = 0
  view.setUint32(offset, 0, littleEndian);

  if (includeGps) {
    let g = gpsIfdOffset;
    view.setUint16(g, 3, littleEndian);
    g += 2;

    // GPSVersionID = 2.3.0.0
    view.setUint16(g, 0x0000, littleEndian);
    view.setUint16(g + 2, 1, littleEndian);
    view.setUint32(g + 4, 4, littleEndian);
    tiff[g + 8] = 2;
    tiff[g + 9] = 3;
    tiff[g + 10] = 0;
    tiff[g + 11] = 0;
    g += 12;

    // GPSLatitudeRef = "N\0"
    view.setUint16(g, 0x0001, littleEndian);
    view.setUint16(g + 2, 2, littleEndian);
    view.setUint32(g + 4, 2, littleEndian);
    tiff[g + 8] = 0x4e; // 'N'
    tiff[g + 9] = 0x00;
    g += 12;

    // Fake Manila latitude: 14 deg 35 min 58 sec (pointer to 3 rationals)
    const latOffset = gpsIfdOffset + 2 + 3 * 12 + 4;
    view.setUint16(g, 0x0002, littleEndian);
    view.setUint16(g + 2, 5, littleEndian);
    view.setUint32(g + 4, 3, littleEndian);
    view.setUint32(g + 8, latOffset, littleEndian);
    g += 12;

    view.setUint32(g, 0, littleEndian); // next GPS IFD

    // 14/1, 35/1, 58/1
    view.setUint32(latOffset, 14, littleEndian);
    view.setUint32(latOffset + 4, 1, littleEndian);
    view.setUint32(latOffset + 8, 35, littleEndian);
    view.setUint32(latOffset + 12, 1, littleEndian);
    view.setUint32(latOffset + 16, 58, littleEndian);
    view.setUint32(latOffset + 20, 1, littleEndian);
  }

  const header = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
  const segmentLength = 2 + header.length + tiff.length;
  const segment = new Uint8Array(2 + segmentLength);
  segment[0] = 0xff;
  segment[1] = 0xe1; // APP1
  segment[2] = (segmentLength >> 8) & 0xff;
  segment[3] = segmentLength & 0xff;
  segment.set(header, 4);
  segment.set(tiff, 4 + header.length);
  return segment;
}

export function buildXmpApp1Segment(creator = 'HideSyntheticTest'): Uint8Array {
  const prefix = 'http://ns.adobe.com/xap/1.0/\0';
  const xml = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><dc:creator>${creator}</dc:creator></x:xmpmeta>`;
  const payload = new TextEncoder().encode(prefix + xml);
  const length = 2 + payload.length;
  const segment = new Uint8Array(2 + length);
  segment[0] = 0xff;
  segment[1] = 0xe1;
  segment[2] = (length >> 8) & 0xff;
  segment[3] = length & 0xff;
  segment.set(payload, 4);
  return segment;
}

export function buildCommentSegment(comment = 'FAKE-DEVICE-COMMENT'): Uint8Array {
  const payload = new TextEncoder().encode(comment);
  const length = 2 + payload.length;
  const segment = new Uint8Array(2 + length);
  segment[0] = 0xff;
  segment[1] = 0xfe; // COM
  segment[2] = (length >> 8) & 0xff;
  segment[3] = length & 0xff;
  segment.set(payload, 4);
  return segment;
}

export function buildMinimalJpeg(extraSegments: Uint8Array[] = []): Uint8Array {
  const soi = new Uint8Array([0xff, 0xd8]);
  // Minimal SOS + EOI tail for unit testing header scanning.
  const sosAndEoi = new Uint8Array([0xff, 0xda, 0x00, 0x02, 0x00, 0xff, 0xd9]);
  return injectJpegSegments(new Uint8Array([...soi, ...sosAndEoi]), extraSegments);
}

/**
 * Inserts one or more JPEG marker segments immediately after the SOI (0xFF 0xD8) marker.
 */
export function injectJpegSegments(
  jpegBytes: Uint8Array,
  segments: Uint8Array[],
): Uint8Array {
  if (jpegBytes.length < 2 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    throw new Error('Input is not a valid JPEG');
  }
  const extraSize = segments.reduce((sum, seg) => sum + seg.length, 0);
  const out = new Uint8Array(jpegBytes.length + extraSize);
  out.set(jpegBytes.subarray(0, 2), 0);
  let cursor = 2;
  for (const seg of segments) {
    out.set(seg, cursor);
    cursor += seg.length;
  }
  out.set(jpegBytes.subarray(2), cursor);
  return out;
}
