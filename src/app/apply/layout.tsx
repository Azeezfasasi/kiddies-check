import type { Metadata } from "next";
import type { ReactNode } from "react";
import SchoolPageChrome from "@/components/admissions/SchoolPageChrome";

// The forms and progress pages belong to each school; search engines shouldn't list a family's page
export const metadata: Metadata = {
  title: "Apply for a place",
  robots: { index: false, follow: false },
};

export default function ApplyLayout({ children }: { children: ReactNode }) {
  return <SchoolPageChrome>{children}</SchoolPageChrome>;
}
