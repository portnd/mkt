/**
 * What a failed AI draft of the brand profile tells the team (ADR 0030). The server has no
 * Anthropic API key by decision: Claude drafts through the connector instead. A draft that fails
 * for that reason says so, rather than asking for more documents that would change nothing
 * (founder, 20 Dec 2026: "CONFIG_INVALID" and a wrong hint).
 */
export function extractionFailureText(reason: string | undefined): string {
  if (reason !== undefined && reason.includes('CONFIG_INVALID')) {
    return (
      'ร่างไม่สำเร็จ เพราะเซิร์ฟเวอร์ไม่ได้เชื่อมต่อ AI ของตัวเอง (ไม่มี API key ตามที่เราตกลงกันไว้) ' +
      'ให้ใช้ Claude ร่างแทน ตามกล่อง “ร่างโปรไฟล์ด้วย Claude” ในหน้าโปรไฟล์แบรนด์'
    );
  }
  return `ร่างไม่สำเร็จ${reason === undefined ? '' : ` (${reason})`} ลองเพิ่มเอกสารที่มีรายละเอียดของแบรนด์มากขึ้น แล้วเริ่มใหม่ด้วย Claude`;
}
