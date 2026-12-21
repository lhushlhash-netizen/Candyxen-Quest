import { NextResponse } from "next/server";
import { verifyAdminRequestAsync } from "@/lib/adminAuth";
import {
  G2BULK_REWARD_MAP,
  getG2BulkAccount,
  isG2BulkConfigured,
} from "@/lib/g2bulk";

export async function GET(req: Request) {
  if (!(await verifyAdminRequestAsync(req))) {
    return new NextResponse(null, { status: 404 });
  }

  const supportedRewardKeys = Object.keys(G2BULK_REWARD_MAP);

  if (!isG2BulkConfigured()) {
    return NextResponse.json(
      {
        ok: true,
        configured: false,
        balanceUsd: 0,
        supportedRewardKeys,
      },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  }

  try {
    const acc = await getG2BulkAccount();
    return NextResponse.json(
      {
        ok: true,
        configured: true,
        balanceUsd: acc.balanceUsd,
        accountName: acc.firstName || acc.email || null,
        supportedRewardKeys,
      },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        configured: true,
        error: "Автомат олголтын үлдэгдэл уншиж чадсангүй.",
        supportedRewardKeys,
      },
      { status: 502, headers: { "Cache-Control": "no-store, private" } }
    );
  }
}
