import {
  BoundingBox,
  ClsRating,
  LayoutElementBox,
  LayoutShiftSample,
  VlmVisualFinding,
} from './types.js';

export interface OverlapDetectionOptions {
  /** Minimum overlap along both X and Y axes (in px) to treat as a real visual collision. */
  minOverlapPx?: number;
  /** Overlap ratio against the smaller element's area at or above which severity escalates to critical. */
  criticalOverlapRatio?: number;
}

export interface BoundingBoxOverlap {
  first: LayoutElementBox;
  second: LayoutElementBox;
  overlapWidth: number;
  overlapHeight: number;
  overlapArea: number;
  overlapRatio: number;
}

export interface OverlapDetectionResult {
  overlaps: BoundingBoxOverlap[];
  findings: VlmVisualFinding[];
}

export interface LayoutShiftEvaluationInput {
  shifts?: LayoutShiftSample[];
  clsScore?: number;
  viewport: { width: number; height: number };
  /** Core Web Vitals "good" CLS ceiling (default 0.1). */
  goodThreshold?: number;
  /** Core Web Vitals "poor" CLS threshold (default 0.25). */
  poorThreshold?: number;
}

export interface LayoutShiftEvaluationResult {
  clsScore: number;
  rating: ClsRating;
  stabilityScore: number;
  countedShifts: number;
  ignoredRecentInputShifts: number;
  findings: VlmVisualFinding[];
}

function boxArea(box: BoundingBox): number {
  return Math.max(0, box.width) * Math.max(0, box.height);
}

function clipBoxToViewport(
  box: BoundingBox,
  viewport: { width: number; height: number }
): BoundingBox {
  const left = Math.max(0, box.x);
  const top = Math.max(0, box.y);
  const right = Math.min(viewport.width, box.x + Math.max(0, box.width));
  const bottom = Math.min(viewport.height, box.y + Math.max(0, box.height));
  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

function unionArea(a: BoundingBox, b: BoundingBox): number {
  const areaA = boxArea(a);
  const areaB = boxArea(b);
  if (areaA === 0 && areaB === 0) {
    return 0;
  }
  const interLeft = Math.max(a.x, b.x);
  const interTop = Math.max(a.y, b.y);
  const interRight = Math.min(a.x + a.width, b.x + b.width);
  const interBottom = Math.min(a.y + a.height, b.y + b.height);
  const interW = Math.max(0, interRight - interLeft);
  const interH = Math.max(0, interBottom - interTop);
  return areaA + areaB - interW * interH;
}

/**
 * Detects pairwise bounding-box collisions among rendered UI elements and produces
 * structured `element-overlap` findings for the VLM evaluator.
 */
export function detectBoundingBoxOverlaps(
  elements: LayoutElementBox[],
  options: OverlapDetectionOptions = {}
): OverlapDetectionResult {
  const minOverlapPx = options.minOverlapPx ?? 1;
  const criticalOverlapRatio = options.criticalOverlapRatio ?? 0.35;

  const overlaps: BoundingBoxOverlap[] = [];
  const findings: VlmVisualFinding[] = [];

  for (let i = 0; i < elements.length; i += 1) {
    const first = elements[i];
    const firstArea = boxArea(first.box);
    if (firstArea <= 0) {
      continue;
    }

    for (let j = i + 1; j < elements.length; j += 1) {
      const second = elements[j];
      const secondArea = boxArea(second.box);
      if (secondArea <= 0) {
        continue;
      }

      const overlapWidth =
        Math.min(first.box.x + first.box.width, second.box.x + second.box.width) -
        Math.max(first.box.x, second.box.x);
      const overlapHeight =
        Math.min(first.box.y + first.box.height, second.box.y + second.box.height) -
        Math.max(first.box.y, second.box.y);

      if (overlapWidth < minOverlapPx || overlapHeight < minOverlapPx) {
        continue;
      }

      const overlapArea = overlapWidth * overlapHeight;
      const overlapRatio = Math.min(1, overlapArea / Math.min(firstArea, secondArea));
      const overlap: BoundingBoxOverlap = {
        first,
        second,
        overlapWidth,
        overlapHeight,
        overlapArea,
        overlapRatio,
      };
      overlaps.push(overlap);

      const firstName = first.label ?? first.selector;
      const secondName = second.label ?? second.selector;
      const severity = overlapRatio >= criticalOverlapRatio ? 'critical' : 'major';

      findings.push({
        id: `VLM-BBOX-OVERLAP-${findings.length + 1}`,
        severity,
        category: 'element-overlap',
        description: `Bounding boxes for "${firstName}" and "${secondName}" overlap by ${Math.round(overlapWidth)}x${Math.round(overlapHeight)}px (${Math.round(overlapRatio * 100)}% of smaller element).`,
        selectorHint: `${first.selector}, ${second.selector}`,
        confidence: 0.97,
      });
    }
  }

  return { overlaps, findings };
}

/**
 * Computes Web Vitals Cumulative Layout Shift (CLS) from recorded shift samples.
 * Entries with `hadRecentInput: true` are excluded per the Layout Instability API spec.
 */
export function computeClsScore(
  shifts: LayoutShiftSample[],
  viewport: { width: number; height: number }
): { score: number; countedShifts: number; ignoredRecentInputShifts: number } {
  const viewportArea = Math.max(1, viewport.width * viewport.height);
  const maxViewportDim = Math.max(1, viewport.width, viewport.height);

  let total = 0;
  let countedShifts = 0;
  let ignoredRecentInputShifts = 0;

  for (const sample of shifts) {
    if (sample.hadRecentInput) {
      ignoredRecentInputShifts += 1;
      continue;
    }

    countedShifts += 1;
    if (sample.clsContribution !== undefined) {
      total += Math.max(0, sample.clsContribution);
      continue;
    }

    let impactFraction = sample.impactFraction;
    if (impactFraction === undefined) {
      const clippedBefore = clipBoxToViewport(sample.before, viewport);
      const clippedAfter = clipBoxToViewport(sample.after, viewport);
      impactFraction = Math.min(1, unionArea(clippedBefore, clippedAfter) / viewportArea);
    }

    let distanceFraction = sample.distanceFraction;
    if (distanceFraction === undefined) {
      const dx = Math.abs(sample.after.x - sample.before.x);
      const dy = Math.abs(sample.after.y - sample.before.y);
      distanceFraction = Math.min(1, Math.max(dx, dy) / maxViewportDim);
    }

    total += Math.max(0, impactFraction) * Math.max(0, distanceFraction);
  }

  return {
    score: Number(total.toFixed(4)),
    countedShifts,
    ignoredRecentInputShifts,
  };
}

export function classifyClsScore(
  clsScore: number,
  goodThreshold = 0.1,
  poorThreshold = 0.25
): ClsRating {
  if (clsScore <= goodThreshold) {
    return 'good';
  }
  if (clsScore <= poorThreshold) {
    return 'needs-improvement';
  }
  return 'poor';
}

/**
 * Evaluates layout stability and produces CLS rating, 0-100 stability score, and findings.
 */
export function evaluateLayoutShift(
  input: LayoutShiftEvaluationInput
): LayoutShiftEvaluationResult {
  const goodThreshold = input.goodThreshold ?? 0.1;
  const poorThreshold = input.poorThreshold ?? 0.25;

  let clsScore = input.clsScore ?? 0;
  let countedShifts = 0;
  let ignoredRecentInputShifts = 0;

  if (input.shifts && input.shifts.length > 0) {
    const computed = computeClsScore(input.shifts, input.viewport);
    countedShifts = computed.countedShifts;
    ignoredRecentInputShifts = computed.ignoredRecentInputShifts;
    if (input.clsScore === undefined) {
      clsScore = computed.score;
    }
  } else {
    clsScore = Number(Math.max(0, clsScore).toFixed(4));
  }

  const rating = classifyClsScore(clsScore, goodThreshold, poorThreshold);
  const stabilityScore = Math.max(0, Math.min(100, Math.round(100 - clsScore * 200)));
  const findings: VlmVisualFinding[] = [];

  if (rating === 'needs-improvement') {
    const primarySelector =
      input.shifts?.find((s) => !s.hadRecentInput)?.selector ?? 'main';
    findings.push({
      id: 'VLM-CLS-WARN',
      severity: 'major',
      category: 'layout-shift',
      description: `Cumulative Layout Shift (CLS) is ${clsScore.toFixed(3)}, exceeding the good threshold (${goodThreshold}).`,
      selectorHint: primarySelector,
      confidence: 0.96,
    });
  } else if (rating === 'poor') {
    const primarySelector =
      input.shifts?.find((s) => !s.hadRecentInput)?.selector ?? 'main';
    findings.push({
      id: 'VLM-CLS-CRITICAL',
      severity: 'critical',
      category: 'layout-shift',
      description: `Severe Cumulative Layout Shift (CLS) of ${clsScore.toFixed(3)} exceeds poor threshold (${poorThreshold}), indicating jarring post-render layout jumps.`,
      selectorHint: primarySelector,
      confidence: 0.99,
    });
  }

  return {
    clsScore,
    rating,
    stabilityScore,
    countedShifts,
    ignoredRecentInputShifts,
    findings,
  };
}
