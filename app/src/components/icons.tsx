// Line icons for navigation (DESIGN.md §9: outline, ~1.75 stroke, rounded caps). Original paths.
import type { ReactNode } from 'react';

export type IconName = 'home' | 'list' | 'chart' | 'wallet' | 'pie' | 'flow' | 'repeat' | 'sliders' | 'plus' | 'gauge' | 'receipt' | 'mic' | 'eye' | 'eyeOff' | 'arrowUp' | 'trend' | 'chev'
  | 'bell' | 'chat' | 'chevExpand' | 'check' | 'plusCircle' | 'people' | 'apps' | 'search'
  | 'chevLeft' | 'close' | 'palette' | 'cash' | 'calendar' | 'doc' | 'moon' | 'sun' | 'desktop' | 'language' | 'globe' | 'gear' | 'user' | 'swap' | 'trendDown' | 'lock'
  | 'compose' | 'pencil' | 'map' | 'cloudOff' | 'flash' | 'chevDown' | 'paw';

const PATHS: Record<IconName, ReactNode> = {
  compose: <><path d="M12 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V12" /><path d="M17.5 3.5l3 3-8 8H9.5v-3z" /></>,
  pencil: <><path d="M15.5 4.5l4 4L8.5 19.5H4.5v-4z" /><path d="M13 7l4 4" /></>,
  map: <><path d="M9 4.5l-5 2v13l5-2 6 2 5-2v-13l-5 2z" /><path d="M9 4.5v13M15 6.5v13" /></>,
  cloudOff: <><path d="M4 4l16 16" /><path d="M8.5 7.6A5.5 5.5 0 0 1 17 11a3.75 3.75 0 0 1 2.4 5.9M15.5 18.5H7a4 4 0 0 1-1.2-7.8" /></>,
  flash: <path d="M13 3.5L5.5 13.5h5.5l-1 7 7.5-10h-5.5z" />,
  chevDown: <path d="M6 9l6 6 6-6" />,
  paw: <><circle cx="7" cy="10" r="1.8" /><circle cx="10.5" cy="6.5" r="1.8" /><circle cx="14.5" cy="6.5" r="1.8" /><circle cx="18" cy="10" r="1.8" /><path d="M12.5 11.5c-2.6 0-5 3.2-5 5.3 0 1.6 1.3 2.2 2.5 2.2 1 0 1.6-.5 2.5-.5s1.5.5 2.5.5c1.2 0 2.5-.6 2.5-2.2 0-2.1-2.4-5.3-5-5.3z" /></>,
  home: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.8" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.8" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.8" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.8" /></>,
  list: <><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" strokeWidth="2.6" /></>,
  chart: <path d="M4 20h16M7 16.5v-5M12 16.5V6.5M17 16.5v-8" />,
  wallet: <><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M3 10.5h18M16 14.75h2" /></>,
  pie: <><path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5H12z" /><path d="M15 3.9A8.5 8.5 0 0 1 20.1 9H15z" /></>,
  flow: <><circle cx="6" cy="5.5" r="2" /><circle cx="18" cy="5.5" r="2" /><circle cx="12" cy="18.5" r="2" /><path d="M6 7.5v1a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3v-1M12 11.5v5" /></>,
  repeat: <><path d="M17 3.5 20 6.5l-3 3" /><path d="M4 11V9.5a3 3 0 0 1 3-3h13" /><path d="M7 20.5 4 17.5l3-3" /><path d="M20 13v1.5a3 3 0 0 1-3 3H4" /></>,
  sliders: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  gauge: <><path d="M4.2 17.5a9 9 0 1 1 15.6 0" /><path d="M12 13.5l3.5-3.5" /><circle cx="12" cy="13.5" r="1.2" /></>,
  receipt: <><path d="M6 3.5h12v17l-2.5-1.6-2 1.6-1.5-1.2-1.5 1.2-2-1.6L6 20.5z" /><path d="M9 8h6M9 11.5h6M9 15h3.5" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></>,
  eyeOff: <><path d="M4 4l16 16M10 6a9.6 9.6 0 0 1 2-.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.7 3.4M6.6 7.6C4 9.4 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.3-1.1" /><path d="M10 10a2.8 2.8 0 0 0 4 4" /></>,
  arrowUp: <path d="M12 19V5M6 11l6-6 6 6" />,
  trend: <path d="M3.5 16.5l5.5-5.5 4 4 7.5-7.5M15 7.5h5.5V13" />,
  chev: <path d="M9 6l6 6-6 6" />,
  bell: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" /><path d="M10 20.5a2.2 2.2 0 0 0 4 0" /></>,
  chat: <><path d="M12 4c4.7 0 8.5 3.1 8.5 7s-3.8 7-8.5 7c-1 0-2-.1-2.9-.4L5 19.5l1-3.4C4.5 14.8 3.5 13 3.5 11c0-3.9 3.8-7 8.5-7z" /><path d="M8.5 11h.01M12 11h.01M15.5 11h.01" strokeWidth="2.4" /></>,
  chevExpand: <path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  plusCircle: <><circle cx="12" cy="12" r="8.5" /><path d="M12 8.5v7M8.5 12h7" /></>,
  people: <><circle cx="9" cy="8.5" r="3" /><path d="M3.5 19c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8" /><path d="M15.5 5.8a3 3 0 0 1 0 5.4M17 14.4c1.9.6 3.1 2.2 3.5 4.6" /></>,
  apps: <><path d="M5.5 5.5h.01M12 5.5h.01M18.5 5.5h.01M5.5 12h.01M12 12h.01M18.5 12h.01M5.5 18.5h.01M12 18.5h.01M18.5 18.5h.01" strokeWidth="3.2" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></>,
  chevLeft: <path d="M15 6l-6 6 6 6" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  palette: <><path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.3 0 1.8-.9 1.5-1.9-.4-1.2.3-2.3 1.6-2.3H17a3.5 3.5 0 0 0 3.5-3.5C20.5 7.3 16.7 3.5 12 3.5z" /><path d="M7.5 11.5h.01M10 7.5h.01M14.5 7.5h.01" strokeWidth="2.4" /></>,
  cash: <><rect x="2.5" y="6" width="19" height="12" rx="2.5" /><circle cx="12" cy="12" r="2.6" /><path d="M6 9.5v5M18 9.5v5" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M8 3v4M16 3v4M3.5 10h17M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01" /></>,
  doc: <><path d="M6.5 3.5h7l4 4v13h-11z" /><path d="M13.5 3.5v4h4M9 12h6M9 15.5h6" /></>,
  moon: <path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z" />,
  sun: <><circle cx="12" cy="12" r="3.8" /><path d="M12 3v1.8M12 19.2V21M3 12h1.8M19.2 12H21M5.6 5.6l1.3 1.3M17.1 17.1l1.3 1.3M5.6 18.4l1.3-1.3M17.1 6.9l1.3-1.3" /></>,
  desktop: <><rect x="3" y="4.5" width="18" height="12" rx="2" /><path d="M9 20h6M12 16.5V20" /></>,
  language: <><path d="M4 6h9M8.5 4v2M6 6c.6 3 2.6 5.4 5.5 6.5M11 6c-.6 3-2.6 5.4-6 7" /><path d="M12.5 20l3.5-8.5 3.5 8.5M13.8 17h4.4" /></>,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.2 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.2-3.5-8.5S9.6 5.9 12 3.5z" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 3.5l1.6 2.2 2.7-.6.6 2.7 2.2 1.6-1.4 2.6 1.4 2.6-2.2 1.6-.6 2.7-2.7-.6L12 20.5l-1.6-2.2-2.7.6-.6-2.7-2.2-1.6L6.3 12 4.9 9.4l2.2-1.6.6-2.7 2.7.6z" /></>,
  user: <><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20c.9-3.8 3.9-6 7.5-6s6.6 2.2 7.5 6" /></>,
  swap: <path d="M7 4.5v15M3.5 8L7 4.5 10.5 8M17 19.5v-15M13.5 16l3.5 3.5 3.5-3.5" />,
  trendDown: <path d="M3.5 7.5l5.5 5.5 4-4 7.5 7.5M15 16.5h5.5V11" />,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>,
};

export function Icon({ name, className = 'ico' }: { name: IconName; className?: string }) {
  return (
    <svg className={className} data-icon={name} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

// Brand mark: orange cat face (original drawing).
export function CatMark() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M5 27c-1.6-6-.8-11.5 2.4-15.2L8.6 4.6c.3-1.3 1.6-1.7 2.6-.9l5 4.1h0l5-4.1c1-.8 2.3-.4 2.6.9l1.2 7.2C28.2 15.5 29 21 27.4 27z" fill="var(--brand)" />
      <circle cx="12" cy="18.5" r="1.9" fill="#1b1b1b" /><circle cx="20" cy="18.5" r="1.9" fill="#1b1b1b" />
      <path d="M14.6 22.4q1.4 1 2.8 0" stroke="#1b1b1b" strokeWidth="1.3" fill="none" strokeLinecap="round" />
    </svg>
  );
}
