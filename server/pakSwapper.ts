import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface AesDynamicKey {
  pakFilename: string;
  pakGuid: string;
  key: string;
}

export interface FortniteAesInfo {
  build: string;
  mainKey: string;
  dynamicKeys: AesDynamicKey[];
  fetchedAt: number;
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
  signed: boolean;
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
  dotnet: DotnetStatus;
  error?: string;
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
  containers?: unknown[];
  assets?: AssetScanEntry[];
  error?: string;
}

const AES_TTL_MS = 30 * 60 * 1000;
let aesCache: FortniteAesInfo | null = null;

export async function getFortniteAes(): Promise<FortniteAesInfo> {
  if (aesCache && Date.now() - aesCache.fetchedAt < AES_TTL_MS) {
    return aesCache;
  }

  const res = await fetch('https://fortnite-api.com/v2/aes');
  if (!res.ok) {
    throw new Error(`Fortnite-API AES HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    data?: {
      build?: string;
      mainKey?: string;
      dynamicKeys?: Array<{ pakFilename?: string; pakGuid?: string; key?: string }>;
    };
  };

  const data = json.data || {};
  aesCache = {
    build: data.build || 'unknown',
    mainKey: data.mainKey || '',
    dynamicKeys: (data.dynamicKeys || [])
      .filter((k) => k.pakFilename && k.key)
      .map((k) => ({
        pakFilename: String(k.pakFilename),
        pakGuid: String(k.pakGuid || ''),
        key: String(k.key),
      })),
    fetchedAt: Date.now(),
  };

  return aesCache;
}

interface MappingsApiItem {
  fileName?: string;
  url?: string;
  meta?: { platform?: string; version?: string };
}

export async function ensureMappingsFile(): Promise<{ path: string; fileName: string } | null> {
  const res = await fetch('https://export-service.dillyapis.com/v1/mappings', {
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return null;

  const list = (await res.json()) as MappingsApiItem[];
  const chosen =
    list.find((m) => m.meta?.platform === 'Windows' && m.url && m.fileName) ||
    list.find((m) => m.url && m.fileName);
  if (!chosen?.url || !chosen?.fileName) return null;

  const safeName = path.basename(chosen.fileName).replace(/[^A-Za-z0-9._+-]/g, '_');
  if (!safeName.endsWith('.usmap')) return null;

  const cacheDir = path.join(os.tmpdir(), 'ezfn-usmap-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  const targetPath = path.join(cacheDir, safeName);

  if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 100 * 1024) {
    return { path: targetPath, fileName: safeName };
  }

  const dl = await fetch(chosen.url, { signal: AbortSignal.timeout(30000) });
  if (!dl.ok) return null;
  const buf = Buffer.from(await dl.arrayBuffer());
  if (buf.length < 100 * 1024) return null;

  fs.writeFileSync(targetPath, buf);
  return { path: targetPath, fileName: safeName };
}

const CUE4_COMMIT = '431b529168d05c04a6738ce3afc3de303dde5179';

export async function ensureCue4ParseSource(): Promise<string | null> {
  const baseDir = path.join(os.tmpdir(), 'ezfn-cue4parse-431b529');
  const csprojPath = path.join(baseDir, `CUE4Parse-${CUE4_COMMIT}`, 'CUE4Parse', 'CUE4Parse.csproj');
  if (fs.existsSync(csprojPath)) {
    return csprojPath;
  }

  fs.mkdirSync(baseDir, { recursive: true });
  const zipPath = path.join(baseDir, 'cue4parse.zip');
  const url = `https://github.com/FabianFG/CUE4Parse/archive/${CUE4_COMMIT}.zip`;
  const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) return null;

  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 500 * 1024) return null;
  fs.writeFileSync(zipPath, buf);

  try {
    try {
      await execFileAsync('tar', ['-xf', zipPath, '-C', baseDir], { timeout: 60000 });
    } catch {
      if (process.platform === 'win32') {
        await execFileAsync(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${baseDir.replace(/'/g, "''")}' -Force`,
          ],
          { timeout: 60000 },
        );
      } else {
        return null;
      }
    }
  } finally {
    try {
      if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
    } catch {
      // Ignore cleanup
    }
  }

  return fs.existsSync(csprojPath) ? csprojPath : null;
}

const UTOC_MAGIC = Buffer.from('-==--==--==--==-', 'ascii');

function formatGuid(buf: Buffer): string {
  if (buf.length < 16) return '';
  const a = buf.readUInt32LE(0).toString(16).padStart(8, '0');
  const b = buf.readUInt32LE(4).toString(16).padStart(8, '0');
  const c = buf.readUInt32LE(8).toString(16).padStart(8, '0');
  const d = buf.readUInt32LE(12).toString(16).padStart(8, '0');
  return `${a}${b}${c}${d}`.toUpperCase();
}

export function parseUtocHeader(buf: Buffer, fileName: string, sizeBytes: number): UtocHeaderInfo {
  if (buf.length < 144) {
    throw new Error(`${fileName}: файл меньше 144 байт заголовка FIoStoreTocHeader`);
  }
  if (!buf.subarray(0, 16).equals(UTOC_MAGIC)) {
    throw new Error(`${fileName}: неверная сигнатура FIoStoreTocHeader`);
  }

  const version = buf.readUInt8(0x10);
  const headerSize = buf.readUInt32LE(0x14);
  const entryCount = buf.readUInt32LE(0x18);
  const compressedBlockEntryCount = buf.readUInt32LE(0x1c);
  const compressionMethodNameCount = buf.readUInt32LE(0x24);
  const directoryIndexSize = buf.readUInt32LE(0x30);
  const encryptionKeyGuid = formatGuid(buf.subarray(0x40, 0x50));
  const containerFlags = buf.readUInt8(0x50);

  return {
    file: fileName,
    sizeBytes,
    version,
    headerSize,
    entryCount,
    compressedBlockEntryCount,
    compressionMethodNameCount,
    directoryIndexSize,
    containerFlags,
    encrypted: (containerFlags & 0x02) !== 0,
    signed: (containerFlags & 0x04) !== 0,
    indexed: (containerFlags & 0x08) !== 0,
    hasDynamicKey: !/^0+$/.test(encryptionKeyGuid),
    encryptionKeyGuid,
  };
}

export function detectFortniteInstallDir(): string | null {
  if (process.platform !== 'win32') return null;
  const programData = process.env.ProgramData || 'C:\\ProgramData';
  const installedDat = path.join(programData, 'Epic', 'UnrealEngineLauncher', 'LauncherInstalled.dat');
  if (!fs.existsSync(installedDat)) return null;

  try {
    const parsed = JSON.parse(fs.readFileSync(installedDat, 'utf8')) as {
      InstallationList?: Array<{ AppName?: string; InstallLocation?: string }>;
    };
    const fn = parsed.InstallationList?.find((x) => x.AppName === 'Fortnite');
    return fn?.InstallLocation || null;
  } catch {
    return null;
  }
}

export async function getDotnetStatus(): Promise<DotnetStatus> {
  try {
    const { stdout } = await execFileAsync('dotnet', ['--list-sdks'], { timeout: 5000 });
    const sdks = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const hasNet10 = sdks.some((line) => line.startsWith('10.'));
    return { installed: sdks.length > 0, hasNet10, sdks };
  } catch {
    return { installed: false, hasNet10: false, sdks: [] };
  }
}

function resolvePaksDir(customPaksDir?: string): {
  detectedInstallDir: string | null;
  paksDir: string | null;
} {
  const detectedInstallDir = detectFortniteInstallDir();
  const candidate =
    (customPaksDir && customPaksDir.trim()) ||
    (detectedInstallDir ? path.join(detectedInstallDir, 'FortniteGame', 'Content', 'Paks') : '');
  return {
    detectedInstallDir,
    paksDir: candidate ? path.resolve(candidate) : null,
  };
}

export async function inspectPaksDirectory(customPaksDir?: string): Promise<PaksInspectionResult> {
  const { detectedInstallDir, paksDir } = resolvePaksDir(customPaksDir);
  const dotnet = await getDotnetStatus();

  if (!paksDir) {
    return {
      platform: process.platform,
      detectedInstallDir,
      paksDir: null,
      paksExists: false,
      oodleDllPath: null,
      utocCount: 0,
      ucasCount: 0,
      utocSamples: [],
      dotnet,
    };
  }

  if (!fs.existsSync(paksDir) || !fs.statSync(paksDir).isDirectory()) {
    return {
      platform: process.platform,
      detectedInstallDir,
      paksDir,
      paksExists: false,
      oodleDllPath: null,
      utocCount: 0,
      ucasCount: 0,
      utocSamples: [],
      dotnet,
      error: 'Указанная папка Content\\Paks не найдена',
    };
  }

  const entries = fs.readdirSync(paksDir);
  const utocs = entries.filter((f) => f.toLowerCase().endsWith('.utoc')).sort();
  const ucas = entries.filter((f) => f.toLowerCase().endsWith('.ucas'));

  const win64Dir = path.resolve(paksDir, '..', '..', 'Binaries', 'Win64');
  let oodleDllPath: string | null = null;
  if (fs.existsSync(win64Dir)) {
    const dll = fs.readdirSync(win64Dir).find((f) => /^oo2core_.*_win64\.dll$/i.test(f));
    if (dll) oodleDllPath = path.join(win64Dir, dll);
  }

  const priority = [
    'global.utoc',
    'pakchunk30-WindowsClient.utoc',
    ...utocs.filter((f) => f !== 'global.utoc' && f !== 'pakchunk30-WindowsClient.utoc').slice(0, 11),
  ];
  const uniqueNames = [...new Set(priority)].filter((f) => utocs.includes(f));
  const utocSamples: UtocHeaderInfo[] = [];

  for (const name of uniqueNames) {
    const safeFile = path.resolve(paksDir, path.basename(name));
    if (!safeFile.startsWith(paksDir + path.sep)) continue;
    try {
      const stat = fs.statSync(safeFile);
      const fd = fs.openSync(safeFile, 'r');
      const headerBuf = Buffer.alloc(144);
      fs.readSync(fd, headerBuf, 0, 144, 0);
      fs.closeSync(fd);
      utocSamples.push(parseUtocHeader(headerBuf, name, stat.size));
    } catch {
      // Skip unreadable file
    }
  }

  return {
    platform: process.platform,
    detectedInstallDir,
    paksDir,
    paksExists: true,
    oodleDllPath,
    utocCount: utocs.length,
    ucasCount: ucas.length,
    utocSamples,
    dotnet,
  };
}

export async function runCue4AssetScan(
  customPaksDir: string | undefined,
  assetIds: string[],
): Promise<Cue4ScanResult> {
  const { paksDir } = resolvePaksDir(customPaksDir);
  if (!paksDir || !fs.existsSync(paksDir) || !fs.statSync(paksDir).isDirectory()) {
    throw new Error('Папка Content\\Paks не найдена');
  }

  const dotnet = await getDotnetStatus();
  if (!dotnet.hasNet10) {
    throw new Error(
      'Для CUE4Parse 44.00 нужен .NET 10 SDK. Установи в PowerShell: winget install Microsoft.DotNet.SDK.10',
    );
  }

  const cleanIds = assetIds
    .map((id) => id.trim())
    .filter((id) => /^[A-Za-z0-9_.-]{2,128}$/.test(id));
  if (!cleanIds.length) {
    throw new Error('Список ID для сканирования пуст');
  }

  const aes = await getFortniteAes();
  const mappings = await ensureMappingsFile().catch(() => null);
  const cue4Csproj = await ensureCue4ParseSource().catch(() => null);
  const projectDir = path.resolve(import.meta.dirname, '..', 'swapper-cli');
  const tmpFile = path.join(os.tmpdir(), `ezfn-scan-${crypto.randomUUID()}.json`);

  if (cue4Csproj) {
    const assetsJson = path.join(projectDir, 'obj', 'project.assets.json');
    if (fs.existsSync(assetsJson)) {
      try {
        const raw = fs.readFileSync(assetsJson, 'utf8');
        if (!raw.includes('ezfn-cue4parse-431b529')) {
          fs.rmSync(path.join(projectDir, 'obj'), { recursive: true, force: true });
        }
      } catch {
        // Ignore obj cache check failure
      }
    }
  }

  try {
    fs.writeFileSync(
      tmpFile,
      JSON.stringify({
        paksDir,
        mainKey: aes.mainKey,
        dynamicKeys: aes.dynamicKeys,
        assetIds: cleanIds,
        mappingsPath: mappings?.path || null,
      }),
      'utf8',
    );

    const dotnetArgs = [
      'run',
      '--project',
      projectDir,
      '-p:CUE4PARSE_SKIP_NATIVE=true',
      ...(cue4Csproj ? [`-p:Cue4ParseProject=${cue4Csproj}`] : []),
      '--',
      'scan',
      tmpFile,
    ];

    const { stdout, stderr } = await execFileAsync('dotnet', dotnetArgs, {
      timeout: 180000,
      maxBuffer: 16 * 1024 * 1024,
    });

    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith('{') && l.endsWith('}'));
    const lastJson = lines[lines.length - 1];
    if (!lastJson) {
      throw new Error(`SwapperCli не вернул JSON: ${(stderr || stdout).slice(0, 400)}`);
    }
    return JSON.parse(lastJson) as Cue4ScanResult;
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // Ignore cleanup error
    }
  }
}
