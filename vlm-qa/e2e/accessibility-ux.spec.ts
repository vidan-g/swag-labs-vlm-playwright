import { expect, test } from '@playwright/test';
import { runMultimodalUxAudit } from '../src/accessibilityAudit.js';
import { buildPersonaTelemetry, evaluateVisualQuality } from '../src/vlmClient.js';

const ACCESSIBLE_SWAG_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Swag Labs — Accessible Catalog</title>
    <style>
      body { font-family: sans-serif; font-size: 14px; color: #132322; background: #ffffff; margin: 0; }
      header { padding: 16px; background: #ffffff; border-bottom: 1px solid #d4dadd; }
      main { padding: 16px; }
      h1 { font-size: 24px; margin: 0 0 12px; color: #132322; }
      h2.inventory_item_name { font-size: 18px; color: #18583a; margin: 0 0 8px; }
      .inventory_item_price { font-size: 16px; font-weight: 700; color: #132322; }
      .btn_inventory { background: #3ddc91; color: #132322; font-size: 16px; font-weight: 600; padding: 8px 16px; border: 1px solid #132322; }
    </style>
  </head>
  <body>
    <header>
      <div class="app_logo">Swag Labs</div>
    </header>
    <main id="inventory_container">
      <h1 class="title">Products</h1>
      <article class="inventory_item">
        <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" alt="Sauce Labs Backpack" width="120" height="150" />
        <h2 class="inventory_item_name">Sauce Labs Backpack</h2>
        <div class="inventory_item_price">$29.99</div>
        <button type="button" class="btn btn_primary btn_inventory" data-test="add-to-cart-sauce-labs-backpack">
          Add to cart
        </button>
      </article>
    </main>
  </body>
</html>`;

const DEFECTIVE_SWAG_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Swag Labs — Visual & Accessibility Regressions</title>
    <style>
      body { font-family: sans-serif; font-size: 14px; color: #132322; background: #ffffff; margin: 0; }
      h1 { font-size: 14px; margin: 0 0 12px; }
      h3.inventory_item_name { font-size: 16px; color: #18583a; }
      .inventory_item_price { font-size: 14px; color: #9aa3ab; background: #ffffff; }
      .btn_inventory { background: #dee2e6; color: #6c757d; font-size: 12px; border: none; padding: 8px 16px; }
    </style>
  </head>
  <body>
    <div id="inventory_container">
      <h1 class="title">Products</h1>
      <article class="inventory_item">
        <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" width="120" height="150" />
        <h3 class="inventory_item_name">Sauce Labs Backpack</h3>
        <div class="inventory_item_price">$29.99</div>
        <button type="button" class="btn btn_primary btn_inventory" data-test="add-to-cart-sauce-labs-backpack">
          Add to cart
        </button>
      </article>
    </div>
  </body>
</html>`;

test.describe('Day 5 — Playwright + Axe-Core WCAG 2.1 AA & Multimodal UX Audit', () => {
  test('passes WCAG 2.1 AA and visual hierarchy checks on accessible Swag Labs page', async ({
    page,
  }) => {
    await page.setContent(ACCESSIBLE_SWAG_HTML);
    const baseTelemetry = buildPersonaTelemetry('standard_user');

    const audit = await runMultimodalUxAudit(page, baseTelemetry);
    expect(audit.axeResults.violations).toHaveLength(0);
    expect(audit.summary.accessibilityScore).toBe(100);
    expect(audit.summary.contrastFailures).toBe(0);
    expect(audit.summary.hierarchyIssues).toBe(0);

    const evaluation = await evaluateVisualQuality({ telemetry: audit.telemetry });
    expect(evaluation.passed).toBe(true);
    expect(evaluation.accessibility?.accessibilityScore).toBe(100);
  });

  test('detects Axe WCAG violations, low contrast, and skipped heading hierarchy on defective page', async ({
    page,
  }) => {
    await page.setContent(DEFECTIVE_SWAG_HTML);
    const baseTelemetry = buildPersonaTelemetry('standard_user');

    const audit = await runMultimodalUxAudit(page, baseTelemetry);
    expect(audit.axeResults.violations.length).toBeGreaterThan(0);
    expect(audit.summary.contrastFailures).toBeGreaterThan(0);
    expect(audit.summary.hierarchyIssues).toBeGreaterThan(0);
    expect(audit.findings.some((f) => f.category === 'contrast')).toBe(true);
    expect(audit.findings.some((f) => f.category === 'visual-hierarchy')).toBe(true);

    const evaluation = await evaluateVisualQuality({ telemetry: audit.telemetry });
    expect(evaluation.passed).toBe(false);
    expect(evaluation.accessibility?.totalViolations).toBeGreaterThan(0);
  });
});
