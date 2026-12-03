import { Suspense, type ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AppShell } from "@/components/shell/app-shell";
import { getSessionUser } from "@/lib/auth/session";

async function AuthenticatedAppShell({ children }: { children: ReactNode }) {
  await connection();
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  const cookieStore = await cookies();
  const initialSidebarCollapsed =
    cookieStore.get("ld_sidebar_collapsed")?.value === "1";

  return (
    <AppShell initialUser={user} initialSidebarCollapsed={initialSidebarCollapsed}>
      {children}
    </AppShell>
  );
}

function AppShellFallback() {
  return (
    <div className="flex min-h-screen w-full bg-[var(--background)] text-[var(--foreground)]">
      <div className="hidden w-60 shrink-0 border-r border-[var(--border)] bg-[var(--surface)] lg:block" />
      <div className="flex flex-1 flex-col">
        <div className="h-14 border-b border-[var(--border)] bg-[var(--surface)]" />
        <div className="p-6 text-sm text-[var(--text-secondary)]">
          Loading workspace…
        </div>
      </div>
    </div>
  );
}

export default function AppGroupLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<AppShellFallback />}>
      <AuthenticatedAppShell>{children}</AuthenticatedAppShell>
    </Suspense>
  );
}
