/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/


import type { Rect, FilterType } from '../types';

const filterTypeToCss = (filter: FilterType): string => {
    if (filter === 'none') return 'none';
    return `${filter}(1)`;
}

export const applyFilterToImage = (
  image: HTMLImageElement,
  filter: FilterType
): Promise<HTMLImageElement> => {
  return new Promise((resolve) => {
    if (filter === 'none') {
      resolve(image);
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      resolve(image); // Fallback to original if context fails
      return;
    }
    
    ctx.filter = filterTypeToCss(filter);
    ctx.drawImage(image, 0, 0);

    const filteredImage = new Image();
    filteredImage.crossOrigin = "anonymous";
    filteredImage.onload = () => resolve(filteredImage);
    filteredImage.onerror = () => resolve(image); // Fallback
    filteredImage.src = canvas.toDataURL('image/png');
  });
};

export const imageToDataUrl=(image:HTMLImageElement)=>{
  return cropImage(image, {x:0,y:0,w:image.naturalWidth,h:image.naturalHeight }, image.naturalWidth, image.naturalHeight, false)
}

export const cropImage = (
  image: HTMLImageElement,
  cropRect: Rect,
  targetWidth: number,
  targetHeight: number,
  pixelated: boolean
): Promise<string> => {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      return resolve('');
    }
    
    if (pixelated) {
      ctx.imageSmoothingEnabled = false;
    }

    ctx.drawImage(
      image,
      cropRect.x,
      cropRect.y,
      cropRect.w,
      cropRect.h,
      0,
      0,
      targetWidth,
      targetHeight
    );

    resolve(canvas.toDataURL('image/png'));
  });
};
