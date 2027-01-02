import { describe, expect, it, vi } from 'vitest';
import { createPictureLoader, MAX_PICTURE_BYTES, mayLoad } from '../src/post-pictures.js';

const URL_OK = 'https://scontent-bkk1-1.cdninstagram.com/v/t51/1.jpg?oh=x';
const image = (bytes: Uint8Array<ArrayBuffer>, type = 'image/jpeg', status = 200) =>
  new Response(bytes, { status, headers: { 'content-type': type } });
const loader = (answer: () => Promise<Response>) => {
  const send = vi.fn<typeof fetch>(answer);
  return { send, load: createPictureLoader({ fetch: send }) };
};

describe('mayLoad', () => {
  it('opens Meta’s picture servers over https and nothing else', () => {
    expect(mayLoad(URL_OK)).toBe(true);
    expect(mayLoad('https://scontent.fbkk5-1.fna.fbcdn.net/v/1.jpg')).toBe(true);
    for (const url of [
      'http://scontent.cdninstagram.com/1.jpg',
      'https://cdninstagram.com.evil.test/1.jpg',
      'https://evilcdninstagram.com/1.jpg',
      'https://scontent.cdninstagram.com:8443/1.jpg',
      'https://user@scontent.cdninstagram.com/1.jpg',
      'https://169.254.169.254/latest/meta-data',
      'https://www.instagram.com/p/AAAAA/',
      'nonsense',
    ]) {
      expect(mayLoad(url)).toBe(false);
    }
  });
});

describe('loading a picture', () => {
  it('passes it on as it is, and follows no redirect', async () => {
    const { send, load } = loader(() =>
      Promise.resolve(image(new Uint8Array([1, 2, 3]), 'image/jpeg; charset=binary')),
    );
    expect(await load(URL_OK)).toEqual({ data: 'AQID', mimeType: 'image/jpeg' });
    expect(send.mock.calls[0]?.[1]).toMatchObject({ redirect: 'error' });
  });

  it('leaves out what it may not load, without asking for it', async () => {
    const { send, load } = loader(() => Promise.resolve(image(new Uint8Array(1))));
    expect(await load('https://example.com/1.jpg')).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['gone', () => Promise.resolve(image(new Uint8Array(1), 'image/jpeg', 403))],
    ['no picture', () => Promise.resolve(image(new Uint8Array(1), 'text/html'))],
    ['empty', () => Promise.resolve(new Response(null, { status: 200 }))],
    ['too big', () => Promise.resolve(image(new Uint8Array(MAX_PICTURE_BYTES + 1)))],
    ['no answer', () => Promise.reject(new Error('reset'))],
  ])('leaves out a picture that fails: %s', async (_why, answer) => {
    expect(await loader(answer).load(URL_OK)).toBeUndefined();
  });
});
