'use client';

import { useState, useEffect, useRef } from 'react';
import { Building2, Check, ChevronDown, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { cachedFetch } from '@/utils/clientCache';

/**
 * Makes a school the one selected in the header (admins and platform roles), exactly as picking it
 * in the switcher does. Returns the school, or throws with the server's message.
 */
export async function switchHeaderSchool(schoolId) {
  const response = await fetch('/api/school/switch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ schoolId }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Failed to switch school');
  const switchedSchool = data.data?.school || {};
  localStorage.setItem('schoolId', schoolId);
  // Pages read activeSchoolId before schoolId; an old value would override the header's choice
  localStorage.removeItem('activeSchoolId');
  localStorage.setItem('schoolName', switchedSchool.name || '');
  localStorage.setItem('schoolLogo', switchedSchool.logo || switchedSchool.schoolLogo || '');
  return switchedSchool;
}

export function SchoolSwitcher({ currentSchoolId, onSchoolSwitch, isAdmin = false }) {
  const [isOpen, setIsOpen] = useState(false);
  const [schools, setSchools] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [currentSchool, setCurrentSchool] = useState(null);
  const wrapRef = useRef(null);
  const [query, setQuery] = useState('');

  // Close the list on an outside tap or Escape
  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      return;
    }
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setIsOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);

  // Only show for admins and platform support roles
  // Don't hide immediately if not admin - let it attempt to load first
  const shouldShow = isAdmin === true;

  useEffect(() => {
    // If not admin, don't fetch schools
    if (!shouldShow) {
      setLoading(false);
      return;
    }

    let isMounted = true;

    const fetchAccessibleSchools = async () => {
      try {
        setLoading(true);
        setError(null);
        // The signed-in user comes from the auth token (added by the global fetch wrapper).
        // Cached, so remounts and pages share one request; switching or adding a school clears it.
        const response = await cachedFetch('/api/school/switch');

        if (!isMounted) return;

        if (response.ok) {
          const data = await response.json();
          setSchools(data.data.schools || []);
        } else {
          const errorData = await response.json();
          setError(errorData.error || 'Failed to fetch schools');
        }
      } catch (err) {
        if (isMounted) {
          console.error('Error fetching schools:', err);
          setError('Failed to load schools');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchAccessibleSchools();

    return () => {
      isMounted = false;
    };
    // Not on currentSchoolId: the header sets it just after mounting, which fetched the list twice
  }, [shouldShow]);

  // The current school, from the list already loaded
  useEffect(() => {
    const schoolIdToFind = currentSchoolId || localStorage.getItem('schoolId');
    const current = schoolIdToFind && schools.find((s) => s._id === schoolIdToFind);
    if (current) setCurrentSchool(current);
  }, [schools, currentSchoolId]);

  // Hide if not admin
  if (!shouldShow) {
    return null;
  }

  // Show even with no schools for admins - they might not have schools assigned yet
  // Only hide on error or while loading indefinitely

  const handleSwitchSchool = async (schoolId) => {
    try {
      const switchedSchool = await switchHeaderSchool(schoolId);
      setCurrentSchool(switchedSchool);
      setIsOpen(false);
      toast.success(`Switched to ${switchedSchool.name || 'the selected school'}`);
      onSchoolSwitch?.(schoolId);

      // Reload page to update all data
      window.location.reload();
    } catch (err) {
      console.error('Error switching school:', err);
      toast.error(err.message || 'Failed to switch school');
    }
  };

  // Refetch schools when dropdown opens
  const handleOpenDropdown = async () => {
    // If closing, just toggle
    if (isOpen) {
      setIsOpen(false);
      return;
    }

    // If opening, refetch fresh school list
    try {
      setLoading(true);
      setError(null);
      const response = await fetch(`/api/school/switch?t=${Date.now()}`);

      if (response.ok) {
        const data = await response.json();
        const fetchedSchools = data.data.schools || [];
        setSchools(fetchedSchools);
        
        // Find and set current school from fetched list
        if (fetchedSchools.length > 0) {
          const schoolIdToFind = currentSchoolId || localStorage.getItem('schoolId');
          if (schoolIdToFind) {
            const current = fetchedSchools.find(s => s._id === schoolIdToFind);
            if (current) {
              setCurrentSchool(current);
            }
          }
        }
        setIsOpen(true);
      } else {
        const errorData = await response.json();
        setError(errorData.error || 'Failed to fetch schools');
      }
    } catch (err) {
      console.error('Error fetching schools:', err);
      setError('Failed to load schools');
    } finally {
      setLoading(false);
    }
  };

  const q = query.trim().toLowerCase();
  const filteredSchools = q
    ? schools.filter((sc) => [sc.name, sc.email, sc.location].some((v) => typeof v === 'string' && v.toLowerCase().includes(q)))
    : schools;

  const label = loading ? 'Loading...' : error ? 'Error Loading' : schools.length === 0 ? 'No Schools' : (currentSchool?.name || 'Select School');

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={handleOpenDropdown}
        disabled={loading || !!error}
        aria-haspopup="true"
        aria-expanded={isOpen}
        aria-label={`Switch school. Current: ${label}`}
        className={`flex h-10 items-center gap-1 rounded-xl border bg-white px-2.5 transition sm:gap-2 sm:px-3 ${
          error
            ? 'border-red-300 bg-red-50 cursor-not-allowed'
            : loading
            ? 'border-gray-300 opacity-50 cursor-not-allowed'
            : 'border-gray-300 hover:bg-gray-50'
        }`}
        title={error ? `Error: ${error}` : label}
      >
        <Building2 className={`h-4 w-4 shrink-0 ${error ? 'text-red-600' : 'text-gray-600'} ${loading ? 'animate-pulse' : ''}`} aria-hidden="true" />
        {/* Phones show just the icon so the menu button and logo keep their room; the name is in the dropdown */}
        <span className={`hidden max-w-[9rem] truncate text-sm font-medium sm:inline lg:max-w-[14rem] ${error ? 'text-red-700' : 'text-gray-700'}`}>
          {label}
        </span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-gray-600 transition sm:h-4 sm:w-4 ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {isOpen && !error && !loading && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(18rem,calc(100vw-1.5rem))] rounded-xl border border-gray-200 bg-white shadow-lg">
          <div className="p-2">
            {currentSchool?.name && (
              <div className="mb-1 border-b border-gray-100 px-2 pb-2 pt-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Current school</p>
                <p className="truncate text-sm font-semibold text-gray-800">{currentSchool.name}</p>
              </div>
            )}
            {schools.length > 0 ? (
              <>
                <div className="relative mb-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    // Focus straight away on larger screens; on phones that would pop the keyboard up uninvited
                    autoFocus={typeof window !== 'undefined' && window.innerWidth >= 640}
                    placeholder="Search schools..."
                    aria-label="Search schools"
                    className="h-10 w-full rounded-lg border border-gray-200 bg-gray-50 pl-9 pr-3 text-base text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-kc-navy focus:bg-white focus:ring-2 focus:ring-kc-navy/15 sm:text-sm"
                  />
                </div>
                <p className="mb-1 px-2 py-1 text-xs font-semibold text-gray-600" aria-live="polite">
                  {query.trim() ? `${filteredSchools.length} of ${schools.length} ${schools.length === 1 ? 'school' : 'schools'}` : `Available schools (${schools.length})`}
                </p>
                <div className="max-h-[min(24rem,55vh)] space-y-1 overflow-y-auto overscroll-contain">
                  {filteredSchools.length === 0 && (
                    <p className="px-3 py-6 text-center text-sm text-gray-500">No school matches &ldquo;{query.trim()}&rdquo;</p>
                  )}
                  {filteredSchools.map((school) => {
                    const active = currentSchool?._id === school._id;
                    return (
                      <button
                        key={school._id}
                        type="button"
                        onClick={() => handleSwitchSchool(school._id)}
                        aria-current={active ? 'true' : undefined}
                        className={`flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
                          active ? 'bg-kc-sky text-kc-navy' : 'text-gray-700 hover:bg-gray-100'
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{school.name}</span>
                          {school.email && <span className="block truncate text-xs text-gray-500">{school.email}</span>}
                          {school.location && <span className="block truncate text-xs text-gray-500">{school.location}</span>}
                        </span>
                        {active && <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="px-2 py-4 text-center">
                <p className="text-sm text-gray-600">No schools assigned yet</p>
                <p className="text-xs text-gray-500 mt-1">Contact your administrator to assign schools to your account</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
