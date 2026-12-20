import React from 'react'
import Hero from '@/components/home-component/Hero'
import TestimonialsSection from '@/components/home-component/TestimonialsSection'
import SubscribeToNewsletter from '@/components/home-component/SubscribeToNewsletter'
import WhyRayob from '@/components/home-component/WhyRayob'
import RoleBaseNavigationCard from '@/components/home-component/RoleBaseNavigationCard'
import CoreFeatures from '@/components/home-component/CoreFeatures'
import VisualizeImpact from '@/components/home-component/VisualizeImpact'
import ClientsLogoSlider from '@/components/home-component/ClientsLogoSlider'
import HomeAbout from '@/components/home-component/HomeAbout'
import SchoolToolkit from '@/components/home-component/landing/SchoolToolkit'
import HowItWorks from '@/components/home-component/landing/HowItWorks'
import LandingCTA from '@/components/home-component/landing/LandingCTA'
import { displayFont } from '@/components/home-component/landing/fonts'
import { getHomepageContent } from '@/app/server/lib/siteContent'

// Served as a static page, rebuilt at most hourly; admin edits refresh it straight away (see siteContent)
export const revalidate = 3600

export default async function HomePage() {
  // All the editable sections in one server-side pass, instead of five requests from each visitor's browser
  const content = await getHomepageContent()
  return (
    <div className={`${displayFont.variable} overflow-x-clip bg-kc-cream`}>
      <Hero slides={content.heroSlides} />
      <SchoolToolkit />
      <HomeAbout content={content.homeAbout} />
      <RoleBaseNavigationCard />
      <CoreFeatures />
      <HowItWorks />
      <VisualizeImpact />
      <WhyRayob content={content.whyRayob} />
      <ClientsLogoSlider clients={content.clients} />
      <TestimonialsSection testimonials={content.testimonials} />
      <LandingCTA />
      <SubscribeToNewsletter />
    </div>
  )
}
