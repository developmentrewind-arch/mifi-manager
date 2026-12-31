import {
  ArrowLeftRight,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  CreditCard,
  KeyRound,
  Loader2,
  Mail,
  MailOpen,
  MessageSquareText,
  Radio,
  RefreshCw,
  Router,
  Search,
  Settings2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useToast } from '@/components/toast';
import {
  Button,
  Card,
  Chips,
  Field,
  LoadGate,
  Notice,
  Pill,
  Row,
  Screen,
  SectionLabel,
  ToggleRow,
} from '@/components/ui';
import { confirm, useAction } from '@/hooks/useAction';
import { useRouterData } from '@/hooks/useRouterData';
import { api } from '@/lib/api';
import { applyRecommendedApn } from '@/lib/auto-apn';
import { copyText } from '@/lib/clipboard';
import {
  checkDeviceSmsPermission,
  type DeviceSimInfo,
  type DeviceSmsPermission,
  fetchDeviceSmsMessages,
  isDeviceSmsAvailable,
  readDeviceSimInfo,
  requestDeviceSmsPermission,
} from '@/lib/device-sms';
import { errorMessage, formatRelative } from '@/lib/format';
import {
  buildSimSnapshot,
  DEFAULT_SMS_CONFIG,
  deleteSms,
  detectSimChange,
  extractOtpCode,
  fetchSmsMessages,
  loadProbeLog,
  loadSmsConfig,
  markLocalRead,
  markSmsRead,
  parseCustomArgs,
  probeSmsEndpoints,
  saveSmsConfig,
  setSmsUnreadCount,
  type SimSnapshot,
  type SmsConfig,
  type SmsMessage,
  type SmsProbeEntry,
} from '@/lib/sms';
import { useColors } from '@/theme';
import { HuaweiPanelView } from '@/views/HuaweiPanelView';

const POLL_OPTIONS = [
  { value: '15', label: '15 dtk' },
  { value: '30', label: '30 dtk' },
  { value: '60', label: '60 dtk' },
] as const;

const FILTER_OPTIONS = [
  { value: 'all', label: 'Semua' },
  { value: 'unread', label: 'Belum dibaca' },
] as const;

type InboxSource = 'device' | 'router';

async function loadSimBundle(): Promise<{
  snapshot: SimSnapshot;
  simChangeNotice: string | null;
}> {
  const [status, overview, config, apns] = await Promise.all([
    api.allStatus(),
    api.overview(),
    api.config().catch(() => null),
    api.apns().catch(() => null),
  ]);
  const sim = config && config.simnum > 1 ? await api.sim().catch(() => null) : null;
  const snapshot = buildSimSnapshot(status, overview, config, sim, apns);
  const change = await detectSimChange(snapshot);
  return {
    snapshot,
    simChangeNotice: change.changed ? (change.reason ?? null) : null,
  };
}

export function SimInboxView({
  onNavigate,
  onBack,
  standaloneDeviceOnly = false,
}: {
  onNavigate: (route: string) => void;
  onBack?: () => void;
  standaloneDeviceOnly?: boolean;
}) {
  const c = useColors();
  const toast = useToast();
  const { busy: actionBusy, run } = useAction();

  const nativeAvailable = useMemo(() => isDeviceSmsAvailable(), []);
  const [source, setSource] = useState<InboxSource>(
    standaloneDeviceOnly || nativeAvailable ? 'device' : 'router'
  );

  // Router SIM auto-read (disabled when opened standalone from login screen)
  const simQuery = useRouterData(
    async () => {
      if (standaloneDeviceOnly) return null;
      return loadSimBundle();
    },
    { intervalMs: standaloneDeviceOnly ? 0 : 15000 }
  );

  // Shared SMS UI state
  const [smsConfig, setSmsConfig] = useState<SmsConfig>(DEFAULT_SMS_CONFIG);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [search, setSearch] = useState('');
  const [selectedMsg, setSelectedMsg] = useState<SmsMessage | null>(null);
  const [selectedMsgSource, setSelectedMsgSource] = useState<InboxSource>('device');

  // Native Android Device SMS state
  const [devicePerm, setDevicePerm] = useState<DeviceSmsPermission>('unavailable');
  const [deviceSim, setDeviceSim] = useState<DeviceSimInfo | null>(null);
  const [deviceMessages, setDeviceMessages] = useState<SmsMessage[]>([]);
  const [deviceLoading, setDeviceLoading] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [lastDeviceSync, setLastDeviceSync] = useState<number | null>(null);

  // Router SMS state
  const [routerMessages, setRouterMessages] = useState<SmsMessage[]>([]);
  const [smsSupported, setSmsSupported] = useState<boolean | null>(null);
  const [smsError, setSmsError] = useState<string | null>(null);
  const [smsLoading, setSmsLoading] = useState(false);
  const [probing, setProbing] = useState(false);
  const [probeLog, setProbeLog] = useState<SmsProbeEntry[]>([]);
  const [rawResponse, setRawResponse] = useState<Record<string, unknown> | null>(null);
  const [lastRouterSync, setLastRouterSync] = useState<number | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [showHuawei, setShowHuawei] = useState(false);

  // Draft fields for custom router SMS command configuration
  const [draftListCmd, setDraftListCmd] = useState('');
  const [draftParams, setDraftParams] = useState('');
  const [draftMarkReadCmd, setDraftMarkReadCmd] = useState('');
  const [draftDeleteCmd, setDraftDeleteCmd] = useState('');

  const simNoticeShownRef = useRef<string | null>(null);
  const autoProbedRef = useRef(false);

  const snapshot = simQuery.data?.snapshot ?? null;

  useEffect(() => {
    const notice = simQuery.data?.simChangeNotice;
    if (notice && simNoticeShownRef.current !== notice) {
      simNoticeShownRef.current = notice;
      toast.success(notice);
    }
  }, [simQuery.data?.simChangeNotice, toast]);

  // Load persisted SMS config & probe log
  useEffect(() => {
    let active = true;
    (async () => {
      const [cfg, log] = await Promise.all([loadSmsConfig(), loadProbeLog()]);
      if (!active) return;
      setSmsConfig(cfg);
      setDraftListCmd(cfg.listCmd);
      setDraftParams(cfg.customParamsJson);
      setDraftMarkReadCmd(cfg.markReadCmd);
      setDraftDeleteCmd(cfg.deleteCmd);
      setProbeLog(log);
      if (cfg.probeStatus === 'unsupported' && !cfg.listCmd) {
        setSmsSupported(false);
      } else if (cfg.listCmd) {
        setSmsSupported(true);
      }
      setConfigLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  // Load Android device SMS permission & SIM info
  const loadDeviceInbox = useCallback(
    async (silent = false) => {
      if (!nativeAvailable) {
        setDevicePerm('unavailable');
        return;
      }
      if (!silent) setDeviceLoading(true);
      setDeviceError(null);
      try {
        const perm = await checkDeviceSmsPermission();
        setDevicePerm(perm);
        const simInfo = await readDeviceSimInfo();
        setDeviceSim(simInfo);
        if (perm === 'granted') {
          const list = await fetchDeviceSmsMessages({
            limit: 100,
            notifyIncoming: smsConfig.notifyIncoming,
          });
          setDeviceMessages(list);
          setLastDeviceSync(Date.now());
          setSmsUnreadCount(list.filter((m) => m.unread).length);
        }
      } catch (err) {
        setDeviceError(errorMessage(err));
      } finally {
        if (!silent) setDeviceLoading(false);
      }
    },
    [nativeAvailable, smsConfig.notifyIncoming]
  );

  useEffect(() => {
    if (!configLoaded) return;
    if (nativeAvailable) {
      void loadDeviceInbox();
    }
  }, [configLoaded, nativeAvailable, loadDeviceInbox]);

  async function handleRequestPermission() {
    setDeviceLoading(true);
    setDeviceError(null);
    try {
      const next = await requestDeviceSmsPermission();
      setDevicePerm(next);
      if (next === 'granted') {
        const [simInfo, list] = await Promise.all([
          readDeviceSimInfo(),
          fetchDeviceSmsMessages({ limit: 100, notifyIncoming: false }),
        ]);
        setDeviceSim(simInfo);
        setDeviceMessages(list);
        setLastDeviceSync(Date.now());
        setSmsUnreadCount(list.filter((m) => m.unread).length);
        toast.success(`Izin diberikan · ${list.length} SMS terbaca`);
      } else {
        toast.error('Izin baca SMS ditolak. Aktifkan di Pengaturan Aplikasi Android.');
      }
    } catch (err) {
      setDeviceError(errorMessage(err));
    } finally {
      setDeviceLoading(false);
    }
  }

  const refreshRouterMessages = useCallback(
    async (cfg: SmsConfig, silent = false) => {
      if (standaloneDeviceOnly || !cfg.listCmd.trim()) return;
      if (!silent) setSmsLoading(true);
      setSmsError(null);
      try {
        const res = await fetchSmsMessages(cfg);
        setSmsSupported(res.supported);
        setRawResponse(res.rawResponse);
        if (res.error) {
          setSmsError(res.error);
        } else {
          setRouterMessages(res.messages);
          setLastRouterSync(Date.now());
          if (!nativeAvailable || devicePerm !== 'granted') {
            setSmsUnreadCount(res.messages.filter((m) => m.unread).length);
          }
        }
      } catch (err) {
        setSmsError(errorMessage(err));
      } finally {
        if (!silent) setSmsLoading(false);
      }
    },
    [standaloneDeviceOnly, nativeAvailable, devicePerm]
  );

  const runProbe = useCallback(
    async (showFeedback = true) => {
      if (probing || standaloneDeviceOnly) return;
      setProbing(true);
      setSmsError(null);
      try {
        const result = await probeSmsEndpoints();
        setProbeLog(result.entries);
        const updated = await loadSmsConfig();
        setSmsConfig(updated);
        setDraftListCmd(updated.listCmd);
        if (result.found) {
          setSmsSupported(true);
          setRouterMessages(result.messages);
          setRawResponse(result.rawResponse);
          setLastRouterSync(Date.now());
          if (showFeedback) {
            toast.success(
              `Endpoint SMS ditemukan: "${result.found}" (${result.messages.length} pesan)`
            );
          }
        } else {
          setSmsSupported(false);
          setRouterMessages([]);
          if (showFeedback) {
            toast.error('Router tidak merespons perintah SMS standar di himiapi/json.');
          }
        }
      } catch (err) {
        setSmsError(errorMessage(err));
      } finally {
        setProbing(false);
      }
    },
    [probing, standaloneDeviceOnly, toast]
  );

  // Auto-load router SMS when router source is active
  useEffect(() => {
    if (standaloneDeviceOnly || !configLoaded || source !== 'router' || !snapshot || autoProbedRef.current) {
      return;
    }
    if (smsConfig.listCmd.trim()) {
      autoProbedRef.current = true;
      void refreshRouterMessages(smsConfig);
    } else if (smsConfig.probeStatus === 'unknown') {
      autoProbedRef.current = true;
      void runProbe(false);
    }
  }, [standaloneDeviceOnly, configLoaded, source, snapshot, smsConfig, refreshRouterMessages, runProbe]);

  // Auto-poll active source
  useEffect(() => {
    if (!configLoaded || !smsConfig.autoPoll) return;
    const ms = smsConfig.pollIntervalSec * 1000;
    const isVisible = () =>
      typeof document === 'undefined' || document.visibilityState === 'visible';
    if (source === 'device' && nativeAvailable && devicePerm === 'granted') {
      const id = setInterval(() => {
        if (isVisible()) void loadDeviceInbox(true);
      }, ms);
      return () => clearInterval(id);
    }
    if (
      !standaloneDeviceOnly &&
      source === 'router' &&
      smsConfig.listCmd.trim() &&
      smsSupported !== false
    ) {
      const id = setInterval(() => {
        if (isVisible()) void refreshRouterMessages(smsConfig, true);
      }, ms);
      return () => clearInterval(id);
    }
  }, [
    configLoaded,
    smsConfig,
    source,
    nativeAvailable,
    devicePerm,
    standaloneDeviceOnly,
    smsSupported,
    loadDeviceInbox,
    refreshRouterMessages,
  ]);

  async function updateConfig(patch: Partial<SmsConfig>) {
    const next: SmsConfig = { ...smsConfig, ...patch };
    setSmsConfig(next);
    await saveSmsConfig(next);
    return next;
  }

  async function saveCustomEndpoint() {
    const parsed = parseCustomArgs(draftParams);
    if (parsed.error) {
      toast.error(parsed.error);
      return;
    }
    const cleanedList = draftListCmd.trim();
    const next = await updateConfig({
      listCmd: cleanedList,
      customParamsJson: draftParams.trim(),
      markReadCmd: draftMarkReadCmd.trim(),
      deleteCmd: draftDeleteCmd.trim(),
      probeStatus: cleanedList ? 'supported' : 'unknown',
    });
    if (cleanedList) {
      await refreshRouterMessages(next);
      toast.success(`Menguji perintah SMS "${cleanedList}"`);
    } else {
      setSmsSupported(null);
      toast.success('Pengaturan SMS disimpan');
    }
  }

  async function handleCopy(label: string, value: string | undefined | null) {
    if (!value) return;
    const ok = await copyText(value);
    if (ok) {
      toast.success(`${label} disalin`);
    } else {
      toast.error(`Gagal menyalin ${label}`);
    }
  }

  async function handleApplyAutoApn() {
    const rec = snapshot?.apnAudit?.recommended;
    if (!rec) return;
    await run(async () => {
      const currentApns = await api.apns();
      const res = await applyRecommendedApn(rec, currentApns);
      await simQuery.reload();
      toast.success(
        res.created
          ? `Auto-APN diterapkan: ${rec.apnname} (${rec.apn})`
          : `Beralih ke APN: ${res.activated.apnname} (${res.activated.apn})`
      );
    });
  }

  async function handleOpenMessage(msg: SmsMessage, msgSource: InboxSource) {
    setSelectedMsg(msg);
    setSelectedMsgSource(msgSource);
    if (!msg.unread) return;

    if (msgSource === 'device') {
      await markLocalRead(msg.id);
      setDeviceMessages((prev) => {
        const next = prev.map((m) => (m.id === msg.id ? { ...m, unread: false } : m));
        setSmsUnreadCount(next.filter((m) => m.unread).length);
        return next;
      });
    } else {
      await markSmsRead(smsConfig, msg);
      setRouterMessages((prev) => {
        const next = prev.map((m) => (m.id === msg.id ? { ...m, unread: false } : m));
        setSmsUnreadCount(next.filter((m) => m.unread).length);
        return next;
      });
    }
    setSelectedMsg({ ...msg, unread: false });
  }

  function handleDeleteMessage(msg: SmsMessage) {
    confirm({
      title: 'Hapus pesan SMS ini?',
      message: `Pesan dari ${msg.sender} akan dihapus dari router.`,
      confirmLabel: 'Hapus',
      destructive: true,
      onConfirm: () => {
        void run(async () => {
          await deleteSms(smsConfig, msg);
          setRouterMessages((prev) => {
            const next = prev.filter((m) => m.id !== msg.id);
            setSmsUnreadCount(next.filter((m) => m.unread).length);
            return next;
          });
          setSelectedMsg(null);
          toast.success('Pesan dihapus');
        });
      },
    });
  }

  const activeMessages = source === 'device' ? deviceMessages : routerMessages;
  const activeUnreadCount = useMemo(
    () => activeMessages.filter((m) => m.unread).length,
    [activeMessages]
  );
  const filteredMessages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeMessages.filter((m) => {
      if (filter === 'unread' && !m.unread) return false;
      if (!q) return true;
      return (
        m.sender.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        m.timestamp.toLowerCase().includes(q)
      );
    });
  }, [activeMessages, filter, search]);

  const selectedOtp = selectedMsg ? extractOtpCode(selectedMsg.content) : null;
  const deviceUnread = useMemo(
    () => deviceMessages.filter((m) => m.unread).length,
    [deviceMessages]
  );
  const routerUnread = useMemo(
    () => routerMessages.filter((m) => m.unread).length,
    [routerMessages]
  );

  if (showHuawei) {
    return <HuaweiPanelView onBack={() => setShowHuawei(false)} />;
  }

  return (
    <Screen
      title="SIM & Pesan"
      subtitle="Pembaca SIM otomatis & kotak masuk SMS"
      onBack={onBack}
      refreshing={simQuery.refreshing || smsLoading || deviceLoading || probing}
      onRefresh={() => {
        if (!standaloneDeviceOnly) simQuery.refresh();
        if (source === 'device') {
          void loadDeviceInbox();
        } else if (smsConfig.listCmd.trim()) {
          void refreshRouterMessages(smsConfig);
        }
      }}
    >
      {/* Source Switcher (SIM HP Android vs SIM Router MiFi) */}
      {!standaloneDeviceOnly ? (
        <div
          className="grid grid-cols-2 gap-1.5 rounded-[16px] border p-1.5"
          style={{ backgroundColor: c.card, borderColor: c.border }}
        >
          <button
            type="button"
            onClick={() => setSource('device')}
            className="flex cursor-pointer items-center justify-center gap-1.5 rounded-[12px] px-2.5 py-2 text-xs font-semibold transition-colors"
            style={{
              backgroundColor: source === 'device' ? c.accent : 'transparent',
              color: source === 'device' ? c.onAccent : c.sub,
            }}
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>SIM HP (Android)</span>
            {deviceUnread > 0 ? (
              <span
                className="rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none"
                style={{
                  backgroundColor: source === 'device' ? 'rgba(255,255,255,0.25)' : c.danger,
                  color: '#FFFFFF',
                }}
              >
                {deviceUnread}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={() => setSource('router')}
            className="flex cursor-pointer items-center justify-center gap-1.5 rounded-[12px] px-2.5 py-2 text-xs font-semibold transition-colors"
            style={{
              backgroundColor: source === 'router' ? c.accent : 'transparent',
              color: source === 'router' ? c.onAccent : c.sub,
            }}
          >
            <Router className="h-3.5 w-3.5" />
            <span>SIM Router (MiFi)</span>
            {routerUnread > 0 ? (
              <span
                className="rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none"
                style={{
                  backgroundColor: source === 'router' ? 'rgba(255,255,255,0.25)' : c.danger,
                  color: '#FFFFFF',
                }}
              >
                {routerUnread}
              </span>
            ) : null}
          </button>
        </div>
      ) : null}

      {/* ======================================================= */}
      {/* TAB 1: SIM HP (ANDROID NATIVE READ_SMS)                 */}
      {/* ======================================================= */}
      {source === 'device' ? (
        <>
          {!nativeAvailable ? (
            <Card className="flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={{ backgroundColor: c.accentSoft, color: c.accent }}
                >
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold" style={{ color: c.text }}>
                    Pembaca SIM &amp; SMS HP (Khusus APK Android)
                  </h2>
                  <p className="text-xs" style={{ color: c.sub }}>
                    Browser web tidak dapat membaca kotak masuk SMS HP.
                  </p>
                </div>
              </div>
              <Notice>
                Fitur ini sudah aktif di dalam <strong>APK Android</strong> (menggunakan izin resmi{' '}
                <span className="font-mono">READ_SMS</span>). Install APK hasil build terbaru dari
                GitHub Actions untuk membaca otomatis SIM HP dan membuka pesan masuk beserta kode
                OTP.
              </Notice>
            </Card>
          ) : (
            <>
              {/* Device SIM Card Info */}
              {deviceSim ? (
                <Card className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                      style={{
                        backgroundColor: deviceSim.ready ? c.successSoft : c.dangerSoft,
                        color: deviceSim.ready ? c.success : c.danger,
                      }}
                    >
                      <CreditCard className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div
                        className="text-[11px] font-semibold uppercase tracking-wider"
                        style={{ color: c.faint }}
                      >
                        SIM di HP Android
                      </div>
                      <div className="truncate text-base font-bold" style={{ color: c.text }}>
                        {deviceSim.carrier ||
                          (deviceSim.ready ? 'Operator terdeteksi' : 'SIM tidak terdeteksi')}
                      </div>
                      {deviceSim.plmn ? (
                        <div className="font-mono text-xs" style={{ color: c.sub }}>
                          PLMN: {deviceSim.plmn}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <Pill
                    label={deviceSim.ready ? 'Siap' : 'Tidak ada'}
                    tone={deviceSim.ready ? 'success' : 'danger'}
                  />
                </Card>
              ) : null}

              {/* Runtime READ_SMS Permission Prompt */}
              {devicePerm !== 'granted' ? (
                <Card className="flex flex-col gap-3.5">
                  <div className="flex items-start gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                      style={{ backgroundColor: c.accentSoft, color: c.accent }}
                    >
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold" style={{ color: c.text }}>
                        Izinkan Akses Baca SMS
                      </h2>
                      <p className="mt-0.5 text-[13px] leading-relaxed" style={{ color: c.sub }}>
                        Aplikasi memerlukan izin <span className="font-mono">READ_SMS</span> dari
                        Android untuk membaca dan menampilkan pesan masuk yang tersimpan di SIM
                        ponsel Anda. Pesan diproses langsung di perangkat dan tidak dikirim keluar.
                      </p>
                    </div>
                  </div>
                  {devicePerm === 'denied' ? (
                    <Notice tone="warn">
                      Izin baca SMS sebelumnya ditolak. Jika dialog izin tidak muncul lagi, buka{' '}
                      <strong>Pengaturan HP → Aplikasi → MiFi Manager M6 → Izin → SMS</strong> lalu
                      pilih <strong>Izinkan</strong>.
                    </Notice>
                  ) : null}
                  <Button
                    title="Izinkan & Baca SMS Masuk"
                    onPress={() => void handleRequestPermission()}
                    loading={deviceLoading}
                    icon={<ShieldCheck className="h-4.5 w-4.5" />}
                  />
                </Card>
              ) : (
                <>
                  {deviceError ? <Notice tone="danger">{deviceError}</Notice> : null}

                  <Card className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Chips
                        options={FILTER_OPTIONS}
                        value={filter}
                        onChange={(v) => setFilter(v as 'all' | 'unread')}
                      />
                      {lastDeviceSync ? (
                        <span className="text-[11px]" style={{ color: c.faint }}>
                          Diperbarui {formatRelative(lastDeviceSync, Date.now())}
                        </span>
                      ) : null}
                    </div>
                    <div
                      className="flex items-center gap-2 rounded-xl px-3 py-2"
                      style={{ backgroundColor: c.input }}
                    >
                      <Search className="h-4 w-4 shrink-0" style={{ color: c.faint }} />
                      <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Cari pengirim, OTP, atau isi pesan…"
                        className="w-full bg-transparent text-sm outline-none"
                        style={{ color: c.text }}
                      />
                    </div>
                  </Card>

                  {deviceLoading && deviceMessages.length === 0 ? (
                    <Card className="flex items-center justify-center gap-2.5 py-10">
                      <Loader2 className="h-5 w-5 animate-spin" style={{ color: c.accent }} />
                      <span className="text-sm" style={{ color: c.sub }}>
                        Membaca SMS masuk di perangkat…
                      </span>
                    </Card>
                  ) : filteredMessages.length === 0 ? (
                    <Card className="flex flex-col items-center gap-2 py-10 text-center">
                      <MessageSquareText className="h-9 w-9" style={{ color: c.faint }} />
                      <div className="text-sm font-semibold" style={{ color: c.text }}>
                        {deviceMessages.length === 0
                          ? 'Belum ada pesan masuk'
                          : 'Tidak ada pesan yang cocok'}
                      </div>
                      <p className="max-w-xs text-xs" style={{ color: c.sub }}>
                        {deviceMessages.length === 0
                          ? 'Kotak masuk SMS di HP ini masih kosong.'
                          : 'Coba ubah filter atau kata kunci pencarian.'}
                      </p>
                    </Card>
                  ) : (
                    <div className="flex flex-col gap-2.5">
                      {filteredMessages.map((msg) => {
                        const otp = extractOtpCode(msg.content);
                        return (
                          <button
                            key={msg.id}
                            type="button"
                            onClick={() => void handleOpenMessage(msg, 'device')}
                            className="flex w-full cursor-pointer items-start gap-3 rounded-[18px] border p-3.5 text-left transition-colors hover:opacity-90"
                            style={{
                              backgroundColor: c.card,
                              borderColor: msg.unread ? c.accent : c.border,
                            }}
                          >
                            <div
                              className="mt-0.5 flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-xl"
                              style={{
                                backgroundColor: msg.unread ? c.accentSoft : c.input,
                                color: msg.unread ? c.accent : c.sub,
                              }}
                            >
                              {msg.unread ? (
                                <Mail className="h-4.5 w-4.5" />
                              ) : (
                                <MailOpen className="h-4.5 w-4.5" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  {msg.unread ? (
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-full"
                                      style={{ backgroundColor: c.accent }}
                                    />
                                  ) : null}
                                  <span
                                    className="truncate text-[15px]"
                                    style={{
                                      color: c.text,
                                      fontWeight: msg.unread ? 700 : 600,
                                    }}
                                  >
                                    {msg.sender}
                                  </span>
                                </div>
                                <span className="shrink-0 text-[11px]" style={{ color: c.faint }}>
                                  {msg.timestamp || '—'}
                                </span>
                              </div>
                              <p
                                className="mt-1 line-clamp-2 text-[13.5px] leading-snug"
                                style={{ color: msg.unread ? c.text : c.sub }}
                              >
                                {msg.content || '(Pesan kosong)'}
                              </p>
                              {otp ? (
                                <div
                                  className="mt-2 inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-mono text-[11px] font-bold"
                                  style={{ backgroundColor: c.accentSoft, color: c.accent }}
                                >
                                  <KeyRound className="h-3 w-3" />
                                  OTP: {otp}
                                </div>
                              ) : null}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </>
      ) : null}

      {/* ======================================================= */}
      {/* TAB 2: SIM ROUTER (MiFi `himiapi/json`)                 */}
      {/* ======================================================= */}
      {!standaloneDeviceOnly && source === 'router' ? (
        <>
          <Card className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold" style={{ color: c.text }}>
                Menggunakan Huawei E5586?
              </div>
              <div className="text-xs" style={{ color: c.sub }}>
                Buka panel HiLink (192.168.8.1) untuk status SIM, SIM Lock &amp; SMS.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowHuawei(true)}
              className="shrink-0 cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: c.accentSoft, color: c.accent }}
            >
              Buka
            </button>
          </Card>

          <LoadGate
            loading={simQuery.loading}
            error={simQuery.error}
            hasData={snapshot !== null}
            onRetry={simQuery.refresh}
          >
            {snapshot ? (
              <Card className="flex flex-col gap-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                      style={{
                        backgroundColor: snapshot.ready ? c.successSoft : c.dangerSoft,
                        color: snapshot.ready ? c.success : c.danger,
                      }}
                    >
                      <CreditCard className="h-5.5 w-5.5" />
                    </div>
                    <div className="min-w-0">
                      <div
                        className="text-[11px] font-semibold uppercase tracking-wider"
                        style={{ color: c.faint }}
                      >
                        SIM di Router (Terbaca Otomatis)
                      </div>
                      <h2 className="truncate text-lg font-bold" style={{ color: c.text }}>
                        {snapshot.carrier ||
                          (snapshot.ready ? 'Operator tidak diketahui' : 'Tidak ada kartu SIM')}
                      </h2>
                    </div>
                  </div>
                  <Pill
                    label={snapshot.ready ? 'SIM Siap' : 'Tidak terdeteksi'}
                    tone={snapshot.ready ? 'success' : 'danger'}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl p-2.5" style={{ backgroundColor: c.input }}>
                    <div style={{ color: c.faint }}>PLMN (MCC-MNC)</div>
                    <div className="mt-0.5 font-mono font-semibold" style={{ color: c.text }}>
                      {snapshot.plmn.valid ? snapshot.plmn.plmn : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl p-2.5" style={{ backgroundColor: c.input }}>
                    <div style={{ color: c.faint }}>Slot Aktif</div>
                    <div
                      className="mt-0.5 flex items-center justify-between gap-1 font-semibold"
                      style={{ color: c.text }}
                    >
                      <span>
                        SIM {snapshot.activeSlot + 1} / {snapshot.slotCount}
                      </span>
                      {snapshot.slotCount > 1 ? (
                        <button
                          type="button"
                          onClick={() => onNavigate('/settings/mobile')}
                          className="flex cursor-pointer items-center gap-0.5 text-[11px] font-semibold hover:underline"
                          style={{ color: c.accent }}
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                          Ganti
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="pt-0.5">
                  <Row
                    label="IMSI"
                    value={snapshot.imsi}
                    mono
                    onCopy={snapshot.imsi ? () => void handleCopy('IMSI', snapshot.imsi) : undefined}
                  />
                  <Row
                    label="ICCID"
                    value={snapshot.iccid}
                    mono
                    onCopy={
                      snapshot.iccid ? () => void handleCopy('ICCID', snapshot.iccid) : undefined
                    }
                  />
                  <Row
                    label="IMEI"
                    value={snapshot.imei}
                    mono
                    onCopy={snapshot.imei ? () => void handleCopy('IMEI', snapshot.imei) : undefined}
                    last={!snapshot.apnAudit}
                  />
                  {snapshot.apnAudit ? (
                    <Row
                      label="APN Aktif"
                      value={
                        snapshot.apnAudit.activeApn
                          ? `${snapshot.apnAudit.activeApn.apn} (${snapshot.apnAudit.activeApn.pdptype})`
                          : 'Belum dipilih'
                      }
                      mono
                      last
                    />
                  ) : null}
                </div>

                {snapshot.apnAudit &&
                snapshot.apnAudit.status !== 'optimal' &&
                snapshot.apnAudit.recommended ? (
                  <Notice
                    tone={snapshot.apnAudit.status === 'mismatch' ? 'danger' : 'warn'}
                    action={{
                      label: `Terapkan Auto-APN: ${snapshot.apnAudit.recommended.apnname} (${snapshot.apnAudit.recommended.apn})`,
                      onPress: () => void handleApplyAutoApn(),
                    }}
                  >
                    {snapshot.apnAudit.summary}
                  </Notice>
                ) : null}

                {snapshot.apnAudit &&
                snapshot.apnAudit.status === 'optimal' &&
                snapshot.apnAudit.recommended ? (
                  <div
                    className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium"
                    style={{ backgroundColor: c.successSoft, color: c.success }}
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Auto-APN cocok untuk {snapshot.apnAudit.recommended.carrier} (
                      {snapshot.apnAudit.recommended.apn})
                    </span>
                  </div>
                ) : null}
              </Card>
            ) : null}
          </LoadGate>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <SectionLabel>Pesan Masuk SIM Router</SectionLabel>
              {activeUnreadCount > 0 ? (
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                  style={{ backgroundColor: c.danger, color: '#FFFFFF' }}
                >
                  {activeUnreadCount} baru
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className="flex cursor-pointer items-center gap-1 text-xs font-semibold hover:underline"
              style={{ color: c.accent }}
            >
              <Settings2 className="h-3.5 w-3.5" />
              Endpoint SMS
              {showSettings ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {showSettings ? (
            <Card className="flex flex-col gap-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold" style={{ color: c.text }}>
                  Konfigurasi Pembaca SMS Router
                </span>
                <Pill
                  label={
                    smsConfig.listCmd
                      ? `Aktif: ${smsConfig.listCmd}`
                      : smsSupported === false
                        ? 'Tidak terdeteksi'
                        : 'Belum dipindai'
                  }
                  tone={
                    smsConfig.listCmd ? 'success' : smsSupported === false ? 'warn' : 'neutral'
                  }
                />
              </div>

              <ToggleRow
                title="Baca pesan otomatis"
                detail="Periksa pesan masuk secara berkala saat halaman ini terbuka."
                value={smsConfig.autoPoll}
                onValueChange={(autoPoll) => void updateConfig({ autoPoll })}
              />
              {smsConfig.autoPoll ? (
                <Chips
                  label="Interval pemeriksaan otomatis"
                  options={POLL_OPTIONS}
                  value={String(smsConfig.pollIntervalSec)}
                  onChange={(v) =>
                    void updateConfig({ pollIntervalSec: Number(v) as 15 | 30 | 60 })
                  }
                />
              ) : null}
              <ToggleRow
                title="Notifikasi SMS baru"
                detail="Tampilkan toast/notifikasi saat ada pesan baru masuk (termasuk kode OTP)."
                value={smsConfig.notifyIncoming}
                onValueChange={(notifyIncoming) => void updateConfig({ notifyIncoming })}
              />

              <div className="h-px w-full" style={{ backgroundColor: c.border }} />

              <Field
                label="Command baca SMS (cmdid)"
                value={draftListCmd}
                onChangeText={setDraftListCmd}
                placeholder="contoh: getsmslist"
                hint="Kosongkan lalu tekan Pindai Ulang untuk deteksi otomatis."
              />
              <Field
                label="Parameter tambahan JSON (opsional)"
                value={draftParams}
                onChangeText={setDraftParams}
                placeholder='contoh: {"params":{"box":"inbox"}}'
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label="Command tandai dibaca (opsional)"
                  value={draftMarkReadCmd}
                  onChangeText={setDraftMarkReadCmd}
                  placeholder="contoh: setsmsread"
                />
                <Field
                  label="Command hapus SMS (opsional)"
                  value={draftDeleteCmd}
                  onChangeText={setDraftDeleteCmd}
                  placeholder="contoh: delsmsg"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  title="Simpan & Muat"
                  onPress={() => void saveCustomEndpoint()}
                  loading={smsLoading}
                  icon={<Check className="h-4 w-4" />}
                />
                <Button
                  title={probing ? 'Memindai…' : 'Pindai Ulang'}
                  variant="secondary"
                  onPress={() => void runProbe(true)}
                  loading={probing}
                  icon={<Radio className="h-4 w-4" />}
                />
              </div>

              {rawResponse ? (
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => setShowRaw((v) => !v)}
                    className="w-fit cursor-pointer text-xs font-semibold hover:underline"
                    style={{ color: c.sub }}
                  >
                    {showRaw ? 'Sembunyikan' : 'Lihat'} respons JSON mentah router
                  </button>
                  {showRaw ? (
                    <pre
                      className="max-h-56 overflow-auto rounded-xl p-3 font-mono text-[11px] leading-relaxed"
                      style={{ backgroundColor: c.input, color: c.text }}
                    >
                      {JSON.stringify(rawResponse, null, 2)}
                    </pre>
                  ) : null}
                </div>
              ) : null}
            </Card>
          ) : null}

          {smsError ? <Notice tone="danger">{smsError}</Notice> : null}

          {probing ? (
            <Card className="flex items-center justify-center gap-2.5 py-8">
              <Loader2 className="h-5 w-5 animate-spin" style={{ color: c.accent }} />
              <span className="text-sm font-medium" style={{ color: c.sub }}>
                Memindai dukungan perintah SMS pada firmware router…
              </span>
            </Card>
          ) : null}

          {!probing && smsSupported === false && !smsConfig.listCmd ? (
            <Card className="flex flex-col gap-3.5">
              <Notice tone="warn">
                Firmware router ini belum mengekspos perintah SMS yang dikenal di{' '}
                <span className="font-mono">himiapi/json</span> (misalnya pada seri{' '}
                <span className="font-mono">HMIFI_X8S1U1W1_CM_V01_0727</span> yang memang tidak
                menyediakan API SMS). Gunakan tab <strong>SIM HP (Android)</strong> di atas untuk
                membaca SMS yang masuk langsung ke HP Anda.
              </Notice>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button
                  title="Pindai Ulang API SMS"
                  onPress={() => void runProbe(true)}
                  loading={probing}
                  icon={<RefreshCw className="h-4 w-4" />}
                />
                <Button
                  title="Buka API Console"
                  variant="secondary"
                  onPress={() => onNavigate('/studio')}
                  icon={<Terminal className="h-4 w-4" />}
                />
              </div>

              {probeLog.length > 0 ? (
                <div className="rounded-xl p-3" style={{ backgroundColor: c.input }}>
                  <div
                    className="mb-2 text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: c.faint }}
                  >
                    Log Pemindaian ({probeLog.length} perintah diuji)
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {probeLog.map((entry) => (
                      <div
                        key={entry.cmdid}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-mono font-medium" style={{ color: c.text }}>
                          {entry.cmdid}
                        </span>
                        <span
                          className="font-mono"
                          style={{ color: entry.supported ? c.success : c.sub }}
                        >
                          {entry.supported ? `ok (${entry.messageCount})` : entry.reply}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </Card>
          ) : null}

          {!probing && smsConfig.listCmd ? (
            <>
              <Card className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Chips
                    options={FILTER_OPTIONS}
                    value={filter}
                    onChange={(v) => setFilter(v as 'all' | 'unread')}
                  />
                  {lastRouterSync ? (
                    <span className="text-[11px]" style={{ color: c.faint }}>
                      Diperbarui {formatRelative(lastRouterSync, Date.now())}
                    </span>
                  ) : null}
                </div>
                <div
                  className="flex items-center gap-2 rounded-xl px-3 py-2"
                  style={{ backgroundColor: c.input }}
                >
                  <Search className="h-4 w-4 shrink-0" style={{ color: c.faint }} />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Cari pengirim atau isi pesan…"
                    className="w-full bg-transparent text-sm outline-none"
                    style={{ color: c.text }}
                  />
                </div>
              </Card>

              {smsLoading && routerMessages.length === 0 ? (
                <Card className="flex items-center justify-center gap-2.5 py-10">
                  <Loader2 className="h-5 w-5 animate-spin" style={{ color: c.accent }} />
                  <span className="text-sm" style={{ color: c.sub }}>
                    Membaca pesan masuk dari router…
                  </span>
                </Card>
              ) : filteredMessages.length === 0 ? (
                <Card className="flex flex-col items-center gap-2 py-10 text-center">
                  <MessageSquareText className="h-9 w-9" style={{ color: c.faint }} />
                  <div className="text-sm font-semibold" style={{ color: c.text }}>
                    {routerMessages.length === 0
                      ? 'Tidak ada pesan masuk di SIM router'
                      : 'Tidak ada pesan yang cocok'}
                  </div>
                  <p className="max-w-xs text-xs" style={{ color: c.sub }}>
                    {routerMessages.length === 0
                      ? `Perintah "${smsConfig.listCmd}" merespons normal tanpa SMS tersimpan.`
                      : 'Coba ubah filter atau kata kunci pencarian.'}
                  </p>
                </Card>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {filteredMessages.map((msg) => {
                    const otp = extractOtpCode(msg.content);
                    return (
                      <button
                        key={msg.id}
                        type="button"
                        onClick={() => void handleOpenMessage(msg, 'router')}
                        className="flex w-full cursor-pointer items-start gap-3 rounded-[18px] border p-3.5 text-left transition-colors hover:opacity-90"
                        style={{
                          backgroundColor: c.card,
                          borderColor: msg.unread ? c.accent : c.border,
                        }}
                      >
                        <div
                          className="mt-0.5 flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-xl"
                          style={{
                            backgroundColor: msg.unread ? c.accentSoft : c.input,
                            color: msg.unread ? c.accent : c.sub,
                          }}
                        >
                          {msg.unread ? (
                            <Mail className="h-4.5 w-4.5" />
                          ) : (
                            <MailOpen className="h-4.5 w-4.5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              {msg.unread ? (
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: c.accent }}
                                />
                              ) : null}
                              <span
                                className="truncate text-[15px]"
                                style={{
                                  color: c.text,
                                  fontWeight: msg.unread ? 700 : 600,
                                }}
                              >
                                {msg.sender}
                              </span>
                            </div>
                            <span className="shrink-0 text-[11px]" style={{ color: c.faint }}>
                              {msg.timestamp || '—'}
                            </span>
                          </div>
                          <p
                            className="mt-1 line-clamp-2 text-[13.5px] leading-snug"
                            style={{ color: msg.unread ? c.text : c.sub }}
                          >
                            {msg.content || '(Pesan kosong)'}
                          </p>
                          {otp ? (
                            <div
                              className="mt-2 inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-mono text-[11px] font-bold"
                              style={{ backgroundColor: c.accentSoft, color: c.accent }}
                            >
                              <KeyRound className="h-3 w-3" />
                              OTP: {otp}
                            </div>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          ) : null}
        </>
      ) : null}

      {/* MESSAGE READER MODAL */}
      {selectedMsg ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 backdrop-blur-[2px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedMsg(null)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-md flex-col gap-4 overflow-hidden rounded-[22px] border p-5 shadow-2xl"
            style={{ backgroundColor: c.card, borderColor: c.border, color: c.text }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="truncate text-lg font-bold" style={{ color: c.text }}>
                    {selectedMsg.sender}
                  </h3>
                  <span
                    className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={{ backgroundColor: c.successSoft, color: c.success }}
                  >
                    <CheckCheck className="h-3 w-3" />
                    Dibaca
                  </span>
                </div>
                <p className="text-xs" style={{ color: c.sub }}>
                  {selectedMsg.timestamp || 'Waktu tidak tersedia'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMsg(null)}
                aria-label="Tutup pesan"
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-opacity hover:opacity-80"
                style={{ backgroundColor: c.input, color: c.sub }}
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {selectedOtp ? (
              <div
                className="flex items-center justify-between gap-3 rounded-2xl p-3"
                style={{ backgroundColor: c.accentSoft }}
              >
                <div className="flex items-center gap-2.5">
                  <KeyRound className="h-5 w-5 shrink-0" style={{ color: c.accent }} />
                  <div>
                    <div
                      className="text-[11px] font-semibold uppercase"
                      style={{ color: c.accent }}
                    >
                      Kode OTP Terdeteksi
                    </div>
                    <div
                      className="font-mono text-xl font-bold tracking-wider"
                      style={{ color: c.text }}
                    >
                      {selectedOtp}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy('Kode OTP', selectedOtp)}
                  className="flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-opacity hover:opacity-90"
                  style={{ backgroundColor: c.accent, color: c.onAccent }}
                >
                  <ClipboardCopy className="h-3.5 w-3.5" />
                  Salin
                </button>
              </div>
            ) : null}

            <div
              className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-2xl p-4 text-[15px] leading-relaxed"
              style={{ backgroundColor: c.input, color: c.text }}
            >
              {selectedMsg.content || '(Pesan kosong)'}
            </div>

            <div className="flex gap-2">
              <Button
                title="Salin Pesan"
                variant="secondary"
                onPress={() => void handleCopy('Pesan', selectedMsg.content)}
                icon={<ClipboardCopy className="h-4 w-4" />}
              />
              {selectedMsgSource === 'router' && smsConfig.deleteCmd.trim() ? (
                <Button
                  title="Hapus"
                  variant="danger"
                  loading={actionBusy}
                  onPress={() => handleDeleteMessage(selectedMsg)}
                  icon={<Trash2 className="h-4 w-4" />}
                />
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </Screen>
  );
}
