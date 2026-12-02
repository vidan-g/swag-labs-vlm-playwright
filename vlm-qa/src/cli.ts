import fs from 'node:fs/promises';
import path from 'node:path';
import { SwagLabsPersona, VlmProvider } from './types.js';
import { buildPersonaTelemetry, evaluateVisualQuality } from './vlmClient.js';

const ALL_PERSONAS: SwagLabsPersona[] = [
  'standard_user',
  'problem_user',
  'visual_user',
];

async function runCli(): Promise<void> {
  const [command = 'inspect', ...args] = process.argv.slice(2);

  if (command === 'inspect') {
    const personaArg =
      (args.find((a) => a.startsWith('--persona='))?.split('=')[1] as SwagLabsPersona | undefined) ??
      'standard_user';
    const providerArg =
      (args.find((a) => a.startsWith('--provider='))?.split('=')[1] as VlmProvider | undefined) ??
      'heuristic-ci';
    const routeArg =
      args.find((a) => a.startsWith('--route='))?.split('=')[1] ??
      '/inventory.html';

    const telemetry = buildPersonaTelemetry(personaArg, routeArg);
    const result = await evaluateVisualQuality({ telemetry }, providerArg);
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === 'report') {
    const outArg =
      args.find((a) => a.startsWith('--out='))?.split('=')[1] ??
      'reports/vlm-audit-report.json';
    const results = [];
    for (const persona of ALL_PERSONAS) {
      const telemetry = buildPersonaTelemetry(persona);
      results.push(await evaluateVisualQuality({ telemetry }, 'heuristic-ci'));
    }

    const reportPath = path.resolve(process.cwd(), outArg);
    await fs.mkdir(path.dirname(reportPath), { recursive: true });
    await fs.writeFile(
      reportPath,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          totalPersonasEvaluated: results.length,
          results,
        },
        null,
        2
      ),
      'utf8'
    );
    console.log(`Saved VLM Visual QA audit report to ${reportPath}`);
    return;
  }

  if (command === 'roadmap') {
    const roadmapPath = path.resolve(process.cwd(), '..', 'VLM_ROADMAP.md');
    const content = await fs.readFile(roadmapPath, 'utf8');
    console.log(content);
    return;
  }

  console.error(
    `Unknown command "${command}". Available commands: inspect, report, roadmap`
  );
  process.exitCode = 1;
}

runCli().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

