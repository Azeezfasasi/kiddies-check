import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticate, isUserManager } from "@/app/server/middleware/auth";
import { connectDB } from "@/utils/db";
import User from "@/app/server/models/User";
import SchoolMember from "@/app/server/models/SchoolMember";

/**
 * GET /api/users/role-counts[?schoolId=]
 * How many accounts have each role, for the dashboard's "People by role" card. Counts the same
 * people as GET /api/users (not deleted; with schoolId, linked to the school or an active member
 * of it), but in one aggregation instead of sending every user record.
 * Same access as /api/users: admins and user managers.
 */
export async function GET(req: NextRequest) {
  return authenticate(req, async () =>
    isUserManager(req, async () => {
      try {
        const schoolId = req.nextUrl.searchParams.get("schoolId");
        if (schoolId && !mongoose.isValidObjectId(schoolId)) {
          return NextResponse.json({ success: false, message: "Invalid school id" }, { status: 400 });
        }
        await connectDB();

        const match: Record<string, unknown> = { accountStatus: { $ne: "deleted" } };
        if (schoolId) {
          const memberIds = await SchoolMember.find({ school: schoolId, status: "active" }).distinct("user");
          match.$or = [{ schoolId: new mongoose.Types.ObjectId(schoolId) }, { _id: { $in: memberIds } }];
        }
        const groups = await User.aggregate<{ _id: string | null; count: number }>([
          { $match: match },
          { $group: { _id: "$role", count: { $sum: 1 } } },
        ]);

        // An account without a role counts as "user", as the chart always showed it
        const byRole = new Map<string, number>();
        for (const g of groups) byRole.set(g._id || "user", (byRole.get(g._id || "user") || 0) + g.count);
        const counts = [...byRole].map(([role, count]) => ({ role, count }));
        const total = counts.reduce((sum, c) => sum + c.count, 0);
        return NextResponse.json({ success: true, total, counts });
      } catch (error) {
        console.error("Role counts error:", error);
        return NextResponse.json({ success: false, message: "Failed to count users" }, { status: 500 });
      }
    })
  );
}
