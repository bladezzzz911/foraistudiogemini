import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface HybridAccountRecord {
  id: string;
  accountId: string;
  deviceId: string;
  secret: string;
  displayName: string;
  source: 'leveldb' | 'manual' | 'encrypted';
}

export interface SafeHybridAccount {
  id: string;
  accountId: string;
  displayName: string;
  source: 'leveldb' | 'manual' | 'encrypted';
}

export interface TokenBundle {
  pcToken: string;
  eosToken: string | null;
  accountId: string;
}

const LEVELDB_DIR = path.join(
  process.env.LOCALAPPDATA || '',
  'com.ezfn.hybrid',
  'EBWebView',
  'Default',
  'Local Storage',
  'leveldb',
);

const AES_KEY = Buffer.from('HhSqADTpc8590DbmJD179ghiDvHW1A==', 'ascii');
const AES_IV = Buffer.from('DGHJOOW3p7el', 'ascii');
const UA = 'Fortnite/++Fortnite+Release-44.00-CL-61084164-Windows Windows/10.0.26100.1.768.64bit';

const OAUTH_URL = 'https://account-public-service-prod.ol.epicgames.com/account/api/oauth/';
const EOS_TOKEN_URL = 'https://api.epicgames.dev/auth/v1/oauth/token';

const ANDROID_BASIC =
  'M2Y2OWU1NmM3NjQ5NDkyYzhjYzI5ZjFhZjA4YThhMTI6YjUxZWU5Y2IxMjIzNGY1MGE2OWVmYTY3ZWY1MzgxMmU=';
const PC_BASIC = Buffer.from(
  'ec684b8c687f479fadea3cb2ad83f5c6:e1f31c211f28413186262d37a13fc84d',
).toString('base64');
const EOS_BASIC = Buffer.from(
  'xyza7891343Fr4ZSPkQZ3kaL3I2sX8B5:F8BVRyHIqmct8cN9KSPbXsJszpiIZEYEFDiySxc1wuA',
).toString('base64');

// In-memory account store for manual / encrypted imports (kept strictly on server)
const importedAccounts = new Map<string, HybridAccountRecord>();

export function decryptHybridPayload(b64: string): { accounts?: Array<Record<string, unknown>> } {
  const cleaned = b64.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned) || cleaned.length < 24) {
    throw new Error('Некорректная Base64-строка ezfn_epic_accounts_encrypted');
  }
  const raw = Buffer.from(cleaned, 'base64');
  if (raw.length <= 16) {
    throw new Error('Слишком короткий зашифрованный блок');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', AES_KEY, AES_IV);
  decipher.setAuthTag(raw.subarray(raw.length - 16));
  const decrypted = Buffer.concat([
    decipher.update(raw.subarray(0, raw.length - 16)),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(decrypted) as { accounts?: Array<Record<string, unknown>> };
}

export function isLevelDbAvailable(): boolean {
  return Boolean(process.env.LOCALAPPDATA) && fs.existsSync(LEVELDB_DIR);
}

export function readLevelDbAccounts(): HybridAccountRecord[] {
  if (!isLevelDbAvailable()) return [];
  const files = fs.readdirSync(LEVELDB_DIR).filter((f) => /\.(log|ldb)$/i.test(f));
  const byId = new Map<string, HybridAccountRecord>();

  for (const file of files) {
    let text = '';
    try {
      text = fs.readFileSync(path.join(LEVELDB_DIR, file)).toString('utf8');
    } catch {
      continue;
    }

    for (const match of text.matchAll(/\[\{"id":[^\]]+\}\]/g)) {
      try {
        const parsed = JSON.parse(match[0]) as Array<Record<string, unknown>>;
        for (const a of parsed) {
          if (
            typeof a?.accountId === 'string' &&
            typeof a?.deviceId === 'string' &&
            typeof a?.secret === 'string'
          ) {
            byId.set(a.accountId, {
              id: typeof a.id === 'string' ? a.id : a.accountId,
              accountId: a.accountId,
              deviceId: a.deviceId,
              secret: a.secret,
              displayName:
                typeof a.displayName === 'string' && a.displayName ? a.displayName : a.accountId,
              source: 'leveldb',
            });
          }
        }
      } catch {
        // Ignore partial LevelDB chunks
      }
    }

    const encIdx = text.lastIndexOf('ezfn_epic_accounts_encrypted');
    if (encIdx >= 0) {
      const b64Match = text.slice(encIdx, encIdx + 4096).match(/[A-Za-z0-9+/]{40,}={0,2}/);
      if (b64Match) {
        try {
          const decoded = decryptHybridPayload(b64Match[0]);
          for (const a of decoded.accounts || []) {
            const accId = typeof a?.account_id === 'string' ? a.account_id : '';
            const devId = typeof a?.device_id === 'string' ? a.device_id : '';
            const sec = typeof a?.secret === 'string' ? a.secret : '';
            if (accId && devId && sec && !byId.has(accId)) {
              byId.set(accId, {
                id: accId,
                accountId: accId,
                deviceId: devId,
                secret: sec,
                displayName:
                  typeof a?.display_name === 'string' && a.display_name ? a.display_name : accId,
                source: 'leveldb',
              });
            }
          }
        } catch {
          // Ignore malformed encrypted block
        }
      }
    }
  }

  return [...byId.values()];
}

export function getAllAccounts(): HybridAccountRecord[] {
  const merged = new Map<string, HybridAccountRecord>();
  for (const acc of readLevelDbAccounts()) {
    merged.set(acc.accountId, acc);
  }
  for (const acc of importedAccounts.values()) {
    merged.set(acc.accountId, acc);
  }
  return [...merged.values()];
}

export function getSafeAccounts(): SafeHybridAccount[] {
  return getAllAccounts().map(({ id, accountId, displayName, source }) => ({
    id,
    accountId,
    displayName,
    source,
  }));
}

export function findAccountById(accountId: string): HybridAccountRecord | undefined {
  return getAllAccounts().find((a) => a.accountId === accountId);
}

export function addManualAccount(input: {
  accountId: string;
  deviceId: string;
  secret: string;
  displayName?: string;
}): SafeHybridAccount {
  const accountId = input.accountId.trim();
  const deviceId = input.deviceId.trim();
  const secret = input.secret.trim();
  const displayName = (input.displayName || '').trim() || accountId;

  if (!/^[a-fA-F0-9]{16,64}$/.test(accountId)) {
    throw new Error('Некорректный Account ID (ожидается hex-строка Epic Account ID)');
  }
  if (!deviceId || deviceId.length < 8 || deviceId.length > 128) {
    throw new Error('Некорректный Device ID');
  }
  if (!secret || secret.length < 8 || secret.length > 256) {
    throw new Error('Некорректный Secret');
  }

  const record: HybridAccountRecord = {
    id: accountId,
    accountId,
    deviceId,
    secret,
    displayName,
    source: 'manual',
  };
  importedAccounts.set(accountId, record);
  return { id: record.id, accountId: record.accountId, displayName: record.displayName, source: 'manual' };
}

export function importEncryptedBlob(blob: string): SafeHybridAccount[] {
  const decoded = decryptHybridPayload(blob);
  const added: SafeHybridAccount[] = [];
  for (const a of decoded.accounts || []) {
    const accountId = typeof a?.account_id === 'string' ? a.account_id.trim() : '';
    const deviceId = typeof a?.device_id === 'string' ? a.device_id.trim() : '';
    const secret = typeof a?.secret === 'string' ? a.secret.trim() : '';
    const displayName =
      typeof a?.display_name === 'string' && a.display_name.trim() ? a.display_name.trim() : accountId;

    if (accountId && deviceId && secret) {
      const record: HybridAccountRecord = {
        id: accountId,
        accountId,
        deviceId,
        secret,
        displayName,
        source: 'encrypted',
      };
      importedAccounts.set(accountId, record);
      added.push({ id: accountId, accountId, displayName, source: 'encrypted' });
    }
  }
  if (!added.length) {
    throw new Error('В расшифрованном блоке не найдено ни одного аккаунта');
  }
  return added;
}

export function importAccountsJson(rawJson: string): SafeHybridAccount[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Некорректный JSON');
  }

  const list = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null
      ? [parsed]
      : [];

  const added: SafeHybridAccount[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const accountId = String(obj.accountId || obj.account_id || '').trim();
    const deviceId = String(obj.deviceId || obj.device_id || '').trim();
    const secret = String(obj.secret || '').trim();
    const displayName = String(obj.displayName || obj.display_name || accountId).trim();
    if (accountId && deviceId && secret) {
      added.push(addManualAccount({ accountId, deviceId, secret, displayName }));
    }
  }

  if (!added.length) {
    throw new Error('В JSON не найдены поля accountId, deviceId и secret');
  }
  return added;
}

export function removeImportedAccount(accountId: string): boolean {
  return importedAccounts.delete(accountId);
}

async function httpReq(
  url: string,
  opts: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; text: string }> {
  const headers: Record<string, string> = {
    'User-Agent': UA,
    Accept: 'application/json',
    ...(opts.headers || {}),
  };

  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers,
    body: opts.body,
  });

  let status = res.status;
  let text = await res.text();

  // Windows WAF fallback using curl.exe (never executed on non-Windows)
  if (process.platform === 'win32' && status === 403 && !text.trim().startsWith('{')) {
    const args = ['-sS', '-X', opts.method || 'GET'];
    for (const [k, v] of Object.entries(headers)) {
      args.push('-H', `${k}: ${v}`);
    }
    if (opts.body) {
      args.push('--data-raw', opts.body);
    }
    args.push('-w', '\n__CODE__:%{http_code}', url);
    const { stdout } = await execFileAsync('curl.exe', args);
    const idx = stdout.lastIndexOf('\n__CODE__:');
    if (idx >= 0) {
      status = Number(stdout.slice(idx + 10).trim());
      text = stdout.slice(0, idx);
    }
  }

  return { status, text };
}

async function postForm(
  step: string,
  url: string,
  basic: string,
  form: Record<string, string>,
): Promise<Record<string, unknown>> {
  const { status, text } = await httpReq(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basic}`,
    },
    body: new URLSearchParams(form).toString(),
  });

  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Non-JSON error body
  }

  if (status < 200 || status >= 300) {
    const errMsg = data.errorMessage || data.message || data.errorCode || text.slice(0, 200);
    throw new Error(`${step} HTTP ${status}: ${String(errMsg)}`);
  }
  return data;
}

export async function getTokens(
  acc: HybridAccountRecord,
  eosDeploymentId: string,
): Promise<TokenBundle> {
  const dev = await postForm('device_auth', `${OAUTH_URL}token`, ANDROID_BASIC, {
    grant_type: 'device_auth',
    account_id: acc.accountId,
    device_id: acc.deviceId,
    secret: acc.secret,
  });

  const devToken = typeof dev.access_token === 'string' ? dev.access_token : '';
  if (!devToken) {
    throw new Error('device_auth не вернул access_token');
  }

  const exRes = await httpReq(`${OAUTH_URL}exchange`, {
    headers: { Authorization: `Bearer ${devToken}` },
  });

  let ex: Record<string, unknown> = {};
  try {
    ex = JSON.parse(exRes.text) as Record<string, unknown>;
  } catch {
    // Ignore parse error
  }

  const exCode = typeof ex.code === 'string' ? ex.code : '';
  if (exRes.status < 200 || exRes.status >= 300 || !exCode) {
    const errMsg = ex.errorMessage || ex.errorCode || exRes.text.slice(0, 200);
    throw new Error(`exchange HTTP ${exRes.status}: ${String(errMsg)}`);
  }

  const pc = await postForm('pc_token', `${OAUTH_URL}token`, PC_BASIC, {
    grant_type: 'exchange_code',
    exchange_code: exCode,
    token_type: 'eg1',
  });

  const pcToken = typeof pc.access_token === 'string' ? pc.access_token : '';
  if (!pcToken) {
    throw new Error('pc_token не вернул access_token');
  }

  let eosToken: string | null = null;
  if (eosDeploymentId.trim()) {
    const eos = await postForm('eos_token', EOS_TOKEN_URL, EOS_BASIC, {
      grant_type: 'external_auth',
      external_auth_type: 'epicgames_access_token',
      external_auth_token: pcToken,
      deployment_id: eosDeploymentId.trim(),
      nonce: crypto.randomBytes(16).toString('hex'),
    });
    eosToken = typeof eos.access_token === 'string' ? eos.access_token : null;
  }

  return { pcToken, eosToken, accountId: acc.accountId };
}
