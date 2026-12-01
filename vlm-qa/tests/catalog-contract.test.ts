import { describe, expect, it } from 'vitest';
import {
  CartPage,
  CatalogCardSnapshot,
  InventoryPage,
  LocatorLike,
  LOGIN_SELECTORS,
  LoginPage,
  PageDriver,
} from '../src/pages/index.js';
import { validateCatalogCards } from '../src/catalogContract.js';

function createMockPage(initialUrl = 'https://www.saucedemo.com/'): {
  driver: PageDriver;
  actions: string[];
  state: {
    url: string;
    visibleSelectors: Set<string>;
    textMap: Record<string, string>;
    allTextsMap: Record<string, string[]>;
    countMap: Record<string, number>;
  };
} {
  const actions: string[] = [];
  const state = {
    url: initialUrl,
    visibleSelectors: new Set<string>(),
    textMap: {} as Record<string, string>,
    allTextsMap: {} as Record<string, string[]>,
    countMap: {} as Record<string, number>,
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
          actions.push(`fill:${selector}=${value}`);
        },
        async click() {
          actions.push(`click:${selector}`);
        },
        async selectOption(value: string) {
          actions.push(`select:${selector}=${value}`);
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

function buildValidCard(
  overrides: Partial<CatalogCardSnapshot> = {}
): CatalogCardSnapshot {
  return {
    slug: 'sauce-labs-backpack',
    title: 'Sauce Labs Backpack',
    description: 'Carry all the things with sleek, streamlined style.',
    priceText: '$29.99',
    priceBox: { x: 40, y: 310, width: 65, height: 24 },
    ctaButtonBox: { x: 200, y: 304, width: 130, height: 36 },
    image: {
      src: '/static/media/sauce-backpack-1200x1500.jpg',
      naturalWidth: 1200,
      naturalHeight: 1500,
      renderedWidth: 240,
      renderedHeight: 300,
    },
    ...overrides,
  };
}

describe('Page Object Models — LoginPage, InventoryPage, CartPage', () => {
  it('LoginPage submits persona credentials and detects locked_out_user error', async () => {
    const { driver, actions, state } = createMockPage();
    const loginPage = new LoginPage(driver);

    await loginPage.goto();
    await loginPage.loginAs('locked_out_user');

    expect(actions).toEqual([
      'goto:https://www.saucedemo.com/',
      `fill:${LOGIN_SELECTORS.usernameInput}=locked_out_user`,
      `fill:${LOGIN_SELECTORS.passwordInput}=secret_sauce`,
      `click:${LOGIN_SELECTORS.loginButton}`,
    ]);

    state.visibleSelectors.add(LOGIN_SELECTORS.errorBanner);
    state.textMap[LOGIN_SELECTORS.errorBanner] =
      'Epic sadface: Sorry, this user has been locked out.';

    expect(await loginPage.isLockedOutErrorVisible()).toBe(true);
  });

  it('InventoryPage adds items, reads cart badge count, sorts, and navigates to cart', async () => {
    const { driver, actions, state } = createMockPage(
      'https://www.saucedemo.com/inventory.html'
    );
    const inventoryPage = new InventoryPage(driver);

    expect(inventoryPage.isOnInventoryRoute()).toBe(true);
    expect(await inventoryPage.getCartCount()).toBe(0);

    await inventoryPage.addItemToCartBySlug('sauce-labs-backpack');
    await inventoryPage.selectSortOption('lohi');

    state.visibleSelectors.add('.shopping_cart_badge');
    state.textMap['.shopping_cart_badge'] = '1';
    expect(await inventoryPage.getCartCount()).toBe(1);

    await inventoryPage.openCart();
    expect(actions).toContain('click:[data-test="add-to-cart-sauce-labs-backpack"]');
    expect(actions).toContain('select:[data-test="product-sort-container"]=lohi');
    expect(actions).toContain('click:.shopping_cart_link');
  });

  it('CartPage lists items, removes by slug, and proceeds to checkout', async () => {
    const { driver, actions, state } = createMockPage(
      'https://www.saucedemo.com/cart.html'
    );
    state.countMap['.cart_item'] = 2;
    state.allTextsMap['.cart_item .inventory_item_name'] = [
      'Sauce Labs Backpack',
      'Sauce Labs Bike Light',
    ];

    const cartPage = new CartPage(driver);
    expect(cartPage.isOnCartRoute()).toBe(true);
    expect(await cartPage.getCartItemCount()).toBe(2);
    expect(await cartPage.getCartItemNames()).toEqual([
      'Sauce Labs Backpack',
      'Sauce Labs Bike Light',
    ]);

    await cartPage.removeItemBySlug('sauce-labs-bike-light');
    await cartPage.proceedToCheckout();
    expect(actions).toContain('click:[data-test="remove-sauce-labs-bike-light"]');
    expect(actions).toContain('click:[data-test="checkout"]');
  });
});

describe('Catalog Visual Contract Validators', () => {
  it('passes valid Swag Labs product catalog cards with aligned pricing and proper aspect ratios', () => {
    const report = validateCatalogCards([
      buildValidCard(),
      buildValidCard({
        slug: 'sauce-labs-bike-light',
        title: 'Sauce Labs Bike Light',
        priceText: '$9.99',
        image: {
          src: '/static/media/bike-light-1200x1500.jpg',
          naturalWidth: 1200,
          naturalHeight: 1500,
          renderedWidth: 240,
          renderedHeight: 300,
        },
      }),
    ]);

    expect(report.passed).toBe(true);
    expect(report.cardsChecked).toBe(2);
    expect(report.findings).toHaveLength(0);
  });

  it('flags malformed prices, misaligned CTA buttons, overlapping price tags, and distorted/broken images', () => {
    const defectiveCard = buildValidCard({
      slug: 'sauce-labs-fleece-jacket',
      title: 'Sauce Labs Fleece Jacket',
      priceText: 'USD 49.9',
      priceBox: { x: 40, y: 310, width: 180, height: 24 },
      ctaButtonBox: { x: 190, y: 345, width: 130, height: 36 },
      image: {
        src: '/static/media/sauce-pullover-1200x1500.jpg',
        naturalWidth: 1200,
        naturalHeight: 1500,
        renderedWidth: 400,
        renderedHeight: 200,
      },
    });

    const brokenImageCard = buildValidCard({
      slug: 'sauce-labs-onesie',
      title: 'Sauce Labs Onesie',
      image: {
        src: '/static/media/sl-404.168b1cce.jpg',
        naturalWidth: 1200,
        naturalHeight: 1500,
        renderedWidth: 240,
        renderedHeight: 300,
      },
    });

    const report = validateCatalogCards([defectiveCard, brokenImageCard]);
    expect(report.passed).toBe(false);

    const ids = report.findings.map((f) => f.id);
    expect(ids).toContain('CONTRACT-PRICE-FMT-sauce-labs-fleece-jacket');
    expect(ids).toContain('CONTRACT-PRICE-ALIGN-sauce-labs-fleece-jacket');
    expect(ids).toContain('CONTRACT-PRICE-OVERLAP-sauce-labs-fleece-jacket');
    expect(ids).toContain('CONTRACT-IMG-RATIO-sauce-labs-fleece-jacket');
    expect(ids).toContain('CONTRACT-IMG-BROKEN-sauce-labs-onesie');
  });
});
