// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readRoom } from './room';
import { BrandLight, RoomLight } from './room-light';

vi.mock('./room', () => ({ readRoom: vi.fn() }));
afterEach(cleanup);

const room = () => document.documentElement.style.getPropertyValue('--room');
const brand = () => document.documentElement.style.getPropertyValue('--room-brand');

describe('RoomLight', () => {
  it('lights the room, changes with the work and puts the light out on leaving', async () => {
    const read = vi.mocked(readRoom);
    read.mockResolvedValueOnce('#102030').mockResolvedValueOnce(undefined);
    const { rerender, unmount } = render(<RoomLight light={{ src: '/a', kind: 'image' }} />);
    await waitFor(() => {
      expect(room()).toBe('#102030');
    });
    rerender(<RoomLight light={{ src: '/b', kind: 'video' }} />);
    expect(read).toHaveBeenLastCalledWith({ src: '/b', kind: 'video' });
    await waitFor(() => {
      expect(room()).toBe('');
    });
    document.documentElement.style.setProperty('--room', '#111111');
    unmount();
    expect(room()).toBe('');
  });

  it('ignores an answer that comes after the work changed', async () => {
    let answer: (colour: string) => void = () => undefined;
    vi.mocked(readRoom).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { rerender } = render(<RoomLight light={{ src: '/slow', kind: 'image' }} />);
    rerender(<RoomLight light={undefined} />);
    answer('#333333');
    await Promise.resolve();
    expect(room()).toBe('');
  });

  it('keeps the brand light under a page light, and shows it again when the page is left', async () => {
    vi.mocked(readRoom).mockResolvedValueOnce('#203040').mockResolvedValueOnce('#405060');
    const { unmount: leaveBrand } = render(<BrandLight light={{ src: '/brand', kind: 'image' }} />);
    await waitFor(() => {
      expect(brand()).toBe('#203040');
    });
    const { unmount: leavePage } = render(<RoomLight light={{ src: '/page', kind: 'image' }} />);
    await waitFor(() => {
      expect(room()).toBe('#405060');
    });
    expect(brand()).toBe('#203040');
    leavePage();
    expect(room()).toBe('');
    expect(brand()).toBe('#203040');
    leaveBrand();
    expect(brand()).toBe('');
  });
});
