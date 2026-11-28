"use client"
import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import Image from 'next/image'
import { LayoutDashboard, NotepadText, Contact, TableProperties, Users, Mails, Images, FileStack, School, GraduationCap, UserRoundPen, UserRoundCogIcon, House, Info, Calendar, Delete, BookOpenText, Wallet, MessageSquare } from 'lucide-react';
import { useAuth } from '@/context/AuthContext'
import { ALL_ROLES, withFeature } from '@/utils/roles'

function Icon({ name }) {
  switch (name) {
    case 'dashboard':
      return (
        <LayoutDashboard className="w-5 h-5" />
      )
    case 'registration':
      return (
        <FileStack className="w-5 h-5" />
      )
    case 'school':
      return (
        <School className="w-5 h-5" />
      )
    case 'graduation':
      return (
        <GraduationCap className="w-5 h-5" />
      )
    case 'teacher':
      return (
        <UserRoundPen className="w-5 h-5" />
      )
    case 'blog':
      return (
        <NotepadText className="w-5 h-5" />
      )
    case 'Contact':
      return (
        <Contact  className="w-5 h-5" />
      )
    case 'Quote Requests':
    return (
      <TableProperties className="w-5 h-5" />
    )
    case 'Users':
    return (
      <Users className="w-5 h-5" />
    )
    case 'house':
    return (
      <House className="w-5 h-5" />
      )
    case 'about':
    return (
      <Info className="w-5 h-5" />
    )
    case 'profile':
    return (
      <UserRoundCogIcon className="w-5 h-5" />
    )
    case 'Newsletter':
    return (
      <Mails className="w-5 h-5" />
    )
    case 'Newsletter':
    return (
      <Mails className="w-5 h-5" />
    )
    case 'Gallery':
    return (
      <Images className="w-5 h-5" />
    )
    case 'Delete':
      return (
        <Delete className="w-5 h-5" />
      )
    case 'calendar':
      return (
        <Calendar className="w-5 h-5" />
      )
    case 'billing':
      return (
        <Wallet className="w-5 h-5" />
      )
    case 'Report Cards':
      return (
        <BookOpenText className="w-5 h-5" />
      )
    case 'Messages':
      return (
        <MessageSquare className="w-5 h-5" />
      )
    default:
      return null
  }
}

export default function DashboardMenu({ collapsed, mobileOpen = false, onClose = () => { } }) {
  const { user } = useAuth()
  const pathname = usePathname() || ''

  // '/dashboard' only matches the dashboard itself; every other link also matches its sub-pages
  const matchesPath = (href) => pathname === href || (href !== '/dashboard' && pathname.startsWith(href + '/'))
  // The submenu link for the current page: the most specific match (e.g. Create Exam over All Exams)
  const activeChildHref = (children) =>
    children.filter((c) => matchesPath(c.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href

  // const handleLogout = () => {
  //   logout();
  //   onClose();
  // };
  const items = [
    { href: '/dashboard', label: 'Dashboard', icon: 'dashboard', roles: ALL_ROLES },
    {
      href: '/dashboard/blog',
      label: 'Blog',
      icon: 'blog',
      roles: withFeature(['admin'], 'blog'),
      children: [
        { href: '/dashboard/add-blog', label: 'Add Blog', roles: withFeature(['admin'], 'blog') },
        { href: '/dashboard/manage-blog', label: 'Manage Blogs', roles: withFeature(['admin'], 'blog') }
      ]
    },
    // { href: '/blog', label: 'View Blogs', icon: 'dashboard', roles: ['school-leader', 'teacher', 'parent'] },
    { href: '/dashboard/my-children', label: 'My Children', icon: 'dashboard', roles: ['parent'] },
    { href: '/dashboard/contact-form-responses', label: 'Contact Form Responses', icon: 'Contact', roles: withFeature(['admin'], 'contact-responses') },
    { href: '/dashboard/manage-registration', label: 'Manage Registrations', icon: 'registration', roles: withFeature(['admin'], 'registrations') },
    { href: '/dashboard/prospective-students', label: 'Prospective Students', icon: 'dashboard', roles: withFeature(['admin', 'learning-specialist', 'school-leader'], 'prospective') },
    { href: '/dashboard/manage-schools', label: 'Manage Schools', icon: 'school', roles: withFeature(['admin'], 'schools') },
    { href: '/dashboard/academic-calendar', label: 'Academic Calendar', icon: 'calendar', roles: withFeature(['admin'], 'calendar') },
    { href: '/dashboard/grade-promotion', label: 'Grade Promotion', icon: 'graduation', roles: withFeature(['admin', 'learning-specialist', 'school-leader'], 'promotion') },
    {
      href: '/dashboard/billing-menu',
      label: 'Billing',
      icon: 'billing',
      roles: withFeature(['admin', 'school-leader', 'learning-specialist'], 'billing'),
      children: [
        { href: '/dashboard/billing', label: 'Student Bills', roles: withFeature(['admin', 'school-leader', 'learning-specialist'], 'billing') },
        { href: '/dashboard/billing/fee-setup', label: 'Fee Setup', roles: withFeature(['admin', 'school-leader', 'learning-specialist'], 'billing') },
        { href: '/dashboard/billing/payments', label: 'Payment History', roles: withFeature(['admin', 'school-leader', 'learning-specialist'], 'billing') },
      ]
    },
    {
      href: '/dashboard/schools',
      label: 'School Manager',
      icon: 'graduation',
      roles: withFeature(['admin', 'school-leader', 'learning-specialist'], 'school-manager'),
      children: [
        { href: '/dashboard/school-members', label: 'School members', roles: withFeature(['admin', 'school-leader','learning-specialist'], 'school-manager') },
        { href: '/dashboard/invite-member', label: 'Invite Members', roles: withFeature(['admin', 'school-leader','learning-specialist'], 'school-manager') },
        { href: '/dashboard/school-parents', label: 'Parent List', roles: withFeature(['admin', 'school-leader','learning-specialist'], 'school-manager') },
        { href: '/dashboard/assign-class', label: 'Class Assignment', roles: withFeature(['admin', 'school-leader', 'learning-specialist'], 'school-manager') },
      ]
    },
    {
      href: '/dashboard/teachers',
      label: 'Learning Specialist',
      icon: 'teacher',
      roles: withFeature(['admin', 'school-leader', 'learning-specialist', 'teacher'], 'academics'),
      children: [
        { href: '/dashboard/all-classes', label: 'Classes', roles: withFeature(['admin', 'school-leader', 'teacher', 'learning-specialist'], 'academics') },
        { href: '/dashboard/all-students', label: 'All Students', roles: withFeature(['admin', 'school-leader', 'teacher', 'learning-specialist'], 'academics') },
        { href: '/dashboard/all-subjects', label: 'Subjects', roles: withFeature(['admin', 'school-leader', 'teacher', 'learning-specialist'], 'academics') },
        { href: '/dashboard/student-assessments', label: 'Student Learning Data', roles: withFeature(['admin', 'school-leader', 'teacher', 'learning-specialist'], 'academics') },
        { href: '/dashboard/mark-attendance', label: 'Mark Attendance', roles: withFeature(['admin', 'school-leader', 'teacher', 'learning-specialist'], 'academics') },
        // { href: '/dashboard/learning-impact', label: 'Learning Impact Data', roles: ['admin'] },
      ]
    },
    
    {
      href: '/dashboard/all-newsletter',
      label: 'Newsletter Management',
      icon: 'Newsletter',
      roles: withFeature(['admin'], 'newsletter'),
      children: [
        { href: '/dashboard/send-newsletter', label: 'Send Newsletter', roles: withFeature(['admin'], 'newsletter') },
        { href: '/dashboard/all-newsletters', label: 'All Newsletters', roles: withFeature(['admin'], 'newsletter') },
        { href: '/dashboard/subscribers', label: 'Subscribers', roles: withFeature(['admin'], 'newsletter') },
      ]
    },
    {
      href: '/dashboard/gallery',
      label: 'Gallery Management',
      icon: 'Gallery',
      roles: withFeature(['admin'], 'gallery'),
      children: [
        { href: '/dashboard/add-gallery', label: 'Add Gallery', roles: withFeature(['admin'], 'gallery') },
        { href: '/dashboard/all-gallery', label: 'All Gallery', roles: withFeature(['admin'], 'gallery') },
      ]
    },
    { href: '/gallery', label: 'Our Gallery', icon: 'projects', roles: ['client'] },
    {
      href: '/dashboard/users',
      label: 'Manage Users',
      icon: 'Users',
      roles: withFeature(['admin'], 'users'),
      children: [
        { href: '/dashboard/all-users', label: 'All Users', roles: withFeature(['admin'], 'users') },
        { href: '/dashboard/add-user', label: 'Add User', roles: withFeature(['admin'], 'users') },
        { href: '/dashboard/change-user-password', label: 'Change User Password', roles: withFeature(['admin'], 'users') },
        { href: '/dashboard/deleted-users', label: 'Deleted Users', roles: withFeature(['admin'], 'users') }
      ]
    },
    {
      href: '/dashboard/deleted-data',
      label: 'Deleted Data',
      icon: 'Delete',
      roles: withFeature(['admin'], 'deleted-data'),
      children: [
        { href: '/dashboard/deleted-students', label: 'Deleted Students', roles: withFeature(['admin'], 'deleted-data') },
        { href: '/dashboard/deleted-classes', label: 'Deleted Classes', roles: withFeature(['admin'], 'deleted-data') },
        { href: '/dashboard/deleted-subjects', label: 'Deleted Subjects', roles: withFeature(['admin'], 'deleted-data') },
        { href: '/dashboard/deleted-schools', label: 'Deleted Schools', roles: withFeature(['admin'], 'deleted-data') }
      ]
    },
    {
      href: '/dashboard/teacher-report-cards',
      label: 'Report Cards',
      icon: 'Report Cards',
      roles: withFeature(['admin', 'school-leader', 'learning-specialist', 'teacher'], 'report-cards'),
      children: [
        { href: '/dashboard/report-cards/create', label: 'Create Report Card', roles: withFeature(['admin', 'school-leader', 'learning-specialist', 'teacher'], 'report-cards', 'edit') },
        { href: '/dashboard/report-cards', label: 'All Report Cards', roles: withFeature(['admin', 'school-leader', 'learning-specialist', 'teacher'], 'report-cards') },
        { href: '/dashboard/report-cards/settings', label: 'Report Card Settings', roles: withFeature(['admin', 'school-leader', 'learning-specialist'], 'report-cards', 'edit') },
      ]
    },
    {
      href: '/dashboard/cbt-exams',
      label: 'CBT Exams',
      icon: 'Report Cards',
      roles: withFeature(['admin', 'school-leader', 'learning-specialist', 'teacher'], 'cbt'),
      children: [
        { href: '/dashboard/exams/create', label: 'Create Exam', roles: withFeature(['admin', 'school-leader', 'learning-specialist', 'teacher'], 'cbt', 'edit') },
        { href: '/dashboard/exams', label: 'All Exams', roles: withFeature(['admin', 'school-leader', 'learning-specialist', 'teacher'], 'cbt') },
      ]
    },
    {
      href: '/dashboard/school-messages',
      label: 'Messages',
      icon: 'Messages',
      roles: ALL_ROLES,
      children: [
        { href: '/dashboard/messages', label: 'Inbox', roles: ALL_ROLES },
        { href: '/dashboard/messages/compose', label: 'New Message', roles: withFeature(['admin', 'school-leader', 'learning-specialist', 'teacher'], 'school-manager', 'edit') },
        { href: '/dashboard/messages/sent', label: 'Sent Messages', roles: withFeature(['admin', 'school-leader', 'learning-specialist', 'teacher'], 'school-manager', 'edit') },
      ]
    },
    { href: '/dashboard/my-profile', label: 'Profile', icon: 'profile', roles: ALL_ROLES },
    { href: '/dashboard/logs', label: 'Logs', icon: 'profile', roles: withFeature(['admin'], 'logs') },
    {
      href: '/dashboard/home',
      label: 'Homepage Contents',
      icon: 'house',
      roles: withFeature(['admin'], 'site-content'),
      children: [
        { href: '/dashboard/hero-slider', label: 'Hero Slider', roles: withFeature(['admin'], 'site-content') },
        { href: '/dashboard/manage-slider-message', label: 'Slider Messages', roles: withFeature(['admin'], 'site-content') },
        { href: '/dashboard/home-cta', label: 'Home CTA', roles: withFeature(['admin'], 'site-content') },
        { href: '/dashboard/our-services-contents', label: 'Our Services', roles: withFeature(['admin'], 'site-content') },
        { href: '/dashboard/our-clients', label: 'Our Clients & Partners', roles: withFeature(['admin'], 'site-content') },
        { href: '/dashboard/testimonials', label: 'Testimonials', roles: withFeature(['admin'], 'site-content') },
        { href: '/dashboard/why-rayob', label: 'Why Kiddies Check', roles: withFeature(['admin'], 'site-content') },
        
      ]
    },
    {
      href: '/dashboard/about-page',
      label: 'About Page Contents',
      icon: 'about',
      roles: withFeature(['admin'], 'site-content'),
      children: [
        { href: '/dashboard/company-overview', label: 'Company Overview', roles: withFeature(['admin'], 'site-content') },
        { href: '/dashboard/history-milestones', label: 'History & Milestones', roles: withFeature(['admin'], 'site-content') },
        { href: '/dashboard/team-section', label: 'Our Team Manager', roles: withFeature(['admin'], 'site-content') },
      ]
    },
  ]

   // Helper function to check if user has access to item
  const hasAccess = (itemRoles) => {
    if (!itemRoles) return true; // No role restriction
    return itemRoles.includes(user?.role);
  }

  const [openKey, setOpenKey] = useState(null)

  // Unread school messages, refreshed on navigation and when a message is opened
  const [unreadMessages, setUnreadMessages] = useState(0)
  useEffect(() => {
    let cancelled = false
    const refresh = () => {
      if (typeof window === 'undefined' || !localStorage.getItem('token')) return
      fetch('/api/messages/inbox?countOnly=1')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (!cancelled && d?.success) setUnreadMessages(d.unreadCount || 0) })
        .catch(() => {})
    }
    refresh()
    window.addEventListener('messages:read', refresh)
    return () => { cancelled = true; window.removeEventListener('messages:read', refresh) }
  }, [pathname])
  const badge = (href) =>
    (href === '/dashboard/messages' || href === '/dashboard/school-messages') && unreadMessages > 0 ? (
      <span className="ml-2 inline-flex min-w-[1.25rem] justify-center rounded-full bg-red-500 px-1.5 text-xs font-semibold text-white" aria-label={`${unreadMessages} unread`}>
        {unreadMessages > 99 ? '99+' : unreadMessages}
      </span>
    ) : null

  useEffect(() => {
    const group = items.find(
      (i) => Array.isArray(i.children) && i.children.some((c) => hasAccess(c.roles) && matchesPath(c.href))
    )
    if (group) setOpenKey(group.href)
    // Only when the page changes, so a submenu the user closed stays closed until they navigate
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  function toggleSub(key) {
    setOpenKey(prev => (prev === key ? null : key))
  }

  // Desktop / large screens: persistent sidebar
  const desktopNav = (
    <nav className={`hidden lg:flex h-screen bg-blue-900 border-r overflow-y-auto border-gray-100 ${collapsed ? 'w-16' : 'w-75'} transition-width duration-200`} aria-label="Dashboard navigation">
      <div className="h-full overflow-y-auto py-6 px-2">
        <ul className="space-y-1">
          {items.map(i => {
            // Check if user has access to this item
            if (!hasAccess(i.roles)) return null;

            const hasChildren = Array.isArray(i.children) && i.children.length > 0
            const isOpen = openKey === i.href
            // Filter children based on access
            const visibleChildren = hasChildren ? i.children.filter(c => hasAccess(c.roles)) : [];
            const currentChildHref = hasChildren ? activeChildHref(visibleChildren) : undefined
            const active = matchesPath(i.href) || !!currentChildHref

            return (
              <li key={i.href}>
                {hasChildren ? (
                  <div>
                    <button
                      onClick={() => toggleSub(i.href)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-md ${active ? 'bg-indigo-50 text-indigo-600' : 'text-white hover:bg-blue-800'}`}
                    >
                      <span className="flex justify-start items-center gap-2">
                        <span className="shrink-0"> <Icon name={i.icon} /> </span>
                        {!collapsed && <span className="text-sm font-medium whitespace-nowrap">{i.label}{badge(i.href)}</span>}
                      </span>
                      {!collapsed && (
                        <svg className={`w-4 h-4 text-white transition-transform ${isOpen ? 'rotate-90' : ''}`} viewBox="0 0 20 20" fill="none" stroke="currentColor">
                          <path strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M6 6l6 4-6 4V6z" />
                        </svg>
                      )}
                    </button>

                    {/* Submenu (desktop) */}
                    {!collapsed && isOpen && (
                      <ul className="mt-1 space-y-1 pl-10">
                        {visibleChildren.map(c => (
                          <li key={c.href}>
                            <Link href={c.href} className={`block px-3 py-2 rounded-md text-sm ${c.href === currentChildHref ? 'bg-indigo-50 text-indigo-600' : 'text-white hover:bg-blue-600'}`}>
                              {c.label}{badge(c.href)}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <Link href={i.href} className={`flex items-center gap-3 px-3 py-2 rounded-md ${active ? 'bg-indigo-50 text-indigo-600' : 'text-white hover:bg-blue-800'}`}>
                    <span className="shrink-0"> <Icon name={i.icon} /> </span>
                    {!collapsed && <span className="text-sm font-medium">{i.label}{badge(i.href)}</span>}
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </nav>
  )

  // Mobile overlay nav: only visible when mobileOpen is true
  const mobileNav = mobileOpen ? (
    <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
      <div className="fixed inset-0 bg-black/40" onClick={onClose} />

      <nav className="relative z-50 h-full w-[80%] bg-blue-900 border-r border-gray-100">
        <div className="h-full overflow-y-auto py-6 px-4">
          <div className="flex items-center justify-between mb-6">
            <Link href="/" className="flex flex-col items-center gap-3 pt-6">
              <Image src="/kiddieschecklogo.png" alt="Kiddies Check Logo" width={170} height={50} priority className="w-35 block rounded-md" />
            </Link>
            <button aria-label="Close menu" onClick={onClose} className="p-2 rounded-md text-red-600 hover:bg-gray-100">
              <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                <path strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <ul className="space-y-1">
              {items.map(i => {
                // Check if user has access to this item
                if (!hasAccess(i.roles)) return null;

                const hasChildren = Array.isArray(i.children) && i.children.length > 0
                const isOpen = openKey === i.href
                // Filter children based on access
                const visibleChildren = hasChildren ? i.children.filter(c => hasAccess(c.roles)) : [];
                const currentChildHref = hasChildren ? activeChildHref(visibleChildren) : undefined
                const active = matchesPath(i.href) || !!currentChildHref

                return (
                  <li key={i.href}>
                    {hasChildren ? (
                      <div>
                        <button onClick={() => toggleSub(i.href)} className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-md ${active ? 'bg-indigo-50 text-blue-800' : 'text-white hover:bg-blue-900'}`}>
                          <span className="flex items-center gap-3">
                            <span className="shrink-0 text-white"> <Icon name={i.icon} /> </span>
                            <span className="text-sm font-medium">{i.label}{badge(i.href)}</span>
                          </span>
                          <svg className={`w-4 h-4 text-white transition-transform ${isOpen ? 'rotate-90' : ''}`} viewBox="0 0 20 20" fill="none" stroke="currentColor">
                            <path strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M6 6l6 4-6 4V6z" />
                          </svg>
                        </button>

                        {/* Mobile submenu accordion */}
                        {isOpen && (
                          <ul className="mt-1 space-y-1 pl-6">
                            {visibleChildren.map(c => (
                              <li key={c.href}>
                                <Link href={c.href} onClick={onClose} className={`block px-3 py-2 rounded-md text-sm ${c.href === currentChildHref ? 'bg-indigo-50 text-indigo-600' : 'text-white hover:bg-blue-900'}`}>
                                  {c.label}{badge(c.href)}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ) : (
                      <Link href={i.href} onClick={onClose} className={`flex items-center gap-3 px-3 py-2 rounded-md ${active ? 'bg-indigo-50 text-indigo-600' : 'text-white hover:bg-blue-900'}`}>
                        <span className="shrink-0 text-white"> <Icon name={i.icon} /> </span>
                        <span className="text-sm font-medium">{i.label}{badge(i.href)}</span>
                      </Link>
                    )}
                  </li>
                )
              })}
          </ul>
        </div>
      </nav>
    </div>
  ) : null

  return (
    <>
      {desktopNav}
      {mobileNav}
    </>
  )
}
