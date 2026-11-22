// SIMID 1.1 message map and validators. Checked against
// https://interactiveadvertisingbureau.github.io/SIMID/ (living standard, 2022-02-25).

export const PREFIX = 'SIMID:';
/** 1100 "Unspecified error" (creative range). */
export const CREATIVE_ERROR = 1100;
/** 1110 "The player is not following the spec in the way it sends messages." */
export const PLAYER_MISBEHAVED = 1110;
/** 1200 "Unspecified error" (player range). */
export const PLAYER_ERROR = 1200;

export type Envelope = {
  sessionId: string;
  messageId: number;
  timestamp: number;
  type: string;
  args: Record<string, unknown>;
};

export type Dimensions = { x: number; y: number; width: number; height: number };

export type NavigationSupport = 'playerHandles' | 'adHandles' | 'notSupported';

export type EnvironmentData = {
  videoDimensions: Dimensions;
  creativeDimensions: Dimensions;
  fullscreen: boolean;
  fullscreenAllowed: boolean;
  variableDurationAllowed: boolean;
  skippableState: 'playerHandles' | 'adHandles' | 'notSkippable';
  navigationSupport: NavigationSupport;
  version: string;
  muted: boolean;
  volume: number;
};

export type InitArgs = {
  environmentData: EnvironmentData;
  creativeData: { adParameters: string; clickThruUrl?: string };
};

export type MediaState = {
  currentSrc: string;
  currentTime: number;
  duration: number;
  muted: boolean;
  paused: boolean;
  volume: number;
  fullscreen: boolean;
};

/** Player messages the player expects an answer to. */
export type PlayerRequest =
  | 'Player:init' | 'Player:startCreative' | 'Player:adSkipped'
  | 'Player:adStopped' | 'Player:fatalError' | 'Player:resize';

export type PlayerNotification =
  | 'Player:log' | 'Player:appBackgrounded' | 'Player:appForegrounded'
  | 'Media:timeupdate' | 'Media:durationchange' | 'Media:ended' | 'Media:error'
  | 'Media:pause' | 'Media:play' | 'Media:playing' | 'Media:seeked'
  | 'Media:seeking' | 'Media:stalled' | 'Media:volumechange';

type Empty = Record<string, never>;
type ResizeArgs = { videoDimensions: Dimensions; creativeDimensions: Dimensions; fullscreen: boolean };

export type InboundPayload = {
  'Player:init': InitArgs;
  'Player:startCreative': Empty;
  'Player:adSkipped': Empty;
  'Player:adStopped': { code: number };
  'Player:fatalError': { errorCode: number; errorMessage: string };
  'Player:resize': ResizeArgs;
  'Player:log': { message: string };
  'Player:appBackgrounded': Empty;
  'Player:appForegrounded': Empty;
  'Media:timeupdate': { currentTime: number };
  'Media:durationchange': { duration: number };
  'Media:ended': Empty;
  'Media:error': { error: number; message: string };
  'Media:pause': Empty;
  'Media:play': Empty;
  'Media:playing': Empty;
  'Media:seeked': Empty;
  'Media:seeking': Empty;
  'Media:stalled': Empty;
  'Media:volumechange': { volume: number; muted: boolean };
};

export const PLAYER_REQUESTS: readonly PlayerRequest[] = [
  'Player:init', 'Player:startCreative', 'Player:adSkipped',
  'Player:adStopped', 'Player:fatalError', 'Player:resize',
];

export type CreativeRequestArgs = {
  'Creative:clickThru': { x: number; y: number; playerHandles: boolean; url?: string };
  'Creative:getMediaState': Empty;
  'Creative:requestChangeAdDuration': { duration: number };
  'Creative:requestChangeVolume': { volume: number; muted: boolean };
  'Creative:requestFullscreen': Empty;
  'Creative:requestExitFullscreen': Empty;
  'Creative:requestPause': Empty;
  'Creative:requestPlay': Empty;
  'Creative:requestSkip': Empty;
  'Creative:requestStop': Empty;
  'Creative:requestNavigation': { uri: string };
  // Spec IDL names it mediaDimensions; IMA's own sample sends videoDimensions, so the session sends
  // both. IMA also requires `fullscreen` (probe, IMA 3.799); omitted → the player's last-known state.
  'Creative:requestResize': { mediaDimensions: Dimensions; creativeDimensions: Dimensions; fullscreen?: boolean };
  'Creative:reportTracking': { trackingUrls: string[] };
  'Creative:fatalError': { errorCode: number; errorMessage: string };
};
export type CreativeRequest = keyof CreativeRequestArgs;

/** Creative messages the player does not answer (spec §4.1 table). */
export const NO_REPLY: readonly CreativeRequest[] = ['Creative:fatalError'];

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const num = (v: unknown, d: number) => (isNum(v) ? v : d);
const bool = (v: unknown, d = false) => (typeof v === 'boolean' ? v : d);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], d: T): T =>
  allowed.includes(v as T) ? (v as T) : d;

export function parseEnvelope(data: unknown): Envelope | undefined {
  let v = data;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return undefined; }
  }
  if (!isObj(v)) return undefined;
  if (typeof v.sessionId !== 'string' || !isNum(v.messageId) || typeof v.type !== 'string') return undefined;
  return {
    sessionId: v.sessionId,
    messageId: v.messageId,
    timestamp: num(v.timestamp, 0),
    type: v.type,
    args: isObj(v.args) ? v.args : {},
  };
}

export function isDimensions(v: unknown): v is Dimensions {
  return isObj(v) && isNum(v.x) && isNum(v.y) && isNum(v.width) && isNum(v.height);
}
const dims = (v: unknown): Dimensions => (isDimensions(v) ? { x: v.x, y: v.y, width: v.width, height: v.height } : { x: 0, y: 0, width: 0, height: 0 });

export function isHttpUrl(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  try {
    const p = new URL(s).protocol;
    return p === 'http:' || p === 'https:';
  } catch {
    return false;
  }
}

export function normalizeInit(args: unknown): InitArgs {
  const a = isObj(args) ? args : {};
  const e = isObj(a.environmentData) ? a.environmentData : {};
  const c = isObj(a.creativeData) ? a.creativeData : {};
  const ap = c.adParameters;
  const creativeData: InitArgs['creativeData'] = {
    adParameters: typeof ap === 'string' ? ap : ap == null ? '' : JSON.stringify(ap),
  };
  if (isHttpUrl(c.clickThruUrl)) creativeData.clickThruUrl = c.clickThruUrl;
  return {
    environmentData: {
      videoDimensions: dims(e.videoDimensions),
      creativeDimensions: dims(e.creativeDimensions),
      fullscreen: bool(e.fullscreen),
      fullscreenAllowed: bool(e.fullscreenAllowed),
      variableDurationAllowed: bool(e.variableDurationAllowed),
      skippableState: oneOf(e.skippableState, ['playerHandles', 'adHandles', 'notSkippable'], 'notSkippable'),
      navigationSupport: oneOf(e.navigationSupport, ['playerHandles', 'adHandles', 'notSupported'], 'notSupported'),
      version: str(e.version),
      muted: bool(e.muted),
      volume: num(e.volume, 1),
    },
    creativeData,
  };
}

export function isMediaState(v: unknown): v is MediaState {
  return isObj(v) && typeof v.currentSrc === 'string' && isNum(v.currentTime) && isNum(v.duration)
    && typeof v.muted === 'boolean' && typeof v.paused === 'boolean' && isNum(v.volume)
    && typeof v.fullscreen === 'boolean';
}

type Validators = { [K in keyof InboundPayload]: (args: Record<string, unknown>) => InboundPayload[K] | undefined };
const empty = (): Empty => ({});

export const inbound: Validators = {
  'Player:init': normalizeInit,
  'Player:startCreative': empty,
  'Player:adSkipped': empty,
  'Player:adStopped': a => ({ code: num(a.code, 0) }),
  'Player:fatalError': a => ({ errorCode: num(a.errorCode, PLAYER_ERROR), errorMessage: str(a.errorMessage) }),
  // Spec IDL says videoDimensions, its prose says mediaDimensions: accept either.
  'Player:resize': a => {
    const video = a.videoDimensions ?? a.mediaDimensions;
    if (!isDimensions(video) || !isDimensions(a.creativeDimensions)) return undefined;
    return { videoDimensions: dims(video), creativeDimensions: dims(a.creativeDimensions), fullscreen: bool(a.fullscreen) };
  },
  'Player:log': a => ({ message: str(a.message) }),
  'Player:appBackgrounded': empty,
  'Player:appForegrounded': empty,
  'Media:timeupdate': a => (isNum(a.currentTime) ? { currentTime: a.currentTime } : undefined),
  'Media:durationchange': a => (isNum(a.duration) ? { duration: a.duration } : undefined),
  'Media:ended': empty,
  'Media:error': a => ({ error: num(a.error, 0), message: str(a.message) }),
  'Media:pause': empty,
  'Media:play': empty,
  'Media:playing': empty,
  'Media:seeked': empty,
  'Media:seeking': empty,
  'Media:stalled': empty,
  'Media:volumechange': a => (isNum(a.volume) && typeof a.muted === 'boolean' ? { volume: a.volume, muted: a.muted } : undefined),
};
