import React from 'react';
import BlogDetailClient from './blog-detail-client';
import { getCachedBlogs } from '@/app/server/lib/siteContent';

const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://kiddiescheck.org';

// Served as a static page, rebuilt at most hourly; edits and comments refresh it straight away
export const revalidate = 3600;

// The post with this slug (case-insensitive), from the cached list of posts
async function findBlog(slug) {
  const blogs = await getCachedBlogs();
  const normalizedSlug = decodeURIComponent(slug).toLowerCase().trim();
  return blogs.find(b => b.urlSlug && b.urlSlug.toLowerCase().trim() === normalizedSlug) || null;
}

// Server-side metadata generation for dynamic routes
export async function generateMetadata({ params }) {
  try {
    const blog = await findBlog((await params).slug);
    
    if (!blog) {
      return {
        title: 'Blog Post Not Found | KiddiesCheck',
        description: 'The blog post you are looking for does not exist.',
        robots: { index: false },
      };
    }
    
    const postUrl = `${baseUrl}/blog/${blog.urlSlug}`;
    const description = blog.content?.substring(0, 160) || blog.postTitle;
    
    return {
      title: `${blog.postTitle} | KiddiesCheck Blog`,
      description: description,
      keywords: [blog.category, ...(blog.tags || []), 'child safety', 'parenting'],
      authors: [{ name: blog.author }],
      openGraph: {
        type: 'article',
        title: blog.postTitle,
        description: description,
        url: postUrl,
        siteName: 'KiddiesCheck',
        publishedTime: blog.publishDate,
        authors: [blog.author],
        tags: blog.tags,
        images: blog.featuredImage ? [
          {
            url: blog.featuredImage,
            width: 1200,
            height: 630,
            alt: blog.postTitle,
            type: 'image/jpeg',
          }
        ] : undefined,
      },
      twitter: {
        card: 'summary_large_image',
        title: blog.postTitle,
        description: description,
        creator: '@kiddiescheck',
        images: blog.featuredImage ? [blog.featuredImage] : undefined,
      },
      alternates: {
        canonical: postUrl,
      },
    };
  } catch (error) {
    console.error('Error generating metadata:', error);
    return {
      title: 'Blog Post | KiddiesCheck',
      description: 'Read our latest insights on child safety and parenting.',
    };
  }
}

// Generate static paths for dynamic routes (for better performance)
export async function generateStaticParams() {
  try {
    const blogs = await getCachedBlogs();
    return blogs.map((blog) => ({
      slug: blog.urlSlug,
    }));
  } catch (error) {
    console.error('Error generating static params:', error);
    return [];
  }
}

export default async function BlogDetailPage({ params }) {
  const blog = await findBlog((await params).slug).catch((error) => {
    console.error('Blog post error:', error);
    return null;
  });
  return <BlogDetailClient initialBlog={blog} />;
}
