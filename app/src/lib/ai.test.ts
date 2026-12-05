import { afterEach, describe, expect, it, vi } from 'vitest';
import { scanReceipt, type AiCtx } from './ai';

const ctx: AiCtx = { lang: 'id', currency: 'IDR', today: '2026-12-05', categories: [], wallets: [] };
const photo = (bytes: number) => new File([new Uint8Array(bytes)], 'r.heic', { type: 'image/heic' });

afterEach(() => vi.unstubAllGlobals());

// Node has no createImageBitmap, which is the "browser cannot decode this photo" path.
describe('scanReceipt with a photo that cannot be downscaled', () => {
  it('reports too_large before uploading when base64 would exceed the 4.5 MB request limit', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    await expect(scanReceipt(photo(3_500_000), ctx)).rejects.toMatchObject({ code: 'too_large' });
    expect(f).not.toHaveBeenCalled();
  });

  it('uploads a photo that fits', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"drafts":[]}')));
    await expect(scanReceipt(photo(1_000), ctx)).resolves.toEqual([]);
  });
});
