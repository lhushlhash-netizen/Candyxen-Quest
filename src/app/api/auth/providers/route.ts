import { connection, NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/config";
import { isEmailConfigured } from "@/lib/notifications";

export async function GET() {
  await connection();
  return NextResponse.json(
    {
      supabaseLive: isSupabaseConfigured(),
      emailConfigured: isEmailConfigured(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
