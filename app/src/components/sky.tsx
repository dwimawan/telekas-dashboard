// Original banner drawings (no third-party art) for morning, daytime and night.
// All share a 1400×420 canvas anchored bottom-right: a phone sees roughly the right 300 units, a desktop the full width.
// The top row of every drawing is exactly SKY_TOP, so a status bar painted that colour joins it without a seam.
import type { ReactNode } from 'react';
import { SKY_TOP, type SkyPeriod } from '../lib/sky';

function Svg({ period, stops, haze, children }: { period: SkyPeriod; stops: Array<[number, string]>; haze: number; children: ReactNode }) {
  const top = SKY_TOP[period];
  return (
    <svg className="ov-sky" data-sky={period} viewBox="0 0 1400 420" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id="ov-sky-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} />{stops.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
        </linearGradient>
        {/* Left-hand shade keeps the white text readable over bright skies. */}
        <linearGradient id="ov-haze" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={top} stopOpacity={haze} /><stop offset=".6" stopColor={top} stopOpacity={haze * 0.7} /><stop offset="1" stopColor={top} stopOpacity="0" />
        </linearGradient>
        <filter id="ov-soft" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur stdDeviation="5" /></filter>
        <radialGradient id="ov-glow">
          <stop offset="0" stopColor="#fff3c9" stopOpacity=".95" /><stop offset=".35" stopColor="#ffd48a" stopOpacity=".5" /><stop offset="1" stopColor="#ffb468" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1400" height="420" fill="url(#ov-sky-g)" />
      {children}
    </svg>
  );
}

const Haze = () => <rect width="1400" height="420" fill="url(#ov-haze)" />;

function Cloud({ x, y, s, color, opacity }: { x: number; y: number; s: number; color: string; opacity: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} fill={color} opacity={opacity} filter="url(#ov-soft)">
      <ellipse cx="0" cy="0" rx="62" ry="13" /><ellipse cx="-22" cy="-9" rx="30" ry="15" /><ellipse cx="18" cy="-13" rx="34" ry="19" /><ellipse cx="52" cy="3" rx="44" ry="10" /><ellipse cx="-56" cy="5" rx="40" ry="8" />
    </g>
  );
}

// Tree canopy along the bottom edge, with a few palms standing above it.
const CANOPY = Array.from({ length: 78 }, (_, i) => [i * 18.5, 394 - ((i * 7) % 5) * 4 - ((i * 3) % 4) * 3, 12 + ((i * 5) % 7)] as const);
const PALMS: Array<[number, number]> = [[96, 70], [530, 58], [884, 66], [1128, 84], [1164, 62], [1372, 76]];
function Treeline({ color }: { color: string }) {
  return (
    <g fill={color}>
      {CANOPY.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} />)}
      <rect x="0" y="394" width="1400" height="26" />
      {PALMS.map(([x, h]) => (
        <g key={x} transform={`translate(${x} ${400 - h})`}>
          <path d={`M-2 ${h}C0 ${h * 0.6} -1 ${h * 0.3} 1 0L4 0C3 ${h * 0.35} 3 ${h * 0.65} 4 ${h}Z`} />
          <path d="M2 0C-8-9-20-8-27 3C-17-3-8-1 2 2ZM2 0C-3-13-14-19-24-15C-13-12-5-7 2 1ZM2 0C7-13 18-19 28-15C17-12 9-7 2 1ZM2 0C12-9 24-8 31 3C21-3 12-1 2 2ZM2 0C0-8 1-15 6-20C6-12 6-6 3 0Z" />
        </g>
      ))}
    </g>
  );
}

function MorningSky() {
  return (
    <Svg period="morning" stops={[[0.34, '#3f4775'], [0.56, '#9a5f80'], [0.73, '#e8805c'], [0.9, '#ffc47c']]} haze={0.72}>
      <circle cx="1318" cy="318" r="130" fill="url(#ov-glow)" />
      <circle cx="1318" cy="322" r="24" fill="#ffe3a6" />
      <Cloud x={1250} y={96} s={1.5} color="#8c5f86" opacity={0.75} />
      <Cloud x={1362} y={156} s={1.2} color="#e77f62" opacity={0.85} />
      <Cloud x={1150} y={196} s={1.3} color="#c8707a" opacity={0.7} />
      <Cloud x={1290} y={236} s={1.1} color="#ff9d66" opacity={0.8} />
      <Cloud x={900} y={130} s={1.6} color="#76598a" opacity={0.55} />
      <Cloud x={660} y={228} s={1.2} color="#d9787a" opacity={0.5} />
      <Cloud x={340} y={110} s={1.3} color="#6b5a8c" opacity={0.45} />
      <path d="M0 372C130 338 240 360 370 346S640 322 790 352s260-8 380-18 160 6 230-10V420H0Z" fill="#6a4a6c" opacity=".85" />
      <path d="M0 392C160 370 300 388 460 374s280 6 420 2 250-22 520-8V420H0Z" fill="#3b3354" />
      <Haze />
      <Treeline color="#172238" />
    </Svg>
  );
}

function DaySky() {
  return (
    <Svg period="day" stops={[[0.45, '#3a82c8'], [0.72, '#6fb0e4'], [0.92, '#c3e2f6']]} haze={0.62}>
      <circle cx="1316" cy="132" r="90" fill="url(#ov-glow)" />
      <circle cx="1316" cy="132" r="26" fill="#ffe27a" />
      <Cloud x={1196} y={104} s={1.1} color="#ffffff" opacity={0.75} />
      <Cloud x={1356} y={214} s={1.35} color="#ffffff" opacity={0.85} />
      <Cloud x={1148} y={266} s={1.6} color="#ffffff" opacity={0.65} />
      <Cloud x={880} y={150} s={1.4} color="#ffffff" opacity={0.6} />
      <Cloud x={620} y={262} s={1.1} color="#ffffff" opacity={0.55} />
      <Cloud x={300} y={120} s={1.5} color="#ffffff" opacity={0.4} />
      <path d="M0 362C140 318 270 352 400 332S640 306 800 344s250-14 370-30 150 14 230-6V420H0Z" fill="#4f8fae" opacity=".9" />
      <path d="M0 386C150 358 320 384 480 366s260 10 420 4 260-30 500-10V420H0Z" fill="#2f7467" />
      <Haze />
      <Treeline color="#17493e" />
    </Svg>
  );
}

const TOWERS: Array<[number, number, number]> = [[640, 70, 120], [720, 46, 160], [776, 60, 104], [846, 38, 188], [896, 72, 132], [978, 54, 176], [1042, 40, 112], [1092, 64, 150], [1166, 50, 124], [1226, 74, 168], [1310, 44, 96]];
const STARS = Array.from({ length: 38 }, (_, i) => [(i * 211) % 1400, 14 + ((i * 97) % 150), i % 5 === 0 ? 1.4 : 0.8] as const);

function NightSky() {
  return (
    <Svg period="night" stops={[[0.55, '#1a3566'], [1, '#35598f']]} haze={0.8}>
      {STARS.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill="#fff" opacity={0.35 + (i % 3) * 0.2} />)}
      <circle cx="1316" cy="112" r="22" fill="#f3ead2" opacity=".9" /><circle cx="1326" cy="106" r="20" fill="#14294f" />
      <g fill="#14264a">{TOWERS.map(([x, w, h], i) => <rect key={i} x={x} y={420 - h} width={w} height={h} rx="3" />)}</g>
      <g fill="#f6c96a">
        {TOWERS.flatMap(([x, w, h], i) => Array.from({ length: Math.floor(h / 22) }, (_, r) => Array.from({ length: Math.floor(w / 16) }, (_, c) =>
          (r * 7 + c * 3 + i) % 4 === 0 ? <rect key={`${i}-${r}-${c}`} x={x + 6 + c * 16} y={420 - h + 10 + r * 22} width="6" height="8" rx="1" opacity=".8" /> : null)))}
      </g>
      <path d="M560 420c40-30 70-34 110-22s70 4 110-8 90-8 140 6 110 6 160-6 120-2 170 10 80 6 150-6v48H560z" fill="#0e1c38" />
      <Haze />
    </Svg>
  );
}

export default function Sky({ period }: { period: SkyPeriod }) {
  return period === 'morning' ? <MorningSky /> : period === 'day' ? <DaySky /> : <NightSky />;
}
