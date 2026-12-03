import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/types";

const PUBLIC_PATHS = new Set<string>([
  "/login",
  "/api/v1/health",
  "/api/v1/auth/login",
]);

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATHS.has(pathname)) {
    return true;
  }
  if (
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname === "/icon.jpg" ||
    pathname.startsWith("/images/")
  ) {
    return true;
  }
  return false;
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const sessionToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionToken || sessionToken.length < 32) {
    if (pathname.startsWith("/api/")) {
      return new NextResponse(
        JSON.stringify({
          type: "https://lead-dashboard.internal/problems/unauthorized",
          title: "Unauthorized",
          status: 401,
          detail: "Authentication required.",
          code: "unauthorized",
        }),
        {
          status: 401,
          headers: {
            "Content-Type": "application/problem+json; charset=utf-8",
            "Cache-Control": "no-store",
          },
        },
      );
    }

    const loginUrl = new URL("/login", request.url);
    const nextPath = `${pathname}${search}`;
    if (nextPath && nextPath !== "/") {
      loginUrl.searchParams.set("next", nextPath);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
