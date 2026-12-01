export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LocatorLike {
  fill(value: string): Promise<void>;
  click(): Promise<void>;
  selectOption?(value: string): Promise<unknown>;
  textContent(): Promise<string | null>;
  allTextContents?(): Promise<string[]>;
  isVisible(): Promise<boolean>;
  count(): Promise<number>;
  boundingBox?(): Promise<BoundingBox | null>;
}

/**
 * Minimal Playwright-compatible page driver interface so Page Objects work
 * directly with `@playwright/test` Page instances and lightweight test doubles.
 */
export interface PageDriver {
  goto(url: string): Promise<unknown>;
  locator(selector: string): LocatorLike;
  url(): string;
}

export interface CatalogCardSnapshot {
  slug: string;
  title: string;
  description: string;
  priceText: string;
  priceBox: BoundingBox;
  ctaButtonBox: BoundingBox;
  image: {
    src: string;
    naturalWidth: number;
    naturalHeight: number;
    renderedWidth: number;
    renderedHeight: number;
  };
}
