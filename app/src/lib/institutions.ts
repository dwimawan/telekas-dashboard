// Indonesian banks, e-wallets and investment apps, used for spending sources (wallets) and wealth accounts. Shape and
// matching follow oyenza's institution registry (bundle module 1846: slug, name, kind, color, text, aliases; exact
// name/slug/alias, else "<name> " prefix).
// Logos are the apps' Google Play icons (256×256 PNG) saved under public/institutions/. DANA and ShopeePay keep the
// earlier JPEGs. "Emas Digital" is a category rather than one app, so it uses a plain gold text tile.
// Every logo is its owner's trademark, used only to mark the user's own account.
import type { AccountKind, WalletType } from '../store/store';

export type InstGroup = 'bank' | 'invest';

export interface Institution {
  slug: string; name: string; color: string; text: string; textColor?: string; aliases?: string[]; logo?: string;
  /** Wealth account kind and picker group. */
  kind: AccountKind; group: InstGroup;
  /** Set when the institution can also be a spending source (wallet). */
  walletType?: WalletType;
  /** Shown in the wealth "Add account" picker. */
  wealth?: boolean;
}

const png = (slug: string) => `/institutions/${slug}.png`;
const jpg = (slug: string) => `/institutions/${slug}.jpg`;

export const INSTITUTIONS: Institution[] = [
  { slug: 'bri', name: 'BRI', kind: 'bank', group: 'bank', walletType: 'bank', wealth: true, color: '#00529C', text: 'BRI', aliases: ['bank rakyat indonesia', 'brimo', 'bank bri'], logo: png('bri') },
  { slug: 'jago', name: 'Bank Jago', kind: 'bank', group: 'bank', walletType: 'bank', wealth: true, color: '#FFC700', text: 'Jago', textColor: '#1D1D1B', aliases: ['jago'], logo: png('jago') },
  { slug: 'mandiri', name: 'Bank Mandiri', kind: 'bank', group: 'bank', walletType: 'bank', wealth: true, color: '#003D79', text: 'mandiri', aliases: ['mandiri', 'livin', 'livin by mandiri'], logo: png('mandiri') },
  { slug: 'seabank', name: 'SeaBank', kind: 'bank', group: 'bank', walletType: 'bank', wealth: true, color: '#EE4D2D', text: 'SeaBank', aliases: ['sea bank'], logo: png('seabank') },
  { slug: 'superbank', name: 'Superbank', kind: 'bank', group: 'bank', walletType: 'bank', wealth: true, color: '#C8F000', text: 'super bank', textColor: '#06343A', aliases: ['super bank'], logo: png('superbank') },
  { slug: 'gopay', name: 'GoPay', kind: 'ewallet', group: 'bank', walletType: 'ewallet', wealth: true, color: '#00AED6', text: 'GoPay', aliases: ['gojek', 'go pay'], logo: png('gopay') },
  { slug: 'linkaja', name: 'LinkAja', kind: 'ewallet', group: 'bank', walletType: 'ewallet', wealth: true, color: '#E82529', text: 'LinkAja', aliases: ['link aja'], logo: png('linkaja') },
  { slug: 'shopeepay', name: 'ShopeePay', kind: 'ewallet', group: 'bank', walletType: 'ewallet', color: '#EE4D2D', text: 'SPay', aliases: ['shopee', 'shopee pay', 'spay'], logo: jpg('shopeepay') },
  { slug: 'dana', name: 'DANA', kind: 'ewallet', group: 'bank', walletType: 'ewallet', color: '#108EE9', text: 'DANA', logo: jpg('dana') },
  { slug: 'bibit', name: 'Bibit', kind: 'fund', group: 'invest', wealth: true, color: '#00AB6B', text: 'Bibit', aliases: ['bibit reksadana'], logo: png('bibit') },
  { slug: 'ipot', name: 'IPOT', kind: 'broker', group: 'invest', wealth: true, color: '#1B2150', text: 'IPOT', aliases: ['indo premier', 'indopremier'], logo: png('ipot') },
  { slug: 'brights', name: 'Brights', kind: 'broker', group: 'invest', wealth: true, color: '#00529C', text: 'Brights', aliases: ['bri danareksa', 'brights bri'], logo: png('brights') },
  { slug: 'emas', name: 'Emas Digital', kind: 'gold', group: 'invest', wealth: true, color: '#D4A72C', text: 'Emas', textColor: '#3A2A00', aliases: ['emas', 'gold', 'digital gold', 'tabungan emas'] },
];

/** Institutions offered as spending sources. */
export const WALLET_INSTITUTIONS = INSTITUTIONS.filter((i) => i.walletType);

/** Match a name to an institution: exact name/slug/alias first, then "<name> …" / "<slug> …" / "<alias> …" prefix. */
export function institutionFor(name: string | undefined): Institution | undefined {
  const t = name?.trim().toLowerCase();
  if (!t) return undefined;
  return INSTITUTIONS.find((i) => i.name.toLowerCase() === t || i.slug === t || i.aliases?.includes(t))
    ?? INSTITUTIONS.find((i) => [i.name.toLowerCase(), i.slug, ...(i.aliases ?? [])].some((k) => t.startsWith(`${k} `)));
}
