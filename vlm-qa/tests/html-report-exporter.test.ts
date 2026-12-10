import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildPersonaComparisonMatrix,
  computeDashboardSummary,
  countFindingsBySeverity,
  escapeHtml,
  exportHtmlReportToFile,
  generateAuditReportPayload,
  loadAuditReportFromFile,
  renderHtmlReport,
  type VlmAuditReportPayload,
} from '../src/htmlReportExporter.js';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vlm-qa-html-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe('HTML Visual QA Dashboard Exporter', () => {
  it('computes severity counts and KPI dashboard summary across personas', async () => {
    const payload = await generateAuditReportPayload();
    const summary = computeDashboardSummary(payload);

    expect(summary.totalPersonas).toBe(3);
    expect(summary.passedPersonas).toBe(1);
    expect(summary.failedPersonas).toBe(2);
    expect(summary.averageVisualScore).toBe(Math.round((100 + 30 + 0) / 3));
    expect(summary.averageAccessibilityScore).toBeLessThan(100);
    expect(summary.maxClsScore).toBeGreaterThan(0.1);
    expect(summary.severityCounts.critical).toBeGreaterThanOrEqual(3);
    expect(summary.severityCounts.major).toBeGreaterThanOrEqual(1);
    expect(summary.severityCounts.total).toBe(
      summary.severityCounts.critical +
        summary.severityCounts.major +
        summary.severityCounts.minor
    );
    expect(summary.categoryCounts['broken-image']).toBeGreaterThanOrEqual(3);
  });

  it('builds a persona comparison matrix with mobile, tablet, and desktop viewport cells', async () => {
    const payload = await generateAuditReportPayload();
    const matrix = buildPersonaComparisonMatrix(payload);

    expect(matrix).toHaveLength(3);

    const standardRow = matrix.find((r) => r.persona === 'standard_user');
    const problemRow = matrix.find((r) => r.persona === 'problem_user');
    const visualRow = matrix.find((r) => r.persona === 'visual_user');

    expect(standardRow).toBeDefined();
    expect(standardRow?.passed).toBe(true);
    expect(standardRow?.score).toBe(100);
    expect(standardRow?.accessibilityScore).toBe(100);
    expect(standardRow?.viewports.mobile?.width).toBe(375);
    expect(standardRow?.viewports.tablet?.width).toBe(768);
    expect(standardRow?.viewports.desktop?.width).toBe(1440);
    expect(standardRow?.viewports.mobile?.hasOverflow).toBe(false);

    expect(problemRow?.passed).toBe(false);
    expect(problemRow?.severityCounts.critical).toBe(2);

    expect(visualRow?.passed).toBe(false);
    expect(visualRow?.clsRating).toBe('needs-improvement');
    expect(visualRow?.viewports.mobile?.hasOverflow).toBe(true);
    expect(visualRow?.viewports.mobile?.horizontalOverflowPx).toBe(44);
    expect(visualRow?.viewports.desktop?.hasOverflow).toBe(false);
  });

  it('renders standalone HTML with severity badges, comparison matrix, contrast swatches, and filter controls', async () => {
    const payload = await generateAuditReportPayload();
    const html = renderHtmlReport(payload, {
      title: 'Custom Swag Labs Visual QA Report',
    });

    expect(html).toContain('<!doctype html>');
    expect(html).toContain('<title>Custom Swag Labs Visual QA Report</title>');
    expect(html).toContain('Persona Comparison Matrix');
    expect(html).toContain('Mobile (375×812)');
    expect(html).toContain('Tablet (768×1024)');
    expect(html).toContain('Desktop (1440×900)');
    expect(html).toContain('badge-severity-critical');
    expect(html).toContain('badge-severity-major');
    expect(html).toContain('data-filter-persona="standard_user"');
    expect(html).toContain('data-filter-persona="problem_user"');
    expect(html).toContain('data-filter-persona="visual_user"');
    expect(html).toContain('data-filter-severity="critical"');
    expect(html).toContain('WCAG 2.1 AA Accessibility &amp; Contrast Breakdown');
    expect(html).toContain('swatch-pair');
    expect(html).toContain('applyFilters()');
  });

  it('escapes HTML special characters in titles, descriptions, and selector hints', () => {
    expect(escapeHtml(`<script>alert("xss")</script>&'`)).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&amp;&#39;'
    );

    const maliciousPayload: VlmAuditReportPayload = {
      generatedAt: '2026-12-08T09:00:00.000Z',
      wcagStandard: 'WCAG2.1AA',
      totalPersonasEvaluated: 1,
      results: [
        {
          passed: false,
          score: 65,
          provider: 'heuristic-ci',
          persona: 'visual_user',
          route: '/inventory.html?q=<img src=x>',
          summary: 'Detected 1 issue',
          findings: [
            {
              id: 'XSS-1',
              severity: 'minor',
              category: 'typography-truncation',
              description: 'Label contains <script>alert(1)</script> payload',
              selectorHint: 'button[data-test="x<script>"]',
              confidence: 0.9,
            },
          ],
          evaluatedAt: '2026-12-08T09:00:00.000Z',
        },
      ],
      responsiveMatrix: [],
      accessibilityAudits: [],
    };

    const html = renderHtmlReport(maliciousPayload, {
      title: 'Audit <script>evil()</script>',
    });

    expect(html).not.toContain('<script>evil()</script>');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;evil()&lt;/script&gt;');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(
      countFindingsBySeverity(maliciousPayload.results[0].findings)
    ).toEqual({
      critical: 0,
      major: 0,
      minor: 1,
      total: 1,
    });
  });

  it('writes HTML dashboard to disk and loads JSON reports via loadAuditReportFromFile', async () => {
    const tmp = await makeTempDir();
    const jsonPath = path.join(tmp, 'audit.json');
    const htmlPath = path.join(tmp, 'nested', 'dashboard.html');

    const generated = await generateAuditReportPayload();
    await fs.writeFile(jsonPath, JSON.stringify(generated, null, 2), 'utf8');

    const loaded = await loadAuditReportFromFile(jsonPath);
    expect(loaded.totalPersonasEvaluated).toBe(3);

    const exported = await exportHtmlReportToFile(loaded, htmlPath);
    const written = await fs.readFile(exported.reportPath, 'utf8');

    expect(exported.reportPath).toBe(htmlPath);
    expect(exported.summary.totalPersonas).toBe(3);
    expect(written).toContain('<!doctype html>');
    expect(written).toContain('standard_user');
    expect(written).toContain('visual_user');
  });

  it('throws a descriptive error when loading an invalid JSON audit report', async () => {
    const tmp = await makeTempDir();
    const badPath = path.join(tmp, 'invalid.json');
    await fs.writeFile(badPath, JSON.stringify({ hello: 'world' }), 'utf8');

    await expect(loadAuditReportFromFile(badPath)).rejects.toThrow(
      /Invalid VLM audit report JSON/
    );
  });

  it('executes CLI export-html from JSON input and direct generation', async () => {
    const tmp = await makeTempDir();
    const outDirect = path.join(tmp, 'direct.html');
    const outFromJson = path.join(tmp, 'from-json.html');
    const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
    const cliEntry = path.resolve(process.cwd(), 'src/cli.ts');
    const existingJson = path.resolve(
      process.cwd(),
      'reports/vlm-audit-report.json'
    );

    const directRun = await execFileAsync(tsxBin, [
      cliEntry,
      'export-html',
      `--out=${outDirect}`,
      '--title=CLI Direct Dashboard',
    ]);
    expect(directRun.stdout).toContain(
      'Exported interactive HTML Visual QA dashboard'
    );
    const directHtml = await fs.readFile(outDirect, 'utf8');
    expect(directHtml).toContain('CLI Direct Dashboard');

    const fromJsonRun = await execFileAsync(tsxBin, [
      cliEntry,
      'export-html',
      `--input=${existingJson}`,
      `--out=${outFromJson}`,
    ]);
    expect(fromJsonRun.stdout).toContain('1/3 personas passing');
    const fromJsonHtml = await fs.readFile(outFromJson, 'utf8');
    expect(fromJsonHtml).toContain('Persona Comparison Matrix');
  });
});
