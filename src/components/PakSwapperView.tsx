import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  FolderSearch,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Copy,
  Check,
  X,
} from 'lucide-react';
import type {
  AssetScanEntry,
  CatalogItem,
  Cue4ScanResult,
  FortniteAesInfo,
  PakSwapPair,
  PaksInspectionResult,
  SwapCategory,
} from '../types/locker.ts';
import { CosmeticThumb } from './CosmeticThumb.tsx';

const SWAP_PAIRS_KEY = 'ezfn_pak_swap_pairs_v2';

const CATEGORY_LABELS: Record<SwapCategory, string> = {
  character: 'Скин',
  pickaxe: 'Кирка',
  backpack: 'Рюкзак',
  emote: 'Эмоция',
  glider: 'Дельтаплан',
  contrail: 'След',
};

const DEFAULT_PAIRS: PakSwapPair[] = [
  {
    id: 'pair-skin-1',
    category: 'character',
    donorId: 'CID_A_310_Athena_Commando_F_ScholarFestive',
    targetId: 'Character_MirageHike',
    enabled: true,
  },
  {
    id: 'pair-pickaxe-1',
    category: 'pickaxe',
    donorId: 'Pickaxe_ID_STW001_Tier_1',
    targetId: 'Pickaxe_ID_179_StarWand',
    enabled: true,
  },
  {
    id: 'pair-backpack-1',
    category: 'backpack',
    donorId: 'Backpack_AlmondSplash',
    targetId: 'Backpack_FNCS_S38',
    enabled: true,
  },
  {
    id: 'pair-emote-1',
    category: 'emote',
    donorId: 'EID_Custodial',
    targetId: 'EID_GasStation_104FQ',
    enabled: true,
  },
  {
    id: 'pair-emote-2',
    category: 'emote',
    donorId: 'EID_AssassinSalute',
    targetId: 'EID_JanuaryBop',
    enabled: true,
  },
  {
    id: 'pair-emote-3',
    category: 'emote',
    donorId: 'EID_KungFuShadowBoxing',
    targetId: 'EID_SandwichBop',
    enabled: true,
  },
  {
    id: 'pair-emote-4',
    category: 'emote',
    donorId: 'EID_SingAlong',
    targetId: 'EID_HotStuff',
    enabled: true,
  },
];

interface PickerTarget {
  pairId: string;
  role: 'donor' | 'target';
  category: SwapCategory;
}

export function PakSwapperView() {
  const [pairs, setPairs] = useState<PakSwapPair[]>(() => {
    try {
      const raw = localStorage.getItem(SWAP_PAIRS_KEY);
      return raw ? (JSON.parse(raw) as PakSwapPair[]) : DEFAULT_PAIRS;
    } catch {
      return DEFAULT_PAIRS;
    }
  });

  const [resolvedMap, setResolvedMap] = useState<Record<string, CatalogItem>>({});
  const [aes, setAes] = useState<FortniteAesInfo | null>(null);
  const [aesError, setAesError] = useState<string | null>(null);

  const [paksDirInput, setPaksDirInput] = useState('');
  const [inspection, setInspection] = useState<PaksInspectionResult | null>(null);
  const [inspecting, setInspecting] = useState(false);

  const [scanningAssets, setScanningAssets] = useState(false);
  const [scanResult, setScanResult] = useState<Cue4ScanResult | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);

  const [picker, setPicker] = useState<PickerTarget | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerItems, setPickerItems] = useState<CatalogItem[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(SWAP_PAIRS_KEY, JSON.stringify(pairs));
    } catch {
      // Ignore storage error
    }
  }, [pairs]);

  const allIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of pairs) {
      if (p.donorId) ids.add(p.donorId);
      if (p.targetId) ids.add(p.targetId);
    }
    return [...ids];
  }, [pairs]);

  const resolvePairs = useCallback(async () => {
    if (!allIds.length) return;
    try {
      const res = await fetch('/api/catalog/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: allIds }),
      });
      const data = (await res.json()) as { items?: Record<string, CatalogItem> };
      if (data.items) setResolvedMap(data.items);
    } catch {
      // Ignore resolve error
    }
  }, [allIds]);

  useEffect(() => {
    resolvePairs();
  }, [resolvePairs]);

  const loadAes = useCallback(async () => {
    setAesError(null);
    try {
      const res = await fetch('/api/pak/aes');
      const data = (await res.json()) as FortniteAesInfo & { error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAes(data);
    } catch (err) {
      setAesError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const runInspect = useCallback(async (customDir?: string) => {
    setInspecting(true);
    try {
      const res = await fetch('/api/pak/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paksDir: customDir ?? '' }),
      });
      const data = (await res.json()) as PaksInspectionResult;
      setInspection(data);
      if (data.paksDir && !customDir) {
        setPaksDirInput(data.paksDir);
      }
    } finally {
      setInspecting(false);
    }
  }, []);

  useEffect(() => {
    loadAes();
    runInspect();
  }, [loadAes, runInspect]);

  const scanMap = useMemo(() => {
    const map = new Map<string, AssetScanEntry>();
    for (const a of scanResult?.assets || []) {
      map.set(a.id.toLowerCase(), a);
    }
    return map;
  }, [scanResult]);

  const runAssetScan = useCallback(async () => {
    setScanningAssets(true);
    setScanError(null);
    try {
      const res = await fetch('/api/pak/scan-assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paksDir: paksDirInput, assetIds: allIds }),
      });
      const data = (await res.json()) as Cue4ScanResult;
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setScanResult(data);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : String(err));
    } finally {
      setScanningAssets(false);
    }
  }, [paksDirInput, allIds]);

  useEffect(() => {
    if (!picker) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setPickerLoading(true);
      try {
        const params = new URLSearchParams({
          slot: picker.category,
          q: pickerQuery,
          limit: '48',
        });
        const res = await fetch(`/api/catalog?${params.toString()}`);
        const data = (await res.json()) as { items?: CatalogItem[] };
        if (!cancelled) setPickerItems(data.items || []);
      } finally {
        if (!cancelled) setPickerLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [picker, pickerQuery]);

  const addPair = (category: SwapCategory) => {
    setPairs((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        category,
        donorId: null,
        targetId: null,
        enabled: false,
      },
    ]);
  };

  const assignPickerItem = (itemId: string) => {
    if (!picker) return;
    setPairs((prev) =>
      prev.map((p) => {
        if (p.id !== picker.pairId) return p;
        const updated =
          picker.role === 'donor' ? { ...p, donorId: itemId } : { ...p, targetId: itemId };
        if (updated.donorId && updated.targetId) {
          updated.enabled = true;
          updated.note = undefined;
        }
        return updated;
      }),
    );
    setPicker(null);
    setPickerQuery('');
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
      {/* Left Rail: Windows Content\Paks & AES 44.00 Diagnostics */}
      <aside className="lg:w-[340px] xl:w-[360px] shrink-0 border-b lg:border-b-0 lg:border-r border-[#262F3F] bg-[#11151D] overflow-y-auto p-4 space-y-5">
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Папка Fortnite Paks
            </h2>
            <span className="text-[11px] font-mono text-slate-500">
              {inspection?.platform === 'win32' ? 'Windows' : inspection?.platform || '...'}
            </span>
          </div>

          <div className="space-y-2">
            <input
              type="text"
              value={paksDirInput}
              onChange={(e) => setPaksDirInput(e.target.value)}
              placeholder="C:\Program Files\Epic Games\Fortnite\FortniteGame\Content\Paks"
              className="w-full px-3 py-2 text-xs font-mono bg-[#0D1015] border border-[#262F3F] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
            />
            <button
              type="button"
              onClick={() => runInspect(paksDirInput)}
              disabled={inspecting}
              className="w-full h-9 px-3 flex items-center justify-center gap-2 text-xs font-medium text-slate-100 bg-[#1B212D] hover:bg-[#232B3A] border border-[#262F3F] rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <FolderSearch size={14} className="text-[#38BDF8]" />
              <span>{inspecting ? 'Сканирование...' : 'Проверить Paks и .utoc'}</span>
            </button>
          </div>

          {inspection && (
            <div className="p-3 bg-[#141821] border border-[#262F3F] rounded-md space-y-1.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Paks найдена:</span>
                <span className={`font-mono ${inspection.paksExists ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {inspection.paksExists ? 'Да' : inspection.platform === 'win32' ? 'Нет' : 'Только на Windows'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Файлы .utoc / .ucas:</span>
                <span className="font-mono text-slate-200">
                  {inspection.utocCount} / {inspection.ucasCount}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Oodle DLL:</span>
                <span className={`font-mono ${inspection.oodleDllPath ? 'text-emerald-300' : 'text-slate-500'}`}>
                  {inspection.oodleDllPath ? 'В Win64' : 'Скачает CUE4Parse'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">.NET 10 SDK:</span>
                <span className={`font-mono ${inspection.dotnet?.hasNet10 ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {inspection.dotnet?.hasNet10
                    ? 'Готов'
                    : inspection.dotnet?.installed
                      ? `Есть ${inspection.dotnet.sdks[0]?.split(' ')[0]}`
                      : 'Нет'}
                </span>
              </div>
              {inspection.error && (
                <p className="pt-1 text-[11px] text-rose-300">{inspection.error}</p>
              )}
            </div>
          )}

          {inspection && inspection.utocSamples.length > 0 && (
            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
              {inspection.utocSamples.map((u) => (
                <div
                  key={u.file}
                  className="px-2.5 py-2 bg-[#141821] border border-[#262F3F] rounded text-[11px] font-mono space-y-0.5"
                >
                  <div className="text-slate-200 truncate">{u.file}</div>
                  <div className="text-slate-400">
                    v{u.version} · {u.entryCount} chunks · {u.encrypted ? 'AES' : 'Plain'}
                    {u.signed ? ' · Signed' : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-2.5 pt-4 border-t border-[#262F3F]">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <KeyRound size={12} className="text-[#38BDF8]" />
              <span>Ключи AES (Fortnite-API)</span>
            </h2>
            <button
              type="button"
              onClick={loadAes}
              className="p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
              aria-label="Обновить AES ключи"
            >
              <RefreshCw size={12} />
            </button>
          </div>

          {aesError ? (
            <div className="p-2.5 text-xs text-rose-300 bg-rose-950/40 border border-rose-800/60 rounded">
              {aesError}
            </div>
          ) : aes ? (
            <div className="p-3 bg-[#141821] border border-[#262F3F] rounded-md space-y-2 text-[11px] font-mono">
              <div className="text-slate-300 truncate">{aes.build}</div>
              <div>
                <div className="text-slate-500">Main Key:</div>
                <div className="text-slate-200 break-all">{aes.mainKey || '—'}</div>
              </div>
              <div className="text-slate-400">
                Dynamic Keys: {aes.dynamicKeys.length} шт.
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-500">Загрузка ключей…</div>
          )}
        </section>
      </aside>

      {/* Main Content: Donor -> Target Swapper Queue */}
      <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <div className="shrink-0 border-b border-[#262F3F] bg-[#0D1015] px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">
              Пары замен для каток (Донор → Цель)
            </h2>
            <p className="text-xs text-slate-400">
              Донор должен реально быть на аккаунте и надет в лобби. Загружены твои пары для патча 44.00.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={scanningAssets || !allIds.length}
              onClick={runAssetScan}
              className="h-8 px-3 flex items-center gap-1.5 text-xs font-semibold text-[#0B0F17] bg-[#38BDF8] hover:bg-[#7DD3FC] disabled:opacity-50 rounded-md whitespace-nowrap cursor-pointer"
            >
              <RefreshCw size={13} className={scanningAssets ? 'animate-spin' : ''} />
              <span>{scanningAssets ? 'Монтирую Paks…' : 'Сканировать ассеты (CUE4Parse)'}</span>
            </button>
            <button
              type="button"
              onClick={() => addPair('character')}
              className="h-8 px-3 flex items-center gap-1.5 text-xs font-medium text-slate-200 bg-[#1B212D] hover:bg-[#232B3A] border border-[#262F3F] rounded-md whitespace-nowrap cursor-pointer"
            >
              <Plus size={13} className="text-[#38BDF8]" />
              <span>Скин</span>
            </button>
            <button
              type="button"
              onClick={() => addPair('emote')}
              className="h-8 px-3 flex items-center gap-1.5 text-xs font-medium text-slate-200 bg-[#1B212D] hover:bg-[#232B3A] border border-[#262F3F] rounded-md whitespace-nowrap cursor-pointer"
            >
              <Plus size={13} className="text-[#38BDF8]" />
              <span>Эмоция</span>
            </button>
            <button
              type="button"
              onClick={() => setPairs(DEFAULT_PAIRS)}
              className="h-8 px-3 flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 bg-[#141821] border border-[#262F3F] rounded-md whitespace-nowrap cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Сбросить</span>
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 lg:p-6 space-y-3">
          <div className="p-3.5 bg-[#141821] border border-[#262F3F] rounded-md text-xs text-slate-300 leading-relaxed space-y-1.5">
            <div>
              Для монтирования Fortnite 44.00 (<span className="font-mono text-slate-100">.utoc v11</span> +{' '}
              <span className="font-mono text-slate-100">CUE4Parse 1.2.2.202612</span>) нужен{' '}
              <span className="font-mono text-slate-100">.NET 10 SDK</span>. Если ещё не установлен, выполни в PowerShell:{' '}
              <span className="font-mono text-[#38BDF8]">winget install Microsoft.DotNet.SDK.10</span>
            </div>
            {scanResult && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="text-[11px] font-mono text-emerald-300">
                  CLI v{scanResult.cliVersion ?? 1} · {scanResult.mountedVfsCount} архивов ({scanResult.totalFiles} файлов) · Oodle:{' '}
                  {scanResult.oodleReady ? 'OK' : 'нет'} · Usmap:{' '}
                  {scanResult.mappingsLoaded ? 'OK' : 'нет'}
                  {scanResult.containers?.[0] &&
                    ` · ${scanResult.containers[0].name} [${scanResult.containers[0].flags}]`}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(JSON.stringify(scanResult, null, 2));
                    setCopiedReport(true);
                    setTimeout(() => setCopiedReport(false), 2000);
                  }}
                  className="px-2.5 py-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-200 bg-[#1B212D] hover:bg-[#232B3A] border border-[#262F3F] rounded cursor-pointer"
                >
                  {copiedReport ? <Check size={12} className="text-emerald-300" /> : <Copy size={12} />}
                  <span>{copiedReport ? 'Скопировано' : 'Скопировать отчёт скана'}</span>
                </button>
              </div>
            )}
            {scanError && (
              <div className="text-[11px] text-rose-300">{scanError}</div>
            )}
          </div>

          <div className="space-y-2.5">
            {pairs.map((pair) => {
              const donor = pair.donorId ? resolvedMap[pair.donorId] : undefined;
              const target = pair.targetId ? resolvedMap[pair.targetId] : undefined;
              const donorScan = pair.donorId ? scanMap.get(pair.donorId.toLowerCase()) : undefined;
              const targetScan = pair.targetId ? scanMap.get(pair.targetId.toLowerCase()) : undefined;

              return (
                <div
                  key={pair.id}
                  className="p-3.5 bg-[#141821] border border-[#262F3F] rounded-md space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-xs">
                      <select
                        value={pair.category}
                        onChange={(e) => {
                          const cat = e.target.value as SwapCategory;
                          setPairs((prev) =>
                            prev.map((x) =>
                              x.id === pair.id
                                ? { ...x, category: cat, donorId: null, targetId: null, enabled: false }
                                : x,
                            ),
                          );
                        }}
                        className="px-2 py-1 text-xs bg-[#0D1015] border border-[#262F3F] rounded text-slate-200 focus:outline-none focus:border-[#38BDF8]"
                      >
                        {(Object.keys(CATEGORY_LABELS) as SwapCategory[]).map((c) => (
                          <option key={c} value={c}>
                            {CATEGORY_LABELS[c]}
                          </option>
                        ))}
                      </select>

                      {pair.note && <span className="text-amber-300">{pair.note}</span>}
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={pair.enabled}
                          disabled={!pair.donorId || !pair.targetId}
                          onChange={(e) =>
                            setPairs((prev) =>
                              prev.map((x) => (x.id === pair.id ? { ...x, enabled: e.target.checked } : x)),
                            )
                          }
                          className="accent-[#38BDF8]"
                        />
                        <span>Активно</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setPairs((prev) => prev.filter((x) => x.id !== pair.id))}
                        className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                        aria-label="Удалить пару"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                    {/* Donor Slot */}
                    <button
                      type="button"
                      onClick={() => setPicker({ pairId: pair.id, role: 'donor', category: pair.category })}
                      className="flex items-center gap-3 p-2.5 bg-[#0D1015] hover:bg-[#181E29] border border-[#262F3F] rounded-md text-left transition-colors cursor-pointer min-w-0"
                    >
                      <CosmeticThumb
                        src={donor?.icon}
                        alt={donor?.name || 'Донор'}
                        className="w-11 h-11 rounded bg-[#141821] p-1"
                        iconSize={16}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] uppercase tracking-wider text-slate-500">
                          Донор (есть у тебя)
                        </div>
                        <div className="text-xs font-medium text-slate-100 truncate">
                          {donor?.name || pair.donorId || 'Выбрать донора…'}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate">
                          {pair.donorId || '—'}
                        </div>
                      </div>
                    </button>

                    <div className="hidden md:flex items-center justify-center text-slate-500 px-1">
                      <ArrowRight size={16} />
                    </div>

                    {/* Target Slot */}
                    <button
                      type="button"
                      onClick={() => setPicker({ pairId: pair.id, role: 'target', category: pair.category })}
                      className="flex items-center gap-3 p-2.5 bg-[#0D1015] hover:bg-[#181E29] border border-[#262F3F] rounded-md text-left transition-colors cursor-pointer min-w-0"
                    >
                      <CosmeticThumb
                        src={target?.icon}
                        alt={target?.name || 'Цель'}
                        className="w-11 h-11 rounded bg-[#141821] p-1"
                        iconSize={16}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] uppercase tracking-wider text-[#38BDF8]">
                          Цель (будет в игре)
                        </div>
                        <div className="text-xs font-medium text-slate-100 truncate">
                          {target?.name || pair.targetId || 'Выбрать цель…'}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate">
                          {pair.targetId || '—'}
                        </div>
                      </div>
                    </button>
                  </div>

                  {(donor?.assetPath || target?.assetPath || donorScan || targetScan) && (
                    <div className="pt-1.5 border-t border-[#262F3F]/60 text-[10px] font-mono text-slate-500 space-y-0.5">
                      {donor?.assetPath && <div className="truncate">SRC: {donor.assetPath}</div>}
                      {target?.assetPath && <div className="truncate">DST: {target.assetPath}</div>}
                      {donorScan && (
                        <div className={donorScan.found ? 'text-emerald-400' : 'text-rose-400'}>
                          SRC PAK:{' '}
                          {donorScan.found
                            ? `${donorScan.vfs} · ${donorScan.size} B (сжато ${donorScan.compressedBytes} B, ${donorScan.compression})`
                            : 'Не найден локально (On-Demand?)'}
                        </div>
                      )}
                      {targetScan && (
                        <div className={targetScan.found ? 'text-sky-400' : 'text-rose-400'}>
                          DST PAK:{' '}
                          {targetScan.found
                            ? `${targetScan.vfs} · ${targetScan.size} B (сжато ${targetScan.compressedBytes} B, ${targetScan.compression})`
                            : 'Не найден локально (On-Demand?)'}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </main>

      {/* Cosmetic Picker Modal */}
      {picker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-2xl border border-[#262F3F] bg-[#141821] rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#262F3F]">
              <h3 className="text-sm font-semibold text-slate-100">
                {picker.role === 'donor' ? 'Выбор донора' : 'Выбор целевого предмета'} ·{' '}
                {CATEGORY_LABELS[picker.category]}
              </h3>
              <button
                type="button"
                onClick={() => setPicker(null)}
                className="p-1 text-slate-400 hover:text-slate-100 cursor-pointer"
                aria-label="Закрыть"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 border-b border-[#262F3F]">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  autoFocus
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Поиск по названию или ID..."
                  className="w-full h-9 pl-8 pr-3 text-xs bg-[#0D1015] border border-[#262F3F] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {pickerLoading ? (
                <div className="py-12 text-center text-xs text-slate-400">Поиск…</div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {pickerItems.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => assignPickerItem(it.id)}
                      className="flex items-center gap-2.5 p-2 bg-[#0D1015] hover:bg-[#1B212D] border border-[#262F3F] hover:border-[#38BDF8]/60 rounded-md text-left transition-colors cursor-pointer min-w-0"
                    >
                      <CosmeticThumb src={it.icon} alt={it.name} className="w-10 h-10 rounded" iconSize={16} />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-slate-100 truncate">{it.name}</div>
                        <div className="text-[10px] font-mono text-slate-500 truncate">{it.id}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
