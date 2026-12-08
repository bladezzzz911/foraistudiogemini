import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const LEVELDB_DIR = path.join(
  process.env.LOCALAPPDATA || '',
  'com.ezfn.hybrid', 'EBWebView', 'Default', 'Local Storage', 'leveldb'
);

const AES_KEY = Buffer.from('HhSqADTpc8590DbmJD179ghiDvHW1A==', 'ascii');
const AES_IV = Buffer.from('DGHJOOW3p7el', 'ascii');
const UA = 'Fortnite/++Fortnite+Release-44.00-CL-61084164-Windows Windows/10.0.26100.1.768.64bit';

const OAUTH_URL = 'https://account-public-service-prod.ol.epicgames.com/account/api/oauth/';
const EOS_TOKEN_URL = 'https://api.epicgames.dev/auth/v1/oauth/token';

const ANDROID_BASIC = 'M2Y2OWU1NmM3NjQ5NDkyYzhjYzI5ZjFhZjA4YThhMTI6YjUxZWU5Y2IxMjIzNGY1MGE2OWVmYTY3ZWY1MzgxMmU=';
const PC_BASIC = Buffer.from('ec684b8c687f479fadea3cb2ad83f5c6:e1f31c211f28413186262d37a13fc84d').toString('base64');
const EOS_BASIC = Buffer.from('xyza7891343Fr4ZSPkQZ3kaL3I2sX8B5:F8BVRyHIqmct8cN9KSPbXsJszpiIZEYEFDiySxc1wuA').toString('base64');

function decryptHybrid(b64) {
  const raw = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', AES_KEY, AES_IV);
  d.setAuthTag(raw.subarray(raw.length - 16));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(0, raw.length - 16)), d.final()]).toString('utf8'));
}

export function readHybridAccounts() {
  if (!fs.existsSync(LEVELDB_DIR)) return [];
  const files = fs.readdirSync(LEVELDB_DIR).filter((f) => /\.(log|ldb)$/i.test(f));
  const byId = new Map();

  for (const file of files) {
    const text = fs.readFileSync(path.join(LEVELDB_DIR, file)).toString('utf8');
    for (const m of text.matchAll(/\[\{"id":[^\]]+\}\]/g)) {
      try {
        for (const a of JSON.parse(m[0])) {
          if (a?.accountId && a?.deviceId && a?.secret) byId.set(a.accountId, a);
        }
      } catch {}
    }

    const encIdx = text.lastIndexOf('ezfn_epic_accounts_encrypted');
    if (encIdx >= 0) {
      const b64 = text.slice(encIdx, encIdx + 4096).match(/[A-Za-z0-9+/]{40,}={0,2}/);
      if (b64) {
        try {
          for (const a of decryptHybrid(b64[0]).accounts || []) {
            if (a?.account_id && !byId.has(a.account_id)) {
              byId.set(a.account_id, {
                id: a.account_id,
                accountId: a.account_id,
                deviceId: a.device_id,
                secret: a.secret,
                displayName: a.display_name || a.account_id,
              });
            }
          }
        } catch {}
      }
    }
  }
  return [...byId.values()];
}

async function httpReq(url, opts = {}) {
  const headers = { 'User-Agent': UA, Accept: 'application/json', ...(opts.headers || {}) };
  const res = await fetch(url, { ...opts, headers });
  let status = res.status;
  let text = await res.text();

  if (status === 403 && !text.trim().startsWith('{')) {
    const args = ['-sS', '-X', opts.method || 'GET'];
    for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`);
    if (opts.body) args.push('--data-raw', opts.body);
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

async function postForm(step, url, basic, form) {
  const { status, text } = await httpReq(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${basic}` },
    body: new URLSearchParams(form).toString(),
  });
  let data = {};
  try { data = JSON.parse(text); } catch {}
  if (status < 200 || status >= 300) {
    throw new Error(`${step} HTTP ${status}: ${data.errorMessage || data.message || data.errorCode || text.slice(0, 200)}`);
  }
  return data;
}

export async function getTokens(acc) {
  const dev = await postForm('device_auth', `${OAUTH_URL}token`, ANDROID_BASIC, {
    grant_type: 'device_auth',
    account_id: acc.accountId,
    device_id: acc.deviceId,
    secret: acc.secret,
  });

  const exRes = await httpReq(`${OAUTH_URL}exchange`, {
    headers: { Authorization: `Bearer ${dev.access_token}` },
  });
  let ex = {};
  try { ex = JSON.parse(exRes.text); } catch {}
  if (exRes.status < 200 || exRes.status >= 300 || !ex.code) {
    throw new Error(`exchange HTTP ${exRes.status}: ${ex.errorMessage || ex.errorCode || exRes.text.slice(0, 200)}`);
  }

  const pc = await postForm('pc_token', `${OAUTH_URL}token`, PC_BASIC, {
    grant_type: 'exchange_code',
    exchange_code: ex.code,
    token_type: 'eg1',
  });

  let eos = null;
  if (process.env.EOS_DEPLOYMENT_ID) {
    eos = await postForm('eos_token', EOS_TOKEN_URL, EOS_BASIC, {
      grant_type: 'external_auth',
      external_auth_type: 'epicgames_access_token',
      external_auth_token: pc.access_token,
      deployment_id: process.env.EOS_DEPLOYMENT_ID,
      nonce: crypto.randomBytes(16).toString('hex'),
    });
  }

  return { pcToken: pc.access_token, eosToken: eos?.access_token || null, accountId: acc.accountId };
}
