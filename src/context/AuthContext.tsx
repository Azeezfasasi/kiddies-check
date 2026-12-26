"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import { installAuthFetch } from "@/lib/authFetch";
import { removeThisDevice } from "@/utils/pushClient";

// Send the signed-in user's token with same-origin /api/ requests, so the
// server can check permissions (no-op during server rendering).
installAuthFetch();

/** The signed-in user as returned by /api/auth/profile, login and register. */
export interface AuthUser {
  _id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  role?: string;
  avatar?: string;
  approvalStatus?: string;
  /** Self-registered teacher/parent: the school they asked to join, pending approval */
  requestedSchoolId?: string | null;
  rejectionReason?: string;
  isActive?: boolean;
  schoolId?: string | { _id: string; name?: string } | null;
  schoolName?: string;
  school?: string;
  schoolLogo?: string;
  location?: string;
  model?: string;
  numberOfTeachers?: number;
  numberOfStudents?: number;
  company?: string;
  department?: string;
  position?: string;
  name?: string;
  createdAt?: string;
  updatedAt?: string;
  // Parent-dashboard AI chat context (optional, may be absent)
  childName?: string;
  childGrade?: string;
  childSubjects?: string[];
  childPerformance?: string;
}

export interface AuthResult {
  success: boolean;
  message?: string;
  // Set when the account is locked after too many wrong passwords (ISO date)
  lockUntil?: string;
}

export interface ProfileUpdates {
  firstName?: string;
  lastName?: string;
  phone?: string;
  company?: string;
  department?: string;
  position?: string;
  avatar?: string;
  school?: string;
  location?: string;
  model?: string;
  numberOfTeachers?: string | number;
  numberOfStudents?: string | number;
  schoolLogo?: string;
}

/** What the public registration form sends to /api/auth/register. */
export interface RegistrationInput {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  role: string;
  password: string;
  confirmPassword: string;
  // Parents only: they ticked the WhatsApp alerts box (never ticked for them)
  whatsappConsent?: boolean;
  schoolType?: string;
  schoolId?: string;
  // School leaders
  school?: string;
  location?: string;
  model?: string;
  numberOfTeachers?: number;
  numberOfStudents?: number;
  schoolLogo?: string;
  // Parents
  children?: { firstName: string; lastName: string; className: string; grade?: string }[];
}

export interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthResult>;
  register: (input: RegistrationInput) => Promise<AuthResult>;
  logout: () => void;
  updateProfile: (updates: ProfileUpdates) => Promise<AuthResult>;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isLearningSpecialist: boolean;
  isSchoolLeader: boolean;
  isTeacher: boolean;
  isParent: boolean;
  /** Merges updated profile fields into the signed-in user (e.g. after a profile save). */
  updateUserData: (updates: Partial<AuthUser>) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem("token");
    } catch (e) {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);

  // logout must be stable for callbacks that use it
  const logout = useCallback(() => {
    // This browser stops getting this person's phone notifications (uses the token before it's cleared)
    removeThisDevice(localStorage.getItem("token"), localStorage.getItem("userId"));
    setUser(null);
    setToken(null);
    localStorage.removeItem("token");
    localStorage.removeItem("schoolId");
    localStorage.removeItem("userId");
    localStorage.removeItem("userRole");
    localStorage.removeItem("kc_profile_cache");
    // Attendance marked offline stays (kept per user): it's sent when they sign in again
    // Unsaved class score sheets belong to this user; don't leave them for the next person
    Object.keys(localStorage)
      .filter((k) => k.startsWith("kc_scoresheet_draft:"))
      .forEach((k) => localStorage.removeItem(k));
  }, []);

  // Load token from localStorage on mount and fetch profile
  useEffect(() => {
    let canceled = false;

    const doFetchProfile = async () => {
      if (!token) {
        if (!canceled) setLoading(false);
        return;
      }

      try {
        const response = await fetch("/api/auth/profile", {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        const data = await response.json();
        if (!canceled && data.success) {
          setUser(data.user);
          // Keep the stored role in step with the account (it can be left over from another
          // sign-in, or change when a school updates the person's role)
          if (data.user?.role) localStorage.setItem("userRole", data.user.role);
          // A copy for opening the app with no signal (attendance can be marked offline)
          try {
            localStorage.setItem("kc_profile_cache", JSON.stringify({ id: String(data.user._id || ""), user: data.user }));
          } catch {
            /* storage full */
          }
        }
      } catch (error) {
        console.error("Failed to fetch profile:", error);
        // No signal: stay signed in with the saved profile instead of signing the teacher out
        const noSignal = (typeof navigator !== "undefined" && !navigator.onLine) || error instanceof TypeError;
        if (noSignal) {
          try {
            const cached = JSON.parse(localStorage.getItem("kc_profile_cache") || "null");
            if (cached?.user && cached.id && cached.id === localStorage.getItem("userId")) {
              if (!canceled) setUser(cached.user);
              return;
            }
          } catch {
            /* no usable copy */
          }
        }
        logout();
      } finally {
        if (!canceled) setLoading(false);
      }
    };

    doFetchProfile();

    return () => {
      canceled = true;
    };
  }, [token, logout]);

  const login = async (email: string, password: string): Promise<AuthResult> => {
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json();
      
      console.log("Login response data:", data);
      console.log("Login schoolId received:", data.schoolId);
      
      if (data.success) {
        setToken(data.token);
        setUser(data.user);
        localStorage.setItem("token", data.token);
        // Save schoolId if available
        if (data.schoolId) {
          console.log("Saving schoolId to localStorage:", data.schoolId);
          localStorage.setItem("schoolId", data.schoolId);
        } else {
          console.warn("No schoolId in login response");
        }
        // Also save userId for API calls (backend returns userId explicitly)
        if (data.userId) {
          localStorage.setItem("userId", data.userId);
        } else if (data.user?._id) {
          localStorage.setItem("userId", data.user._id);
        }
        // Save user role
        if (data.user?.role) {
          localStorage.setItem("userRole", data.user.role);
        }
        return { success: true };
      }
      return { success: false, message: data.message, lockUntil: data.lockUntil };
    } catch (error) {
      return { success: false, message: error.message };
    }
  };

  const register = async (input: RegistrationInput): Promise<AuthResult> => {
    try {
      // Send only the fields that apply to the chosen role
      const { children, ...fields } = input;
      const registrationData: Record<string, unknown> = Object.fromEntries(
        Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== "")
      );
      if (children && children.length > 0) registrationData.children = children;

      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(registrationData),
      });
      const data = await response.json();

      if (data.success) {
        // Children are turned into prospective-student records once the email code is verified
        if (children && children.length > 0) {
          localStorage.setItem("pendingChildren", JSON.stringify(children));
        } else {
          localStorage.removeItem("pendingChildren");
        }
        // Registration doesn't sign the user in (they verify their email first), but keep
        // any session the API does return
        if (data.token) {
          setToken(data.token);
          localStorage.setItem("token", data.token);
        }
        if (data.user) setUser(data.user);
        if (data.schoolId) localStorage.setItem("schoolId", data.schoolId);
        return { success: true };
      }
      return { success: false, message: data.message };
    } catch (error) {
      return { success: false, message: error.message };
    }
  };

  // (logout is defined above with useCallback)

  // Merge rather than replace, so fields the caller didn't send (role, _id)
  // are kept.
  const updateUserData = useCallback((updates: Partial<AuthUser>) => {
    setUser((prev) => (prev ? { ...prev, ...updates } : prev));
  }, []);

  const updateProfile = async (updates: ProfileUpdates): Promise<AuthResult> => {
    try {
      const response = await fetch("/api/auth/profile", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          firstName: updates.firstName,
          lastName: updates.lastName,
          phone: updates.phone,
          company: updates.company,
          department: updates.department,
          position: updates.position,
          avatar: updates.avatar,
          school: updates.school,
          location: updates.location,
          model: updates.model,
          numberOfTeachers: updates.numberOfTeachers ? parseInt(String(updates.numberOfTeachers)) : undefined,
          numberOfStudents: updates.numberOfStudents ? parseInt(String(updates.numberOfStudents)) : undefined,
          schoolLogo: updates.schoolLogo,
        }),
      });
      const data = await response.json();
      
      if (data.success) {
        setUser(data.user);
        return { success: true };
      }
      return { success: false, message: data.message };
    } catch (error) {
      return { success: false, message: error.message };
    }
  };

  const value: AuthContextValue = {
    user,
    token,
    loading,
    login,
    register,
    logout,
    updateProfile,
    updateUserData,
    isAuthenticated: !!token,
    isAdmin: user?.role === "admin",
    isLearningSpecialist: user?.role === "learning-specialist",
    isSchoolLeader: user?.role === "school-leader",
    isTeacher: user?.role === "teacher",
    isParent: user?.role === "parent",
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
};
