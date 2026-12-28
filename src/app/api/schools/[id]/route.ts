import { withAudit } from "@/app/server/lib/audit";
import { authenticate } from "@/app/server/middleware/auth";
import { connectDB } from "@/utils/db";
import { Types } from "mongoose";
import School from "@/app/server/models/School";
import User from "@/app/server/models/User";
import { storedImageUrl } from "@/app/server/lib/imageStorage";
import { readSchoolDetails, SchoolInputError } from "@/utils/schoolDetails";
import { type NextRequest, NextResponse } from "next/server";
import { can } from "@/utils/roles";
import { deactivateMembershipsForDeletedSchool, removeMembershipsForPermanentlyDeletedSchool } from "@/app/server/lib/schoolMembers";

// GET /api/schools/:id - Get a single school
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return authenticate(req, async (user) => {
    try {
      await connectDB();

      const { id } = await params;

      if (!Types.ObjectId.isValid(id)) {
        return NextResponse.json({ success: false, error: "Invalid school ID" }, { status: 400 });
      }

      const school = await School.findById(id)
        .select(
          "name email phone location model schoolType logo website description numberOfStudents numberOfTeachers approvalStatus isActive createdAt principal"
        )
        .populate({ path: "principal", select: "schoolLogo firstName lastName" })
        .lean();

      if (!school) {
        return NextResponse.json({ success: false, error: "School not found" }, { status: 404 });
      }

      return NextResponse.json({ success: true, school }, { status: 200 });
    } catch (error) {
      console.error("School fetch error:", error);
      return NextResponse.json({ success: false, error: error.message || "Failed to fetch school" }, { status: 500 });
    }
  });
}

// PUT /api/schools/:id - Update a school
async function putHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return authenticate(req, async (user) => {
    try {
      await connectDB();

      // Verify admin access
      if (user.role !== "admin" && !can(user.role, "schools", "edit")) {
        return NextResponse.json(
          { error: "Only admins can update schools" },
          { status: 403 }
        );
      }

      const { id } = await params;

      if (!Types.ObjectId.isValid(id)) {
        return NextResponse.json(
          { error: "Invalid school ID" },
          { status: 400 }
        );
      }

      const school = await School.findById(id);
      if (!school) {
        return NextResponse.json(
          { error: "School not found" },
          { status: 404 }
        );
      }

      const body = await req.json().catch(() => ({}));
      let fields;
      try {
        fields = readSchoolDetails(body, { creating: false, currentLogo: school.logo || "" });
      } catch (error) {
        if (error instanceof SchoolInputError) return NextResponse.json({ success: false, error: error.message }, { status: 400 });
        throw error;
      }

      // Check if email is being changed and if new email exists
      if (fields.email && fields.email !== school.email.toLowerCase()) {
        const existingSchool = await School.findOne({ email: fields.email, _id: { $ne: id } });
        if (existingSchool) {
          return NextResponse.json(
            { error: "Email already in use by another school" },
            { status: 400 }
          );
        }
      }

      // A new logo goes to Cloudinary; only its URL is saved. "" removes it.
      if (fields.logo) fields.logo = await storedImageUrl(fields.logo, "kiddies-check/school-logos");
      Object.assign(school, fields);
      school.updatedAt = new Date();
      await school.save();

      // The school leader's profile keeps a copy of the logo (some pages read it): keep them the same
      if (fields.logo !== undefined && school.principal) {
        await User.updateOne({ _id: school.principal }, { $set: { schoolLogo: fields.logo } });
      }

      return NextResponse.json(
        {
          success: true,
          message: "School updated successfully",
          school,
        },
        { status: 200 }
      );
    } catch (error) {
      console.error("School update error:", error);
      return NextResponse.json(
        {
          success: false,
          error: error.message || "Failed to update school",
        },
        { status: 500 }
      );
    }
  });
}

// DELETE /api/schools/:id - Delete a school
async function deleteHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return authenticate(req, async (user) => {
    try {
      await connectDB();

      // Verify admin access
      if (user.role !== "admin" && !can(user.role, "schools", "edit")) {
        return NextResponse.json(
          { error: "Only admins can delete schools" },
          { status: 403 }
        );
      }

      const { id } = await params;

      if (!Types.ObjectId.isValid(id)) {
        return NextResponse.json(
          { error: "Invalid school ID" },
          { status: 400 }
        );
      }

      const school = await School.findById(id);
      if (!school) {
        return NextResponse.json(
          { error: "School not found" },
          { status: 404 }
        );
      }

      const hardDelete = req.nextUrl.searchParams.get("hard") === "true";
      if (hardDelete) {
        await School.findByIdAndDelete(id);
        await removeMembershipsForPermanentlyDeletedSchool(id);
        return NextResponse.json(
          {
            success: true,
            message: "School permanently deleted",
          },
          { status: 200 }
        );
      }

      school.isActive = false;
      school.updatedAt = new Date();
      await school.save();

      // Members of a deleted school stop counting as members (restored with the school)
      await deactivateMembershipsForDeletedSchool(id);

      return NextResponse.json(
        {
          success: true,
          message: "School soft deleted successfully",
          school,
        },
        { status: 200 }
      );
    } catch (error) {
      console.error("School deletion error:", error);
      return NextResponse.json(
        {
          success: false,
          error: error.message || "Failed to delete school",
        },
        { status: 500 }
      );
    }
  });
}

export const PUT = withAudit(putHandler);
export const DELETE = withAudit(deleteHandler);
