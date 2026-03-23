import * as fs from 'fs';
import * as path from 'path';
import { Store } from '../utils/store';
import { config } from '../config';
import { NfseService } from '../services/nfse.service';
import { createZip } from '../utils/zip';
import { AgilizeService } from '../services/agilize.service';

/**
 * Helper to get the first and last day of the current month (or a target month).
 */
function getMonthDates(date: Date = new Date()): { startDate: string, endDate: string, yearMonth: string } {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');

  // Format YYYY-MM
  const yearMonth = `${year}-${month}`;

  // First day of current month
  const startDateObj = new Date(year, date.getMonth(), 1);
  // Last day of current month
  const endDateObj = new Date(year, date.getMonth() + 1, 0);

  const startDate = `${startDateObj.getFullYear()}-${String(startDateObj.getMonth() + 1).padStart(2, '0')}-${String(startDateObj.getDate()).padStart(2, '0')}`;
  const endDate = `${endDateObj.getFullYear()}-${String(endDateObj.getMonth() + 1).padStart(2, '0')}-${String(endDateObj.getDate()).padStart(2, '0')}`;

  return { startDate, endDate, yearMonth };
}

/**
 * Core orchestration logic for grabbing the invoices and shipping to Agilize.
 */
export async function runSyncJob() {
  console.log(`\n--- Starting NFS-e Sync Job at ${new Date().toISOString()} ---`);

  const store = new Store(config.storagePath);
  const { startDate, endDate, yearMonth } = getMonthDates(); // Consult current month

  // 1. Check if we already processed this month to avoid duplicates
  if (store.isMonthProcessed(yearMonth)) {
    console.log(`[JOB] Month ${yearMonth} is already processed. Skipping execution.`);
    return;
  }

  console.log(`[JOB] Processing month ${yearMonth} (${startDate} to ${endDate})`);

  try {
    // 2. Query ABRASF WebService
    const nfseService = new NfseService();
    const result = await nfseService.getInvoicesByPeriod(startDate, endDate);

    if (result.xmls.length === 0) {
      console.log(`[JOB] No invoices found for month ${yearMonth}. Will check again on next cron run.`);
      // We don't mark as processed here, so the cron checks again tomorrow (e.g., if the invoice is delayed).
      // Or if you only issue strictly on the 20th, it will retry until it finds it.
      return;
    }

    console.log(`[JOB] Found ${result.xmls.length} invoice(s) for ${yearMonth}.`);

    // 3. Save XMLs locally
    const savedXmlPaths: string[] = [];
    for (let i = 0; i < result.xmls.length; i++) {
      const filename = `NotaFiscal_${yearMonth}_${i + 1}.xml`;
      const localPath = nfseService.saveXmlLocally(result.xmls[i], filename);
      savedXmlPaths.push(localPath);
    }

    // 4. Zip the files
    const zipFilename = `NFSE_${config.providerCnpj}_${yearMonth}.zip`;
    const zipFilePath = path.join(config.tempPath, zipFilename);
    await createZip(savedXmlPaths, zipFilePath);

    // 5. Upload to Agilize
    const agilizeService = new AgilizeService();
    // let success = await agilizeService.uploadInvoices(zipFilePath, yearMonth);

    // 5.1 Fallback if API fails
    // if (!success) {
    console.log(`[JOB] API Upload failed! Attempting to fallback via Web Scraper...`);
    let success = await agilizeService.uploadInvoicesFallback(zipFilePath, yearMonth);
    // }

    // 6. Mark as processed if success
    if (success) {
      console.log(`[JOB] Successfully synced ${yearMonth} with Agilize.`);
      store.markMonthAsProcessed(yearMonth);

      // Optional: Cleanup temp files after successful upload
      // fs.unlinkSync(zipFilePath);
      // savedXmlPaths.forEach(p => fs.unlinkSync(p));
    } else {
      console.warn(`[JOB] Failed to upload to Agilize. Will retry on next cron run.`);
    }

  } catch (error) {
    console.error(`[JOB] Unexpected error during sync job execution:`, error);
  } finally {
    console.log(`--- Finished NFS-e Sync Job at ${new Date().toISOString()} ---\n`);
  }
}
