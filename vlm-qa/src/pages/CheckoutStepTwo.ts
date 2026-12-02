import { LocatorLike, PageDriver } from './types.js';

export const CHECKOUT_STEP_TWO_SELECTORS = {
  cartItem: '.cart_item',
  cartItemName: '.cart_item .inventory_item_name',
  cartItemPrice: '.cart_item .inventory_item_price',
  paymentInfo: '[data-test="payment-info-value"]',
  shippingInfo: '[data-test="shipping-info-value"]',
  subtotalLabel: '[data-test="subtotal-label"]',
  taxLabel: '[data-test="tax-label"]',
  totalLabel: '[data-test="total-label"]',
  cancelButton: '[data-test="cancel"]',
  finishButton: '[data-test="finish"]',
} as const;

export interface CheckoutSummaryTotals {
  itemTotal: number;
  tax: number;
  total: number;
  paymentInfo: string | null;
  shippingInfo: string | null;
}

export interface CheckoutTotalsVerification {
  valid: boolean;
  expectedItemTotal: number;
  expectedGrandTotal: number;
  summary: CheckoutSummaryTotals;
  reason?: string;
}

function parseCurrencyAmount(raw: string | null): number {
  if (!raw) {
    return Number.NaN;
  }
  const match = raw.match(/\$([0-9]+(?:\.[0-9]+)?)/);
  if (!match) {
    return Number.NaN;
  }
  return Number.parseFloat(match[1]);
}

async function readLocatorTexts(locator: LocatorLike): Promise<string[]> {
  if (locator.allTextContents) {
    return (await locator.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }
  const single = await locator.textContent();
  return single ? [single.trim()] : [];
}

/**
 * Page Object for Swag Labs Checkout Step Two (`/checkout-step-two.html`),
 * covering order summary line items, subtotal/tax/total verification, and order submission.
 */
export class CheckoutStepTwo {
  constructor(private readonly page: PageDriver) {}

  isOnStepTwoRoute(): boolean {
    return this.page.url().includes('/checkout-step-two.html');
  }

  async getItemCount(): Promise<number> {
    return this.page.locator(CHECKOUT_STEP_TWO_SELECTORS.cartItem).count();
  }

  async getItemNames(): Promise<string[]> {
    return readLocatorTexts(this.page.locator(CHECKOUT_STEP_TWO_SELECTORS.cartItemName));
  }

  async getItemPrices(): Promise<number[]> {
    const rawPrices = await readLocatorTexts(
      this.page.locator(CHECKOUT_STEP_TWO_SELECTORS.cartItemPrice)
    );
    return rawPrices
      .map((text) => parseCurrencyAmount(text))
      .filter((price) => !Number.isNaN(price));
  }

  async getOrderSummary(): Promise<CheckoutSummaryTotals> {
    const [subtotalRaw, taxRaw, totalRaw, paymentRaw, shippingRaw] = await Promise.all([
      this.page.locator(CHECKOUT_STEP_TWO_SELECTORS.subtotalLabel).textContent(),
      this.page.locator(CHECKOUT_STEP_TWO_SELECTORS.taxLabel).textContent(),
      this.page.locator(CHECKOUT_STEP_TWO_SELECTORS.totalLabel).textContent(),
      this.page.locator(CHECKOUT_STEP_TWO_SELECTORS.paymentInfo).textContent(),
      this.page.locator(CHECKOUT_STEP_TWO_SELECTORS.shippingInfo).textContent(),
    ]);

    return {
      itemTotal: parseCurrencyAmount(subtotalRaw),
      tax: parseCurrencyAmount(taxRaw),
      total: parseCurrencyAmount(totalRaw),
      paymentInfo: paymentRaw?.trim() ?? null,
      shippingInfo: shippingRaw?.trim() ?? null,
    };
  }

  /**
   * Verifies that displayed item prices sum to the subtotal and `itemTotal + tax === total`.
   * Catches Swag Labs `problem_user` pricing defects where subtotal is doubled.
   */
  async verifyTotalsConsistent(tolerance = 0.02): Promise<CheckoutTotalsVerification> {
    const [itemPrices, summary] = await Promise.all([
      this.getItemPrices(),
      this.getOrderSummary(),
    ]);

    const expectedItemTotal = Number(
      itemPrices.reduce((sum, price) => sum + price, 0).toFixed(2)
    );
    const expectedGrandTotal = Number((summary.itemTotal + summary.tax).toFixed(2));

    if (
      Number.isNaN(summary.itemTotal) ||
      Number.isNaN(summary.tax) ||
      Number.isNaN(summary.total)
    ) {
      return {
        valid: false,
        expectedItemTotal,
        expectedGrandTotal,
        summary,
        reason: 'Missing or unparseable subtotal, tax, or total label on Checkout Step Two.',
      };
    }

    if (Math.abs(summary.itemTotal - expectedItemTotal) > tolerance) {
      return {
        valid: false,
        expectedItemTotal,
        expectedGrandTotal,
        summary,
        reason: `Displayed item total ($${summary.itemTotal.toFixed(2)}) does not match sum of item prices ($${expectedItemTotal.toFixed(2)}).`,
      };
    }

    if (Math.abs(summary.total - expectedGrandTotal) > tolerance) {
      return {
        valid: false,
        expectedItemTotal,
        expectedGrandTotal,
        summary,
        reason: `Displayed grand total ($${summary.total.toFixed(2)}) does not equal subtotal + tax ($${expectedGrandTotal.toFixed(2)}).`,
      };
    }

    return {
      valid: true,
      expectedItemTotal,
      expectedGrandTotal,
      summary,
    };
  }

  async finishOrder(): Promise<void> {
    await this.page.locator(CHECKOUT_STEP_TWO_SELECTORS.finishButton).click();
  }

  async cancel(): Promise<void> {
    await this.page.locator(CHECKOUT_STEP_TWO_SELECTORS.cancelButton).click();
  }
}

export { CheckoutStepTwo as CheckoutStepTwoPage };
