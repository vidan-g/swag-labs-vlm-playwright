import { PageDriver } from './types.js';

export type InventorySortOption = 'az' | 'za' | 'lohi' | 'hilo';

export const INVENTORY_SELECTORS = {
  itemCard: '.inventory_item',
  itemTitle: '.inventory_item_name',
  itemPrice: '.inventory_item_price',
  itemImage: '.inventory_item_img img',
  sortSelect: '[data-test="product-sort-container"]',
  cartLink: '.shopping_cart_link',
  cartBadge: '.shopping_cart_badge',
} as const;

export class InventoryPage {
  constructor(private readonly page: PageDriver) {}

  isOnInventoryRoute(): boolean {
    return this.page.url().includes('/inventory.html');
  }

  async getProductCount(): Promise<number> {
    return this.page.locator(INVENTORY_SELECTORS.itemCard).count();
  }

  async addItemToCartBySlug(slug: string): Promise<void> {
    await this.page.locator(`[data-test="add-to-cart-${slug}"]`).click();
  }

  async removeItemFromCartBySlug(slug: string): Promise<void> {
    await this.page.locator(`[data-test="remove-${slug}"]`).click();
  }

  async getCartCount(): Promise<number> {
    const badge = this.page.locator(INVENTORY_SELECTORS.cartBadge);
    if (!(await badge.isVisible())) {
      return 0;
    }
    const raw = (await badge.textContent())?.trim() ?? '0';
    const parsed = Number.parseInt(raw, 10);
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  async selectSortOption(option: InventorySortOption): Promise<void> {
    const sortDropdown = this.page.locator(INVENTORY_SELECTORS.sortSelect);
    if (!sortDropdown.selectOption) {
      throw new Error('Driver locator does not implement selectOption()');
    }
    await sortDropdown.selectOption(option);
  }

  async openCart(): Promise<void> {
    await this.page.locator(INVENTORY_SELECTORS.cartLink).click();
  }
}
