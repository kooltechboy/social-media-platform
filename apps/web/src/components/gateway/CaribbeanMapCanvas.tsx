'use client';

import React, { useEffect, useState } from 'react';
import {
  Compass,
  Users,
  Building2,
  LayoutGrid,
  MessageSquare,
  Radio,
  MapPin,
} from 'lucide-react';
import { CARIBBEAN_GEO_BY_ISO } from '../../lib/constants/caribbean-geography';
import type {
  NetworkTerritoryStatsResponse,
  TerritoryLiveCounts,
} from '../../app/api/v1/network/territory-stats/route';

export interface IslandNode {
  iso: string;
  name: string;
  capital: string;
  region: string;
  flag: string;
  x: number;
  y: number;
  r: number;
  showLabel?: boolean;
  label?: string;
  labelDx?: number;
  labelDy?: number;
  labelAnchor?: 'start' | 'middle' | 'end';
}

export const ISLAND_MAP_POINTS: IslandNode[] = [
  // Greater Antilles & Lucayan Archipelago
  { iso: 'BHS', name: 'The Bahamas', capital: 'Nassau', region: 'Lucayan Archipelago', label: 'Bahamas', flag: '🇧🇸', x: 292, y: 168, r: 5.5, showLabel: true, labelDy: -12 },
  { iso: 'CUB', name: 'Cuba', capital: 'Havana', region: 'Greater Antilles', label: 'Cuba', flag: '🇨🇺', x: 250, y: 234, r: 7.5, showLabel: true, labelDx: -14, labelDy: -8, labelAnchor: 'end' },
  { iso: 'CYM', name: 'Cayman Islands', capital: 'George Town', region: 'Western Caribbean', label: 'Cayman', flag: '🇰🇾', x: 212, y: 278, r: 4, labelDx: -10, labelDy: 4, labelAnchor: 'end' },
  { iso: 'JAM', name: 'Jamaica', capital: 'Kingston', region: 'Greater Antilles', label: 'Jamaica', flag: '🇯🇲', x: 304, y: 310, r: 7, showLabel: true, labelDy: 18 },
  { iso: 'HTI', name: 'Haiti', capital: 'Port-au-Prince', region: 'Hispaniola', label: 'Haiti', flag: '🇭🇹', x: 392, y: 278, r: 6.5, showLabel: true, labelDx: -10, labelDy: -12, labelAnchor: 'end' },
  { iso: 'DOM', name: 'Dominican Republic', capital: 'Santo Domingo', region: 'Hispaniola', label: 'Dominican Rep.', flag: '🇩🇴', x: 458, y: 282, r: 7.5, showLabel: true, labelDx: 10, labelDy: -12, labelAnchor: 'start' },
  { iso: 'TCA', name: 'Turks & Caicos', capital: 'Cockburn Town', region: 'Lucayan Archipelago', label: 'Turks & Caicos', flag: '🇹🇨', x: 432, y: 215, r: 4.5, labelDx: 10, labelDy: 4, labelAnchor: 'start' },
  { iso: 'PRI', name: 'Puerto Rico', capital: 'San Juan', region: 'Greater Antilles', label: 'Puerto Rico', flag: '🇵🇷', x: 545, y: 295, r: 6.5, showLabel: true, labelDx: -4, labelDy: 18 },

  // Leeward Islands
  { iso: 'VIR', name: 'US Virgin Islands', capital: 'Charlotte Amalie', region: 'Leeward Islands', label: 'USVI', flag: '🇻🇮', x: 590, y: 292, r: 3.8, labelDx: 0, labelDy: -11 },
  { iso: 'VGB', name: 'British Virgin Islands', capital: 'Road Town', region: 'Leeward Islands', label: 'BVI', flag: '🇻🇬', x: 608, y: 286, r: 3.8, labelDx: 0, labelDy: -11 },
  { iso: 'AIA', name: 'Anguilla', capital: 'The Valley', region: 'Leeward Islands', label: 'Anguilla', flag: '🇦🇮', x: 632, y: 284, r: 3.5, labelDx: 10, labelDy: -8, labelAnchor: 'start' },
  { iso: 'SXM', name: 'Sint Maarten', capital: 'Philipsburg', region: 'Leeward Islands', label: 'Sint Maarten', flag: '🇸🇽', x: 640, y: 297, r: 3.8, labelDx: 10, labelDy: 4, labelAnchor: 'start' },
  { iso: 'KNA', name: 'Saint Kitts & Nevis', capital: 'Basseterre', region: 'Leeward Islands', label: 'St. Kitts & Nevis', flag: '🇰🇳', x: 636, y: 318, r: 4, labelDx: -10, labelDy: 4, labelAnchor: 'end' },
  { iso: 'ATG', name: 'Antigua & Barbuda', capital: "St. John's", region: 'Leeward Islands', label: 'Antigua', flag: '🇦🇬', x: 666, y: 315, r: 4.5, labelDx: 11, labelDy: 3, labelAnchor: 'start' },
  { iso: 'MSR', name: 'Montserrat', capital: 'Brades', region: 'Leeward Islands', label: 'Montserrat', flag: '🇲🇸', x: 646, y: 336, r: 3.5, labelDx: -10, labelDy: 4, labelAnchor: 'end' },
  { iso: 'GLP', name: 'Guadeloupe', capital: 'Basse-Terre', region: 'Leeward Islands', label: 'Guadeloupe', flag: '🇬🇵', x: 672, y: 350, r: 5, showLabel: true, labelDx: 11, labelDy: 4, labelAnchor: 'start' },
  { iso: 'DMA', name: 'Dominica', capital: 'Roseau', region: 'Leeward Islands', label: 'Dominica', flag: '🇩🇲', x: 668, y: 376, r: 4.5, labelDx: -11, labelDy: 3, labelAnchor: 'end' },

  // Windward Islands & Southern Caribbean
  { iso: 'MTQ', name: 'Martinique', capital: 'Fort-de-France', region: 'Windward Islands', label: 'Martinique', flag: '🇲🇶', x: 674, y: 400, r: 5, showLabel: true, labelDx: -11, labelDy: 4, labelAnchor: 'end' },
  { iso: 'LCA', name: 'Saint Lucia', capital: 'Castries', region: 'Windward Islands', label: 'Saint Lucia', flag: '🇱🇨', x: 670, y: 425, r: 4.8, labelDx: -11, labelDy: 3, labelAnchor: 'end' },
  { iso: 'BRB', name: 'Barbados', capital: 'Bridgetown', region: 'Windward Islands', label: 'Barbados', flag: '🇧🇧', x: 724, y: 432, r: 5.5, showLabel: true, labelDx: 11, labelDy: 4, labelAnchor: 'start' },
  { iso: 'VCT', name: 'St. Vincent & Grenadines', capital: 'Kingstown', region: 'Windward Islands', label: 'St. Vincent', flag: '🇻🇨', x: 658, y: 448, r: 4.5, labelDx: -11, labelDy: 3, labelAnchor: 'end' },
  { iso: 'GRD', name: 'Grenada', capital: "St. George's", region: 'Windward Islands', label: 'Grenada', flag: '🇬🇩', x: 652, y: 472, r: 4.8, labelDx: -12, labelDy: 3, labelAnchor: 'end' },
  { iso: 'TTO', name: 'Trinidad & Tobago', capital: 'Port of Spain', region: 'Southern Caribbean', label: 'Trinidad & Tobago', flag: '🇹🇹', x: 672, y: 500, r: 7, showLabel: true, labelDx: -12, labelDy: 15, labelAnchor: 'end' },

  // ABC Islands & Mainland Rimland
  { iso: 'ABW', name: 'Aruba', capital: 'Oranjestad', region: 'ABC Islands', label: 'Aruba', flag: '🇦🇼', x: 435, y: 428, r: 4.2, labelDx: -10, labelDy: 4, labelAnchor: 'end' },
  { iso: 'CUW', name: 'Curaçao', capital: 'Willemstad', region: 'ABC Islands', label: 'Curaçao', flag: '🇨🇼', x: 472, y: 436, r: 4.8, showLabel: true, labelDy: 17 },
  { iso: 'BES', name: 'Bonaire', capital: 'Kralendijk', region: 'ABC Islands', label: 'Bonaire', flag: '🇧🇶', x: 500, y: 436, r: 3.8, labelDx: 10, labelDy: 4, labelAnchor: 'start' },
  { iso: 'BLZ', name: 'Belize', capital: 'Belmopan', region: 'Mainland Caribbean', label: 'Belize', flag: '🇧🇿', x: 118, y: 282, r: 5.5, showLabel: true, labelDy: 17 },
  { iso: 'PAN', name: 'Panama', capital: 'Panama City', region: 'Mainland Caribbean', label: 'Panama', flag: '🇵🇦', x: 245, y: 468, r: 5.5, showLabel: true, labelDx: 10, labelDy: 14, labelAnchor: 'start' },
  { iso: 'COL', name: 'Colombia (Caribbean)', capital: 'Cartagena', region: 'Mainland Caribbean', label: 'Colombia', flag: '🇨🇴', x: 325, y: 452, r: 5.8, showLabel: true, labelDx: 10, labelDy: 15, labelAnchor: 'start' },
  { iso: 'GUY', name: 'Guyana', capital: 'Georgetown', region: 'Guianas', label: 'Guyana', flag: '🇬🇾', x: 775, y: 514, r: 5.5, showLabel: true, labelDx: -10, labelDy: 17, labelAnchor: 'end' },
  { iso: 'SUR', name: 'Suriname', capital: 'Paramaribo', region: 'Guianas', label: 'Suriname', flag: '🇸🇷', x: 830, y: 520, r: 5.5, showLabel: true, labelDy: -13 },
  { iso: 'GUF', name: 'French Guiana', capital: 'Cayenne', region: 'Guianas', label: 'Fr. Guiana', flag: '🇬🇫', x: 882, y: 525, r: 5, showLabel: true, labelDx: 6, labelDy: 17, labelAnchor: 'start' },
];

export const DIASPORA_POINTS = [
  { id: 'tor', name: 'Toronto', x: 175, y: 56 },
  { id: 'mia', name: 'Miami', x: 272, y: 106 },
  { id: 'nyc', name: 'New York', x: 392, y: 50 },
  { id: 'lon', name: 'London', x: 695, y: 50 },
  { id: 'par', name: 'Paris', x: 805, y: 84 },
  { id: 'mad', name: 'Madrid', x: 855, y: 144 },
];

interface CaribbeanMapCanvasProps {
  highlightIso?: string;
  onSelectIsland?: (iso: string) => void;
}

export function CaribbeanMapCanvas({ highlightIso, onSelectIsland }: CaribbeanMapCanvasProps) {
  const [hoveredIsland, setHoveredIsland] = useState<IslandNode | null>(null);
  const [selectedLocalIso, setSelectedLocalIso] = useState<string | null>(null);
  const [liveStats, setLiveStats] = useState<NetworkTerritoryStatsResponse | null>(null);
  const [loadingStats, setLoadingStats] = useState<boolean>(true);

  useEffect(() => {
    let mounted = true;
    async function loadStats() {
      try {
        const res = await fetch('/api/v1/network/territory-stats');
        if (!res.ok) throw new Error('Stats request failed');
        const data: NetworkTerritoryStatsResponse = await res.json();
        if (mounted) {
          setLiveStats(data);
        }
      } catch {
        if (mounted) {
          setLiveStats(null);
        }
      } finally {
        if (mounted) {
          setLoadingStats(false);
        }
      }
    }
    void loadStats();
    return () => {
      mounted = false;
    };
  }, []);

  const resolvedIso = hoveredIsland?.iso || highlightIso || selectedLocalIso || 'JAM';
  const activeIsland =
    hoveredIsland ||
    ISLAND_MAP_POINTS.find((i) => i.iso === resolvedIso) ||
    ISLAND_MAP_POINTS.find((i) => i.iso === 'JAM')!;

  const geoMeta = CARIBBEAN_GEO_BY_ISO[activeIsland.iso];
  const territoryCounts: TerritoryLiveCounts =
    liveStats?.territories?.[activeIsland.iso] || {
      members: 0,
      posts: 0,
      communities: 0,
      businesses: 0,
      events: 0,
    };

  const totals = liveStats?.totals;
  const hasLiveDb = Boolean(liveStats?.available);

  return (
    <div className="relative w-full flex flex-col rounded-3xl bg-[#041D35]/78 backdrop-blur-xl border border-white/20 shadow-[0_24px_60px_-20px_rgba(4,16,32,0.58)] overflow-hidden select-none">
      {/* Top Atlas Bar — Real Platform Telemetry */}
      <div className="flex items-center justify-between gap-2 px-4 sm:px-5 pt-3 pb-1.5 border-b border-white/10">
        <div className="inline-flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase text-[#7FF6E4]">
          <Compass className="w-3.5 h-3.5 text-[#FFC857] shrink-0" />
          <span>Caribbean &amp; Diaspora Atlas</span>
        </div>

        <div className="flex items-center gap-2">
          {!loadingStats && hasLiveDb && totals && (
            <div className="hidden sm:inline-flex items-center gap-2.5 px-3 py-1 rounded-full bg-white/[0.08] border border-white/15 text-[10.5px] font-semibold text-[#EBF4FC]">
              <span>
                <strong className="text-white tabular-nums">{totals.members.toLocaleString()}</strong> Members
              </span>
              <span className="text-white/30">•</span>
              <span>
                <strong className="text-white tabular-nums">{totals.posts.toLocaleString()}</strong> Posts
              </span>
              <span className="text-white/30">•</span>
              <span>
                <strong className="text-white tabular-nums">{totals.communities.toLocaleString()}</strong> Communities
              </span>
            </div>
          )}

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[10.5px] font-semibold text-[#FFFDF9]">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                hasLiveDb ? 'bg-[#00E5C9] motion-safe:animate-pulse' : 'bg-[#FFC857]'
              }`}
            />
            <span>{hasLiveDb ? 'Live Data' : `${ISLAND_MAP_POINTS.length} Territories`}</span>
          </div>
        </div>
      </div>

      {/* Interactive Geographic SVG Map — Unobstructed Full Cartography */}
      <div className="relative w-full h-[245px] xl:h-[285px]">
        <svg
          viewBox="0 0 1000 565"
          className="w-full h-full"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="Interactive geographic atlas of Caribbean islands and global diaspora hubs"
        >
          <defs>
            <radialGradient id="seaShelfGrad" cx="48%" cy="56%" r="54%">
              <stop offset="0%" stopColor="#0A5476" stopOpacity="0.65" />
              <stop offset="55%" stopColor="#063758" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#041D35" stopOpacity="0" />
            </radialGradient>

            <radialGradient id="reefShallowGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#00E5C9" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#00E5C9" stopOpacity="0" />
            </radialGradient>

            <linearGradient id="landmassFill" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#14635C" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#0D4749" stopOpacity="0.56" />
            </linearGradient>

            <linearGradient id="arcGradCaribbean" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#00E5C9" stopOpacity="0.55" />
              <stop offset="50%" stopColor="#FFC857" stopOpacity="0.48" />
              <stop offset="100%" stopColor="#FF7A59" stopOpacity="0.55" />
            </linearGradient>

            <filter id="hubGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur in="SourceGraphic" stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Sea Depth & Subtle Graticule Curves */}
          <rect x="0" y="0" width="1000" height="565" fill="url(#seaShelfGrad)" />
          <g stroke="rgba(127, 246, 228, 0.07)" strokeWidth="0.9" fill="none">
            <path d="M 35 160 Q 500 132 965 160" strokeDasharray="3 7" />
            <path d="M 35 295 Q 500 268 965 295" strokeDasharray="3 7" />
            <path d="M 35 435 Q 500 410 965 435" strokeDasharray="3 7" />
            <path d="M 270 35 Q 258 290 275 550" strokeDasharray="3 7" />
            <path d="M 520 35 Q 515 290 525 550" strokeDasharray="3 7" />
            <path d="M 760 35 Q 752 290 768 550" strokeDasharray="3 7" />
          </g>

          {/* Shallow Reef Lagoon Blooms */}
          <ellipse cx="320" cy="180" rx="115" ry="52" fill="url(#reefShallowGrad)" />
          <ellipse cx="425" cy="285" rx="165" ry="55" fill="url(#reefShallowGrad)" />
          <ellipse cx="668" cy="390" rx="68" ry="118" fill="url(#reefShallowGrad)" />

          {/* Authentic Geographic Landmass Silhouettes */}
          <g
            id="caribbean-landmasses"
            fill="url(#landmassFill)"
            stroke="rgba(94, 252, 228, 0.38)"
            strokeWidth="1.15"
            strokeLinejoin="round"
          >
            {/* Florida Peninsula */}
            <path d="M 225 62 L 266 62 C 271 88 278 112 276 130 C 272 138 263 136 258 124 C 248 106 234 95 225 62 Z" />
            {/* Yucatan & Central America Coast */}
            <path d="M 38 190 L 116 196 C 138 205 144 226 132 250 C 122 270 120 296 132 325 C 148 356 176 385 198 424 C 218 456 244 472 274 478 L 270 508 L 195 508 C 165 480 132 438 98 375 C 72 328 50 265 38 190 Z" />
            {/* Northern South America */}
            <path d="M 274 478 C 302 454 338 438 380 444 C 425 450 475 458 532 468 C 584 476 638 486 686 498 C 734 510 788 516 842 522 C 884 526 912 534 934 548 L 934 565 L 258 565 L 274 478 Z" />
            {/* Cuba */}
            <path d="M 180 228 C 204 214 242 214 274 226 C 296 235 316 245 328 253 C 314 260 288 256 266 246 C 236 235 206 236 180 242 Z" />
            {/* Bahamas Banks */}
            <path d="M 284 146 C 296 144 306 156 300 172 C 294 182 282 174 284 146 Z" />
            <path d="M 314 166 C 324 164 334 174 328 184 C 318 188 310 178 314 166 Z" />
            <path d="M 352 192 C 362 190 370 198 364 206 C 356 208 348 200 352 192 Z" />
            {/* Jamaica */}
            <path d="M 286 308 C 298 302 316 304 326 312 C 316 318 296 318 286 308 Z" />
            {/* Hispaniola */}
            <path d="M 372 276 C 392 264 426 266 458 272 C 480 277 492 288 482 296 C 460 302 426 298 398 294 C 382 291 370 286 372 276 Z" />
            {/* Puerto Rico */}
            <path d="M 526 290 C 542 287 560 289 565 296 C 554 302 534 301 526 290 Z" />
            {/* Trinidad & Tobago */}
            <path d="M 664 494 C 674 491 684 496 682 507 C 674 512 664 506 664 494 Z" />
            <path d="M 688 482 C 694 480 698 484 694 489 C 689 491 685 486 688 482 Z" />
            {/* Lesser Antilles & ABC micro-silhouettes */}
            <ellipse cx="672" cy="350" rx="6.5" ry="5" />
            <ellipse cx="674" cy="400" rx="5" ry="6" />
            <ellipse cx="724" cy="432" rx="5.5" ry="4.5" />
            <ellipse cx="472" cy="436" rx="7" ry="3.2" />
          </g>

          {/* Diaspora Curved Flight Arcs */}
          <g opacity="0.65">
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
                  const midX = (island.x + diaspora.x) / 2 + (idx % 2 === 0 ? -28 : 28);
                  const midY = (island.y + diaspora.y) / 2 - 44;
                  const isHighlight = resolvedIso === island.iso;

                  return (
                    <path
                      key={`arc-${diaspora.id}-${island.iso}`}
                      d={`M ${island.x} ${island.y} Q ${midX} ${midY} ${diaspora.x} ${diaspora.y}`}
                      fill="none"
                      stroke={isHighlight ? '#FFC857' : 'url(#arcGradCaribbean)'}
                      strokeWidth={isHighlight ? 1.8 : 0.75}
                      strokeDasharray={isHighlight ? 'none' : '3 5'}
                      className="transition-all duration-300"
                    />
                  );
                })
            )}
          </g>

          {/* Island Territory Markers & Non-Overlapping Labels */}
          {ISLAND_MAP_POINTS.map((island) => {
            const isHovered = hoveredIsland?.iso === island.iso;
            const isSelected = resolvedIso === island.iso;
            const isHighlighted = isHovered || isSelected;
            const islandStats = liveStats?.territories?.[island.iso];
            const hasActivity = Boolean(
              islandStats &&
                (islandStats.members > 0 ||
                  islandStats.posts > 0 ||
                  islandStats.communities > 0 ||
                  islandStats.businesses > 0 ||
                  islandStats.events > 0)
            );

            return (
              <g
                key={island.iso}
                className="cursor-pointer"
                onClick={() => {
                  setSelectedLocalIso(island.iso);
                  onSelectIsland?.(island.iso);
                }}
                onMouseEnter={() => setHoveredIsland(island)}
                onMouseLeave={() => setHoveredIsland(null)}
              >
                <circle cx={island.x} cy={island.y} r={Math.max(island.r * 3, 16)} fill="transparent" />

                <circle
                  cx={island.x}
                  cy={island.y}
                  r={island.r * (isHighlighted ? 3.8 : hasActivity ? 2.8 : 2.1)}
                  fill={isHighlighted ? '#FF7A59' : hasActivity ? '#FFC857' : '#00E5C9'}
                  fillOpacity={isHighlighted ? 0.34 : hasActivity ? 0.22 : 0.12}
                  className="transition-all duration-300"
                />

                <circle
                  cx={island.x}
                  cy={island.y}
                  r={island.r * (isHighlighted ? 1.28 : 0.92)}
                  fill={isHighlighted ? '#FF7A59' : hasActivity ? '#FFC857' : '#00E5C9'}
                  stroke="#FFFDF9"
                  strokeWidth={isHighlighted ? 2.2 : 1.15}
                  filter="url(#hubGlow)"
                  className="transition-all duration-200"
                />

                {(island.showLabel || isHighlighted) && (
                  <text
                    x={island.x + (island.labelDx ?? 0)}
                    y={island.y + (island.labelDy ?? island.r + 14)}
                    textAnchor={island.labelAnchor ?? 'middle'}
                    fill={isHighlighted ? '#FFE082' : '#F1F5F9'}
                    fillOpacity={isHighlighted ? 1 : 0.92}
                    fontSize={isHighlighted ? '12' : '10.8'}
                    fontWeight={isHighlighted ? '700' : '600'}
                    letterSpacing="0.02em"
                    className="pointer-events-none select-none font-sans"
                    style={{ textShadow: '0 2px 6px rgba(4, 16, 32, 0.95)' }}
                  >
                    {island.label || island.name}
                  </text>
                )}
              </g>
            );
          })}

          {/* Diaspora Hub Markers */}
          {DIASPORA_POINTS.map((hub) => (
            <g key={hub.id}>
              <circle cx={hub.x} cy={hub.y} r="8" fill="#FFC857" fillOpacity="0.22" />
              <circle
                cx={hub.x}
                cy={hub.y}
                r="4.2"
                fill="#FFC857"
                stroke="#FFFDF9"
                strokeWidth="1.6"
                filter="url(#hubGlow)"
              />
              <text
                x={hub.x}
                y={hub.y - 11}
                textAnchor="middle"
                fill="#FFE082"
                fontSize="11"
                fontWeight="700"
                letterSpacing="0.03em"
                className="pointer-events-none select-none"
                style={{ textShadow: '0 2px 6px rgba(4, 16, 32, 0.95)' }}
              >
                {hub.name}
              </text>
            </g>
          ))}
        </svg>
      </div>

      {/* Dedicated Footer Telemetry Strip (Zero Overlap with Map Coastlines) */}
      <div className="border-t border-white/15 bg-[#041628]/85 px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md bg-[#00C2A8]/20 border border-[#5EFCE4]/40 text-[10px] font-bold text-[#7FF6E4] tracking-wider shrink-0">
            {activeIsland.iso}
          </span>
          <div className="min-w-0">
            <p className="font-bold text-white text-xs truncate leading-tight">
              {activeIsland.name}
            </p>
            <p className="text-[10px] text-[#B8D0E8] truncate flex items-center gap-1">
              <MapPin className="w-2.5 h-2.5 text-[#FFC857] shrink-0" />
              <span>
                {geoMeta?.capital || activeIsland.capital} • {geoMeta?.region || activeIsland.region}
              </span>
            </p>
          </div>
        </div>

        {/* Real Live Counts for Active Territory */}
        <div className="flex items-center flex-wrap gap-x-4 gap-y-1 text-[10.5px]">
          {loadingStats ? (
            <span className="text-[#94B8D8] animate-pulse">Loading live data…</span>
          ) : hasLiveDb ? (
            <>
              <div className="flex items-center gap-1.5 text-[#EBF4FC]">
                <Users className="w-3 h-3 text-[#5EFCE4] shrink-0" />
                <span className="tabular-nums font-bold text-white">
                  {territoryCounts.members.toLocaleString()}
                </span>
                <span className="text-[#94B8D8]">Members</span>
              </div>
              <div className="flex items-center gap-1.5 text-[#EBF4FC]">
                <MessageSquare className="w-3 h-3 text-[#38BDF8] shrink-0" />
                <span className="tabular-nums font-bold text-white">
                  {territoryCounts.posts.toLocaleString()}
                </span>
                <span className="text-[#94B8D8]">Posts</span>
              </div>
              <div className="flex items-center gap-1.5 text-[#EBF4FC]">
                <LayoutGrid className="w-3 h-3 text-[#FFC857] shrink-0" />
                <span className="tabular-nums font-bold text-white">
                  {territoryCounts.communities.toLocaleString()}
                </span>
                <span className="text-[#94B8D8]">Groups</span>
              </div>
              <div className="flex items-center gap-1.5 text-[#EBF4FC]">
                <Building2 className="w-3 h-3 text-[#FF7A59] shrink-0" />
                <span className="tabular-nums font-bold text-white">
                  {territoryCounts.businesses.toLocaleString()}
                </span>
                <span className="text-[#94B8D8]">Biz</span>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-1.5 text-[#B8D0E8]">
              <Radio className="w-3 h-3 text-[#FFC857] shrink-0" />
              <span>{geoMeta?.languages?.join(', ') || 'Caribbean Basin'}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
