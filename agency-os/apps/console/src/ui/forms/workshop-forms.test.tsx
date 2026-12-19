// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UsesAnswer } from '../../server/actions/content-workshop-handlers';
import type { FormState } from '../../server/actions/form-state';
import { usesLine, WorkshopAddForm, WorkshopRemoveButton } from './workshop-forms';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SHA = 'a'.repeat(64);
const DONE: FormState = { status: 'success', message: 'ลบ mod.jpg แล้ว' };
const ready = (name: string | RegExp) =>
  waitFor(() => {
    const button = screen.getByRole<HTMLButtonElement>('button', { name });
    if (button.disabled) throw new Error('not ready');
    return button;
  });

describe('usesLine', () => {
  it('says where a file is used, or that nothing uses it', () => {
    expect(usesLine({ posts: 3, templates: ['every-nail', 'gaze'] })).toBe(
      'ชิ้นที่ทำแล้ว 3 ชิ้น / แม่แบบ: every-nail, gaze ใช้ไฟล์นี้อยู่',
    );
    expect(usesLine({ posts: 1, templates: [] })).toBe('ชิ้นที่ทำแล้ว 1 ชิ้น ใช้ไฟล์นี้อยู่');
    expect(usesLine({ posts: 0, templates: [] })).toBe('ยังไม่มีชิ้นงานหรือแม่แบบไหนใช้ไฟล์นี้');
  });
});

describe('WorkshopRemoveButton', () => {
  const files = [
    { path: 'pictures/mod.jpg', sha256: SHA },
    { path: 'pictures/mod-cut.png', sha256: SHA },
  ];
  const show = (
    answer: UsesAnswer = { status: 'found', posts: 2, templates: ['every-nail'] },
    done: FormState = DONE,
    shown = files,
  ) => {
    const findUses = vi.fn((_path: string) => Promise.resolve(answer));
    const remove = vi.fn((_files: readonly { path: string; sha256: string }[]) =>
      Promise.resolve(done),
    );
    render(<WorkshopRemoveButton name="mod" files={shown} findUses={findUses} remove={remove} />);
    return { findUses, remove };
  };

  it('says what goes and where it is used before it removes anything', async () => {
    const user = userEvent.setup();
    const { findUses, remove } = show();
    await user.click(await ready('ลบ'));
    expect(findUses).toHaveBeenCalledWith('pictures/mod.jpg');
    const confirm = await screen.findByRole('group', { name: 'ยืนยันการลบ mod' });
    expect(confirm.textContent).toContain('ลบ mod และภาพตัดพื้น ลบแล้วกู้คืนไม่ได้');
    expect(confirm.textContent).toContain('ชิ้นที่ทำแล้ว 2 ชิ้น / แม่แบบ: every-nail ใช้ไฟล์นี้อยู่');
    expect(remove).not.toHaveBeenCalled();
    await user.click(await ready('ลบเลย'));
    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith(files);
    });
    expect((await screen.findByRole('status')).textContent).toBe('ลบ mod.jpg แล้ว');
  });

  it('lets the person change their mind, and still removes when uses cannot be read', async () => {
    const user = userEvent.setup();
    const failed: FormState = { status: 'error', message: 'ไฟล์นี้เปลี่ยนไปแล้ว' };
    const { remove } = show({ status: 'error', message: 'ระบบไม่ตอบ' }, failed, files.slice(0, 1));
    await user.click(await ready('ลบ'));
    const confirm = await screen.findByRole('group');
    expect(confirm.textContent).toContain('ลบ mod ลบแล้วกู้คืนไม่ได้');
    expect(confirm.textContent).toContain('ดูไม่ได้ว่าใช้ที่ไหนบ้าง: ระบบไม่ตอบ');
    await user.click(await ready('ไม่ลบ'));
    expect(screen.queryByRole('group')).toBeNull();
    expect(remove).not.toHaveBeenCalled();
    await user.click(await ready('ลบ'));
    await user.click(await ready('ลบเลย'));
    expect((await screen.findByRole('alert')).textContent).toBe('ไฟล์นี้เปลี่ยนไปแล้ว');
    // A refused removal keeps the question open, to try again or to cancel.
    expect(screen.getByRole('group')).toBeTruthy();
  });

  it('shows nothing without a file', () => {
    const { container } = render(
      <WorkshopRemoveButton name="x" files={[]} findUses={vi.fn()} remove={vi.fn()} />,
    );
    expect(container.innerHTML).toBe('');
  });
});

describe('WorkshopAddForm', () => {
  const show = (
    taken: readonly string[] = [],
    answer: () => Promise<Response> = () => Promise.resolve(Response.json({}, { status: 201 })),
    noted: FormState = { status: 'success', message: 'เพิ่ม 1 ไฟล์แล้ว' },
  ) => {
    const send = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockImplementation(answer);
    vi.stubGlobal('fetch', send);
    const record = vi.fn(
      (_added: { folder: 'raw' | 'music'; names: readonly string[]; source: unknown }) =>
        Promise.resolve(noted),
    );
    render(<WorkshopAddForm folder="/content-media/t/b" taken={taken} record={record} />);
    return { send, record };
  };
  const file = (name: string, type = 'image/jpeg', bytes = 'x') =>
    new File([bytes], name, { type });
  const picker = () => screen.getByLabelText<HTMLInputElement>('เลือกไฟล์');

  it('shows the file picker as a pressable button, never as a text field', () => {
    show();
    expect(picker().className).toContain('file:min-h-11');
    expect(picker().className).toContain('file:rounded-full');
  });

  it('sends pictures to raw and songs to music by their SHA-256, then notes where they came from', async () => {
    const user = userEvent.setup();
    const { send, record } = show();
    await user.upload(picker(), [file('Shop 1.jpg'), file('tune.mp3', 'audio/mpeg', 'y')]);
    await user.type(screen.getByLabelText('ในไฟล์มีอะไร (ไม่ใส่ก็ได้)'), 'มือลูกค้า');
    await user.click(await ready('เพิ่มไฟล์'));
    await waitFor(() => {
      expect(record).toHaveBeenCalledTimes(2);
    });
    const shaX = '2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881';
    expect(send.mock.calls.map(([url]) => url)).toEqual([
      `/content-media/t/b/workshop?path=raw%2FShop-1.jpg&sha256=${shaX}`,
      expect.stringMatching(/^\/content-media\/t\/b\/workshop\?path=music%2Ftune\.mp3&sha256=/),
    ]);
    expect(send.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    expect(record.mock.calls.map(([added]) => added)).toEqual([
      { folder: 'raw', names: ['Shop-1.jpg'], source: { from: 'ours', shows: 'มือลูกค้า' } },
      { folder: 'music', names: ['tune.mp3'], source: { from: 'ours', shows: 'มือลูกค้า' } },
    ]);
    expect((await screen.findByRole('status')).textContent).toBe('เพิ่ม 1 ไฟล์แล้ว');
  });

  it('asks a found file for its page and licence before sending anything', async () => {
    const user = userEvent.setup();
    const { send, record } = show();
    await user.upload(picker(), file('a.jpg'));
    await user.click(screen.getByLabelText('จากคลังฟรี'));
    await user.click(await ready('เพิ่มไฟล์'));
    expect((await screen.findByRole('alert')).textContent).toBe('กรุณาตรวจสอบข้อมูลที่กรอก');
    expect(screen.getByLabelText('ลิงก์หน้าที่มา').getAttribute('aria-invalid')).toBe('true');
    expect(send).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('ลิงก์หน้าที่มา'), 'https://unsplash.com/photos/x');
    await user.type(screen.getByLabelText('สัญญาอนุญาต'), 'Unsplash License');
    await user.click(await ready('เพิ่มไฟล์'));
    await waitFor(() => {
      expect(record).toHaveBeenCalledWith({
        folder: 'raw',
        names: ['a.jpg'],
        source: {
          from: 'stock',
          page: 'https://unsplash.com/photos/x',
          licence: 'Unsplash License',
        },
      });
    });
  });

  it('refuses before sending: no file, a strange type, a taken name, a big file', async () => {
    // each case on a fresh form, so one refusal never stands in for the next
    const big = file('big.mp4', 'video/mp4');
    Object.defineProperty(big, 'size', { value: 51 * 1024 * 1024 });
    const cases: readonly (readonly [readonly File[], string])[] = [
      [[], 'เลือกไฟล์ก่อน'],
      [[file('run.sh', 'text/plain')], 'run.sh ใช้ไม่ได้'],
      [[file('a.jpg')], 'มีไฟล์ชื่อ a.jpg อยู่แล้ว'],
      [[file('b.jpg'), file('b.jpg')], 'มีไฟล์ชื่อ b.jpg อยู่แล้ว'],
      [[big], 'big.mp4 ใหญ่เกิน 50 MB'],
    ];
    for (const [chosen, message] of cases) {
      cleanup();
      const user = userEvent.setup({ applyAccept: false });
      const { send } = show(['raw/a.jpg']);
      if (chosen.length > 0) await user.upload(picker(), [...chosen]);
      await user.click(await ready('เพิ่มไฟล์'));
      expect((await screen.findByRole('alert', {}, { timeout: 5000 })).textContent).toContain(
        message,
      );
      expect(send).not.toHaveBeenCalled();
    }
  });

  it('notes what arrived when a later file is refused, and says why', async () => {
    const user = userEvent.setup();
    let calls = 0;
    const { record } = show([], () => {
      calls += 1;
      return Promise.resolve(
        calls === 1
          ? Response.json({}, { status: 201 })
          : Response.json({ message: 'ที่เก็บไฟล์ของแบรนด์นี้เต็มแล้ว' }, { status: 409 }),
      );
    });
    await user.upload(picker(), [file('a.jpg'), file('b.jpg', 'image/jpeg', 'z')]);
    await user.click(await ready('เพิ่มไฟล์'));
    expect((await screen.findByRole('alert')).textContent).toBe('ที่เก็บไฟล์ของแบรนด์นี้เต็มแล้ว');
    expect(record).toHaveBeenCalledWith({
      folder: 'raw',
      names: ['a.jpg'],
      source: { from: 'ours' },
    });
  });

  it('says so when the connection drops', async () => {
    const user = userEvent.setup();
    const { record } = show([], () => Promise.reject(new TypeError('Failed to fetch')));
    await user.upload(picker(), file('a.jpg'));
    await user.click(await ready('เพิ่มไฟล์'));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'การเชื่อมต่อขาดระหว่างส่งไฟล์ กรุณาลองใหม่อีกครั้ง',
    );
    expect(record).not.toHaveBeenCalled();
    const silent = vi.fn().mockResolvedValue(new Response('', { status: 502 }));
    vi.stubGlobal('fetch', silent);
    await user.click(await ready('เพิ่มไฟล์'));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('ส่งไฟล์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    });
  });
});
