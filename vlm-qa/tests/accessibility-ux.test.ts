import { describe, expect, it, vi, beforeEach } from 'vitest';

const {
  mockAnalyze,
  mockWithTags,
  mockInclude,
  mockExclude,
  mockDisableRules,
  mockAxeBuilderCtor,
} = vi.hoisted(() => {
  const analyze = vi.fn();
  const withTags = vi.fn();
  const include = vi.fn();
  const exclude = vi.fn();
  const disableRules = vi.fn();
  const ctor = vi.fn();
  return {
    mockAnalyze: analyze,
    mockWithTags: withTags,
    mockInclude: include,
    mockExclude: exclude,
    mockDisableRules: disableRules,
    mockAxeBuilderCtor: ctor,
  };
});

vi.mock('@axe-core/playwright', () => {
  class MockAxeBuilder {
    constructor(params: unknown) {
      mockAxeBuilderCtor(params);
    }
    withTags(tags: string | string[]) {
      mockWithTags(tags);
      return this;
    }
    include(selector: string) {
      mockInclude(selector);
      return this;
    }
    exclude(selector: string) {
      mockExclude(selector);
      return this;
    }
    disableRules(rules: string | string[]) {
      mockDisableRules(rules);
      return this;
    }
    analyze() {
      return mockAnalyze();
    }
  }
  return { AxeBuilder: MockAxeBuilder, default: MockAxeBuilder };
});

import {
  WCAG_21_AA_TAGS,
  buildAccessibilityRubric,
  computeContrastRatio,
  computeRelativeLuminance,
  evaluateAccessibilityAndUx,
  evaluateContrastSamples,
  evaluateVisualHierarchy,
  isLargeText,
  mapAxeViolationsToFindings,
  parseHexColor,
  runAxeWcagAudit,
  runMultimodalUxAudit,
  type AxePlaywrightPage,
} from '../src/accessibilityAudit.js';
import {
  buildMultimodalUxPrompt,
  buildPersonaTelemetry,
  evaluateVisualQuality,
} from '../src/vlmClient.js';

describe('WCAG 2.1 Color Contrast & Luminance Math', () => {
  it('parses 3-digit and 6-digit hex colors and computes accurate contrast ratios', () => {
    expect(parseHexColor('#fff')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseHexColor('#132322')).toEqual({ r: 19, g: 35, b: 34 });
    expect(() => parseHexColor('not-a-color')).toThrow(/Invalid hex color/);

    expect(computeRelativeLuminance('#000000')).toBeCloseTo(0, 5);
    expect(computeRelativeLuminance('#ffffff')).toBeCloseTo(1, 5);
    expect(computeContrastRatio('#000000', '#ffffff')).toBe(21);
    expect(computeContrastRatio('#ffffff', '#ffffff')).toBe(1);
    expect(computeContrastRatio('#132322', '#3ddc91')).toBeGreaterThanOrEqual(4.5);
  });

  it('enforces 4.5:1 normal text and 3.0:1 large text thresholds with severity scaling', () => {
    expect(isLargeText(24, 400)).toBe(true);
    expect(isLargeText(19, 'bold')).toBe(true);
    expect(isLargeText(18, 400)).toBe(false);

    const evaluated = evaluateContrastSamples([
      {
        selector: '.inventory_item_name',
        label: 'Title',
        foregroundHex: '#18583a',
        backgroundHex: '#ffffff',
        fontSizePx: 16,
        fontWeight: 700,
      },
      {
        selector: '.large_promo_heading',
        label: 'Large Promo Heading',
        foregroundHex: '#8f8f8f',
        backgroundHex: '#ffffff',
        fontSizePx: 24,
        fontWeight: 400,
      },
      {
        selector: '.small_muted_label',
        label: 'Small Muted Label',
        foregroundHex: '#8f8f8f',
        backgroundHex: '#ffffff',
        fontSizePx: 14,
        fontWeight: 400,
      },
      {
        selector: '.faint_price_tag',
        label: 'Faint Price Tag',
        foregroundHex: '#b5bcc2',
        backgroundHex: '#ffffff',
        fontSizePx: 14,
        fontWeight: 400,
      },
    ]);

    expect(evaluated.results[0].passed).toBe(true);
    expect(evaluated.results[1].passed).toBe(true);
    expect(evaluated.results[2].passed).toBe(false);
    expect(evaluated.results[3].passed).toBe(false);

    expect(evaluated.findings).toHaveLength(2);
    expect(evaluated.findings[0]).toMatchObject({
      severity: 'major',
      category: 'contrast',
      selectorHint: '.small_muted_label',
    });
    expect(evaluated.findings[1]).toMatchObject({
      severity: 'critical',
      category: 'contrast',
      selectorHint: '.faint_price_tag',
    });
  });
});

describe('Visual Hierarchy & Landmark Evaluator', () => {
  it('passes clean landmark, single H1, sequential headings, and typographic scale', () => {
    const result = evaluateVisualHierarchy({
      headingLevels: [1, 2, 3],
      h1FontSizePx: 28,
      bodyFontSizePx: 14,
      primaryCtaFontSizePx: 16,
      hasLandmarkMain: true,
      hasSingleH1: true,
    });

    expect(result.issues).toHaveLength(0);
    expect(result.findings).toHaveLength(0);
  });

  it('flags missing <main> landmark, missing/duplicate H1, skipped headings, and flat type scale', () => {
    const result = evaluateVisualHierarchy({
      headingLevels: [2, 4],
      h1FontSizePx: 14,
      bodyFontSizePx: 14,
      primaryCtaFontSizePx: 12,
      hasLandmarkMain: false,
      hasSingleH1: false,
    });

    expect(result.findings.map((f) => f.id)).toEqual([
      'VLM-A11Y-LANDMARK-MAIN',
      'VLM-UX-H1-HIERARCHY',
      'VLM-UX-HEADING-SKIP-1',
      'VLM-UX-TYPE-SCALE-H1',
      'VLM-UX-TYPE-SCALE-CTA',
    ]);
    expect(result.findings[0].category).toBe('accessibility');
    expect(result.findings[1].category).toBe('visual-hierarchy');
  });
});

describe('Axe-Core Violation Mapping & Multimodal Audit Orchestration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('maps axe-core violations into unified VLM findings with category routing', () => {
    const findings = mapAxeViolationsToFindings([
      {
        id: 'color-contrast',
        impact: 'serious',
        description: 'Contrast check',
        help: 'Elements must meet minimum color contrast ratio thresholds',
        tags: ['wcag2aa', 'wcag143'],
        nodes: [{ target: ['.btn_inventory'] }],
      },
      {
        id: 'heading-order',
        impact: 'moderate',
        description: 'Heading order',
        help: 'Heading levels should only increase by one',
        tags: ['best-practice'],
        nodes: [{ target: ['h3'] }],
      },
      {
        id: 'button-name',
        impact: 'critical',
        description: 'Button name',
        help: 'Buttons must have discernible text',
        tags: ['wcag2a', 'wcag412'],
        nodes: [{ target: [['iframe#frame', 'button.icon-only']] }],
      },
    ]);

    expect(findings).toHaveLength(3);
    expect(findings[0]).toMatchObject({
      id: 'AXE-COLOR-CONTRAST-1',
      severity: 'major',
      category: 'contrast',
      selectorHint: '.btn_inventory',
    });
    expect(findings[1]).toMatchObject({
      id: 'AXE-HEADING-ORDER-2',
      severity: 'minor',
      category: 'visual-hierarchy',
      selectorHint: 'h3',
    });
    expect(findings[2]).toMatchObject({
      id: 'AXE-BUTTON-NAME-3',
      severity: 'critical',
      category: 'accessibility',
      selectorHint: 'iframe#frame button.icon-only',
    });
  });

  it('invokes @axe-core/playwright AxeBuilder with WCAG 2.1 AA tags and merges DOM UX signals', async () => {
    mockAnalyze.mockResolvedValue({
      violations: [
        {
          id: 'image-alt',
          impact: 'critical',
          description: 'Images must have alternate text',
          help: 'Images must have alternate text',
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/image-alt',
          tags: ['wcag2a', 'wcag111'],
          nodes: [{ target: ['.inventory_item_img img'], html: '<img src="dog.jpg">' }],
        },
      ],
      passes: [],
      incomplete: [],
      inapplicable: [],
    });

    const mockPage = {
      evaluate: vi.fn().mockResolvedValue({
        contrastSamples: [
          {
            selector: '.inventory_item_price',
            label: 'Product Price',
            foregroundHex: '#a3a3a3',
            backgroundHex: '#ffffff',
            fontSizePx: 14,
            fontWeight: 400,
          },
        ],
        visualHierarchy: {
          headingLevels: [1, 3],
          h1FontSizePx: 22,
          bodyFontSizePx: 14,
          primaryCtaFontSizePx: 16,
          hasLandmarkMain: true,
          hasSingleH1: true,
        },
      }),
    } as unknown as AxePlaywrightPage;

    const directAxe = await runAxeWcagAudit(mockPage, {
      include: ['#inventory_container'],
      exclude: ['.footer'],
      disabledRules: ['region'],
    });
    expect(directAxe.violations).toHaveLength(1);
    expect(mockAxeBuilderCtor).toHaveBeenCalledWith({ page: mockPage });
    expect(mockWithTags).toHaveBeenCalledWith([...WCAG_21_AA_TAGS]);
    expect(mockInclude).toHaveBeenCalledWith('#inventory_container');
    expect(mockExclude).toHaveBeenCalledWith('.footer');
    expect(mockDisableRules).toHaveBeenCalledWith(['region']);

    const baseTelemetry = buildPersonaTelemetry('standard_user');
    const multimodal = await runMultimodalUxAudit(mockPage, baseTelemetry);

    expect(multimodal.summary).toMatchObject({
      wcagLevel: 'WCAG2.1AA',
      totalViolations: 1,
      criticalCount: 1,
      contrastFailures: 1,
      hierarchyIssues: 1,
    });
    expect(multimodal.summary.accessibilityScore).toBeLessThan(50);
    expect(multimodal.telemetry.axeViolations).toHaveLength(1);
    expect(multimodal.findings.some((f) => f.id.startsWith('AXE-IMAGE-ALT'))).toBe(true);
    expect(multimodal.findings.some((f) => f.category === 'contrast')).toBe(true);
    expect(multimodal.findings.some((f) => f.category === 'visual-hierarchy')).toBe(true);
  });
});

describe('VLM Client Integration — Multimodal UX & Persona Accessibility', () => {
  it('passes standard_user with 100/100 accessibilityScore and integrates into evaluateVisualQuality()', async () => {
    const result = await evaluateVisualQuality({
      telemetry: buildPersonaTelemetry('standard_user'),
    });

    expect(result.passed).toBe(true);
    expect(result.score).toBe(100);
    expect(result.accessibility).toEqual({
      wcagLevel: 'WCAG2.1AA',
      totalViolations: 0,
      criticalCount: 0,
      seriousCount: 0,
      moderateCount: 0,
      minorCount: 0,
      contrastFailures: 0,
      hierarchyIssues: 0,
      accessibilityScore: 100,
    });
  });

  it('catches contrast, heading hierarchy, and axe violations for visual_user', async () => {
    const result = await evaluateVisualQuality({
      telemetry: buildPersonaTelemetry('visual_user'),
    });

    expect(result.passed).toBe(false);
    expect(result.accessibility?.wcagLevel).toBe('WCAG2.1AA');
    expect(result.accessibility?.totalViolations).toBe(1);
    expect(result.accessibility?.contrastFailures).toBe(1);
    expect(result.accessibility?.hierarchyIssues).toBeGreaterThanOrEqual(2);
    expect(result.findings.some((f) => f.category === 'contrast')).toBe(true);
    expect(result.findings.some((f) => f.category === 'visual-hierarchy')).toBe(true);
    expect(result.findings.some((f) => f.category === 'accessibility')).toBe(true);
  });

  it('builds multimodal UX prompts combining viewport layout and WCAG 2.1 AA rubrics', () => {
    const telemetry = buildPersonaTelemetry('standard_user', '/inventory.html', {
      width: 375,
      height: 812,
    });
    const prompt = buildMultimodalUxPrompt({ telemetry });
    const rubric = buildAccessibilityRubric({ width: 375, height: 812 });

    expect(rubric).toHaveLength(4);
    expect(prompt).toContain('Viewport: 375x812 (Mobile (iPhone))');
    expect(prompt).toContain('WCAG 2.1 AA text contrast (>= 4.5:1 normal text, >= 3.0:1 large text)');
    expect(prompt).toContain('single primary heading, sequential heading levels');
    expect(prompt).toContain('compact-viewport touch targets');
  });

  it('computes clean accessibility summary when evaluateAccessibilityAndUx receives empty input', () => {
    const evalResult = evaluateAccessibilityAndUx({});
    expect(evalResult.summary).toEqual({
      wcagLevel: 'WCAG2.1AA',
      totalViolations: 0,
      criticalCount: 0,
      seriousCount: 0,
      moderateCount: 0,
      minorCount: 0,
      contrastFailures: 0,
      hierarchyIssues: 0,
      accessibilityScore: 100,
    });
    expect(evalResult.findings).toHaveLength(0);
  });
});
