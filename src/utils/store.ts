import * as fs from 'fs';
import * as path from 'path';

export interface ProcessedStore {
  processedMonths: string[]; // Format: 'YYYY-MM'
}

export class Store {
  private storePath: string;

  constructor(storePath: string) {
    this.storePath = storePath;
    this.ensureStoreExists();
  }

  private ensureStoreExists(): void {
    const dir = path.dirname(this.storePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    
    if (!fs.existsSync(this.storePath)) {
      this.write({ processedMonths: [] });
    }
  }

  public read(): ProcessedStore {
    try {
      const data = fs.readFileSync(this.storePath, 'utf8');
      return JSON.parse(data) as ProcessedStore;
    } catch (error) {
      console.error('Error reading store file:', error);
      return { processedMonths: [] };
    }
  }

  public write(data: ProcessedStore): void {
    try {
      fs.writeFileSync(this.storePath, JSON.stringify(data, null, 2), 'utf8');
    } catch (error) {
      console.error('Error writing to store file:', error);
    }
  }

  public isMonthProcessed(yearMonth: string): boolean {
    const store = this.read();
    return store.processedMonths.includes(yearMonth);
  }

  public markMonthAsProcessed(yearMonth: string): void {
    const store = this.read();
    if (!store.processedMonths.includes(yearMonth)) {
      store.processedMonths.push(yearMonth);
      this.write(store);
    }
  }
}
