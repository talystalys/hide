import { describe, expect, it } from 'vitest';
import {
  deduplicateFaceDetections,
  faceDetectionsToRedactionBoxes,
} from '../src/core/face-detector';

describe('faceDetectionsToRedactionBoxes', () => {
  it('converts a detected face into an inactive (suggested, never forced) padded box', () => {
    const boxes = faceDetectionsToRedactionBoxes(
      [{ originX: 200, originY: 150, width: 200, height: 200, score: 0.92 }],
      640,
      480,
    );

    expect(boxes.length).toBe(1);
    const face = boxes[0]!;
    expect(face.source).toBe('face');
    expect(face.active).toBe(false); // Never forced!
    expect(face.label).toBe('Face');

    // Padding: -12% left, +12% right, -18% top, +10% bottom
    expect(face.rect.x).toBeCloseTo((200 - 24) / 640, 4);
    expect(face.rect.y).toBeCloseTo((150 - 36) / 480, 4);
    expect(face.rect.width).toBeCloseTo((200 + 48) / 640, 4);
    expect(face.rect.height).toBeCloseTo((200 + 56) / 480, 4);
  });

  it('filters out low-confidence detections and zero-sized boxes', () => {
    const boxes = faceDetectionsToRedactionBoxes(
      [
        { originX: 10, originY: 10, width: 100, height: 100, score: 0.30 },
        { originX: 50, originY: 50, width: 0, height: 100, score: 0.95 },
      ],
      640,
      480,
    );
    expect(boxes).toEqual([]);
  });

  it('labels multiple faces left-to-right and clamps padded boxes to [0, 1]', () => {
    const boxes = faceDetectionsToRedactionBoxes(
      [
        { originX: 540, originY: 380, width: 120, height: 120, score: 0.77 },
        { originX: 4, originY: 6, width: 120, height: 120, score: 0.88 },
      ],
      640,
      480,
    );
    expect(boxes.length).toBe(2);
    expect(boxes[0]!.label).toBe('Face 1');
    expect(boxes[1]!.label).toBe('Face 2');
    expect(boxes[0]!.rect.x).toBe(0);
    expect(boxes[0]!.rect.y).toBe(0);
    expect(boxes[1]!.rect.x + boxes[1]!.rect.width).toBeLessThanOrEqual(1);
    expect(boxes[1]!.rect.y + boxes[1]!.rect.height).toBeLessThanOrEqual(1);
  });
});

describe('deduplicateFaceDetections', () => {
  it('suppresses overlapping and nested partial-face detections while keeping distinct adjacent faces', () => {
    const deduped = deduplicateFaceDetections([
      // Full face A (unclipped)
      { originX: 100, originY: 100, width: 140, height: 160, score: 0.93 },
      // Slight IoU duplicate of face A with higher score but clipped at interior seam
      { originX: 108, originY: 106, width: 132, height: 150, score: 0.96, clipped: true },
      // Nested partial sub-box inside face A (high containment even with low IoU)
      { originX: 125, originY: 130, width: 70, height: 75, score: 0.78 },
      // Distinct adjacent face B
      { originX: 255, originY: 108, width: 130, height: 150, score: 0.81 },
    ]);

    expect(deduped.length).toBe(2);
    expect(deduped[0]!.originX).toBe(100);
    expect(deduped[0]!.score).toBe(0.93);
    expect(deduped[1]!.originX).toBe(255);
  });

  it('rejects extreme sliver aspect ratios', () => {
    const deduped = deduplicateFaceDetections([
      { originX: 20, originY: 20, width: 40, height: 120, score: 0.95 }, // AR 0.33
      { originX: 200, originY: 20, width: 220, height: 90, score: 0.92 }, // AR 2.44
      { originX: 500, originY: 50, width: 100, height: 115, score: 0.72 }, // AR 0.87
    ]);

    expect(deduped.length).toBe(1);
    expect(deduped[0]!.originX).toBe(500);
  });
});
