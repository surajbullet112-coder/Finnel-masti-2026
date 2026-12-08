// @ts-nocheck
import React, { useEffect, useState } from 'react';
import {
  HardDrive,
  Globe,
  Download,
  Copy,
  Check,
  Laptop,
  Database,
  Server,
  ShieldCheck,
  ExternalLink,
  RefreshCw,
  FolderOpen,
  Terminal,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.js';
import { useToast } from './Toast.js';
import { api } from '../services/api.js';
import {
  getApiBaseUrl,
  getPublicServerUrl,
  setCustomServerUrl,
} from '../utils/apiUrl.js';

interface StorageInfo {
  storageMode: 'local' | 'auto';
  localDiskRoot: string;
  localUploadsDir: string;
  localStateFile: string;
  publicUrl: string;
  supabaseConfigured: boolean;
}

const sanitizePlainConfigValue = (raw: string, fallback: string): string => {
  const cleaned = String(raw || '')
    .replace(/[\r\n"&|<>^%!`$;]/g, '')
    .trim();
  return cleaned || fallback;
};

const sanitizePortValue = (raw: string): string => {
  const num = Number.parseInt(String(raw || '').trim(), 10);
  if (!Number.isFinite(num) || num < 1 || num > 65535) return '3000';
  return String(num);
};

export const ServerSetupHub: React.FC = () => {
  const { isAdmin, isAuthenticated } = useAuth();
  const { showToast } = useToast();

  const defaultOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const [storageMode, setStorageMode] = useState<'local' | 'auto'>('local');
  const [diskFolder, setDiskFolder] = useState<string>('D:\\MastiBaseData');
  const [publicUrl, setPublicUrl] = useState<string>(() => getApiBaseUrl() || getPublicServerUrl() || defaultOrigin);
  const [port, setPort] = useState<string>('3000');

  const [serverInfo, setServerInfo] = useState<StorageInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadStorageInfo = async () => {
    if (!isAuthenticated || !isAdmin) return;
    setLoadingInfo(true);
    try {
      const res = await api.getSystemStorageInfo();
      if (res?.success) {
        setServerInfo({
          storageMode: res.storageMode === 'local' ? 'local' : 'auto',
          localDiskRoot: res.localDiskRoot || '',
          localUploadsDir: res.localUploadsDir || '',
          localStateFile: res.localStateFile || '',
          publicUrl: res.publicUrl || defaultOrigin,
          supabaseConfigured: Boolean(res.supabaseConfigured),
        });
      }
    } catch {
      // Non-fatal UI status refresh
    } finally {
      setLoadingInfo(false);
    }
  };

  useEffect(() => {
    loadStorageInfo();
  }, [isAuthenticated, isAdmin]);

  const safeMode = storageMode === 'local' ? 'local' : 'auto';
  const safeDisk = sanitizePlainConfigValue(diskFolder, '%~dp0mastibase-data');
  const safePublicUrl = sanitizePlainConfigValue(publicUrl.replace(/\/+$/, ''), 'http://localhost:3000');
  const safePort = sanitizePortValue(port);

  const generatedEnvText = [
    '# MastiBase Computer Disk & Own URL Configuration',
    `MASTIBASE_STORAGE_MODE="${safeMode}"`,
    `MASTIBASE_DATA_DIR="${safeDisk.replace(/\\/g, '\\\\')}"`,
    `MASTIBASE_PUBLIC_URL="${safePublicUrl}"`,
    `VITE_PUBLIC_SERVER_URL="${safePublicUrl}"`,
    `PORT="${safePort}"`,
    'HOST="0.0.0.0"',
    '',
  ].join('\n');

  const generatedBatText = [
    '@echo off',
    'title MastiBase Computer Server (Local Disk Edition)',
    'setlocal enabledelayedexpansion',
    '',
    'set "PATH=%~dp0;%~dp0nodejs;C:\\nodejs;C:\\Program Files\\nodejs;%PATH%"',
    '',
    'where node >nul 2>nul',
    'if errorlevel 1 (',
    '  echo [ERROR] Node.js computer me install nahi hai!',
    '  echo Windows 7 ke liye VxKex + Node.js ya Node-Legacy Win7 ZIP use karein.',
    '  pause',
    '  exit /b 1',
    ')',
    '',
    'set NODE_SKIP_PLATFORM_CHECK=1',
    'node -v >nul 2>nul',
    'if errorlevel 1 (',
    '  echo [ERROR] node.exe Windows 7 KERNEL32.dll error de raha hai!',
    '  echo VxKex install karke node.exe Properties me Enable VxKex tick karein.',
    '  pause',
    '  exit /b 1',
    ')',
    '',
    `set PORT=${safePort}`,
    'set HOST=0.0.0.0',
    `set MASTIBASE_STORAGE_MODE=${safeMode}`,
    `set "MASTIBASE_DATA_DIR=${safeDisk}"`,
    `set "MASTIBASE_PUBLIC_URL=${safePublicUrl}"`,
    '',
    'if not exist "%MASTIBASE_DATA_DIR%\\uploads" mkdir "%MASTIBASE_DATA_DIR%\\uploads"',
    'if not exist "%MASTIBASE_DATA_DIR%\\state" mkdir "%MASTIBASE_DATA_DIR%\\state"',
    '',
    'if not exist "%~dp0node_modules" (',
    '  echo [MastiBase] Pehli baar setup ho raha hai (npm install)...',
    '  pushd "%~dp0"',
    '  call npm install --no-audit --no-fund',
    '  popd',
    '  if errorlevel 1 (',
    '    pause',
    '    exit /b 1',
    '  )',
    ')',
    '',
    'if not exist "%~dp0.output\\server\\index.mjs" (',
    '  echo [MastiBase] Computer disk server build ho raha hai...',
    '  pushd "%~dp0"',
    '  call npm run build:node',
    '  popd',
    ')',
    '',
    'echo =======================================================',
    `echo  Server URL   : http://localhost:${safePort}`,
    `echo  Own Public   : ${safePublicUrl}`,
    `echo  Disk Folder  : ${safeDisk}`,
    `echo  Storage Mode : ${safeMode}`,
    'echo =======================================================',
    'pushd "%~dp0"',
    'node "%~dp0start-server.mjs"',
    'popd',
    'pause',
    '',
  ].join('\r\n');

  const tunnelCmd = `cloudflared tunnel --url http://localhost:${safePort}`;

  const triggerDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('success', `${filename} Downloaded!`, 'Is file ko apne computer ke project folder mein rakhein.');
  };

  const handleCopy = (text: string, id: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    showToast('success', 'Copied!', `${label} copy ho gaya hai.`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleApplyUrlToBrowser = () => {
    let clean = publicUrl.trim().replace(/\/+$/, '');
    if (clean && !clean.startsWith('http://') && !clean.startsWith('https://')) {
      clean = `https://${clean}`;
    }
    setCustomServerUrl(clean);
    setPublicUrl(clean || defaultOrigin);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('masti_server_url_changed'));
    }
    showToast('success', 'Browser URL Updated!', clean ? `App ab ${clean} se connect hai.` : 'Default server active.');
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-slate-900 via-indigo-950/50 to-cyan-950/50 border border-slate-800 p-6 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-xs font-bold mb-2.5">
              <Laptop className="w-3.5 h-3.5" />
              <span>Windows 7 / PC Local Disk & Own-URL Studio</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-white">
              Apne Computer Par Host Karein
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-1.5 max-w-2xl">
              Saare videos, photos aur database apne computer ki hard disk par store karein aur apne khud ke domain/URL se chalayein — aur chahein to Supabase backup bhi saath rakh sakte hain.
            </p>
          </div>

          <a
            href="https://github.com/surajbullet88-stack/masti-basen/archive/refs/heads/main.zip"
            target="_blank"
            rel="noreferrer"
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>1-Click Full Project ZIP Download</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* Live Backend Disk Status */}
      <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Server className="w-4 h-4 text-emerald-400" />
            <span>Current Active Server Status</span>
          </h3>
          {isAdmin && (
            <button
              type="button"
              onClick={loadStorageInfo}
              className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingInfo ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-[11px] text-slate-400 font-semibold block">Storage Engine</span>
            <span className="text-xs font-bold text-emerald-400 mt-1 block">
              {serverInfo
                ? serverInfo.storageMode === 'local'
                  ? '100% Local Computer Disk Only'
                  : serverInfo.supabaseConfigured
                    ? 'Hybrid (Local Disk + Supabase Intact)'
                    : 'Local Disk (Supabase Optional)'
                : 'Hybrid / Local Disk Ready'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-[11px] text-slate-400 font-semibold block">Active Public URL</span>
            <span className="text-xs font-mono text-cyan-300 mt-1 block truncate">
              {serverInfo?.publicUrl || getPublicServerUrl()}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-[11px] text-slate-400 font-semibold block">Disk Folder (Uploads & DB)</span>
            <span className="text-xs font-mono text-indigo-300 mt-1 block truncate">
              {serverInfo?.localDiskRoot || (isAdmin ? './mastibase-data' : 'Admin login par exact path dikhega')}
            </span>
          </div>
        </div>
      </div>

      {/* Configurator + 1-Click Generator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 sm:p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-cyan-400" />
            <span>1. Apne Computer Aur URL Ki Setting Chunein</span>
          </h3>

          {/* Storage Mode */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-300 block">Data Store Mode</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setStorageMode('local')}
                className={`p-3 rounded-xl border text-left transition-all ${
                  storageMode === 'local'
                    ? 'bg-emerald-950/40 border-emerald-500 text-white'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-bold">
                  <HardDrive className="w-4 h-4 text-emerald-400" />
                  <span>100% Disk Only</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Saara data sirf computer disk par (bina kisi 3rd-party storage ke).
                </p>
              </button>

              <button
                type="button"
                onClick={() => setStorageMode('auto')}
                className={`p-3 rounded-xl border text-left transition-all ${
                  storageMode === 'auto'
                    ? 'bg-indigo-950/40 border-indigo-500 text-white'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-bold">
                  <Database className="w-4 h-4 text-indigo-400" />
                  <span>Hybrid (+ Supabase)</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Computer disk ke saath Supabase cloud sync bhi chalu rahega.
                </p>
              </button>
            </div>
          </div>

          {/* Disk Folder Input */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 block">
              Computer Disk Folder Path (Jahan videos/data save honge)
            </label>
            <input
              type="text"
              value={diskFolder}
              onChange={(e) => setDiskFolder(e.target.value)}
              placeholder="D:\MastiBaseData"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs sm:text-sm font-mono text-white focus:outline-none focus:border-cyan-500"
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {['D:\\MastiBaseData', 'C:\\MastiBaseData', './mastibase-data'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDiskFolder(preset)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-300"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Own Public URL */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 block">
              Apna Khud Ka URL / Domain
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={publicUrl}
                onChange={(e) => setPublicUrl(e.target.value)}
                placeholder="https://media.yourdomain.com ya http://localhost:3000"
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs sm:text-sm font-mono text-cyan-300 focus:outline-none focus:border-cyan-500"
              />
              <button
                type="button"
                onClick={handleApplyUrlToBrowser}
                className="px-3.5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold shrink-0"
              >
                Connect Browser
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => setPublicUrl(`http://localhost:${safePort}`)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-300"
              >
                http://localhost:{safePort}
              </button>
              <button
                type="button"
                onClick={() => setPublicUrl(defaultOrigin)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-300"
              >
                Current URL
              </button>
            </div>
          </div>

          {/* Port */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 block">Server Port</label>
            <input
              type="text"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              className="w-32 px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
            />
          </div>

          {/* 1-Click Download Personalized Config Files */}
          <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => triggerDownload('start-windows7.bat', generatedBatText)}
              className="py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg"
            >
              <Download className="w-4 h-4" />
              <span>Download start-windows7.bat</span>
            </button>

            <button
              type="button"
              onClick={() => triggerDownload('.env', generatedEnvText)}
              className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-bold flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4 text-cyan-400" />
              <span>Download .env File</span>
            </button>
          </div>
        </div>

        {/* Visual Step-by-Step Guide + Live Tunnel */}
        <div className="p-5 sm:p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>2. Computer Par Chalane Ka 4-Step Tarika</span>
          </h3>

          <ol className="space-y-3 text-xs text-slate-300">
            <li className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="font-bold text-white">Step 1: Node.js + Windows 7 Fix (KERNEL32 Error Solution)</div>
              <p className="text-slate-400">
                Windows 10/11 par official Node.js seedha chal jata hai. <strong>Windows 7</strong> par official Node v20 mein <code className="text-rose-300">GetSystemTimePreciseAsFileTime</code> error aata hai — isse fix karne ke liye:
              </p>
              <div className="flex flex-wrap gap-3 pt-0.5">
                <a
                  href="https://github.com/i486/VxKex/releases"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-cyan-400 hover:underline font-semibold"
                >
                  <span>1. VxKex Install Karein (Win7 Fix)</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href="https://github.com/Alex313031/node-legacy/releases"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-emerald-400 hover:underline font-semibold"
                >
                  <span>2. Node-Legacy Win7 ZIP</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <p className="text-[11px] text-slate-400">
                VxKex install karke <code className="text-cyan-300">node.exe</code> par Right-Click → Properties → <strong>VxKex</strong> tab → <strong>Enable VxKex for this program</strong> tick karein.
              </p>
            </li>

            <li className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
              <div className="font-bold text-white">Step 2: Project Folder Mein Files Rakhein</div>
              <p className="text-slate-400">
                Upar se <strong>Full Project ZIP</strong> extract karein aur left side se download ki gayi <code className="text-emerald-300">start-windows7.bat</code> aur <code className="text-cyan-300">.env</code> file usi folder mein daal dein.
              </p>
            </li>

            <li className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
              <div className="font-bold text-white">Step 3: Double-Click Karke Chalayein</div>
              <p className="text-slate-400">
                <code className="text-emerald-300">start-windows7.bat</code> par double-click karein. Server apne-aap install hokar <code className="text-cyan-300">http://localhost:{safePort}</code> par chal padega aur saara data <code className="text-indigo-300">{safeDisk}</code> mein store hoga.
              </p>
            </li>

            <li className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="font-bold text-white flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-cyan-400" />
                <span>Step 4: Apna Live Public URL (Internet Hosting)</span>
              </div>
              <p className="text-slate-400">
                Computer chalne ke baad bina port forwarding free HTTPS URL paane ke liye ye command chalayein:
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-[11px] font-mono text-cyan-300 overflow-x-auto">
                  {tunnelCmd}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopy(tunnelCmd, 'tunnel', 'Cloudflare Tunnel Command')}
                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white flex items-center gap-1 shrink-0"
                >
                  {copiedId === 'tunnel' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>Copy</span>
                </button>
              </div>
            </li>
          </ol>

          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Terminal className="w-4 h-4 text-indigo-400 shrink-0" />
              <span>Generated <code className="text-cyan-300">.env</code> preview ready</span>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(generatedEnvText, 'env', '.env Config')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1"
            >
              {copiedId === 'env' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>Copy .env</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
