import { confirmSignOut } from "@/utils/attendanceSync"
import React, { useState, useRef, useEffect } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useAuth } from '../../context/AuthContext';
import useNotifications from './useNotifications';
import NotificationModal from './NotificationModal';
import { badgeText, bellCount } from '@/utils/notifications';
import { Bell, ChevronDown, ClipboardList, House, LogOut, Menu, PanelLeftClose, PanelLeftOpen, UserRound } from 'lucide-react';
import { SchoolSwitcher } from '@/app/components/SchoolSwitcher';
import { can, hasAllSchoolAccess, isPlatformRole, roleLabel } from '@/utils/roles';

export default function DashboardHeader({ onToggleSidebar, onToggleMobileMenu, collapsed = false }) {
  const { user, logout } = useAuth();
  const bell = useNotifications();
  const bellTotal = bellCount(bell.unread, bell.pendingCount);
  const fullName = user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : '';
  const role = roleLabel(user?.role);
  const canSwitchSchools = !!user && (user.role === 'admin' || (isPlatformRole(user.role) && hasAllSchoolAccess(user.role)));
  const [activeSchoolId, setActiveSchoolId] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const dropdownRef = useRef(null);

  // Get active school ID from localStorage
  useEffect(() => {
    const schoolId = localStorage.getItem('schoolId');
    if (schoolId) {
      setActiveSchoolId(schoolId);
    }
  }, []);

  // Close the profile menu on an outside click or Escape
  useEffect(() => {
    if (!dropdownOpen) return;
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) setDropdownOpen(false);
    }
    function handleKey(event) {
      if (event.key === 'Escape') setDropdownOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [dropdownOpen]);

  const handleLogout = () => {
    if (!confirmSignOut()) return;
    logout();
    setDropdownOpen(false);
  };

  const initials = `${user?.firstName?.[0] || ''}${user?.lastName?.[0] || ''}`.toUpperCase() || 'U';
  const menuLink = 'flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm text-slate-700 transition hover:bg-kc-cream hover:text-kc-ink';

  return (
    <header className="sticky top-0 z-40 w-full shrink-0 border-b border-slate-200/70 bg-white/90 backdrop-blur-md">
      <div className="flex h-16 items-center justify-between gap-3 px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            aria-label="Open menu"
            onClick={onToggleMobileMenu}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-kc-navy transition hover:bg-kc-cream lg:hidden"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-pressed={collapsed}
            onClick={onToggleSidebar}
            className="hidden h-10 w-10 items-center justify-center rounded-xl text-kc-navy transition hover:bg-kc-cream lg:flex"
          >
            {collapsed ? <PanelLeftOpen className="h-5 w-5" aria-hidden="true" /> : <PanelLeftClose className="h-5 w-5" aria-hidden="true" />}
          </button>
          <Link href="/" className="shrink-0 rounded-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-kc-sun/50" aria-label="KiddiesCheck home">
            <Image src="/kiddieschecklogo.png" alt="" width={160} height={47} priority className="block w-[92px] sm:w-[108px]" />
          </Link>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-3">
          {user && (
            <>
              <button
                type="button"
                aria-label={bellTotal > 0 ? `Notifications, ${bellTotal} new` : 'Notifications'}
                onClick={() => {
                  setNotificationOpen(true);
                  bell.refresh();
                }}
                className="relative flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-kc-cream hover:text-kc-navy"
              >
                <Bell className="h-5 w-5" aria-hidden="true" />
                {bellTotal > 0 && (
                  <span className="absolute right-1 top-1 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-kc-coral px-1 text-[10px] font-bold text-white ring-2 ring-white" aria-hidden="true">
                    {badgeText(bellTotal)}
                  </span>
                )}
              </button>
              <NotificationModal
                isOpen={notificationOpen}
                onClose={() => setNotificationOpen(false)}
                items={bell.items}
                unread={bell.unread}
                hasMore={bell.hasMore}
                loading={bell.loading}
                error={bell.error}
                pending={bell.pending}
                pendingCount={bell.pendingCount}
                onMarkRead={bell.markRead}
                onLoadMore={bell.loadMore}
                onRetry={bell.refresh}
              />
            </>
          )}

          <SchoolSwitcher
            currentSchoolId={activeSchoolId}
            isAdmin={canSwitchSchools}
            onSchoolSwitch={(newSchoolId) => setActiveSchoolId(newSchoolId)}
          />

          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              className="flex items-center gap-2 rounded-full py-1 pl-1 pr-2 transition hover:bg-kc-cream sm:pr-3"
              onClick={() => setDropdownOpen((open) => !open)}
              aria-haspopup="true"
              aria-expanded={dropdownOpen}
              aria-label="Account menu"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-kc-sky text-sm font-semibold text-kc-navy ring-2 ring-white">
                {user?.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={user.avatar} alt="" className="h-full w-full object-cover" />
                ) : (
                  initials
                )}
              </span>
              <span className="hidden min-w-0 flex-col items-start text-left md:flex">
                <span className="max-w-[10rem] truncate text-sm font-semibold text-kc-ink">{fullName || 'User'}</span>
                <span className="text-xs text-slate-500">{role}</span>
              </span>
              <ChevronDown className={`hidden h-4 w-4 text-slate-400 transition-transform sm:block ${dropdownOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {dropdownOpen && (
              <div className="kc-anim-drop absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl border border-slate-100 bg-white p-2 shadow-2xl shadow-kc-navy/10">
                <div className="mb-1 border-b border-slate-100 px-3 pb-3 pt-1 md:hidden">
                  <p className="truncate text-sm font-semibold text-kc-ink">{fullName || 'User'}</p>
                  <p className="text-xs text-slate-500">{role}</p>
                </div>
                <Link href="/dashboard/my-profile" onClick={() => setDropdownOpen(false)} className={menuLink}>
                  <UserRound className="h-4 w-4 text-kc-navy" aria-hidden="true" /> My profile
                </Link>
                {user?.role === 'admin' || can(user?.role, 'registrations') ? (
                  <Link href="/dashboard/manage-registration" onClick={() => setDropdownOpen(false)} className={menuLink}>
                    <ClipboardList className="h-4 w-4 text-kc-navy" aria-hidden="true" /> Manage applications
                  </Link>
                ) : null}
                <Link href="/" onClick={() => setDropdownOpen(false)} className={menuLink}>
                  <House className="h-4 w-4 text-kc-navy" aria-hidden="true" /> Back to website
                </Link>
                <div className="my-1 border-t border-slate-100" />
                <button type="button" onClick={handleLogout} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm text-red-600 transition hover:bg-red-50">
                  <LogOut className="h-4 w-4" aria-hidden="true" /> Log out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}
