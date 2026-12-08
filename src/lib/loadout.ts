export type SlotKey = 'character' | 'backpack' | 'pickaxe' | 'glider' | 'contrail';

export interface SlotConfig {
  key: SlotKey;
  label: string;
  schema: string;
  slot: string;
  prefix: string;
  backendType: string;
}

export interface LoadoutSlotEntry {
  slotTemplate: string;
  equippedItemId: string;
  itemCustomizations?: unknown[];
  [key: string]: unknown;
}

export interface LoadoutSchemaGroup {
  shuffleType?: string;
  loadoutSlots?: LoadoutSlotEntry[];
  [key: string]: unknown;
}

export type LoadoutsMap = Record<string, LoadoutSchemaGroup>;

export interface LockerResponse {
  activeLoadoutGroup?: {
    loadouts?: LoadoutsMap;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface EquippedSlotInfo {
  templateId: string;
  rawId: string;
  itemCustomizations: unknown[];
}

const SLOT_PREFIX = 'CosmeticLoadoutSlotTemplate:LoadoutSlot_';
const CHARACTER_SCHEMA = 'CosmeticLoadout:LoadoutSchema_Character';

export const SLOT_MAP: Record<SlotKey, SlotConfig> = {
  character: {
    key: 'character',
    label: 'Скин',
    schema: CHARACTER_SCHEMA,
    slot: `${SLOT_PREFIX}Character`,
    prefix: 'AthenaCharacter:',
    backendType: 'AthenaCharacter',
  },
  backpack: {
    key: 'backpack',
    label: 'Рюкзак',
    schema: CHARACTER_SCHEMA,
    slot: `${SLOT_PREFIX}Backpack`,
    prefix: 'AthenaBackpack:',
    backendType: 'AthenaBackpack',
  },
  pickaxe: {
    key: 'pickaxe',
    label: 'Кирка',
    schema: CHARACTER_SCHEMA,
    slot: `${SLOT_PREFIX}Pickaxe`,
    prefix: 'AthenaPickaxe:',
    backendType: 'AthenaPickaxe',
  },
  glider: {
    key: 'glider',
    label: 'Дельтаплан',
    schema: CHARACTER_SCHEMA,
    slot: `${SLOT_PREFIX}Glider`,
    prefix: 'AthenaGlider:',
    backendType: 'AthenaGlider',
  },
  contrail: {
    key: 'contrail',
    label: 'След',
    schema: CHARACTER_SCHEMA,
    slot: `${SLOT_PREFIX}SkyDiveContrail`,
    prefix: 'AthenaSkyDiveContrail:',
    backendType: 'AthenaSkyDiveContrail',
  },
};

export const SLOT_ORDER: SlotKey[] = ['character', 'backpack', 'pickaxe', 'glider', 'contrail'];

export function isValidSlotKey(value: unknown): value is SlotKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SLOT_MAP, value);
}

export function normalizeTemplateId(slotKey: SlotKey, itemId: string): string {
  const trimmed = itemId.trim();
  if (!trimmed) return '';
  if (trimmed.includes(':')) return trimmed;
  return `${SLOT_MAP[slotKey].prefix}${trimmed}`;
}

export function stripTemplatePrefix(templateId: string): string {
  const idx = templateId.indexOf(':');
  return idx >= 0 ? templateId.slice(idx + 1) : templateId;
}

export function setSlot(
  current: LockerResponse | null | undefined,
  slotKey: SlotKey,
  itemId: string | null,
  itemCustomizations: unknown[] = [],
): LoadoutsMap {
  const cfg = SLOT_MAP[slotKey];
  if (!cfg) {
    throw new Error(`Unknown slot: ${String(slotKey)}`);
  }

  const next: LoadoutsMap = structuredClone(current?.activeLoadoutGroup?.loadouts ?? {});
  const group: LoadoutSchemaGroup = next[cfg.schema] ?? { shuffleType: 'DISABLED', loadoutSlots: [] };
  const slots: LoadoutSlotEntry[] = Array.isArray(group.loadoutSlots) ? [...group.loadoutSlots] : [];
  const idx = slots.findIndex((s) => s.slotTemplate === cfg.slot);

  if (itemId === null) {
    group.loadoutSlots = slots.filter((s) => s.slotTemplate !== cfg.slot);
  } else if (idx >= 0) {
    slots[idx] = {
      ...slots[idx],
      equippedItemId: itemId,
      itemCustomizations: Array.isArray(itemCustomizations) ? itemCustomizations : [],
    };
    group.loadoutSlots = slots;
  } else {
    slots.push({
      slotTemplate: cfg.slot,
      equippedItemId: itemId,
      itemCustomizations: Array.isArray(itemCustomizations) ? itemCustomizations : [],
    });
    group.loadoutSlots = slots;
  }

  next[cfg.schema] = group;
  return next;
}

export function setMultipleSlots(
  current: LockerResponse | null | undefined,
  patch: Partial<Record<SlotKey, string | null | { itemId: string | null; itemCustomizations?: unknown[] }>>,
): LoadoutsMap {
  let draft: LockerResponse = {
    activeLoadoutGroup: {
      loadouts: structuredClone(current?.activeLoadoutGroup?.loadouts ?? {}),
    },
  };

  for (const key of SLOT_ORDER) {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
    const entry = patch[key];
    if (entry === undefined) continue;
    const itemId = typeof entry === 'object' && entry !== null ? entry.itemId : entry;
    const customizations = typeof entry === 'object' && entry !== null ? (entry.itemCustomizations ?? []) : [];
    const nextLoadouts = setSlot(draft, key, itemId, customizations);
    draft = { activeLoadoutGroup: { loadouts: nextLoadouts } };
  }

  return draft.activeLoadoutGroup?.loadouts ?? {};
}

export function extractEquippedFromLocker(
  lockerData: LockerResponse | null | undefined,
): Record<SlotKey, EquippedSlotInfo | null> {
  const result: Record<SlotKey, EquippedSlotInfo | null> = {
    character: null,
    backpack: null,
    pickaxe: null,
    glider: null,
    contrail: null,
  };

  const loadouts = lockerData?.activeLoadoutGroup?.loadouts;
  if (!loadouts) return result;

  for (const key of SLOT_ORDER) {
    const cfg = SLOT_MAP[key];
    const group = loadouts[cfg.schema];
    const slots = group?.loadoutSlots;
    if (!Array.isArray(slots)) continue;
    const found = slots.find((s) => s.slotTemplate === cfg.slot && typeof s.equippedItemId === 'string');
    if (found && found.equippedItemId) {
      result[key] = {
        templateId: found.equippedItemId,
        rawId: stripTemplatePrefix(found.equippedItemId),
        itemCustomizations: Array.isArray(found.itemCustomizations) ? found.itemCustomizations : [],
      };
    }
  }

  return result;
}

export function extractAthenaOwnedIds(profileData: unknown): string[] {
  if (!profileData || typeof profileData !== 'object') return [];
  const p = profileData as {
    profileChanges?: Array<{ profile?: { items?: Record<string, { templateId?: string }> } }>;
  };
  const items = p.profileChanges?.[0]?.profile?.items;
  if (!items || typeof items !== 'object') return [];

  const prefixes = new Set(Object.values(SLOT_MAP).map((s) => s.prefix));
  const out: string[] = [];
  for (const item of Object.values(items)) {
    const tid = item?.templateId;
    if (typeof tid !== 'string') continue;
    for (const prefix of prefixes) {
      if (tid.startsWith(prefix)) {
        out.push(tid);
        break;
      }
    }
  }
  return out;
}
