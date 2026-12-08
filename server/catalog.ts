import { SLOT_MAP, type SlotKey } from '../src/lib/loadout.ts';

export interface CosmeticVariantOption {
  tag: string;
  name: string;
  image: string;
}

export interface CosmeticVariantChannel {
  channel: string;
  type: string;
  options: CosmeticVariantOption[];
}

export interface CatalogItem {
  id: string;
  name: string;
  description: string;
  type: string;
  rarity: string;
  rarityDisplay: string;
  series: string | null;
  set: string | null;
  icon: string;
  featuredIcon: string;
  assetPath: string;
  variants: CosmeticVariantChannel[];
}

interface CacheEntry {
  items: CatalogItem[];
  byId: Map<string, CatalogItem>;
  fetchedAt: number;
}

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let cache: CacheEntry | null = null;
let inflight: Promise<CacheEntry> | null = null;

function mapApiCosmetic(c: Record<string, unknown>): CatalogItem | null {
  const id = typeof c.id === 'string' ? c.id : '';
  if (!id) return null;

  const typeObj = c.type as { backendValue?: string } | undefined;
  const rarityObj = c.rarity as { value?: string; displayValue?: string } | undefined;
  const seriesObj = c.series as { value?: string } | undefined;
  const setObj = c.set as { value?: string; text?: string } | undefined;
  const images = c.images as { smallIcon?: string; icon?: string; featured?: string } | undefined;

  const rawVariants = Array.isArray(c.variants) ? c.variants : [];
  const variants: CosmeticVariantChannel[] = rawVariants
    .map((v) => {
      const ch = v as {
        channel?: string;
        type?: string;
        options?: Array<{ tag?: string; name?: string; image?: string }>;
      };
      if (!ch.channel || !Array.isArray(ch.options) || ch.options.length === 0) return null;
      return {
        channel: ch.channel,
        type: ch.type || ch.channel,
        options: ch.options
          .filter((o) => typeof o.tag === 'string')
          .map((o) => ({
            tag: o.tag || '',
            name: o.name || o.tag || '',
            image: o.image || '',
          })),
      };
    })
    .filter((v): v is CosmeticVariantChannel => v !== null);

  return {
    id,
    name: typeof c.name === 'string' && c.name ? c.name : id,
    description: typeof c.description === 'string' ? c.description : '',
    type: typeObj?.backendValue || '',
    rarity: (rarityObj?.value || 'common').toLowerCase(),
    rarityDisplay: rarityObj?.displayValue || 'Обычная',
    series: seriesObj?.value || null,
    set: setObj?.value || setObj?.text || null,
    icon: images?.smallIcon || images?.icon || '',
    featuredIcon: images?.featured || images?.icon || images?.smallIcon || '',
    assetPath: typeof c.path === 'string' ? c.path : '',
    variants,
  };
}

export async function getCatalogCache(): Promise<CacheEntry> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) {
    return cache;
  }
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      let res = await fetch('https://fortnite-api.com/v2/cosmetics/br?language=ru&responseFlags=1');
      if (!res.ok) {
        res = await fetch('https://fortnite-api.com/v2/cosmetics/br?responseFlags=1');
      }
      if (!res.ok) {
        throw new Error(`Fortnite-API HTTP ${res.status}`);
      }
      const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
      const items: CatalogItem[] = [];
      const byId = new Map<string, CatalogItem>();

      for (const raw of json.data || []) {
        const mapped = mapApiCosmetic(raw);
        if (!mapped) continue;
        items.push(mapped);
        byId.set(mapped.id.toLowerCase(), mapped);
      }

      cache = { items, byId, fetchedAt: Date.now() };
      return cache;
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

export async function queryCatalog(params: {
  slot: SlotKey | 'emote';
  q?: string;
  rarity?: string;
  ownedRawIds?: Set<string> | null;
  limit?: number;
  offset?: number;
}): Promise<{ items: CatalogItem[]; total: number; rarities: string[] }> {
  const { items } = await getCatalogCache();
  const backendType = params.slot === 'emote' ? 'AthenaDance' : SLOT_MAP[params.slot].backendType;
  const query = (params.q || '').trim().toLowerCase();
  const rarityFilter = (params.rarity || '').trim().toLowerCase();

  const bySlot = items.filter((c) => c.type === backendType);
  const raritiesSet = new Set<string>();
  for (const item of bySlot) {
    if (item.rarity) raritiesSet.add(item.rarity);
  }

  const filtered = bySlot.filter((c) => {
    if (params.ownedRawIds && !params.ownedRawIds.has(c.id.toLowerCase())) {
      return false;
    }
    if (rarityFilter && rarityFilter !== 'all' && c.rarity !== rarityFilter) {
      return false;
    }
    if (!query) return true;
    return (
      c.name.toLowerCase().includes(query) ||
      c.id.toLowerCase().includes(query) ||
      (c.set ? c.set.toLowerCase().includes(query) : false)
    );
  });

  const offset = Math.max(0, params.offset || 0);
  const limit = Math.min(180, Math.max(12, params.limit || 72));

  return {
    items: filtered.slice(offset, offset + limit),
    total: filtered.length,
    rarities: [...raritiesSet],
  };
}

export async function resolveCatalogIds(rawIds: string[]): Promise<Record<string, CatalogItem>> {
  if (!rawIds.length) return {};
  const { byId } = await getCatalogCache();
  const result: Record<string, CatalogItem> = {};
  for (const rawId of rawIds) {
    const clean = rawId.includes(':') ? rawId.split(':').slice(1).join(':') : rawId;
    const found = byId.get(clean.toLowerCase());
    if (found) {
      result[clean] = found;
    }
  }
  return result;
}
