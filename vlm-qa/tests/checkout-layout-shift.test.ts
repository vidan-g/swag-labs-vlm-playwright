import { describe, expect, it } from 'vitest';
import { verifyCheckoutFunnel } from '../src/checkoutFlow.js';
import {
  computeClsScore,
  detectBoundingBoxOverlaps,
  evaluateLayoutShift,
} from '../src/layoutShiftDetector.js';
import {
  CHECKOUT_COMPLETE_SELECTORS,
  CHECKOUT_STEP_ONE_SELECTORS,
  CHECKOUT_STEP_TWO_SELECTORS,
  CheckoutComplete,
  CheckoutStepOne,
  CheckoutStepTwo,
  LocatorLike,
  PageDriver,
} from '../src/pages/index.js';
import { buildPersonaTelemetry, evaluateVisualQuality } from '../src/vlmClient.js';

interface CheckoutMockOptions {
  initialUrl?: string;
  onClickTransitions?: Record<string, string>;
  onClickHandler?: (selector: string, state: MockPageState) => void;
}

interface MockPageState {
  url: string;
  visibleSelectors: Set<string>;
  textMap: Record<string, string>;
  allTextsMap: Record<string, string[]>;
  countMap: Record<string, number>;
  valuesMap: Record<string, string>;
}

function createCheckoutMockPage(options: CheckoutMockOptions = {}): {
  driver: PageDriver;
  actions: string[];
  state: MockPageState;
} {
  const actions: string[] = [];
  const state: MockPageState = {
    url: options.initialUrl ?? 'https://www.saucedemo.com/cart.html',
    visibleSelectors: new Set<string>(),
    textMap: {},
    allTextsMap: {},
    countMap: {},
    valuesMap: {},
  };

  const driver: PageDriver = {
    async goto(url: string) {
      state.url = url;
      actions.push(`goto:${url}`);
    },
    url() {
      return state.url;
    },
    locator(selector: string): LocatorLike {
      return {
        async fill(value: string) {
          state.valuesMap[selector] = value;
          actions.push(`fill:${selector}=${value}`);
        },
        async click() {
          actions.push(`click:${selector}`);
          options.onClickHandler?.(selector, state);
          const nextUrl = options.onClickTransitions?.[selector];
          if (nextUrl) {
            state.url = nextUrl;
          }
        },
        async textContent() {
          return state.textMap[selector] ?? null;
        },
        async allTextContents() {
          return state.allTextsMap[selector] ?? [];
        },
        async isVisible() {
          return state.visibleSelectors.has(selector);
        },
        async count() {
          return state.countMap[selector] ?? 0;
        },
      };
    },
  };

  return { driver, actions, state };
}

describe('Checkout Page Objects — CheckoutStepOne, CheckoutStepTwo, CheckoutComplete', () => {
  it('CheckoutStepOne submits customer info and reads validation errors', async () => {
    const { driver, actions, state } = createCheckoutMockPage({
      initialUrl: 'https://www.saucedemo.com/checkout-step-one.html',
    });
    const stepOne = new CheckoutStepOne(driver);

    expect(stepOne.isOnStepOneRoute()).toBe(true);
    await stepOne.submitCustomerInfo({
      firstName: 'Jane',
      lastName: 'Doe',
      postalCode: '10001',
    });

    expect(actions).toEqual([
      `fill:${CHECKOUT_STEP_ONE_SELECTORS.firstNameInput}=Jane`,
      `fill:${CHECKOUT_STEP_ONE_SELECTORS.lastNameInput}=Doe`,
      `fill:${CHECKOUT_STEP_ONE_SELECTORS.postalCodeInput}=10001`,
      `click:${CHECKOUT_STEP_ONE_SELECTORS.continueButton}`,
    ]);

    expect(await stepOne.getErrorBannerText()).toBeNull();
    state.visibleSelectors.add(CHECKOUT_STEP_ONE_SELECTORS.errorBanner);
    state.textMap[CHECKOUT_STEP_ONE_SELECTORS.errorBanner] =
      'Error: Postal Code is required';
    expect(await stepOne.getErrorBannerText()).toBe('Error: Postal Code is required');
  });

  it('CheckoutStepTwo verifies consistent totals and catches problem_user double-pricing', async () => {
    const { driver, state } = createCheckoutMockPage({
      initialUrl: 'https://www.saucedemo.com/checkout-step-two.html',
    });
    state.countMap[CHECKOUT_STEP_TWO_SELECTORS.cartItem] = 2;
    state.allTextsMap[CHECKOUT_STEP_TWO_SELECTORS.cartItemName] = [
      'Sauce Labs Backpack',
      'Sauce Labs Bike Light',
    ];
    state.allTextsMap[CHECKOUT_STEP_TWO_SELECTORS.cartItemPrice] = ['$29.99', '$9.99'];
    state.textMap[CHECKOUT_STEP_TWO_SELECTORS.subtotalLabel] = 'Item total: $39.98';
    state.textMap[CHECKOUT_STEP_TWO_SELECTORS.taxLabel] = 'Tax: $3.20';
    state.textMap[CHECKOUT_STEP_TWO_SELECTORS.totalLabel] = 'Total: $43.18';
    state.textMap[CHECKOUT_STEP_TWO_SELECTORS.paymentInfo] = 'SauceCard #31337';
    state.textMap[CHECKOUT_STEP_TWO_SELECTORS.shippingInfo] =
      'Free Pony Express Delivery!';

    const stepTwo = new CheckoutStepTwo(driver);
    expect(stepTwo.isOnStepTwoRoute()).toBe(true);
    expect(await stepTwo.getItemCount()).toBe(2);

    const validCheck = await stepTwo.verifyTotalsConsistent();
    expect(validCheck.valid).toBe(true);
    expect(validCheck.expectedItemTotal).toBe(39.98);
    expect(validCheck.expectedGrandTotal).toBe(43.18);
    expect(validCheck.summary.paymentInfo).toBe('SauceCard #31337');

    // Simulate Swag Labs `problem_user` double-price calculation bug
    state.textMap[CHECKOUT_STEP_TWO_SELECTORS.subtotalLabel] = 'Item total: $79.96';
    state.textMap[CHECKOUT_STEP_TWO_SELECTORS.totalLabel] = 'Total: $83.16';
    const defectCheck = await stepTwo.verifyTotalsConsistent();
    expect(defectCheck.valid).toBe(false);
    expect(defectCheck.reason).toContain('does not match sum of item prices');
  });

  it('CheckoutComplete verifies confirmation header, badge visibility, and back home navigation', async () => {
    const { driver, actions, state } = createCheckoutMockPage({
      initialUrl: 'https://www.saucedemo.com/checkout-complete.html',
      onClickTransitions: {
        [CHECKOUT_COMPLETE_SELECTORS.backHomeButton]:
          'https://www.saucedemo.com/inventory.html',
      },
    });
    state.visibleSelectors.add(CHECKOUT_COMPLETE_SELECTORS.completeHeader);
    state.visibleSelectors.add(CHECKOUT_COMPLETE_SELECTORS.completeText);
    state.visibleSelectors.add(CHECKOUT_COMPLETE_SELECTORS.ponyExpressImage);
    state.textMap[CHECKOUT_COMPLETE_SELECTORS.completeHeader] =
      'Thank you for your order!';
    state.textMap[CHECKOUT_COMPLETE_SELECTORS.completeText] =
      'Your order has been dispatched, and will arrive just as fast as the pony can get there!';

    const complete = new CheckoutComplete(driver);
    expect(complete.isOnCompleteRoute()).toBe(true);
    expect(await complete.isOrderConfirmed()).toBe(true);
    expect(await complete.isConfirmationBadgeVisible()).toBe(true);
    expect(await complete.getConfirmationText()).toContain('dispatched');

    await complete.backHome();
    expect(driver.url()).toBe('https://www.saucedemo.com/inventory.html');
    expect(actions).toContain(`click:${CHECKOUT_COMPLETE_SELECTORS.backHomeButton}`);
  });
});

describe('End-to-End Checkout Funnel Verification', () => {
  it('completes Cart -> Step One -> Step Two -> Complete funnel cleanly', async () => {
    const { driver, state } = createCheckoutMockPage({
      initialUrl: 'https://www.saucedemo.com/cart.html',
      onClickTransitions: {
        '[data-test="checkout"]': 'https://www.saucedemo.com/checkout-step-one.html',
        [CHECKOUT_STEP_ONE_SELECTORS.continueButton]:
          'https://www.saucedemo.com/checkout-step-two.html',
        [CHECKOUT_STEP_TWO_SELECTORS.finishButton]:
          'https://www.saucedemo.com/checkout-complete.html',
        [CHECKOUT_COMPLETE_SELECTORS.backHomeButton]:
          'https://www.saucedemo.com/inventory.html',
      },
    });

    state.allTextsMap['.cart_item .inventory_item_name'] = [
      'Sauce Labs Backpack',
      'Sauce Labs Onesie',
    ];
    state.allTextsMap[CHECKOUT_STEP_TWO_SELECTORS.cartItemPrice] = ['$29.99', '$7.99'];
    state.textMap[CHECKOUT_STEP_TWO_SELECTORS.subtotalLabel] = 'Item total: $37.98';
    state.textMap[CHECKOUT_STEP_TWO_SELECTORS.taxLabel] = 'Tax: $3.04';
    state.textMap[CHECKOUT_STEP_TWO_SELECTORS.totalLabel] = 'Total: $41.02';
    state.visibleSelectors.add(CHECKOUT_COMPLETE_SELECTORS.completeHeader);
    state.textMap[CHECKOUT_COMPLETE_SELECTORS.completeHeader] =
      'Thank you for your order!';

    const result = await verifyCheckoutFunnel(driver, {
      customerInfo: {
        firstName: 'Ada',
        lastName: 'Lovelace',
        postalCode: '94105',
      },
      expectedItems: ['Sauce Labs Backpack', 'Sauce Labs Onesie'],
      returnHomeOnComplete: true,
    });

    expect(result.passed).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.steps.every((s) => s.passed)).toBe(true);
    expect(result.confirmationHeader).toBe('Thank you for your order!');
    expect(driver.url()).toBe('https://www.saucedemo.com/inventory.html');
  });

  it('aborts funnel and reports diagnostic error when Step One validation fails', async () => {
    const { driver, state } = createCheckoutMockPage({
      initialUrl: 'https://www.saucedemo.com/cart.html',
      onClickTransitions: {
        '[data-test="checkout"]': 'https://www.saucedemo.com/checkout-step-one.html',
      },
      onClickHandler: (selector, mockState) => {
        if (
          selector === CHECKOUT_STEP_ONE_SELECTORS.continueButton &&
          !mockState.valuesMap[CHECKOUT_STEP_ONE_SELECTORS.lastNameInput]
        ) {
          mockState.visibleSelectors.add(CHECKOUT_STEP_ONE_SELECTORS.errorBanner);
          mockState.textMap[CHECKOUT_STEP_ONE_SELECTORS.errorBanner] =
            'Error: Last Name is required';
        }
      },
    });

    state.allTextsMap['.cart_item .inventory_item_name'] = ['Sauce Labs Backpack'];

    const result = await verifyCheckoutFunnel(driver, {
      customerInfo: {
        firstName: 'Error',
        lastName: '',
        postalCode: '12345',
      },
    });

    expect(result.passed).toBe(false);
    expect(result.errors).toContain('Error: Last Name is required');
    expect(result.steps.at(-1)).toMatchObject({
      step: 'checkout-step-one',
      passed: false,
    });
  });
});

describe('Bounding-Box Overlap & Cumulative Layout Shift (CLS) Detector', () => {
  it('detects pairwise bounding-box overlaps and escalates major occlusion to critical', () => {
    const nonOverlapping = detectBoundingBoxOverlaps([
      { selector: '.price', box: { x: 20, y: 300, width: 60, height: 24 } },
      { selector: '.btn_add', box: { x: 180, y: 296, width: 120, height: 32 } },
    ]);
    expect(nonOverlapping.overlaps).toHaveLength(0);
    expect(nonOverlapping.findings).toHaveLength(0);

    const overlapping = detectBoundingBoxOverlaps([
      {
        selector: '#shopping_cart_container',
        label: 'Cart icon',
        box: { x: 1320, y: 12, width: 40, height: 40 },
      },
      {
        selector: '.header_label',
        label: 'Header title',
        box: { x: 1200, y: 12, width: 150, height: 40 },
      },
    ]);
    expect(overlapping.overlaps).toHaveLength(1);
    expect(overlapping.overlaps[0].overlapWidth).toBe(30);
    expect(overlapping.overlaps[0].overlapRatio).toBe(0.75);
    expect(overlapping.findings[0].severity).toBe('critical');
    expect(overlapping.findings[0].category).toBe('element-overlap');
  });

  it('computes Web Vitals CLS from layout shifts and ignores user-initiated shifts', () => {
    const viewport = { width: 1440, height: 900 };
    const cls = computeClsScore(
      [
        {
          selector: '.inventory_list',
          before: { x: 0, y: 100, width: 1440, height: 400 },
          after: { x: 0, y: 280, width: 1440, height: 400 },
        },
        {
          selector: '.bm-menu-wrap',
          before: { x: -300, y: 0, width: 300, height: 900 },
          after: { x: 0, y: 0, width: 300, height: 900 },
          hadRecentInput: true,
        },
      ],
      viewport
    );

    expect(cls.countedShifts).toBe(1);
    expect(cls.ignoredRecentInputShifts).toBe(1);
    expect(cls.score).toBeGreaterThan(0.05);

    const severe = evaluateLayoutShift({
      clsScore: 0.31,
      viewport,
    });
    expect(severe.rating).toBe('poor');
    expect(severe.findings).toHaveLength(1);
    expect(severe.findings[0]).toMatchObject({
      id: 'VLM-CLS-CRITICAL',
      severity: 'critical',
      category: 'layout-shift',
    });
  });

  it('integrates CLS and bounding-box overlap scoring into evaluateVisualQuality()', async () => {
    const standardResult = await evaluateVisualQuality({
      telemetry: buildPersonaTelemetry('standard_user'),
    });
    expect(standardResult.passed).toBe(true);
    expect(standardResult.cls).toEqual({
      score: 0,
      rating: 'good',
      overlapCount: 0,
    });

    const visualResult = await evaluateVisualQuality({
      telemetry: buildPersonaTelemetry('visual_user'),
    });
    expect(visualResult.passed).toBe(false);
    expect(visualResult.cls?.rating).toBe('needs-improvement');
    expect(visualResult.cls?.overlapCount).toBeGreaterThanOrEqual(2);
    expect(visualResult.findings.some((f) => f.category === 'layout-shift')).toBe(true);
    expect(
      visualResult.findings.some((f) => f.id.startsWith('VLM-BBOX-OVERLAP-'))
    ).toBe(true);
  });
});
