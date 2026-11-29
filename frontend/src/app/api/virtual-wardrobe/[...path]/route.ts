import type { NextRequest } from "next/server";
import { handleWardrobe } from "@/features/virtual-wardrobe/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handler(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return handleWardrobe(request, (await context.params).path);
}

export { handler as GET, handler as POST, handler as PATCH, handler as DELETE };
