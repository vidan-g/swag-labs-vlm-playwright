import {
  ResponsiveOverflowSummary,
  SwagLabsPersona,
  ViewportProfile,
  ViewportProfileName,
  VlmEvaluationResult,
  VlmProvider,
  VlmVisualFinding,
  LayoutElementBox,
} from './types.js';

export const VIEWPORT_PROFILES: Record<ViewportProfileName, ViewportProfile> = {
  mobile: {
    name: 'mobile',
    label: 'Mobile (iPhone)',
    width: 375,
    height: 812,
    isMobile: true,
  },
  tablet: {
    name: 'tablet',
    label: 'Tablet (iPad)',
    width: 768,
    height: 1024,
    isMobile: true,
  },
  desktop: {
    name: 'desktop',
    label: 'Desktop',
    width: 1440,
    height: 900,
    isMobile: false,
  },
};

export const RESPONSIVE_MATRIX_VIEWPORTS: ViewportProfile[] = [
  VIEWPORT_PROFILES.mobile,
  VIEWPORT_PROFILES.tablet,
  VIEWPORT_PROFILES.desktop,
];

export interface ResponsiveOverflowInput {
  viewport: { width: number; height: number };
  documentScrollWidth?: number;
  documentClientWidth?: number;
  layoutElements?: LayoutElementBox[];
  /** Allowed rounding tolerance in px before reporting overflow (default 1). */
  tolerancePx?: number;
  /** Overflow in px at or above which severity escalates to critical (default 24). */
  criticalOverflowPx?: number;
}

export interface ElementViewportOverflow {
  selector: string;
  label?: string;
  edge: 'left' | 'right' | 'both';
  overflowLeftPx: number;
  overflowRightPx: number;
  maxOverflowPx: number;
}

export interface ResponsiveOverflowResult {
  viewportProfile: ViewportProfile;
  hasOverflow: boolean;
  horizontalOverflowPx: number;
  overflowingElements: ElementViewportOverflow[];
  summary: ResponsiveOverflowSummary;
  findings: VlmVisualFinding[];
}

export interface ResponsiveMatrixEntry {
  profile: ViewportProfile;
  result: VlmEvaluationResult;
}

export interface ResponsiveMatrixReport {
  persona: SwagLabsPersona;
  route: string;
  provider: VlmProvider;
  passed: boolean;
  overallScore: number;
  viewportsEvaluated: number;
  failedViewports: ViewportProfileName[];
  entries: ResponsiveMatrixEntry[];
  evaluatedAt: string;
}

/**
 * Classifies an arbitrary viewport dimension into mobile, tablet, or desktop profile.
 */
export function classifyViewport(viewport: {
  width: number;
  height: number;
}): ViewportProfile {
  if (viewport.width <= 480) {
    return {
      ...VIEWPORT_PROFILES.mobile,
      width: viewport.width,
      height: viewport.height,
    };
  }
  if (viewport.width <= 1024) {
    return {
      ...VIEWPORT_PROFILES.tablet,
      width: viewport.width,
      height: viewport.height,
    };
  }
  return {
    ...VIEWPORT_PROFILES.desktop,
    width: viewport.width,
    height: viewport.height,
  };
}

/**
 * Parses a CLI viewport flag such as `mobile`, `tablet`, `desktop`, or `375x812`.
 */
export function parseViewportArg(value?: string): ViewportProfile {
  if (!value) {
    return VIEWPORT_PROFILES.desktop;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === 'mobile' || normalized === 'iphone') {
    return VIEWPORT_PROFILES.mobile;
  }
  if (normalized === 'tablet' || normalized === 'ipad') {
    return VIEWPORT_PROFILES.tablet;
  }
  if (normalized === 'desktop') {
    return VIEWPORT_PROFILES.desktop;
  }

  const match = /^(\d+)x(\d+)$/.exec(normalized);
  if (match) {
    const width = Number(match[1]);
    const height = Number(match[2]);
    if (width > 0 && height > 0) {
      return classifyViewport({ width, height });
    }
  }

  throw new Error(
    `Invalid viewport "${value}". Expected mobile, tablet, desktop, or <width>x<height>.`
  );
}

/**
 * Builds a viewport-aware VLM evaluation rubric tailored to mobile, tablet, or desktop breakpoints.
 */
export function buildViewportRubric(
  viewport: { width: number; height: number },
  customRubric?: string[]
): string[] {
  if (customRubric && customRubric.length > 0) {
    return customRubric;
  }

  const profile = classifyViewport(viewport);
  const commonRules = [
    'Verify all product catalog thumbnails match their product titles and are not placeholder/404 images.',
    'Verify all "Add to Cart" CTA buttons align horizontally within their product cards and do not overlap prices.',
    'Evaluate post-render layout stability (Cumulative Layout Shift <= 0.1).',
  ];

  if (profile.name === 'mobile') {
    return [
      ...commonRules,
      `Verify single-column stacked product cards fit within ${viewport.width}px mobile width with zero horizontal page scroll.`,
      'Verify mobile burger menu button and shopping cart badge do not clip or collide in the top header.',
      'Verify CTA buttons and price tags remain unobstructed and tap-friendly without overflowing card bounds.',
    ];
  }

  if (profile.name === 'tablet') {
    return [
      ...commonRules,
      `Verify 2-column tablet catalog grid maintains balanced gutters and zero horizontal overflow at ${viewport.width}px width.`,
      'Verify secondary header sort dropdown and product descriptions wrap cleanly without clipping or overlapping.',
    ];
  }

  return [
    ...commonRules,
    `Verify multi-column desktop catalog grid aligns evenly within ${viewport.width}px viewport width with consistent card heights and zero horizontal overflow.`,
    'Check top navigation, shopping cart icon, and pricebars for bounding-box overlap or clipping.',
  ];
}

/**
 * Detects horizontal document overflow and per-element viewport boundary clipping.
 */
export function detectResponsiveOverflow(
  input: ResponsiveOverflowInput
): ResponsiveOverflowResult {
  const tolerancePx = input.tolerancePx ?? 1;
  const criticalOverflowPx = input.criticalOverflowPx ?? 24;
  const viewportProfile = classifyViewport(input.viewport);
  const clientWidth = input.documentClientWidth ?? input.viewport.width;

  const findings: VlmVisualFinding[] = [];
  const overflowingElements: ElementViewportOverflow[] = [];

  let docOverflowPx = 0;
  if (input.documentScrollWidth !== undefined) {
    const rawOverflow = Math.max(0, input.documentScrollWidth - clientWidth);
    if (rawOverflow > tolerancePx) {
      docOverflowPx = Number(rawOverflow.toFixed(2));
      findings.push({
        id: 'VLM-RESP-DOC-OVERFLOW',
        severity: rawOverflow >= criticalOverflowPx ? 'critical' : 'major',
        category: 'responsive-overflow',
        description: `Document scrollWidth (${input.documentScrollWidth}px) exceeds ${viewportProfile.label} viewport width (${clientWidth}px) by ${Math.round(rawOverflow)}px, causing horizontal overflow.`,
        selectorHint: 'html, body',
        confidence: 0.98,
      });
    }
  }

  let maxElementOverflowPx = 0;
  for (const element of input.layoutElements ?? []) {
    if (element.box.width <= 0 || element.box.height <= 0) {
      continue;
    }

    const overflowLeftPx = Math.max(0, -element.box.x);
    const overflowRightPx = Math.max(
      0,
      element.box.x + element.box.width - input.viewport.width
    );
    const maxOverflowPx = Math.max(overflowLeftPx, overflowRightPx);

    if (maxOverflowPx <= tolerancePx) {
      continue;
    }

    const edge: ElementViewportOverflow['edge'] =
      overflowLeftPx > tolerancePx && overflowRightPx > tolerancePx
        ? 'both'
        : overflowLeftPx > tolerancePx
          ? 'left'
          : 'right';

    maxElementOverflowPx = Math.max(maxElementOverflowPx, maxOverflowPx);
    overflowingElements.push({
      selector: element.selector,
      label: element.label,
      edge,
      overflowLeftPx: Number(overflowLeftPx.toFixed(2)),
      overflowRightPx: Number(overflowRightPx.toFixed(2)),
      maxOverflowPx: Number(maxOverflowPx.toFixed(2)),
    });

    const elementName = element.label ?? element.selector;
    findings.push({
      id: `VLM-RESP-EL-OVERFLOW-${overflowingElements.length}`,
      severity: maxOverflowPx >= criticalOverflowPx ? 'critical' : 'major',
      category: 'responsive-overflow',
      description: `Element "${elementName}" overflows the ${viewportProfile.label} (${input.viewport.width}x${input.viewport.height}) ${edge} boundary by ${Math.round(maxOverflowPx)}px.`,
      selectorHint: element.selector,
      confidence: 0.96,
    });
  }

  const horizontalOverflowPx = Number(
    Math.max(docOverflowPx, maxElementOverflowPx).toFixed(2)
  );
  const hasOverflow = findings.length > 0;

  return {
    viewportProfile,
    hasOverflow,
    horizontalOverflowPx,
    overflowingElements,
    summary: {
      profile: viewportProfile.name,
      hasOverflow,
      horizontalOverflowPx,
      overflowingElementCount: overflowingElements.length,
    },
    findings,
  };
}

/**
 * Aggregates individual viewport evaluation results into a ResponsiveMatrixReport.
 */
export function buildResponsiveMatrixReport(params: {
  persona: SwagLabsPersona;
  route: string;
  provider: VlmProvider;
  entries: ResponsiveMatrixEntry[];
}): ResponsiveMatrixReport {
  const { persona, route, provider, entries } = params;
  const failedViewports = entries
    .filter((entry) => !entry.result.passed)
    .map((entry) => entry.profile.name);

  const overallScore =
    entries.length === 0
      ? 0
      : Math.round(
          entries.reduce((sum, entry) => sum + entry.result.score, 0) /
            entries.length
        );

  return {
    persona,
    route,
    provider,
    passed: failedViewports.length === 0 && entries.length > 0,
    overallScore,
    viewportsEvaluated: entries.length,
    failedViewports,
    entries,
    evaluatedAt: new Date().toISOString(),
  };
}
