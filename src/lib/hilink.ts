/**
 * Huawei HiLink XML API client for Mobile WiFi routers such as Huawei E5586 (default 192.168.8.1).
 *
 * Security note:
 * - Never guesses, cracks, or brute-forces SIM-Lock (NCK) unlock codes.
 * - `verifySimLock` only submits an official unlock code explicitly entered and confirmed by the user.
 */

import { decodeSmsContent, type SmsMessage } from './sms';

export const HILINK_DEFAULT_HOST = '192.168.8.1';

export class HiLinkError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'HiLinkError';
    this.code = code;
  }
}

export interface HiLinkSession {
  host: string;
  cookie: string;
  token: string;
}

export interface HiLinkSimLock {
  simLockEnable: boolean;
  remainTimes: number;
  pSimLockEnable: boolean;
  pRemainTimes: number | null;
}

export interface HiLinkPinStatus {
  simState: string;
  pinOptState: string;
  pinTimes: number | null;
  pukTimes: number | null;
}

export interface HiLinkDeviceInfo {
  deviceName: string;
  serialNumber: string;
  imei: string;
  imsi: string;
  iccid: string;
  hardwareVersion: string;
  softwareVersion: string;
  webUiVersion: string;
  macAddress: string;
}

export interface HiLinkMonitoring {
  connectionStatus: string;
  signalIcon: number;
  networkType: string;
  batteryPercent: number | null;
  batteryStatus: string;
  simStatus: string;
  currentUsers: number | null;
}

export interface HiLinkPlmn {
  fullName: string;
  shortName: string;
  numeric: string;
}

export interface HiLinkSnapshot {
  host: string;
  loggedIn: boolean;
  simLock: HiLinkSimLock | null;
  pinStatus: HiLinkPinStatus | null;
  monitoring: HiLinkMonitoring | null;
  plmn: HiLinkPlmn | null;
  device: HiLinkDeviceInfo | null;
}

/* ---------- Pure JS SHA-256 (works inside HTTP Android WebViews where crypto.subtle is unavailable) ---------- */

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(value: number, shift: number): number {
  return (value >>> shift) | (value << (32 - shift));
}

export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

export function encodeHiLinkPasswordType4(username: string, password: string, token: string): string {
  const pass1 = btoa(sha256Hex(password));
  return btoa(sha256Hex(username + pass1 + token));
}

/* ---------- XML Helpers ---------- */

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function readXmlTag(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
  const match = re.exec(xml);
  if (!match?.[1]) return '';
  return match[1]
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

export function readXmlBlocks(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gi');
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    if (match[1]) out.push(match[1]);
  }
  return out;
}

function toIntOrNull(value: string): number | null {
  if (!value.trim()) return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

export function parseHiLinkError(xml: string): { code: string; message: string } | null {
  if (!/<error[\s>]/i.test(xml)) return null;
  const code = readXmlTag(xml, 'code') || 'error';
  const msg = readXmlTag(xml, 'message');
  return { code, message: msg || hiLinkErrorMessage(code) };
}

export function hiLinkErrorMessage(code: string): string {
  const map: Record<string, string> = {
    '100002': 'Endpoint tidak didukung oleh firmware router ini.',
    '100003': 'Akses ditolak. Silakan login admin router terlebih dahulu.',
    '100004': 'Sistem router sedang sibuk.',
    '108001': 'Username salah.',
    '108002': 'Password admin router salah.',
    '108003': 'Sudah ada sesi login aktif pada perangkat ini.',
    '108006': 'Username atau password salah.',
    '108007': 'Terlalu banyak percobaan login. Tunggu beberapa menit.',
    '111019': 'Kode kunci SIM salah atau format tidak diterima.',
    '111020': 'Perangkat sudah terkunci permanen karena percobaan habis.',
    '111021': 'Kode kunci SIM tidak valid untuk perangkat ini.',
    '125001': 'Token sesi tidak valid. Muat ulang status router.',
    '125002': 'Token sesi kedaluwarsa. Muat ulang status router.',
    '125003': 'Token verifikasi sesi tidak cocok.',
  };
  return map[code] ?? `Router mengembalikan kode error ${code}.`;
}

/* ---------- Network Transport ---------- */

function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

function isLocalDevServer(): boolean {
  if (typeof window === 'undefined') return false;
  const { hostname, protocol } = window.location;
  return (
    protocol === 'http:' &&
    (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.startsWith('192.168.'))
  );
}

function normalizeHost(input: string): string {
  const host = input
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/[/#?].*$/, '');
  return host || HILINK_DEFAULT_HOST;
}

function extractSessionCookie(setCookie: string): string {
  if (!setCookie) return '';
  const match = /SessionID=[^;,\s]+/i.exec(setCookie);
  return match ? match[0] : setCookie.split(';')[0]?.trim() || '';
}

async function hiLinkRequest(
  session: HiLinkSession,
  method: 'GET' | 'POST',
  path: string,
  body?: string
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    let res: Response;
    if (!isCapacitorNative() && isLocalDevServer()) {
      const headers: Record<string, string> = {
        'X-Router-Host': session.host,
        'X-HiLink-Path': path,
      };
      if (session.token) headers['X-HiLink-Token'] = session.token;
      if (session.cookie) headers['X-HiLink-Cookie'] = session.cookie;
      if (method === 'POST') headers['Content-Type'] = 'text/xml; charset=UTF-8';
      res = await fetch('/api/hilink-proxy', {
        method,
        headers,
        body: method === 'POST' ? body : undefined,
        signal: controller.signal,
      });
      const nextToken = res.headers.get('x-hilink-token');
      const nextCookie = res.headers.get('x-hilink-cookie');
      if (nextToken) session.token = nextToken.split('#')[0] || nextToken;
      if (nextCookie) session.cookie = extractSessionCookie(nextCookie);
    } else {
      const headers: Record<string, string> = {
        Accept: 'text/xml, application/xml, */*',
      };
      if (session.token) headers['__RequestVerificationToken'] = session.token;
      if (session.cookie) headers['Cookie'] = session.cookie;
      if (method === 'POST') {
        headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
      }
      res = await fetch(`http://${session.host}${path}`, {
        method,
        headers,
        body: method === 'POST' ? body : undefined,
        credentials: 'include',
        signal: controller.signal,
      });
      const nextToken =
        res.headers.get('__requestverificationtokenone') ||
        res.headers.get('__requestverificationtoken');
      const nextCookie = res.headers.get('set-cookie');
      if (nextToken) session.token = nextToken.split('#')[0] || nextToken;
      if (nextCookie) session.cookie = extractSessionCookie(nextCookie);
    }

    const text = await res.text();
    if (!text.trim()) {
      throw new HiLinkError('empty', 'Router tidak memberikan respons.');
    }
    return text;
  } catch (err) {
    if (err instanceof HiLinkError) throw err;
    const isHttpsWeb =
      typeof window !== 'undefined' &&
      !isCapacitorNative() &&
      window.location.protocol === 'https:';
    throw new HiLinkError(
      'network',
      isHttpsWeb
        ? `Tidak dapat mengakses http://${session.host} dari halaman HTTPS. Buka melalui APK Android atau http://localhost:3000 saat terhubung ke Wi-Fi Huawei E5586.`
        : `Tidak dapat menjangkau Huawei E5586 di http://${session.host}. Pastikan HP terhubung ke Wi-Fi HUAWEI_E5586.`
    );
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- HiLink API Methods ---------- */

export async function openHiLinkSession(hostInput = HILINK_DEFAULT_HOST): Promise<HiLinkSession> {
  const session: HiLinkSession = {
    host: normalizeHost(hostInput),
    cookie: '',
    token: '',
  };
  const xml = await hiLinkRequest(session, 'GET', '/api/webserver/SesTokInfo');
  const err = parseHiLinkError(xml);
  if (err) throw new HiLinkError(err.code, err.message);
  const sesInfo = readXmlTag(xml, 'SesInfo');
  const tokInfo = readXmlTag(xml, 'TokInfo');
  if (sesInfo) session.cookie = extractSessionCookie(sesInfo);
  if (tokInfo) session.token = tokInfo;
  if (!session.token && !session.cookie) {
    throw new HiLinkError('not-hilink', `Perangkat di http://${session.host} tidak merespons sebagai Huawei HiLink.`);
  }
  return session;
}

export async function loginHiLink(
  session: HiLinkSession,
  username: string,
  password: string
): Promise<void> {
  const user = username.trim() || 'admin';
  const stateXml = await hiLinkRequest(session, 'GET', '/api/user/state-login').catch(() => '');
  const state = readXmlTag(stateXml, 'State');
  if (state === '0') return; // already logged in

  const passType = readXmlTag(stateXml, 'password_type') || '4';
  const encodedPassword =
    passType === '4'
      ? encodeHiLinkPasswordType4(user, password, session.token)
      : btoa(password);

  const payload = `<?xml version="1.0" encoding="UTF-8"?><request><Username>${escapeXml(user)}</Username><Password>${escapeXml(encodedPassword)}</Password><password_type>${escapeXml(passType)}</password_type></request>`;
  const resXml = await hiLinkRequest(session, 'POST', '/api/user/login', payload);
  const err = parseHiLinkError(resXml);
  if (err) throw new HiLinkError(err.code, err.message);

  // Refresh SesTokInfo after login so verification token matches the authenticated session.
  const fresh = await hiLinkRequest(session, 'GET', '/api/webserver/SesTokInfo').catch(() => '');
  const freshTok = readXmlTag(fresh, 'TokInfo');
  const freshSes = readXmlTag(fresh, 'SesInfo');
  if (freshTok) session.token = freshTok;
  if (freshSes) session.cookie = extractSessionCookie(freshSes);
}

export function parseSimLockXml(xml: string): HiLinkSimLock | null {
  if (parseHiLinkError(xml)) return null;
  const enableRaw = readXmlTag(xml, 'SimLockEnable');
  const remainRaw = readXmlTag(xml, 'SimLockRemainTimes');
  if (!enableRaw && !remainRaw) return null;
  return {
    simLockEnable: enableRaw === '1',
    remainTimes: toIntOrNull(remainRaw) ?? 0,
    pSimLockEnable: readXmlTag(xml, 'pSimLockEnable') === '1',
    pRemainTimes: toIntOrNull(readXmlTag(xml, 'pSimLockRemainTimes')),
  };
}

export async function fetchHiLinkSnapshot(session: HiLinkSession): Promise<HiLinkSnapshot> {
  const stateXml = await hiLinkRequest(session, 'GET', '/api/user/state-login').catch(() => '');
  const loggedIn = readXmlTag(stateXml, 'State') === '0';

  const simLockXml = await hiLinkRequest(session, 'GET', '/api/pin/simlock').catch(() => '');
  const pinXml = await hiLinkRequest(session, 'GET', '/api/pin/status').catch(() => '');
  const monXml = await hiLinkRequest(session, 'GET', '/api/monitoring/status').catch(() => '');
  const plmnXml = await hiLinkRequest(session, 'GET', '/api/net/current-plmn').catch(() => '');
  const devXml = await hiLinkRequest(session, 'GET', '/api/device/information').catch(() => '');

  const simLock = parseSimLockXml(simLockXml);

  const pinStatus: HiLinkPinStatus | null = parseHiLinkError(pinXml) || !pinXml
    ? null
    : {
        simState: readXmlTag(pinXml, 'SimState'),
        pinOptState: readXmlTag(pinXml, 'PinOptState'),
        pinTimes: toIntOrNull(readXmlTag(pinXml, 'SimPinTimes')),
        pukTimes: toIntOrNull(readXmlTag(pinXml, 'SimPukTimes')),
      };

  const monitoring: HiLinkMonitoring | null = parseHiLinkError(monXml) || !monXml
    ? null
    : {
        connectionStatus: readXmlTag(monXml, 'ConnectionStatus'),
        signalIcon: toIntOrNull(readXmlTag(monXml, 'SignalIcon')) ?? 0,
        networkType: readXmlTag(monXml, 'CurrentNetworkType'),
        batteryPercent: toIntOrNull(readXmlTag(monXml, 'BatteryPercent')),
        batteryStatus: readXmlTag(monXml, 'BatteryStatus'),
        simStatus: readXmlTag(monXml, 'SimStatus'),
        currentUsers: toIntOrNull(readXmlTag(monXml, 'CurrentWifiUser')),
      };

  const plmn: HiLinkPlmn | null = parseHiLinkError(plmnXml) || !plmnXml
    ? null
    : {
        fullName: readXmlTag(plmnXml, 'FullName'),
        shortName: readXmlTag(plmnXml, 'ShortName'),
        numeric: readXmlTag(plmnXml, 'Numeric'),
      };

  const device: HiLinkDeviceInfo | null = parseHiLinkError(devXml) || !devXml
    ? null
    : {
        deviceName: readXmlTag(devXml, 'DeviceName'),
        serialNumber: readXmlTag(devXml, 'SerialNumber'),
        imei: readXmlTag(devXml, 'Imei'),
        imsi: readXmlTag(devXml, 'Imsi'),
        iccid: readXmlTag(devXml, 'Iccid'),
        hardwareVersion: readXmlTag(devXml, 'HardwareVersion'),
        softwareVersion: readXmlTag(devXml, 'SoftwareVersion'),
        webUiVersion: readXmlTag(devXml, 'WebUIVersion'),
        macAddress: readXmlTag(devXml, 'MacAddress1'),
      };

  return {
    host: session.host,
    loggedIn,
    simLock,
    pinStatus,
    monitoring,
    plmn,
    device,
  };
}

/**
 * Submits an official carrier SIM-Lock unlock code (NCK) entered manually by the user.
 * Never retries automatically and never guesses codes.
 */
export async function submitOfficialSimUnlockCode(
  session: HiLinkSession,
  unlockCode: string
): Promise<void> {
  const code = unlockCode.trim();
  if (!code || code.length < 4 || code.length > 32) {
    throw new HiLinkError('invalid', 'Masukkan kode kunci SIM (NCK) resmi yang valid dari ISP.');
  }
  const payload = `<?xml version="1.0" encoding="UTF-8"?><request><SimLockCode>${escapeXml(code)}</SimLockCode></request>`;
  const xml = await hiLinkRequest(session, 'POST', '/api/pin/verify-simlock', payload);
  const err = parseHiLinkError(xml);
  if (err) throw new HiLinkError(err.code, err.message);
  if (!/^OK$/i.test(readXmlTag(xml, 'response'))) {
    throw new HiLinkError('rejected', 'Kode kunci SIM ditolak oleh perangkat.');
  }
}

/* ---------- Huawei HiLink SMS Inbox ---------- */

export function parseHiLinkSmsXml(xml: string): SmsMessage[] {
  const blocks = readXmlBlocks(xml, 'Message');
  return blocks
    .map((block, idx) => {
      const id = readXmlTag(block, 'Index') || `hilink-${idx}`;
      const sender = readXmlTag(block, 'Phone') || 'Tidak diketahui';
      const rawContent = readXmlTag(block, 'Content');
      const content = decodeSmsContent(rawContent);
      const timestamp = readXmlTag(block, 'Date');
      const smstat = readXmlTag(block, 'Smstat'); // 0 = unread, 1 = read
      const sortTime = Date.parse(timestamp.replace(' ', 'T')) || Date.parse(timestamp) || 0;
      return {
        id: `hilink-${id}`,
        index: id,
        sender,
        content,
        timestamp,
        sortTime,
        unread: smstat === '0',
      };
    })
    .sort((a, b) => b.sortTime - a.sortTime);
}

export async function fetchHiLinkSmsList(
  session: HiLinkSession,
  readCount = 30
): Promise<SmsMessage[]> {
  const payload = `<?xml version="1.0" encoding="UTF-8"?><request><PageIndex>1</PageIndex><ReadCount>${Math.max(1, Math.min(50, readCount))}</ReadCount><BoxType>1</BoxType><SortType>0</SortType><Ascending>0</Ascending><UnreadPreferred>0</UnreadPreferred></request>`;
  const xml = await hiLinkRequest(session, 'POST', '/api/sms/sms-list', payload);
  const err = parseHiLinkError(xml);
  if (err) throw new HiLinkError(err.code, err.message);
  return parseHiLinkSmsXml(xml);
}

export async function markHiLinkSmsRead(session: HiLinkSession, index: string): Promise<void> {
  const payload = `<?xml version="1.0" encoding="UTF-8"?><request><Index>${escapeXml(index)}</Index></request>`;
  const xml = await hiLinkRequest(session, 'POST', '/api/sms/set-read', payload);
  const err = parseHiLinkError(xml);
  if (err) throw new HiLinkError(err.code, err.message);
}

export async function deleteHiLinkSms(session: HiLinkSession, index: string): Promise<void> {
  const payload = `<?xml version="1.0" encoding="UTF-8"?><request><Index>${escapeXml(index)}</Index></request>`;
  const xml = await hiLinkRequest(session, 'POST', '/api/sms/delete-sms', payload);
  const err = parseHiLinkError(xml);
  if (err) throw new HiLinkError(err.code, err.message);
}

export function describeHiLinkSimState(simState: string | undefined, simLockEnable: boolean): {
  label: string;
  tone: 'success' | 'warn' | 'danger' | 'neutral';
  detail: string;
} {
  if (simLockEnable) {
    return {
      label: 'Terkunci ISP (SIM Lock)',
      tone: 'danger',
      detail:
        'Perangkat Huawei terkunci ke ISP asal. Kartu SIM operator lain tidak dapat dipakai untuk internet sampai kode kunci SIM resmi dari ISP dimasukkan.',
    };
  }
  switch (simState) {
    case '257':
      return {
        label: 'SIM Siap',
        tone: 'success',
        detail: 'Kartu SIM terbaca normal dan siap terhubung ke jaringan seluler.',
      };
    case '255':
      return {
        label: 'SIM Tidak Terdeteksi',
        tone: 'danger',
        detail: 'Pastikan kartu SIM terpasang rapat di slot modem Huawei E5586.',
      };
    case '260':
      return {
        label: 'PIN SIM Diperlukan',
        tone: 'warn',
        detail: 'Kartu SIM dilindungi kode PIN. Masukkan PIN di halaman admin router.',
      };
    case '261':
      return {
        label: 'PUK SIM Diperlukan',
        tone: 'danger',
        detail: 'Kartu SIM terkunci PUK. Hubungi operator SIM untuk mendapatkan kode PUK.',
      };
    case '262':
      return {
        label: 'SIM Lock Permanen / Salah',
        tone: 'danger',
        detail: 'Kesempatan membuka kunci SIM sudah habis atau kartu tidak diizinkan.',
      };
    default:
      return {
        label: simState ? `Status SIM: ${simState}` : 'Tidak diketahui',
        tone: 'neutral',
        detail: 'Hubungkan ke Wi-Fi Huawei E5586 untuk membaca status SIM terbaru.',
      };
  }
}

export function describeHiLinkConnection(status: string | undefined): string {
  switch (status) {
    case '901':
      return 'Terhubung ke Internet';
    case '900':
      return 'Menghubungkan…';
    case '902':
      return 'Terputus';
    case '903':
      return 'Memutuskan…';
    default:
      return status ? `Status ${status}` : 'Tidak tersedia';
  }
}
