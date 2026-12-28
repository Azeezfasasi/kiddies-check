import { redirect } from "next/navigation";

// Prospective Students is now Admissions
export default function ProspectiveStudentsMoved() {
  redirect("/dashboard/admissions");
}
