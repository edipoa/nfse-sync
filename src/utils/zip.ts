import * as fs from 'fs';
import * as path from 'path';
import archiver from 'archiver';

/**
 * Zips a single file or an array of files into a destination ZIP file.
 * @param sourceFiles Array of absolute paths to files, or a single file path string
 * @param outputZipPath Absolute path where the ZIP should be created
 * @returns A promise that resolves when the ZIP is completely created
 */
export async function createZip(sourceFiles: string | string[], outputZipPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const outputDir = path.dirname(outputZipPath);
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    const output = fs.createWriteStream(outputZipPath);
    const archive = archiver('zip', {
      zlib: { level: 9 } // Sets the compression level.
    });

    output.on('close', () => {
      console.log(`[ZIP] Archive created: ${outputZipPath} (${archive.pointer()} total bytes)`);
      resolve();
    });

    archive.on('error', (err) => {
      console.error('[ZIP] Error creating archive:', err);
      reject(err);
    });

    archive.pipe(output);

    const files = Array.isArray(sourceFiles) ? sourceFiles : [sourceFiles];
    
    for (const file of files) {
      if (fs.existsSync(file)) {
        const fileName = path.basename(file);
        archive.file(file, { name: fileName });
      } else {
        console.warn(`[ZIP] Warning: File not found for zipping: ${file}`);
      }
    }

    archive.finalize();
  });
}
