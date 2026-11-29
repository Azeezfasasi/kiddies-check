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

export default function HomePage() {
  return (
    <div className={`${displayFont.variable} overflow-x-clip bg-kc-cream`}>
      <Hero />
      <SchoolToolkit />
      <HomeAbout />
      <RoleBaseNavigationCard />
      <CoreFeatures />
      <HowItWorks />
      <VisualizeImpact />
      <WhyRayob />
      <ClientsLogoSlider />
      <TestimonialsSection />
      <LandingCTA />
      <SubscribeToNewsletter />
    </div>
  )
}
