import { useEffect, useState } from 'react';
import { photoUrl } from './photo';

export interface Average { url: string | null; loaded: number; total: number }

/**
 * Many photos averaged into one, in the visitor's browser. Coastal scientists do the same with time exposures: waves blur
 * into white bands that show where the sandbars are, and people and clouds disappear.
 */
export function useAverage(paths: string[], on: boolean): Average {
  const key = paths.join(' ');
  const [made, set] = useState<Average & { key: string }>({ key: '', url: null, loaded: 0, total: 0 });
  useEffect(() => {
    if (!on || !key) return;
    let over = false;
    let address: string | null = null;
    const all = key.split(' ');
    const canvas = document.createElement('canvas');
    const pen = canvas.getContext('2d', { willReadFrequently: true })!;
    let sum: Float32Array | null = null;
    let count = 0;
    const add = (picture: HTMLImageElement) => {
      if (!sum) {
        canvas.width = picture.naturalWidth;
        canvas.height = picture.naturalHeight;
        sum = new Float32Array(canvas.width * canvas.height * 3);
      }
      pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const { data } = pen.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0, k = 0; i < data.length; i += 4, k += 3) {
        sum[k]! += data[i]!;
        sum[k + 1]! += data[i + 1]!;
        sum[k + 2]! += data[i + 2]!;
      }
      count += 1;
    };
    const show = (loaded: number) => new Promise<void>((done) => {
      const picture = pen.createImageData(canvas.width, canvas.height);
      for (let i = 0, k = 0; i < picture.data.length; i += 4, k += 3) {
        picture.data[i] = sum![k]! / count;
        picture.data[i + 1] = sum![k + 1]! / count;
        picture.data[i + 2] = sum![k + 2]! / count;
        picture.data[i + 3] = 255;
      }
      pen.putImageData(picture, 0, 0);
      canvas.toBlob((blob) => {
        if (blob && !over) {
          address = URL.createObjectURL(blob);
          set({ key, url: address, loaded, total: all.length });
        }
        done();
      }, 'image/jpeg', 0.92);
    });
    (async () => {
      set({ key, url: null, loaded: 0, total: all.length });
      for (let i = 0; i < all.length && !over; i += 6) {
        const some = await Promise.all(all.slice(i, i + 6).map((path) => load(photoUrl(path)).catch(() => null)));
        if (over) return;
        some.forEach((picture) => picture && add(picture));
        set({ key, url: null, loaded: Math.min(i + 6, all.length), total: all.length });
      }
      if (count && !over) await show(all.length);
    })();
    return () => {
      over = true;
      if (address) URL.revokeObjectURL(address);
    };
  }, [key, on]);
  return made.key === key && on ? made : { url: null, loaded: 0, total: paths.length };
}

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const picture = new Image();
    picture.crossOrigin = 'anonymous';
    picture.onload = () => resolve(picture);
    picture.onerror = reject;
    picture.src = url;
  });
}
