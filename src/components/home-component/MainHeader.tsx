"use client"
import { confirmSignOut } from "@/utils/attendanceSync"
import React, { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import Image from 'next/image'
import { ChevronDown, LayoutDashboard, LogOut, Menu, UserRound, X, ClipboardList } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'

type NavItem = { href: string; label: string }
type NavSection = { title: string; items: NavItem[] }
type NavLink = {
  href: string
  label: string
  /** Simple dropdown */
  items?: NavItem[]
  /** Two-column mega menu */
  sections?: NavSection[]
  /** Extra path prefixes that count as "this menu is active" */
  activePrefixes?: string[]
}

const NAV: NavLink[] = [
  { href: '/', label: 'Home' },
  {
    href: '/about-us',
    label: 'About Us',
    items: [
      { href: '/about-us', label: 'About Us' },
      { href: '/gallery', label: 'Gallery' },
    ],
    activePrefixes: ['/about-us', '/gallery'],
  },
  {
    href: '/big-challenges',
    label: 'Big Challenges',
    activePrefixes: ['/challenges'],
    sections: [
      {
        title: 'KiddiesCheck for',
        items: [
          { href: '/challenges/big-challenges', label: 'Big Challenges' },
          { href: '/challenges/ai-observatory', label: 'AI Observatory' },
          { href: '/challenges/climate-resilience', label: 'Climate Resilience' },
          { href: '/challenges/cost-effectiveness', label: 'Cost-Effectiveness' },
          { href: '/challenges/data-decision-making', label: 'Supporting Data-informed Decision-making' },
          { href: '/challenges/digital-learning', label: 'Digital Personalised Learning' },
        ],
      },
      {
        title: 'Key Focus Areas',
        items: [
          { href: '/challenges/education-in-emergencies', label: 'Education in Emergencies' },
          { href: '/challenges/girls-education', label: "Girls' Education and Technology" },
          { href: '/challenges/special-needs', label: 'Special Educational Needs & Disabilities' },
          { href: '/challenges/participation', label: 'Participation and Messaging' },
          { href: '/challenges/teacher-development', label: 'Teacher Continuous Professional Development' },
        ],
      },
    ],
  },
  { href: '/services', label: 'Our Services' },
  { href: '/blog', label: 'Blog' },
  { href: '/contact-us', label: 'Contact Us' },
]

function Avatar({ user, size = 'h-10 w-10' }: { user: any; size?: string }) {
  return (
    <span className={`${size} flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-kc-sky text-sm font-semibold text-kc-navy ring-2 ring-white`}>
      {user?.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={user.avatar} alt="" className="h-full w-full object-cover" />
      ) : (
        user?.firstName?.charAt(0)?.toUpperCase() || 'U'
      )}
    </span>
  )
}

export default function MainHeader() {
  const { user, logout } = useAuth()
  const pathname = usePathname() || '/'

  const [mobileOpen, setMobileOpen] = useState(false)
  const [mobileSection, setMobileSection] = useState<string | null>(null)
  const [desktopMenu, setDesktopMenu] = useState<string | null>(null)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  const navRef = useRef<HTMLElement>(null)
  const userMenuRef = useRef<HTMLDivElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  const isActive = (link: NavLink | NavItem) => {
    if (link.href === '/') return pathname === '/'
    const prefixes = ('activePrefixes' in link && link.activePrefixes) || [link.href]
    return prefixes.some((p) => pathname === p || pathname.startsWith(p + '/'))
  }

  // Close everything when the page changes
  useEffect(() => {
    setMobileOpen(false)
    setDesktopMenu(null)
    setUserMenuOpen(false)
  }, [pathname])

  // Desktop menus: close on outside click / Escape
  useEffect(() => {
    function onDown(e: MouseEvent) {
      const t = e.target as Node
      if (navRef.current && !navRef.current.contains(t)) setDesktopMenu(null)
      if (userMenuRef.current && !userMenuRef.current.contains(t)) setUserMenuOpen(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      setDesktopMenu(null)
      setUserMenuOpen(false)
      setMobileOpen((open) => {
        if (open) menuButtonRef.current?.focus()
        return false
      })
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  // Lock page scroll behind the mobile menu
  useEffect(() => {
    if (!mobileOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [mobileOpen])

  // Slightly stronger header once the page scrolls
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const linkBase = 'relative rounded-full px-3 py-2 text-[15px] font-medium transition-colors'
  const linkTone = (active: boolean) => (active ? 'text-kc-navy' : 'text-slate-600 hover:bg-kc-cream hover:text-kc-ink')
  const activeDot = (
    <span aria-hidden="true" className="absolute inset-x-3 -bottom-0.5 h-0.5 rounded-full bg-kc-sun" />
  )

  return (
    <>
      <header
        className={`sticky top-0 z-50 w-full border-b transition-all duration-300 ${
          scrolled ? 'border-slate-200/80 bg-white/90 shadow-sm backdrop-blur-md' : 'border-transparent bg-white'
        }`}
      >
        <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 md:h-20 lg:px-8">
          {/* Logo */}
          <Link href="/" className="shrink-0 rounded-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-kc-sun/50">
            <Image src="/kiddieschecklogo.png" alt="KiddiesCheck home" width={170} height={50} priority className="block w-[118px] md:w-[140px]" />
          </Link>

          {/* Desktop nav */}
          <nav ref={navRef} aria-label="Main" className="hidden items-center gap-1 lg:flex">
            {NAV.map((l) => {
              const active = isActive(l)
              if (!l.items && !l.sections) {
                return (
                  <Link key={l.label} href={l.href} aria-current={active ? 'page' : undefined} className={`${linkBase} ${linkTone(active)}`}>
                    {l.label}
                    {active && activeDot}
                  </Link>
                )
              }
              const open = desktopMenu === l.label
              return (
                <div
                  key={l.label}
                  className="relative"
                  onMouseEnter={() => setDesktopMenu(l.label)}
                  onMouseLeave={() => setDesktopMenu((m) => (m === l.label ? null : m))}
                >
                  <button
                    type="button"
                    aria-haspopup="true"
                    aria-expanded={open}
                    onClick={() => setDesktopMenu(open ? null : l.label)}
                    className={`${linkBase} ${linkTone(active)} inline-flex items-center gap-1`}
                  >
                    {l.label}
                    <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
                    {active && activeDot}
                  </button>

                  {open && (
                    // pt-3 bridges the gap so the menu doesn't close while the pointer moves onto it
                    <div className={`absolute top-full z-40 pt-3 ${l.sections ? 'left-1/2 -translate-x-1/2' : 'left-0'}`}>
                      <div className="rounded-2xl border border-slate-100 bg-white p-2 shadow-2xl shadow-kc-navy/10 kc-anim-drop">
                        {l.items && (
                          <ul className="w-52">
                            {l.items.map((si) => (
                              <li key={si.href}>
                                <Link
                                  href={si.href}
                                  aria-current={isActive(si) ? 'page' : undefined}
                                  className={`block rounded-xl px-4 py-2.5 text-sm transition-colors ${
                                    isActive(si) ? 'bg-kc-sky font-semibold text-kc-navy' : 'text-slate-700 hover:bg-kc-cream hover:text-kc-ink'
                                  }`}
                                >
                                  {si.label}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                        {l.sections && (
                          <div className="grid w-[40rem] max-w-[calc(100vw-2rem)] grid-cols-2 gap-2 p-3">
                            {l.sections.map((section) => (
                              <div key={section.title}>
                                <p className="px-3 pb-2 pt-1 text-xs font-semibold uppercase tracking-[0.14em] text-kc-leaf">{section.title}</p>
                                <ul>
                                  {section.items.map((item) => (
                                    <li key={item.href}>
                                      <Link
                                        href={item.href}
                                        aria-current={isActive(item) ? 'page' : undefined}
                                        className={`block rounded-xl px-3 py-2 text-sm transition-colors ${
                                          isActive(item) ? 'bg-kc-sky font-semibold text-kc-navy' : 'text-slate-700 hover:bg-kc-cream hover:text-kc-ink'
                                        }`}
                                      >
                                        {item.label}
                                      </Link>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </nav>

          {/* Right side */}
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden items-center gap-2 md:flex">
              {user ? (
                <div className="relative" ref={userMenuRef}>
                  <button
                    type="button"
                    onClick={() => setUserMenuOpen((o) => !o)}
                    aria-haspopup="true"
                    aria-expanded={userMenuOpen}
                    className="flex items-center gap-2 rounded-full py-1 pl-1 pr-3 transition hover:bg-kc-cream"
                  >
                    <Avatar user={user} />
                    <span className="text-sm font-medium text-slate-700">{user.firstName}</span>
                    <ChevronDown className={`h-4 w-4 text-slate-500 transition-transform ${userMenuOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                  {userMenuOpen && (
                    <div className="absolute right-0 top-full z-50 mt-2 w-56 rounded-2xl border border-slate-100 bg-white p-2 shadow-2xl shadow-kc-navy/10 kc-anim-drop">
                      <Link href="/dashboard" className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm text-slate-700 hover:bg-kc-cream">
                        <LayoutDashboard className="h-4 w-4 text-kc-navy" aria-hidden="true" /> Dashboard
                      </Link>
                      {user?.role === 'admin' && (
                        <Link href="/dashboard/manage-registration" className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm text-slate-700 hover:bg-kc-cream">
                          <ClipboardList className="h-4 w-4 text-kc-navy" aria-hidden="true" /> Manage Applications
                        </Link>
                      )}
                      <Link href="/dashboard/my-profile" className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm text-slate-700 hover:bg-kc-cream">
                        <UserRound className="h-4 w-4 text-kc-navy" aria-hidden="true" /> My Profile
                      </Link>
                      <div className="my-1 border-t border-slate-100" />
                      <button
                        type="button"
                        onClick={() => {
                          if (!confirmSignOut()) return
                          logout()
                          setUserMenuOpen(false)
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm text-red-600 hover:bg-red-50"
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" /> Logout
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <Link href="/login" className="rounded-full px-4 py-2 text-sm font-semibold text-kc-navy transition hover:bg-kc-cream">
                    Login
                  </Link>
                  <Link
                    href="/register"
                    className="rounded-full bg-kc-navy px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-kc-navy/20 transition hover:-translate-y-0.5 hover:bg-kc-ink"
                  >
                    Register
                  </Link>
                </>
              )}
            </div>

            {/* Hamburger */}
            <button
              ref={menuButtonRef}
              type="button"
              aria-label="Open menu"
              aria-expanded={mobileOpen}
              aria-controls="mobile-menu"
              onClick={() => setMobileOpen(true)}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white text-kc-navy transition hover:bg-kc-cream lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile menu: portalled to <body> so it sits above the sticky header and the announcement ticker */}
      {mobileOpen && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[70] lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px] kc-anim-fade" onClick={() => setMobileOpen(false)} />

          <div
            id="mobile-menu"
            className="absolute right-0 top-0 flex h-full w-[22rem] max-w-[88vw] flex-col bg-white shadow-2xl kc-anim-slide-in"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <Link href="/" onClick={() => setMobileOpen(false)}>
                <Image src="/kiddieschecklogo.png" alt="KiddiesCheck home" width={170} height={50} className="block w-[120px]" />
              </Link>
              <button
                type="button"
                autoFocus
                aria-label="Close menu"
                onClick={() => {
                  setMobileOpen(false)
                  menuButtonRef.current?.focus()
                }}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-kc-cream text-kc-ink transition hover:bg-kc-sand"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <nav aria-label="Mobile" className="flex-1 overflow-y-auto px-3 py-4">
              <ul className="space-y-1">
                {NAV.map((l) => {
                  const active = isActive(l)
                  if (!l.items && !l.sections) {
                    return (
                      <li key={l.label}>
                        <Link
                          href={l.href}
                          onClick={() => setMobileOpen(false)}
                          aria-current={active ? 'page' : undefined}
                          className={`flex items-center rounded-xl px-4 py-3 text-base font-medium transition-colors ${
                            active ? 'bg-kc-sky text-kc-navy' : 'text-slate-700 hover:bg-kc-cream'
                          }`}
                        >
                          {l.label}
                        </Link>
                      </li>
                    )
                  }
                  const expanded = mobileSection === l.label
                  const groups: NavSection[] = l.sections || [{ title: '', items: l.items || [] }]
                  return (
                    <li key={l.label}>
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => setMobileSection(expanded ? null : l.label)}
                        className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-left text-base font-medium transition-colors ${
                          active ? 'text-kc-navy' : 'text-slate-700'
                        } ${expanded ? 'bg-kc-cream' : 'hover:bg-kc-cream'}`}
                      >
                        {l.label}
                        <ChevronDown className={`h-5 w-5 text-slate-400 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                      </button>
                      {expanded && (
                        <div className="mb-2 ml-4 mt-1 border-l-2 border-kc-sand pl-2 kc-anim-drop">
                          {groups.map((g) => (
                            <div key={g.title || 'items'}>
                              {g.title && (
                                <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-kc-leaf">{g.title}</p>
                              )}
                              <ul>
                                {g.items.map((si) => (
                                  <li key={si.href}>
                                    <Link
                                      href={si.href}
                                      onClick={() => setMobileOpen(false)}
                                      aria-current={isActive(si) ? 'page' : undefined}
                                      className={`block rounded-lg px-3 py-2.5 text-[15px] transition-colors ${
                                        isActive(si) ? 'bg-kc-sky font-semibold text-kc-navy' : 'text-slate-600 hover:bg-kc-cream hover:text-kc-ink'
                                      }`}
                                    >
                                      {si.label}
                                    </Link>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </nav>

            <div className="border-t border-slate-100 bg-kc-cream/60 p-4">
              {user ? (
                <div className="space-y-2">
                  <div className="mb-3 flex items-center gap-3 px-1">
                    <Avatar user={user} size="h-11 w-11" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-kc-ink">
                        {user.firstName} {user.lastName}
                      </p>
                      <p className="truncate text-xs text-slate-500">{user.email}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Link href="/dashboard" onClick={() => setMobileOpen(false)} className="rounded-full bg-kc-navy px-4 py-2.5 text-center text-sm font-semibold text-white">
                      Dashboard
                    </Link>
                    <Link href="/dashboard/my-profile" onClick={() => setMobileOpen(false)} className="rounded-full border border-kc-navy/20 bg-white px-4 py-2.5 text-center text-sm font-semibold text-kc-navy">
                      My Profile
                    </Link>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!confirmSignOut()) return
                      logout()
                      setMobileOpen(false)
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" /> Logout
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Link href="/login" onClick={() => setMobileOpen(false)} className="rounded-full border border-kc-navy/20 bg-white px-4 py-3 text-center text-sm font-semibold text-kc-navy">
                    Login
                  </Link>
                  <Link href="/register" onClick={() => setMobileOpen(false)} className="rounded-full bg-kc-navy px-4 py-3 text-center text-sm font-semibold text-white">
                    Register
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  )
}
