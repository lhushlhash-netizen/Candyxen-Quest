import React, { useId } from "react";

/**
 * Faithful vector mark of the official CANDYXEN candy-gamepad logo.
 * Adapts candy wrapper wings cleanly to Light (#261e1b) & Dark (#ede7e1) modes.
 */
export function CandyxenMark({
  className = "h-8 w-auto",
}: {
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const wingMaskId = `cx-wings-${uid}`;
  const padMaskId = `cx-pad-${uid}`;

  return (
    <svg
      viewBox="0 0 120 72"
      fill="none"
      aria-hidden="true"
      className={`text-[#261e1b] dark:text-[#ede7e1] ${className}`}
    >
      <defs>
        <mask id={wingMaskId}>
          <rect width="120" height="72" fill="white" />
          {/* Transparent pinch crease lines matching original candy wrapper */}
          <path
            d="M21 29 L31 34 M21 43 L31 38 M99 29 L89 34 M99 43 L89 38"
            stroke="black"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        </mask>
        <mask id={padMaskId}>
          <rect width="120" height="72" fill="white" />
          {/* Left D-pad + cutout */}
          <path
            d="M50.5 31.2 V38.8 M46.7 35 H54.3"
            stroke="black"
            strokeWidth="2.7"
            strokeLinecap="round"
          />
          {/* Right two action buttons */}
          <circle cx="70.2" cy="33" r="2.2" fill="black" />
          <circle cx="65.6" cy="38.2" r="2.2" fill="black" />
        </mask>
      </defs>

      {/* Left & Right Candy Wrapper Wings */}
      <g mask={`url(#${wingMaskId})`} fill="currentColor">
        <path d="M36 25 C28 19 20 13 13.5 14 C8.5 14.8 8 23.5 11.5 31 C13 34.5 13 37.5 11.5 41 C8 48.5 8.5 57.2 13.5 58 C20 59 28 53 36 47 Z" />
        <path d="M84 25 C92 19 100 13 106.5 14 C111.5 14.8 112 23.5 108.5 31 C107 34.5 107 37.5 108.5 41 C112 48.5 111.5 57.2 106.5 58 C100 59 92 53 84 47 Z" />
      </g>

      {/* Center Coral-Red Candy Disc */}
      <circle cx="60" cy="36" r="26.5" fill="#d84a32" />

      {/* Center White Gamepad Silhouette */}
      <path
        mask={`url(#${padMaskId})`}
        fill="#ffffff"
        d="M48.5 23.5 H71.5 C77.5 23.5 81 28.5 80.5 36.2 C80 43 78.2 48.8 73.5 48.8 C70.5 48.8 68.5 45.2 66.2 43.8 C63.8 42.4 56.2 42.4 53.8 43.8 C51.5 45.2 49.5 48.8 46.5 48.8 C41.8 48.8 40 43 39.5 36.2 C39 28.5 42.5 23.5 48.5 23.5 Z"
      />
    </svg>
  );
}
