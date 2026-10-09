import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getRepositories } from "@/infrastructure/container";
import { bffContext, errorResponse, noStore, parseJsonBody } from "@/lib/server/bff";

const bodySchema = z.object({
  lines: z.array(z.object({ variantId: z.string().min(1).max(120), quantity: z.number().int().min(1).max(99) })).max(100),
});

/** POST /api/cart/validate — повторная проверка цен и остатков перед показом корзины и оформлением. */
export async function POST(request: NextRequest) {
  try {
    const { lines } = await parseJsonBody(request, bodySchema);
    const result = await getRepositories().cart.validate(lines, bffContext(request));
    return noStore(NextResponse.json(result));
  } catch (error) {
    return errorResponse(error);
  }
}
