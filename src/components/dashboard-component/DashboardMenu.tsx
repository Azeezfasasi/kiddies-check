"use client"
import React, { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import Image from 'next/image'
import {
  LayoutDashboard, NotepadText, Contact, Users, Mails, Images, FileStack, School, GraduationCap,
  UserRoundCog, House, Info, CalendarDays, Trash2, BookOpenText, Wallet, MessageSquare, Baby,
  UserPlus, MonitorCheck, ScrollText, ChevronDown, X, Presentation, CalendarCheck2, ArrowRightLeft, CopyPlus,
  UserCheck, Lock, Eye, ToggleRight, Trophy, ListChecks, MessageCircle, Download, BellRing, Banknote, FileText, HeartPulse, CalendarClock,
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useSchoolFeatures } from '@/context/SchoolFeaturesContext'
import { featureForPath } from '@/utils/schoolFeatures'
import { ALL_ROLES, PLATFORM_ROLES, hasAllSchoolAccess, withFeature } from '@/utils/roles'

type IconType = ComponentType<{ className?: string }>
interface MenuChild { href: string; label: string; roles: string[] }
interface MenuItem { href: string; label: string; icon: IconType; roles: string[]; children?: MenuChild[] }
interface MenuSection { title: string; items: MenuItem[] }

// How long the unread-messages badge may go without a fresh count
const UNREAD_MAX_AGE = 2 * 60 * 1000

const STAFF = ['admin', 'school-leader', 'learning-specialist', 'teacher']
const LEADERS = ['admin', 'school-leader', 'learning-specialist']
// Bursars / accountants: dashboard, messages and billing only
const BILLING = [...LEADERS, 'bursar']

const SECTIONS: MenuSection[] = [
  {
    title: 'Overview',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ALL_ROLES },
      { href: '/dashboard/my-children', label: 'My Children', icon: Baby, roles: ['parent'] },
      { href: '/dashboard/health-records', label: 'Health Records', icon: HeartPulse, roles: ['parent'] },
      { href: '/dashboard/meetings', label: 'Meetings', icon: CalendarClock, roles: ['parent'] },
      {
        href: '/dashboard/school-messages',
        label: 'Messages',
        icon: MessageSquare,
        roles: ALL_ROLES,
        children: [
          { href: '/dashboard/messages', label: 'Inbox', roles: ALL_ROLES },
          { href: '/dashboard/messages/compose', label: 'New Message', roles: withFeature([...STAFF, 'bursar'], 'school-manager', 'edit') },
          { href: '/dashboard/messages/sent', label: 'Sent Messages', roles: withFeature([...STAFF, 'bursar'], 'school-manager', 'edit') },
        ],
      },
    ],
  },
  {
    title: 'Teaching & learning',
    items: [
      {
        href: '/dashboard/teachers',
        label: 'Academics',
        icon: Presentation,
        roles: withFeature(STAFF, 'academics'),
        children: [
          { href: '/dashboard/all-classes', label: 'Classes', roles: withFeature(STAFF, 'academics') },
          { href: '/dashboard/all-students', label: 'All Students', roles: withFeature(STAFF, 'academics') },
          { href: '/dashboard/all-subjects', label: 'Subjects', roles: withFeature(STAFF, 'academics') },
          { href: '/dashboard/student-assessments', label: 'Student Learning Data', roles: withFeature(STAFF, 'academics') },
          { href: '/dashboard/mark-attendance', label: 'Mark Attendance', roles: withFeature(STAFF, 'academics') },
        ],
      },
      {
        href: '/dashboard/teacher-report-cards',
        label: 'Report Cards',
        icon: BookOpenText,
        roles: withFeature(STAFF, 'report-cards'),
        children: [
          { href: '/dashboard/report-cards/create', label: 'Create Report Card', roles: withFeature(STAFF, 'report-cards', 'edit') },
          { href: '/dashboard/report-cards', label: 'All Report Cards', roles: withFeature(STAFF, 'report-cards') },
          { href: '/dashboard/report-cards/settings', label: 'Report Card Settings', roles: withFeature(LEADERS, 'report-cards', 'edit') },
        ],
      },
      {
        href: '/dashboard/cbt-exams',
        label: 'CBT Exams',
        icon: MonitorCheck,
        roles: withFeature(STAFF, 'cbt'),
        children: [
          { href: '/dashboard/exams/create', label: 'Create Exam', roles: withFeature(STAFF, 'cbt', 'edit') },
          { href: '/dashboard/exams', label: 'All Exams', roles: withFeature(STAFF, 'cbt') },
          { href: '/dashboard/exams/question-bank', label: 'Question Bank', roles: withFeature(STAFF, 'cbt') },
        ],
      },
      // Health information is sensitive: school staff only, no KiddiesCheck support roles
      { href: '/dashboard/health-records', label: 'Health Records', icon: HeartPulse, roles: STAFF },
      { href: '/dashboard/meetings', label: 'Parent Meetings', icon: CalendarClock, roles: STAFF },
    ],
  },
  {
    title: 'School',
    items: [
      {
        href: '/dashboard/schools',
        label: 'School Manager',
        icon: School,
        roles: withFeature(LEADERS, 'school-manager'),
        children: [
          { href: '/dashboard/school-members', label: 'School Members', roles: withFeature(LEADERS, 'school-manager') },
          { href: '/dashboard/invite-member', label: 'Invite Members', roles: withFeature(LEADERS, 'school-manager') },
          { href: '/dashboard/school-parents', label: 'Parent List', roles: withFeature(LEADERS, 'school-manager') },
          { href: '/dashboard/assign-class', label: 'Class Assignment', roles: withFeature(LEADERS, 'school-manager') },
        ],
      },
      { href: '/dashboard/school-setup', label: 'School Setup', icon: ListChecks, roles: ['admin', 'school-leader', 'learning-specialist', ...PLATFORM_ROLES.filter((r) => hasAllSchoolAccess(r))] },
      { href: '/dashboard/whatsapp-alerts', label: 'WhatsApp Alerts', icon: MessageCircle, roles: ['admin', 'school-leader', 'learning-specialist', ...PLATFORM_ROLES.filter((r) => hasAllSchoolAccess(r))] },
      { href: '/dashboard/staff-attendance', label: 'Staff Attendance', icon: UserCheck, roles: ['admin', 'school-leader'] },
      { href: '/dashboard/data-export', label: 'Download School Data', icon: Download, roles: ['admin', 'school-leader', 'bursar'] },
      { href: '/dashboard/payroll', label: 'Payroll', icon: Banknote, roles: ['admin', 'school-leader', 'bursar'] },
      { href: '/dashboard/prospective-students', label: 'Prospective Students', icon: UserPlus, roles: withFeature(LEADERS, 'prospective') },
      { href: '/dashboard/grade-promotion', label: 'Grade Promotion', icon: GraduationCap, roles: withFeature(LEADERS, 'promotion') },
      {
        href: '/dashboard/billing-menu',
        label: 'Billing',
        icon: Wallet,
        roles: withFeature(BILLING, 'billing'),
        children: [
          { href: '/dashboard/billing', label: 'Student Bills', roles: withFeature(BILLING, 'billing') },
          { href: '/dashboard/billing/fee-setup', label: 'Fee Setup', roles: withFeature(BILLING, 'billing') },
          { href: '/dashboard/billing/payments', label: 'Payment History', roles: withFeature(BILLING, 'billing') },
        ],
      },
    ],
  },
  {
    title: 'Platform',
    items: [
      { href: '/dashboard/manage-registration', label: 'Manage Registrations', icon: FileStack, roles: withFeature(['admin'], 'registrations') },
      { href: '/dashboard/quote-requests', label: 'Demo Requests', icon: CalendarCheck2, roles: withFeature(['admin'], 'contact-responses') },
      { href: '/dashboard/manage-schools', label: 'Manage Schools', icon: School, roles: withFeature(['admin'], 'schools') },
      { href: '/dashboard/transfers', label: 'Transfers', icon: ArrowRightLeft, roles: ['admin'] },
      { href: '/dashboard/school-features', label: 'School Features', icon: ToggleRight, roles: ['admin'] },
      { href: '/dashboard/school-setup-progress', label: 'School Setup Progress', icon: ListChecks, roles: ['admin', ...PLATFORM_ROLES.filter((r) => hasAllSchoolAccess(r))] },
      { href: '/dashboard/whatsapp-admin', label: 'WhatsApp Admin', icon: MessageCircle, roles: ['admin'] },
      { href: '/dashboard/push-admin', label: 'Push Notifications', icon: BellRing, roles: ['admin'] },
      { href: '/dashboard/stars-rules', label: 'Stars of the Week Rules', icon: Trophy, roles: ['admin', ...PLATFORM_ROLES.filter((r) => r !== 'viewer')] },
      { href: '/dashboard/copy-school-setup', label: 'Copy School Set-up', icon: CopyPlus, roles: ['admin'] },
      { href: '/dashboard/academic-calendar', label: 'Academic Calendar', icon: CalendarDays, roles: withFeature(['admin'], 'calendar') },
      {
        href: '/dashboard/users',
        label: 'Manage Users',
        icon: Users,
        roles: withFeature(['admin'], 'users'),
        children: [
          { href: '/dashboard/all-users', label: 'All Users', roles: withFeature(['admin'], 'users') },
          { href: '/dashboard/add-user', label: 'Add User', roles: withFeature(['admin'], 'users') },
          { href: '/dashboard/change-user-password', label: 'Change User Password', roles: withFeature(['admin'], 'users') },
          { href: '/dashboard/deleted-users', label: 'Deleted Users', roles: withFeature(['admin'], 'users') },
        ],
      },
      {
        href: '/dashboard/deleted-data',
        label: 'Deleted Data',
        icon: Trash2,
        roles: withFeature(['admin'], 'deleted-data'),
        children: [
          { href: '/dashboard/deleted-students', label: 'Deleted Students', roles: withFeature(['admin'], 'deleted-data') },
          { href: '/dashboard/deleted-classes', label: 'Deleted Classes', roles: withFeature(['admin'], 'deleted-data') },
          { href: '/dashboard/deleted-subjects', label: 'Deleted Subjects', roles: withFeature(['admin'], 'deleted-data') },
          { href: '/dashboard/deleted-schools', label: 'Deleted Schools', roles: withFeature(['admin'], 'deleted-data') },
        ],
      },
      { href: '/dashboard/logs', label: 'Logs', icon: ScrollText, roles: withFeature(['admin'], 'logs') },
    ],
  },
  {
    title: 'Website',
    items: [
      {
        href: '/dashboard/blog',
        label: 'Blog',
        icon: NotepadText,
        roles: withFeature(['admin'], 'blog'),
        children: [
          { href: '/dashboard/add-blog', label: 'Add Blog', roles: withFeature(['admin'], 'blog') },
          { href: '/dashboard/manage-blog', label: 'Manage Blogs', roles: withFeature(['admin'], 'blog') },
        ],
      },
      {
        href: '/dashboard/home',
        label: 'Homepage Contents',
        icon: House,
        roles: withFeature(['admin'], 'site-content'),
        children: [
          { href: '/dashboard/hero-slider', label: 'Hero Slider', roles: withFeature(['admin'], 'site-content') },
          { href: '/dashboard/manage-slider-message', label: 'Slider Messages', roles: withFeature(['admin'], 'site-content') },
          { href: '/dashboard/home-cta', label: 'Home CTA', roles: withFeature(['admin'], 'site-content') },
          { href: '/dashboard/our-services-contents', label: 'Our Services', roles: withFeature(['admin'], 'site-content') },
          { href: '/dashboard/our-clients', label: 'Our Clients & Partners', roles: withFeature(['admin'], 'site-content') },
          { href: '/dashboard/testimonials', label: 'Testimonials', roles: withFeature(['admin'], 'site-content') },
          { href: '/dashboard/why-rayob', label: 'Why Kiddies Check', roles: withFeature(['admin'], 'site-content') },
        ],
      },
      {
        href: '/dashboard/about-page',
        label: 'About Page Contents',
        icon: Info,
        roles: withFeature(['admin'], 'site-content'),
        children: [
          { href: '/dashboard/company-overview', label: 'Company Overview', roles: withFeature(['admin'], 'site-content') },
          { href: '/dashboard/history-milestones', label: 'History & Milestones', roles: withFeature(['admin'], 'site-content') },
          { href: '/dashboard/team-section', label: 'Our Team Manager', roles: withFeature(['admin'], 'site-content') },
        ],
      },
      {
        href: '/dashboard/gallery',
        label: 'Gallery',
        icon: Images,
        roles: withFeature(['admin'], 'gallery'),
        children: [
          { href: '/dashboard/add-gallery', label: 'Add Gallery', roles: withFeature(['admin'], 'gallery') },
          { href: '/dashboard/all-gallery', label: 'All Gallery', roles: withFeature(['admin'], 'gallery') },
        ],
      },
      {
        href: '/dashboard/all-newsletter',
        label: 'Newsletter',
        icon: Mails,
        roles: withFeature(['admin'], 'newsletter'),
        children: [
          { href: '/dashboard/send-newsletter', label: 'Send Newsletter', roles: withFeature(['admin'], 'newsletter') },
          { href: '/dashboard/all-newsletters', label: 'All Newsletters', roles: withFeature(['admin'], 'newsletter') },
          { href: '/dashboard/subscribers', label: 'Subscribers', roles: withFeature(['admin'], 'newsletter') },
        ],
      },
      { href: '/dashboard/contact-form-responses', label: 'Contact Form Responses', icon: Contact, roles: withFeature(['admin'], 'contact-responses') },
    ],
  },
  {
    title: 'Account',
    items: [
      { href: '/dashboard/my-profile', label: 'Profile', icon: UserRoundCog, roles: ALL_ROLES },
      { href: '/dashboard/my-payslips', label: 'My Payslips', icon: FileText, roles: ['teacher', 'learning-specialist', 'school-leader', 'bursar'] },
    ],
  },
]

export default function DashboardMenu({
  collapsed = false,
  mobileOpen = false,
  onClose = () => {},
  onExpand = () => {},
}: {
  collapsed?: boolean
  mobileOpen?: boolean
  onClose?: () => void
  onExpand?: () => void
}) {
  const { user } = useAuth()
  const pathname = usePathname() || ''
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [unreadMessages, setUnreadMessages] = useState(0)

  const hasAccess = (roles?: string[]) => !roles || roles.includes(user?.role)
  // '/dashboard' only matches itself; every other link also matches its sub-pages
  const matchesPath = (href: string) => pathname === href || (href !== '/dashboard' && pathname.startsWith(href + '/'))
  // The submenu link for the current page: the most specific match (e.g. Create Exam over All Exams)
  const activeChildHref = (children: MenuChild[]) =>
    children.filter((c) => matchesPath(c.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href

  // Sections and items this user can see
  const visible = SECTIONS.map((section) => ({
    ...section,
    items: section.items
      .filter((i) => hasAccess(i.roles))
      .map((i) => ({ ...i, children: i.children?.filter((c) => hasAccess(c.roles)) }))
      .filter((i) => !i.children || i.children.length > 0),
  })).filter((s) => s.items.length > 0)

  // Open the group that holds the current page whenever the page changes
  useEffect(() => {
    const group = visible.flatMap((s) => s.items).find((i) => i.children?.some((c) => matchesPath(c.href)))
    if (group) setOpenKey(group.href)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, user?.role])

  // Unread school messages. Checked when the menu loads, straight away when a message is read,
  // and on navigation or returning to the tab only once the count is 2 minutes old: each check
  // runs a serverless function, so checking on every page change used a lot of CPU.
  const unreadCheckedAt = useRef(0)
  const refreshUnread = useCallback((force = false) => {
    if (typeof window === 'undefined' || !localStorage.getItem('token') || document.visibilityState === 'hidden') return
    if (!force && Date.now() - unreadCheckedAt.current < UNREAD_MAX_AGE) return
    unreadCheckedAt.current = Date.now()
    fetch('/api/messages/unread-count')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.success) setUnreadMessages(d.unreadCount || 0) })
      .catch(() => {})
  }, [])

  useEffect(() => {
    refreshUnread()
  }, [pathname, refreshUnread])

  useEffect(() => {
    const onRead = () => refreshUnread(true)
    const onVisible = () => refreshUnread()
    window.addEventListener('messages:read', onRead)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('messages:read', onRead)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refreshUnread])

  // Mobile drawer: close on Escape and lock page scroll while open
  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', onKey) }
  }, [mobileOpen, onClose])

  // Features KiddiesCheck has paused for this school: a lock when off, an eye when view-only
  const features = useSchoolFeatures()
  const FeatureMark = ({ href }: { href: string }) => {
    const key = featureForPath(href)
    const level = key ? features.levelFor(key) : 'on'
    if (level === 'on') return null
    return level === 'off' ? (
      <Lock className="ml-auto h-3.5 w-3.5 shrink-0 text-blue-200/60" aria-label="Turned off for your school" />
    ) : (
      <Eye className="ml-auto h-3.5 w-3.5 shrink-0 text-blue-200/60" aria-label="View only for your school" />
    )
  }

  const Badge = ({ href, dot = false }: { href: string; dot?: boolean }) =>
    (href === '/dashboard/messages' || href === '/dashboard/school-messages') && unreadMessages > 0 ? (
      dot ? (
        <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-kc-coral ring-2 ring-kc-ink" aria-label={`${unreadMessages} unread`} />
      ) : (
        <span className="ml-auto inline-flex min-w-[1.4rem] justify-center rounded-full bg-kc-coral px-1.5 py-0.5 text-[11px] font-bold text-white" aria-label={`${unreadMessages} unread`}>
          {unreadMessages > 99 ? '99+' : unreadMessages}
        </span>
      )
    ) : null

  const renderNav = (mode: 'desktop' | 'mobile') => {
    const compact = mode === 'desktop' && collapsed
    const close = mode === 'mobile' ? onClose : undefined
    return (
      <div className={`space-y-5 ${compact ? 'px-2' : 'px-3'}`}>
        {visible.map((section) => (
          <div key={section.title}>
            {compact ? (
              <div className="mx-3 mb-2 border-t border-white/10" aria-hidden="true" />
            ) : (
              <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-200/60">{section.title}</p>
            )}
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon
                const children = item.children
                const currentChild = children ? activeChildHref(children) : undefined
                const active = matchesPath(item.href) || !!currentChild
                const open = openKey === item.href
                const base = `relative flex w-full items-center gap-3 rounded-xl text-sm font-medium transition-colors ${compact ? 'justify-center px-0 py-2.5' : 'px-3 py-2.5'}`
                const tone = active ? 'bg-white/10 text-white' : 'text-blue-100/85 hover:bg-white/5 hover:text-white'
                const indicator = active && (
                  <span aria-hidden="true" className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-kc-sun" />
                )

                if (!children) {
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={close}
                        title={compact ? item.label : undefined}
                        aria-current={active ? 'page' : undefined}
                        className={`${base} ${tone}`}
                      >
                        {indicator}
                        <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-kc-sun' : ''}`} />
                        {compact ? <Badge href={item.href} dot /> : <><span className="truncate">{item.label}</span><Badge href={item.href} /><FeatureMark href={item.href} /></>}
                      </Link>
                    </li>
                  )
                }

                return (
                  <li key={item.href}>
                    <button
                      type="button"
                      title={compact ? item.label : undefined}
                      aria-expanded={compact ? undefined : open}
                      onClick={() => {
                        if (compact) {
                          // A collapsed sidebar can't show sub-pages, so open it up first
                          onExpand()
                          setOpenKey(item.href)
                        } else {
                          setOpenKey(open ? null : item.href)
                        }
                      }}
                      className={`${base} ${tone}`}
                    >
                      {indicator}
                      <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-kc-sun' : ''}`} />
                      {compact ? (
                        <Badge href={item.href} dot />
                      ) : (
                        <>
                          <span className="truncate">{item.label}</span>
                          <Badge href={item.href} />
                          <ChevronDown className={`h-4 w-4 shrink-0 text-blue-200/70 transition-transform duration-200 ${unreadMessages > 0 && item.href === '/dashboard/school-messages' ? '' : 'ml-auto'} ${open ? 'rotate-180' : ''}`} />
                        </>
                      )}
                    </button>
                    {!compact && open && (
                      <ul className="kc-anim-drop ml-[1.4rem] mt-0.5 space-y-0.5 border-l border-white/10 pl-3">
                        {children.map((c) => {
                          const on = c.href === currentChild
                          return (
                            <li key={c.href}>
                              <Link
                                href={c.href}
                                onClick={close}
                                aria-current={on ? 'page' : undefined}
                                className={`flex items-center rounded-lg px-3 py-2 text-[13px] transition-colors ${
                                  on ? 'bg-kc-sun/15 font-semibold text-kc-sun' : 'text-blue-100/75 hover:bg-white/5 hover:text-white'
                                }`}
                              >
                                <span className="truncate">{c.label}</span>
                                <Badge href={c.href} />
                                <FeatureMark href={c.href} />
                              </Link>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>
    )
  }

  return (
    <>
      {/* Desktop sidebar */}
      <nav
        aria-label="Dashboard navigation"
        className={`hidden h-full shrink-0 flex-col bg-kc-ink transition-[width] duration-300 lg:flex ${collapsed ? 'w-[4.5rem]' : 'w-72'}`}
      >
        <div className="flex-1 overflow-y-auto py-5 [scrollbar-color:rgba(255,255,255,0.15)_transparent] [scrollbar-width:thin]">{renderNav('desktop')}</div>
      </nav>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Dashboard menu">
          <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={onClose} />
          <nav aria-label="Dashboard navigation" className="kc-anim-slide-in-left relative flex h-full w-[85%] max-w-xs flex-col bg-kc-ink shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
              <Link href="/" onClick={onClose} className="rounded-xl bg-white px-3 py-1.5">
                <Image src="/kiddieschecklogo.png" alt="KiddiesCheck home" width={170} height={50} className="block w-[110px]" />
              </Link>
              <button
                type="button"
                autoFocus
                aria-label="Close menu"
                onClick={onClose}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-5">{renderNav('mobile')}</div>
          </nav>
        </div>
      )}
    </>
  )
}
