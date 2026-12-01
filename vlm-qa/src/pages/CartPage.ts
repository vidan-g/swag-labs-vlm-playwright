import { PageDriver } from './types.js';

export const CART_SELECTORS = {
  cartItem: '.cart_item',
  cartItemName: '.cart_item .inventory_item_name',
  checkoutButton: '[data-test="checkout"]',
  continueShoppingButton: '[data-test="continue-shopping"]',
} as const;

export class CartPage {
  constructor(private readonly page: PageDriver) {}

  isOnCartRoute(): boolean {
    return this.page.url().includes('/cart.html');
  }

  async getCartItemCount(): Promise<number> {
    return this.page.locator(CART_SELECTORS.cartItem).count();
  }

  async getCartItemNames(): Promise<string[]> {
    const locator = this.page.locator(CART_SELECTORS.cartItemName);
    if (locator.allTextContents) {
      return (await locator.allTextContents()).map((t) => t.trim()).filter(Boolean);
    }
    const single = await locator.textContent();
    return single ? [single.trim()] : [];
  }

  async removeItemBySlug(slug: string): Promise<void> {
    await this.page.locator(`[data-test="remove-${slug}"]`).click();
  }

  async proceedToCheckout(): Promise<void> {
    await this.page.locator(CART_SELECTORS.checkoutButton).click();
  }

  async continueShopping(): Promise<void> {
    await this.page.locator(CART_SELECTORS.continueShoppingButton).click();
  }
}
