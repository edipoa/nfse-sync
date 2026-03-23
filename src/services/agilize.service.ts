import axios from 'axios';
import FormData from 'form-data';
import * as fs from 'fs';
import { chromium, type Page } from 'playwright';
import { config } from '../config';

/**
 * Waits for the Angular loading overlay (.loading-block) to disappear.
 * Agilize shows this spinner on every route transition — we must wait for it
 * to be hidden before interacting with any page elements.
 */
async function waitForAppReady(page: Page, timeout = 30000): Promise<void> {
  const selectors = ['.loading-block', '.loading-spinner'];
  for (const sel of selectors) {
    try {
      await page.waitForSelector(sel, { state: 'visible', timeout: 3000 }).catch(() => {});
      await page.waitForSelector(sel, { state: 'hidden', timeout });
    } catch {
      // If it never appeared or already gone, that's fine — proceed
    }
  }
}

/**
 * Dismisses any promotional/upsell modal that Agilize may show at any point.
 * Finds visible modals in the DOM and clicks their close buttons regardless of
 * which CSS class the animation framework adds (.in, .am-fade, etc).
 */
async function dismissAnyModal(page: Page): Promise<void> {
  // Give modals a moment to animate in before checking
  await page.waitForTimeout(1500);

  const dismissed = await page.evaluate((): string[] => {
    const closed: string[] = [];
    document.querySelectorAll<HTMLElement>('.modal').forEach((modal) => {
      const style = window.getComputedStyle(modal);
      // Skip modals that are truly hidden (display:none). Opacity/visibility
      // may still be mid-animation so we only check display.
      if (style.display === 'none') return;

      const candidates = [
        modal.querySelector<HTMLElement>('button.close'),
        modal.querySelector<HTMLElement>('[data-dismiss="modal"]'),
        modal.querySelector<HTMLElement>('button.modal-upsell__close-btn'),
        modal.querySelector<HTMLElement>('#modal-upsell-close'),
      ];

      for (const btn of candidates) {
        if (btn) {
          btn.click();
          closed.push(modal.id || modal.className);
          break;
        }
      }
    });
    return closed;
  });

  if (dismissed.length > 0) {
    console.log(`[AGILIZE-SCRAPER] Dismissed modal(s): ${dismissed.join(', ')}`);
    await waitForAppReady(page);
  }
}

export class AgilizeService {

  /**
   * Simulates/Implements sending a file to the Agilize backend platform.
   * Based on specific Agilize API documentation, you might send XMLs individually or as a ZIP.
   * @param filePath Absolute path of the ZIP or XML file to upload.
   * @param yearMonth Format YYYY-MM for reference metadata, if needed.
   */
  public async uploadInvoices(filePath: string, yearMonth: string): Promise<boolean> {
    console.log(`[AGILIZE] Starting upload to Agilize for period ${yearMonth}`);
    
    if (!fs.existsSync(filePath)) {
      console.error(`[AGILIZE] File not found for upload: ${filePath}`);
      return false;
    }

    const form = new FormData();
    // Assuming Agilize API expects a multipart/form-data with a "file" field.
    form.append('file', fs.createReadStream(filePath));
    form.append('referenceMonth', yearMonth);
    form.append('type', 'NFSE');

    try {
      const response = await axios.post(config.agilizeApiUrl, form, {
        headers: {
          ...form.getHeaders(),
          'Authorization': `Bearer ${config.agilizeToken}`
        }
      });

      if (response.status >= 200 && response.status < 300) {
        console.log(`[AGILIZE] Successfully uploaded ${filePath}. Agilize Response:`, response.data);
        return true;
      } else {
        console.warn(`[AGILIZE] Unexpected response status: ${response.status}`, response.data);
        return false;
      }
    } catch (error: any) {
      if (error.response) {
        console.error(`[AGILIZE] API Error (${error.response.status}):`, error.response.data);
      } else {
        console.error(`[AGILIZE] Network/Unknown Error:`, error.message);
      }
      return false;
    }
  }

  /**
   * Fallback using Web Scraping (Playwright) if API upload fails.
   * @param filePath Absolute path of the ZIP or XML file to upload.
   * @param yearMonth Format YYYY-MM for logging purposes.
   */
  public async uploadInvoicesFallback(filePath: string, yearMonth: string): Promise<boolean> {
    console.log(`[AGILIZE] Starting Web Scraper fallback for period ${yearMonth}`);
    
    if (!fs.existsSync(filePath)) {
      console.error(`[AGILIZE-SCRAPER] File not found for upload: ${filePath}`);
      return false;
    }

    if (!config.agilizeCnpj || !config.agilizePassword) {
      console.error(`[AGILIZE-SCRAPER] Missing Agilize CNPJ or Password in environment variables!`);
      return false;
    }

    let browser;
    try {
      browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
      });
      const context = await browser.newContext();
      const page = await context.newPage();

      // 1. Navigate to Agilize Login
      console.log(`[AGILIZE-SCRAPER] Navigating to login page...`);
      const ssoUrl = 'https://sso.agilize.com.br/auth/realms/AgilizeAPPs/protocol/openid-connect/auth?client_id=agilize-legacy-client&redirect_uri=https%3A%2F%2Fapp.agilize.com.br%2F%23%2F&state=3a6ed7c5-4ff7-43b5-8546-3a04caa0f85c&response_mode=fragment&response_type=code&scope=openid&nonce=028df55d-0016-40f8-85d0-b35ee44545dd&code_challenge=vbPWnQUi3fvGWpxJ8zNjoVUVdGnnj0jKlxFieUHmOPA&code_challenge_method=S256';
      await page.goto(ssoUrl);

      // 2. Fill Credentials
      await page.fill('#username', config.agilizeCnpj);
      await page.fill('#password', config.agilizePassword);

      // 3. Submit Login and wait for dashboard to load
      // Use 'load' instead of 'networkidle' — this SPA keeps polling and never reaches networkidle
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'load' }),
        page.click('#kc-login')
      ]);
      await waitForAppReady(page);
      // Extra wait for Angular bootstrap after OAuth redirect
      await page.waitForTimeout(2000);

      console.log('[AGILIZE-SCRAPER] Logged in successfully.');

      // 4. Dismiss any post-login modals
      await dismissAnyModal(page);

      // 5. Navigate to the NFSe Import section
      console.log('[AGILIZE-SCRAPER] Navigating to /nfse/importar...');
      await page.goto('https://app.agilize.com.br/#/nfse/importar');
      await waitForAppReady(page);
      await dismissAnyModal(page);

      // 6. Upload File and wait for the general-fileread-directive to process it
      console.log(`[AGILIZE-SCRAPER] Uploading file ${filePath}...`);
      await page.setInputFiles('input#loteNfsesFile', filePath);
      await waitForAppReady(page); // directive shows loading overlay while reading the file
      await dismissAnyModal(page);

      // 7. Wait for the submit button to be enabled (ng-disabled clears once the directive validates the model)
      await page.waitForFunction(
        () => {
          const btn = document.querySelector('button[type="submit"]') as HTMLButtonElement | null;
          return btn !== null && !btn.disabled;
        },
        { timeout: 10000 }
      );

      await page.click('button[type="submit"]');
      await waitForAppReady(page);

      // 8. Wait for the confirmation modal to appear
      console.log(`[AGILIZE-SCRAPER] Waiting for preview modal...`);
      await page.waitForSelector('h4#preImportModalLabel', { state: 'visible', timeout: 30000 });

      // 9. Wait for Angular to finish binding — the button text ("Importar X Notas") is
      //     dynamically rendered via ng-binding; once it appears, ng-disabled is also resolved.
      await page.waitForFunction(
        () => {
          const btn = document.querySelector('button.btn-success[ng-click="confirmImport()"]');
          return btn !== null && (btn.textContent ?? '').trim().length > 0;
        },
        { timeout: 10000 }
      );

      const submitButton = page.locator('button.btn-success[ng-click="confirmImport()"]');
      const isDisabled = await submitButton.isDisabled();

      if (isDisabled) {
        console.log(`[AGILIZE-SCRAPER] No new notes to import (all duplicates). Canceling...`);
        await page.click('button.btn-danger[ng-click="openCancelConfirmModal()"]');
        return true;
      } else {
        console.log(`[AGILIZE-SCRAPER] Found new notes. Confirming import...`);
        await submitButton.click();
        await waitForAppReady(page);
        console.log(`[AGILIZE-SCRAPER] Successfully imported ${filePath} via scraper.`);
        return true;
      }
    } catch (error: any) {
      console.error(`[AGILIZE-SCRAPER] Scraper error:`, error);
      return false;
    } finally {
      if (browser) {
        await browser.close();
      }
    }
  }
}

