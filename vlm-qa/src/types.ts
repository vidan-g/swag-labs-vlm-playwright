export type VlmProvider = 'gemini' | 'openai' | 'heuristic-ci';

export type SwagLabsPersona =
  | 'standard_user'
  | 'locked_out_user'
  | 'problem_user'
  | 'performance_glitch_user'
  | 'error_user'
  | 'visual_user';

export type FindingSeverity = 'critical' | 'major' | 'minor';

export type FindingCategory =
  | 'broken-image'
  | 'layout-misalignment'
  | 'element-overlap'
  | 'contrast'
  | 'typography-truncation';

export interface VlmVisualFinding {
  id: string;
  severity: FindingSeverity;
  category: FindingCategory;
  description: string;
  selectorHint: string;
  confidence: number;
}

export interface DomVisualTelemetry {
  route: string;
  persona: SwagLabsPersona;
  viewport: { width: number; height: number };
  productImages: Array<{
    title: string;
    src: string;
    naturalWidth: number;
    naturalHeight: number;
  }>;
  misalignedButtons: Array<{
    selector: string;
    offsetDeltaPx: number;
    classList: string[];
  }>;
  overlappingHeaderIcons: boolean;
}

export interface VlmInspectionRequest {
  telemetry: DomVisualTelemetry;
  screenshotBase64?: string;
  rubric?: string[];
}

export interface VlmEvaluationResult {
  passed: boolean;
  score: number;
  provider: VlmProvider;
  persona: SwagLabsPersona;
  route: string;
  summary: string;
  findings: VlmVisualFinding[];
  evaluatedAt: string;
}

