import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  addManualAccount,
  findAccountById,
  getSafeAccounts,
  getTokens,
  importAccountsJson,
  importEncryptedBlob,
  isLevelDbAvailable,
  removeImportedAccount,
} from './server/hybridAuth.ts';
import { getCatalogCache, queryCatalog, resolveCatalogIds } from './server/catalog.ts';
import { getFortniteAes, inspectPaksDirectory, runCue4AssetScan } from './server/pakSwapper.ts';
import {
  extractAthenaOwnedIds,
  extractEquippedFromLocker,
  isValidSlotKey,
  normalizeTemplateId,
  setMultipleSlots,
  setSlot,
  SLOT_ORDER,
  stripTemplatePrefix,
  type LockerResponse,
  type SlotKey,
} from './src/lib/loadout.ts';

const PORT = 3000;
const ALLOWED_HYBRID_HOSTS = ['.ezfn.dev', '.epicgames.com', '.epicgames.dev'];

let runtimeHybridBase = normalizeHybridBase(
  process.env.HYBRID_BASE || 'https://fortnite-hybrid-server.ezfn.dev',
);
let runtimeDeploymentId = (process.env.EOS_DEPLOYMENT_ID || '').trim();

function normalizeHybridBase(candidate: string): string {
  const parsed = new URL(candidate.trim());
  if (parsed.protocol !== 'https:') {
    throw new Error('HYBRID_BASE должен использовать HTTPS');
  }
  const host = parsed.hostname.toLowerCase();
  const allowed = ALLOWED_HYBRID_HOSTS.some(
    (suffix) => host === suffix.slice(1) || host.endsWith(suffix),
  );
  if (!allowed) {
    throw new Error('Недопустимый домен для HYBRID_BASE (разрешены *.ezfn.dev и *.epicgames.com/.dev)');
  }
  return parsed.origin;
}

function validateAccountId(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Не указан accountId');
  const trimmed = value.trim();
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(trimmed)) {
    throw new Error('Некорректный формат accountId');
  }
  return trimmed;
}

function validateTemplateOrNull(slotKey: SlotKey, itemId: unknown): string | null {
  if (itemId === null || itemId === undefined || itemId === '') return null;
  if (typeof itemId !== 'string') throw new Error('Некорректный формат itemId');
  const normalized = normalizeTemplateId(slotKey, itemId);
  if (!/^[A-Za-z0-9_]+:[A-Za-z0-9_.-]{2,128}$/.test(normalized)) {
    throw new Error('Некорректный ID предмета (ожидается формат Prefix:ItemId)');
  }
  return normalized;
}

async function lockerReq(
  accountId: string,
  method: 'GET' | 'PUT',
  body: Record<string, unknown> | null,
  token: string,
): Promise<LockerResponse> {
  if (!runtimeDeploymentId) {
    throw new Error('Задай EOS_DEPLOYMENT_ID в настройках для доступа к /api/locker/v4');
  }
  const endpoint = method === 'GET' ? 'items' : 'active-loadout-group';
  const url = `${runtimeHybridBase}/api/locker/v4/${encodeURIComponent(runtimeDeploymentId)}/account/${encodeURIComponent(accountId)}/${endpoint}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Locker ${res.status}: ${text.slice(0, 300)}`);
  }
  return text ? (JSON.parse(text) as LockerResponse) : {};
}

async function mcpQueryAthena(accountId: string, token: string): Promise<unknown> {
  const url = `${runtimeHybridBase}/fortnite/api/game/v2/profile/${encodeURIComponent(accountId)}/client/QueryProfile?profileId=athena&rvn=-1`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`MCP ${res.status}: ${text.slice(0, 300)}`);
  }
  return JSON.parse(text);
}

async function enrichEquipped(locker: LockerResponse) {
  const equipped = extractEquippedFromLocker(locker);
  const rawIds = Object.values(equipped)
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .map((entry) => entry.rawId);

  let resolved: Record<string, Awaited<ReturnType<typeof resolveCatalogIds>>[string]> = {};
  try {
    resolved = await resolveCatalogIds(rawIds);
  } catch {
    // Graceful fallback if external catalog is temporarily unreachable
  }

  const enriched: Record<
    SlotKey,
    {
      templateId: string;
      rawId: string;
      itemCustomizations: unknown[];
      name: string;
      icon: string;
      rarity: string;
    } | null
  > = {
    character: null,
    backpack: null,
    pickaxe: null,
    glider: null,
    contrail: null,
  };

  for (const key of SLOT_ORDER) {
    const slotInfo = equipped[key];
    if (!slotInfo) continue;
    const meta = resolved[slotInfo.rawId];
    enriched[key] = {
      ...slotInfo,
      name: meta?.name || slotInfo.rawId,
      icon: meta?.icon || '',
      rarity: meta?.rarity || 'common',
    };
  }

  return enriched;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/accounts', (_req, res) => {
    res.json({
      accounts: getSafeAccounts(),
      hasDeploymentId: Boolean(runtimeDeploymentId),
      deploymentIdMasked: runtimeDeploymentId
        ? `${runtimeDeploymentId.slice(0, 6)}…${runtimeDeploymentId.slice(-4)}`
        : '',
      hybridBase: runtimeHybridBase,
      platform: process.platform,
      leveldbDetected: isLevelDbAvailable(),
    });
  });

  app.post('/api/accounts/import', (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const mode = String(body.mode || 'manual');
      let imported: unknown[] = [];

      if (mode === 'encrypted') {
        imported = importEncryptedBlob(String(body.blob || ''));
      } else if (mode === 'json') {
        imported = importAccountsJson(String(body.rawJson || ''));
      } else {
        imported = [
          addManualAccount({
            accountId: String(body.accountId || ''),
            deviceId: String(body.deviceId || ''),
            secret: String(body.secret || ''),
            displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
          }),
        ];
      }

      res.json({
        ok: true,
        imported,
        accounts: getSafeAccounts(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/accounts/:accountId', (req, res) => {
    try {
      const accountId = validateAccountId(req.params.accountId);
      const removed = removeImportedAccount(accountId);
      res.json({ ok: removed, accounts: getSafeAccounts() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/config', (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if (typeof body.hybridBase === 'string' && body.hybridBase.trim()) {
        runtimeHybridBase = normalizeHybridBase(body.hybridBase);
      }
      if (typeof body.eosDeploymentId === 'string') {
        const dep = body.eosDeploymentId.trim();
        if (dep && !/^[a-zA-Z0-9_-]{8,64}$/.test(dep)) {
          throw new Error('Некорректный формат EOS Deployment ID');
        }
        runtimeDeploymentId = dep;
      }
      res.json({
        ok: true,
        hasDeploymentId: Boolean(runtimeDeploymentId),
        deploymentIdMasked: runtimeDeploymentId
          ? `${runtimeDeploymentId.slice(0, 6)}…${runtimeDeploymentId.slice(-4)}`
          : '',
        hybridBase: runtimeHybridBase,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/catalog', async (req, res) => {
    try {
      const slotParam = typeof req.query.slot === 'string' ? req.query.slot : 'character';
      const slot: SlotKey | 'emote' =
        slotParam === 'emote' ? 'emote' : isValidSlotKey(slotParam) ? slotParam : 'character';
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const rarity = typeof req.query.rarity === 'string' ? req.query.rarity : 'all';
      const limit = Number(req.query.limit || 72);
      const offset = Number(req.query.offset || 0);
      const ownedParam = typeof req.query.ownedIds === 'string' ? req.query.ownedIds : '';

      let ownedRawIds: Set<string> | null = null;
      if (ownedParam.trim()) {
        ownedRawIds = new Set(
          ownedParam
            .split(',')
            .map((s) => stripTemplatePrefix(s.trim()).toLowerCase())
            .filter(Boolean),
        );
      }

      const data = await queryCatalog({ slot, q, rarity, ownedRawIds, limit, offset });
      res.json({ ...data, slot });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/catalog/resolve', async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids)
        ? req.body.ids.filter((x: unknown): x is string => typeof x === 'string').slice(0, 50)
        : [];
      const resolved = await resolveCatalogIds(ids);
      res.json({ items: resolved });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/state', async (req, res) => {
    try {
      const accountId = validateAccountId(req.query.accountId);
      const acc = findAccountById(accountId);
      if (!acc) {
        res.status(404).json({ error: 'Аккаунт не найден на сервере (добавь вручную или через LevelDB)' });
        return;
      }

      const tokens = await getTokens(acc, runtimeDeploymentId);
      let ownedTemplateIds: string[] = [];

      // Fetch Athena profile for owned items when possible (non-fatal if Locker v4 succeeds)
      let profile: unknown = null;
      try {
        profile = await mcpQueryAthena(acc.accountId, tokens.pcToken);
        ownedTemplateIds = extractAthenaOwnedIds(profile);
      } catch {
        // Ignore if only locker v4 is active
      }

      if (runtimeDeploymentId && tokens.eosToken) {
        const locker = await lockerReq(acc.accountId, 'GET', null, tokens.eosToken);
        const equipped = await enrichEquipped(locker);
        res.json({
          mode: 'locker-v4',
          locker,
          equipped,
          ownedTemplateIds,
        });
        return;
      }

      if (!profile) {
        profile = await mcpQueryAthena(acc.accountId, tokens.pcToken);
        ownedTemplateIds = extractAthenaOwnedIds(profile);
      }

      res.json({
        mode: 'mcp-athena',
        profile,
        ownedTemplateIds,
        note: 'EOS_DEPLOYMENT_ID не задан — получен профиль Athena MCP. Для экипировки через Locker v4 укажи Deployment ID.',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/equip', async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const accountId = validateAccountId(body.accountId);
      if (!isValidSlotKey(body.slot)) {
        res.status(400).json({ error: `Неизвестный слот: ${String(body.slot)}` });
        return;
      }
      const itemId = validateTemplateOrNull(body.slot, body.itemId);
      const itemCustomizations = Array.isArray(body.itemCustomizations) ? body.itemCustomizations : [];

      const acc = findAccountById(accountId);
      if (!acc) {
        res.status(404).json({ error: 'Аккаунт не найден' });
        return;
      }
      if (!runtimeDeploymentId) {
        res.status(400).json({ error: 'Нужен EOS_DEPLOYMENT_ID для записи PUT active-loadout-group' });
        return;
      }

      const tokens = await getTokens(acc, runtimeDeploymentId);
      if (!tokens.eosToken) {
        res.status(400).json({ error: 'Не удалось получить EOS-токен' });
        return;
      }

      const current = await lockerReq(acc.accountId, 'GET', null, tokens.eosToken);
      const loadouts = setSlot(current, body.slot, itemId, itemCustomizations);
      await lockerReq(acc.accountId, 'PUT', { loadouts }, tokens.eosToken);
      const equipped = await enrichEquipped({ activeLoadoutGroup: { loadouts } });

      res.json({ ok: true, loadouts, equipped });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/equip-batch', async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const accountId = validateAccountId(body.accountId);
      const rawSlots = (body.slots || {}) as Record<string, unknown>;

      const validatedPatch: Partial<Record<SlotKey, string | null>> = {};
      for (const key of SLOT_ORDER) {
        if (Object.prototype.hasOwnProperty.call(rawSlots, key)) {
          validatedPatch[key] = validateTemplateOrNull(key, rawSlots[key]);
        }
      }

      const acc = findAccountById(accountId);
      if (!acc) {
        res.status(404).json({ error: 'Аккаунт не найден' });
        return;
      }
      if (!runtimeDeploymentId) {
        res.status(400).json({ error: 'Нужен EOS_DEPLOYMENT_ID для записи пресета' });
        return;
      }

      const tokens = await getTokens(acc, runtimeDeploymentId);
      if (!tokens.eosToken) {
        res.status(400).json({ error: 'Не удалось получить EOS-токен' });
        return;
      }

      const current = await lockerReq(acc.accountId, 'GET', null, tokens.eosToken);
      const loadouts = setMultipleSlots(current, validatedPatch);
      await lockerReq(acc.accountId, 'PUT', { loadouts }, tokens.eosToken);
      const equipped = await enrichEquipped({ activeLoadoutGroup: { loadouts } });

      res.json({ ok: true, loadouts, equipped });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/pak/aes', async (_req, res) => {
    try {
      const aes = await getFortniteAes();
      res.json(aes);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/pak/inspect', async (req, res) => {
    try {
      const customDir = typeof req.body?.paksDir === 'string' ? req.body.paksDir : undefined;
      const result = await inspectPaksDirectory(customDir);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/pak/scan-assets', async (req, res) => {
    try {
      const customDir = typeof req.body?.paksDir === 'string' ? req.body.paksDir : undefined;
      const assetIds = Array.isArray(req.body?.assetIds)
        ? req.body.assetIds.filter((x: unknown): x is string => typeof x === 'string')
        : [];
      const result = await runCue4AssetScan(customDir, assetIds);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Warm catalog cache in background (non-blocking)
  getCatalogCache().catch(() => {});

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build dist/index.html not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EZFN Hybrid Locker listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
