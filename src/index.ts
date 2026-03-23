import cron from 'node-cron';
import { runSyncJob } from './jobs/check-nfse.job';
import { config } from './config';

console.log('=====================================================');
console.log('          NFS-e Agilize Sync Service Started         ');
console.log('=====================================================');
console.log(`Cron Schedule: ${config.cronSchedule}`);

// Validate Cron Expression
if (!cron.validate(config.cronSchedule)) {
  console.error(`Invalid Cron Expression: ${config.cronSchedule}`);
  process.exit(1);
}

// Register Cron Job
// cron.schedule(config.cronSchedule, () => {
//   console.log('[CRON] Triggering scheduled job...');
//   runSyncJob();
// });

// Optionally, run it immediately on startup
// so you can test it without waiting for the cron trigger. // UNCOMMENT TO RUN IMMEDIATELY:
runSyncJob();

console.log('Service is healthy and waiting for the next cron execution...');
