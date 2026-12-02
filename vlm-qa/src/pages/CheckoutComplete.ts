import { PageDriver } from './types.js';

export const CHECKOUT_COMPLETE_SELECTORS = {
  completeHeader: '[data-test="complete-header"]',
  completeText: '[data-test="complete-text"]',
  ponyExpressImage: '[data-test="pony-express"]',
  backHomeButton: '[data-test="back-to-products"]',
  generatePdfButton: '[data-test="generate-pdf-order"]',
} as const;

/**
 * Page Object for Swag Labs Checkout Complete (`/checkout-complete.html`),
 * verifying order confirmation banner and post-purchase navigation.
 */
export class CheckoutComplete {
  constructor(private readonly page: PageDriver) {}

  isOnCompleteRoute(): boolean {
    return this.page.url().includes('/checkout-complete.html');
  }

  async getHeaderText(): Promise<string | null> {
    const header = this.page.locator(CHECKOUT_COMPLETE_SELECTORS.completeHeader);
    if (!(await header.isVisible())) {
      return null;
    }
    const text = await header.textContent();
    return text?.trim() ?? null;
  }

  async getConfirmationText(): Promise<string | null> {
    const body = this.page.locator(CHECKOUT_COMPLETE_SELECTORS.completeText);
    if (!(await body.isVisible())) {
      return null;
    }
    const text = await body.textContent();
    return text?.trim() ?? null;
  }

  async isOrderConfirmed(): Promise<boolean> {
    const header = await this.getHeaderText();
    return Boolean(header && /thank you for your order/i.test(header));
  }

  async isConfirmationBadgeVisible(): Promise<boolean> {
    return this.page.locator(CHECKOUT_COMPLETE_SELECTORS.ponyExpressImage).isVisible();
  }

  async backHome(): Promise<void> {
    await this.page.locator(CHECKOUT_COMPLETE_SELECTORS.backHomeButton).click();
  }
}

export { CheckoutComplete as CheckoutCompletePage };
