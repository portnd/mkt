// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BackLink } from './back-link';

afterEach(cleanup);

describe('BackLink', () => {
  it('is a pill with words and an arrow, at least 44 px tall, going where it is told', () => {
    render(<BackLink href="/portal/t/1" label="กลับหน้าหลัก" />);
    const link = screen.getByRole('link', { name: 'กลับหน้าหลัก' });
    expect(link.getAttribute('href')).toBe('/portal/t/1');
    expect(link.className).toContain('min-h-11');
    expect(link.className).toContain('rounded-full');
    expect(link.className).toContain('border');
    expect(link.className).not.toContain('underline');
    expect(link.querySelector('svg')).not.toBeNull();
  });

  it('is a navigation landmark named for screen readers', () => {
    render(<BackLink href="/x" label="กลับ" />);
    expect(screen.getByRole('navigation', { name: 'กลับ' })).toBeTruthy();
  });
});
