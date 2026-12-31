import {
  BatteryCharging,
  CheckCheck,
  ClipboardCopy,
  CreditCard,
  KeyRound,
  Loader2,
  Lock,
  LockOpen,
  LogIn,
  Mail,
  MailOpen,
  MessageSquareText,
  RefreshCw,
  Router,
  Search,
  ShieldAlert,
  Trash2,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';

import { useToast } from '@/components/toast';
import {
  Button,
  Card,
  Chips,
  Field,
  Notice,
  Pill,
  Row,
  Screen,
  SectionLabel,
  SignalBars,
} from '@/components/ui';
import { confirm } from '@/hooks/useAction';
import { copyText } from '@/lib/clipboard';
import { errorMessage } from '@/lib/format';
import {
  deleteHiLinkSms,
  describeHiLinkConnection,
  describeHiLinkSimState,
  fetchHiLinkSmsList,
  fetchHiLinkSnapshot,
  HILINK_DEFAULT_HOST,
  HiLinkError,
  type HiLinkSession,
  type HiLinkSnapshot,
  loginHiLink,
  markHiLinkSmsRead,
  openHiLinkSession,
  submitOfficialSimUnlockCode,
} from '@/lib/hilink';
import { extractOtpCode, type SmsMessage } from '@/lib/sms';
import { useColors } from '@/theme';

const FILTER_OPTIONS = [
  { value: 'all', label: 'Semua' },
  { value: 'unread', label: 'Belum dibaca' },
] as const;

const KNOWN_E5586_SW = '4.0.0.1(H3722SP1C1431)';
const KNOWN_E5586_WEBUI = 'WEBUI 4.0.0.1(W11SP3C1431)';

function mapHiLinkSignal(icon: number): number {
  if (!Number.isFinite(icon) || icon <= 0) return 0;
  if (icon >= 5) return 4;
  return Math.min(4, Math.max(1, Math.round((icon / 5) * 4)));
}

export function HuaweiPanelView({ onBack }: { onBack?: () => void }) {
  const c = useColors();
  const toast = useToast();
  const sessionRef = useRef<HiLinkSession | null>(null);

  const [host, setHost] = useState(HILINK_DEFAULT_HOST);
  const [connecting, setConnecting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<HiLinkSnapshot | null>(null);

  // Admin login state
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  // Official ISP unlock code (NCK) — manual submission only, never retried
  const [unlockCode, setUnlockCode] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);

  // HiLink SMS state
  const [smsList, setSmsList] = useState<SmsMessage[]>([]);
  const [smsLoaded, setSmsLoaded] = useState(false);
  const [smsLoading, setSmsLoading] = useState(false);
  const [smsError, setSmsError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [search, setSearch] = useState('');
  const [selectedMsg, setSelectedMsg] = useState<SmsMessage | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  async function ensureSession(): Promise<HiLinkSession> {
    if (sessionRef.current && sessionRef.current.host === host.trim().replace(/^https?:\/\//i, '').replace(/[/#?].*$/, '')) {
      return sessionRef.current;
    }
    const next = await openHiLinkSession(host);
    sessionRef.current = next;
    return next;
  }

  async function handleConnect() {
    if (connecting) return;
    setConnecting(true);
    setError(null);
    setSmsError(null);
    try {
      const session = await openHiLinkSession(host);
      sessionRef.current = session;
      const snap = await fetchHiLinkSnapshot(session);
      setSnapshot(snap);
      toast.success(`Terhubung ke Huawei HiLink (${session.host})`);
    } catch (err) {
      setError(errorMessage(err));
      setSnapshot(null);
      sessionRef.current = null;
    } finally {
      setConnecting(false);
    }
  }

  async function handleRefresh() {
    if (!sessionRef.current || refreshing) return;
    setRefreshing(true);
    setError(null);
    try {
      const snap = await fetchHiLinkSnapshot(sessionRef.current);
      setSnapshot(snap);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRefreshing(false);
    }
  }

  async function handleLogin() {
    if (loggingIn) return;
    if (!password) {
      toast.error('Masukkan password admin router (192.168.8.1).');
      return;
    }
    setLoggingIn(true);
    setError(null);
    try {
      const session = await ensureSession();
      await loginHiLink(session, username, password);
      const snap = await fetchHiLinkSnapshot(session);
      setSnapshot(snap);
      setPassword('');
      toast.success('Login admin Huawei berhasil');
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoggingIn(false);
    }
  }

  function handleUnlockSubmit() {
    const cleaned = unlockCode.trim();
    if (!cleaned || cleaned.length < 4 || cleaned.length > 32) {
      toast.error('Masukkan kode kunci SIM (NCK) resmi dari ISP.');
      return;
    }
    const remain = snapshot?.simLock?.remainTimes ?? null;
    if (remain !== null && remain <= 0) {
      toast.error('Kesempatan membuka kunci sudah 0 (perangkat terkunci permanen).');
      return;
    }
    confirm({
      title: 'Kirim kode kunci SIM resmi?',
      message:
        `Kode ini akan dikirim SATU KALI ke perangkat Huawei E5586.${remain !== null ? ` Sisa kesempatan saat ini: ${remain}.` : ''}\n\nJika kode salah, jumlah kesempatan akan berkurang permanen. Jika mencapai 0, perangkat akan terkunci permanen. Lanjutkan hanya jika kode ini resmi dari ISP Anda.`,
      confirmLabel: 'Kirim Kode Resmi',
      destructive: true,
      onConfirm: () => {
        void (async () => {
          setUnlockBusy(true);
          setError(null);
          try {
            const session = await ensureSession();
            await submitOfficialSimUnlockCode(session, cleaned);
            setUnlockCode('');
            toast.success('Perangkat berhasil dibuka kuncinya!');
            const snap = await fetchHiLinkSnapshot(session);
            setSnapshot(snap);
          } catch (err) {
            const msg = errorMessage(err);
            setError(msg);
            toast.error(msg);
            // Refresh snapshot so remaining attempt counter stays accurate.
            if (sessionRef.current) {
              const snap = await fetchHiLinkSnapshot(sessionRef.current).catch(() => null);
              if (snap) setSnapshot(snap);
            }
          } finally {
            setUnlockBusy(false);
          }
        })();
      },
    });
  }

  async function handleLoadSms() {
    if (smsLoading) return;
    setSmsLoading(true);
    setSmsError(null);
    try {
      const session = await ensureSession();
      const list = await fetchHiLinkSmsList(session, 30);
      setSmsList(list);
      setSmsLoaded(true);
    } catch (err) {
      const msg =
        err instanceof HiLinkError && err.code === '100003'
          ? 'Login admin router diperlukan terlebih dahulu untuk membaca SMS masuk Huawei.'
          : errorMessage(err);
      setSmsError(msg);
    } finally {
      setSmsLoading(false);
    }
  }

  async function handleOpenSms(msg: SmsMessage) {
    setSelectedMsg(msg);
    if (!msg.unread || !sessionRef.current || !msg.index) return;
    try {
      await markHiLinkSmsRead(sessionRef.current, msg.index);
      setSmsList((prev) => prev.map((m) => (m.id === msg.id ? { ...m, unread: false } : m)));
      setSelectedMsg({ ...msg, unread: false });
    } catch {
      // Non-fatal: still display message contents
    }
  }

  function handleDeleteSms(msg: SmsMessage) {
    if (!msg.index || !sessionRef.current) return;
    confirm({
      title: 'Hapus SMS dari router?',
      message: `Pesan dari ${msg.sender} akan dihapus permanen dari memori Huawei E5586.`,
      confirmLabel: 'Hapus',
      destructive: true,
      onConfirm: () => {
        void (async () => {
          setDeleteBusy(true);
          try {
            if (!sessionRef.current || !msg.index) return;
            await deleteHiLinkSms(sessionRef.current, msg.index);
            setSmsList((prev) => prev.filter((m) => m.id !== msg.id));
            setSelectedMsg(null);
            toast.success('SMS berhasil dihapus');
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setDeleteBusy(false);
          }
        })();
      },
    });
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

  const simLock = snapshot?.simLock ?? null;
  const simStateInfo = snapshot
    ? describeHiLinkSimState(snapshot.pinStatus?.simState, Boolean(simLock?.simLockEnable))
    : null;

  const isC1431 = useMemo(() => {
    const sw = snapshot?.device?.softwareVersion || '';
    const web = snapshot?.device?.webUiVersion || '';
    return sw.includes('C1431') || web.includes('C1431');
  }, [snapshot?.device?.softwareVersion, snapshot?.device?.webUiVersion]);

  const unreadCount = useMemo(() => smsList.filter((m) => m.unread).length, [smsList]);
  const filteredSms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return smsList.filter((m) => {
      if (filter === 'unread' && !m.unread) return false;
      if (!q) return true;
      return (
        m.sender.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        m.timestamp.toLowerCase().includes(q)
      );
    });
  }, [smsList, filter, search]);

  const selectedOtp = selectedMsg ? extractOtpCode(selectedMsg.content) : null;

  return (
    <Screen
      title="Huawei E5586"
      subtitle="Panel HiLink XML API (192.168.8.1)"
      onBack={onBack}
      refreshing={refreshing || connecting}
      onRefresh={snapshot ? () => void handleRefresh() : undefined}
    >
      {/* Firmware profile banner */}
      <Notice tone="info">
        <div className="space-y-1">
          <div className="font-semibold">Profil Perangkat: Huawei E5586 (Build C1431)</div>
          <div className="font-mono text-[12px] opacity-90">
            FW: {KNOWN_E5586_SW}
            <br />
            UI: {KNOWN_E5586_WEBUI}
          </div>
          <div className="text-[12.5px]">
            Pastikan HP terhubung ke Wi-Fi <strong>HUAWEI_E5586</strong> sebelum membaca status SIM.
          </div>
        </div>
      </Notice>

      {error ? <Notice tone="danger">{error}</Notice> : null}

      {/* Connection card */}
      <Card className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: c.accentSoft, color: c.accent }}
            >
              <Router className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-[15.5px] font-bold" style={{ color: c.text }}>
                Koneksi Huawei HiLink
              </h2>
              <p className="text-xs" style={{ color: c.sub }}>
                Terpisah dari router HMIFI (192.168.100.1)
              </p>
            </div>
          </div>
          {snapshot ? (
            <Pill label="Terhubung" tone="success" />
          ) : (
            <Pill label="Belum terhubung" tone="neutral" />
          )}
        </div>

        <Field
          label="Alamat IP Router Huawei"
          value={host}
          onChangeText={(v) => {
            setHost(v);
            sessionRef.current = null;
          }}
          placeholder="192.168.8.1"
          disabled={connecting}
          onSubmit={() => void handleConnect()}
        />
        <Button
          title={snapshot ? 'Baca Ulang Status SIM' : 'Hubungkan & Baca SIM'}
          onPress={() => void handleConnect()}
          loading={connecting}
          icon={<Wifi className="h-4.5 w-4.5" />}
        />
      </Card>

      {/* SIM & Device Status */}
      {snapshot && simStateInfo ? (
        <>
          <SectionLabel>Status Kartu SIM &amp; Perangkat</SectionLabel>
          <Card className="flex flex-col gap-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                  style={{
                    backgroundColor:
                      simStateInfo.tone === 'success'
                        ? c.successSoft
                        : simStateInfo.tone === 'warn'
                          ? c.warnSoft
                          : simStateInfo.tone === 'danger'
                            ? c.dangerSoft
                            : c.input,
                    color:
                      simStateInfo.tone === 'success'
                        ? c.success
                        : simStateInfo.tone === 'warn'
                          ? c.warn
                          : simStateInfo.tone === 'danger'
                            ? c.danger
                            : c.sub,
                  }}
                >
                  <CreditCard className="h-5.5 w-5.5" />
                </div>
                <div className="min-w-0">
                  <div
                    className="text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: c.faint }}
                  >
                    {snapshot.device?.deviceName || 'Huawei E5586'}
                  </div>
                  <h3 className="truncate text-lg font-bold" style={{ color: c.text }}>
                    {snapshot.plmn?.fullName ||
                      snapshot.plmn?.shortName ||
                      simStateInfo.label}
                  </h3>
                  {snapshot.plmn?.numeric ? (
                    <div className="font-mono text-xs" style={{ color: c.sub }}>
                      PLMN: {snapshot.plmn.numeric}
                    </div>
                  ) : null}
                </div>
              </div>
              <Pill label={simStateInfo.label} tone={simStateInfo.tone} />
            </div>

            <p className="text-[13px] leading-relaxed" style={{ color: c.sub }}>
              {simStateInfo.detail}
            </p>

            {/* Quick telemetry tiles */}
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div
                className="flex flex-col gap-1 rounded-xl p-2.5"
                style={{ backgroundColor: c.input }}
              >
                <div className="flex items-center justify-between" style={{ color: c.faint }}>
                  <span>Sinyal</span>
                  <SignalBars
                    level={mapHiLinkSignal(snapshot.monitoring?.signalIcon ?? 0)}
                    size={16}
                    known={(snapshot.monitoring?.signalIcon ?? 0) > 0}
                  />
                </div>
                <div className="font-semibold" style={{ color: c.text }}>
                  {snapshot.monitoring?.signalIcon ? `${snapshot.monitoring.signalIcon}/5` : '—'}
                </div>
              </div>

              <div
                className="flex flex-col gap-1 rounded-xl p-2.5"
                style={{ backgroundColor: c.input }}
              >
                <div className="flex items-center gap-1" style={{ color: c.faint }}>
                  <BatteryCharging className="h-3.5 w-3.5" />
                  <span>Baterai</span>
                </div>
                <div className="font-semibold" style={{ color: c.text }}>
                  {snapshot.monitoring?.batteryPercent !== null &&
                  snapshot.monitoring?.batteryPercent !== undefined
                    ? `${snapshot.monitoring.batteryPercent}%`
                    : '—'}
                </div>
              </div>

              <div
                className="flex flex-col gap-1 rounded-xl p-2.5"
                style={{ backgroundColor: c.input }}
              >
                <div className="flex items-center gap-1" style={{ color: c.faint }}>
                  <Users className="h-3.5 w-3.5" />
                  <span>Wi-Fi</span>
                </div>
                <div className="font-semibold" style={{ color: c.text }}>
                  {snapshot.monitoring?.currentUsers !== null &&
                  snapshot.monitoring?.currentUsers !== undefined
                    ? `${snapshot.monitoring.currentUsers} klien`
                    : '—'}
                </div>
              </div>
            </div>

            <div className="pt-0.5">
              <Row
                label="Koneksi Data"
                value={describeHiLinkConnection(snapshot.monitoring?.connectionStatus)}
              />
              <Row
                label="Firmware"
                value={snapshot.device?.softwareVersion || null}
                mono
                onCopy={
                  snapshot.device?.softwareVersion
                    ? () => void handleCopy('Firmware', snapshot.device?.softwareVersion)
                    : undefined
                }
              />
              <Row
                label="Web UI"
                value={snapshot.device?.webUiVersion || null}
                mono
                onCopy={
                  snapshot.device?.webUiVersion
                    ? () => void handleCopy('Web UI', snapshot.device?.webUiVersion)
                    : undefined
                }
              />
              <Row
                label="IMEI"
                value={snapshot.device?.imei || null}
                mono
                onCopy={
                  snapshot.device?.imei
                    ? () => void handleCopy('IMEI', snapshot.device?.imei)
                    : undefined
                }
              />
              <Row
                label="IMSI"
                value={snapshot.device?.imsi || null}
                mono
                onCopy={
                  snapshot.device?.imsi
                    ? () => void handleCopy('IMSI', snapshot.device?.imsi)
                    : undefined
                }
              />
              <Row
                label="ICCID"
                value={snapshot.device?.iccid || null}
                mono
                onCopy={
                  snapshot.device?.iccid
                    ? () => void handleCopy('ICCID', snapshot.device?.iccid)
                    : undefined
                }
              />
              <Row
                label="Serial Number"
                value={snapshot.device?.serialNumber || null}
                mono
                onCopy={
                  snapshot.device?.serialNumber
                    ? () => void handleCopy('Serial Number', snapshot.device?.serialNumber)
                    : undefined
                }
                last
              />
            </div>

            {!snapshot.device?.imei ? (
              <p className="text-xs" style={{ color: c.faint }}>
                Sebagian data (IMEI, IMSI, ICCID) hanya muncul setelah login admin router di bawah.
              </p>
            ) : null}
          </Card>

          {/* SIM Lock Card */}
          <SectionLabel>Status Kunci SIM (SIM Lock / ISP)</SectionLabel>
          <Card className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div
                  className="flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-xl"
                  style={{
                    backgroundColor: simLock?.simLockEnable ? c.dangerSoft : c.successSoft,
                    color: simLock?.simLockEnable ? c.danger : c.success,
                  }}
                >
                  {simLock?.simLockEnable ? (
                    <Lock className="h-5 w-5" />
                  ) : (
                    <LockOpen className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <div className="text-[15px] font-bold" style={{ color: c.text }}>
                    {simLock
                      ? simLock.simLockEnable
                        ? 'Terkunci ISP (SIM Lock Aktif)'
                        : 'Tidak Terkunci (Bebas Operator)'
                      : 'Status SIM Lock tidak tersedia'}
                  </div>
                  {simLock ? (
                    <div className="text-xs" style={{ color: c.sub }}>
                      Kesempatan tersisa:{' '}
                      <strong
                        className="font-mono"
                        style={{ color: simLock.remainTimes <= 2 ? c.danger : c.text }}
                      >
                        {simLock.remainTimes}
                      </strong>
                      {isC1431 ? ' · Build ISP C1431 (V5)' : ''}
                    </div>
                  ) : null}
                </div>
              </div>
              {simLock ? (
                <Pill
                  label={simLock.simLockEnable ? 'Terkunci' : 'Terbuka'}
                  tone={simLock.simLockEnable ? 'danger' : 'success'}
                />
              ) : null}
            </div>

            {simLock?.simLockEnable ? (
              <>
                <Notice tone="warn">
                  <strong>Penting:</strong> Pengaturan Auto-APN tidak dapat membuka kunci SIM Lock
                  ISP. Agar internet dapat terhubung, gunakan kartu SIM dari ISP asal atau masukkan{' '}
                  <strong>kode kunci SIM (NCK V5 resmi)</strong> yang diperoleh langsung dari ISP.
                  Aplikasi ini tidak menebak atau membypass kode kunci.
                </Notice>

                {simLock.remainTimes <= 0 ? (
                  <Notice tone="danger">
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        Kesempatan membuka kunci sudah <strong>0</strong>. Perangkat terkunci secara
                        permanen terhadap kode NCK. Hubungi ISP atau pusat layanan resmi Huawei.
                      </span>
                    </div>
                  </Notice>
                ) : (
                  <div className="flex flex-col gap-3">
                    <Field
                      label="Kode kunci SIM resmi (NCK dari ISP)"
                      value={unlockCode}
                      onChangeText={setUnlockCode}
                      placeholder="Masukkan kode NCK resmi (mis. 16 digit)"
                      secret
                      disabled={unlockBusy}
                      hint="Hanya dikirim 1 kali setelah konfirmasi. Kode salah akan mengurangi sisa kesempatan secara permanen."
                      onSubmit={handleUnlockSubmit}
                    />
                    <Button
                      title="Buka Kunci Resmi"
                      variant="danger"
                      loading={unlockBusy}
                      disabled={unlockCode.trim().length < 4}
                      onPress={handleUnlockSubmit}
                      icon={<KeyRound className="h-4.5 w-4.5" />}
                    />
                  </div>
                )}
              </>
            ) : simLock ? (
              <p className="text-[13px]" style={{ color: c.sub }}>
                Perangkat tidak dalam kondisi terkunci ISP. Kartu SIM dari operator lain dapat
                digunakan selama sesuai frekuensi LTE perangkat dan APN sudah benar.
              </p>
            ) : (
              <p className="text-[13px]" style={{ color: c.sub }}>
                Endpoint <span className="font-mono">/api/pin/simlock</span> tidak mengembalikan
                data. Anda mungkin perlu login admin router terlebih dahulu.
              </p>
            )}
          </Card>

          {/* Admin Login Card */}
          <SectionLabel>Login Admin Huawei ({snapshot.host})</SectionLabel>
          <Card className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <LogIn className="h-4.5 w-4.5" style={{ color: c.accent }} />
                <span className="text-[15px] font-semibold" style={{ color: c.text }}>
                  Autentikasi Admin HiLink
                </span>
              </div>
              <Pill
                label={snapshot.loggedIn ? 'Login aktif' : 'Belum login'}
                tone={snapshot.loggedIn ? 'success' : 'neutral'}
              />
            </div>

            {snapshot.loggedIn ? (
              <p className="text-[13px]" style={{ color: c.sub }}>
                Sesi admin aktif. Anda dapat memuat informasi lengkap perangkat serta membaca SMS
                yang masuk ke kartu SIM di dalam Huawei E5586.
              </p>
            ) : (
              <>
                <p className="text-[13px]" style={{ color: c.sub }}>
                  Login diperlukan untuk membaca kotak masuk SMS router dan informasi lengkap
                  IMEI/IMSI/ICCID. Password default biasanya tertera pada stiker di bawah baterai
                  atau <span className="font-mono">admin</span>.
                </p>
                <Field
                  label="Username"
                  value={username}
                  onChangeText={setUsername}
                  disabled={loggingIn}
                />
                <Field
                  label="Password Admin"
                  value={password}
                  onChangeText={setPassword}
                  secret
                  disabled={loggingIn}
                  onSubmit={() => void handleLogin()}
                />
                <Button
                  title="Masuk Admin Router"
                  loading={loggingIn}
                  disabled={!password}
                  onPress={() => void handleLogin()}
                  icon={<LogIn className="h-4.5 w-4.5" />}
                />
              </>
            )}
          </Card>

          {/* Huawei HiLink SMS Inbox */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SectionLabel>Kotak Masuk SMS Router</SectionLabel>
              {unreadCount > 0 ? (
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                  style={{ backgroundColor: c.danger, color: '#FFFFFF' }}
                >
                  {unreadCount} baru
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => void handleLoadSms()}
              disabled={smsLoading}
              className="flex cursor-pointer items-center gap-1 text-xs font-semibold hover:underline disabled:opacity-50"
              style={{ color: c.accent }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${smsLoading ? 'animate-spin' : ''}`} />
              {smsLoaded ? 'Muat Ulang' : 'Muat SMS'}
            </button>
          </div>

          {smsError ? <Notice tone="warn">{smsError}</Notice> : null}

          {!smsLoaded && !smsLoading ? (
            <Card className="flex flex-col gap-3">
              <p className="text-[13px]" style={{ color: c.sub }}>
                Baca pesan SMS yang masuk langsung ke kartu SIM di dalam Huawei E5586 melalui API
                resmi <span className="font-mono">/api/sms/sms-list</span>.
              </p>
              <Button
                title="Baca Kotak Masuk SMS Huawei"
                variant="secondary"
                onPress={() => void handleLoadSms()}
                loading={smsLoading}
                icon={<MessageSquareText className="h-4.5 w-4.5" />}
              />
            </Card>
          ) : null}

          {smsLoading && smsList.length === 0 ? (
            <Card className="flex items-center justify-center gap-2.5 py-10">
              <Loader2 className="h-5 w-5 animate-spin" style={{ color: c.accent }} />
              <span className="text-sm" style={{ color: c.sub }}>
                Membaca SMS dari Huawei E5586…
              </span>
            </Card>
          ) : null}

          {smsLoaded ? (
            <>
              <Card className="flex flex-col gap-3">
                <Chips
                  options={FILTER_OPTIONS}
                  value={filter}
                  onChange={(v) => setFilter(v as 'all' | 'unread')}
                />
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

              {filteredSms.length === 0 ? (
                <Card className="flex flex-col items-center gap-2 py-10 text-center">
                  <MessageSquareText className="h-9 w-9" style={{ color: c.faint }} />
                  <div className="text-sm font-semibold" style={{ color: c.text }}>
                    {smsList.length === 0 ? 'Kotak masuk SMS kosong' : 'Tidak ada pesan yang cocok'}
                  </div>
                  <p className="max-w-xs text-xs" style={{ color: c.sub }}>
                    {smsList.length === 0
                      ? 'Belum ada pesan masuk tersimpan di SIM router Huawei E5586.'
                      : 'Coba ubah filter atau kata kunci pencarian.'}
                  </p>
                </Card>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {filteredSms.map((msg) => {
                    const otp = extractOtpCode(msg.content);
                    return (
                      <button
                        key={msg.id}
                        type="button"
                        onClick={() => void handleOpenSms(msg)}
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

      {/* SMS Reader Modal */}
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
              {selectedMsg.index ? (
                <Button
                  title="Hapus"
                  variant="danger"
                  loading={deleteBusy}
                  onPress={() => handleDeleteSms(selectedMsg)}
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
