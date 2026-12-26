"use client"
import '@/globals.css';
import React, { useState, useEffect, useCallback } from "react"
import dynamic from "next/dynamic"
import DashboardHeader from "@/components/dashboard-component/DashboardHeader"
import DashboardMenu from "@/components/dashboard-component/DashboardMenu"
import { ProtectedRoute } from "@/components/ProtectedRoute"
import { useAuth } from "@/context/AuthContext"
import { ALL_ROLES } from "@/utils/roles"
import { usePathname, useRouter } from "next/navigation"
import { displayFont } from "@/components/home-component/landing/fonts"
import { SchoolFeaturesProvider } from "@/context/SchoolFeaturesContext"
import { FeatureGate, RoleGate } from "@/components/dashboard-component/FeatureGate"
import AttendanceSyncAgent from "@/components/attendance/AttendanceSyncAgent"
import PushPrompt from "@/components/push/PushPrompt"

const FloatingAIChat = dynamic(() => import("@/components/FloatingAIChat"), {
  ssr: false,
  loading: () => null,
})

// This is a client layout so we can manage sidebar collapse state.
export default function DashboardLayout({ children }) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const { user } = useAuth()
  const router = useRouter()
  const pathname = usePathname()

  // A self-registered teacher or parent waits on the "pending" page until an admin
  // approves them (their school stays only requested until then).
  const awaiting = user?.requestedSchoolId && user?.approvalStatus !== "approved"
  const holdingPage = user?.approvalStatus === "rejected" ? "/dashboard/registration-rejected" : "/dashboard/pending-approval"
  const mustRedirect = Boolean(awaiting) && pathname !== holdingPage
  useEffect(() => {
    if (mustRedirect) router.replace(holdingPage)
  }, [mustRedirect, holdingPage, router])

  // Remember whether the sidebar was collapsed
  useEffect(() => {
    try {
      if (localStorage.getItem("dashboardSidebarCollapsed") === "1") setCollapsed(true)
    } catch {}
  }, [])
  const saveCollapsed = useCallback((value: boolean) => {
    setCollapsed(value)
    try {
      localStorage.setItem("dashboardSidebarCollapsed", value ? "1" : "0")
    } catch {}
  }, [])

  function toggleSidebar() {
    saveCollapsed(!collapsed)
  }
  const closeMobileMenu = useCallback(() => setMobileOpen(false), [])
  const expandSidebar = useCallback(() => saveCollapsed(false), [saveCollapsed])

  function toggleMobileMenu() {
    setMobileOpen(v => !v)
  }
  // Add a body-level class while the dashboard is mounted so we can hide
  // the site header that is rendered by the root layout.
  useEffect(() => {
    document.body.classList.add("hide-site-header")
    return () => document.body.classList.remove("hide-site-header")
  }, [])

  // Add a body-level class while the dashboard is mounted so we can hide
  // the message ticker that is rendered by the root layout.
  useEffect(() => {
    document.body.classList.add("hide-message-ticker")
    return () => document.body.classList.remove("hide-message-ticker")
  }, [])

  // Prepare student data based on user role
  const getStudentData = () => {
    if (user?.role === 'parent') {
      // For parents, show their child's data
      return {
        name: user?.childName || "Your Child",
        gradeLevel: user?.childGrade || "Grade 5",
        subjects: user?.childSubjects || ["Math", "English", "Science"],
        recentPerformance: user?.childPerformance || "Progressing well overall"
      }
    }
    // For other roles, show generic message
    return {
      name: "Student",
      gradeLevel: "Grade Level",
      subjects: ["Various Subjects"],
      recentPerformance: "Ask about student performance"
    }
  }

  const studentData = getStudentData()

  return (
    <ProtectedRoute allowedRoles={ALL_ROLES}>
      <SchoolFeaturesProvider>
      <div className={`${displayFont.variable} flex h-[100dvh] flex-col overflow-hidden bg-gray-50`}>
        <DashboardHeader onToggleSidebar={toggleSidebar} onToggleMobileMenu={toggleMobileMenu} collapsed={collapsed} />

        <div className="flex min-h-0 flex-1">
          <DashboardMenu collapsed={collapsed} mobileOpen={mobileOpen} onClose={closeMobileMenu} onExpand={expandSidebar} />

          <div id="dashboard-scroll" className="relative min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-3 pb-16 md:p-6 md:pb-16">{mustRedirect ? null : <><PushPrompt /><RoleGate role={user?.role}><FeatureGate>{children}</FeatureGate></RoleGate></>}</div>
        </div>

        {/* Sends attendance marked offline, from any page */}
        <AttendanceSyncAgent />

        {/* Floating AI Chat - appears on all dashboard pages */}
        <FloatingAIChat
          userRole={user?.role || 'parent'}
          studentData={studentData}
        />
      </div>
      </SchoolFeaturesProvider>
    </ProtectedRoute>
  )
}
