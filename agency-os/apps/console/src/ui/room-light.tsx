'use client';

import { useEffect, type ReactNode } from 'react';
import { readRoom, type Light } from './room';

/**
 * Which light a colour sets: a page's own picture, or the brand's work behind all its pages. The
 * page's wins while it is open; leaving it shows the brand's again, then the room's own colour.
 */
export type RoomLayer = '--room' | '--room-brand';

/** Lights the page's backdrop with the colour of one piece of work, until the page is left. */
export function useRoom(light: Light | undefined, layer: RoomLayer = '--room'): void {
  const src = light?.src;
  const kind = light?.kind;
  useEffect(() => {
    const { style } = document.documentElement;
    let here = true;
    if (src !== undefined && kind !== undefined) {
      void readRoom({ src, kind }).then((colour) => {
        if (!here) return;
        if (colour === undefined) style.removeProperty(layer);
        else style.setProperty(layer, colour);
      });
    }
    return () => {
      here = false;
    };
  }, [src, kind, layer]);
  useEffect(
    () => () => {
      document.documentElement.style.removeProperty(layer);
    },
    [layer],
  );
}

/** {@link useRoom} for pages rendered on the server. */
export function RoomLight({ light }: { readonly light: Light | undefined }): ReactNode {
  useRoom(light);
  return null;
}

/** The brand's colour behind every one of its pages, from its work (set once by its layout). */
export function BrandLight({ light }: { readonly light: Light | undefined }): ReactNode {
  useRoom(light, '--room-brand');
  return null;
}
