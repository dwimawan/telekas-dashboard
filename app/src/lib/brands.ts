// Subscription service logos, drawn like oyenza's service tiles: a brand-coloured rounded square with a white glyph.
// Glyphs are Simple Icons SVGs (CC0, simpleicons.org) in public/services/*.svg, painted through a CSS mask so the
// tile can recolour them. Brands Simple Icons does not carry (Disney+, Vidio, Viu) use their Google Play app icons
// in public/services/*.png|jpg, shown full-bleed. Every logo is its owner's trademark and only marks the service.

export interface Brand {
  /** Tile background. */
  bg: string;
  /** Glyph colour when `glyph` is set (default white). */
  fg?: string;
  /** Monochrome SVG painted as a mask. */
  glyph?: string;
  /** Full-bleed raster icon. */
  img?: string;
}

const g = (file: string) => `/services/${file}.svg`;

export const BRANDS: Record<string, Brand> = {
  netflix: { bg: '#E50914', glyph: g('netflix') },
  youtube: { bg: '#FF0000', glyph: g('youtube') },
  spotify: { bg: '#1ED760', glyph: g('spotify'), fg: '#000' },
  icloud: { bg: '#3693F3', glyph: g('icloud') },
  disney: { bg: '#0E1B4D', img: '/services/disney.png' },
  vidio: { bg: '#E3001B', img: '/services/vidio.png' },
  viu: { bg: '#F5B400', img: '/services/viu.jpg' },
  primevideo: { bg: '#1A98FF', glyph: g('primevideo') },
  appletv: { bg: '#000000', glyph: g('appletv') },
  applemusic: { bg: '#FA243C', glyph: g('applemusic') },
  chatgpt: { bg: '#FFFFFF', glyph: g('openai'), fg: '#000' },
  claude: { bg: '#D97757', glyph: g('claude') },
  canva: { bg: '#00C4CC', glyph: g('canva') },
  notion: { bg: '#FFFFFF', glyph: g('notion'), fg: '#000' },
  github: { bg: '#24292F', glyph: g('github') },
  nordvpn: { bg: '#4687FF', glyph: g('nordvpn') },
  xbox: { bg: '#107C10', glyph: g('xbox') },
  duolingo: { bg: '#58CC02', glyph: g('duolingo') },
};

// Letter tiles for services without a logo (Google One, PLN, gym, custom names): a stable colour per name.
const LETTER_BG = ['#E5484D', '#F76B15', '#D6A100', '#30A46C', '#12A594', '#0090FF', '#3E63DD', '#8E4EC6', '#D6409F', '#6E6E6E'];
export function letterBrand(name: string): Brand & { letter: string } {
  const clean = name.trim();
  let h = 0;
  for (const ch of clean.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { bg: LETTER_BG[h % LETTER_BG.length], letter: (clean.match(/[\p{L}\p{N}]/u)?.[0] ?? '•').toUpperCase() };
}
