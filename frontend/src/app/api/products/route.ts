import { NextResponse, type NextRequest } from "next/server";
import { getRepositories } from "@/infrastructure/container";
import { bffContext, errorResponse, noStore } from "@/lib/server/bff";

/** GET /api/products?ids=p01,p02 — актуальные данные товаров (избранное). */
export async function GET(request: NextRequest) {
  try {
    const ids = (request.nextUrl.searchParams.get("ids") ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter((id) => /^[\w-]{1,120}$/.test(id))
      .slice(0, 96);
    const products = ids.length > 0 ? await getRepositories().products.getByIds(ids, bffContext(request)) : [];
    return noStore(NextResponse.json(products));
  } catch (error) {
    return errorResponse(error);
  }
}
