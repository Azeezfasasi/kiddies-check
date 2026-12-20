import { withAudit } from "@/app/server/lib/audit";
import { BLOG_TAG, revalidatesPublic } from "@/app/server/lib/siteContent";
import type { NextRequest } from "next/server";
import { connectDB } from '../../../utils/db';
import { createBlog, getAllBlogs } from '../../server/controllers/blogController';
import { requireAccess } from "@/app/server/lib/requireAccess";

async function postHandler(req: NextRequest) {
  const denied = await requireAccess(req, "blog");
  if (denied) return denied;
  await connectDB();
  return createBlog(req);
}

export async function GET() {
  await connectDB();
  return getAllBlogs();
}

export const POST = withAudit(revalidatesPublic(BLOG_TAG)(postHandler));
