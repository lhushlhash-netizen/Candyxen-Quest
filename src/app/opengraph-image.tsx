import { ImageResponse } from "next/og";

export const alt = "CandyXen Quest — Даалгавар биелүүлж шагнал ав";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 84px",
          background:
            "radial-gradient(circle at 80% 20%, rgba(229,193,123,0.18) 0%, #000000 55%)",
          backgroundColor: "#000000",
          color: "#f5f5f7",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "14px",
            fontSize: 28,
            fontWeight: 700,
            letterSpacing: "0.08em",
            color: "#e5c17b",
          }}
        >
          <div
            style={{
              width: 18,
              height: 18,
              borderRadius: 999,
              backgroundColor: "#e5c17b",
            }}
          />
          <span>CANDYXEN QUEST</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div
            style={{
              fontSize: 76,
              fontWeight: 800,
              lineHeight: 1.05,
              letterSpacing: "-0.03em",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <span>Даалгавар биелүүлж</span>
            <span style={{ color: "#e5c17b" }}>шагнал ав.</span>
          </div>
          <div style={{ fontSize: 28, color: "#a1a1aa", maxWidth: 880 }}>
            Бэлэн мөнгө (IBAN) · Roblox Robux · MLBB Diamond · PUBG UC
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: 22,
            color: "#71717a",
            borderTop: "1px solid rgba(255,255,255,0.12)",
            paddingTop: 24,
          }}
        >
          <span>quest.candyxen.com</span>
          <span>10 оноо = 1 MNT · Шуурхай олголт</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
