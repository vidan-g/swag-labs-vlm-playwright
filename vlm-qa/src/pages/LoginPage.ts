import { SwagLabsPersona } from '../types.js';
import { PageDriver } from './types.js';

export const LOGIN_SELECTORS = {
  usernameInput: '[data-test="username"]',
  passwordInput: '[data-test="password"]',
  loginButton: '[data-test="login-button"]',
  errorBanner: '[data-test="error"]',
} as const;

export const DEFAULT_SWAG_PASSWORD = process.env.SWAG_LABS_PASSWORD ?? 'secret_sauce';

export class LoginPage {
  constructor(
    private readonly page: PageDriver,
    private readonly baseUrl = 'https://www.saucedemo.com'
  ) {}

  async goto(): Promise<void> {
    await this.page.goto(`${this.baseUrl}/`);
  }

  async loginAs(
    persona: SwagLabsPersona,
    password = DEFAULT_SWAG_PASSWORD
  ): Promise<void> {
    await this.page.locator(LOGIN_SELECTORS.usernameInput).fill(persona);
    await this.page.locator(LOGIN_SELECTORS.passwordInput).fill(password);
    await this.page.locator(LOGIN_SELECTORS.loginButton).click();
  }

  async getErrorBannerText(): Promise<string | null> {
    const banner = this.page.locator(LOGIN_SELECTORS.errorBanner);
    if (!(await banner.isVisible())) {
      return null;
    }
    const text = await banner.textContent();
    return text?.trim() ?? null;
  }

  async isLockedOutErrorVisible(): Promise<boolean> {
    const errorText = await this.getErrorBannerText();
    return Boolean(errorText && /locked out/i.test(errorText));
  }
}
