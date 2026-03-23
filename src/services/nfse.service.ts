import * as soap from 'soap';
import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';
import { config } from '../config';

// Structure of the returned NFS-e XMLs
export interface NfseResult {
  xmls: string[];
  rawResponse: string;
}

export class NfseService {
  private wsdlUrl: string;
  private httpsAgent?: https.Agent;

  constructor() {
    this.wsdlUrl = config.nfseWsdlUrl;
    this.setupHttpsAgent();

    if (!fs.existsSync(config.tempPath)) {
      fs.mkdirSync(config.tempPath, { recursive: true });
    }
  }

  /**
   * Reads the .pfx A1 Certificate and configures an HTTPS agent.
   * This is commonly required for mutual TLS with Brazilian municipal WebServices.
   */
  private setupHttpsAgent() {
    if (config.certificatePath && config.certificatePassword) {
      try {
        if (fs.existsSync(config.certificatePath)) {
          const pfx = fs.readFileSync(config.certificatePath);
          this.httpsAgent = new https.Agent({
            pfx: pfx,
            passphrase: config.certificatePassword,
            rejectUnauthorized: false // Note: Depending on the SEFAZ/Prefecture chain, you might need this
          });
          console.log('[NFSE] Certificate loaded and HTTPS agent configured.');
        } else {
          console.warn(`[NFSE] Certificate file not found at ${config.certificatePath}`);
        }
      } catch (error) {
        console.error('[NFSE] Error loading the certificate:', error);
      }
    }
  }

  /**
   * Queries the ABRASF WebService for NFS-e issued by the provider in a specific period.
   * @param startDate Initial date (e.g., '2023-10-01')
   * @param endDate Final date (e.g., '2023-10-31')
   */
  public async getInvoicesByPeriod(startDate: string, endDate: string): Promise<NfseResult> {
    console.log(`[NFSE] Requesting invoices for period: ${startDate} to ${endDate}`);

    return new Promise((resolve, reject) => {
      // Create SOAP Client
      soap.createClient(this.wsdlUrl, {
        wsdl_options: this.httpsAgent ? { agent: this.httpsAgent } : {}
      }, (err, client) => {
        if (err) {
          console.error('[NFSE] Failed to create SOAP client from WSDL:', err);
          return reject(err);
        }

        // If mutual TLS is required at request level:
        if (this.httpsAgent) {
          client.setSecurity(new soap.ClientSSLSecurity(
            '',
            '',
            {
              pfx: fs.readFileSync(config.certificatePath),
              passphrase: config.certificatePassword,
              rejectUnauthorized: false
            }
          ));
        }

        // Example XML Payload for ABRASF ConsultarNfsePorPeriodo / ConsultarNfseServicoPrestado
        // NOTE: The exact namespace, wrapper, and tags vary sharply between cities.
        // This is a generic ABRASF v2.x representation. You will likely need to adjust the outer shell
        // matching Chapecó's exact schema.
        const xmlPayload = `
<ConsultarNfseServicoPrestadoEnvio xmlns="http://www.abrasf.org.br/nfse.xsd">
  <Prestador>
    <CpfCnpj>
      <Cnpj>${config.providerCnpj}</Cnpj>
    </CpfCnpj>
    <InscricaoMunicipal>${config.providerInscricaoMunicipal}</InscricaoMunicipal>
  </Prestador>

  <PeriodoEmissao>
    <DataInicial>${startDate}</DataInicial>
    <DataFinal>${endDate}</DataFinal>
  </PeriodoEmissao>

  <Pagina>1</Pagina>
</ConsultarNfseServicoPrestadoEnvio>
`;

        const args = {
          xml: {
            $xml: `<![CDATA[${xmlPayload}]]>`
          }
        };
        // Attempting to call ConsultarNfseServicoPrestado (or ConsultarNfsePorPeriodo check WSDL)
        // Usually the client exposes methods matching the operations in the WSDL.
        // We're wrapping it in a generic call here but you must check the exact method name:
        // client.describe() returns available methods.
        console.log('Describe', client.describe().AbrasfService.AbrasfPort.ConsultarNfseServicoPrestado);

        const methodName = client.ConsultarNfseServicoPrestado ? 'ConsultarNfseServicoPrestado' : 'ConsultarNfsePorPeriodo';

        if (!client[methodName]) {
          console.warn(`[NFSE] Warning: Expected methods not found. Available methods:`, Object.keys(client));
        }

        client.on("request", (xml) => {
          console.log("SOAP REQUEST:");
          console.log(xml);
        });

        const service = client.AbrasfService.AbrasfPort;

        service.ConsultarNfseServicoPrestado(args, (err2: any, result: any, rawResponse: string, soapHeader: any, rawRequest: string) => {
          if (err2) {
            console.error('[NFSE] SOAP Request Error:', err2);
            return reject(err2);
          }

          const xmls: string[] = [];

          // The parsing depends heavily on how the specific municipality returns the envelope.
          // Usually, it's returning a list of `CompNfse` strings inside the payload.
          // We will attempt a generic extraction or just return the raw response for you to parse.

          // Placeholder extraction logic (adjust based on actual Chapecó response structure)
          console.log('result', result);

          const responseXml = result?.ConsultarNfseServicoPrestadoResult;

          if (responseXml) {
            const matches = responseXml.match(/<CompNfse[\s\S]*?<\/CompNfse>/g);

            if (matches) {
              xmls.push(...matches);
            }
          } else {
            console.log('[NFSE] No invoices found or unexpected response structure.');
            // Fallback: search for <Nfse> or <CompNfse> tags in raw string
            const matches = rawResponse ? rawResponse.match(/<CompNfse[\s\S]*?<\/CompNfse>/g) : null;
            if (matches) {
              xmls.push(...matches);
            }
          }

          resolve({
            xmls,
            rawResponse
          });
        });
      });
    });
  }

  /**
   * Saves the extracted XML string to the local filesystem
   */
  public saveXmlLocally(xmlContent: string, filename: string): string {
    const fullPath = path.join(config.tempPath, filename);
    fs.writeFileSync(fullPath, xmlContent, 'utf8');
    console.log(`[NFSE] File saved to ${fullPath}`);
    return fullPath;
  }
}
