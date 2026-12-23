import type {
  AllStatus,
  Apn,
  ApnInfo,
  ConDetect,
  ConnectedDevice,
  DhcpInfo,
  NetworkMode,
  Overview,
  ProduceInfo,
  RouterConfig,
  SimSet,
  SysInfo,
  UsbTether,
  WifiInfo,
} from './types';
import type { Sample } from './history';

const SIM_STATE_KEY = 'mifi.sim.routerState';
const HISTORY_KEY = 'history.samples';

export interface CarrierPreset {
  id: string;
  label: string;
  carrier: string;
  imsi: string;
  iccid: string;
  signalBase: number;
  apnList: Apn[];
  apncurrent: number;
}

export const CARRIER_PRESETS: CarrierPreset[] = [
  {
    id: 'dialog-lk',
    label: 'Dialog 4G (LK · 413-02)',
    carrier: 'Dialog 4G',
    imsi: '413020194827361',
    iccid: '8994021900482736154',
    signalBase: -79,
    apnList: [
      {
        id: '1',
        apnname: 'Dialog Legacy WAP',
        apn: 'ppwap',
        pdptype: 'IP',
        mmc: '413',
        mnc: '02',
        auth: '0',
      },
    ],
    apncurrent: 0, // Intentionally suboptimal WAP APN so Auto-APN Studio can flag & fix it!
  },
  {
    id: 'mobitel-lk',
    label: 'SLTMobitel (LK · 413-01)',
    carrier: 'Mobitel',
    imsi: '413010283746192',
    iccid: '8994012000283746192',
    signalBase: -87,
    apnList: [
      {
        id: '1',
        apnname: 'Mobitel 4G LTE',
        apn: 'mobitel',
        pdptype: 'IPV4V6',
        mmc: '413',
        mnc: '01',
        auth: '0',
      },
    ],
    apncurrent: 0,
  },
  {
    id: 'att-us',
    label: 'AT&T Mobility (US · 310-410)',
    carrier: 'AT&T',
    imsi: '310410982374615',
    iccid: '8901410321982374615',
    signalBase: -84,
    apnList: [
      {
        id: '1',
        apnname: 'AT&T Broadband',
        apn: 'broadband',
        pdptype: 'IP',
        mmc: '310',
        mnc: '410',
        auth: '0',
      },
    ],
    apncurrent: 0,
  },
  {
    id: 'vodafone-uk',
    label: 'Vodafone UK (GB · 234-15)',
    carrier: 'Vodafone UK',
    imsi: '234150819273645',
    iccid: '8944150020819273645',
    signalBase: -96,
    apnList: [
      {
        id: '1',
        apnname: 'Generic 3G Profile',
        apn: 'internet',
        pdptype: 'IP',
        mmc: '000',
        mnc: '00',
        auth: '0',
      },
    ],
    apncurrent: 0,
  },
];

export interface VirtualRouterState {
  adminUser: string;
  adminPassword: string;
  session: string;
  bootAt: number;
  signalDriftEnabled: boolean;
  signalOverride: number | null;
  batteryOverride: number | null;
  tempOverride: number | null;
  internetDropSimulated: boolean;
  simMissingSimulated: boolean;
  config: RouterConfig;
  overview: Overview;
  sysInfo: SysInfo;
  allStatus: AllStatus;
  devices: ConnectedDevice[];
  produceInfo: ProduceInfo;
  wifi: WifiInfo;
  networkMode: NetworkMode;
  sim: SimSet;
  usbTether: UsbTether;
  apnInfo: ApnInfo;
  conDetect: ConDetect;
  dhcp: DhcpInfo;
}

function createInitialState(): VirtualRouterState {
  const preset = CARRIER_PRESETS[0];
  const now = Date.now();
  return {
    adminUser: 'admin',
    adminPassword: 'admin',
    session: '',
    bootAt: now - (4 * 3600 + 27 * 60) * 1000,
    signalDriftEnabled: true,
    signalOverride: null,
    batteryOverride: null,
    tempOverride: null,
    internetDropSimulated: false,
    simMissingSimulated: false,
    config: {
      simnum: 2,
      simhaspwd: false,
      issdcard: false,
      isvpn: false,
      langindex: '0',
    },
    overview: {
      SYSVER: 'HMIFI_X8S1U1W1_CM_V01_0727',
      HWVER: 'M6_X8S1_REV_B2',
      WEBVER: 'WEB_V2.4.18',
      SN1: 'M6X8S12604019482',
      IMEI: '864920051847293',
      IMSI: preset.imsi,
      ICCID: preset.iccid,
      SSID: 'MiFi-M6-4G',
      WANIP: '100.84.192.47',
      SIGNAL: preset.signalBase,
    },
    sysInfo: {
      systime: formatRouterTime(now),
      bsid: '14829',
      cellid: '0x2B94A01',
      cputemp: '46',
      sysruntime: 4 * 3600 + 27 * 60,
      wifinum: '3',
      ethnum: '0',
      batcap: '78',
    },
    allStatus: {
      signalStrength: preset.signalBase,
      carrier: preset.carrier,
      internetState: 'connected',
      imsi: preset.imsi,
      simCardState: 'ready',
      wifiapstatus: 'on',
    },
    devices: [
      {
        devip: '192.168.100.101',
        devname: 'Pixel-8-Pro',
        devtype: 1,
        devmac: '4A:91:C2:08:E3:1B',
        devtypestr: 'WIFI',
      },
      {
        devip: '192.168.100.104',
        devname: 'MacBook-Air-M3',
        devtype: 1,
        devmac: 'A8:51:AB:39:7F:42',
        devtypestr: 'WIFI',
      },
      {
        devip: '192.168.100.118',
        devname: 'Field-Sensor-Hub',
        devtype: 1,
        devmac: 'D4:3A:2C:71:90:8E',
        devtypestr: 'WIFI',
      },
    ],
    produceInfo: {
      calstatus: '1',
      wificheckstatus: '1',
    },
    wifi: {
      wifistate: 'open',
      wifissid: 'MiFi-M6-4G',
      wifipass: '12345678',
      wifichan: '6',
      wifiauth: '4',
      wifibrocast: true,
    },
    networkMode: {
      netmode: '0',
    },
    sim: {
      spassw: '',
      simset: 0,
      simcurrent: 0,
    },
    usbTether: {
      usbstatus: '0',
    },
    apnInfo: {
      apnlist: preset.apnList.map((a) => ({ ...a })),
      apncurrent: preset.apncurrent,
    },
    conDetect: {
      state: '1',
      ipaddr1: '1.1.1.1',
      ipaddr2: '8.8.8.8',
      ipaddr3: '9.9.9.9',
    },
    dhcp: {
      gwip: '192.168.100.1',
      netmask: '255.255.255.0',
      dhcpserver: true,
      ippoolstart: '192.168.100.100',
      ippoolend: '192.168.100.200',
      leasetime: '24',
    },
  };
}

function formatRouterTime(ms: number): string {
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
}

function seedHistoryIfEmpty(): void {
  try {
    const existing = localStorage.getItem(HISTORY_KEY);
    if (existing !== null) return;
    const now = Date.now();
    const samples: Sample[] = [];
    // Seed 90 points over the last 3 hours (one every 2 minutes)
    for (let i = 90; i >= 1; i--) {
      const t = now - i * 2 * 60_000;
      const wave = Math.sin(i / 6) * 4 + Math.cos(i / 13) * 2;
      samples.push({
        t,
        signal: Math.round(-80 + wave),
        battery: Math.max(25, Math.min(100, Math.round(96 - (90 - i) * 0.2))),
        temp: Math.round(41 + (90 - i) * 0.055 + Math.sin(i / 8)),
        devices: i > 60 ? 2 : i > 20 ? 3 : 3,
        online: true,
      });
    }
    localStorage.setItem(HISTORY_KEY, JSON.stringify(samples));
  } catch {
    // ignore
  }
}

export function loadSimulatorState(): VirtualRouterState {
  seedHistoryIfEmpty();
  try {
    const raw = localStorage.getItem(SIM_STATE_KEY);
    if (raw) {
      return JSON.parse(raw) as VirtualRouterState;
    }
  } catch {
    // ignore
  }
  const initial = createInitialState();
  saveSimulatorState(initial);
  return initial;
}

export function saveSimulatorState(state: VirtualRouterState): void {
  try {
    localStorage.setItem(SIM_STATE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function resetSimulatorState(): VirtualRouterState {
  const fresh = createInitialState();
  saveSimulatorState(fresh);
  return fresh;
}

function liveSignal(state: VirtualRouterState): number {
  if (state.simMissingSimulated) return 0;
  if (state.signalOverride !== null) return state.signalOverride;
  const base = state.allStatus.signalStrength;
  if (!state.signalDriftEnabled) return base;
  const sec = Math.floor(Date.now() / 2500);
  const jitter = Math.round(Math.sin(sec * 0.9) * 3 + Math.cos(sec * 0.4) * 2);
  return Math.max(-125, Math.min(-55, base + jitter));
}

function refreshLiveTelemetry(state: VirtualRouterState): void {
  const now = Date.now();
  const uptimeSec = Math.max(1, Math.floor((now - state.bootAt) / 1000));
  const sig = liveSignal(state);
  const bat =
    state.batteryOverride !== null
      ? state.batteryOverride
      : Math.max(5, 78 - Math.floor((uptimeSec % 3600) / 300));
  const temp =
    state.tempOverride !== null
      ? state.tempOverride
      : 45 + Math.round(Math.sin(now / 15000) * 2);

  state.sysInfo.systime = formatRouterTime(now);
  state.sysInfo.sysruntime = uptimeSec;
  state.sysInfo.batcap = String(bat);
  state.sysInfo.cputemp = String(temp);
  state.sysInfo.wifinum = String(state.devices.filter((d) => d.devtypestr === 'WIFI').length);
  state.sysInfo.ethnum = String(state.devices.filter((d) => d.devtypestr !== 'WIFI').length);

  state.allStatus.simCardState = state.simMissingSimulated ? 'invalid' : 'ready';
  state.allStatus.internetState =
    state.simMissingSimulated || state.internetDropSimulated ? 'disconnected' : 'connected';
  state.allStatus.wifiapstatus = state.wifi.wifistate === 'open' ? 'on' : 'off';
  state.overview.SSID = state.wifi.wifissid;
  state.overview.SIGNAL = sig;
  state.overview.WANIP =
    state.allStatus.internetState === 'connected' ? '100.84.192.47' : '0.0.0.0';
}

export function applyCarrierPreset(presetId: string): VirtualRouterState {
  const state = loadSimulatorState();
  const preset = CARRIER_PRESETS.find((p) => p.id === presetId);
  if (!preset) return state;
  state.overview.IMSI = preset.imsi;
  state.overview.ICCID = preset.iccid;
  state.allStatus.imsi = preset.imsi;
  state.allStatus.carrier = preset.carrier;
  state.allStatus.signalStrength = preset.signalBase;
  state.signalOverride = null;
  state.simMissingSimulated = false;
  state.apnInfo = {
    apnlist: preset.apnList.map((a) => ({ ...a })),
    apncurrent: preset.apncurrent,
  };
  saveSimulatorState(state);
  return state;
}

export function updateSimulatorControls(
  patch: Partial<
    Pick<
      VirtualRouterState,
      | 'signalDriftEnabled'
      | 'signalOverride'
      | 'batteryOverride'
      | 'tempOverride'
      | 'internetDropSimulated'
      | 'simMissingSimulated'
    >
  >
): VirtualRouterState {
  const state = loadSimulatorState();
  Object.assign(state, patch);
  refreshLiveTelemetry(state);
  saveSimulatorState(state);
  return state;
}

export function addSimulatedDevice(): VirtualRouterState {
  const state = loadSimulatorState();
  const suffix = Math.floor(10 + Math.random() * 89).toString(16).toUpperCase();
  const oct = 120 + state.devices.length;
  state.devices.push({
    devip: `192.168.100.${oct}`,
    devname: `Guest-Device-${oct}`,
    devtype: 1,
    devmac: `B2:4E:9F:11:A4:${suffix}`,
    devtypestr: 'WIFI',
  });
  refreshLiveTelemetry(state);
  saveSimulatorState(state);
  return state;
}

/** Handles one `himiapi/json` command against the virtual M6 router. */
export async function handleSimulatedCommand(
  body: Record<string, unknown>,
  sessionId: string
): Promise<{ reply: string; [key: string]: unknown }> {
  // Realistic micro-latency matching a pocket router LAN response
  await new Promise((r) => setTimeout(r, 45 + Math.floor(Math.random() * 45)));

  const state = loadSimulatorState();
  refreshLiveTelemetry(state);
  const cmdid = String(body.cmdid ?? '');

  if (cmdid === 'login') {
    if (body.username === state.adminUser && body.password === state.adminPassword) {
      const token = `m6sess_${Date.now().toString(36)}`;
      state.session = token;
      saveSimulatorState(state);
      return { reply: 'ok', session: token };
    }
    return { reply: 'error' };
  }

  if (cmdid === 'logout') {
    state.session = '';
    saveSimulatorState(state);
    return { reply: 'ok' };
  }

  if (!sessionId || (state.session && sessionId !== state.session)) {
    return { reply: 'SessionOut' };
  }

  switch (cmdid) {
    case 'getconfig':
      return { reply: 'ok', ...state.config };
    case 'getoverview':
      return {
        reply: 'ok',
        params: {
          ...state.overview,
          SIGNAL: liveSignal(state),
        },
      };
    case 'getsysinfo':
      return { reply: 'ok', params: { ...state.sysInfo } };
    case 'getallstatus':
      return {
        reply: 'ok',
        params: {
          ...state.allStatus,
          signalStrength: liveSignal(state),
        },
      };
    case 'getconnectedsta':
      return { reply: 'ok', params: state.devices.map((d) => ({ ...d })) };
    case 'getproduceinfo':
      return { reply: 'ok', params: { ...state.produceInfo } };
    case 'getwifiinfo':
      return { reply: 'ok', params: { ...state.wifi } };
    case 'setwifiinfo': {
      const p = body.params as WifiInfo | undefined;
      if (!p || !p.wifissid) return { reply: 'error' };
      state.wifi = { ...p };
      state.overview.SSID = p.wifissid;
      state.allStatus.wifiapstatus = p.wifistate === 'open' ? 'on' : 'off';
      saveSimulatorState(state);
      return { reply: 'ok' };
    }
    case 'openwifiap':
      state.wifi.wifistate = 'open';
      state.allStatus.wifiapstatus = 'on';
      saveSimulatorState(state);
      return { reply: 'ok' };
    case 'closewifiap':
      state.wifi.wifistate = 'close';
      state.allStatus.wifiapstatus = 'off';
      saveSimulatorState(state);
      return { reply: 'ok' };
    case 'getnetworkmode':
      return { reply: 'ok', params: { ...state.networkMode } };
    case 'setnetworkmode': {
      const p = body.params as NetworkMode | undefined;
      if (!p?.netmode) return { reply: 'error' };
      state.networkMode = { netmode: p.netmode };
      saveSimulatorState(state);
      return { reply: 'ok' };
    }
    case 'getsimset':
      return { reply: 'ok', params: { ...state.sim } };
    case 'setsimnum': {
      const slot = Number(body.params);
      if (slot !== 0 && slot !== 1) return { reply: 'error' };
      state.sim.simset = slot;
      state.sim.simcurrent = slot;
      const preset = CARRIER_PRESETS[slot === 0 ? 0 : 1];
      state.allStatus.carrier = preset.carrier;
      state.allStatus.imsi = preset.imsi;
      state.overview.IMSI = preset.imsi;
      state.overview.ICCID = preset.iccid;
      state.apnInfo = {
        apnlist: preset.apnList.map((a) => ({ ...a })),
        apncurrent: preset.apncurrent,
      };
      saveSimulatorState(state);
      return { reply: 'ok' };
    }
    case 'gethimiusbtether':
      return { reply: 'ok', params: { ...state.usbTether } };
    case 'sethimiusbtether':
      state.usbTether = { usbstatus: body.params === '1' ? '1' : '0' };
      saveSimulatorState(state);
      return { reply: 'ok' };
    case 'getapninfo':
      return {
        reply: 'ok',
        params: {
          apnlist: state.apnInfo.apnlist.map((a) => ({ ...a })),
          apncurrent: state.apnInfo.apncurrent,
        },
      };
    case 'setcurrentapn': {
      const target = body.params as Apn | undefined;
      if (!target) return { reply: 'error' };
      const idx = state.apnInfo.apnlist.findIndex(
        (a) => a.id === target.id && a.apn === target.apn
      );
      if (idx >= 0) {
        state.apnInfo.apncurrent = idx;
      } else {
        const byApn = state.apnInfo.apnlist.findIndex((a) => a.apn === target.apn);
        if (byApn < 0) return { reply: 'error' };
        state.apnInfo.apncurrent = byApn;
      }
      saveSimulatorState(state);
      return { reply: 'ok' };
    }
    case 'setnewapn': {
      const created = body.params as Apn | undefined;
      if (!created || !created.apnname || !created.apn) return { reply: 'error' };
      const nextId = String(state.apnInfo.apnlist.length + 1);
      state.apnInfo.apnlist.push({ ...created, id: nextId });
      saveSimulatorState(state);
      return { reply: 'ok' };
    }
    case 'getcondetect':
      return { reply: 'ok', params: { ...state.conDetect } };
    case 'setcondetect': {
      const p = body.params as ConDetect | undefined;
      if (!p) return { reply: 'error' };
      state.conDetect = { ...p };
      saveSimulatorState(state);
      return { reply: 'ok' };
    }
    case 'getdhcpinfo':
      return { reply: 'ok', params: { ...state.dhcp } };
    case 'setdhcpinfo': {
      const p = body.params as DhcpInfo | undefined;
      if (!p) return { reply: 'error' };
      state.dhcp = { ...p };
      saveSimulatorState(state);
      return { reply: 'ok' };
    }
    case 'changepwd': {
      const p = body.params as { oldPwd?: string; newPwd?: string } | undefined;
      if (!p || p.oldPwd !== state.adminPassword || !p.newPwd) return { reply: 'error' };
      state.adminPassword = p.newPwd;
      state.session = '';
      saveSimulatorState(state);
      return { reply: 'ok' };
    }
    case 'rebootcmd':
      if (body.params === 'freset') {
        resetSimulatorState();
        return { reply: 'ok' };
      }
      state.bootAt = Date.now();
      saveSimulatorState(state);
      return { reply: 'ok' };
    default:
      return { reply: 'error' };
  }
}
