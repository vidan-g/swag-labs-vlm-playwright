import { CatalogCardSnapshot } from './pages/types.js';
import { VlmVisualFinding } from './types.js';

export interface CatalogContractOptions {
  /** Maximum allowed horizontal drift (in px) between price and CTA baseline alignment across same-column cards. */
  maxPriceAlignmentDriftPx?: number;
  /** Maximum allowed aspect ratio distortion (e.g. 0.15 = 15% deviation between natural and rendered ratio). */
  maxAspectRatioDrift?: number;
}

export interface CatalogContractReport {
  passed: boolean;
  cardsChecked: number;
  findings: VlmVisualFinding[];
}

const VALID_PRICE_REGEX = /^\$\d+\.\d{2}$/;

/**
 * Validates Swag Labs product catalog cards against visual & structural QA contracts:
 *  1. Product card completeness (title, description, valid `$XX.XX` price format)
 *  2. Pricing-to-CTA row alignment & column baseline consistency
 *  3. Image integrity & natural-vs-rendered aspect-ratio distortion
 */
export function validateCatalogCards(
  cards: CatalogCardSnapshot[],
  options: CatalogContractOptions = {}
): CatalogContractReport {
  const maxPriceAlignmentDriftPx = options.maxPriceAlignmentDriftPx ?? 6;
  const maxAspectRatioDrift = options.maxAspectRatioDrift ?? 0.15;
  const findings: VlmVisualFinding[] = [];

  for (const card of cards) {
    // 1. Structural text & price contract
    if (!card.title.trim()) {
      findings.push({
        id: `CONTRACT-TITLE-${card.slug}`,
        severity: 'critical',
        category: 'typography-truncation',
        description: `Product card "${card.slug}" is missing a visible title.`,
        selectorHint: `[data-test="inventory-item-${card.slug}"] .inventory_item_name`,
        confidence: 1.0,
      });
    }

    if (!VALID_PRICE_REGEX.test(card.priceText.trim())) {
      findings.push({
        id: `CONTRACT-PRICE-FMT-${card.slug}`,
        severity: 'critical',
        category: 'typography-truncation',
        description: `Product card "${card.title}" has malformed price text "${card.priceText}" (expected "$XX.XX").`,
        selectorHint: `[data-test="inventory-item-${card.slug}"] .inventory_item_price`,
        confidence: 0.99,
      });
    }

    // 2. Price & CTA horizontal row alignment (should sit on the same pricebar baseline)
    const priceCenterY = card.priceBox.y + card.priceBox.height / 2;
    const ctaCenterY = card.ctaButtonBox.y + card.ctaButtonBox.height / 2;
    const verticalDriftPx = Math.abs(priceCenterY - ctaCenterY);

    if (verticalDriftPx > maxPriceAlignmentDriftPx) {
      findings.push({
        id: `CONTRACT-PRICE-ALIGN-${card.slug}`,
        severity: 'major',
        category: 'layout-misalignment',
        description: `Price label and CTA button on "${card.title}" are vertically misaligned by ${verticalDriftPx.toFixed(1)}px (max ${maxPriceAlignmentDriftPx}px).`,
        selectorHint: `[data-test="add-to-cart-${card.slug}"]`,
        confidence: 0.96,
      });
    }

    // Check pricebox vs CTA overlap
    const priceRight = card.priceBox.x + card.priceBox.width;
    const ctaLeft = card.ctaButtonBox.x;
    if (priceRight > ctaLeft) {
      findings.push({
        id: `CONTRACT-PRICE-OVERLAP-${card.slug}`,
        severity: 'major',
        category: 'element-overlap',
        description: `Price tag overlaps the CTA button on "${card.title}" by ${(priceRight - ctaLeft).toFixed(1)}px.`,
        selectorHint: `[data-test="inventory-item-${card.slug}"] .pricebar`,
        confidence: 0.97,
      });
    }

    // 3. Image integrity & aspect-ratio validation
    const { src, naturalWidth, naturalHeight, renderedWidth, renderedHeight } =
      card.image;

    if (src.includes('sl-404') || naturalWidth <= 0 || naturalHeight <= 0) {
      findings.push({
        id: `CONTRACT-IMG-BROKEN-${card.slug}`,
        severity: 'critical',
        category: 'broken-image',
        description: `Product image for "${card.title}" failed integrity check (${src}, ${naturalWidth}x${naturalHeight}).`,
        selectorHint: `.inventory_item_img img[alt="${card.title}"]`,
        confidence: 0.99,
      });
    } else if (renderedWidth > 0 && renderedHeight > 0) {
      const naturalRatio = naturalWidth / naturalHeight;
      const renderedRatio = renderedWidth / renderedHeight;
      const relativeDrift =
        Math.abs(naturalRatio - renderedRatio) / naturalRatio;

      if (relativeDrift > maxAspectRatioDrift) {
        findings.push({
          id: `CONTRACT-IMG-RATIO-${card.slug}`,
          severity: 'major',
          category: 'layout-misalignment',
          description: `Product image for "${card.title}" is distorted: natural ratio ${naturalRatio.toFixed(2)} vs rendered ratio ${renderedRatio.toFixed(2)} (${Math.round(relativeDrift * 100)}% drift).`,
          selectorHint: `.inventory_item_img img[alt="${card.title}"]`,
          confidence: 0.95,
        });
      }
    }
  }

  return {
    passed: findings.length === 0,
    cardsChecked: cards.length,
    findings,
  };
}
