import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/config/public-env";
import { DataSourceError } from "@/domain/errors";
import type { CheckoutDraft } from "@/domain/models/checkout";
import { checkoutDraftSchema } from "@/features/checkout/schema";
import { getRepositories } from "@/infrastructure/container";
import { ORDER_COOKIE, bffContext, checkRateLimit, errorResponse, noStore, parseJsonBody } from "@/lib/server/bff";

/**
 * POST /api/orders — оформление заказа (SubmitOrder).
 * Требует заголовок Idempotency-Key. Номер заказа сохраняется в httpOnly cookie,
 * чтобы страницу подтверждения мог открыть только оформивший заказ браузер.
 * Персональные данные не логируются и не сохраняются на стороне frontend.
 */
export async function POST(request: NextRequest) {
  try {
    checkRateLimit(request, "orders", 10, 60_000);
    const idempotencyKey = request.headers.get("idempotency-key") ?? "";
    if (!/^[\w-]{8,100}$/.test(idempotencyKey)) {
      throw new DataSourceError("validation", "Idempotency-Key header is required", { status: 400, code: "idempotency_key_required" });
    }
    const draft = (await parseJsonBody(request, checkoutDraftSchema)) as CheckoutDraft;
    const order = await getRepositories().orders.submit({ draft, idempotencyKey }, bffContext(request));
    const response = noStore(NextResponse.json(order, { status: 201 }));
    response.cookies.set(ORDER_COOKIE, order.id, {
      httpOnly: true,
      sameSite: "lax",
      secure:
        process.env.NODE_ENV === "production" &&
        (request.nextUrl.protocol === "https:" || publicEnv.siteUrl.startsWith("https:")),
      path: "/",
      maxAge: 2 * 60 * 60,
    });
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
