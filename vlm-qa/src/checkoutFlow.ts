import { CartPage } from './pages/CartPage.js';
import {
  CheckoutComplete,
} from './pages/CheckoutComplete.js';
import {
  CheckoutCustomerInfo,
  CheckoutStepOne,
} from './pages/CheckoutStepOne.js';
import {
  CheckoutStepTwo,
  CheckoutTotalsVerification,
} from './pages/CheckoutStepTwo.js';
import { PageDriver } from './pages/types.js';

export interface CheckoutFunnelOptions {
  customerInfo: CheckoutCustomerInfo;
  expectedItems?: string[];
  returnHomeOnComplete?: boolean;
}

export interface CheckoutFunnelStepStatus {
  step: 'cart' | 'checkout-step-one' | 'checkout-step-two' | 'checkout-complete';
  passed: boolean;
  details: string;
}

export interface CheckoutFunnelResult {
  passed: boolean;
  steps: CheckoutFunnelStepStatus[];
  cartItems: string[];
  totalsVerification?: CheckoutTotalsVerification;
  confirmationHeader?: string | null;
  errors: string[];
}

/**
 * Executes and verifies the Swag Labs Cart -> Checkout Step One -> Step Two -> Complete funnel.
 * Fails cleanly with diagnostic step records if route transitions, form validation,
 * order totals, or confirmation state break.
 */
export async function verifyCheckoutFunnel(
  page: PageDriver,
  options: CheckoutFunnelOptions
): Promise<CheckoutFunnelResult> {
  const cartPage = new CartPage(page);
  const stepOne = new CheckoutStepOne(page);
  const stepTwo = new CheckoutStepTwo(page);
  const completePage = new CheckoutComplete(page);

  const steps: CheckoutFunnelStepStatus[] = [];
  const errors: string[] = [];

  // 1. Cart verification & transition
  if (!cartPage.isOnCartRoute()) {
    const msg = `Expected cart route (/cart.html), got "${page.url()}".`;
    errors.push(msg);
    steps.push({ step: 'cart', passed: false, details: msg });
    return { passed: false, steps, cartItems: [], errors };
  }

  const cartItems = await cartPage.getCartItemNames();
  if (cartItems.length === 0) {
    const msg = 'Cannot proceed through checkout funnel with an empty cart.';
    errors.push(msg);
    steps.push({ step: 'cart', passed: false, details: msg });
    return { passed: false, steps, cartItems, errors };
  }

  if (options.expectedItems) {
    const missing = options.expectedItems.filter((item) => !cartItems.includes(item));
    if (missing.length > 0) {
      const msg = `Cart is missing expected item(s): ${missing.join(', ')}.`;
      errors.push(msg);
      steps.push({ step: 'cart', passed: false, details: msg });
      return { passed: false, steps, cartItems, errors };
    }
  }

  await cartPage.proceedToCheckout();
  steps.push({
    step: 'cart',
    passed: true,
    details: `Verified ${cartItems.length} item(s) in cart and proceeded to checkout.`,
  });

  // 2. Checkout Step One (Your Information)
  if (!stepOne.isOnStepOneRoute()) {
    const msg = `Expected /checkout-step-one.html after clicking checkout, got "${page.url()}".`;
    errors.push(msg);
    steps.push({ step: 'checkout-step-one', passed: false, details: msg });
    return { passed: false, steps, cartItems, errors };
  }

  await stepOne.submitCustomerInfo(options.customerInfo);
  const stepOneError = await stepOne.getErrorBannerText();
  if (stepOneError) {
    errors.push(stepOneError);
    steps.push({
      step: 'checkout-step-one',
      passed: false,
      details: `Form validation error displayed: ${stepOneError}`,
    });
    return { passed: false, steps, cartItems, errors };
  }

  steps.push({
    step: 'checkout-step-one',
    passed: true,
    details: 'Submitted customer shipping info without validation errors.',
  });

  // 3. Checkout Step Two (Overview & Totals)
  if (!stepTwo.isOnStepTwoRoute()) {
    const msg = `Expected /checkout-step-two.html after submitting info, got "${page.url()}".`;
    errors.push(msg);
    steps.push({ step: 'checkout-step-two', passed: false, details: msg });
    return { passed: false, steps, cartItems, errors };
  }

  const overviewItems = await stepTwo.getItemNames();
  const missingOverview = cartItems.filter((item) => !overviewItems.includes(item));
  if (missingOverview.length > 0) {
    const msg = `Order overview dropped cart item(s): ${missingOverview.join(', ')}.`;
    errors.push(msg);
    steps.push({ step: 'checkout-step-two', passed: false, details: msg });
    return { passed: false, steps, cartItems, errors };
  }

  const totalsVerification = await stepTwo.verifyTotalsConsistent();
  if (!totalsVerification.valid) {
    const msg = totalsVerification.reason ?? 'Order summary totals are inconsistent.';
    errors.push(msg);
    steps.push({ step: 'checkout-step-two', passed: false, details: msg });
    return {
      passed: false,
      steps,
      cartItems,
      totalsVerification,
      errors,
    };
  }

  await stepTwo.finishOrder();
  steps.push({
    step: 'checkout-step-two',
    passed: true,
    details: `Verified order totals ($${totalsVerification.summary.total.toFixed(2)}) and finished order.`,
  });

  // 4. Checkout Complete
  if (!completePage.isOnCompleteRoute()) {
    const msg = `Expected /checkout-complete.html after finishing order, got "${page.url()}".`;
    errors.push(msg);
    steps.push({
      step: 'checkout-complete',
      passed: false,
      details: msg,
    });
    return {
      passed: false,
      steps,
      cartItems,
      totalsVerification,
      errors,
    };
  }

  const [confirmationHeader, confirmed] = await Promise.all([
    completePage.getHeaderText(),
    completePage.isOrderConfirmed(),
  ]);

  if (!confirmed) {
    const msg = `Order confirmation header missing or unexpected ("${confirmationHeader ?? 'null'}").`;
    errors.push(msg);
    steps.push({
      step: 'checkout-complete',
      passed: false,
      details: msg,
    });
    return {
      passed: false,
      steps,
      cartItems,
      totalsVerification,
      confirmationHeader,
      errors,
    };
  }

  if (options.returnHomeOnComplete) {
    await completePage.backHome();
  }

  steps.push({
    step: 'checkout-complete',
    passed: true,
    details: `Order confirmed ("${confirmationHeader}").`,
  });

  return {
    passed: true,
    steps,
    cartItems,
    totalsVerification,
    confirmationHeader,
    errors,
  };
}
