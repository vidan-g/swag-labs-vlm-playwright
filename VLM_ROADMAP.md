# TypeScript VLM & Playwright Test Automation Roadmap

This repository showcases an incremental, production-grade **TypeScript + Playwright + Vision-Language Model (VLM) Visual QA & Accessibility** test architecture built on top of the **Swag Labs React E-Commerce** web application.

## Milestone Tracker

- [x] **Day 1 — TypeScript Playwright & VLM Visual QA CLI Scaffold**
  - Configure root `playwright.config.ts` and `vlm-qa/` TypeScript workspace.
  - Implement multi-provider VLM Visual QA client (`vlm-qa/src/vlmClient.ts`) supporting Gemini Vision, OpenAI Vision, and deterministic CI heuristic inspection.
  - Build the `vlm-qa` CLI (`vlm-qa/src/cli.ts`) to inspect Swag Labs personas (`standard_user`, `problem_user`, `visual_user`) and detect visual anomalies.
  - Add Day 1 automated test suite (`vlm-qa/tests/vlm-engine.test.ts`).
- [x] **Day 2 — Page Object Model (POM) & Authentication / Catalog Visual Contract Tests**
  - Create typed Page Objects (`LoginPage`, `InventoryPage`, `CartPage`) in `vlm-qa/src/pages/`.
  - Add contract & visual anomaly detectors for product catalog cards, pricing alignment, and image aspect-ratio validation.
- [x] **Day 3 — Cart & Checkout End-to-End Flow + VLM Layout Shift Detector**
  - Implement checkout funnel verification (`CheckoutStepOne`, `CheckoutStepTwo`, `CheckoutComplete`).
  - Add bounding-box overlap and Cumulative Layout Shift (CLS) scoring to the VLM evaluator.
- [x] **Day 4 — Multi-Viewport Responsive VLM Matrix (Mobile, Tablet, Desktop)**
  - Add viewport-aware VLM prompt rubrics and responsive overflow detection across `375x812` (iPhone), `768x1024` (iPad), and `1440x900` (Desktop).
- [ ] **Day 5 — Axe-Core Accessibility + Multimodal VLM UX Audit**
  - Combine WCAG 2.1 AA accessibility rules (`@axe-core/playwright`) with VLM visual contrast and hierarchy inspection.
- [ ] **Day 6 — HTML Visual QA Dashboard & CLI Report Exporter**
  - Add `vlm-qa export-html` to generate a standalone interactive HTML Visual QA & Accessibility report with severity badges and persona comparison matrices.
- [ ] **Day 7 — GitHub Actions CI Pipeline & Automated Regression Gate**
  - Add `.github/workflows/vlm-qa-ci.yml` to run TypeScript typechecking, VLM CLI audits, and automated tests on every push and pull request.

