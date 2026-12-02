import {
  detectBoundingBoxOverlaps,
  evaluateLayoutShift,
} from './layoutShiftDetector.js';
import {
  DomVisualTelemetry,
  SwagLabsPersona,
  VlmEvaluationResult,
  VlmInspectionRequest,
  VlmProvider,
  VlmVisualFinding,
} from './types.js';

const SEVERITY_PENALTY = {
  critical: 35,
  major: 20,
  minor: 8,
} as const;

/**
 * Generates realistic Swag Labs DOM & visual telemetry for each built-in test persona,
 * reflecting the actual defects injected by Swag Labs (`src/utils/Constants.js`).
 */
export function buildPersonaTelemetry(
  persona: SwagLabsPersona,
  route = '/inventory.html',
  viewport = { width: 1440, height: 900 }
): DomVisualTelemetry {
  if (persona === 'problem_user') {
    return {
      route,
      persona,
      viewport,
      productImages: [
        {
          title: 'Sauce Labs Backpack',
          src: '/static/media/sl-404.168b1cce.jpg',
          naturalWidth: 1200,
          naturalHeight: 1500,
        },
        {
          title: 'Sauce Labs Bike Light',
          src: '/static/media/sl-404.168b1cce.jpg',
          naturalWidth: 1200,
          naturalHeight: 1500,
        },
      ],
      misalignedButtons: [],
      overlappingHeaderIcons: false,
      clsScore: 0,
    };
  }

  if (persona === 'visual_user') {
    return {
      route,
      persona,
      viewport,
      productImages: [
        {
          title: 'Sauce Labs Backpack',
          src: '/static/media/sl-404.168b1cce.jpg',
          naturalWidth: 1200,
          naturalHeight: 1500,
        },
        {
          title: 'Sauce Labs Bike Light',
          src: '/static/media/bike-light-1200x1500.jpg',
          naturalWidth: 1200,
          naturalHeight: 1500,
        },
      ],
      misalignedButtons: [
        {
          selector: '[data-test="add-to-cart-sauce-labs-backpack"]',
          offsetDeltaPx: 24,
          classList: ['btn', 'btn_primary', 'btn_Visual_failure'],
        },
      ],
      overlappingHeaderIcons: true,
      layoutElements: [
        {
          selector: '.inventory_item_price',
          label: 'Backpack price tag',
          box: { x: 40, y: 310, width: 80, height: 24 },
        },
        {
          selector: '[data-test="add-to-cart-sauce-labs-backpack"]',
          label: 'Backpack Add to Cart CTA',
          box: { x: 96, y: 312, width: 130, height: 36 },
        },
      ],
      layoutShifts: [
        {
          selector: '.inventory_list',
          before: { x: 20, y: 120, width: 1400, height: 600 },
          after: { x: 20, y: 240, width: 1400, height: 600 },
          impactFraction: 0.72,
          distanceFraction: 0.2,
        },
      ],
    };
  }

  return {
    route,
    persona,
    viewport,
    productImages: [
      {
        title: 'Sauce Labs Backpack',
        src: '/static/media/sauce-backpack-1200x1500.jpg',
        naturalWidth: 1200,
        naturalHeight: 1500,
      },
      {
        title: 'Sauce Labs Bike Light',
        src: '/static/media/bike-light-1200x1500.jpg',
        naturalWidth: 1200,
        naturalHeight: 1500,
      },
    ],
    misalignedButtons: [],
    overlappingHeaderIcons: false,
    layoutElements: [
      {
        selector: '.inventory_item_price',
        label: 'Backpack price tag',
        box: { x: 40, y: 310, width: 65, height: 24 },
      },
      {
        selector: '[data-test="add-to-cart-sauce-labs-backpack"]',
        label: 'Backpack Add to Cart CTA',
        box: { x: 200, y: 304, width: 130, height: 36 },
      },
    ],
    clsScore: 0,
  };
}

/**
 * Builds the system prompt used when querying a live Vision-Language Model (Gemini or OpenAI Vision).
 */
export function buildVlmSystemPrompt(req: VlmInspectionRequest): string {
  const customRubric =
    req.rubric && req.rubric.length > 0
      ? req.rubric.map((r, i) => `${i + 1}. ${r}`).join('\n')
      : [
          '1. Verify all product catalog thumbnails match their product titles and are not placeholder/404 images.',
          '2. Verify all "Add to Cart" CTA buttons align horizontally within their product cards.',
          '3. Check top navigation, shopping cart icon, and pricebars for bounding-box overlap or clipping.',
          '4. Evaluate post-render layout stability (Cumulative Layout Shift <= 0.1).',
        ].join('\n');

  return [
    'You are an automated Vision-Language Model (VLM) Visual QA Inspector for an e-commerce web application.',
    `Target Route: ${req.telemetry.route}`,
    `Viewport: ${req.telemetry.viewport.width}x${req.telemetry.viewport.height}`,
    'Visual Evaluation Rubric:',
    customRubric,
    'Return structured JSON findings with severity (critical|major|minor), category, description, and selectorHint.',
  ].join('\n');
}

/**
 * Evaluates visual telemetry and/or VLM findings to produce a deterministic VlmEvaluationResult.
 */
export async function evaluateVisualQuality(
  req: VlmInspectionRequest,
  provider: VlmProvider = 'heuristic-ci'
): Promise<VlmEvaluationResult> {
  const findings: VlmVisualFinding[] = [];
  const { telemetry } = req;

  // 1. Detect duplicate or 404/placeholder product thumbnails
  const imageSrcCounts = new Map<string, number>();
  for (const img of telemetry.productImages) {
    imageSrcCounts.set(img.src, (imageSrcCounts.get(img.src) ?? 0) + 1);
    if (img.src.includes('sl-404') || img.naturalWidth === 0) {
      findings.push({
        id: `VLM-IMG-404-${findings.length + 1}`,
        severity: 'critical',
        category: 'broken-image',
        description: `Product card "${img.title}" renders a fallback 404/dog placeholder image (${img.src}) instead of the actual product photo.`,
        selectorHint: `.inventory_item_img img[alt="${img.title}"]`,
        confidence: 0.98,
      });
    }
  }

  for (const [src, count] of imageSrcCounts.entries()) {
    if (count > 1 && !src.includes('sl-404')) {
      findings.push({
        id: `VLM-IMG-DUP-${findings.length + 1}`,
        severity: 'major',
        category: 'broken-image',
        description: `Identical image asset (${src}) repeated across ${count} distinct product cards.`,
        selectorHint: '.inventory_item_img',
        confidence: 0.94,
      });
    }
  }

  // 2. Detect misaligned CTA buttons
  for (const btn of telemetry.misalignedButtons) {
    if (Math.abs(btn.offsetDeltaPx) >= 8 || btn.classList.some((c) => /visual|align/i.test(c))) {
      findings.push({
        id: `VLM-LAYOUT-CTA-${findings.length + 1}`,
        severity: 'major',
        category: 'layout-misalignment',
        description: `CTA button "${btn.selector}" is shifted by ${btn.offsetDeltaPx}px from baseline card grid alignment.`,
        selectorHint: btn.selector,
        confidence: 0.95,
      });
    }
  }

  // 3. Detect overlapping header / cart icon
  if (telemetry.overlappingHeaderIcons) {
    findings.push({
      id: `VLM-OVERLAP-HDR-${findings.length + 1}`,
      severity: 'major',
      category: 'element-overlap',
      description: 'Shopping cart badge overlaps or shifts out of the primary header container.',
      selectorHint: '#shopping_cart_container',
      confidence: 0.92,
    });
  }

  // 4. Detect pairwise bounding-box overlaps across tracked UI elements
  let bboxOverlapCount = 0;
  if (telemetry.layoutElements && telemetry.layoutElements.length > 1) {
    const overlapResult = detectBoundingBoxOverlaps(telemetry.layoutElements);
    bboxOverlapCount = overlapResult.overlaps.length;
    findings.push(...overlapResult.findings);
  }

  // 5. Evaluate Cumulative Layout Shift (CLS)
  const clsEval = evaluateLayoutShift({
    shifts: telemetry.layoutShifts,
    clsScore: telemetry.clsScore,
    viewport: telemetry.viewport,
  });
  findings.push(...clsEval.findings);

  const totalPenalty = findings.reduce(
    (sum, f) => sum + SEVERITY_PENALTY[f.severity],
    0
  );
  const score = Math.max(0, 100 - totalPenalty);
  const passed =
    findings.every((f) => f.severity !== 'critical' && f.severity !== 'major') && score >= 85;

  const summary = passed
    ? `Visual QA passed (${score}/100, CLS ${clsEval.clsScore.toFixed(3)}) for persona "${telemetry.persona}" on ${telemetry.route}.`
    : `Visual QA detected ${findings.length} visual regression(s) (${score}/100, CLS ${clsEval.clsScore.toFixed(3)}) for persona "${telemetry.persona}" on ${telemetry.route}.`;

  return {
    passed,
    score,
    provider,
    persona: telemetry.persona,
    route: telemetry.route,
    summary,
    findings,
    cls: {
      score: clsEval.clsScore,
      rating: clsEval.rating,
      overlapCount: bboxOverlapCount + (telemetry.overlappingHeaderIcons ? 1 : 0),
    },
    evaluatedAt: new Date().toISOString(),
  };
}

