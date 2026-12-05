// Which banner sky Overview shows, and the colour at the top of it (the phone status bar is painted the same).
export type SkyPeriod = 'morning' | 'day' | 'night';

export function skyPeriod(hour: number): SkyPeriod {
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 18) return 'day';
  return 'night';
}

export const SKY_TOP: Record<SkyPeriod, string> = { morning: '#1c2b52', day: '#1c5594', night: '#0b1a3a' };
