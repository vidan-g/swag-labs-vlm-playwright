import fs from 'node:fs/promises';
import path from 'node:path';
import { parseViewportArg } from './responsiveMatrix.js';
import { SwagLabsPersona, VlmProvider } from './types.js';
import {
  buildPersonaTelemetry,
  evaluateResponsiveMatrix,
  evaluateVisualQuality,
} from './vlmClient.js';

const ALL_PERSONAS: SwagLabsPersona[] = [
  'standard_user',
  'problem_user',
  'visual_user',
];

function getArgValue(args: string[], prefix: string): string | undefined {
  return args.find((a) => a.startsWith(prefix))?.slice(prefix.length);
}

async function runCli(): Promise<void> {
  const [command = 'inspect', ...args] = process.argv.slice(2);

  if (command === 'inspect') {
    const personaArg =
      (getArgValue(args, '--persona=') as SwagLabsPersona | undefined) ??
      'standard_user';
    const providerArg =
      (getArgValue(args, '--provider=') as VlmProvider | undefined) ??
      'heuristic-ci';
    const routeArg = getArgValue(args, '--route=') ?? '/inventory.html';
    const viewportProfile = parseViewportArg(getArgValue(args, '--viewport='));

    const telemetry = buildPersonaTelemetry(personaArg, routeArg, {
      width: viewportProfile.width,
      height: viewportProfile.height,
    });
    const result = await evaluateVisualQuality({ telemetry }, providerArg);
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === 'matrix') {
    const personaArg = getArgValue(args, '--persona=');
    const providerArg =
      (getArgValue(args, '--provider=') as VlmProvider | undefined) ??
      'heuristic-ci';
    const routeArg = getArgValue(args, '--route=') ?? '/inventory.html';
    const personas =
      personaArg && personaArg !== 'all'
        ? [personaArg as SwagLabsPersona]
        : ALL_PERSONAS;

    const matrixReports = [];
    for (const persona of personas) {
      matrixReports.push(
        await evaluateResponsiveMatrix({
          persona,
          route: routeArg,
          provider: providerArg,
        })
      );
    }

    console.log(
      JSON.stringify(
        matrixReports.length === 1 ? matrixReports[0] : matrixReports,
        null,
        2
      )
    );
    return;
  }

  if (command === 'report') {
    const outArg =
      getArgValue(args, '--out=') ?? 'reports/vlm-audit-report.json';
    const results = [];
    const responsiveMatrix = [];

    for (const persona of ALL_PERSONAS) {
      const telemetry = buildPersonaTelemetry(persona);
      results.push(await evaluateVisualQuality({ telemetry }, 'heuristic-ci'));
      responsiveMatrix.push(
        await evaluateResponsiveMatrix({
          persona,
          provider: 'heuristic-ci',
        })
      );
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
          responsiveMatrix,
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
    `Unknown command "${command}". Available commands: inspect, matrix, report, roadmap`
  );
  process.exitCode = 1;
}

runCli().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

