/**
 * Automatic SIM reader & real router SMS inbox client for MiFi `himiapi/json`.
 *
 * Firmware HMIFI_X8S1U1W1_CM_V01_0727 does not document SMS commands in its public API,
 * so this module probes common command names strictly through the serialized queue and
 * allows configuring custom command IDs for other M6 / MiFi firmware variants.
 * No simulated or mock messages are ever returned.
 */

import { analyzeApnHealth, type ApnAuditResult, extractPlmn, type PlmnInfo } from './auto-apn';
import { call, RouterError } from './client';
import { present } from './notify';
import { readJson, writeJson } from './store';
import type { AllStatus, ApnInfo, Overview, RouterConfig, SimSet } from './types';

export interface SimSnapshot {
  ready: boolean;
  stateRaw: string;
  carrier: string;
  imsi: string;
  iccid: string;
  imei: string;
  plmn: PlmnInfo;
  slotCount: number;
  activeSlot: number;
  simNeedsPassword: boolean;
  simPassword: string;
  apnAudit: ApnAuditResult | null;
}

export interface SmsMessage {
  id: string;
  index?: string;
  sender: string;
  content: string;
  timestamp: string;
  sortTime: number;
  unread: boolean;
  raw?: Record<string, unknown>;
}

export interface SmsProbeEntry {
  cmdid: string;
  supported: boolean;
  reply: string;
  messageCount: number;
  error?: string;
}

export interface SmsConfig {
  /** Discovered or manually entered `cmdid` for listing SMS messages. */
  listCmd: string;
  /** Optional JSON object string sent as additional args with `listCmd`. */
  customParamsJson: string;
  /** Optional `cmdid` for marking a message as read on the router. */
  markReadCmd: string;
  /** Optional `cmdid` for deleting a message on the router. */
  deleteCmd: string;
  /** Automatically poll the router for new SMS while the inbox is open. */
  autoPoll: boolean;
  /** Poll interval in seconds. */
  pollIntervalSec: 15 | 30 | 60;
  /** Notify via toast/system notification when new SMS arrives. */
  notifyIncoming: boolean;
  /** Timestamp of the last unsuccessful full probe, used to avoid auto-probing repeatedly. */
  lastProbedAt: number;
  /** Whether the router answered any SMS command during probing. */
  probeStatus: 'unknown' | 'supported' | 'unsupported';
}

export const DEFAULT_SMS_CONFIG: SmsConfig = {
  listCmd: '',
  customParamsJson: '',
  markReadCmd: '',
  deleteCmd: '',
  autoPoll: true,
  pollIntervalSec: 30,
  notifyIncoming: true,
  lastProbedAt: 0,
  probeStatus: 'unknown',
};

export const SMS_COMMAND_CANDIDATES = [
  'getsmslist',
  'getsms',
  'getsmsinfo',
  'getmsglist',
  'getmessage',
  'getsmsbox',
  'getinbox',
  'readsms',
  'smslist',
  'get_sms_list',
] as const;

const SMS_CONFIG_KEY = 'sms.config';
const SMS_READ_IDS_KEY = 'sms.readIds';
const SMS_SEEN_IDS_KEY = 'sms.seenIds';
const SMS_PROBE_LOG_KEY = 'sms.probeLog';
const SIM_LAST_ID_KEY = 'sim.lastIdentity';

/* ---------- Live unread count event bus ---------- */

let currentUnreadCount = 0;
const unreadListeners = new Set<(count: number) => void>();

export function getSmsUnreadCount(): number {
  return currentUnreadCount;
}

export function setSmsUnreadCount(count: number): void {
  const safe = Math.max(0, Math.floor(count));
  if (safe === currentUnreadCount) return;
  currentUnreadCount = safe;
  unreadListeners.forEach((fn) => fn(safe));
}

export function onSmsUnreadChange(listener: (count: number) => void): () => void {
  unreadListeners.add(listener);
  return () => {
    unreadListeners.delete(listener);
  };
}

/* ---------- Persistence ---------- */

export async function loadSmsConfig(): Promise<SmsConfig> {
  const stored = await readJson<Partial<SmsConfig>>(SMS_CONFIG_KEY, {});
  return { ...DEFAULT_SMS_CONFIG, ...stored };
}

export function saveSmsConfig(config: SmsConfig): Promise<void> {
  return writeJson(SMS_CONFIG_KEY, config);
}

export async function loadProbeLog(): Promise<SmsProbeEntry[]> {
  return readJson<SmsProbeEntry[]>(SMS_PROBE_LOG_KEY, []);
}

function saveProbeLog(entries: SmsProbeEntry[]): Promise<void> {
  return writeJson(SMS_PROBE_LOG_KEY, entries);
}

export async function loadLocalReadIds(): Promise<Set<string>> {
  const list = await readJson<string[]>(SMS_READ_IDS_KEY, []);
  return new Set(Array.isArray(list) ? list : []);
}

export async function markLocalRead(id: string): Promise<void> {
  const ids = await loadLocalReadIds();
  ids.add(id);
  const trimmed = [...ids].slice(-500);
  await writeJson(SMS_READ_IDS_KEY, trimmed);
}

export async function loadSeenSmsIds(): Promise<Set<string>> {
  const list = await readJson<string[]>(SMS_SEEN_IDS_KEY, []);
  return new Set(Array.isArray(list) ? list : []);
}

async function saveSeenSmsIds(ids: Set<string>): Promise<void> {
  const trimmed = [...ids].slice(-500);
  await writeJson(SMS_SEEN_IDS_KEY, trimmed);
}

export interface StoredSimIdentity {
  iccid: string;
  imsi: string;
  carrier: string;
  ready: boolean;
}

export async function detectSimChange(snapshot: SimSnapshot): Promise<{
  changed: boolean;
  reason?: string;
}> {
  const prev = await readJson<StoredSimIdentity | null>(SIM_LAST_ID_KEY, null);
  const next: StoredSimIdentity = {
    iccid: snapshot.iccid,
    imsi: snapshot.imsi,
    carrier: snapshot.carrier,
    ready: snapshot.ready,
  };
  await writeJson(SIM_LAST_ID_KEY, next);
  if (!prev) return { changed: false };
  if (prev.ready !== next.ready) {
    return {
      changed: true,
      reason: next.ready
        ? `SIM terdeteksi${next.carrier ? ` (${next.carrier})` : ''}.`
        : 'Kartu SIM terlepas atau tidak terbaca.',
    };
  }
  if (next.ready && ((next.iccid && prev.iccid && next.iccid !== prev.iccid) || (next.imsi && prev.imsi && next.imsi !== prev.imsi))) {
    return {
      changed: true,
      reason: `Pergantian SIM terdeteksi: ${next.carrier || snapshot.plmn.plmn || 'Operator baru'}.`,
    };
  }
  return { changed: false };
}

/* ---------- SIM Snapshot Builder ---------- */

export function buildSimSnapshot(
  status: AllStatus,
  overview: Overview,
  config: RouterConfig | null,
  sim: SimSet | null,
  apns: ApnInfo | null
): SimSnapshot {
  const stateRaw = status.simCardState || '';
  const ready = stateRaw !== 'invalid' && stateRaw !== 'absent' && stateRaw !== 'nosim';
  const imsi = (overview.IMSI || status.imsi || '').trim();
  const iccid = (overview.ICCID || '').trim();
  const imei = (overview.IMEI || '').trim();
  const carrier = (status.carrier || '').trim();
  const plmn = extractPlmn(imsi);
  const apnAudit = apns ? analyzeApnHealth(imsi, carrier, apns) : null;

  return {
    ready,
    stateRaw,
    carrier,
    imsi,
    iccid,
    imei,
    plmn,
    slotCount: config?.simnum ?? 1,
    activeSlot: sim?.simcurrent ?? 0,
    simNeedsPassword: config?.simhaspwd === true,
    simPassword: sim?.spassw ?? '',
    apnAudit,
  };
}

/* ---------- SMS Decoding & Parsing Helpers ---------- */

/**
 * Decodes GSM UCS-2 / UTF-16BE hex strings (e.g. `004800690021` -> `Hi!`) returned by some modems.
 * Leaves normal plain text untouched.
 */
export function decodeSmsContent(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  // Never misinterpret normal numeric codes/dates (e.g. "12345678", "20261227") as UCS-2 hex,
  // while still decoding genuine 00xx-prefixed ASCII UCS-2 (e.g. "004800690021" -> "Hi!").
  const looksLikeAsciiUcs2 = /^(?:00[0-7][0-9A-Fa-f])+$/.test(value);
  if (/^\d+$/.test(value) && !looksLikeAsciiUcs2) return raw;
  if (value.length >= 8 && value.length % 4 === 0 && /^[0-9A-Fa-f]+$/.test(value)) {
    const units: number[] = [];
    for (let i = 0; i < value.length; i += 4) {
      const code = parseInt(value.slice(i, i + 4), 16);
      // Reject lone surrogates, replacement char, and disallowed control codes.
      const isControl = code < 32 && code !== 9 && code !== 10 && code !== 13;
      const isSurrogate = code >= 0xd800 && code <= 0xdfff;
      if (isControl || isSurrogate || code === 0xfffd || code === 0xffff) {
        return raw;
      }
      units.push(code);
    }
    const isLatin = (c: number) => c === 9 || c === 10 || c === 13 || (c >= 0x20 && c <= 0x00ff);
    const isArabic = (c: number) => isLatin(c) || (c >= 0x0600 && c <= 0x06ff);
    const isCyrillic = (c: number) => isLatin(c) || (c >= 0x0400 && c <= 0x04ff);
    const isCjk = (c: number) =>
      isLatin(c) || (c >= 0x3000 && c <= 0x303f) || (c >= 0x4e00 && c <= 0x9fff) || (c >= 0xff00 && c <= 0xffef);

    const coherent =
      units.every(isLatin) ||
      units.filter(isArabic).length / units.length >= 0.9 ||
      units.filter(isCyrillic).length / units.length >= 0.9 ||
      units.filter(isCjk).length / units.length >= 0.9;

    if (coherent) {
      const decoded = String.fromCharCode(...units).trim();
      if (decoded.length > 0) return decoded;
    }
  }
  return raw;
}

/**
 * Extracts a likely 4–8 digit OTP / verification code from incoming SMS text.
 */
export function extractOtpCode(text: string): string | null {
  if (!text) return null;
  const keywordMatch =
    /(?:otp|kode|code|verifikasi|verification|pin|sandi|passcode|token|rahasia)[^0-9]{0,24}\b(\d{4,8})\b/i.exec(
      text
    );
  if (keywordMatch?.[1]) return keywordMatch[1];
  const trailingMatch = /\b(\d{4,8})\b[^0-9]{0,24}(?:otp|kode|code|verifikasi|verification|pin)/i.exec(
    text
  );
  if (trailingMatch?.[1]) return trailingMatch[1];
  return null;
}

function pickString(obj: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return '';
}

function parseTimestamp(raw: string): number {
  if (!raw) return 0;
  // Numeric unix timestamp (seconds or ms)
  if (/^\d{10,13}$/.test(raw)) {
    const num = Number(raw);
    return raw.length === 10 ? num * 1000 : num;
  }
  // GSM style: YY/MM/DD,HH:MM:SS or YYYY-MM-DD HH:MM:SS
  const normalized = raw
    .replace(/^(\d{2})\/(\d{2})\/(\d{2})[,\s]+/, '20$1-$2-$3 ')
    .replace(',', ' ');
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseUnreadFlag(obj: Record<string, unknown>): boolean {
  for (const key of ['unread', 'isUnread']) {
    const v = obj[key];
    if (v === true || v === 1 || v === '1' || v === 'true') return true;
    if (v === false || v === 0 || v === '0' || v === 'false') return false;
  }
  for (const key of ['read', 'isread', 'isRead', 'readflag']) {
    const v = obj[key];
    if (v === false || v === 0 || v === '0' || v === 'false' || v === 'unread') return true;
    if (v === true || v === 1 || v === '1' || v === 'true' || v === 'read') return false;
  }
  const status = pickString(obj, ['status', 'state', 'tag', 'smstag', 'msgtype', 'type']).toLowerCase();
  if (status) {
    if (status === 'unread' || status === 'new' || status === 'rec unread') return true;
    if (status === 'read' || status === 'rec read') return false;
  }
  return false;
}

function looksLikeSmsRecord(item: unknown): item is Record<string, unknown> {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const obj = item as Record<string, unknown>;
  const keys = Object.keys(obj).map((k) => k.toLowerCase());
  const hasBody = keys.some((k) =>
    ['content', 'body', 'text', 'message', 'msg', 'sms', 'smscontent', 'msgcontent', 'data'].includes(k)
  );
  const hasSender = keys.some((k) =>
    ['sender', 'from', 'phone', 'number', 'num', 'addr', 'address', 'tel', 'origin', 'src', 'smsnum'].includes(k)
  );
  return hasBody || hasSender;
}

function findSmsArray(node: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 4 || node === null || node === undefined) return [];
  if (typeof node === 'string') {
    const trimmed = node.trim();
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        return findSmsArray(JSON.parse(trimmed), depth + 1);
      } catch {
        return [];
      }
    }
    return [];
  }
  if (Array.isArray(node)) {
    const matches = node.filter(looksLikeSmsRecord);
    if (matches.length > 0) return matches;
    for (const entry of node) {
      const nested = findSmsArray(entry, depth + 1);
      if (nested.length > 0) return nested;
    }
    return [];
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    const preferredKeys = [
      'smslist',
      'smsList',
      'messages',
      'msglist',
      'msgList',
      'inbox',
      'list',
      'items',
      'data',
      'params',
      'sms',
      'records',
      'result',
    ];
    for (const key of preferredKeys) {
      if (key in obj) {
        const found = findSmsArray(obj[key], depth + 1);
        if (found.length > 0) return found;
      }
    }
    for (const [key, val] of Object.entries(obj)) {
      if (preferredKeys.includes(key)) continue;
      if (val && typeof val === 'object') {
        const found = findSmsArray(val, depth + 1);
        if (found.length > 0) return found;
      }
    }
    if (looksLikeSmsRecord(obj)) return [obj];
  }
  return [];
}

function isEmptySmsArray(node: unknown, depth = 0): boolean {
  if (depth > 3 || node === null || node === undefined) return false;
  if (Array.isArray(node) && node.length === 0) return true;
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    for (const key of ['smslist', 'smsList', 'messages', 'msglist', 'msgList', 'inbox', 'list', 'params', 'sms', 'data']) {
      if (key in obj) {
        const val = obj[key];
        if (Array.isArray(val) && val.length === 0) return true;
        if (val && typeof val === 'object' && isEmptySmsArray(val, depth + 1)) return true;
      }
    }
    if (typeof obj.total === 'number' && obj.total === 0) return true;
    if (typeof obj.count === 'number' && obj.count === 0) return true;
    if (typeof obj.smsnum === 'string' && obj.smsnum === '0') return true;
    if (typeof obj.smsnum === 'number' && obj.smsnum === 0) return true;
  }
  return false;
}

export function parseSmsList(raw: unknown, localReadIds: Set<string> = new Set()): SmsMessage[] {
  const records = findSmsArray(raw);
  const messages = records.map((obj, idx) => {
    const index = pickString(obj, ['index', 'idx', 'id', 'smsid', 'msgid', 'sms_id', 'msg_id']);
    const sender =
      pickString(obj, [
        'sender',
        'from',
        'phone',
        'number',
        'num',
        'addr',
        'address',
        'tel',
        'origin',
        'src',
        'smsnum',
        'sendnum',
      ]) || 'Tidak diketahui';
    const rawContent = pickString(obj, [
      'content',
      'body',
      'text',
      'message',
      'msg',
      'sms',
      'smscontent',
      'msgcontent',
      'smstext',
      'data',
    ]);
    const content = decodeSmsContent(rawContent);
    const timestamp = pickString(obj, [
      'timestamp',
      'datetime',
      'date',
      'time',
      'recvtime',
      'receivetime',
      'sendtime',
      'smstime',
      'created',
    ]);
    const id = index || `${sender}|${timestamp}|${content.slice(0, 24)}|${idx}`;
    const routerUnread = parseUnreadFlag(obj);
    const unread = routerUnread && !localReadIds.has(id);
    return {
      id,
      index: index || undefined,
      sender,
      content,
      timestamp,
      sortTime: parseTimestamp(timestamp),
      unread,
      raw: obj,
    };
  });

  messages.sort((a, b) => b.sortTime - a.sortTime);
  return messages;
}

/* ---------- Custom Params Parsing ---------- */

export function parseCustomArgs(jsonText: string): { args: Record<string, unknown>; error: string | null } {
  const trimmed = jsonText.trim();
  if (!trimmed) return { args: {}, error: null };
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { args: {}, error: 'Parameter JSON harus berupa objek, contoh: {"box":"inbox"}.' };
    }
    return { args: parsed as Record<string, unknown>, error: null };
  } catch {
    return { args: {}, error: 'Format JSON parameter tidak valid.' };
  }
}

/* ---------- Router SMS Operations ---------- */

export interface SmsFetchResult {
  supported: boolean;
  command: string;
  messages: SmsMessage[];
  rawResponse: Record<string, unknown> | null;
  error: string | null;
}

export async function probeSmsEndpoints(
  candidates: readonly string[] = SMS_COMMAND_CANDIDATES
): Promise<{
  found: string | null;
  entries: SmsProbeEntry[];
  messages: SmsMessage[];
  rawResponse: Record<string, unknown> | null;
}> {
  const localReadIds = await loadLocalReadIds();
  const entries: SmsProbeEntry[] = [];
  let found: string | null = null;
  let foundMessages: SmsMessage[] = [];
  let foundRaw: Record<string, unknown> | null = null;

  for (const cmdid of candidates) {
    try {
      const res = await call(cmdid, {}, { timeoutMs: 5000 });
      const parsed = parseSmsList(res, localReadIds);
      const looksSupported = parsed.length > 0 || isEmptySmsArray(res) || 'params' in res;
      entries.push({
        cmdid,
        supported: looksSupported,
        reply: String(res.reply ?? 'ok'),
        messageCount: parsed.length,
      });
      if (looksSupported) {
        found = cmdid;
        foundMessages = parsed;
        foundRaw = res;
        break;
      }
    } catch (err) {
      if (err instanceof RouterError && (err.kind === 'network' || err.kind === 'auth')) {
        entries.push({
          cmdid,
          supported: false,
          reply: err.kind,
          messageCount: 0,
          error: err.message,
        });
        break;
      }
      entries.push({
        cmdid,
        supported: false,
        reply: err instanceof RouterError ? err.kind : 'error',
        messageCount: 0,
        error: err instanceof Error ? err.message : 'Tidak didukung',
      });
    }
  }

  await saveProbeLog(entries);
  const current = await loadSmsConfig();
  await saveSmsConfig({
    ...current,
    listCmd: found ?? current.listCmd,
    lastProbedAt: Date.now(),
    probeStatus: found ? 'supported' : 'unsupported',
  });

  if (found) {
    setSmsUnreadCount(foundMessages.filter((m) => m.unread).length);
  }

  return { found, entries, messages: foundMessages, rawResponse: foundRaw };
}

export async function fetchSmsMessages(config: SmsConfig): Promise<SmsFetchResult> {
  const cmd = config.listCmd.trim();
  if (!cmd) {
    return {
      supported: false,
      command: '',
      messages: [],
      rawResponse: null,
      error: null,
    };
  }
  const { args, error: argsError } = parseCustomArgs(config.customParamsJson);
  if (argsError) {
    return {
      supported: false,
      command: cmd,
      messages: [],
      rawResponse: null,
      error: argsError,
    };
  }

  const localReadIds = await loadLocalReadIds();
  try {
    const res = await call(cmd, args, { timeoutMs: 8000 });
    const messages = parseSmsList(res, localReadIds);
    setSmsUnreadCount(messages.filter((m) => m.unread).length);

    if (config.notifyIncoming && messages.length > 0) {
      const seen = await loadSeenSmsIds();
      const firstRun = seen.size === 0;
      const newcomers = firstRun ? [] : messages.filter((m) => !seen.has(m.id));
      for (const msg of messages) seen.add(msg.id);
      await saveSeenSmsIds(seen);

      if (newcomers.length > 0) {
        const latest = newcomers[0];
        const otp = extractOtpCode(latest.content);
        await present([
          {
            key: `sms:${latest.id}`,
            title:
              newcomers.length === 1
                ? `SMS baru dari ${latest.sender}`
                : `${newcomers.length} SMS baru masuk di SIM`,
            body: otp
              ? `OTP: ${otp} · ${latest.content.slice(0, 80)}`
              : latest.content.slice(0, 100) || 'Buka menu SIM & Pesan untuk membaca.',
          },
        ]);
      }
    }

    return {
      supported: true,
      command: cmd,
      messages,
      rawResponse: res,
      error: null,
    };
  } catch (err) {
    if (err instanceof RouterError && err.kind === 'rejected') {
      return {
        supported: false,
        command: cmd,
        messages: [],
        rawResponse: null,
        error: `Router menolak perintah "${cmd}". Periksa nama cmdid di Pengaturan SMS.`,
      };
    }
    throw err;
  }
}

export async function markSmsRead(config: SmsConfig, msg: SmsMessage): Promise<boolean> {
  await markLocalRead(msg.id);
  const cmd = config.markReadCmd.trim();
  if (!cmd) return true;
  try {
    await call(cmd, { params: { id: msg.index ?? msg.id, index: msg.index ?? msg.id } });
    return true;
  } catch {
    return true;
  }
}

export async function deleteSms(config: SmsConfig, msg: SmsMessage): Promise<void> {
  const cmd = config.deleteCmd.trim();
  if (!cmd) {
    throw new Error(
      'Perintah hapus SMS (delete cmdid) belum diatur. Buka Pengaturan Endpoint SMS untuk menambahkannya.'
    );
  }
  await call(cmd, { params: { id: msg.index ?? msg.id, index: msg.index ?? msg.id } });
}
