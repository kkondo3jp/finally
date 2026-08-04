'use client';

import { useEffect, useRef, useState } from 'react';

const FLASH_MS = 500;

export type FlashClass = '' | 'flash-up' | 'flash-down';

/**
 * Returns the flash class for one tick of a price. The class is cleared after
 * the animation so the next tick in the same direction re-triggers it.
 */
export function usePriceFlash(price: number | null | undefined): FlashClass {
  const [flash, setFlash] = useState<FlashClass>('');
  const previous = useRef<number | null>(null);

  useEffect(() => {
    if (price == null || !Number.isFinite(price)) return;

    const prior = previous.current;
    previous.current = price;
    if (prior == null || prior === price) return;

    setFlash(price > prior ? 'flash-up' : 'flash-down');
    const id = setTimeout(() => setFlash(''), FLASH_MS);
    return () => clearTimeout(id);
  }, [price]);

  return flash;
}
