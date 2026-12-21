import React from 'react';

interface SynapseLogoProps {
  className?: string;
}

export const SynapseLogo: React.FC<SynapseLogoProps> = ({ className = '' }) => {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      {/* Luminous Sapphire Glass Emblem Container */}
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-sky-400/35 bg-gradient-to-b from-sky-400/20 to-blue-600/10 shadow-[0_0_16px_rgba(56,189,248,0.22),inset_0_1px_0_rgba(255,255,255,0.2)]">
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M12 2.25L20.5 7.15V16.85L12 21.75L3.5 16.85V7.15L12 2.25Z"
            stroke="#7DD3FC"
            strokeWidth="1.5"
          />
          <path
            d="M6.5 9.25H10.1L12 12L13.9 9.25H17.5"
            stroke="#F8FAFC"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M6.5 14.75H10.1L12 12L13.9 14.75H17.5"
            stroke="#60A5FA"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="1.45" fill="#38BDF8" />
        </svg>
      </span>

      {/* Clean Architectural Engineering Wordmark */}
      <span className="font-display text-[14px] font-semibold tracking-[0.14em] text-slate-100 whitespace-nowrap">
        SYNAPSE
      </span>
    </div>
  );
};
