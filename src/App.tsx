import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  RefreshCw,
  UserPlus,
  Settings2,
  BookmarkPlus,
  Trash2,
  X,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  Eraser,
  ArrowRight,
  Layers,
} from 'lucide-react';
import {
  SLOT_MAP,
  SLOT_ORDER,
  normalizeTemplateId,
  type SlotKey,
} from './lib/loadout.ts';
import {
  RARITY_BAR_CLASS,
  RARITY_LABELS_RU,
  type AccountsMeta,
  type CatalogItem,
  type EquippedMap,
  type LockerPreset,
} from './types/locker.ts';
import { CosmeticThumb } from './components/CosmeticThumb.tsx';
import {
  ConfigModal,
  ImportAccountModal,
  VariantPickerModal,
} from './components/Modals.tsx';
import { PakSwapperView } from './components/PakSwapperView.tsx';

const PRESETS_STORAGE_KEY = 'ezfn_locker_presets_v1';

const EMPTY_EQUIPPED: EquippedMap = {
  character: null,
  backpack: null,
  pickaxe: null,
  glider: null,
  contrail: null,
};

const SLOT_PLURAL_RU: Record<SlotKey, string> = {
  character: 'Скины',
  backpack: 'Рюкзаки',
  pickaxe: 'Кирки',
  glider: 'Дельтапланы',
  contrail: 'Следы падения',
};

export default function App() {
  const [viewTab, setViewTab] = useState<'locker' | 'pak'>('pak');
  const [meta, setMeta] = useState<AccountsMeta | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [activeSlot, setActiveSlot] = useState<SlotKey>('character');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [rarityFilter, setRarityFilter] = useState('all');
  const [rarities, setRarities] = useState<string[]>([]);
  const [ownedOnly, setOwnedOnly] = useState(false);

  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [equipped, setEquipped] = useState<EquippedMap>(EMPTY_EQUIPPED);
  const [ownedTemplateIds, setOwnedTemplateIds] = useState<string[]>([]);
  const [manualId, setManualId] = useState('');
  const [presetName, setPresetName] = useState('');
  const [presets, setPresets] = useState<LockerPreset[]>(() => {
    try {
      const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as LockerPreset[]) : [];
    } catch {
      return [];
    }
  });

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusLine, setStatusLine] = useState<string>('Инициализация...');
  const [statusTone, setStatusTone] = useState<'neutral' | 'ok' | 'error'>('neutral');
  const [rawLog, setRawLog] = useState<unknown>(null);
  const [logExpanded, setLogExpanded] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [variantItem, setVariantItem] = useState<CatalogItem | null>(null);

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery), 220);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Persist presets locally
  useEffect(() => {
    try {
      localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
    } catch {
      // Ignore storage quota errors
    }
  }, [presets]);

  const setNotice = useCallback(
    (msg: string, tone: 'neutral' | 'ok' | 'error', payload?: unknown) => {
      setStatusLine(msg);
      setStatusTone(tone);
      if (payload !== undefined) setRawLog(payload);
    },
    [],
  );

  const loadAccounts = useCallback(async () => {
    const res = await fetch('/api/accounts');
    const data = (await res.json()) as AccountsMeta;
    setMeta(data);
    setSelectedAccountId((prev) => {
      if (prev && data.accounts.some((a) => a.accountId === prev)) return prev;
      return data.accounts[0]?.accountId || '';
    });
    if (!data.accounts.length) {
      setNotice(
        data.leveldbDetected
          ? 'В LevelDB Hybrid пока нет аккаунтов — войди в EZFN Hybrid или импортируй вручную'
          : 'Аккаунт не подключён — импортируй данные Hybrid для чтения и записи локера',
        'neutral',
        data,
      );
    } else {
      setNotice(`Найдено аккаунтов: ${data.accounts.length}`, 'ok', data);
    }
  }, [setNotice]);

  useEffect(() => {
    loadAccounts().catch((err) => {
      setNotice(err instanceof Error ? err.message : String(err), 'error');
    });
  }, [loadAccounts, setNotice]);

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const params = new URLSearchParams({
        slot: activeSlot,
        q: debouncedQuery,
        rarity: rarityFilter,
        limit: '96',
      });
      if (ownedOnly && ownedTemplateIds.length > 0) {
        const prefix = SLOT_MAP[activeSlot].prefix;
        const slotOwned = ownedTemplateIds.filter((id) => id.startsWith(prefix)).slice(0, 400);
        if (slotOwned.length > 0) {
          params.set('ownedIds', slotOwned.join(','));
        }
      }

      const res = await fetch(`/api/catalog?${params.toString()}`);
      const data = (await res.json()) as {
        items?: CatalogItem[];
        total?: number;
        rarities?: string[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setCatalog(data.items || []);
      setCatalogTotal(data.total || 0);
      if (Array.isArray(data.rarities)) {
        setRarities(data.rarities);
      }
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : String(err));
    } finally {
      setCatalogLoading(false);
    }
  }, [activeSlot, debouncedQuery, rarityFilter, ownedOnly, ownedTemplateIds]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const handleCheckState = useCallback(async () => {
    if (!selectedAccountId) {
      setImportOpen(true);
      return;
    }
    setBusyAction('state');
    try {
      const res = await fetch(`/api/state?accountId=${encodeURIComponent(selectedAccountId)}`);
      const data = (await res.json()) as {
        mode?: string;
        equipped?: EquippedMap;
        ownedTemplateIds?: string[];
        note?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      if (data.equipped) {
        setEquipped(data.equipped);
      }
      if (Array.isArray(data.ownedTemplateIds)) {
        setOwnedTemplateIds(data.ownedTemplateIds);
      }
      setNotice(
        data.mode === 'locker-v4'
          ? 'Локер синхронизирован с EZFN Hybrid'
          : data.note || 'Загружен профиль Athena MCP',
        'ok',
        data,
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err), 'error', {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyAction(null);
    }
  }, [selectedAccountId, setNotice]);

  const handleEquip = useCallback(
    async (
      slotKey: SlotKey,
      rawOrFullId: string | null,
      itemCustomizations: unknown[] = [],
      displayTitle?: string,
    ) => {
      if (!selectedAccountId) {
        setNotice('Сначала выбери или импортируй аккаунт', 'error');
        setImportOpen(true);
        return;
      }

      const itemId = rawOrFullId === null ? null : normalizeTemplateId(slotKey, rawOrFullId);
      setBusyAction(`equip:${slotKey}`);
      try {
        const res = await fetch('/api/equip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accountId: selectedAccountId,
            slot: slotKey,
            itemId,
            itemCustomizations,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          equipped?: EquippedMap;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        if (data.equipped) {
          setEquipped(data.equipped);
        }
        setNotice(
          itemId === null
            ? `Слот «${SLOT_MAP[slotKey].label}» очищен`
            : `Экипировано в «${SLOT_MAP[slotKey].label}»: ${displayTitle || itemId}`,
          'ok',
          data,
        );
      } catch (err) {
        setNotice(err instanceof Error ? err.message : String(err), 'error', {
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setBusyAction(null);
      }
    },
    [selectedAccountId, setNotice],
  );

  const handleBatchEquip = useCallback(
    async (slotsPatch: Partial<Record<SlotKey, string | null>>, label: string) => {
      if (!selectedAccountId) {
        setNotice('Сначала выбери или импортируй аккаунт', 'error');
        setImportOpen(true);
        return;
      }
      setBusyAction('batch');
      try {
        const res = await fetch('/api/equip-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accountId: selectedAccountId, slots: slotsPatch }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          equipped?: EquippedMap;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        if (data.equipped) setEquipped(data.equipped);
        setNotice(label, 'ok', data);
      } catch (err) {
        setNotice(err instanceof Error ? err.message : String(err), 'error', {
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setBusyAction(null);
      }
    },
    [selectedAccountId, setNotice],
  );

  const handleSavePreset = () => {
    const title = presetName.trim() || `Пресет ${presets.length + 1}`;
    const slots: Partial<Record<SlotKey, string | null>> = {};
    for (const key of SLOT_ORDER) {
      slots[key] = equipped[key]?.templateId ?? null;
    }
    const next: LockerPreset = {
      id: crypto.randomUUID(),
      name: title,
      createdAt: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
      slots,
    };
    setPresets((prev) => [next, ...prev]);
    setPresetName('');
    setNotice(`Пресет «${title}» сохранён локально`, 'ok');
  };

  const equippedIdsBySlot = useMemo(() => {
    const map = new Map<SlotKey, string>();
    for (const key of SLOT_ORDER) {
      const eq = equipped[key];
      if (eq) map.set(key, eq.rawId.toLowerCase());
    }
    return map;
  }, [equipped]);

  const sortedRarities = useMemo(() => {
    const order = ['legendary', 'epic', 'rare', 'uncommon', 'common'];
    return [...rarities].sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [rarities]);

  return (
    <div className="h-screen flex flex-col bg-[#0D1015] text-slate-100 overflow-hidden">
      {/* Top Bar */}
      <header className="h-14 shrink-0 border-b border-[#262F3F] bg-[#141821] px-4 lg:px-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <h1 className="font-display text-base sm:text-lg font-semibold tracking-tight text-slate-100 whitespace-nowrap">
            EZFN Hybrid Locker
          </h1>
          <div className="flex items-center gap-1 p-1 bg-[#0D1015] border border-[#262F3F] rounded-md shrink-0">
            <button
              type="button"
              onClick={() => setViewTab('pak')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                viewTab === 'pak' ? 'bg-[#1B212D] text-[#38BDF8]' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Pak Swapper (Катки)
            </button>
            <button
              type="button"
              onClick={() => setViewTab('locker')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                viewTab === 'locker' ? 'bg-[#1B212D] text-[#38BDF8]' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Hybrid Локер
            </button>
          </div>
          <span className="hidden xl:inline text-xs font-mono text-slate-400 truncate">
            Fortnite 44.00 · {meta?.hasDeploymentId ? `EOS ${meta.deploymentIdMasked}` : 'EOS ID не задан'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            value={selectedAccountId}
            onChange={(e) => setSelectedAccountId(e.target.value)}
            aria-label="Аккаунт Epic"
            className="h-9 max-w-[190px] sm:max-w-[240px] px-3 text-xs bg-[#0D1015] border border-[#262F3F] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
          >
            {!meta?.accounts.length ? (
              <option value="">Нет аккаунта</option>
            ) : (
              meta.accounts.map((acc) => (
                <option key={acc.accountId} value={acc.accountId}>
                  {acc.displayName} ({acc.accountId.slice(0, 6)}…)
                </option>
              ))
            )}
          </select>

          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="h-9 px-3 flex items-center gap-1.5 text-xs font-medium text-slate-200 bg-[#1B212D] hover:bg-[#232B3A] border border-[#262F3F] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus size={14} className="text-[#38BDF8]" />
            <span className="hidden sm:inline">Аккаунт</span>
          </button>

          <button
            type="button"
            onClick={() => setConfigOpen(true)}
            className="h-9 px-3 flex items-center gap-1.5 text-xs font-medium text-slate-200 bg-[#1B212D] hover:bg-[#232B3A] border border-[#262F3F] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings2 size={14} />
            <span className="hidden sm:inline">Настройки</span>
          </button>

          <button
            type="button"
            onClick={handleCheckState}
            disabled={busyAction === 'state'}
            className="h-9 px-3.5 flex items-center gap-1.5 text-xs font-semibold text-[#0B0F17] bg-[#38BDF8] hover:bg-[#7DD3FC] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw size={14} className={busyAction === 'state' ? 'animate-spin' : ''} />
            <span>Проверить профиль</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      {viewTab === 'pak' ? (
        <PakSwapperView />
      ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left Sidebar: Active Loadout Slots, Manual ID & Presets */}
        <aside className="lg:w-[330px] xl:w-[350px] shrink-0 border-b lg:border-b-0 lg:border-r border-[#262F3F] bg-[#11151D] overflow-y-auto p-4 space-y-5">
          {/* Active Slots */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Активные слоты
              </h2>
              <button
                type="button"
                disabled={busyAction === 'batch' || !selectedAccountId}
                onClick={() =>
                  handleBatchEquip(
                    {
                      character: null,
                      backpack: null,
                      pickaxe: null,
                      glider: null,
                      contrail: null,
                    },
                    'Все слоты локера очищены',
                  )
                }
                className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                <Eraser size={12} />
                <span>Сбросить всё</span>
              </button>
            </div>

            <div className="space-y-1.5">
              {SLOT_ORDER.map((key) => {
                const cfg = SLOT_MAP[key];
                const eq = equipped[key];
                const isSelected = activeSlot === key;
                const isEquipping = busyAction === `equip:${key}`;

                return (
                  <div
                    key={key}
                    onClick={() => setActiveSlot(key)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setActiveSlot(key);
                    }}
                    className={`group flex items-center gap-3 p-2.5 rounded-md border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#1B212D] border-[#38BDF8]/70'
                        : 'bg-[#141821] border-[#262F3F] hover:border-slate-600'
                    }`}
                  >
                    <CosmeticThumb
                      src={eq?.icon}
                      alt={eq?.name || cfg.label}
                      className="w-11 h-11 rounded bg-[#0D1015] p-1 border border-[#262F3F]"
                      iconSize={16}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                          {cfg.label}
                        </span>
                        {isEquipping && (
                          <span className="text-[11px] font-mono text-[#38BDF8]">Сохранение…</span>
                        )}
                      </div>
                      <div className="text-sm font-medium text-slate-100 truncate">
                        {eq ? eq.name : 'Пустой слот'}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">
                        {eq ? eq.rawId : cfg.prefix}
                      </div>
                    </div>

                    {eq && (
                      <button
                        type="button"
                        title={`Очистить слот «${cfg.label}»`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEquip(key, null);
                        }}
                        className="p-1.5 text-slate-500 hover:text-rose-300 transition-colors shrink-0 cursor-pointer"
                        aria-label={`Снять ${cfg.label}`}
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Manual Template ID */}
          <section className="space-y-2 pt-3 border-t border-[#262F3F]">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Ручной ID ({SLOT_MAP[activeSlot].label})
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!manualId.trim()) return;
                handleEquip(activeSlot, manualId.trim());
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={manualId}
                onChange={(e) => setManualId(e.target.value)}
                placeholder={`${SLOT_MAP[activeSlot].prefix}CID_...`}
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-[#0D1015] border border-[#262F3F] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
              />
              <button
                type="submit"
                disabled={!manualId.trim() || Boolean(busyAction)}
                className="px-3 py-2 flex items-center gap-1 text-xs font-medium text-slate-100 bg-[#1B212D] hover:bg-[#232B3A] border border-[#262F3F] disabled:opacity-40 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Надеть</span>
                <ArrowRight size={13} />
              </button>
            </form>
          </section>

          {/* Saved Presets */}
          <section className="space-y-2.5 pt-3 border-t border-[#262F3F]">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Локальные пресеты
              </h2>
              <span className="text-[11px] font-mono text-slate-500">{presets.length}</span>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Название пресета"
                className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-[#0D1015] border border-[#262F3F] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
              />
              <button
                type="button"
                onClick={handleSavePreset}
                className="px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-100 bg-[#1B212D] hover:bg-[#232B3A] border border-[#262F3F] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookmarkPlus size={13} className="text-[#38BDF8]" />
                <span>Сохранить</span>
              </button>
            </div>

            {presets.length > 0 && (
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {presets.map((p) => {
                  const filledCount = Object.values(p.slots).filter(Boolean).length;
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 bg-[#141821] border border-[#262F3F] rounded-md"
                    >
                      <button
                        type="button"
                        onClick={() => handleBatchEquip(p.slots, `Применён пресет «${p.name}»`)}
                        className="min-w-0 flex-1 text-left cursor-pointer group"
                      >
                        <div className="text-xs font-medium text-slate-200 group-hover:text-[#38BDF8] truncate">
                          {p.name}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {filledCount} сл. · {p.createdAt}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPresets((prev) => prev.filter((item) => item.id !== p.id))}
                        className="p-1 text-slate-500 hover:text-rose-400 transition-colors shrink-0 cursor-pointer"
                        aria-label={`Удалить пресет ${p.name}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </aside>

        {/* Right Workspace: Cosmetic Catalog & Response Log */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {/* Catalog Filter Bar */}
          <div className="shrink-0 border-b border-[#262F3F] bg-[#0D1015] px-4 lg:px-6 py-3 space-y-2.5">
            {!meta?.accounts.length && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 bg-[#141821] border border-[#262F3F] rounded-md">
                <p className="text-xs text-slate-300">
                  Каталог доступен для просмотра. Чтобы применять экипировку в Fortnite, подключи аккаунт Hybrid и задай EOS Deployment ID.
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setImportOpen(true)}
                    className="px-3 py-1.5 text-xs font-medium text-[#0B0F17] bg-[#38BDF8] hover:bg-[#7DD3FC] rounded transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Импорт аккаунта
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfigOpen(true)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#1B212D] hover:bg-[#232B3A] border border-[#262F3F] rounded transition-colors whitespace-nowrap cursor-pointer"
                  >
                    EOS ID
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-baseline gap-3">
                <h2 className="font-display text-base font-semibold text-slate-100">
                  {SLOT_PLURAL_RU[activeSlot]}
                </h2>
                <span className="text-xs font-mono text-slate-400">
                  {catalogLoading ? 'Загрузка…' : `${catalog.length} из ${catalogTotal.toLocaleString('ru-RU')}`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
                <div className="relative flex-1 sm:w-64 min-w-[180px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Поиск: название, ID или сет..."
                    className="w-full h-9 pl-8 pr-3 text-xs bg-[#141821] border border-[#262F3F] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
                  />
                </div>

                <div className="relative flex items-center">
                  <SlidersHorizontal size={13} className="absolute left-2.5 text-slate-400 pointer-events-none" />
                  <select
                    value={rarityFilter}
                    onChange={(e) => setRarityFilter(e.target.value)}
                    aria-label="Фильтр редкости"
                    className="h-9 pl-8 pr-3 text-xs bg-[#141821] border border-[#262F3F] rounded-md text-slate-200 focus:outline-none focus:border-[#38BDF8]"
                  >
                    <option value="all">Все редкости</option>
                    {sortedRarities.map((r) => (
                      <option key={r} value={r}>
                        {RARITY_LABELS_RU[r] || r}
                      </option>
                    ))}
                  </select>
                </div>

                {ownedTemplateIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setOwnedOnly((v) => !v)}
                    className={`h-9 px-3 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      ownedOnly
                        ? 'bg-[#1B212D] border-[#38BDF8] text-[#38BDF8]'
                        : 'bg-[#141821] border-[#262F3F] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    Только мои ({ownedTemplateIds.length})
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Cosmetic Grid */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 lg:p-6">
            {catalogError ? (
              <div className="p-4 border border-rose-800/60 bg-rose-950/30 rounded-md text-xs text-rose-200 flex items-center justify-between gap-4">
                <span>Не удалось загрузить каталог Fortnite-API: {catalogError}</span>
                <button
                  type="button"
                  onClick={loadCatalog}
                  className="px-3 py-1.5 bg-[#1B212D] border border-[#262F3F] rounded text-slate-100 whitespace-nowrap cursor-pointer"
                >
                  Повторить
                </button>
              </div>
            ) : catalogLoading && catalog.length === 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3">
                {Array.from({ length: 18 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-44 rounded-md bg-[#141821] border border-[#262F3F] animate-pulse"
                  />
                ))}
              </div>
            ) : catalog.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <p className="text-sm text-slate-300">По запросу ничего не найдено</p>
                <p className="text-xs text-slate-500">
                  Попробуй изменить поисковый запрос, сбросить редкость или ввести точный Template ID вручную.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3">
                {catalog.map((item) => {
                  const isEquipped = equippedIdsBySlot.get(activeSlot) === item.id.toLowerCase();
                  const rarityBar = RARITY_BAR_CLASS[item.rarity] || 'bg-slate-600';
                  const hasVariants = item.variants.length > 0;

                  return (
                    <div
                      key={item.id}
                      onClick={() => handleEquip(activeSlot, item.id, [], item.name)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleEquip(activeSlot, item.id, [], item.name);
                        }
                      }}
                      className={`group relative flex flex-col rounded-md border overflow-hidden transition-colors cursor-pointer ${
                        isEquipped
                          ? 'bg-[#1B212D] border-[#38BDF8]'
                          : 'bg-[#141821] border-[#262F3F] hover:border-slate-500 hover:bg-[#181E29]'
                      }`}
                    >
                      <div className="relative h-28 bg-[#0D1015] flex items-center justify-center p-2">
                        <CosmeticThumb src={item.icon} alt={item.name} className="w-24 h-24" iconSize={26} />
                        {isEquipped && (
                          <span className="absolute top-2 left-2 text-[10px] font-semibold uppercase tracking-wider text-[#38BDF8] bg-[#0D1015]/90 px-1.5 py-0.5 rounded border border-[#38BDF8]/40">
                            Надето
                          </span>
                        )}
                        {hasVariants && (
                          <button
                            type="button"
                            title="Выбрать стиль"
                            onClick={(e) => {
                              e.stopPropagation();
                              setVariantItem(item);
                            }}
                            className="absolute top-2 right-2 p-1.5 rounded bg-[#141821]/90 border border-[#262F3F] text-slate-300 hover:text-[#38BDF8] hover:border-[#38BDF8]/60 transition-colors cursor-pointer"
                            aria-label={`Стили ${item.name}`}
                          >
                            <Layers size={12} />
                          </button>
                        )}
                      </div>

                      <div className={`h-0.5 w-full ${rarityBar}`} />

                      <div className="p-2.5 flex-1 flex flex-col justify-between gap-1">
                        <div className="text-xs font-medium text-slate-100 line-clamp-2 leading-snug">
                          {item.name}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 truncate">{item.id}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bottom Compact Status & Collapsible Raw JSON Log */}
          <footer className="shrink-0 border-t border-[#262F3F] bg-[#11151D]">
            <div className="px-4 lg:px-6 h-10 flex items-center justify-between gap-4">
              <div
                className={`text-xs truncate ${
                  statusTone === 'error'
                    ? 'text-rose-300'
                    : statusTone === 'ok'
                      ? 'text-emerald-300'
                      : 'text-slate-400'
                }`}
              >
                {statusLine}
              </div>
              <button
                type="button"
                onClick={() => setLogExpanded((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-mono text-slate-400 hover:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Лог ответа</span>
                {logExpanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
              </button>
            </div>

            {logExpanded && (
              <div className="border-t border-[#262F3F] bg-[#0B0D12] px-4 lg:px-6 py-3 max-h-48 overflow-auto">
                <pre className="text-[11px] font-mono text-slate-300 whitespace-pre-wrap break-all">
                  {rawLog ? JSON.stringify(rawLog, null, 2) : 'Ответов сервера пока нет.'}
                </pre>
              </div>
            )}
          </footer>
        </main>
        </div>
      )}

      {/* Modals */}
      <ImportAccountModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onSuccess={loadAccounts}
      />

      <ConfigModal
        open={configOpen}
        initialHybridBase={meta?.hybridBase || 'https://fortnite-hybrid-server.ezfn.dev'}
        hasDeploymentId={Boolean(meta?.hasDeploymentId)}
        deploymentIdMasked={meta?.deploymentIdMasked || ''}
        onClose={() => setConfigOpen(false)}
        onSaved={loadAccounts}
      />

      <VariantPickerModal
        key={variantItem?.id || 'none'}
        item={variantItem}
        onClose={() => setVariantItem(null)}
        onEquip={(item, customizations) => handleEquip(activeSlot, item.id, customizations, item.name)}
      />
    </div>
  );
}
