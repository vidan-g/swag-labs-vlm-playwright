import { AxeBuilder } from '@axe-core/playwright';
import {
  AccessibilityAuditSummary,
  AxeViolationInput,
  ContrastSample,
  DomVisualTelemetry,
  FindingCategory,
  FindingSeverity,
  VisualHierarchySample,
  VlmVisualFinding,
  WcagImpact,
} from './types.js';

export type AxePlaywrightPage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
export type AxeAuditResults = Awaited<ReturnType<AxeBuilder['analyze']>>;

export const WCAG_21_AA_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] as const;

export interface AxeRunOptions {
  tags?: string[];
  include?: string[];
  exclude?: string[];
  disabledRules?: string[];
}

export interface ContrastCheckResult {
  selector: string;
  label?: string;
  foregroundHex: string;
  backgroundHex: string;
  fontSizePx: number;
  isLargeText: boolean;
  ratio: number;
  minRequiredRatio: number;
  passed: boolean;
}

export interface AccessibilityEvaluationInput {
  axeViolations?: AxeViolationInput[];
  contrastSamples?: ContrastSample[];
  visualHierarchy?: VisualHierarchySample;
}

export interface AccessibilityEvaluationResult {
  summary: AccessibilityAuditSummary;
  contrastResults: ContrastCheckResult[];
  hierarchyIssues: string[];
  findings: VlmVisualFinding[];
}

const IMPACT_SEVERITY_MAP: Record<WcagImpact, FindingSeverity> = {
  critical: 'critical',
  serious: 'major',
  moderate: 'minor',
  minor: 'minor',
};

const A11Y_SEVERITY_PENALTY: Record<FindingSeverity, number> = {
  critical: 30,
  major: 15,
  minor: 6,
};

/**
 * Parses a `#RGB` or `#RRGGBB` hex color string into 8-bit RGB channels.
 */
export function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const normalized = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(normalized)) {
    return {
      r: parseInt(normalized[0] + normalized[0], 16),
      g: parseInt(normalized[1] + normalized[1], 16),
      b: parseInt(normalized[2] + normalized[2], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(normalized)) {
    return {
      r: parseInt(normalized.slice(0, 2), 16),
      g: parseInt(normalized.slice(2, 4), 16),
      b: parseInt(normalized.slice(4, 6), 16),
    };
  }
  throw new Error(`Invalid hex color "${hex}". Expected #RGB or #RRGGBB.`);
}

function linearizeChannel(channel255: number): number {
  const srgb = channel255 / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/**
 * Computes WCAG 2.1 relative luminance in [0, 1] for a hex sRGB color.
 */
export function computeRelativeLuminance(hex: string): number {
  const { r, g, b } = parseHexColor(hex);
  return (
    0.2126 * linearizeChannel(r) +
    0.7152 * linearizeChannel(g) +
    0.0722 * linearizeChannel(b)
  );
}

/**
 * Computes WCAG 2.1 contrast ratio in [1, 21] between foreground and background hex colors.
 */
export function computeContrastRatio(
  foregroundHex: string,
  backgroundHex: string
): number {
  const lumA = computeRelativeLuminance(foregroundHex);
  const lumB = computeRelativeLuminance(backgroundHex);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

/**
 * Determines whether text qualifies as "large text" under WCAG 2.1 SC 1.4.3
 * (>= 24px regular, or >= 18.66px bold / weight >= 700).
 */
export function isLargeText(
  fontSizePx: number,
  fontWeight?: number | string
): boolean {
  const numericWeight =
    typeof fontWeight === 'number'
      ? fontWeight
      : fontWeight === 'bold' || fontWeight === 'bolder'
        ? 700
        : Number(fontWeight ?? 400);

  const isBold = Number.isFinite(numericWeight) && numericWeight >= 700;
  return fontSizePx >= 24 || (isBold && fontSizePx >= 18.66);
}

/**
 * Evaluates foreground/background contrast pairs against WCAG 2.1 AA thresholds
 * (4.5:1 normal text, 3.0:1 large text).
 */
export function evaluateContrastSamples(samples: ContrastSample[]): {
  results: ContrastCheckResult[];
  findings: VlmVisualFinding[];
} {
  const results: ContrastCheckResult[] = [];
  const findings: VlmVisualFinding[] = [];

  for (const sample of samples) {
    const ratio = computeContrastRatio(sample.foregroundHex, sample.backgroundHex);
    const large = isLargeText(sample.fontSizePx, sample.fontWeight);
    const minRequiredRatio = large ? 3.0 : 4.5;
    const passed = ratio >= minRequiredRatio;

    results.push({
      selector: sample.selector,
      label: sample.label,
      foregroundHex: sample.foregroundHex,
      backgroundHex: sample.backgroundHex,
      fontSizePx: sample.fontSizePx,
      isLargeText: large,
      ratio,
      minRequiredRatio,
      passed,
    });

    if (!passed) {
      const targetLabel = sample.label ?? sample.selector;
      findings.push({
        id: `VLM-A11Y-CONTRAST-${findings.length + 1}`,
        severity: ratio < 3.0 ? 'critical' : 'major',
        category: 'contrast',
        description: `Insufficient WCAG 2.1 AA color contrast on "${targetLabel}" (${sample.foregroundHex} on ${sample.backgroundHex}): ratio ${ratio}:1 is below ${minRequiredRatio}:1 minimum.`,
        selectorHint: sample.selector,
        confidence: 0.99,
      });
    }
  }

  return { results, findings };
}

/**
 * Evaluates semantic heading structure, landmark presence, and typographic scale hierarchy.
 */
export function evaluateVisualHierarchy(hierarchy?: VisualHierarchySample): {
  issues: string[];
  findings: VlmVisualFinding[];
} {
  if (!hierarchy) {
    return { issues: [], findings: [] };
  }

  const issues: string[] = [];
  const findings: VlmVisualFinding[] = [];

  if (hierarchy.hasLandmarkMain === false) {
    const message = 'Page is missing a semantic <main> landmark region for primary content.';
    issues.push(message);
    findings.push({
      id: 'VLM-A11Y-LANDMARK-MAIN',
      severity: 'major',
      category: 'accessibility',
      description: message,
      selectorHint: 'main, [role="main"]',
      confidence: 0.96,
    });
  }

  const h1Count = hierarchy.headingLevels.filter((level) => level === 1).length;
  if (
    hierarchy.hasSingleH1 === false ||
    (hierarchy.headingLevels.length > 0 && h1Count !== 1)
  ) {
    const message =
      h1Count === 0
        ? 'Visual hierarchy is missing a primary <h1> heading.'
        : `Visual hierarchy defines ${h1Count} <h1> headings; expected exactly 1 primary <h1>.`;
    issues.push(message);
    findings.push({
      id: 'VLM-UX-H1-HIERARCHY',
      severity: 'major',
      category: 'visual-hierarchy',
      description: message,
      selectorHint: 'h1',
      confidence: 0.95,
    });
  }

  for (let i = 1; i < hierarchy.headingLevels.length; i += 1) {
    const prev = hierarchy.headingLevels[i - 1];
    const curr = hierarchy.headingLevels[i];
    if (curr - prev > 1) {
      const message = `Heading hierarchy skips level(s) from <h${prev}> to <h${curr}>.`;
      issues.push(message);
      findings.push({
        id: `VLM-UX-HEADING-SKIP-${i}`,
        severity: 'minor',
        category: 'visual-hierarchy',
        description: message,
        selectorHint: `h${curr}`,
        confidence: 0.93,
      });
    }
  }

  if (
    hierarchy.h1FontSizePx !== undefined &&
    hierarchy.bodyFontSizePx !== undefined &&
    hierarchy.h1FontSizePx <= hierarchy.bodyFontSizePx
  ) {
    const message = `Primary heading size (${hierarchy.h1FontSizePx}px) does not exceed body text (${hierarchy.bodyFontSizePx}px), flattening visual hierarchy.`;
    issues.push(message);
    findings.push({
      id: 'VLM-UX-TYPE-SCALE-H1',
      severity: 'major',
      category: 'visual-hierarchy',
      description: message,
      selectorHint: 'h1',
      confidence: 0.94,
    });
  }

  if (
    hierarchy.primaryCtaFontSizePx !== undefined &&
    hierarchy.bodyFontSizePx !== undefined &&
    hierarchy.primaryCtaFontSizePx < hierarchy.bodyFontSizePx
  ) {
    const message = `Primary CTA text (${hierarchy.primaryCtaFontSizePx}px) is smaller than body copy (${hierarchy.bodyFontSizePx}px).`;
    issues.push(message);
    findings.push({
      id: 'VLM-UX-TYPE-SCALE-CTA',
      severity: 'minor',
      category: 'visual-hierarchy',
      description: message,
      selectorHint: '.btn_primary, .btn_action',
      confidence: 0.9,
    });
  }

  return { issues, findings };
}

function resolveAxeCategory(ruleId: string): FindingCategory {
  if (ruleId.includes('contrast')) {
    return 'contrast';
  }
  if (ruleId === 'heading-order' || ruleId === 'page-has-heading-one') {
    return 'visual-hierarchy';
  }
  return 'accessibility';
}

function formatSelectorHint(target: unknown[] | undefined): string {
  if (!target || target.length === 0) {
    return 'document';
  }
  const first = target[0];
  if (Array.isArray(first)) {
    return first.map(String).join(' ');
  }
  return String(first);
}

/**
 * Maps `@axe-core/playwright` (`axe-core`) WCAG violations into unified VLM visual findings.
 */
export function mapAxeViolationsToFindings(
  violations: AxeViolationInput[]
): VlmVisualFinding[] {
  return violations.map((violation, index) => {
    const impact: WcagImpact = violation.impact ?? 'moderate';
    const severity = IMPACT_SEVERITY_MAP[impact];
    const selectorHint = formatSelectorHint(violation.nodes[0]?.target);
    const nodeCount = violation.nodes.length;

    return {
      id: `AXE-${violation.id.toUpperCase()}-${index + 1}`,
      severity,
      category: resolveAxeCategory(violation.id),
      description: `WCAG [${violation.id}] (${impact}, ${nodeCount} node${nodeCount === 1 ? '' : 's'}): ${violation.help}.`,
      selectorHint,
      confidence: 0.99,
    };
  });
}

/**
 * Combines Axe-Core WCAG 2.1 AA violations with visual contrast and typographic hierarchy checks.
 */
export function evaluateAccessibilityAndUx(
  input: AccessibilityEvaluationInput
): AccessibilityEvaluationResult {
  const axeViolations = input.axeViolations ?? [];
  const axeFindings = mapAxeViolationsToFindings(axeViolations);
  const contrastEval = evaluateContrastSamples(input.contrastSamples ?? []);
  const hierarchyEval = evaluateVisualHierarchy(input.visualHierarchy);

  const findings = [
    ...axeFindings,
    ...contrastEval.findings,
    ...hierarchyEval.findings,
  ];

  let criticalCount = 0;
  let seriousCount = 0;
  let moderateCount = 0;
  let minorCount = 0;

  for (const violation of axeViolations) {
    const impact = violation.impact ?? 'moderate';
    if (impact === 'critical') criticalCount += 1;
    else if (impact === 'serious') seriousCount += 1;
    else if (impact === 'moderate') moderateCount += 1;
    else minorCount += 1;
  }

  const penalty = findings.reduce(
    (sum, finding) => sum + A11Y_SEVERITY_PENALTY[finding.severity],
    0
  );

  const summary: AccessibilityAuditSummary = {
    wcagLevel: 'WCAG2.1AA',
    totalViolations: axeViolations.length,
    criticalCount,
    seriousCount,
    moderateCount,
    minorCount,
    contrastFailures: contrastEval.findings.length,
    hierarchyIssues: hierarchyEval.findings.length,
    accessibilityScore: Math.max(0, 100 - penalty),
  };

  return {
    summary,
    contrastResults: contrastEval.results,
    hierarchyIssues: hierarchyEval.issues,
    findings,
  };
}

/**
 * Builds WCAG 2.1 AA and multimodal UX inspection prompt rules for VLM evaluators.
 */
export function buildAccessibilityRubric(viewport?: {
  width: number;
  height: number;
}): string[] {
  const isCompact = viewport ? viewport.width <= 768 : false;
  return [
    'Verify WCAG 2.1 AA text contrast (>= 4.5:1 normal text, >= 3.0:1 large text) across product titles, prices, and CTA buttons.',
    'Verify clear visual hierarchy: single primary heading, sequential heading levels, and dominant CTA button weight over metadata.',
    'Verify semantic landmarks, accessible button names, and meaningful non-empty alt attributes on product thumbnails.',
    isCompact
      ? 'Verify compact-viewport touch targets and focus indicators remain clearly visible without occlusion or clipping.'
      : 'Verify keyboard focus outlines and reading order align logically across the multi-column layout.',
  ];
}

/**
 * Runs `@axe-core/playwright` against a live Playwright Page using WCAG 2.1 AA rules.
 */
export async function runAxeWcagAudit(
  page: AxePlaywrightPage,
  options: AxeRunOptions = {}
): Promise<AxeAuditResults> {
  const tags = options.tags ?? [...WCAG_21_AA_TAGS];
  let builder = new AxeBuilder({ page }).withTags(tags);

  for (const selector of options.include ?? []) {
    builder = builder.include(selector);
  }
  for (const selector of options.exclude ?? []) {
    builder = builder.exclude(selector);
  }
  if (options.disabledRules && options.disabledRules.length > 0) {
    builder = builder.disableRules(options.disabledRules);
  }

  return builder.analyze();
}

/**
 * Extracts computed contrast pairs and heading/landmark hierarchy telemetry from a live Playwright Page.
 */
export async function collectContrastAndHierarchyFromPage(
  page: AxePlaywrightPage
): Promise<{
  contrastSamples: ContrastSample[];
  visualHierarchy: VisualHierarchySample;
}> {
  return page.evaluate(() => {
    const rgbToHex = (colorStr: string): string => {
      const match = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(
        colorStr
      );
      if (!match) {
        return '#ffffff';
      }
      const alpha = match[4] !== undefined ? Number(match[4]) : 1;
      if (alpha === 0) {
        return 'transparent';
      }
      const toHex = (value: string) =>
        Math.max(0, Math.min(255, Number(value)))
          .toString(16)
          .padStart(2, '0');
      return `#${toHex(match[1])}${toHex(match[2])}${toHex(match[3])}`;
    };

    const resolveEffectiveBackground = (el: Element): string => {
      let current: Element | null = el;
      while (current) {
        const bg = rgbToHex(window.getComputedStyle(current).backgroundColor);
        if (bg !== 'transparent') {
          return bg;
        }
        current = current.parentElement;
      }
      return '#ffffff';
    };

    const candidateSelectors = [
      { selector: '.inventory_item_name', label: 'Product Title' },
      { selector: '.inventory_item_price', label: 'Product Price' },
      { selector: '.btn_inventory', label: 'Add to Cart CTA' },
      { selector: '[data-test="login-button"]', label: 'Login Button' },
      { selector: '.title', label: 'Page Header Title' },
    ];

    const contrastSamples: ContrastSample[] = [];
    for (const candidate of candidateSelectors) {
      const el = document.querySelector(candidate.selector);
      if (!el) continue;
      const style = window.getComputedStyle(el);
      const fg = rgbToHex(style.color);
      const bg = resolveEffectiveBackground(el);
      if (fg === 'transparent') continue;
      contrastSamples.push({
        selector: candidate.selector,
        label: candidate.label,
        foregroundHex: fg,
        backgroundHex: bg,
        fontSizePx: parseFloat(style.fontSize) || 14,
        fontWeight: style.fontWeight,
      });
    }

    const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'));
    const headingLevels = headings.map((h) => Number(h.tagName.slice(1)));
    const h1 = document.querySelector('h1');
    const cta = document.querySelector('.btn_primary, .btn_action, .btn_inventory');
    const bodyStyle = window.getComputedStyle(document.body);

    const visualHierarchy: VisualHierarchySample = {
      headingLevels,
      h1FontSizePx: h1 ? parseFloat(window.getComputedStyle(h1).fontSize) : undefined,
      bodyFontSizePx: parseFloat(bodyStyle.fontSize) || 14,
      primaryCtaFontSizePx: cta
        ? parseFloat(window.getComputedStyle(cta).fontSize)
        : undefined,
      hasLandmarkMain: Boolean(document.querySelector('main, [role="main"]')),
      hasSingleH1: headingLevels.filter((lvl) => lvl === 1).length === 1,
    };

    return { contrastSamples, visualHierarchy };
  });
}

/**
 * Runs a full multimodal Playwright + Axe-Core WCAG 2.1 AA + VLM contrast/hierarchy audit
 * on a live page and returns enriched DOM telemetry plus summary and findings.
 */
export async function runMultimodalUxAudit(
  page: AxePlaywrightPage,
  baseTelemetry: DomVisualTelemetry,
  options: AxeRunOptions = {}
): Promise<{
  telemetry: DomVisualTelemetry;
  axeResults: AxeAuditResults;
  summary: AccessibilityAuditSummary;
  findings: VlmVisualFinding[];
}> {
  const [axeResults, uxSignals] = await Promise.all([
    runAxeWcagAudit(page, options),
    collectContrastAndHierarchyFromPage(page),
  ]);

  const axeViolations: AxeViolationInput[] = axeResults.violations.map((v) => ({
    id: v.id,
    impact: v.impact ?? 'moderate',
    description: v.description,
    help: v.help,
    helpUrl: v.helpUrl,
    tags: v.tags,
    nodes: v.nodes.map((n) => ({
      target: n.target as unknown[],
      html: n.html,
      failureSummary: n.failureSummary,
    })),
  }));

  const telemetry: DomVisualTelemetry = {
    ...baseTelemetry,
    axeViolations,
    contrastSamples: uxSignals.contrastSamples,
    visualHierarchy: uxSignals.visualHierarchy,
  };

  const evaluated = evaluateAccessibilityAndUx({
    axeViolations,
    contrastSamples: uxSignals.contrastSamples,
    visualHierarchy: uxSignals.visualHierarchy,
  });

  return {
    telemetry,
    axeResults,
    summary: evaluated.summary,
    findings: evaluated.findings,
  };
}
