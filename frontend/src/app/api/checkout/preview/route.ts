import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getRepositories } from "@/infrastructure/container";
import { bffContext, errorResponse, noStore, parseJsonBody } from "@/lib/server/bff";

const bodySchema = z.object({
  lines: z.array(z.object({ variantId: z.string().min(1).max(120), quantity: z.number().int().min(1).max(99) })).max(100),
  shippingMethodId: z.string().max(60).nullable(),
  region: z.string().max(60).nullable(),
});

/** POST /api/checkout/preview — итог заказа с учётом выбранного способа доставки. */
export async function POST(request: NextRequest) {
  try {
    const body = await parseJsonBody(request, bodySchema);
    const preview = await getRepositories().checkout.preview(body, bffContext(request));
    return noStore(NextResponse.json(preview));
  } catch (error) {
    return errorResponse(error);
  }
}
