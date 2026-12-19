// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  Badge,
  Button,
  buttonClass,
  Card,
  CHIP_CLASS,
  describedBy,
  EmptyState,
  Field,
  GO_CLASS,
  PageFrame,
  PageHeader,
  ROUND_CLASS,
} from './components';

afterEach(cleanup);

describe('UI building blocks', () => {
  it('renders a plain button by default, never an accidental submit', () => {
    render(<Button>บันทึก</Button>);
    expect(screen.getByRole('button', { name: 'บันทึก' }).getAttribute('type')).toBe('button');
  });

  it('keeps an explicit submit type and extra classes', () => {
    render(
      <Button type="submit" variant="danger" className="mt-2">
        ลบ
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'ลบ' });
    expect(button.getAttribute('type')).toBe('submit');
    expect(button.className).toContain('bg-bad');
    expect(button.className).toContain('mt-2');
  });

  it('has a class for each variant', () => {
    expect(buttonClass('secondary')).toContain('border');
    // An outlined control fills in under the pointer, so the change cannot be missed.
    expect(buttonClass('ghost')).toContain('hover:bg-ink');
    expect(buttonClass('secondary')).toContain('hover:text-paper');
    // Even the quietest control looks pressable: never bare text.
    for (const variant of ['primary', 'secondary', 'danger', 'ghost'] as const) {
      expect(buttonClass(variant)).toMatch(/\b(border|bg-)/);
      expect(buttonClass(variant)).toContain('min-h-11');
    }
  });

  it('shows a hand, lifts under the pointer and gives when pressed, on every kind of control', () => {
    for (const control of [
      buttonClass('primary'),
      buttonClass('secondary'),
      buttonClass('danger'),
      buttonClass('ghost'),
      GO_CLASS,
      CHIP_CLASS,
      ROUND_CLASS,
    ]) {
      expect(control).toContain('cursor-pointer');
      expect(control).toContain('hover:-translate-y-0.5');
      expect(control).toContain('active:scale-[0.97]');
      expect(control).toContain('motion-reduce:transform-none');
    }
    expect(buttonClass('primary')).toContain('hover:ring-4');
    for (const control of [GO_CLASS, CHIP_CLASS, ROUND_CLASS]) {
      expect(control).toContain('hover:bg-ink');
    }
  });

  it('renders cards, headers, badges and empty states', () => {
    render(
      <>
        <PageHeader title="แบรนด์" description="คำอธิบาย" actions={<span>ปุ่ม</span>} />
        <PageFrame>ในกรอบ</PageFrame>
        <PageHeader title="เปล่า" />
        <Card title="หัวข้อ">เนื้อหา</Card>
        <Card>ไม่มีหัวข้อ</Card>
        <Badge tone="success">พร้อม</Badge>
        <Badge>ทั่วไป</Badge>
        <EmptyState>ยังไม่มี</EmptyState>
      </>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'แบรนด์' })).toBeTruthy();
    expect(screen.getByText('คำอธิบาย')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'หัวข้อ' })).toBeTruthy();
    expect(screen.getByText('พร้อม').className).toContain('bg-ok-soft');
    expect(screen.getByText('ยังไม่มี')).toBeTruthy();
    expect(screen.getByText('ในกรอบ')).toBeTruthy();
  });

  it('links a field to its label, hint and error for screen readers', () => {
    render(
      <Field id="name" label="ชื่อ" hint="ไม่เกิน 200 ตัว" error="กรุณากรอก">
        <input id="name" {...describedBy('name', 'กรุณากรอก')} />
      </Field>,
    );
    const input = screen.getByLabelText('ชื่อ');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('name-error');
    expect(document.getElementById('name-error')?.textContent).toBe('กรุณากรอก');
    expect(screen.getByText('ไม่เกิน 200 ตัว')).toBeTruthy();
  });

  it('marks a valid field as valid', () => {
    expect(describedBy('x', undefined)).toEqual({ 'aria-invalid': false });
  });
});
