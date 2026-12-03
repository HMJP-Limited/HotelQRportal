import { useEffect, useState } from 'react';

/** Decode and downsize local uploads before giving an image URL to the browser. */
export function useRasterPreview(file: File | null) {
  const [preview, setPreview] = useState('');
  useEffect(() => {
    let active = true;
    setPreview('');
    if (!file) return;
    async function render(input: File) {
      const bitmap = await createImageBitmap(input);
      try {
        if (!active) return;
        const scale = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d');
        if (!context) return;
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        setPreview(canvas.toDataURL('image/png'));
      } finally {
        bitmap.close();
      }
    }
    void render(file).catch(() => {
      if (active) setPreview('');
    });
    return () => {
      active = false;
    };
  }, [file]);
  return preview;
}
