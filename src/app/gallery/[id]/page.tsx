import React from 'react';
import GalleryDetailClient from './gallery-detail-client';
import { getCachedActiveGalleries, getCachedGallery } from '@/app/server/lib/siteContent';

const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://kiddiescheck.org';

// Served as a static page, rebuilt at most hourly; gallery edits refresh it straight away
export const revalidate = 3600;

// Server-side metadata generation
export async function generateMetadata({ params }) {
  try {
    const { id } = await params;
    const gallery = await getCachedGallery(id);
    if (!gallery) throw new Error('Gallery not found');

    const galleryUrl = `${baseUrl}/gallery/${id}`;
    const description = gallery.description || `Gallery: ${gallery.title}`;
    const firstImage = gallery.images?.[0]?.url;
    
    return {
      title: `${gallery.title} | KiddiesCheck Gallery`,
      description: description,
      keywords: [gallery.category, 'gallery', 'images', gallery.businessName || ''].filter(Boolean),
      openGraph: {
        type: 'website',
        title: gallery.title,
        description: description,
        url: galleryUrl,
        siteName: 'KiddiesCheck',
        images: firstImage ? [
          {
            url: firstImage,
            width: 1200,
            height: 630,
            alt: gallery.title,
            type: 'image/jpeg',
          }
        ] : undefined,
      },
      twitter: {
        card: 'summary_large_image',
        title: gallery.title,
        description: description,
        creator: '@kiddiescheck',
        images: firstImage ? [firstImage] : undefined,
      },
      alternates: {
        canonical: galleryUrl,
      },
    };
  } catch (error) {
    console.error('Error generating metadata:', error);
    return {
      title: 'Gallery | KiddiesCheck',
      description: 'Browse our gallery of images.',
    };
  }
}

// Generate static paths
export async function generateStaticParams() {
  try {
    const data = await getCachedActiveGalleries();
    const galleries = data?.galleries || [];
    
    return galleries.map((gallery) => ({
      id: gallery._id.toString(),
    }));
  } catch (error) {
    console.error('Error generating static params:', error);
    return [];
  }
}

export default async function GalleryDetailPage({ params }) {
  const { id } = await params;
  const gallery = await getCachedGallery(id).catch((error) => {
    console.error('Gallery error:', error);
    return null;
  });
  return <GalleryDetailClient id={id} initialGallery={gallery} />;
}
