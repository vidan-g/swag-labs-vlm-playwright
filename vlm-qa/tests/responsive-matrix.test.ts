import { describe, expect, it } from 'vitest';
import {
  RESPONSIVE_MATRIX_VIEWPORTS,
  VIEWPORT_PROFILES,
  buildViewportRubric,
  classifyViewport,
  detectResponsiveOverflow,
  parseViewportArg,
} from '../src/responsiveMatrix.js';
import {
  buildPersonaTelemetry,
  buildVlmSystemPrompt,
  evaluateResponsiveMatrix,
  evaluateVisualQuality,
} from '../src/vlmClient.js';

describe('Viewport Profiles & Breakpoint Classification', () => {
  it('defines standard 375x812 (Mobile), 768x1024 (Tablet), and 1440x900 (Desktop) profiles', () => {
    expect(RESPONSIVE_MATRIX_VIEWPORTS).toHaveLength(3);
    expect(VIEWPORT_PROFILES.mobile).toMatchObject({
      name: 'mobile',
      width: 375,
      height: 812,
      isMobile: true,
    });
    expect(VIEWPORT_PROFILES.tablet).toMatchObject({
      name: 'tablet',
      width: 768,
      height: 1024,
      isMobile: true,
    });
    expect(VIEWPORT_PROFILES.desktop).toMatchObject({
      name: 'desktop',
      width: 1440,
      height: 900,
      isMobile: false,
    });
  });

  it('classifies arbitrary dimensions and parses CLI viewport strings', () => {
    expect(classifyViewport({ width: 390, height: 844 }).name).toBe('mobile');
    expect(classifyViewport({ width: 820, height: 1180 }).name).toBe('tablet');
    expect(classifyViewport({ width: 1280, height: 720 }).name).toBe('desktop');

    expect(parseViewportArg('iphone')).toEqual(VIEWPORT_PROFILES.mobile);
    expect(parseViewportArg('ipad')).toEqual(VIEWPORT_PROFILES.tablet);
    expect(parseViewportArg('desktop')).toEqual(VIEWPORT_PROFILES.desktop);
    expect(parseViewportArg('375x812')).toMatchObject({
      name: 'mobile',
      width: 375,
      height: 812,
    });
    expect(() => parseViewportArg('invalid-size')).toThrow(/Invalid viewport/);
  });
});

describe('Viewport-Aware VLM Prompt Rubrics', () => {
  it('generates distinct breakpoint-specific rubrics for mobile, tablet, and desktop', () => {
    const mobilePrompt = buildVlmSystemPrompt({
      telemetry: buildPersonaTelemetry('standard_user', '/inventory.html', {
        width: 375,
        height: 812,
      }),
    });
    expect(mobilePrompt).toContain('Viewport: 375x812 (Mobile (iPhone))');
    expect(mobilePrompt).toContain('Breakpoint Profile: mobile');
    expect(mobilePrompt).toContain('single-column stacked product cards fit within 375px');
    expect(mobilePrompt).toContain('burger menu button');

    const tabletPrompt = buildVlmSystemPrompt({
      telemetry: buildPersonaTelemetry('standard_user', '/inventory.html', {
        width: 768,
        height: 1024,
      }),
    });
    expect(tabletPrompt).toContain('Viewport: 768x1024 (Tablet (iPad))');
    expect(tabletPrompt).toContain('Breakpoint Profile: tablet');
    expect(tabletPrompt).toContain('2-column tablet catalog grid');

    const desktopPrompt = buildVlmSystemPrompt({
      telemetry: buildPersonaTelemetry('standard_user', '/inventory.html', {
        width: 1440,
        height: 900,
      }),
    });
    expect(desktopPrompt).toContain('Viewport: 1440x900 (Desktop)');
    expect(desktopPrompt).toContain('Breakpoint Profile: desktop');
    expect(desktopPrompt).toContain('multi-column desktop catalog grid');
  });

  it('allows overriding viewport rubric with custom rules', () => {
    const rubric = buildViewportRubric(
      { width: 375, height: 812 },
      ['Custom mobile tap target rule']
    );
    expect(rubric).toEqual(['Custom mobile tap target rule']);
  });
});

describe('Responsive Overflow Detector', () => {
  it('passes when document scrollWidth and element boxes fit cleanly inside viewport', () => {
    const result = detectResponsiveOverflow({
      viewport: { width: 375, height: 812 },
      documentScrollWidth: 375,
      documentClientWidth: 375,
      layoutElements: [
        {
          selector: '.inventory_item_name',
          box: { x: 16, y: 120, width: 343, height: 24 },
        },
        {
          selector: '.btn_inventory',
          box: { x: 200, y: 310, width: 150, height: 36 },
        },
      ],
    });

    expect(result.hasOverflow).toBe(false);
    expect(result.horizontalOverflowPx).toBe(0);
    expect(result.overflowingElements).toHaveLength(0);
    expect(result.findings).toHaveLength(0);
  });

  it('detects document-level horizontal overflow and scales severity at >= 24px', () => {
    const minorScroll = detectResponsiveOverflow({
      viewport: { width: 375, height: 812 },
      documentScrollWidth: 390,
      documentClientWidth: 375,
    });
    expect(minorScroll.hasOverflow).toBe(true);
    expect(minorScroll.horizontalOverflowPx).toBe(15);
    expect(minorScroll.findings[0]).toMatchObject({
      id: 'VLM-RESP-DOC-OVERFLOW',
      severity: 'major',
      category: 'responsive-overflow',
    });

    const criticalScroll = detectResponsiveOverflow({
      viewport: { width: 375, height: 812 },
      documentScrollWidth: 425,
      documentClientWidth: 375,
    });
    expect(criticalScroll.horizontalOverflowPx).toBe(50);
    expect(criticalScroll.findings[0].severity).toBe('critical');
  });

  it('detects right-edge overflow, left-edge clipping, and dual-edge overflow on elements', () => {
    const result = detectResponsiveOverflow({
      viewport: { width: 375, height: 812 },
      layoutElements: [
        {
          selector: '[data-test="add-to-cart-sauce-labs-backpack"]',
          label: 'Add to Cart CTA',
          box: { x: 270, y: 310, width: 135, height: 36 },
        },
        {
          selector: '.bm-burger-button',
          label: 'Menu button',
          box: { x: -12, y: 14, width: 32, height: 28 },
        },
        {
          selector: '.wide-banner',
          label: 'Promo banner',
          box: { x: -5, y: 60, width: 410, height: 40 },
        },
      ],
    });

    expect(result.hasOverflow).toBe(true);
    expect(result.overflowingElements).toHaveLength(3);
    expect(result.overflowingElements[0]).toMatchObject({
      edge: 'right',
      overflowRightPx: 30,
    });
    expect(result.overflowingElements[1]).toMatchObject({
      edge: 'left',
      overflowLeftPx: 12,
    });
    expect(result.overflowingElements[2]).toMatchObject({
      edge: 'both',
      overflowLeftPx: 5,
      overflowRightPx: 30,
    });
    expect(result.findings.map((f) => f.severity)).toEqual([
      'critical',
      'major',
      'critical',
    ]);
  });

  it('integrates responsive overflow findings and summaries into evaluateVisualQuality()', async () => {
    const telemetry = buildPersonaTelemetry('standard_user', '/inventory.html', {
      width: 375,
      height: 812,
    });
    telemetry.documentScrollWidth = 415;

    const result = await evaluateVisualQuality({ telemetry });
    expect(result.passed).toBe(false);
    expect(result.viewport).toEqual({
      profile: 'mobile',
      label: 'Mobile (iPhone)',
      width: 375,
      height: 812,
    });
    expect(result.responsive).toEqual({
      profile: 'mobile',
      hasOverflow: true,
      horizontalOverflowPx: 40,
      overflowingElementCount: 0,
    });
    expect(result.findings.some((f) => f.category === 'responsive-overflow')).toBe(
      true
    );
  });
});

describe('Multi-Viewport Responsive VLM Matrix (375x812, 768x1024, 1440x900)', () => {
  it('passes standard_user across Mobile, Tablet, and Desktop with 100/100 overall score', async () => {
    const matrix = await evaluateResponsiveMatrix({
      persona: 'standard_user',
    });

    expect(matrix.passed).toBe(true);
    expect(matrix.overallScore).toBe(100);
    expect(matrix.viewportsEvaluated).toBe(3);
    expect(matrix.failedViewports).toEqual([]);
    expect(matrix.entries.map((e) => e.profile.name)).toEqual([
      'mobile',
      'tablet',
      'desktop',
    ]);
    expect(matrix.entries.every((e) => e.result.responsive?.hasOverflow === false)).toBe(
      true
    );
  });

  it('catches mobile & tablet responsive overflow plus visual defects for visual_user', async () => {
    const matrix = await evaluateResponsiveMatrix({
      persona: 'visual_user',
    });

    expect(matrix.passed).toBe(false);
    expect(matrix.failedViewports).toEqual(['mobile', 'tablet', 'desktop']);

    const mobileEntry = matrix.entries.find((e) => e.profile.name === 'mobile');
    const tabletEntry = matrix.entries.find((e) => e.profile.name === 'tablet');
    expect(
      mobileEntry?.result.findings.some((f) => f.category === 'responsive-overflow')
    ).toBe(true);
    expect(
      tabletEntry?.result.findings.some((f) => f.category === 'responsive-overflow')
    ).toBe(true);
  });

  it('isolates breakpoint-specific overflow when only mobile viewport overflows', async () => {
    const matrix = await evaluateResponsiveMatrix({
      persona: 'standard_user',
      telemetryForViewport: (profile) => {
        const base = buildPersonaTelemetry('standard_user', '/cart.html', {
          width: profile.width,
          height: profile.height,
        });
        if (profile.name === 'mobile') {
          return {
            ...base,
            documentScrollWidth: 420,
            layoutElements: [
              {
                selector: '.cart_footer',
                label: 'Checkout action bar',
                box: { x: 16, y: 620, width: 404, height: 48 },
              },
            ],
          };
        }
        return base;
      },
    });

    expect(matrix.passed).toBe(false);
    expect(matrix.failedViewports).toEqual(['mobile']);
    expect(matrix.entries[0].result.passed).toBe(false);
    expect(matrix.entries[1].result.passed).toBe(true);
    expect(matrix.entries[2].result.passed).toBe(true);
  });
});
