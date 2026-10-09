import { NextResponse, type NextRequest } from "next/server";
import { getRepositories } from "@/infrastructure/container";
import { bffContext, errorResponse } from "@/lib/server/bff";

/** GET /api/search/suggestions?q=… — подсказки поиска в шапке. */
export async function GET(request: NextRequest) {
  try {
    const q = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
    const result = await getRepositories().products.searchSuggestions(q, bffContext(request));
    const response = NextResponse.json(result);
    response.headers.set("Cache-Control", "private, max-age=30");
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
