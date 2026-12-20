import { describe, expect, it } from 'vitest';
import { extractionFailureText } from './extraction-text';

describe('extractionFailureText', () => {
  it('says the real cause when the server has no AI key, and does not ask for more documents', () => {
    const text = extractionFailureText('extraction_failed: CONFIG_INVALID');
    expect(text).toContain('ไม่มี API key');
    expect(text).toContain('ร่างโปรไฟล์ด้วย Claude');
    expect(text).not.toContain('เพิ่มเอกสาร');
    expect(text).not.toContain('CONFIG_INVALID');
  });

  it('keeps the old advice, with the reason, for any other failure', () => {
    expect(extractionFailureText('extraction_failed: TIMEOUT')).toBe(
      'ร่างไม่สำเร็จ (extraction_failed: TIMEOUT) ลองเพิ่มเอกสารที่มีรายละเอียดของแบรนด์มากขึ้น แล้วเริ่มใหม่ด้วย Claude',
    );
    expect(extractionFailureText(undefined)).toBe(
      'ร่างไม่สำเร็จ ลองเพิ่มเอกสารที่มีรายละเอียดของแบรนด์มากขึ้น แล้วเริ่มใหม่ด้วย Claude',
    );
  });
});
