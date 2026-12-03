export type Photo = { url: string; alt: string; sourceUrl: string | null };
type Media = {
  imageUrl?: string | null;
  imageAlt?: string;
  imageSourceUrl?: string | null;
  galleryPhotos?: unknown;
};

export function gallery(item: Media): Photo[] {
  const photos: Photo[] = [];
  if (item.imageUrl)
    photos.push({
      url: item.imageUrl,
      alt: item.imageAlt ?? '',
      sourceUrl: item.imageSourceUrl ?? null,
    });
  if (Array.isArray(item.galleryPhotos)) {
    for (const photo of item.galleryPhotos) {
      if (photo && typeof photo.url === 'string' && !photos.some(({ url }) => url === photo.url))
        photos.push({ url: photo.url, alt: photo.alt ?? '', sourceUrl: photo.sourceUrl ?? null });
    }
  }
  return photos;
}

export function galleryFields(photos: Photo[]) {
  const [cover, ...galleryPhotos] = photos;
  return {
    imageUrl: cover?.url ?? null,
    imageAlt: cover?.alt ?? '',
    imageSourceUrl: cover?.sourceUrl ?? null,
    galleryPhotos,
  };
}
