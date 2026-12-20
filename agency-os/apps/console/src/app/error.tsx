'use client';

import type { ReactNode } from 'react';
import { Button, buttonClass } from '../ui/components';

/**
 * Anything a page did not handle. Shows no error details: in production Next.js replaces the
 * message anyway, and the digest lets the server log be found.
 */
export default function ErrorPage({
  error,
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}): ReactNode {
  return (
    <main className="mx-auto mt-24 w-[calc(100%-2rem)] max-w-md rounded-lg border border-line bg-panel p-8 text-center">
      <h1 className="text-xl font-semibold">เกิดข้อผิดพลาด</h1>
      <p className="mt-2 text-sm text-muted">ระบบไม่สามารถแสดงหน้านี้ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง</p>
      {error.digest === undefined ? null : (
        <p className="mt-2 text-xs text-muted">รหัสอ้างอิง {error.digest}</p>
      )}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button onClick={reset}>ลองใหม่</Button>
        <a href="/" className={buttonClass('secondary')}>
          กลับหน้าหลัก
        </a>
      </div>
    </main>
  );
}
