"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "@/context/AuthContext";
import { ALL_ON, type FeatureLevel, type FeatureLevels, PARENT_ALWAYS_READS, type SchoolFeatureKey } from "@/utils/schoolFeatures";

type Detail = { level: FeatureLevel; until?: string | null; reason?: string };

type Value = {
  loading: boolean;
  /** Platform admins and KiddiesCheck staff are never locked out. */
  bypass: boolean;
  levels: FeatureLevels;
  details: Partial<Record<SchoolFeatureKey, Detail>>;
  /** The level this user experiences: parents always see report cards and bills as view-only at worst. */
  levelFor: (key: SchoolFeatureKey) => FeatureLevel;
  canChange: (key: SchoolFeatureKey) => boolean;
};

const ctx = createContext<Value>({
  loading: false,
  bypass: true,
  levels: ALL_ON,
  details: {},
  levelFor: () => "on",
  canChange: () => true,
});

/** Loads the selected school's feature switches once per page load (switching school reloads the page). */
export function SchoolFeaturesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [state, setState] = useState<{ loading: boolean; bypass: boolean; levels: FeatureLevels; details: Value["details"] }>({
    loading: true,
    bypass: false,
    levels: ALL_ON,
    details: {},
  });

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const schoolId = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId") || "";
    fetch(`/api/school/features${schoolId ? `?schoolId=${schoolId}` : ""}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        if (d?.success) setState({ loading: false, bypass: !!d.bypass, levels: { ...ALL_ON, ...d.levels }, details: d.details || {} });
        else setState((s) => ({ ...s, loading: false }));
      })
      .catch(() => !cancelled && setState((s) => ({ ...s, loading: false })));
    return () => {
      cancelled = true;
    };
  }, [user]);

  const value = useMemo<Value>(() => {
    const levelFor = (key: SchoolFeatureKey): FeatureLevel => {
      if (state.bypass) return "on";
      const level = state.levels[key] || "on";
      if (level === "off" && user?.role === "parent" && PARENT_ALWAYS_READS.includes(key)) return "read-only";
      return level;
    };
    return { ...state, levelFor, canChange: (key) => levelFor(key) === "on" };
  }, [state, user?.role]);

  return <ctx.Provider value={value}>{children}</ctx.Provider>;
}

export const useSchoolFeatures = () => useContext(ctx);
