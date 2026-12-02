import { PageDriver } from './types.js';

export interface CheckoutCustomerInfo {
  firstName: string;
  lastName: string;
  postalCode: string;
}

export const CHECKOUT_STEP_ONE_SELECTORS = {
  firstNameInput: '[data-test="firstName"]',
  lastNameInput: '[data-test="lastName"]',
  postalCodeInput: '[data-test="postalCode"]',
  continueButton: '[data-test="continue"]',
  cancelButton: '[data-test="cancel"]',
  errorBanner: '[data-test="error"]',
} as const;

/**
 * Page Object for Swag Labs Checkout Step One (`/checkout-step-one.html`),
 * handling customer shipping information input and validation error inspection.
 */
export class CheckoutStepOne {
  constructor(private readonly page: PageDriver) {}

  isOnStepOneRoute(): boolean {
    return this.page.url().includes('/checkout-step-one.html');
  }

  async fillCustomerInfo(info: Partial<CheckoutCustomerInfo>): Promise<void> {
    if (info.firstName !== undefined) {
      await this.page.locator(CHECKOUT_STEP_ONE_SELECTORS.firstNameInput).fill(info.firstName);
    }
    if (info.lastName !== undefined) {
      await this.page.locator(CHECKOUT_STEP_ONE_SELECTORS.lastNameInput).fill(info.lastName);
    }
    if (info.postalCode !== undefined) {
      await this.page.locator(CHECKOUT_STEP_ONE_SELECTORS.postalCodeInput).fill(info.postalCode);
    }
  }

  async continueCheckout(): Promise<void> {
    await this.page.locator(CHECKOUT_STEP_ONE_SELECTORS.continueButton).click();
  }

  async submitCustomerInfo(info: CheckoutCustomerInfo): Promise<void> {
    await this.fillCustomerInfo(info);
    await this.continueCheckout();
  }

  async cancel(): Promise<void> {
    await this.page.locator(CHECKOUT_STEP_ONE_SELECTORS.cancelButton).click();
  }

  async getErrorBannerText(): Promise<string | null> {
    const banner = this.page.locator(CHECKOUT_STEP_ONE_SELECTORS.errorBanner);
    if (!(await banner.isVisible())) {
      return null;
    }
    const text = await banner.textContent();
    return text?.trim() ?? null;
  }
}

export { CheckoutStepOne as CheckoutStepOnePage };
