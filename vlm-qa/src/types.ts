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
  | 'layout-shift'
  | 'responsive-overflow'
  | 'contrast'
  | 'typography-truncation'
  | 'accessibility'
  | 'visual-hierarchy';

export type ViewportProfileName = 'mobile' | 'tablet' | 'desktop';

export interface ViewportProfile {
  name: ViewportProfileName;
  label: string;
  width: number;
  height: number;
  isMobile: boolean;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutElementBox {
  selector: string;
  label?: string;
  box: BoundingBox;
}

export interface LayoutShiftSample {
  selector: string;
  before: BoundingBox;
  after: BoundingBox;
  /** True if the shift occurred within 500ms of user input (excluded per Web Vitals CLS spec). */
  hadRecentInput?: boolean;
  /** Optional precomputed impact fraction in [0, 1]. */
  impactFraction?: number;
  /** Optional precomputed distance fraction in [0, 1]. */
  distanceFraction?: number;
  /** Optional precomputed CLS contribution for this shift entry. */
  clsContribution?: number;
}

export type ClsRating = 'good' | 'needs-improvement' | 'poor';

export interface ClsEvaluationSummary {
  score: number;
  rating: ClsRating;
  overlapCount: number;
}

export interface ResponsiveOverflowSummary {
  profile: ViewportProfileName;
  hasOverflow: boolean;
  horizontalOverflowPx: number;
  overflowingElementCount: number;
}

export type WcagImpact = 'critical' | 'serious' | 'moderate' | 'minor';

export interface AxeViolationNodeInput {
  target: unknown[];
  html?: string;
  failureSummary?: string;
}

export interface AxeViolationInput {
  id: string;
  impact?: WcagImpact | null;
  description: string;
  help: string;
  helpUrl?: string;
  tags: string[];
  nodes: AxeViolationNodeInput[];
}

export interface ContrastSample {
  selector: string;
  label?: string;
  foregroundHex: string;
  backgroundHex: string;
  fontSizePx: number;
  fontWeight?: number | string;
}

export interface VisualHierarchySample {
  headingLevels: number[];
  h1FontSizePx?: number;
  bodyFontSizePx?: number;
  primaryCtaFontSizePx?: number;
  hasLandmarkMain?: boolean;
  hasSingleH1?: boolean;
}

export interface AccessibilityAuditSummary {
  wcagLevel: 'WCAG2.1AA';
  totalViolations: number;
  criticalCount: number;
  seriousCount: number;
  moderateCount: number;
  minorCount: number;
  contrastFailures: number;
  hierarchyIssues: number;
  accessibilityScore: number;
}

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
  layoutElements?: LayoutElementBox[];
  layoutShifts?: LayoutShiftSample[];
  clsScore?: number;
  documentScrollWidth?: number;
  documentClientWidth?: number;
  axeViolations?: AxeViolationInput[];
  contrastSamples?: ContrastSample[];
  visualHierarchy?: VisualHierarchySample;
}

export interface VlmInspectionRequest {
  telemetry: DomVisualTelemetry;
  screenshotBase64?: string;
  rubric?: string[];
  includeAccessibilityRubric?: boolean;
}

export interface VlmEvaluationResult {
  passed: boolean;
  score: number;
  provider: VlmProvider;
  persona: SwagLabsPersona;
  route: string;
  summary: string;
  findings: VlmVisualFinding[];
  cls?: ClsEvaluationSummary;
  viewport?: {
    profile: ViewportProfileName;
    label: string;
    width: number;
    height: number;
  };
  responsive?: ResponsiveOverflowSummary;
  accessibility?: AccessibilityAuditSummary;
  evaluatedAt: string;
}

