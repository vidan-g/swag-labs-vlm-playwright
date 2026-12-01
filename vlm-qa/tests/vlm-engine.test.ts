import { describe, expect, it } from 'vitest';
import {
  buildPersonaTelemetry,
  buildVlmSystemPrompt,
  evaluateVisualQuality,
} from '../src/vlmClient.js';

describe('VLM Visual QA Engine — Swag Labs Personas', () => {
  it('passes standard_user with a 100/100 visual quality score and 0 findings', async () => {
    const telemetry = buildPersonaTelemetry('standard_user');
    const result = await evaluateVisualQuality({ telemetry });

    expect(result.passed).toBe(true);
    expect(result.score).toBe(100);
    expect(result.findings).toHaveLength(0);
  });

  it('detects critical broken product thumbnail images for problem_user', async () => {
    const telemetry = buildPersonaTelemetry('problem_user');
    const result = await evaluateVisualQuality({ telemetry });

    expect(result.passed).toBe(false);
    expect(result.score).toBeLessThan(70);
    expect(result.findings.some((f) => f.category === 'broken-image')).toBe(true);
  });

  it('detects layout misalignment and header overlap for visual_user', async () => {
    const telemetry = buildPersonaTelemetry('visual_user');
    const result = await evaluateVisualQuality({ telemetry });

    expect(result.passed).toBe(false);
    expect(
      result.findings.some((f) => f.category === 'layout-misalignment')
    ).toBe(true);
    expect(result.findings.some((f) => f.category === 'element-overlap')).toBe(
      true
    );
  });

  it('constructs a structured VLM system prompt with custom visual rubric', () => {
    const telemetry = buildPersonaTelemetry('standard_user');
    const prompt = buildVlmSystemPrompt({
      telemetry,
      rubric: ['Check price tag contrast', 'Verify cart badge alignment'],
    });

    expect(prompt).toContain('Target Route: /inventory.html');
    expect(prompt).toContain('1. Check price tag contrast');
    expect(prompt).toContain('2. Verify cart badge alignment');
  });
});

