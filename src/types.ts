export type Language = 'en' | 'fil';

export type PhotoMode = 'body' | 'document';

export type StepId = 'language' | 'mode' | 'capture' | 'clarity' | 'cover' | 'preview';

export type ExifOrientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type RedactionSource = 'manual' | 'ocr' | 'face';

export type PiiKind =
  | 'phone'
  | 'email'
  | 'id_number'
  | 'name'
  | 'address'
  | 'birth_date';

export interface OcrBBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWord {
  text: string;
  bbox: OcrBBox;
  confidence: number;
}

export interface OcrLine {
  text: string;
  bbox: OcrBBox;
  words: OcrWord[];
}

export type OcrScanState = 'idle' | 'running' | 'done' | 'failed' | 'cancelled';

export type FaceScanState = 'idle' | 'running' | 'done' | 'failed' | 'cancelled';

export interface FaceDetectionBox {
  originX: number;
  originY: number;
  width: number;
  height: number;
  score: number;
}

export type ClarityIssueKind = 'blurry' | 'too_dark' | 'too_bright';

export interface ClarityMetrics {
  /** 0..100 where 100 = sharpest, derived from round((1 - blurIndex) * 100). */
  sharpnessScore: number;
  /** 0..1 Crete perceptual blur index (max of horizontal & vertical). */
  blurIndex: number;
  /** 0..1 fraction of center ROI pixels with meaningful edge gradient. */
  edgeDensity: number;
  /** 0..255 center-weighted brightness mean (75% center ROI, 25% full frame). */
  meanLuma: number;
  /** 0..255 10th percentile luminance of center ROI. */
  p10Luma: number;
  /** 0..255 90th percentile luminance of center ROI. */
  p90Luma: number;
  /** 0..1 fraction of center ROI pixels darker than 40 luma. */
  darkRatio: number;
  /** 0..1 fraction of center ROI pixels brighter than 245 luma. */
  brightRatio: number;
  /** p90Luma - p10Luma of center ROI. */
  dynamicRange: number;
  /** Active mode's minimum sharpness target (0..100). */
  minSharpnessTarget: number;
}

export interface ClarityReport {
  mode: PhotoMode;
  passed: boolean;
  issues: ClarityIssueKind[];
  primaryIssue: ClarityIssueKind | null;
  metrics: ClarityMetrics;
}

export interface NormalizedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RedactionBox {
  id: string;
  rect: NormalizedRect;
  source: RedactionSource;
  active: boolean;
  piiKind?: PiiKind;
  label?: string;
}

export interface WorkingPhoto {
  mode: PhotoMode;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  originalHadMetadata: boolean;
  originalHadGps: boolean;
  originalOrientation: ExifOrientation;
}

export interface JpegMetadataReport {
  /** True if the buffer begins with JPEG SOI (0xFF 0xD8). */
  isJpeg: boolean;
  /** Valid EXIF orientation tag (1..8), defaulting to 1 when absent or invalid. */
  orientation: ExifOrientation;
  /** True if an APP1 Exif segment is present. */
  hasExif: boolean;
  /** True if a GPSInfo IFD pointer (0x8825) is present inside TIFF IFD0. */
  hasGps: boolean;
  /** True if an APP1 XMP segment is present. */
  hasXmp: boolean;
  /** True if an APP2 ICC/FlashPix or other metadata extension segment is present. */
  hasIcc: boolean;
  /** True if an APP13 IPTC/Photoshop segment is present. */
  hasIptc: boolean;
  /** True if a COM (0xFFFE) comment segment is present. */
  hasComment: boolean;
  /** True if any unexpected APPn metadata segment (non-JFIF APP0, non-ICC APP2, APP3-12, APP14-15, unknown APP1) is present. */
  hasUnknownApp: boolean;
  /** True if the JPEG does not end cleanly with EOI (0xFF 0xD9), indicating trailing appended data. */
  hasTrailingData: boolean;
  /** Any APPn marker numbers found (for diagnostics without leaking contents). */
  appMarkers: number[];
}

export interface ModeExportProfile {
  maxEdge: number;
  quality: number;
  filename: string;
}

export interface CleanPhotoResult {
  mode: PhotoMode;
  blob: Blob;
  objectUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  exportFilename: string;
  redactionCount: number;
  originalHadMetadata: boolean;
  originalHadGps: boolean;
  originalOrientation: ExifOrientation;
  exportMetadata: JpegMetadataReport;
}

export type ShareOutcome = 'shared' | 'cancelled' | 'unsupported';
