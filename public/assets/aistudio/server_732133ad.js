import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { readHybridAccounts, getTokens } from './hybrid-auth.js';
import { setSlot, SLOT_MAP } from './loadout.js';

const PORT = 3765;
const HYBRID_BASE = process.env.HYBRID_BASE || 'https://fortnite-hybrid-server.ezfn.dev';
const DEPLOYMENT_ID = process.env.EOS_DEPLOYMENT_ID || '';

let cosmeticsCache = null;

async function getCosmetics() {
  if (cosmeticsCache) return cosmeticsCache;
  const r = await fetch('https://fortnite-api.com/v2/cosmetics/br');
  const j = await r.json();
  cosmeticsCache = (j.data || []).map((c) => ({
    id: c.id,
    name: c.name,
    type: c.type?.backendValue,
    icon: c.images?.smallIcon || c.images?.icon || '',
  }));
  return cosmeticsCache;
}

async function lockerReq(accountId, method, body, token) {
  if (!DEPLOYMENT_ID) throw new Error('Задай EOS_DEPLOYMENT_ID для /api/locker/v4');
  const url = `${HYBRID_BASE}/api/locker/v4/${DEPLOYMENT_ID}/account/${accountId}/${method === 'GET' ? 'items' : 'active-loadout-group'}`;
  const r = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Locker ${r.status}: ${text}`);
  return text ? JSON.parse(text) : {};
}

async function mcpQueryAthena(accountId, token) {
  const r = await fetch(`${HYBRID_BASE}/fortnite/api/game/v2/profile/${accountId}/client/QueryProfile?profileId=athena&rvn=-1`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`MCP ${r.status}: ${text}`);
  return JSON.parse(text);
}

const json = (res, code, data) => {
  if (res.headersSent) return;
  const body = JSON.stringify(data);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
};

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (req.method === 'GET' && u.pathname === '/favicon.ico') {
      res.writeHead(204);
      return res.end();
    }
    if (req.method === 'GET' && u.pathname === '/') {
      const html = fs.readFileSync(path.join(import.meta.dirname, 'public', 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }

    if (req.method === 'GET' && u.pathname === '/api/accounts') {
      const accounts = readHybridAccounts().map(({ accountId, displayName }) => ({ accountId, displayName }));
      return json(res, 200, { accounts, hasDeploymentId: Boolean(DEPLOYMENT_ID), hybridBase: HYBRID_BASE });
    }

    if (req.method === 'GET' && u.pathname === '/api/catalog') {
      const slot = u.searchParams.get('slot') || 'character';
      const q = (u.searchParams.get('q') || '').toLowerCase();
      const prefix = SLOT_MAP[slot]?.prefix?.replace(':', '') || 'AthenaCharacter';
      const list = (await getCosmetics())
        .filter((c) => c.type === prefix && (!q || c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q)))
        .slice(0, 60);
      return json(res, 200, { items: list });
    }

    if (req.method === 'GET' && u.pathname === '/api/state') {
      const acc = readHybridAccounts().find((a) => a.accountId === u.searchParams.get('accountId'));
      if (!acc) return json(res, 404, { error: 'Аккаунт не найден в LevelDB Hybrid' });
      const tokens = await getTokens(acc);
      if (DEPLOYMENT_ID && tokens.eosToken) {
        return json(res, 200, { mode: 'locker-v4', locker: await lockerReq(acc.accountId, 'GET', null, tokens.eosToken) });
      }
      return json(res, 200, { mode: 'mcp-athena', profile: await mcpQueryAthena(acc.accountId, tokens.pcToken) });
    }

    if (req.method === 'POST' && u.pathname === '/api/equip') {
      let raw = '';
      for await (const ch of req) raw += ch;
      const { accountId, slot, itemId } = JSON.parse(raw || '{}');
      const acc = readHybridAccounts().find((a) => a.accountId === accountId);
      if (!acc) return json(res, 404, { error: 'Аккаунт не найден' });
      const tokens = await getTokens(acc);
      if (!DEPLOYMENT_ID || !tokens.eosToken) {
        return json(res, 400, { error: 'Нужен EOS_DEPLOYMENT_ID для PUT active-loadout-group' });
      }
      const current = await lockerReq(acc.accountId, 'GET', null, tokens.eosToken);
      const loadouts = setSlot(current, slot, itemId);
      await lockerReq(acc.accountId, 'PUT', { loadouts }, tokens.eosToken);
      return json(res, 200, { ok: true, loadouts });
    }

    json(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: e instanceof Error ? e.message : String(e) });
    else if (!res.writableEnded) res.end();
  }
}).listen(PORT, '127.0.0.1', () => console.log(`http://127.0.0.1:${PORT}`));