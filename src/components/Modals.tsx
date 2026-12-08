import { useState, type FormEvent } from 'react';
import { X, KeyRound, Settings2, Layers } from 'lucide-react';
import type { CatalogItem, CosmeticVariantChannel } from '../types/locker.ts';
import { CosmeticThumb } from './CosmeticThumb.tsx';

interface ImportAccountModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => Promise<void>;
}

export function ImportAccountModal({ open, onClose, onSuccess }: ImportAccountModalProps) {
  const [mode, setMode] = useState<'manual' | 'encrypted' | 'json'>('manual');
  const [accountId, setAccountId] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [secret, setSecret] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [blob, setBlob] = useState('');
  const [rawJson, setRawJson] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload =
        mode === 'manual'
          ? { mode, accountId, deviceId, secret, displayName }
          : mode === 'encrypted'
            ? { mode, blob }
            : { mode, rawJson };

      const res = await fetch('/api/accounts/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      await onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-lg border border-[#262F3F] bg-[#141821] rounded-lg shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#262F3F]">
          <div className="flex items-center gap-2.5">
            <KeyRound size={18} className="text-[#38BDF8]" />
            <h2 className="text-base font-semibold text-slate-100">Импорт аккаунта Epic / Hybrid</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
            aria-label="Закрыть"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#0D1015] border border-[#262F3F] rounded-md">
            <button
              type="button"
              onClick={() => setMode('manual')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'manual' ? 'bg-[#1B212D] text-[#38BDF8]' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Device Auth
            </button>
            <button
              type="button"
              onClick={() => setMode('encrypted')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'encrypted' ? 'bg-[#1B212D] text-[#38BDF8]' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Encrypted Key
            </button>
            <button
              type="button"
              onClick={() => setMode('json')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'json' ? 'bg-[#1B212D] text-[#38BDF8]' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              JSON ezfn_accounts
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          {mode === 'manual' && (
            <>
              <p className="text-xs text-slate-400 leading-relaxed">
                Учётные данные хранятся только в памяти сервера для обмена токенов и не передаются обратно в браузер.
              </p>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Отображаемое имя (необязательно)</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Например: MainAccount"
                  className="w-full px-3 py-2 text-sm bg-[#0D1015] border border-[#262F3F] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Account ID</label>
                <input
                  type="text"
                  required
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  placeholder="32-символьный hex ID Epic"
                  className="w-full px-3 py-2 text-sm font-mono bg-[#0D1015] border border-[#262F3F] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Device ID</label>
                <input
                  type="text"
                  required
                  value={deviceId}
                  onChange={(e) => setDeviceId(e.target.value)}
                  placeholder="Device Auth ID"
                  className="w-full px-3 py-2 text-sm font-mono bg-[#0D1015] border border-[#262F3F] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Secret</label>
                <input
                  type="password"
                  required
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder="Device Auth Secret"
                  className="w-full px-3 py-2 text-sm font-mono bg-[#0D1015] border border-[#262F3F] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
            </>
          )}

          {mode === 'encrypted' && (
            <>
              <p className="text-xs text-slate-400 leading-relaxed">
                Вставь Base64-строку из <span className="font-mono text-slate-300">ezfn_epic_accounts_encrypted</span> — сервер расшифрует её локальным ключом Hybrid AES-GCM.
              </p>
              <textarea
                required
                rows={4}
                value={blob}
                onChange={(e) => setBlob(e.target.value)}
                placeholder="z3UaZmmxAtES8NuSkM0MQ1UEpD+u+tUo..."
                className="w-full px-3 py-2 text-xs font-mono bg-[#0D1015] border border-[#262F3F] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
              />
            </>
          )}

          {mode === 'json' && (
            <>
              <p className="text-xs text-slate-400 leading-relaxed">
                Вставь JSON массив <span className="font-mono text-slate-300">ezfn_accounts</span> или объект с полями <span className="font-mono text-slate-300">accountId, deviceId, secret</span>.
              </p>
              <textarea
                required
                rows={5}
                value={rawJson}
                onChange={(e) => setRawJson(e.target.value)}
                placeholder='[{"accountId":"...","deviceId":"...","secret":"...","displayName":"..."}]'
                className="w-full px-3 py-2 text-xs font-mono bg-[#0D1015] border border-[#262F3F] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
              />
            </>
          )}

          {error && (
            <div className="px-3 py-2 text-xs text-rose-300 bg-rose-950/50 border border-rose-800/60 rounded-md">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-300 bg-[#1B212D] hover:bg-[#232B3A] border border-[#262F3F] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#38BDF8] hover:bg-[#7DD3FC] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {submitting ? 'Сохранение...' : 'Добавить аккаунт'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ConfigModalProps {
  open: boolean;
  initialHybridBase: string;
  hasDeploymentId: boolean;
  deploymentIdMasked: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function ConfigModal({
  open,
  initialHybridBase,
  hasDeploymentId,
  deploymentIdMasked,
  onClose,
  onSaved,
}: ConfigModalProps) {
  const [hybridBase, setHybridBase] = useState(initialHybridBase);
  const [eosDeploymentId, setEosDeploymentId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const payload: Record<string, string> = { hybridBase };
      if (eosDeploymentId.trim()) {
        payload.eosDeploymentId = eosDeploymentId.trim();
      }
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-md border border-[#262F3F] bg-[#141821] rounded-lg shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#262F3F]">
          <div className="flex items-center gap-2.5">
            <Settings2 size={18} className="text-[#38BDF8]" />
            <h2 className="text-base font-semibold text-slate-100">Настройки Hybrid API</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
            aria-label="Закрыть"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs text-slate-300 mb-1">Hybrid Server URL</label>
            <input
              type="url"
              required
              value={hybridBase}
              onChange={(e) => setHybridBase(e.target.value)}
              placeholder="https://fortnite-hybrid-server.ezfn.dev"
              className="w-full px-3 py-2 text-xs font-mono bg-[#0D1015] border border-[#262F3F] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Разрешены HTTPS-хосты *.ezfn.dev и *.epicgames.com/.dev.
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs text-slate-300">EOS Deployment ID</label>
              <span className="text-[11px] font-mono text-slate-400">
                {hasDeploymentId ? `Задан: ${deploymentIdMasked}` : 'Не задан'}
              </span>
            </div>
            <input
              type="text"
              value={eosDeploymentId}
              onChange={(e) => setEosDeploymentId(e.target.value)}
              placeholder={hasDeploymentId ? 'Введи новый ID, чтобы заменить текущий' : '32-символьный EOS Deployment ID'}
              className="w-full px-3 py-2 text-xs font-mono bg-[#0D1015] border border-[#262F3F] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Обязателен для чтения и записи активного локера через <span className="font-mono">/api/locker/v4</span>.
            </p>
          </div>

          {error && (
            <div className="px-3 py-2 text-xs text-rose-300 bg-rose-950/50 border border-rose-800/60 rounded-md">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-300 bg-[#1B212D] hover:bg-[#232B3A] border border-[#262F3F] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#38BDF8] hover:bg-[#7DD3FC] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {saving ? 'Применение...' : 'Сохранить'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface VariantPickerModalProps {
  item: CatalogItem | null;
  onClose: () => void;
  onEquip: (item: CatalogItem, customizations: Array<{ channelTag: string; variantTag: string }>) => void;
}

export function VariantPickerModal({ item, onClose, onEquip }: VariantPickerModalProps) {
  const [selected, setSelected] = useState<Record<string, string>>({});

  if (!item) return null;

  function handleSelect(channel: CosmeticVariantChannel, tag: string) {
    setSelected((prev) => ({ ...prev, [channel.channel]: tag }));
  }

  function handleEquipWithVariants() {
    if (!item) return;
    const customizations = Object.entries(selected).map(([channelTag, variantTag]) => ({
      channelTag,
      variantTag,
    }));
    onEquip(item, customizations);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-xl border border-[#262F3F] bg-[#141821] rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#262F3F]">
          <div className="flex items-center gap-3 min-w-0">
            <CosmeticThumb src={item.icon} alt={item.name} className="w-10 h-10 rounded bg-[#0D1015] p-1" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-100 truncate">{item.name}</h2>
              <p className="text-[11px] font-mono text-slate-400 truncate">{item.id}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
            aria-label="Закрыть"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {item.variants.map((ch) => (
            <div key={ch.channel} className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                <Layers size={14} className="text-[#38BDF8]" />
                <span>{ch.type || ch.channel}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {ch.options.map((opt) => {
                  const active = selected[ch.channel] === opt.tag;
                  return (
                    <button
                      key={opt.tag}
                      type="button"
                      onClick={() => handleSelect(ch, opt.tag)}
                      className={`flex items-center gap-2.5 p-2 rounded-md border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1B212D] border-[#38BDF8] text-slate-100'
                          : 'bg-[#0D1015] border-[#262F3F] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <CosmeticThumb src={opt.image || item.icon} alt={opt.name} className="w-9 h-9 rounded" iconSize={14} />
                      <span className="text-xs font-medium line-clamp-2">{opt.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 border-t border-[#262F3F] bg-[#10141C]">
          <button
            type="button"
            onClick={() => {
              onEquip(item, []);
              onClose();
            }}
            className="px-3.5 py-2 text-xs font-medium text-slate-300 bg-[#1B212D] hover:bg-[#232B3A] border border-[#262F3F] rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            Надеть базовый стиль
          </button>
          <button
            type="button"
            onClick={handleEquipWithVariants}
            className="px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-[#38BDF8] hover:bg-[#7DD3FC] rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            Применить стиль
          </button>
        </div>
      </div>
    </div>
  );
}
