import React, { Suspense } from "react";
import { cookies, headers } from "next/headers";
import { isAdminTotpEnabled, verifyAdminRequestAsync } from "@/lib/adminAuth";
import { AdminLoginGate } from "@/components/admin/AdminLoginGate";

async function AdminGateServer() {
  const cookieStore = await cookies();
  const headerStore = await headers();
  const reqHeaders = new Headers();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${encodeURIComponent(c.value)}`)
    .join("; ");
  if (cookieHeader) reqHeaders.set("cookie", cookieHeader);
  const ua = headerStore.get("user-agent");
  if (ua) reqHeaders.set("user-agent", ua);
  const vercelXff = headerStore.get("x-vercel-forwarded-for");
  if (vercelXff) reqHeaders.set("x-vercel-forwarded-for", vercelXff);
  const xff = headerStore.get("x-forwarded-for");
  if (xff) reqHeaders.set("x-forwarded-for", xff);
  const realIp = headerStore.get("x-real-ip");
  if (realIp) reqHeaders.set("x-real-ip", realIp);

  const syntheticReq = new Request("https://internal.local/admin", {
    headers: reqHeaders,
  });

  const isAdmin = await verifyAdminRequestAsync(syntheticReq);
  if (!isAdmin) {
    return <AdminLoginGate totpRequired={isAdminTotpEnabled()} />;
  }

  const { AdminDashboardLoader } = await import(
    "@/components/admin/AdminDashboardLoader"
  );
  return <AdminDashboardLoader />;
}

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-text-muted">
          Ачаалж байна…
        </div>
      }
    >
      <AdminGateServer />
    </Suspense>
  );
}
