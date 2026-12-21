import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_TEXT_CHARS = 50_000;

export class ValidationError extends Error {}

/** Turn an uploaded file into clean text, or throw ValidationError with a user-facing reason. */
export async function extractText(file) {
  if (!file) throw new ValidationError('No file uploaded (field name must be "file")');
  const { originalname = '', buffer } = file;
  if (!buffer?.length) throw new ValidationError('The file is empty');
  const lower = originalname.toLowerCase();
  let text;
  if (lower.endsWith('.txt')) {
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
    catch { throw new ValidationError('The TXT file is not valid UTF-8 text'); }
  } else if (lower.endsWith('.pdf')) {
    if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new ValidationError('The file does not look like a PDF');
    try {
      const pdfParse = require('pdf-parse/lib/pdf-parse.js'); // avoid pdf-parse index.js debug-mode bug
      text = (await pdfParse(buffer)).text;
    } catch { throw new ValidationError('The PDF could not be read (corrupt or encrypted)'); }
  } else {
    throw new ValidationError('Only .txt and text-based .pdf files are accepted');
  }
  if (text.includes('\u0000')) throw new ValidationError('The file contains binary data');
  text = text.replace(/\r\n/g, '\n').trim();
  if (!text) throw new ValidationError('No text found in the file (scanned PDFs are not supported)');
  if (text.length > MAX_TEXT_CHARS) throw new ValidationError(`The document is too long (max ${MAX_TEXT_CHARS} characters)`);
  return text;
}
