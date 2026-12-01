'use client';

import React, { useState } from 'react';
import { Compass } from 'lucide-react';

export interface IslandNode {
  iso: string;
  name: string;
  flag: string;
  x: number;
  y: number;
  r: number;
  activeUsers?: string;
  showLabel?: boolean;
  label?: string;
  labelDx?: number;
  labelDy?: number;
  labelAnchor?: 'start' | 'middle' | 'end';
}

export const ISLAND_MAP_POINTS: IslandNode[] = [
  // Greater Antilles & Lucayan
  { iso: 'BHS', name: 'Bahamas (Nassau / Freeport)', label: 'Bahamas', flag: '🇧🇸', x: 290, y: 170, r: 5.5, activeUsers: '410k', showLabel: true, labelDy: -13 },
  { iso: 'CUB', name: 'Cuba (Havana / Santiago)', label: 'Cuba', flag: '🇨🇺', x: 255, y: 235, r: 8, activeUsers: '11.2M', showLabel: true, labelDx: -14, labelDy: 4, labelAnchor: 'end' },
  { iso: 'CYM', name: 'Cayman Islands (George Town)', flag: '🇰🇾', x: 215, y: 280, r: 4, activeUsers: '72k' },
  { iso: 'JAM', name: 'Jamaica (Kingston / Montego Bay)', label: 'Jamaica', flag: '🇯🇲', x: 305, y: 310, r: 7.5, activeUsers: '2.9M', showLabel: true, labelDy: 19 },
  { iso: 'HTI', name: 'Haiti (Port-au-Prince / Cap-Haïtien)', label: 'Haiti', flag: '🇭🇹', x: 392, y: 278, r: 7, activeUsers: '11.4M', showLabel: true, labelDx: -10, labelDy: -12, labelAnchor: 'end' },
  { iso: 'DOM', name: 'Dominican Republic (Santo Domingo)', label: 'Dominican Rep.', flag: '🇩🇴', x: 458, y: 282, r: 8, activeUsers: '10.8M', showLabel: true, labelDx: 10, labelDy: -12, labelAnchor: 'start' },
  { iso: 'TCA', name: 'Turks & Caicos (Providenciales)', flag: '🇹🇨', x: 432, y: 215, r: 4.5, activeUsers: '45k' },
  { iso: 'PRI', name: 'Puerto Rico (San Juan / Ponce)', label: 'Puerto Rico', flag: '🇵🇷', x: 545, y: 295, r: 7, activeUsers: '3.2M', showLabel: true, labelDx: -4, labelDy: 19 },

  // Leeward Islands
  { iso: 'VIR', name: 'US Virgin Islands (St. Thomas / St. Croix)', flag: '🇻🇮', x: 590, y: 292, r: 4, activeUsers: '105k' },
  { iso: 'VGB', name: 'British Virgin Islands (Tortola)', flag: '🇻🇬', x: 608, y: 288, r: 4, activeUsers: '31k' },
  { iso: 'AIA', name: 'Anguilla (The Valley)', flag: '🇦🇮', x: 632, y: 285, r: 3.5, activeUsers: '16k' },
  { iso: 'SXM', name: 'Sint Maarten / Saint-Martin', flag: '🇸🇽', x: 640, y: 296, r: 4, activeUsers: '78k' },
  { iso: 'KNA', name: 'Saint Kitts & Nevis (Basseterre)', flag: '🇰🇳', x: 636, y: 318, r: 4, activeUsers: '53k' },
  { iso: 'ATG', name: 'Antigua & Barbuda (St. John\'s)', flag: '🇦🇬', x: 666, y: 315, r: 4.5, activeUsers: '98k' },
  { iso: 'MSR', name: 'Montserrat (Brades)', flag: '🇲🇸', x: 646, y: 336, r: 3.5, activeUsers: '5k' },
  { iso: 'GLP', name: 'Guadeloupe (Pointe-à-Pitre)', label: 'Guadeloupe', flag: '🇬🇵', x: 672, y: 350, r: 5.5, activeUsers: '395k', showLabel: true, labelDx: 12, labelDy: 4, labelAnchor: 'start' },
  { iso: 'DMA', name: 'Dominica (Roseau)', flag: '🇩🇲', x: 668, y: 376, r: 4.5, activeUsers: '72k' },

  // Windward Islands & Southern Caribbean
  { iso: 'MTQ', name: 'Martinique (Fort-de-France)', label: 'Martinique', flag: '🇲🇶', x: 674, y: 400, r: 5.5, activeUsers: '375k', showLabel: true, labelDx: -12, labelDy: 4, labelAnchor: 'end' },
  { iso: 'LCA', name: 'Saint Lucia (Castries)', flag: '🇱🇨', x: 670, y: 425, r: 5, activeUsers: '180k' },
  { iso: 'BRB', name: 'Barbados (Bridgetown)', label: 'Barbados', flag: '🇧🇧', x: 724, y: 432, r: 5.5, activeUsers: '281k', showLabel: true, labelDx: 12, labelDy: 4, labelAnchor: 'start' },
  { iso: 'VCT', name: 'St. Vincent & Grenadines (Kingstown)', flag: '🇻🇨', x: 658, y: 448, r: 4.5, activeUsers: '110k' },
  { iso: 'GRD', name: 'Grenada (St. George\'s)', flag: '🇬🇩', x: 652, y: 472, r: 4.5, activeUsers: '125k' },
  { iso: 'TTO', name: 'Trinidad & Tobago (Port of Spain)', label: 'Trinidad & Tobago', flag: '🇹🇹', x: 672, y: 500, r: 7.5, activeUsers: '1.5M', showLabel: true, labelDx: -12, labelDy: 16, labelAnchor: 'end' },

  // ABC Islands & Rimland
  { iso: 'ABW', name: 'Aruba (Oranjestad)', flag: '🇦🇼', x: 435, y: 428, r: 4.5, activeUsers: '107k' },
  { iso: 'CUW', name: 'Curaçao (Willemstad)', label: 'Curaçao', flag: '🇨🇼', x: 472, y: 436, r: 5, activeUsers: '155k', showLabel: true, labelDy: 18 },
  { iso: 'BES', name: 'Bonaire (Kralendijk)', flag: '🇧🇶', x: 500, y: 436, r: 4, activeUsers: '22k' },
  { iso: 'BLZ', name: 'Belize (Belize City)', label: 'Belize', flag: '🇧🇿', x: 118, y: 282, r: 5.5, activeUsers: '412k', showLabel: true, labelDy: 18 },
  { iso: 'PAN', name: 'Panama (Colón / Panama City)', label: 'Panama', flag: '🇵🇦', x: 245, y: 468, r: 5.5, activeUsers: '4.4M', showLabel: true, labelDx: -10, labelDy: 16, labelAnchor: 'end' },
  { iso: 'COL', name: 'Colombia (Cartagena / Barranquilla)', label: 'Colombia', flag: '🇨🇴', x: 325, y: 452, r: 6, activeUsers: '5.8M', showLabel: true, labelDx: 10, labelDy: 16, labelAnchor: 'start' },
  { iso: 'GUY', name: 'Guyana (Georgetown)', label: 'Guyana', flag: '🇬🇾', x: 775, y: 514, r: 6, activeUsers: '808k', showLabel: true, labelDx: -10, labelDy: 17, labelAnchor: 'end' },
  { iso: 'SUR', name: 'Suriname (Paramaribo)', label: 'Suriname', flag: '🇸🇷', x: 830, y: 520, r: 5.5, activeUsers: '618k', showLabel: true, labelDy: -14 },
  { iso: 'GUF', name: 'French Guiana (Cayenne)', label: 'Fr. Guiana', flag: '🇬🇫', x: 882, y: 525, r: 5.5, activeUsers: '300k', showLabel: true, labelDx: 6, labelDy: 17, labelAnchor: 'start' },
];

export const DIASPORA_POINTS = [
  { id: 'tor', name: 'Toronto', flag: '🇨🇦', x: 175, y: 58 },
  { id: 'mia', name: 'Miami', flag: '🇺🇸', x: 270, y: 108 },
  { id: 'nyc', name: 'New York', flag: '🇺🇸', x: 390, y: 52 },
  { id: 'lon', name: 'London', flag: '🇬🇧', x: 695, y: 52 },
  { id: 'par', name: 'Paris', flag: '🇫🇷', x: 805, y: 86 },
  { id: 'mad', name: 'Madrid', flag: '🇪🇸', x: 855, y: 146 },
];

interface CaribbeanMapCanvasProps {
  highlightIso?: string;
  onSelectIsland?: (iso: string) => void;
}

export function CaribbeanMapCanvas({ highlightIso, onSelectIsland }: CaribbeanMapCanvasProps) {
  const [hoveredIsland, setHoveredIsland] = useState<IslandNode | null>(null);
  const activeIsland =
    hoveredIsland ||
    (highlightIso ? ISLAND_MAP_POINTS.find((i) => i.iso === highlightIso) || null : null);

  return (
    <div className="relative w-full h-[290px] xl:h-[340px] rounded-3xl bg-[#051F38]/55 backdrop-blur-xl border border-white/20 shadow-[0_24px_60px_-20px_rgba(4,16,32,0.55)] overflow-hidden select-none">
      {/* Subtle top map bar — completely clear of map nodes */}
      <div className="relative z-10 flex items-center justify-between px-4 sm:px-5 pt-3.5 pb-1 pointer-events-none">
        <div className="inline-flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase text-[#7FF6E4]">
          <Compass className="w-3.5 h-3.5 text-[#FFC857]" />
          <span>Caribbean &amp; Diaspora Network</span>
        </div>

        <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-[#FFFDF9]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#00E5C9] motion-safe:animate-pulse" />
          <span>32 Islands &amp; Hubs</span>
        </div>
      </div>

      {/* Interactive SVG Map — balanced viewBox with generous padding so zero labels clip */}
      <svg
        viewBox="0 0 1000 565"
        className="w-full h-[calc(100%-38px)]"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Interactive map of Caribbean islands and global diaspora hubs"
      >
        <defs>
          <linearGradient id="arcGradCaribbean" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#00E5C9" stopOpacity="0.65" />
            <stop offset="50%" stopColor="#FFC857" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#FF7A59" stopOpacity="0.65" />
          </linearGradient>

          <filter id="hubGlow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Subtle latitude / longitude grid accents */}
        <g stroke="rgba(255,255,255,0.06)" strokeWidth="1" strokeDasharray="3 6">
          <line x1="60" y1="180" x2="940" y2="180" />
          <line x1="60" y1="330" x2="940" y2="330" />
          <line x1="60" y1="470" x2="940" y2="470" />
          <line x1="300" y1="35" x2="300" y2="545" />
          <line x1="560" y1="35" x2="560" y2="545" />
          <line x1="800" y1="35" x2="800" y2="545" />
        </g>

        {/* Diaspora Curved Flight Paths */}
        <g opacity="0.72">
          {DIASPORA_POINTS.map((diaspora) =>
            [
              ISLAND_MAP_POINTS.find((i) => i.iso === 'JAM'),
              ISLAND_MAP_POINTS.find((i) => i.iso === 'DOM'),
              ISLAND_MAP_POINTS.find((i) => i.iso === 'TTO'),
              ISLAND_MAP_POINTS.find((i) => i.iso === 'BRB'),
              ISLAND_MAP_POINTS.find((i) => i.iso === 'HTI'),
              ISLAND_MAP_POINTS.find((i) => i.iso === 'BHS'),
            ]
              .filter(Boolean)
              .map((island, idx) => {
                if (!island) return null;
                const midX = (island.x + diaspora.x) / 2 + (idx % 2 === 0 ? -30 : 30);
                const midY = (island.y + diaspora.y) / 2 - 48;
                const isHighlight = highlightIso && island.iso === highlightIso;

                return (
                  <path
                    key={`arc-${diaspora.id}-${island.iso}`}
                    d={`M ${island.x} ${island.y} Q ${midX} ${midY} ${diaspora.x} ${diaspora.y}`}
                    fill="none"
                    stroke={isHighlight ? '#FFC857' : 'url(#arcGradCaribbean)'}
                    strokeWidth={isHighlight ? 2 : 0.9}
                    strokeDasharray={isHighlight ? 'none' : '4 5'}
                    className="transition-all duration-500"
                  />
                );
              })
          )}
        </g>

        {/* Island Nodes & Non-Overlapping Labels */}
        {ISLAND_MAP_POINTS.map((island) => {
          const isHovered = hoveredIsland?.iso === island.iso;
          const isTargeted = highlightIso === island.iso;
          const isHighlighted = isHovered || isTargeted;

          return (
            <g
              key={island.iso}
              className="cursor-pointer"
              onClick={() => onSelectIsland?.(island.iso)}
              onMouseEnter={() => setHoveredIsland(island)}
              onMouseLeave={() => setHoveredIsland(null)}
            >
              <circle
                cx={island.x}
                cy={island.y}
                r={island.r * (isHighlighted ? 4.4 : 2.6)}
                fill={isTargeted ? '#FF7A59' : '#00E5C9'}
                fillOpacity={isHighlighted ? 0.34 : 0.12}
                className="transition-all duration-300"
              />

              <circle
                cx={island.x}
                cy={island.y}
                r={island.r * (isTargeted ? 1.35 : 1)}
                fill={isTargeted ? '#FF7A59' : isHovered ? '#FFC857' : '#00E5C9'}
                stroke="#FFFFFF"
                strokeWidth={isHighlighted ? 2.2 : 1.2}
                filter="url(#hubGlow)"
                className="transition-all duration-200"
              />

              {(island.showLabel || isHighlighted) && (
                <text
                  x={island.x + (island.labelDx ?? 0)}
                  y={island.y + (island.labelDy ?? island.r + 14)}
                  textAnchor={island.labelAnchor ?? 'middle'}
                  fill={isHighlighted ? '#FFC857' : '#F1F5F9'}
                  fillOpacity={isHighlighted ? 1 : 0.92}
                  fontSize={isHighlighted ? '12.5' : '11.5'}
                  fontWeight={isHighlighted ? '700' : '600'}
                  letterSpacing="0.02em"
                  className="pointer-events-none select-none font-sans"
                  style={{ textShadow: '0 2px 6px rgba(4, 16, 32, 0.9)' }}
                >
                  {island.label || island.name.split(' (')[0]}
                </text>
              )}
            </g>
          );
        })}

        {/* Diaspora Hub Points */}
        {DIASPORA_POINTS.map((hub) => (
          <g key={hub.id}>
            <circle cx={hub.x} cy={hub.y} r="9" fill="#FFC857" fillOpacity="0.22" />
            <circle
              cx={hub.x}
              cy={hub.y}
              r="4.5"
              fill="#FFC857"
              stroke="#FFFDF9"
              strokeWidth="1.8"
              filter="url(#hubGlow)"
            />
            <text
              x={hub.x}
              y={hub.y - 12}
              textAnchor="middle"
              fill="#FFE082"
              fontSize="11.5"
              fontWeight="700"
              letterSpacing="0.03em"
              className="pointer-events-none select-none"
              style={{ textShadow: '0 2px 6px rgba(4, 16, 32, 0.9)' }}
            >
              {hub.flag} {hub.name}
            </text>
          </g>
        ))}
      </svg>

      {/* Active / Hovered Island Pill */}
      {activeIsland && (
        <div className="absolute bottom-3 left-4 right-4 sm:right-auto z-20 pointer-events-none inline-flex items-center gap-3 px-3.5 py-2 rounded-2xl bg-[#05182C]/85 backdrop-blur-xl border border-white/20 shadow-lg animate-fadeIn">
          <span className="text-xl leading-none">{activeIsland.flag}</span>
          <div className="min-w-0">
            <p className="font-bold text-white text-xs truncate">{activeIsland.name}</p>
            <p className="text-[10.5px] text-[#7FF6E4] font-medium">
              {activeIsland.iso} {activeIsland.activeUsers ? `• ${activeIsland.activeUsers} Connected` : ''}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
