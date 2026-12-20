import BlogNews from '@/components/home-component/BlogNews'
import PageTitle from '@/components/home-component/PageTitle'
import React from 'react'
import { getCachedBlogs } from '@/app/server/lib/siteContent'

// Served as a static page, rebuilt at most hourly; blog edits and comments refresh it straight away
export const revalidate = 3600

export default async function page() {
  const blogs = await getCachedBlogs().catch((error) => {
    console.error('Blog list error:', error)
    return []
  })
  return (
    <>
    <PageTitle title="Technology Insights & News" subtitle="Stay updated with the latest trends, insights, and news in Technology." />
    <BlogNews initialBlogs={blogs} />
    </>
  )
}
