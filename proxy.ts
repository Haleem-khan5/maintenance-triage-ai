import { NextResponse, type NextRequest } from "next/server";
import { checkAuth } from "./src/web/auth";

export function proxy(request: NextRequest) {
  const result = checkAuth(request.headers.get("authorization"));
  if (result === "unconfigured") return new NextResponse("Set APP_PASSWORD on this deployment.", { status: 503 });
  if (result === "denied") {
    return new NextResponse("Sign in required.", {
      status: 401,
      headers: { "www-authenticate": 'Basic realm="Maintenance queue"' },
    });
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|favicon.ico).*)"] };
