'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';

/**
 * ProtectedRoute Component
 * 
 * Usage:
 * <ProtectedRoute allowedRoles={['admin', 'learning-specialist', 'school-leader', 'teacher', 'parent']}>
 *   <YourComponent />
 * </ProtectedRoute>
 * 
 * allowedRoles: array of roles that can access this route
 * - 'admin' - admin access
 * - 'learning-specialist' - learning specialist access
 * - 'school-leader' - school leader access
 * - 'teacher' - teacher access
 * - 'parent' - parent access
 * 
 * If no allowedRoles provided, any authenticated user can access
 */
export function ProtectedRoute({ children, allowedRoles = null }) {
  const { user, loading, isAuthenticated } = useAuth();
  const router = useRouter();

  useEffect(() => {
    // Wait for auth to load
    if (loading) return;

    // Not authenticated - redirect to login
    if (!isAuthenticated) {
      router.push('/login');
      return;
    }

    // If roles are specified, check if user has permission
    if (allowedRoles && Array.isArray(allowedRoles)) {
      if (!allowedRoles.includes(user?.role)) {
        // User doesn't have permission - redirect to home or unauthorized page
        router.push('/');
        return;
      }
    }
  }, [isAuthenticated, user?.role, loading, allowedRoles, router]);

  // Show loading state
  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen items-center justify-center bg-gradient-to-b from-kc-sky via-white to-kc-cream px-6"
      >
        <div className="flex flex-col items-center text-center motion-safe:animate-kc-fade-up">
          <div className="relative h-28 w-28" aria-hidden="true">
            {/* Soft glow behind the logo */}
            <div className="absolute inset-3 rounded-full bg-kc-sun/25 blur-xl motion-safe:animate-pulse" />
            {/* Track */}
            <div className="absolute inset-0 rounded-full border-4 border-kc-navy/10" />
            {/* Outer arc */}
            <div className="absolute inset-0 rounded-full border-4 border-transparent border-r-kc-navy/60 border-t-kc-navy motion-safe:animate-spin" />
            {/* Inner arc, turning the other way */}
            <div className="absolute inset-[10px] rounded-full border-[3px] border-transparent border-b-kc-sun border-l-kc-sun/60 motion-safe:animate-[spin_1.6s_linear_infinite_reverse]" />
            {/* Logo */}
            <div className="absolute inset-[22px] flex items-center justify-center overflow-hidden rounded-full bg-white shadow-md ring-1 ring-kc-navy/10">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icon-192x192.png" alt="" className="h-full w-full object-contain p-1.5" />
            </div>
          </div>

          <p className="mt-7 font-display text-xl font-semibold text-kc-ink">Loading…</p>
          <p className="mt-1 text-sm text-slate-500">Getting everything ready for you</p>

          <div className="mt-5 flex items-center gap-1.5" aria-hidden="true">
            <span className="h-2 w-2 rounded-full bg-kc-navy motion-safe:animate-bounce [animation-delay:-0.3s]" />
            <span className="h-2 w-2 rounded-full bg-kc-sun motion-safe:animate-bounce [animation-delay:-0.15s]" />
            <span className="h-2 w-2 rounded-full bg-kc-leaf motion-safe:animate-bounce" />
          </div>
        </div>
      </div>
    );
  }

  // Not authenticated or no permission
  if (!isAuthenticated || (allowedRoles && !allowedRoles.includes(user?.role))) {
    return null;
  }

  return children;
}
