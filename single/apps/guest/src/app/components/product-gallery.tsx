'use client';
import type { GuestMenuSection } from '@hotelqr/contracts';
import { useRef, useState } from 'react';
import { GuestImage } from './guest-image';
export function ProductGallery({
  item,
  language,
  unavailable,
  className = '',
}: {
  item: {
    imageUrl: string | null;
    name: string;
    menuSection?: GuestMenuSection;
    photos?: { url: string; alt: string }[];
  };
  language: string;
  unavailable: string;
  className?: string;
}) {
  const photos = item.photos?.length
    ? item.photos
    : item.imageUrl
      ? [{ url: item.imageUrl, alt: item.name }]
      : [];
  const [position, setPosition] = useState(0),
    start = useRef<{ x: number; y: number } | null>(null);
  const index = Math.min(position, Math.max(0, photos.length - 1)),
    photo = photos[index],
    rtl = language === 'ar';
  const move = (step: number) =>
    setPosition((i) => Math.max(0, Math.min(photos.length - 1, i + step)));
  return (
    <div
      className="product-gallery"
      data-menu-section={item.menuSection}
      onTouchStart={(e) => {
        start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }}
      onTouchEnd={(e) => {
        const origin = start.current;
        start.current = null;
        if (!origin) return;
        const delta = e.changedTouches[0].clientX - origin.x;
        if (
          Math.abs(delta) > 45 &&
          Math.abs(delta) > Math.abs(e.changedTouches[0].clientY - origin.y) * 1.5
        )
          move((delta < 0 ? 1 : -1) * (rtl ? -1 : 1));
      }}
    >
      <GuestImage
        src={photo?.url}
        alt={photo?.alt || item.name}
        fit="contain"
        unavailable={unavailable}
        loading="eager"
        className={className}
      />
      {photos.length > 1 && (
        <div className="product-gallery-nav">
          <button
            type="button"
            disabled={index === 0}
            aria-label={rtl ? 'الصورة السابقة' : 'Previous photo'}
            onClick={() => move(-1)}
          >
            {rtl ? '→' : '←'}
          </button>
          <span aria-live="polite">
            {rtl ? 'صورة' : 'Photo'} {index + 1} / {photos.length}
          </span>
          <button
            type="button"
            disabled={index === photos.length - 1}
            aria-label={rtl ? 'الصورة التالية' : 'Next photo'}
            onClick={() => move(1)}
          >
            {rtl ? '←' : '→'}
          </button>
        </div>
      )}
    </div>
  );
}
