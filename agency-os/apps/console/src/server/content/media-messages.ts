import { problemMessage, type ApiProblem } from '../api/problem';

/** What each refusal of the media library means for the person at the page. */
const REASONS: Readonly<Record<string, string>> = {
  images_only: 'รูปแบบนี้ใช้ได้เฉพาะรูปภาพ',
  one_video: 'รีลใช้วิดีโอได้ 1 ไฟล์ และใส่รูปปนไม่ได้',
  images_or_one_video: 'ใส่ได้เฉพาะรูปภาพ หรือวิดีโอ 1 ไฟล์ ใส่ปนกันไม่ได้',
  at_most_three: 'สตอรี่ใส่ได้ไม่เกิน 3 ไฟล์',
  one_image: 'โพสต์ Google Business ใส่รูปได้ 1 รูป',
  instagram_needs_jpeg: 'Instagram รับเฉพาะรูป JPG กรุณาแปลงไฟล์ PNG เป็น JPG ก่อน',
  storage_quota_reached: 'พื้นที่เก็บไฟล์ของลูกค้ารายนี้เต็มแล้ว',
  no_media: 'โพสต์นี้ยังไม่มีรูปหรือวิดีโอให้ตรวจ',
  sound_not_heard: 'เปิดคลิปฟังเสียงให้จบก่อน แล้วติ๊กช่อง "เปิดคลิปฟังเสียงจนจบแล้ว เสียงดี" เหนือปุ่ม',
  set_needs_files: 'ชุดนี้ยังไม่มีไฟล์ ใส่รูปหรือวิดีโอก่อนส่งตรวจ',
  at_most_three_clips: 'ชุดหนึ่งใส่คลิปได้ไม่เกิน 3 คลิป',
  no_approved_profile: 'แบรนด์นี้ยังไม่มีโปรไฟล์ที่อนุมัติ ระบบจึงตรวจคำให้ไม่ได้ ไปที่ข้อมูลแบรนด์แล้วอนุมัติโปรไฟล์ก่อน',
  media_in_use: 'มีโพสต์ที่ส่งตรวจหรืออนุมัติแล้วใช้ไฟล์นี้อยู่ จึงแก้ไม่ได้',
};

export function mediaProblemMessage(problem: ApiProblem): string {
  return REASONS[problem.reason ?? ''] ?? problemMessage(problem);
}
