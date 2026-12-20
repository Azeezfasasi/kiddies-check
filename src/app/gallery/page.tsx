import React from 'react'
import Gallery from '@/components/home-component/Gallery'
import { getCachedActiveGalleries } from '@/app/server/lib/siteContent'

// Served as a static page, rebuilt at most hourly; gallery edits refresh it straight away
export const revalidate = 3600;

export default async function GalleryComponent() {
  const data = await getCachedActiveGalleries().catch((error) => {
    console.error('Failed to load galleries:', error);
    return null;
  });
  return (
    <>
    <Gallery initialGalleries={data?.galleries || []} />
    </>
  )
}
