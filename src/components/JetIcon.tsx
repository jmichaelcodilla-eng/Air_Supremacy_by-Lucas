import React from 'react';
import { FighterSpec } from '../game/types';

export const TitleLockupSvg: React.FC = () => (
  <svg
    viewBox="0 0 460 110"
    className="w-full max-w-[440px] h-auto select-none"
    role="img"
    aria-label="Air Supremacy by Lucas"
  >
    <defs>
      <linearGradient id="wingGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#F59E0B" />
        <stop offset="100%" stopColor="#FBBF24" />
      </linearGradient>
    </defs>
    {/* Tactical Wing Chevron */}
    <path d="M4 18 L34 18 L24 26 L4 26 Z" fill="url(#wingGrad)" />
    <path d="M40 18 L112 18 L108 21 L40 21 Z" fill="currentColor" opacity="0.35" />
    <text
      x="4"
      y="64"
      fill="currentColor"
      fontFamily="'Barlow Condensed', sans-serif"
      fontWeight="800"
      fontSize="52"
      letterSpacing="1.5"
    >
      AIR SUPREMACY
    </text>
    <text
      x="6"
      y="94"
      fill="#F59E0B"
      fontFamily="'Barlow Condensed', sans-serif"
      fontWeight="700"
      fontSize="24"
      letterSpacing="3"
    >
      BY LUCAS
    </text>
    <text
      x="132"
      y="93"
      fill="currentColor"
      opacity="0.65"
      fontFamily="'Plus Jakarta Sans', sans-serif"
      fontWeight="600"
      fontSize="12"
      letterSpacing="1.5"
    >
      JMC DESIGNS ARCADE EDITION
    </text>
  </svg>
);

export const JetIcon: React.FC<{ fighter: FighterSpec; className?: string }> = ({
  fighter,
  className = 'w-10 h-10',
}) => {
  const pathData = (() => {
    switch (fighter.silhouette) {
      case 'delta':
        return 'M24 4 L40 30 L30 33 L29 40 L19 40 L18 33 L8 30 Z';
      case 'heavy':
        return 'M24 5 L31 15 L44 24 L42 33 L30 34 L29 41 L19 41 L18 34 L6 33 L4 24 L17 15 Z';
      case 'stealth':
        return 'M24 3 L43 29 L33 38 L24 33 L15 38 L5 29 Z';
      case 'forward':
        return 'M24 4 L31 18 L43 13 L40 29 L30 38 L18 38 L8 29 L5 13 L17 18 Z';
      case 'harrier':
        return 'M24 4 L40 25 L37 36 L29 40 L19 40 L11 36 L8 25 Z';
      case 'archon':
        return 'M24 3 L35 20 L44 34 L31 31 L28 42 L20 42 L17 31 L4 34 L13 20 Z';
    }
  })();

  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path d={pathData} fill={fighter.primaryColor} />
      <path d="M24 6 L29 24 L24 36 L19 24 Z" fill={fighter.secondaryColor} />
      <circle cx="24" cy="18" r="3" fill={fighter.cockpitColor} />
    </svg>
  );
};
