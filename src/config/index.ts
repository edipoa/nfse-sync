import * as dotenv from 'dotenv';
import path from 'path';

dotenv.config();

export const config = {
  // WebService
  nfseWsdlUrl: process.env.NFSE_WSDL_URL || 'https://chapeco.meumunicipio.online/abrasf/ws?wsdl',
  providerCnpj: process.env.PROVIDER_CNPJ || '',
  providerInscricaoMunicipal: process.env.PROVIDER_IM || '',
  
  // A1 Certificate Configuration (Optional, usually required for ABRASF)
  certificatePath: process.env.CERTIFICATE_PATH ? path.resolve(process.env.CERTIFICATE_PATH) : '',
  certificatePassword: process.env.CERTIFICATE_PASSWORD || '',

  // Agilize Configuration
  agilizeApiUrl: process.env.AGILIZE_API_URL || 'https://api.agilize.com.br/v1/nfse/import',
  agilizeToken: process.env.AGILIZE_TOKEN || '',
  agilizeCnpj: process.env.AGILIZE_CNPJ || '',
  agilizePassword: process.env.AGILIZE_PASSWORD || '',

  // Cron schedule (e.g. "0 0 21 * *" -> Midnight on the 21st of every month)
  cronSchedule: process.env.CRON_SCHEDULE || '0 0 21 * *',
  
  // Storage path for JSON tracking
  storagePath: path.resolve(__dirname, '../../data/processed.json'),
  
  // Temp path for XMLs & ZIP
  tempPath: path.resolve(__dirname, '../../temp')
};
