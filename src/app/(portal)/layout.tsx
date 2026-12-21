import React from "react";

export default function PortalLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <main id="main-content" className="relative z-10 flex-1 w-full">
      {children}
    </main>
  );
}
