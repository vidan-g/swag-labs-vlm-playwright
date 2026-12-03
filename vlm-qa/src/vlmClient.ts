import {
  detectBoundingBoxOverlaps,
  evaluateLayoutShift,
} from './layoutShiftDetector.js';
import {
  RESPONSIVE_MATRIX_VIEWPORTS,
  ResponsiveMatrixEntry,
  ResponsiveMatrixReport,
  buildResponsiveMatrixReport,
  buildViewportRubric,
  classifyViewport,
  detectResponsiveOverflow,
} from './responsiveMatrix.js';
import {
  DomVisualTelemetry,
  SwagLabsPersona,
  ViewportProfile,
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
  const isCompactViewport = viewport.width <= 768;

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
      documentScrollWidth: viewport.width,
      documentClientWidth: viewport.width,
      clsScore: 0,
    };
  }

  if (persona === 'visual_user') {
    const ctaX = isCompactViewport ? viewport.width - 96 : 96;
    const priceX = isCompactViewport ? viewport.width - 130 : 40;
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
      documentScrollWidth: isCompactViewport ? viewport.width + 44 : viewport.width,
      documentClientWidth: viewport.width,
      layoutElements: [
        {
          selector: '.inventory_item_price',
          label: 'Backpack price tag',
          box: { x: priceX, y: 310, width: 80, height: 24 },
        },
        {
          selector: '[data-test="add-to-cart-sauce-labs-backpack"]',
          label: 'Backpack Add to Cart CTA',
          box: { x: ctaX, y: 312, width: 130, height: 36 },
        },
      ],
      layoutShifts: [
        {
          selector: '.inventory_list',
          before: { x: 20, y: 120, width: Math.max(300, viewport.width - 40), height: 600 },
          after: { x: 20, y: 240, width: Math.max(300, viewport.width - 40), height: 600 },
          impactFraction: 0.72,
          distanceFraction: 0.2,
        },
      ],
    };
  }

  const ctaX = Math.min(200, Math.max(120, viewport.width - 150));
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
    documentScrollWidth: viewport.width,
    documentClientWidth: viewport.width,
    layoutElements: [
      {
        selector: '.inventory_item_price',
        label: 'Backpack price tag',
        box: { x: 24, y: 310, width: 65, height: 24 },
      },
      {
        selector: '[data-test="add-to-cart-sauce-labs-backpack"]',
        label: 'Backpack Add to Cart CTA',
        box: { x: ctaX, y: 304, width: 130, height: 36 },
      },
    ],
    clsScore: 0,
  };
}

/**
 * Builds the system prompt used when querying a live Vision-Language Model (Gemini or OpenAI Vision).
 */
export function buildVlmSystemPrompt(req: VlmInspectionRequest): string {
  const profile = classifyViewport(req.telemetry.viewport);
  const rubricLines = buildViewportRubric(req.telemetry.viewport, req.rubric)
    .map((rule, i) => `${i + 1}. ${rule}`)
    .join('\n');

  return [
    'You are an automated Vision-Language Model (VLM) Visual QA Inspector for an e-commerce web application.',
    `Target Route: ${req.telemetry.route}`,
    `Viewport: ${req.telemetry.viewport.width}x${req.telemetry.viewport.height} (${profile.label})`,
    `Breakpoint Profile: ${profile.name}`,
    'Visual Evaluation Rubric:',
    rubricLines,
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

  // 6. Evaluate responsive horizontal overflow and viewport clipping
  const overflowEval = detectResponsiveOverflow({
    viewport: telemetry.viewport,
    documentScrollWidth: telemetry.documentScrollWidth,
    documentClientWidth: telemetry.documentClientWidth,
    layoutElements: telemetry.layoutElements,
  });
  findings.push(...overflowEval.findings);

  const totalPenalty = findings.reduce(
    (sum, f) => sum + SEVERITY_PENALTY[f.severity],
    0
  );
  const score = Math.max(0, 100 - totalPenalty);
  const passed =
    findings.every((f) => f.severity !== 'critical' && f.severity !== 'major') && score >= 85;

  const summary = passed
    ? `Visual QA passed (${score}/100, CLS ${clsEval.clsScore.toFixed(3)}) for persona "${telemetry.persona}" on ${telemetry.route} (${overflowEval.viewportProfile.width}x${overflowEval.viewportProfile.height}).`
    : `Visual QA detected ${findings.length} visual regression(s) (${score}/100, CLS ${clsEval.clsScore.toFixed(3)}) for persona "${telemetry.persona}" on ${telemetry.route} (${overflowEval.viewportProfile.width}x${overflowEval.viewportProfile.height}).`;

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
    viewport: {
      profile: overflowEval.viewportProfile.name,
      label: overflowEval.viewportProfile.label,
      width: telemetry.viewport.width,
      height: telemetry.viewport.height,
    },
    responsive: overflowEval.summary,
    evaluatedAt: new Date().toISOString(),
  };
}

export interface ResponsiveMatrixOptions {
  persona: SwagLabsPersona;
  route?: string;
  provider?: VlmProvider;
  viewports?: ViewportProfile[];
  rubric?: string[];
  telemetryForViewport?: (viewport: ViewportProfile) => DomVisualTelemetry;
}

/**
 * Evaluates a Swag Labs persona across mobile (375x812), tablet (768x1024),
 * and desktop (1440x900) viewports and returns an aggregated ResponsiveMatrixReport.
 */
export async function evaluateResponsiveMatrix(
  options: ResponsiveMatrixOptions
): Promise<ResponsiveMatrixReport> {
  const route = options.route ?? '/inventory.html';
  const provider = options.provider ?? 'heuristic-ci';
  const viewports = options.viewports ?? RESPONSIVE_MATRIX_VIEWPORTS;
  const entries: ResponsiveMatrixEntry[] = [];

  for (const profile of viewports) {
    const telemetry = options.telemetryForViewport
      ? options.telemetryForViewport(profile)
      : buildPersonaTelemetry(options.persona, route, {
          width: profile.width,
          height: profile.height,
        });

    const result = await evaluateVisualQuality(
      {
        telemetry,
        rubric: options.rubric,
      },
      provider
    );
    entries.push({ profile, result });
  }

  return buildResponsiveMatrixReport({
    persona: options.persona,
    route,
    provider,
    entries,
  });
}

