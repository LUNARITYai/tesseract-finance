import { OcrMetadata, Receipt, ReceiptPage } from '../app/api/models';

export function aReceipt(overrides: Partial<Receipt> = {}): Receipt {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    status: 'done',
    content_type: 'image/jpeg',
    raw_text: null,
    ocr_metadata: null,
    error: null,
    expense_id: null,
    confirmed: false,
    created_at: '2026-12-12T10:00:00Z',
    updated_at: '2026-12-12T10:00:00Z',
    ...overrides,
  };
}

export function aReceiptPage(items: Receipt[]): ReceiptPage {
  return { items, total: items.length, limit: 20, offset: 0 };
}

export function aReading(overrides: Partial<OcrMetadata> = {}): OcrMetadata {
  return {
    engine: 'tesseract',
    engine_version: '5.5.0',
    languages: 'pol+eng',
    mean_word_confidence: 87.4,
    extraction: { amount: '42.50', currency: 'PLN', date: '2026-12-11' },
    extractor_version: 1,
    ...overrides,
  };
}
