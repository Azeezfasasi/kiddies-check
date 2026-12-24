import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { canAccessSchool } from "@/app/server/lib/schoolAccess";
import { hasAllSchoolAccess } from "@/utils/roles";

/**
 * Who may see the school setup checklist, from the signed-in session only:
 *  - admins and platform roles that reach every school: any school;
 *  - school leaders and learning specialists: their own school;
 *  - nobody else (teachers, parents, bursars...).
 * Changes (Mark as reviewed, hiding the card, quick fixes) are for admins, school leaders and
 * learning specialists; other platform roles see the checklist without the buttons.
 */
const SCHOOL_ROLES = ["school-leader", "learning-specialist"];
const EDIT_ROLES = ["admin", ...SCHOOL_ROLES];

type SetupUser = { _id?: unknown; role?: string; schoolId?: { toString(): string } | null; managedSchools?: { toString(): string }[] | null } | null | undefined;

export type SetupAccess = { ok: boolean; canEdit: boolean; status: number; message: string };
const deny = (status: number, message: string): SetupAccess => ({ ok: false, canEdit: false, status, message });
const allow = (canEdit: boolean): SetupAccess => ({ ok: true, canEdit, status: 200, message: "" });

export async function setupAccess(user: SetupUser, schoolId: unknown): Promise<SetupAccess> {
  if (!user) return deny(401, "Sign in first");
  if (typeof schoolId !== "string" || !mongoose.isValidObjectId(schoolId)) return deny(400, "Choose a school first");
  if (hasAllSchoolAccess(user.role)) return allow(EDIT_ROLES.includes(user.role || ""));
  if (!SCHOOL_ROLES.includes(user.role || "")) return deny(403, "Only school leaders can see the setup checklist");
  if (!(await canAccessSchool(user, schoolId, "view"))) return deny(403, "You can only see the setup checklist of your own school");
  return allow(true);
}

/** The platform list of every school: admins and platform roles that reach every school. */
export const canSeeAllSchools = (user: SetupUser) => !!user && hasAllSchoolAccess(user.role);

export const setupFail = (status: number, message: string) => NextResponse.json({ success: false, message }, { status });
export const setupError = (error: unknown) => {
  console.error("[School setup error]", error);
  return NextResponse.json({ success: false, message: "The setup checklist couldn't be loaded. Please try again." }, { status: 500 });
};
