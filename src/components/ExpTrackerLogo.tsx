import React from 'react';

interface ExpTrackerLogoProps {
  className?: string;
}

/**
 * Minimalist Ledger Card "E" emblem on a transparent background.
 * Features a dark teal vertical ledger card outline paired with horizontal
 * transaction bars forming a bold emerald & deep-teal "E".
 */
export const ExpTrackerLogo: React.FC<ExpTrackerLogoProps> = ({ className = 'w-8 h-8' }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="expBarTop" x1="19" y1="18" x2="45" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0F524C" />
          <stop offset="100%" stopColor="#0D9488" />
        </linearGradient>
        <linearGradient id="expBarMid" x1="19" y1="30" x2="45" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#059669" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
        <linearGradient id="expBarBot" x1="19" y1="42" x2="45" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0F766E" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
      </defs>

      {/* Vertical rectangular ledger card outline (transparent interior) */}
      <rect
        x="10.5"
        y="5.5"
        width="43"
        height="53"
        rx="8"
        stroke="#0F524C"
        strokeWidth="4.25"
      />

      {/* Top ledger summary line bars */}
      <rect x="19" y="12" width="15" height="2.6" rx="1.3" fill="#0F524C" fillOpacity="0.45" />
      <rect x="37" y="12" width="8" height="2.6" rx="1.3" fill="#10B981" fillOpacity="0.85" />

      {/* Bold "E" vertical ledger spine */}
      <rect x="19" y="18.5" width="6.5" height="29.5" rx="3.25" fill="#0F524C" />

      {/* Top, middle, bottom transaction line bars merged into "E" */}
      <rect x="19" y="18.5" width="26" height="6" rx="3" fill="url(#expBarTop)" />
      <rect x="19" y="30.25" width="20" height="6" rx="3" fill="url(#expBarMid)" />
      <circle cx="42.5" cy="33.25" r="3" fill="#10B981" />
      <rect x="19" y="42" width="26" height="6" rx="3" fill="url(#expBarBot)" />

      {/* Subtle bottom ledger footer rule */}
      <rect x="19" y="51.5" width="26" height="2.2" rx="1.1" fill="#0F524C" fillOpacity="0.28" />
    </svg>
  );
};
