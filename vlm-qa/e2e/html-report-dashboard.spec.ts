import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import {
  generateAuditReportPayload,
  renderHtmlReport,
} from '../src/htmlReportExporter.js';

test.describe('Day 6 — Interactive HTML Visual QA Dashboard E2E', () => {
  test('renders persona comparison matrix, severity badges, interactive filters, and passes WCAG 2.1 AA', async ({
    page,
  }) => {
    const payload = await generateAuditReportPayload();
    const html = renderHtmlReport(payload);

    await page.setContent(html, { waitUntil: 'domcontentloaded' });

    await expect(
      page.getByRole('heading', {
        name: 'Swag Labs VLM Visual QA & Accessibility Dashboard',
      })
    ).toBeVisible();

    const matrixTable = page.getByRole('table').first();
    await expect(matrixTable).toContainText('standard_user');
    await expect(matrixTable).toContainText('problem_user');
    await expect(matrixTable).toContainText('visual_user');
    await expect(matrixTable).toContainText('+44px overflow');

    const allCards = page.locator('.finding-card');
    const totalCount = await allCards.count();
    expect(totalCount).toBeGreaterThan(2);

    const countBanner = page.locator('#findings-count');
    await expect(countBanner).toHaveText(
      `Showing ${totalCount} of ${totalCount} findings`
    );

    // Filter by persona: problem_user (2 critical broken-image findings)
    await page
      .locator('[data-filter-persona="problem_user"]')
      .click();
    const problemVisible = page.locator('.finding-card:visible');
    await expect(problemVisible).toHaveCount(2);
    await expect(countBanner).toHaveText(
      `Showing 2 of ${totalCount} findings`
    );

    // Filter by persona: standard_user (0 findings -> shows empty filter banner)
    await page
      .locator('[data-filter-persona="standard_user"]')
      .click();
    await expect(page.locator('.finding-card:visible')).toHaveCount(0);
    await expect(page.locator('#findings-empty-filter')).toBeVisible();

    // Reset persona to All and filter by severity: critical
    await page.locator('[data-filter-persona="all"]').click();
    await page.locator('[data-filter-severity="critical"]').click();
    const visibleCritical = page.locator('.finding-card:visible');
    const criticalCount = await visibleCritical.count();
    expect(criticalCount).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < criticalCount; i += 1) {
      await expect(visibleCritical.nth(i)).toHaveAttribute(
        'data-severity',
        'critical'
      );
    }

    // Search filter narrows down to Sauce Labs Bike Light
    await page.locator('[data-filter-severity="all"]').click();
    await page.locator('#findings-search').fill('Bike Light');
    await expect(page.locator('.finding-card:visible')).toHaveCount(1);

    // Clear search and click persona jump button in comparison matrix
    await page.locator('#findings-search').fill('');
    await page.locator('[data-select-persona="visual_user"]').click();
    await expect(
      page.locator('[data-filter-persona="visual_user"]')
    ).toHaveAttribute('aria-pressed', 'true');

    // Verify the generated HTML dashboard itself meets WCAG 2.1 AA
    const axeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axeResults.violations).toEqual([]);
  });
});
