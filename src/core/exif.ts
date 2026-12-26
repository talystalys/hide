import type { ExifOrientation, JpegMetadataReport } from '../types';

const JPEG_SOI_0 = 0xff;
const JPEG_SOI_1 = 0xd8;

const MARKER_PREFIX = 0xff;
const MARKER_TEM = 0x01;
const MARKER_RST0 = 0xd0;
const MARKER_RST7 = 0xd7;
const MARKER_SOI = 0xd8;
const MARKER_EOI = 0xd9;
const MARKER_SOS = 0xda;
const MARKER_APP0 = 0xe0;
const MARKER_APP1 = 0xe1;
const MARKER_APP2 = 0xe2;
const MARKER_APP13 = 0xed;
const MARKER_APP15 = 0xef;
const MARKER_COM = 0xfe;

const TIFF_TAG_ORIENTATION = 0x0112;
const TIFF_TAG_GPS_IFD = 0x8825;

const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
const XMP_HEADER_PREFIX = 'http://ns.adobe.com/xap/1.0/\0';
const XMP_EXT_HEADER_PREFIX = 'http://ns.adobe.com/xmp/extension/\0';
const ICC_PROFILE_HEADER = 'ICC_PROFILE\0';
const MAX_TIFF_ENTRIES = 256;

function emptyReport(isJpeg: boolean): JpegMetadataReport {
  return {
    isJpeg,
    orientation: 1,
    hasExif: false,
    hasGps: false,
    hasXmp: false,
    hasIcc: false,
    hasIptc: false,
    hasComment: false,
    hasUnknownApp: false,
    hasTrailingData: false,
    appMarkers: [],
  };
}

function matchesBytes(bytes: Uint8Array, offset: number, pattern: readonly number[]): boolean {
  if (offset + pattern.length > bytes.length) return false;
  for (let i = 0; i < pattern.length; i += 1) {
    if (bytes[offset + i] !== pattern[i]) return false;
  }
  return true;
}

function matchesAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function isValidOrientation(value: number): value is ExifOrientation {
  return Number.isInteger(value) && value >= 1 && value <= 8;
}

function parseTiffIfd0(
  tiff: Uint8Array,
): { orientation: ExifOrientation; hasGps: boolean } {
  const result: { orientation: ExifOrientation; hasGps: boolean } = {
    orientation: 1,
    hasGps: false,
  };

  if (tiff.length < 8) return result;

  const b0 = tiff[0];
  const b1 = tiff[1];
  let littleEndian: boolean;
  if (b0 === 0x49 && b1 === 0x49) {
    littleEndian = true; // "II"
  } else if (b0 === 0x4d && b1 === 0x4d) {
    littleEndian = false; // "MM"
  } else {
    return result;
  }

  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const magic = view.getUint16(2, littleEndian);
  if (magic !== 0x002a) return result;

  const ifd0Offset = view.getUint32(4, littleEndian);
  if (ifd0Offset < 8 || ifd0Offset + 2 > tiff.byteLength) return result;

  const rawEntryCount = view.getUint16(ifd0Offset, littleEndian);
  const entryCount = Math.min(rawEntryCount, MAX_TIFF_ENTRIES);
  let entryOffset = ifd0Offset + 2;

  for (let i = 0; i < entryCount; i += 1) {
    if (entryOffset + 12 > tiff.byteLength) break;

    const tag = view.getUint16(entryOffset, littleEndian);
    if (tag === TIFF_TAG_ORIENTATION) {
      const type = view.getUint16(entryOffset + 2, littleEndian);
      const count = view.getUint32(entryOffset + 4, littleEndian);
      if (type === 3 && count === 1) {
        const val = view.getUint16(entryOffset + 8, littleEndian);
        if (isValidOrientation(val)) {
          result.orientation = val;
        }
      }
    } else if (tag === TIFF_TAG_GPS_IFD) {
      const pointer = view.getUint32(entryOffset + 8, littleEndian);
      if (pointer > 0) {
        result.hasGps = true;
      }
    }

    entryOffset += 12;
  }

  return result;
}

/**
 * Scans JPEG marker segments up to SOS (0xFFDA).
 * Returns booleans and EXIF orientation only — never extracts or returns
 * personal metadata values, strings, or GPS coordinates.
 */
export function inspectJpegMetadata(bytes: Uint8Array): JpegMetadataReport {
  if (bytes.length < 4 || bytes[0] !== JPEG_SOI_0 || bytes[1] !== JPEG_SOI_1) {
    return emptyReport(false);
  }

  const report = emptyReport(true);
  let offset = 2;

  while (offset + 1 < bytes.length) {
    // Skip any fill bytes (0xFF) before the marker code.
    if (bytes[offset] !== MARKER_PREFIX) {
      break;
    }
    while (offset < bytes.length && bytes[offset] === MARKER_PREFIX) {
      offset += 1;
    }
    if (offset >= bytes.length) break;

    const marker = bytes[offset] ?? 0;
    offset += 1;

    // Start of image scan or end of image — stop before entropy-coded data.
    if (marker === MARKER_SOS || marker === MARKER_EOI) {
      break;
    }

    // Standalone markers with no length field.
    if (
      marker === MARKER_SOI ||
      marker === MARKER_TEM ||
      (marker >= MARKER_RST0 && marker <= MARKER_RST7)
    ) {
      continue;
    }

    if (offset + 2 > bytes.length) break;
    const lenHigh = bytes[offset] ?? 0;
    const lenLow = bytes[offset + 1] ?? 0;
    const segmentLength = (lenHigh << 8) | lenLow;
    if (segmentLength < 2) break;

    const payloadStart = offset + 2;
    const payloadEnd = Math.min(offset + segmentLength, bytes.length);

    if (marker >= MARKER_APP0 && marker <= MARKER_APP15) {
      report.appMarkers.push(marker - MARKER_APP0);
    }

    if (marker === MARKER_APP1) {
      if (matchesBytes(bytes, payloadStart, EXIF_HEADER)) {
        report.hasExif = true;
        const tiffStart = payloadStart + EXIF_HEADER.length;
        if (tiffStart < payloadEnd) {
          const tiff = bytes.subarray(tiffStart, payloadEnd);
          const parsed = parseTiffIfd0(tiff);
          if (parsed.orientation !== 1) {
            report.orientation = parsed.orientation;
          }
          if (parsed.hasGps) {
            report.hasGps = true;
          }
        }
      } else if (
        matchesAscii(bytes, payloadStart, XMP_HEADER_PREFIX) ||
        matchesAscii(bytes, payloadStart, XMP_EXT_HEADER_PREFIX)
      ) {
        report.hasXmp = true;
      } else {
        report.hasUnknownApp = true;
      }
    } else if (marker === MARKER_APP2) {
      if (matchesAscii(bytes, payloadStart, ICC_PROFILE_HEADER)) {
        report.hasIcc = true;
      } else {
        // Non-ICC APP2 (e.g. MPF embedded camera preview/thumbnail).
        report.hasUnknownApp = true;
      }
    } else if (marker === MARKER_APP13) {
      report.hasIptc = true;
    } else if (marker >= MARKER_APP0 && marker <= MARKER_APP15 && marker !== MARKER_APP0) {
      report.hasUnknownApp = true;
    } else if (marker === MARKER_COM) {
      report.hasComment = true;
    }

    offset = payloadEnd;
  }

  // Flag missing EOI or trailing bytes appended after EOI (0xFF 0xD9).
  report.hasTrailingData =
    bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9;

  return report;
}

/**
 * Verifies an exported image is a clean JPEG with no EXIF, GPS, XMP (including
 * Extended XMP), IPTC, COM comments, unexpected APPn segments (e.g. MPF thumbnails),
 * or trailing bytes after EOI.
 * Browser-generated APP2 ICC_PROFILE color profiles (e.g. sRGB from canvas.toBlob)
 * and standard APP0 JFIF headers are allowed so skin tones render accurately.
 */
export function isCleanJpegExport(report: JpegMetadataReport): boolean {
  return (
    report.isJpeg &&
    !report.hasExif &&
    !report.hasGps &&
    !report.hasXmp &&
    !report.hasIptc &&
    !report.hasComment &&
    !report.hasUnknownApp &&
    !report.hasTrailingData
  );
}
