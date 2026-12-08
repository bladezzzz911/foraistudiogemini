import type { SlotKey } from '../lib/loadout.ts';

export interface SafeAccount {
  id: string;
  accountId: string;
  displayName: string;
  source: 'leveldb' | 'manual' | 'encrypted';
}

export interface AccountsMeta {
  accounts: SafeAccount[];
  hasDeploymentId: boolean;
  deploymentIdMasked: string;
  hybridBase: string;
  platform: string;
  leveldbDetected: boolean;
}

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
  assetPath?: string;
  variants: CosmeticVariantChannel[];
}

export type SwapCategory = SlotKey | 'emote';

export interface PakSwapPair {
  id: string;
  category: SwapCategory;
  donorId: string | null;
  targetId: string | null;
  enabled: boolean;
  note?: string;
}

export interface FortniteAesInfo {
  build: string;
  mainKey: string;
  dynamicKeys: Array<{ pakFilename: string; pakGuid: string; key: string }>;
}

export interface UtocHeaderInfo {
  file: string;
  sizeBytes: number;
  version: number;
  headerSize: number;
  entryCount: number;
  compressedBlockEntryCount: number;
  compressionMethodNameCount: number;
  directoryIndexSize: number;
  containerFlags: number;
  encrypted: boolean;
  signed?: boolean;
  indexed: boolean;
  hasDynamicKey: boolean;
  encryptionKeyGuid: string;
}

export interface DotnetStatus {
  installed: boolean;
  hasNet10: boolean;
  sdks: string[];
}

export interface PaksInspectionResult {
  platform: string;
  detectedInstallDir: string | null;
  paksDir: string | null;
  paksExists: boolean;
  oodleDllPath: string | null;
  utocCount: number;
  ucasCount: number;
  utocSamples: UtocHeaderInfo[];
  dotnet?: DotnetStatus;
  error?: string;
}

export interface ContainerDetail {
  name: string;
  tocVersion: string;
  flags: string;
  blockSize: number;
  methods: string[];
  containerHeaderVersion?: string;
}

export interface AssetScanEntry {
  id: string;
  found: boolean;
  path?: string;
  vfs?: string;
  size: number;
  offset: number;
  compression?: string;
  encrypted: boolean;
  chunkId?: string;
  blockCount: number;
  compressedBytes: number;
  exports: string[];
  nameMap?: string[];
  importCount?: number;
  exportsJson?: string;
  error?: string;
}

export interface Cue4ScanResult {
  ok: boolean;
  cliVersion?: number;
  game?: string;
  mountedVfsCount?: number;
  totalFiles?: number;
  oodleReady?: boolean;
  mappingsLoaded?: boolean;
  mappingsFile?: string;
  mappingsError?: string;
  containers?: ContainerDetail[];
  assets?: AssetScanEntry[];
  error?: string;
}

export interface EquippedSlotDetail {
  templateId: string;
  rawId: string;
  itemCustomizations: unknown[];
  name: string;
  icon: string;
  rarity: string;
}

export type EquippedMap = Record<SlotKey, EquippedSlotDetail | null>;

export interface LockerPreset {
  id: string;
  name: string;
  createdAt: string;
  slots: Partial<Record<SlotKey, string | null>>;
}

export const RARITY_LABELS_RU: Record<string, string> = {
  legendary: 'Легендарная',
  epic: 'Эпическая',
  rare: 'Редкая',
  uncommon: 'Необычная',
  common: 'Обычная',
  marvel: 'Marvel',
  dc: 'DC',
  icon: 'Звёздная серия',
  starwars: 'Звёздные войны',
  gaming: 'Игровая серия',
  dark: 'Тёмная серия',
  frozen: 'Морозная серия',
  lava: 'Лавовая серия',
  shadow: 'Теневая серия',
  slurp: 'Нектарная серия',
};

export const RARITY_BAR_CLASS: Record<string, string> = {
  legendary: 'bg-amber-400',
  epic: 'bg-violet-400',
  rare: 'bg-sky-400',
  uncommon: 'bg-emerald-400',
  common: 'bg-slate-500',
  marvel: 'bg-red-500',
  dc: 'bg-blue-500',
  icon: 'bg-cyan-300',
  starwars: 'bg-yellow-400',
  gaming: 'bg-indigo-400',
  dark: 'bg-fuchsia-500',
  frozen: 'bg-sky-200',
  lava: 'bg-orange-500',
  shadow: 'bg-zinc-400',
  slurp: 'bg-teal-400',
};
