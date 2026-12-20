import { withAudit } from "@/app/server/lib/audit";
import { type NextRequest, NextResponse } from 'next/server';
import {
  createClient,
  updateClient,
  deleteClient,
  reorderClients,
} from '@/app/server/controllers/clientController';
import { requireAccess } from "@/app/server/lib/requireAccess";
import { getCachedClients, revalidatesSiteContent } from "@/app/server/lib/siteContent";

// From the cache; edits below clear it
export async function GET() {
  try {
    return NextResponse.json({ success: true, clients: await getCachedClients() });
  } catch (error) {
    return NextResponse.json({ success: false, error: error.message });
  }
}

async function postHandler(request: NextRequest) {
  const denied = await requireAccess(request, "site-content");
  if (denied) return denied;
  try {
    const body = await request.json();
    const result = await createClient(body);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { success: false, error: 'Failed to create client' },
      { status: 400 }
    );
  }
}

async function putHandler(request: NextRequest) {
  const denied = await requireAccess(request, "site-content");
  if (denied) return denied;
  try {
    const body = await request.json();

    if (body.reorder && body.clientIds) {
      const result = await reorderClients(body.clientIds);
      return NextResponse.json(result);
    }

    if (!body.clientId) {
      return NextResponse.json(
        { success: false, error: 'Client ID is required' },
        { status: 400 }
      );
    }

    const result = await updateClient(body.clientId, body);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { success: false, error: 'Failed to update client' },
      { status: 400 }
    );
  }
}

async function deleteHandler(request: NextRequest) {
  const denied = await requireAccess(request, "site-content");
  if (denied) return denied;
  try {
    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get('id');

    if (!clientId) {
      return NextResponse.json(
        { success: false, error: 'Client ID is required' },
        { status: 400 }
      );
    }

    const result = await deleteClient(clientId);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { success: false, error: 'Failed to delete client' },
      { status: 400 }
    );
  }
}

export const POST = withAudit(revalidatesSiteContent(postHandler));
export const PUT = withAudit(revalidatesSiteContent(putHandler));
export const DELETE = withAudit(revalidatesSiteContent(deleteHandler));
