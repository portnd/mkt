import { problemMessage, type ApiProblem } from '../api/problem';
import type { ItemPublishing } from '../api/content-publishing-client';

/** Why an item cannot be posted automatically, and what to do about it. */
const PROBLEMS: Readonly<Record<NonNullable<ItemPublishing['problem']>, string>> = {
  channel_not_supported: 'ช่องทางนี้ยังโพสต์อัตโนมัติไม่ได้ ต้องโพสต์เอง',
  format_not_supported: 'โพสต์อัตโนมัติได้เฉพาะรูปแบบแคปชั่น แบบอื่นต้องโพสต์เอง',
  not_approved: 'จะโพสต์ได้เมื่ออนุมัติและตั้งเวลาแล้ว',
  empty_post: 'ยังไม่มีข้อความ',
  text_too_long: 'ข้อความยาวเกิน 2,200 ตัวอักษรที่ Instagram รับได้',
  needs_media: 'Instagram ต้องมีรูปหรือวิดีโอ',
  image_too_large: 'Facebook รับรูปไม่เกิน 4 MB',
  image_shape: 'Instagram รับรูปสัดส่วน 4:5 ถึง 1.91:1',
  video_length: 'วิดีโอสั้นหรือยาวเกินไป Facebook รับ 3 ถึง 90 วินาที Instagram รับไม่เกิน 15 นาที',
  video_shape: 'รีลของ Facebook ต้องเป็นวิดีโอแนวตั้ง 9:16',
  images_or_one_video: 'ใส่ได้เฉพาะรูปภาพ หรือวิดีโอ 1 ไฟล์ ใส่ปนกันไม่ได้',
  ai_label_by_hand: 'รูปที่สร้างด้วย AI ต้องโพสต์เอง เพื่อติดป้าย AI บน Facebook ให้ถูกต้อง',
};

/** What happened when the system posted. Codes come from the API; a new one reads generally. */
const ERRORS: Readonly<Record<string, string>> = {
  ...PROBLEMS,
  too_late: 'เลยเวลาที่ตั้งไว้เกิน 6 ชั่วโมง ระบบจึงไม่โพสต์ กรุณาตั้งเวลาใหม่',
  token_refused: 'Facebook ไม่รับสิทธิ์ที่เชื่อมไว้แล้ว กรุณาเชื่อมเพจใหม่',
  permission_missing: 'สิทธิ์ที่เชื่อมไว้ยังไม่ให้โพสต์ กรุณาเชื่อมเพจใหม่ด้วยสิทธิ์ที่ครบ',
  rejected: 'แพลตฟอร์มไม่รับโพสต์นี้',
  file_missing: 'หาไฟล์ของโพสต์ไม่พบ',
  processing_failed: 'แพลตฟอร์มประมวลผลวิดีโอไม่สำเร็จ',
  unreachable: 'ติดต่อแพลตฟอร์มไม่ได้ ระบบจะลองใหม่เอง',
  rate_limited: 'แพลตฟอร์มให้รอก่อน ระบบจะลองใหม่เอง',
  unknown_outcome: 'ไม่แน่ใจว่าโพสต์ขึ้นแล้วหรือยัง กรุณาเปิดเพจดู',
  possible_duplicate: 'แพลตฟอร์มแจ้งว่าเหมือนโพสต์ที่มีอยู่แล้ว กรุณาเปิดเพจดู',
  no_link: 'โพสต์ขึ้นแล้ว แต่ระบบหาลิงก์ไม่เจอ',
  not_posted: 'ตรวจแล้วว่าไม่ขึ้น กรุณาตั้งเวลาใหม่',
  not_configured: 'ระบบยังตั้งค่าการโพสต์ไม่ครบ โพสต์นี้จะรอไว้ก่อน',
};

export const postProblemText = (problem: NonNullable<ItemPublishing['problem']>): string =>
  PROBLEMS[problem];

export const postErrorText = (code: string): string => ERRORS[code] ?? 'โพสต์ไม่สำเร็จ';

/** Why the numbers of an account could not be read (ADR 0081); posting's own words do not fit. */
const READ_ERRORS: Readonly<Record<string, string>> = {
  token_refused: 'สิทธิ์ที่เชื่อมไว้ใช้ไม่ได้แล้ว กรุณาเชื่อมเพจใหม่',
  permission_missing: 'สิทธิ์ที่เชื่อมไว้ยังดูตัวเลขไม่ได้ กรุณาเชื่อมเพจใหม่ด้วยสิทธิ์ที่ครบ',
  unreachable: 'ติดต่อแพลตฟอร์มไม่ได้ ระบบจะลองใหม่เอง',
  rate_limited: 'แพลตฟอร์มให้รอก่อน ระบบจะลองใหม่เอง',
};

export const readErrorText = (code: string): string =>
  READ_ERRORS[code] ?? 'ดึงตัวเลขล่าสุดไม่สำเร็จ ระบบจะลองใหม่เอง';

/** What each refusal of the connect form means. */
const REFUSALS: Readonly<Record<string, string>> = {
  token_refused: 'Facebook ไม่รับโทเค็นนี้ อาจหมดอายุหรือคัดลอกมาไม่ครบ',
  permission_missing: 'โทเค็นนี้ยังไม่มีสิทธิ์ดูหรือโพสต์ในเพจ',
  no_pages: 'โทเค็นนี้ยังเข้าถึงเพจไหนไม่ได้เลย',
  page_not_reached: 'โทเค็นนี้เข้าถึงเพจที่เลือกไม่ได้',
  posting_now: 'ระบบกำลังส่งโพสต์นี้อยู่ รอสักครู่แล้วลองใหม่',
  nothing_to_check: 'โพสต์นี้ไม่ได้รอการตรวจแล้ว',
};

export const publishingRefusal = (problem: ApiProblem): string =>
  REFUSALS[problem.reason ?? ''] ?? problemMessage(problem);
