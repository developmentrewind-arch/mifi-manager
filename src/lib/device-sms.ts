/**
 * TypeScript bridge for the native Android `DeviceSms` Capacitor plugin.
 * Lets the Android APK read basic phone SIM info and real incoming SMS inbox messages
 * after granting runtime READ_SMS permission.
 */

import { present } from './notify';
import {
  extractOtpCode,
  loadLocalReadIds,
  type SmsMessage,
} from './sms';
import { readJson, writeJson } from './store';

export type DeviceSmsPermission = 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale' | 'unavailable';

export interface DeviceSimInfo {
  ready: boolean;
  carrier: string;
  plmn: string;
  mcc: string;
  mnc: string;
  simState: string;
}

interface NativeDeviceSmsPlugin {
  checkPermission(): Promise<{ state?: string }>;
  requestPermission(): Promise<{ state?: string }>;
  getSimInfo(): Promise<Partial<DeviceSimInfo>>;
  getMessages(options?: { limit?: number }): Promise<{
    messages?: Array<{
      id?: string;
      sender?: string;
      content?: string;
      timestamp?: string;
      sortTime?: number;
      unread?: boolean;
    }>;
  }>;
}

const DEVICE_SEEN_KEY = 'sms.device.seenIds';

function getPlugin(): NativeDeviceSmsPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        Plugins?: { DeviceSms?: NativeDeviceSmsPlugin };
      };
    }
  ).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins?.DeviceSms ?? null;
}

export function isDeviceSmsAvailable(): boolean {
  return getPlugin() !== null;
}

function normalizePermission(raw: string | undefined): DeviceSmsPermission {
  if (raw === 'granted' || raw === 'denied' || raw === 'prompt' || raw === 'prompt-with-rationale') {
    return raw;
  }
  return 'prompt';
}

export async function checkDeviceSmsPermission(): Promise<DeviceSmsPermission> {
  const plugin = getPlugin();
  if (!plugin) return 'unavailable';
  try {
    const res = await plugin.checkPermission();
    return normalizePermission(res.state);
  } catch {
    return 'unavailable';
  }
}

export async function requestDeviceSmsPermission(): Promise<DeviceSmsPermission> {
  const plugin = getPlugin();
  if (!plugin) return 'unavailable';
  try {
    const res = await plugin.requestPermission();
    return normalizePermission(res.state);
  } catch {
    return 'denied';
  }
}

export async function readDeviceSimInfo(): Promise<DeviceSimInfo | null> {
  const plugin = getPlugin();
  if (!plugin) return null;
  try {
    const res = await plugin.getSimInfo();
    return {
      ready: res.ready === true,
      carrier: typeof res.carrier === 'string' ? res.carrier : '',
      plmn: typeof res.plmn === 'string' ? res.plmn : '',
      mcc: typeof res.mcc === 'string' ? res.mcc : '',
      mnc: typeof res.mnc === 'string' ? res.mnc : '',
      simState: typeof res.simState === 'string' ? res.simState : 'unknown',
    };
  } catch {
    return null;
  }
}

export async function fetchDeviceSmsMessages(
  options: { limit?: number; notifyIncoming?: boolean } = {}
): Promise<SmsMessage[]> {
  const plugin = getPlugin();
  if (!plugin) {
    throw new Error('Fitur baca SMS HP hanya tersedia di aplikasi Android (APK).');
  }

  const limit = options.limit ?? 50;
  const [res, localReadIds] = await Promise.all([
    plugin.getMessages({ limit }),
    loadLocalReadIds(),
  ]);

  const rawList = Array.isArray(res.messages) ? res.messages : [];
  const messages: SmsMessage[] = rawList
    .map((m, idx) => {
      const id = m.id || `android-fallback-${idx}`;
      return {
        id,
        sender: m.sender || 'Tidak diketahui',
        content: m.content ?? '',
        timestamp: m.timestamp ?? '',
        sortTime: typeof m.sortTime === 'number' ? m.sortTime : 0,
        unread: Boolean(m.unread) && !localReadIds.has(id),
      };
    })
    .sort((a, b) => b.sortTime - a.sortTime);

  if (options.notifyIncoming && messages.length > 0) {
    // Track seen IDs separately for device inbox so first read does not spam alerts.
    const seen = await loadDeviceSeenIds();
    const firstRun = seen.size === 0;
    const newcomers = firstRun ? [] : messages.filter((m) => !seen.has(m.id));
    for (const msg of messages) seen.add(msg.id);
    await writeJson(DEVICE_SEEN_KEY, [...seen].slice(-500));

    if (newcomers.length > 0) {
      const latest = newcomers[0];
      const otp = extractOtpCode(latest.content);
      await present([
        {
          key: `device-sms:${latest.id}`,
          title:
            newcomers.length === 1
              ? `SMS masuk dari ${latest.sender}`
              : `${newcomers.length} SMS baru masuk`,
          body: otp
            ? `OTP: ${otp} · ${latest.content.slice(0, 80)}`
            : latest.content.slice(0, 100) || 'Buka menu SIM & Pesan untuk membaca.',
        },
      ]);
    }
  }

  return messages;
}

async function loadDeviceSeenIds(): Promise<Set<string>> {
  const list = await readJson<string[]>(DEVICE_SEEN_KEY, []);
  return new Set(Array.isArray(list) ? list : []);
}
