"use client";

import dynamic from "next/dynamic";

const LazyAdminDashboardClient = dynamic(
  () => import("@/components/admin/AdminDashboardClient"),
  {
    ssr: false,
    loading: () => (
      <div className="py-12 text-center text-xs text-text-muted">
        Ачаалж байна…
      </div>
    ),
  }
);

export function AdminDashboardLoader() {
  return <LazyAdminDashboardClient />;
}
