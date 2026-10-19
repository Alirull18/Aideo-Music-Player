import { applySourcePreference, createQueueOccurrenceId, isLocalUnifiedTrack, streamCacheKey } from '../utils/unifiedSources';
import { cancelSourcePlayback, manageSourceQueue, playbackRequest } from './sourcePlayback';
import { StateCreator } from 'zustand';
import { PlayerState, DSPState, Track, StreamingQuality, extractDominantColor, EQBand } from './types';
import { invoke } from '@tauri-apps/api/core';
import { emit } from '@tauri-apps/api/event';
import { getStreamName, baseName, pathsEqual, parseStreamMetadata, rememberResolvedPath, resolvedPathMap, onlineTrackCache, trackIdToStreamUrl, cleanSearchQuery, setOnlineTrackCache, isGenericStreamTitle, isGenericStreamArtist, sortLyricLines, isStreamTrack } from '../utils';
import { safeGetStorage, safeSetStorage } from '../utils/storage';
import { toast } from '../utils/toast';
import { readDeviceProfile, saveDeviceProfile, validateDeviceDsp, isAmbiguousDevice, type AutoEqIdentity } from '../utils/deviceProfiles';
import { AUTO_EQ_PRESET_CATALOG, type AutoEqPreset } from '../utils/autoEqCatalog';
import { notifyTidalAuthFailure } from './tidalSlice';
import { notifyQobuzAuthFailure } from './qobuzSlice';
import { sampleListening, resetListeningBaseline, markListeningEnd } from '../utils/recommendations';

let isPolling = false;
let dspThrottleTimeout: any = null;
let lastDspInvokeTime = 0;
let pendingDspState: any = null;
let activeDspInvoke: Promise<unknown> = Promise.resolve();
let activeModeInvoke: Promise<unknown> = Promise.resolve();
let chromecastTickCount = 0;
let queueOperationPromise = Promise.resolve();
let audioModesRestored = false;
let radioAttemptSequence = 0;
let deviceSwitchSequence = 0;
let deviceSwitchPromise = Promise.resolve();
let rawActiveAutoEqBands: EQBand[] | null = null;
let rawActiveAutoEqPreamp: number | null = null;

function recordConfirmedListening(state: PlayerState, position: number, playing: boolean, set: (state: Partial<PlayerState>) => void): void {
  const track = sampleListening(state.currentHistoryId, position, playing);
  if (!track) return;
  const counts = { ...state.playCounts, [track.path]: (state.playCounts[track.path] || 0) + 1 };
  if (track.source_context && track.source_context.recording_id !== track.path) counts[track.source_context.recording_id] = counts[track.path];
  set({ playCounts: counts });
  safeSetStorage('aideo_play_counts', JSON.stringify(counts));
  window.dispatchEvent(new Event('playback-history-updated'));
}

const EXCLUSIVE_MODE_STORAGE_KEY = 'aideo_exclusive_mode';
const BIT_PERFECT_MODE_STORAGE_KEY = 'aideo_bit_perfect_mode';

export const chainQueueOperation = (op: () => Promise<any>): Promise<any> => {
  queueOperationPromise = queueOperationPromise.then(() => op().catch((err) => {
    console.error('Queue operation error:', err);
  }));
  return queueOperationPromise;
};

export function getContiguousLocalPrefix(queue: Track[]): string[] {
  const localPaths: string[] = [];
  for (const track of queue) {
    if (track && !isStreamTrack(track.path, track.format) && !track.source_context) {
      localPaths.push(track.path);
    } else {
      break;
    }
  }
  return localPaths;
}

const THROTTLE_MS = 50; // 20Hz update rate — imperceptibly fast for DSP but prevents IPC flooding on slower machines

const performDspInvoke = async (dsp: any) => {
  try {
    activeDspInvoke = invoke('set_dsp_state', { dsp });
    await activeDspInvoke;
    lastDspInvokeTime = Date.now();
  } catch (e) {
    console.error('set_dsp_state error:', e);
  }
};

const initialBitPerfectMode = safeGetStorage(BIT_PERFECT_MODE_STORAGE_KEY) === 'true';
const initialExclusiveMode = initialBitPerfectMode || safeGetStorage(EXCLUSIVE_MODE_STORAGE_KEY) === 'true';
const initialAutoEqStrength = Number(safeGetStorage('aideo_autoeq_strength') || 100);

export const createPlaybackSlice: StateCreator<PlayerState, [], [], any> = (set, get) => ({
  reportPlaybackFailure: (error: string, track = get().currentTrack, position = get().playback.position_secs) => {
    if (!track) return;
    const action = /unauthorized|authentication|login|token|revoked|401|403/i.test(error) ? 'reconnect'
      : /device|wasapi|asio|output|exclusive/i.test(error) ? 'output'
      : /not found|no such file|missing file|cannot find/i.test(error) ? 'library' : 'retry';
    set(s => ({ playbackError: error, playbackRecovery: { track, position, error, action, pending: false },
      playback: { ...s.playback, status: 'Stopped', is_buffering: false } }));
  },
  dismissPlaybackRecovery: () => set({ playbackRecovery: null, playbackError: null }),
  retryPlaybackRecovery: async () => {
    const recovery = get().playbackRecovery;
    if (!recovery || recovery.pending) return;
    const pending = { ...recovery, pending: true };
    set({ playbackRecovery: pending, playbackError: null });
    try {
      await get().playTrack(recovery.track, true, false, undefined, recovery.position, true);
      if (get().playbackRecovery !== pending) return;
      if (get().playback.status === 'Playing') set({ playbackRecovery: null, playbackError: null });
      else set({ playbackRecovery: { ...pending, pending: false } });
    } catch (error) {
      if (get().playbackRecovery !== pending || get().currentTrack?.path !== recovery.track.path) return;
      get().reportPlaybackFailure(String(error), recovery.track, recovery.position);
    }
  },
  sourceQueueManaged: false,
  preferredSource: (() => {
    const saved = safeGetStorage('aideo_preferred_source');
    return saved && ['local', 'youtube', 'tidal', 'qobuz'].includes(saved) ? saved : 'auto';
  })(),
  setPreferredSource: (source: PlayerState['preferredSource']) => {
    if (!['auto', 'local', 'youtube', 'tidal', 'qobuz'].includes(source)) return;
    localStorage.setItem('aideo_preferred_source', source);
    set({ preferredSource: source });
  },
  streamingQuality: (() => {
    const saved = safeGetStorage('aideo_streaming_quality');
    return saved === 'standard_lossless' || saved === 'data_saver' ? saved : 'best_available';
  })(),
  setStreamingQuality: (quality: StreamingQuality) => {
    if (!['best_available', 'standard_lossless', 'data_saver'].includes(quality)) return;
    localStorage.setItem('aideo_streaming_quality', quality);
    set({ streamingQuality: quality });
  },
  networkTelemetry: null,
  playback: {
    status: 'Stopped',
    current_track: (() => {
      try {
        const tr = JSON.parse(localStorage.getItem('aideo_current_track') || 'null');
        return tr ? tr.path : null;
      } catch {
        return null;
      }
    })(),
    position_secs: 0,
    volume: (() => {
      try {
        const saved = safeGetStorage('aideo_volume');
        if (saved !== null) {
          const parsed = parseFloat(saved);
          if (!isNaN(parsed)) return Math.max(0, Math.min(1, parsed));
        }
      } catch {}
      return 1.0;
    })(),
    exclusive: initialExclusiveMode,
    bit_perfect: initialBitPerfectMode,
    dev_rate: 0,
    driver_type: 'WASAPI',
    effective_audio_path: null,
    is_buffering: false,
  },
  isMuted: false,
  mutedPrevVolume: (() => {
    try {
      const saved = safeGetStorage('aideo_volume');
      if (saved !== null) {
        const parsed = parseFloat(saved);
        if (!isNaN(parsed) && parsed > 0) return Math.min(1, parsed);
      }
    } catch {}
    return 1.0;
  })(),
  dsp: {
    enabled: localStorage.getItem('aideo_dsp_enabled') === 'true',
    low_spec_mode: localStorage.getItem('aideo_low_spec') === 'true',
    audio_profile: (localStorage.getItem('aideo_audio_profile') as any) || 'normal',
    resampler_interpolation: (localStorage.getItem('aideo_resampler_interpolation') as any) || 'linear',
    resampler_sinc_len: Number(localStorage.getItem('aideo_resampler_sinc_len') || 128) as any,
    resampler_oversampling: Number(localStorage.getItem('aideo_resampler_oversampling') || 256) as any,
    ffmpeg_transcode_quality: (localStorage.getItem('aideo_ffmpeg_transcode_quality') as any) || 'native',
    width: 1.0,
    upsample_rate: 0,
    dither: false,
    exclusive_mode_timing: (localStorage.getItem('aideo_exclusive_timing') as any) || 'event',
    preamp_gain: Number(localStorage.getItem('aideo_preamp_gain') || 0.0),
    limiter_threshold: Number(localStorage.getItem('aideo_limiter_threshold') || -0.1),
    resampler_phase_mode: (localStorage.getItem('aideo_resampler_phase_mode') as any) || 'linear',
    eq_enabled: localStorage.getItem('aideo_eq_enabled') === 'true',
    eq_parametric: localStorage.getItem('aideo_eq_parametric') !== null ? localStorage.getItem('aideo_eq_parametric') === 'true' : false,
    eq_graphic_gains: (() => {
      try {
        const saved = JSON.parse(localStorage.getItem('aideo_eq_gains') || 'null');
        if (Array.isArray(saved) && saved.length === 10 && saved.every((g: any) => typeof g === 'number')) return saved;
      } catch {}
      return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    })(),
    eq_parametric_bands: (() => {
      try {
        const saved = JSON.parse(localStorage.getItem('aideo_eq_bands') || 'null');
        if (Array.isArray(saved) && saved.length === 10) return saved;
      } catch {}
      return [
        { freq: 80, gain: 0, q: 0.7, band_type: 'lowshelf' },
        { freq: 120, gain: 0, q: 1.0, band_type: 'peaking' },
        { freq: 240, gain: 0, q: 1.0, band_type: 'peaking' },
        { freq: 400, gain: 0, q: 1.0, band_type: 'peaking' },
        { freq: 750, gain: 0, q: 1.0, band_type: 'peaking' },
        { freq: 1500, gain: 0, q: 1.0, band_type: 'peaking' },
        { freq: 2200, gain: 0, q: 1.0, band_type: 'peaking' },
        { freq: 4000, gain: 0, q: 1.0, band_type: 'peaking' },
        { freq: 6000, gain: 0, q: 0.7, band_type: 'highshelf' },
        { freq: 10000, gain: 0, q: 0.7, band_type: 'peaking' }
      ];
    })(),
    crossfeed_enabled: localStorage.getItem('aideo_crossfeed_enabled') === 'true',
    crossfeed_level: Number(localStorage.getItem('aideo_crossfeed_level') || -6.0),
    crossfeed_corner: Number(localStorage.getItem('aideo_crossfeed_corner') || 700.0),
    crossfeed_mode: (localStorage.getItem('aideo_crossfeed_mode') as 'bs2b' | 'meier' | 'custom') || 'bs2b',
    spatial_enabled: localStorage.getItem('aideo_spatial_enabled') === 'true',
    spatial_haas_delay: Number(localStorage.getItem('aideo_spatial_haas_delay') || 7.5),
    spatial_wet: Number(localStorage.getItem('aideo_spatial_wet') || 0.15),
    convolution_enabled: localStorage.getItem('aideo_convolution_enabled') === 'true',
    convolution_ir_path: localStorage.getItem('aideo_convolution_ir_path') || '',
    convolution_wet: Number(localStorage.getItem('aideo_convolution_wet') || 0.5),
    subsonic_enabled: localStorage.getItem('aideo_subsonic_enabled') === 'true',
    night_mode_enabled: localStorage.getItem('aideo_night_mode_enabled') === 'true',
    r128_enabled: localStorage.getItem('aideo_r128_enabled') === 'true',
    aideo_filter_enabled: localStorage.getItem('aideo_filter_enabled') === 'true',
    aideo_filter_room_size: Number(localStorage.getItem('aideo_filter_room_size') || 0.85),
    aideo_filter_bass_thump: Number(localStorage.getItem('aideo_filter_bass_thump') || 6.0),
    aideo_filter_dampening: Number(localStorage.getItem('aideo_filter_dampening') || 0.5),
    auto_headroom: localStorage.getItem('aideo_auto_headroom') === 'true',
    saturation_enabled: localStorage.getItem('aideo_saturation_enabled') === 'true',
    saturation_drive: Number(localStorage.getItem('aideo_saturation_drive') || 0.0),
    crossfade_transition_enabled: localStorage.getItem('aideo_crossfade_enabled') === 'true',
    crossfade_transition_duration: Number(localStorage.getItem('aideo_crossfade_duration') || 5.0),
    stream_engine: (localStorage.getItem('aideo_stream_engine_v2') || 'reqwest') as 'yt-dlp' | 'reqwest',
    lookahead_prebuffer_enabled: localStorage.getItem('aideo_lookahead_prebuffer') !== 'false',
    track_replaygain_gain: 0.0,
    playback_rate: 1.0
  },
  devices: [],
  currentDevice: null,
  audioDeviceSwitching: false,
  requestedAudioModes: { exclusive: initialExclusiveMode, bitPerfect: initialBitPerfectMode },
  exclusiveMode: initialExclusiveMode,
  bitPerfectMode: initialBitPerfectMode,
  autoEqStrength: Number.isFinite(initialAutoEqStrength) && initialAutoEqStrength >= 0 ? initialAutoEqStrength : 100,
  activeAutoEq: null,
  setActiveAutoEq: (identity: AutoEqIdentity | null) => {
    set({ activeAutoEq: identity });
    saveDeviceProfile(get());
  },
  setAutoEqStrength: (strength: number) => {
    const clamped = Math.max(0, Math.min(150, Math.round(strength)));
    set({ autoEqStrength: clamped });
    safeSetStorage('aideo_autoeq_strength', String(clamped));

    const active = get().activeAutoEq;
    if (!active) return;

    if (!rawActiveAutoEqBands) {
      const matched = AUTO_EQ_PRESET_CATALOG.find(p => p.url === active.url || p.name === active.name);
      if (matched) {
        rawActiveAutoEqBands = matched.bands;
        rawActiveAutoEqPreamp = matched.preamp;
      }
    }

    if (rawActiveAutoEqBands && rawActiveAutoEqPreamp !== null) {
      const factor = clamped / 100;
      const scaledPreamp = Number((rawActiveAutoEqPreamp * factor).toFixed(2));
      const currentBands = get().dsp.eq_parametric_bands || [];
      const newBands = currentBands.map((band, idx) => {
        const raw = rawActiveAutoEqBands?.[idx];
        if (raw) {
          return {
            ...band,
            freq: raw.freq,
            gain: Number((raw.gain * factor).toFixed(2)),
            q: raw.q,
            band_type: raw.band_type,
          };
        }
        return band;
      });

      const fullDsp = {
        ...get().dsp,
        preamp_gain: scaledPreamp,
        eq_parametric_bands: newBands,
      };

      set({ dsp: fullDsp });
      saveDeviceProfile(get());

      pendingDspState = fullDsp;
      const now = Date.now();
      const timeSinceLast = now - lastDspInvokeTime;
      if (timeSinceLast >= THROTTLE_MS) {
        if (dspThrottleTimeout) {
          clearTimeout(dspThrottleTimeout);
          dspThrottleTimeout = null;
        }
        performDspInvoke(fullDsp);
      } else {
        if (!dspThrottleTimeout) {
          dspThrottleTimeout = setTimeout(() => {
            dspThrottleTimeout = null;
            if (pendingDspState) {
              performDspInvoke(pendingDspState);
            }
          }, THROTTLE_MS - timeSinceLast);
        }
      }
    }
  },
  applyAutoEqPreset: async (preset: AutoEqPreset, strength?: number) => {
    const effStrength = typeof strength === 'number' ? strength : get().autoEqStrength;
    rawActiveAutoEqBands = preset.bands;
    rawActiveAutoEqPreamp = preset.preamp;

    const factor = effStrength / 100;
    const scaledPreamp = Number((preset.preamp * factor).toFixed(2));
    const currentBands = [...(get().dsp.eq_parametric_bands || [])];
    const newBands: EQBand[] = [];

    for (let i = 0; i < 10; i++) {
      if (preset.bands[i]) {
        newBands.push({
          freq: preset.bands[i].freq,
          gain: Number((preset.bands[i].gain * factor).toFixed(2)),
          q: preset.bands[i].q,
          band_type: preset.bands[i].band_type,
        });
      } else if (currentBands[i]) {
        newBands.push({ ...currentBands[i], gain: 0 });
      } else {
        newBands.push({ freq: 1000, gain: 0, q: 1.0, band_type: 'peaking' });
      }
    }

    await get().setDSP({
      enabled: true,
      eq_enabled: true,
      eq_parametric: true,
      eq_parametric_bands: newBands,
      preamp_gain: scaledPreamp,
    });

    get().setActiveAutoEq({
      name: preset.name,
      url: preset.url,
      fullSource: preset.fullSource,
    });

    toast.info(`Applied AutoEQ for ${preset.name} (${preset.brand}) at ${effStrength}% strength`, {
      title: 'AutoEQ Optimized',
    });
  },
  disableAutoEq: async () => {
    const currentBands = (get().dsp.eq_parametric_bands || []).map(b => ({ ...b, gain: 0 }));
    await get().setDSP({
      eq_parametric_bands: currentBands,
      preamp_gain: 0,
    });
    get().setActiveAutoEq(null);
    rawActiveAutoEqBands = null;
    rawActiveAutoEqPreamp = null;
    toast.info('AutoEQ Headphone Sound Optimization disabled', { title: 'AutoEQ' });
  },
  setAudioOutputPath: async (mode: 'shared' | 'exclusive' | 'bitperfect') => {
    if (get().audioDeviceSwitching) return;
    if (mode === 'bitperfect') {
      if (!get().playback.bit_perfect) {
        await get().toggleBitPerfect(true);
      }
    } else if (mode === 'exclusive') {
      if (get().playback.bit_perfect) {
        await get().toggleBitPerfect(false);
      }
      if (!get().playback.exclusive) {
        await get().toggleExclusive(true);
      }
    } else {
      if (get().playback.bit_perfect) {
        await get().toggleBitPerfect(false);
      }
      if (get().playback.exclusive) {
        await get().toggleExclusive(false);
      }
    }
    set(s => ({
      exclusiveMode: s.playback.exclusive,
      bitPerfectMode: s.playback.bit_perfect,
    }));
  },
  showQueue: false,
  showLyricsDrawer: false,
  queue: [],

  chromecast_devices: [],
  chromecast_active_device: null,
  chromecast_scanning: false,
  chromecast_connected: false,

  upnp_devices: [],
  upnp_active_device: null,
  upnp_scanning: false,
  upnp_connected: false,

  updateDiscordPresence: () => {
    const state = get();
    const { playback, discordEnabled } = state;
    if (!discordEnabled) {
      invoke('clear_discord_presence').catch(console.error);
      return;
    }
    if (!playback.current_track || playback.status === 'Stopped') {
      invoke('update_discord_presence', { details: "Idle", stateStr: "Browsing Library", isPlaying: false });
      return;
    }

    const currentPath = playback.current_track;

    // 1. Resolve track metadata with hierarchical priority:
    // a. currentTrack in store (active playing track, virtual track, cloud track)
    let track = state.currentTrack && (state.currentTrack.source_context || pathsEqual(state.currentTrack.path, currentPath)) ? state.currentTrack : null;

    // b. tracks in library
    if (!track) {
      track = state.tracks.find(t => pathsEqual(t.path, currentPath)) || null;
    }

    // c. queue
    if (!track) {
      track = state.queue.find(t => pathsEqual(t.path, currentPath)) || null;
    }

    // d. play history
    if (!track) {
      track = state.playHistory.slice().reverse().find(t => t && pathsEqual(t.path, currentPath) && t.title && t.title !== 'Web Audio Stream') || null;
    }

    // e. onlineTrackCache by direct key or resolved hash/path equality
    if (!track) {
      if (onlineTrackCache.has(currentPath)) {
        const cached = onlineTrackCache.get(currentPath);
        if (cached && cached.title && cached.title !== 'Web Audio Stream') {
          track = cached;
        }
      }
      if (!track) {
        for (const [key, cached] of onlineTrackCache.entries()) {
          if (pathsEqual(key, currentPath) && cached && cached.title && cached.title !== 'Web Audio Stream') {
            track = cached;
            break;
          }
        }
      }
    }

    let title = track?.title?.trim() || '';
    let artist = track?.artist?.trim() || '';

    const isOnline = currentPath.startsWith('http://') || currentPath.startsWith('https://');

    // Handle generic / missing track titles
    if (!title || title === 'Unknown Track' || title === 'Web Audio Stream' || title === 'Unknown Stream') {
      if (isOnline) {
        const meta = parseStreamMetadata(currentPath);
        if (meta.title && meta.title !== 'Web Audio Stream' && meta.title !== 'Unknown Stream') {
          title = meta.title;
          if (!artist || artist === 'Unknown Artist' || artist === '—' || artist === 'Web Stream') {
            artist = meta.artist;
          }
        } else {
          title = getStreamName(currentPath);
        }
      } else {
        const rawBase = baseName(currentPath);
        title = rawBase.replace(/\.(mp3|flac|m4a|wav|ogg|aac|wma|opus|alac|aiff|ape|dsf|dff)$/i, '');
      }
    }

    // Handle generic / missing artist
    if (!artist || artist === 'Unknown Artist' || artist === '—' || artist === 'Web Stream' || artist === 'YouTube Audio') {
      if (title && (title.includes(' - ') || title.includes(' — ') || title.includes(' : '))) {
        const cleaned = cleanSearchQuery(artist, title);
        if (cleaned.artist) {
          artist = cleaned.artist;
          if (cleaned.title) {
            title = cleaned.title;
          }
        }
      }
      if (!artist || artist === 'Unknown Artist' || artist === '—' || artist === 'Web Stream' || artist === 'YouTube Audio') {
        artist = isOnline ? 'Online Stream' : 'Unknown Artist';
      }
    }

    const details = title || 'Unknown Track';
    const stateStr = `by ${artist || 'Unknown Artist'}`;

    invoke('update_discord_presence', {
      details,
      stateStr,
      isPlaying: playback.status === 'Playing'
    });
  },

  pauseTrack: async () => {
    resetListeningBaseline();
    try {
      const currentStatus = get().playback.status;
      if (currentStatus === 'Paused' || currentStatus === 'Stopped') return;
      if (get().currentTrack?.source_context && get().playback.is_buffering) cancelSourcePlayback();

      // Persist resume position before pausing so the next launch can continue where left off
      const pos = get().playback.position_secs;
      const path = get().playback.current_track;
      if (path && pos > 30) {
        try { localStorage.setItem('aideo_resume_position', String(Math.floor(pos))); } catch {}
      }
      if (get().chromecast_connected) {
        await invoke('chromecast_control', { action: 'pause' });
      } else if (get().upnp_connected) {
        await invoke('upnp_control', { action: 'pause' });
      } else {
        await invoke('pause_track');
        await invoke('update_media_playback', { playing: false });
      }
      set(s => ({ playback: { ...s.playback, status: 'Paused' } }));
      get().updateDiscordPresence();
    } catch (e) { console.error(e); }
  },

  resumeTrack: async () => {
    resetListeningBaseline();
    try {
      const state = get();
      if (state.playback.status === 'Playing') return;
      if (state.currentTrack?.source_context && state.playback.is_buffering) {
        await get().playTrack(state.currentTrack, true, false, undefined, state.playback.position_secs);
        return;
      }
      if (state.playback.status === 'Stopped' && state.currentTrack?.source_context) {
        await get().playTrack(applySourcePreference(state.currentTrack), undefined, !state.albumSession);
        return;
      }
      if (state.playback.status === 'Stopped') {
        const targetPath = state.playback.current_track || state.playback.last_played_track || state.currentTrack?.path;
        if (targetPath) {
          let t = state.tracks.find(x => pathsEqual(x.path, targetPath));
          if (!t) {
            t = state.queue.find(x => pathsEqual(x.path, targetPath));
          }
          if (!t && state.currentTrack && (pathsEqual(state.currentTrack.path, targetPath) || !state.playback.current_track)) {
            t = state.currentTrack;
          }
          if (!t && state.currentTrack) {
            t = state.currentTrack;
          }

          if (t) {
            await get().playTrack(t, undefined, !get().albumSession);
            return;
          } else if (targetPath.startsWith('http')) {
            const cachedMeta = onlineTrackCache.get(targetPath) || (resolvedPathMap.has(targetPath) ? onlineTrackCache.get(resolvedPathMap.get(targetPath)!) : null);
            const meta = parseStreamMetadata(targetPath);
            await get().playStream(targetPath, {
              title: cachedMeta?.title || meta.title,
              artist: cachedMeta?.artist || meta.artist,
              duration: cachedMeta?.duration ?? meta.duration ?? undefined,
              cover_url: cachedMeta?.cover_url || meta.cover_url || null,
            });
            return;
          }
        }
        // Nothing to resume (e.g. playback died mid-stream): restart from the
        // queue so the play button is never a dead end while tracks are queued.
        if (state.queue.length > 0) {
          await get().playFromQueue(0);
          return;
        }
        // Truly nothing to resume locally — don't flip the UI to a fake "Playing".
        if (!state.chromecast_connected && !state.upnp_connected) {
          toast.warning('Queue is empty — Select tracks from your library or search to start playback.', {
            title: 'Playback',
            action: {
              label: 'Browse Library',
              onClick: () => {
                get().setView('library');
              },
            },
          });
          return;
        }
      }
      if (state.chromecast_connected) {
        await invoke('chromecast_control', { action: 'resume' });
      } else if (state.upnp_connected) {
        await invoke('upnp_control', { action: 'play' });
      } else {
        await invoke('resume_track');
        await invoke('update_media_playback', { playing: true });
      }
      set(s => ({ playback: { ...s.playback, status: 'Playing' } }));
      get().updateDiscordPresence();
    } catch (e) { console.error(e); }
  },

  stopTrack: async () => {
    markListeningEnd('stopped');
    cancelSourcePlayback();
    const request = playbackRequest();
    const stopTime = Date.now();
    const stoppedTrack = get().currentTrack;
    const isCurrentStop = () => request === playbackRequest() && get().currentTrack === stoppedTrack && !get().currentAttemptId && get().playback.last_stop_time === stopTime;
    set(s => ({
      currentAttemptId: undefined,
      playback: {
        ...s.playback,
        status: 'Stopped',
        is_buffering: false,
        attempt_id: undefined,
        effective_audio_path: null,
        last_stop_time: stopTime,
        backend_stop_detected_at: 0,
      }
    }));
    window.dispatchEvent(new CustomEvent('ui-stream-buffering', { detail: { active: false } }));
    try {
      await get().recordPlaybackTransition(null);
      if (!isCurrentStop()) return;
      const current = get().playback.current_track;
      if (get().chromecast_connected) {
        await invoke('chromecast_control', { action: 'stop' });
      } else if (get().upnp_connected) {
        await invoke('upnp_control', { action: 'stop' });
      } else {
        await invoke('stop_track');
      }

      if (!isCurrentStop()) return;
      localStorage.removeItem('aideo_current_track');
      localStorage.removeItem('aideo_resume_position');
      set({
        currentTrack: null,
        playback: {
          ...get().playback,
          status: 'Stopped',
          current_track: null,
          last_played_track: current || get().playback.last_played_track,
          last_stop_time: stopTime,
          position_secs: 0
        },
        coverArt: null,
        lyrics: [],
      });
      get().updateDiscordPresence();
    } catch (e) { console.error(e); }
  },

  setVolume: async (vol: number) => {
    if (!Number.isFinite(vol) || get().audioDeviceSwitching) return;
    const sequence = deviceSwitchSequence;
    const clampedVol = Math.max(0, Math.min(1, vol));
    if (get().chromecast_connected) {
      toast.warning('Cast receiver volume is unavailable in this app.', { title: 'Cast Volume', dedupKey: 'cast-volume-unavailable' });
      return;
    }
    if (!get().upnp_connected && get().playback.bit_perfect && clampedVol > 0 && clampedVol < 1) {
      toast.warning('Bit-Perfect Mode uses unity gain; only mute is available. Disable it to adjust volume.', {
        title: 'Bit-Perfect Mode', dedupKey: 'bit-perfect-vol-warn',
      });
      return;
    }
    try {
      if (get().upnp_connected) {
        await invoke('upnp_control', { action: 'volume', value: clampedVol * 100 });
      } else {
        await invoke('set_volume', { volume: clampedVol });
      }
      if (sequence !== deviceSwitchSequence) return;
      if (clampedVol > 0) safeSetStorage('aideo_volume', String(clampedVol));
      set(s => ({
        playback: { ...s.playback, volume: clampedVol },
        isMuted: clampedVol === 0 ? true : false,
        mutedPrevVolume: clampedVol > 0 ? clampedVol : s.mutedPrevVolume
      }));
      saveDeviceProfile(get());
    } catch (e) { console.error(e); }
  },

  toggleMute: async () => {
    const state = get();
    if (state.isMuted) {
      const restoreVol = state.playback.bit_perfect ? 1 : (state.mutedPrevVolume > 0 ? state.mutedPrevVolume : 0.5);
      await state.setVolume(restoreVol);
    } else {
      await state.setVolume(0);
    }
  },


  seek: async (secs: number) => {
    resetListeningBaseline();
    const now = Date.now();
    set(s => ({ playback: { ...s.playback, position_secs: secs, last_seek_time: now } }));
    try {
      if (get().chromecast_connected) {
        await invoke('chromecast_control', { action: 'seek', value: secs });
      } else if (get().upnp_connected) {
        await invoke('upnp_control', { action: 'seek', value: secs });
      } else {
        await invoke('seek_track', { secs });
      }
    } catch (e) { console.error(e); }
  },

  pollStatus: async () => {
    if (get().chromecast_connected) {
      chromecastTickCount++;
      const currentStatus = get().playback.status;

      // Eager local estimation for smooth progress bar updates
      if (currentStatus === 'Playing') {
        const currentTrack = get().currentTrack;
        const dur = currentTrack?.duration || 0;
        set(s => {
          let nextPos = s.playback.position_secs + 0.2;
          if (dur > 0 && nextPos >= dur) {
            nextPos = dur;
          }
          return {
            playback: {
              ...s.playback,
              position_secs: nextPos
            }
          };
        });
      }

      // Query actual Chromecast device status every 5 ticks (1 second) to correct drift
      if (chromecastTickCount >= 5) {
        chromecastTickCount = 0;
        if (isPolling) return;
        isPolling = true;
        const lastSeekTime = get().playback.last_seek_time || 0;
        const lastSkipTime = get().playback.last_skip_time || 0;
        const now = Date.now();
        const activeDevice = get().chromecast_active_device;

        // If we recently seeked or skipped (within the last 2 seconds), don't overwrite position with stale Chromecast status
        const isTransitioning = (now - lastSeekTime < 2000) || (now - lastSkipTime < 2500);

        try {
          const status: any = await invoke('chromecast_get_status');
          if (status && get().chromecast_connected && get().chromecast_active_device === activeDevice) {
            recordConfirmedListening(get(), status.position_secs, status.status === 'Playing' && !isTransitioning, set);
            set(s => {
              const nextStatus = status.status;
              const nextPos = isTransitioning ? s.playback.position_secs : status.position_secs;

              // If the song finished naturally, transition to next track
              if (nextStatus === 'Stopped' && status.idle_reason === 'Finished' && s.playback.status === 'Playing' && !isTransitioning) {
                markListeningEnd('completed');
                setTimeout(() => {
                  get().playNext();
                }, 100);
              }

              const nextVol = typeof status.volume === 'number' && !isNaN(status.volume)
                ? Math.max(0, Math.min(1, status.volume))
                : s.playback.volume;

              return {
                playback: {
                  ...s.playback,
                  status: nextStatus,
                  position_secs: nextPos,
                  volume: nextVol,
                }
              };
            });
          }
        } catch (e) {
          console.error('Failed to get Chromecast status:', e);
        } finally {
          isPolling = false;
        }
      }
      return;
    }
    if (get().upnp_connected) {
      if (isPolling) return;
      isPolling = true;
      try {
        const status = await invoke<{ active_device_id: string | null; is_playing: boolean; position_secs: number }>('upnp_get_status');
        if (get().upnp_connected && status.active_device_id === get().upnp_active_device) {
          recordConfirmedListening(get(), status.position_secs, status.is_playing, set);
          if (!status.is_playing && Date.now() - (get().playback.last_skip_time || 0) < 2500) return;
          if (get().playback.status === 'Stopped' && Date.now() - (get().playback.last_stop_time || 0) < 3000) return;
          set(s => ({ playback: {
            ...s.playback,
            status: status.is_playing ? 'Playing' : s.playback.status === 'Playing' ? 'Paused' : s.playback.status,
            position_secs: status.position_secs,
          } }));
        }
      } catch (e) {
        console.error('Failed to get UPnP status:', e);
      } finally {
        isPolling = false;
      }
      return;
    }
    if (isPolling) return;
    isPolling = true;
    try {
      const state = get();
      const currentStatus = state.playback.status;
      if (currentStatus === 'Stopped' || currentStatus === 'Paused') {
        const lastPollTime = state.playback.last_poll_time || 0;
        const now = Date.now();
        if (now - lastPollTime < 2000) {
          return;
        }
        set(s => ({ playback: { ...s.playback, last_poll_time: now } }));
      }

      const status: any = await invoke('get_playback_status');
      if (get().chromecast_connected || get().upnp_connected
        || get().playback.current_track !== state.playback.current_track
        || get().playback.attempt_id !== state.playback.attempt_id) return;
      if (!status) return;
      const lastStopTime = get().playback.last_stop_time;
      if (lastStopTime && Date.now() - lastStopTime < 3000
        && get().playback.status === 'Stopped' && status.status === 'Playing') return;
      if (get().currentTrack?.source_context && ((get().playback.is_buffering && status.status === 'Stopped') || get().playbackError)) return;
      if (get().currentAttemptId && get().playback.is_buffering) return;

      const prevTrack = get().playback.current_track;
      const newTrack = status.current_track;
      if (prevTrack && newTrack && pathsEqual(prevTrack, newTrack)) recordConfirmedListening(get(), status.position_secs, status.status === 'Playing' && !status.is_buffering, set);

      // Anti-Race Condition: If frontend eagerly set a track but backend is still booting it up,
      // the backend will temporarily return null/Stopped. Ignore it to prevent wiping the UI.
      if (prevTrack && !newTrack && status.status === 'Stopped') {
        // Idle/restored state guard: If frontend was not actively Playing (e.g. restored track on startup,
        // paused, or already stopped), there is no active playback to recover.
        // Never initiate recovery or playNext() from an idle, stopped, or paused state.
        if (currentStatus !== 'Playing') {
          if (get().playback.backend_stop_detected_at) {
            set(s => ({ playback: { ...s.playback, backend_stop_detected_at: 0 } }));
          }
          return;
        }

        // Retain transition grace protection for recent skips or active buffering
        const sinceSkip = Date.now() - (get().playback.last_skip_time || 0);
        if (sinceSkip < 2000) {
          return;
        }

        // Manual stop intent always takes precedence over automatic recovery
        const sinceStop = Date.now() - (get().playback.last_stop_time || 0);
        if (sinceStop < 3000) {
          return;
        }

        if (get().playback.is_buffering) {
          return;
        }

        // Grace period before reacting to backend Stopped+null
        const detectedAt = get().playback.backend_stop_detected_at || 0;
        if (!detectedAt) {
          set(s => ({ playback: { ...s.playback, backend_stop_detected_at: Date.now() } }));
          return;
        }
        if (Date.now() - detectedAt < 3000) {
          return;
        }

        // Re-read fresh state after grace period to ensure no user action (stop/pause/seek) occurred
        const freshState = get();
        if (freshState.playback.status !== 'Playing' || (Date.now() - (freshState.playback.last_stop_time || 0) < 3000)) {
          set(s => ({ playback: { ...s.playback, backend_stop_detected_at: 0 } }));
          return;
        }

        // If there are explicit tracks remaining in the queue, advance to next track
        if (freshState.queue.length > 0) {
          console.log('[playback] Stopped status recovery: advancing to next queued track...');
          set(s => ({ playback: { ...s.playback, backend_stop_detected_at: 0 } }));
          await get().playNext();
          return;
        }

        // Autoplay radio recovery:
        // Only permit automatic recommendations if prior playback position and known duration
        // support completion (i.e. played within last 4s or >=95% of track).
        const track = freshState.currentTrack;
        const duration = track?.duration;
        const pos = freshState.playback.position_secs || 0;
        const supportsNaturalEnd = typeof duration === 'number' && duration > 10 && (pos >= duration - 4 || pos >= duration * 0.95);

        if (supportsNaturalEnd && freshState.autoplayEnabled) {
          console.log('[playback] Stopped status recovery: prior position indicates natural completion, calling playNext()...');
          set(s => ({ playback: { ...s.playback, backend_stop_detected_at: 0 } }));
          await get().playNext();
          return;
        }

        // Unexpected mid-track stop or unknown duration: settle into Stopped state without looping/skipping
        console.warn('[playback] Stream stopped unexpectedly mid-track. Settling into Stopped state.');
        set(s => ({
          playback: {
            ...s.playback,
            status: 'Stopped',
            backend_stop_detected_at: 0,
            current_track: null,
          }
        }));
        return;
      } else if (get().playback.backend_stop_detected_at) {
        set(s => ({ playback: { ...s.playback, backend_stop_detected_at: 0 } }));
      }

      // Strict Anti-Bounce: The frontend is the source of truth for track selections.
      // If the backend reports a different track, it means the Rust audio pipeline
      // is still processing previous skip commands and lagging behind the UI.
      if (prevTrack && newTrack && !pathsEqual(newTrack, prevTrack)) {
        if (get().sourceQueueManaged) return;
        const timeSinceSkip = Date.now() - (get().playback.last_skip_time || 0);
        if (timeSinceSkip < 800) {
          return;
        }
        // If it's been more than 800ms since the last skip, this must be a natural track transition (e.g. backend reached EOF and played next in queue)
        await get().handleTrackTransition(newTrack);
        return;
      }

      // Initial startup sync or backend-driven recovery.
      // Guard: 'stop_track' is async on the Rust side — right after clicking Stop, the
      // backend still reports the old track here. Transitioning on it would resurrect
      // the stopped track and re-trigger the autoplay queue rebuild (queue duplicates).
      const sinceStop = Date.now() - (get().playback.last_stop_time || 0);
      if (!prevTrack && newTrack && status.status === 'Playing' && sinceStop > 3000) {
        await get().handleTrackTransition(newTrack);
        return;
      }

      const currentPlayback = get().playback;
      const sinceSeek = Date.now() - (currentPlayback.last_seek_time || 0);
      const sinceSkip = Date.now() - (currentPlayback.last_skip_time || 0);
      const rawBackendPos = status.position_secs;

      if (currentPlayback.is_buffering && rawBackendPos > 0) {
        status.is_buffering = false;
      }
      if (currentPlayback.is_buffering && (rawBackendPos === 0 || rawBackendPos === undefined)) {
        status.position_secs = currentPlayback.position_secs || 0;
      } else if (sinceSeek < 1500 || sinceSkip < 1500) {
        status.position_secs = currentPlayback.position_secs;
      } else if (
        status.status === 'Playing' &&
        currentPlayback.status === 'Playing' &&
        typeof currentPlayback.position_secs === 'number' &&
        typeof status.position_secs === 'number'
      ) {
        // Monotonic reconciliation:
        // When playing, the displayed position must not snap backward due to ring buffer
        // latency, decode batching, or clock drift (up to 5.0 seconds).
        // If diff exceeds 5.0 seconds, this is a genuine large external seek/jump and is accepted.
        const diff = currentPlayback.position_secs - status.position_secs;
        if (diff > 0 && diff <= 5.0) {
          status.position_secs = currentPlayback.position_secs;
        }
      }

      status.backend_position_secs = rawBackendPos;

      const statusChanged = currentPlayback.status !== status.status;
      const audioPathChanged = JSON.stringify(currentPlayback.effective_audio_path)
        !== JSON.stringify(status.effective_audio_path ?? null);
      if (
        statusChanged ||
        audioPathChanged ||
        Math.abs((currentPlayback.position_secs || 0) - (status.position_secs || 0)) >= 0.1 ||
        currentPlayback.volume !== status.volume
      ) {
        set(s => ({ playback: { ...s.playback, ...status } }));
        if (statusChanged) {
          get().updateDiscordPresence();
        }
      }

      // Periodically sync media progress with OS Media Control Center (once every 1 second, or 5 ticks of 200ms)
      if (status.status === 'Playing') {
        const tickCount = (get() as any).mediaControlTickCount || 0;
        const nextTickCount = (tickCount + 1) % 5;
        (get() as any).mediaControlTickCount = nextTickCount;
        if (nextTickCount === 0) {
          invoke('update_media_playback', { playing: true }).catch(() => {});
        }
      }

      if (status.network_telemetry && status.current_track && (status.current_track.startsWith('http://') || status.current_track.startsWith('https://'))) {
        set({ networkTelemetry: status.network_telemetry });
      } else if (get().networkTelemetry !== null) {
        set({ networkTelemetry: null });
      }

      if (get().desktopLyricsOpen) {
        emit('desktop-lyrics-sync', {
          currentTrack: get().currentTrack,
          playback: get().playback,
          lyrics: get().lyrics,
          lyricOffset: get().lyricOffset,
          showRomaji: get().showRomaji,
          showTranslation: get().showTranslation,
          accentColor: get().accentColor,
          desktopLyricsLocked: get().desktopLyricsLocked,
          lyricsDisplayMode: get().lyricsDisplayMode,
        }).catch(() => {});
      }

      if (!status.current_track && get().coverArt) {
        set({ coverArt: null, accentColor: '#8b5cf6', lyrics: [], lyricStatus: 'idle' });
      }

      // Auto Scrobble Logic
      const { current_track, position_secs } = status;
      const {
        scrobbleEnabled, lastfmSessionKey,
        listenbrainzEnabled, listenbrainzToken,
        scrobbledCurrent, tracks, queue, currentTrack, scrobbleThreshold
      } = get();

      const canLfm = scrobbleEnabled && lastfmSessionKey;
      const canLb = listenbrainzEnabled && listenbrainzToken;

      if ((canLfm || canLb) && !scrobbledCurrent && current_track && status.status === 'Playing') {
        let tr = (currentTrack && (currentTrack.source_context || pathsEqual(currentTrack.path, current_track))) ? currentTrack : null;
        if (!tr) {
          tr = tracks.find(t => pathsEqual(t.path, current_track)) || null;
        }
        if (!tr) {
          tr = queue.find(t => pathsEqual(t.path, current_track)) || null;
        }
        if (!tr) {
          if (onlineTrackCache.has(current_track)) {
            const cached = onlineTrackCache.get(current_track);
            if (cached && cached.title && cached.title !== 'Web Audio Stream') {
              tr = cached;
            }
          }
          if (!tr) {
            for (const [key, cached] of onlineTrackCache.entries()) {
              if (pathsEqual(key, current_track) && cached && cached.title && cached.title !== 'Web Audio Stream') {
                tr = cached;
                break;
              }
            }
          }
        }
        if (!tr && currentTrack && isStreamTrack(currentTrack.path, currentTrack.format) && isStreamTrack(current_track)) {
          tr = currentTrack;
        }

        if (tr && tr.artist && tr.title && !isGenericStreamTitle(tr.title) && !isGenericStreamArtist(tr.artist)) {
          const dur = tr.duration || 200;
          const thresholdSecs = (scrobbleThreshold / 100) * dur;
          if (position_secs > thresholdSecs || position_secs > 240) {
            set({ scrobbledCurrent: true });
            const ts = Math.floor(Date.now() / 1000) - Math.floor(position_secs);

            // 1. Last.fm Scrobble
            if (canLfm) {
              invoke('lastfm_scrobble', { artist: tr.artist, track: tr.title, timestamp: ts, sessionKey: lastfmSessionKey })
                .then(() => {
                  set({ lastScrobble: { artist: tr.artist ?? 'Unknown', track: tr.title ?? 'Unknown' } });
                  setTimeout(() => set({ lastScrobble: null }), 5000);
                })
                .catch((e: any) => {
                  const msg = String(e);
                  console.error('Last.fm Scrobble error:', msg);
                  set({ lastScrobble: { artist: '⚠️ Last.fm Failed', track: msg } });
                  setTimeout(() => set({ lastScrobble: null }), 8000);
                });
            }

            // 2. ListenBrainz Scrobble (Natively in Rust)
            if (canLb) {
              invoke('listenbrainz_scrobble', {
                artist: tr.artist,
                track: tr.title,
                timestamp: ts,
                token: listenbrainzToken
              })
              .then(() => {
                if (!canLfm) {
                  // Only show toast status if Last.fm isn't already doing it
                  set({ lastScrobble: { artist: `${tr.artist} (LB)`, track: tr.title ?? 'Unknown' } });
                  setTimeout(() => set({ lastScrobble: null }), 5000);
                }
              })
              .catch(e => {
                console.error('ListenBrainz scrobble error:', e);
              });
            }
          }
        }
      }
    } catch (e) {
      console.error('pollStatus error:', e);
      invoke('log_error', { msg: `pollStatus error: ${e}` }).catch(() => {});
    } finally {
      isPolling = false;
    }
  },

  setDSP: async (newDSP: Partial<DSPState>) => {
    if (get().audioDeviceSwitching || !validateDeviceDsp({ ...get().dsp, ...newDSP }, get().dsp)) return;
    // 🛡️ Bit-Perfect vs. DSP Coexistence: If the user interacts with any Aideo Lab DSP/equalizer controls
    // while Bit-Perfect is active, automatically turn Bit-Perfect OFF so their audio adjustments take effect immediately.
    const dspKeys = [
      'enabled', 'eq_enabled', 'eq_parametric', 'eq_graphic_gains',
      'eq_parametric_bands', 'crossfeed_enabled', 'crossfeed_level',
      'crossfeed_corner', 'crossfeed_mode', 'spatial_enabled', 'spatial_haas_delay',
      'spatial_wet', 'convolution_enabled', 'convolution_ir_path', 'convolution_wet',
      'subsonic_enabled', 'night_mode_enabled',
      'r128_enabled', 'width', 'upsample_rate', 'dither',
      'aideo_filter_enabled', 'aideo_filter_room_size', 'aideo_filter_bass_thump',
      'aideo_filter_dampening', 'preamp_gain', 'limiter_threshold', 'resampler_phase_mode',
      'auto_headroom', 'saturation_enabled', 'saturation_drive',
      'crossfade_transition_enabled', 'crossfade_transition_duration',
      'stream_engine', 'lookahead_prebuffer_enabled'
    ];
    const isActivatingDSP = dspKeys.some(key => {
      const val = (newDSP as any)[key];
      if (val === undefined) return false;
      if (typeof val === 'boolean') {
        return val === true;
      }
      if (key === 'upsample_rate') {
        return typeof val === 'number' && val > 0;
      }
      return true;
    });

    if (isActivatingDSP && get().playback.bit_perfect) {
      await get().toggleBitPerfect(false);
      if (get().playback.bit_perfect) return;
      newDSP.enabled = true;
    }

    let full = { ...get().dsp, ...newDSP } as DSPState;

    // Auto-raise the master DSP switch when the user activates or tweaks any Lab control,
    // so adjustments are audible without hunting for the A/B toggle first.
    // An explicit `enabled` in newDSP (A/B switch, bit-perfect, exclusive, factory reset) always wins.
    if (newDSP.enabled === undefined && isActivatingDSP && !full.enabled) {
      full.enabled = true;
    }

    // A. If the user changed the overall preset directly
    if (newDSP.audio_profile !== undefined && newDSP.audio_profile !== 'custom') {
      const preset = newDSP.audio_profile;
      if (preset === 'low') {
        full.resampler_interpolation = 'linear';
        full.resampler_sinc_len = 64;
        full.resampler_oversampling = 128;
        full.ffmpeg_transcode_quality = 'standard';
      } else if (preset === 'normal') {
        full.resampler_interpolation = 'cubic';
        full.resampler_sinc_len = 128;
        full.resampler_oversampling = 256;
        full.ffmpeg_transcode_quality = 'studio';
      } else if (preset === 'high') {
        full.resampler_interpolation = 'cubic';
        full.resampler_sinc_len = 256;
        full.resampler_oversampling = 512;
        full.ffmpeg_transcode_quality = 'hires';
      }
    }
    // B. If they changed an individual parameter, auto-detect the matching preset
    else if (
      newDSP.resampler_interpolation !== undefined ||
      newDSP.resampler_sinc_len !== undefined ||
      newDSP.resampler_oversampling !== undefined ||
      newDSP.ffmpeg_transcode_quality !== undefined
    ) {
      const interp = full.resampler_interpolation;
      const sinc = full.resampler_sinc_len;
      const over = full.resampler_oversampling;
      const ffmpeg = full.ffmpeg_transcode_quality;

      if (interp === 'linear' && sinc === 64 && over === 128 && ffmpeg === 'standard') {
        full.audio_profile = 'low';
      } else if (interp === 'cubic' && sinc === 128 && over === 256 && ffmpeg === 'studio') {
        full.audio_profile = 'normal';
      } else if (interp === 'cubic' && sinc === 256 && over === 512 && ffmpeg === 'hires') {
        full.audio_profile = 'high';
      } else {
        full.audio_profile = 'custom';
      }
    }

    // Save all to localStorage
    localStorage.setItem('aideo_dsp_enabled', String(full.enabled));
    localStorage.setItem('aideo_eq_enabled', String(full.eq_enabled));
    localStorage.setItem('aideo_eq_parametric', String(full.eq_parametric));
    localStorage.setItem('aideo_eq_gains', JSON.stringify(full.eq_graphic_gains));
    localStorage.setItem('aideo_eq_bands', JSON.stringify(full.eq_parametric_bands));
    localStorage.setItem('aideo_crossfeed_enabled', String(full.crossfeed_enabled));
    localStorage.setItem('aideo_crossfeed_level', String(full.crossfeed_level));
    localStorage.setItem('aideo_crossfeed_corner', String(full.crossfeed_corner));
    if (full.crossfeed_mode) localStorage.setItem('aideo_crossfeed_mode', full.crossfeed_mode);
    localStorage.setItem('aideo_spatial_enabled', String(full.spatial_enabled));
    localStorage.setItem('aideo_spatial_haas_delay', String(full.spatial_haas_delay));
    localStorage.setItem('aideo_spatial_wet', String(full.spatial_wet));
    localStorage.setItem('aideo_subsonic_enabled', String(full.subsonic_enabled));
    localStorage.setItem('aideo_night_mode_enabled', String(full.night_mode_enabled));
    localStorage.setItem('aideo_audio_profile', full.audio_profile);
    localStorage.setItem('aideo_resampler_interpolation', full.resampler_interpolation);
    localStorage.setItem('aideo_resampler_sinc_len', String(full.resampler_sinc_len));
    localStorage.setItem('aideo_resampler_oversampling', String(full.resampler_oversampling));
    localStorage.setItem('aideo_ffmpeg_transcode_quality', full.ffmpeg_transcode_quality);
    localStorage.setItem('aideo_exclusive_timing', full.exclusive_mode_timing);
    localStorage.setItem('aideo_filter_enabled', String(full.aideo_filter_enabled));
    localStorage.setItem('aideo_filter_room_size', String(full.aideo_filter_room_size));
    localStorage.setItem('aideo_filter_bass_thump', String(full.aideo_filter_bass_thump));
    localStorage.setItem('aideo_filter_dampening', String(full.aideo_filter_dampening));
    localStorage.setItem('aideo_preamp_gain', String(full.preamp_gain));
    localStorage.setItem('aideo_limiter_threshold', String(full.limiter_threshold));
    localStorage.setItem('aideo_resampler_phase_mode', full.resampler_phase_mode);
    localStorage.setItem('aideo_auto_headroom', String(full.auto_headroom));
    localStorage.setItem('aideo_saturation_enabled', String(full.saturation_enabled));
    localStorage.setItem('aideo_saturation_drive', String(full.saturation_drive));
    localStorage.setItem('aideo_crossfade_enabled', String(full.crossfade_transition_enabled));
    localStorage.setItem('aideo_crossfade_duration', String(full.crossfade_transition_duration));
    localStorage.setItem('aideo_r128_enabled', String(full.r128_enabled));
    localStorage.setItem('aideo_stream_engine', full.stream_engine);
    localStorage.setItem('aideo_stream_engine_v2', full.stream_engine);
    localStorage.setItem('aideo_lookahead_prebuffer', String(full.lookahead_prebuffer_enabled));

    // 1. Update React Zustand state instantly for fluid 60fps UI
    set({ dsp: full });
    saveDeviceProfile(get());

    // 2. Manage throttled IPC dispatching to prevent channel flooding
    pendingDspState = full;
    const now = Date.now();
    const timeSinceLast = now - lastDspInvokeTime;

    if (timeSinceLast >= THROTTLE_MS) {
      if (dspThrottleTimeout) {
        clearTimeout(dspThrottleTimeout);
        dspThrottleTimeout = null;
      }
      performDspInvoke(full);
    } else {
      if (!dspThrottleTimeout) {
        dspThrottleTimeout = setTimeout(() => {
          dspThrottleTimeout = null;
          if (pendingDspState) {
            performDspInvoke(pendingDspState);
          }
        }, THROTTLE_MS - timeSinceLast);
      }
    }
  },

  toggleDspAB: async () => {
    const current = get().dsp;
    const nextEnabled = !current.enabled;
    if (nextEnabled) {
      const hasAnyActive =
        current.eq_enabled ||
        current.spatial_enabled ||
        current.crossfeed_enabled ||
        current.aideo_filter_enabled ||
        current.saturation_enabled ||
        current.subsonic_enabled ||
        current.night_mode_enabled ||
        current.convolution_enabled ||
        (current.preamp_gain !== 0);

      const isEqFlat =
        current.eq_graphic_gains.every(g => g === 0) &&
        (!current.eq_parametric_bands || current.eq_parametric_bands.every(b => b.gain === 0));

      if (!hasAnyActive || isEqFlat) {
        const tunedGraphic = [3.5, 2.5, 1.5, 0.5, 0.0, 0.5, 1.0, 2.0, 3.0, 3.5];
        const tunedBands = current.eq_parametric_bands.map((band, idx) => {
          if (idx === 0) return { ...band, freq: 80, gain: 3.5, band_type: 'lowshelf' };
          if (idx === 1) return { ...band, freq: 120, gain: 2.5, band_type: 'peaking' };
          if (idx === 8) return { ...band, freq: 6000, gain: 2.5, band_type: 'highshelf' };
          if (idx === 9) return { ...band, freq: 10000, gain: 3.0, band_type: 'peaking' };
          return { ...band, gain: 0 };
        });
        await get().setDSP({
          enabled: true,
          eq_enabled: true,
          eq_graphic_gains: tunedGraphic,
          eq_parametric_bands: tunedBands,
          preamp_gain: -1.5
        });
      } else {
        await get().setDSP({ enabled: true });
      }
    } else {
      await get().setDSP({ enabled: false });
    }
    window.dispatchEvent(new CustomEvent('ui-toast', {
      detail: {
        message: nextEnabled ? 'DSP enabled' : 'DSP bypassed',
        type: nextEnabled ? 'success' : 'info'
      }
    }));
  },

  toggleExclusive: async (enable?: boolean | unknown) => {
    if (get().audioDeviceSwitching) return;
    const sequence = deviceSwitchSequence;
    try {
      const target = typeof enable === 'boolean' ? enable : undefined;
      activeModeInvoke = invoke<boolean>('toggle_exclusive_mode', { enable: target });
      const res = await activeModeInvoke;
      if (sequence !== deviceSwitchSequence) return;
      const nextMode = typeof res === 'boolean' ? res : (target !== undefined ? target : !get().playback.exclusive);
      set(s => ({
        exclusiveMode: nextMode,
        bitPerfectMode: nextMode ? s.playback.bit_perfect : false,
        playback: {
          ...s.playback,
          exclusive: nextMode,
          bit_perfect: nextMode ? s.playback.bit_perfect : false,
        }
      }));
      safeSetStorage(EXCLUSIVE_MODE_STORAGE_KEY, String(nextMode));
      set({ requestedAudioModes: { exclusive: target ?? nextMode, bitPerfect: nextMode && get().requestedAudioModes.bitPerfect } });
      if (!nextMode) {
        safeSetStorage(BIT_PERFECT_MODE_STORAGE_KEY, 'false');
      }
      saveDeviceProfile(get());
      if (nextMode) {
        toast.info('WASAPI Exclusive Mode requested. Output and sample integrity depend on the negotiated path.', { title: 'Exclusive Mode' });
      } else {
        toast.info('WASAPI Shared Mode requested.', { title: 'Exclusive Mode' });
      }
    } catch (e) {
      console.error(e);
      toast.error(`Could not toggle exclusive mode: ${e}`, { title: 'Exclusive Mode' });
    }
  },

  toggleBitPerfect: async (enable?: boolean | unknown) => {
    if (get().audioDeviceSwitching) return;
    const sequence = deviceSwitchSequence;
    try {
      activeModeInvoke = (async () => {
        saveDeviceProfile(get());
        const target = typeof enable === 'boolean' ? enable : undefined;
        const res = await invoke<boolean>('toggle_bit_perfect_mode', { enable: target });
        if (sequence !== deviceSwitchSequence) return;
        const nextMode = typeof res === 'boolean' ? res : (target !== undefined ? target : !get().playback.bit_perfect);
        if (nextMode) {
          const bypassed = { ...get().dsp, enabled: false, upsample_rate: 0 };
          await invoke('set_dsp_state', { dsp: bypassed });
          if (sequence !== deviceSwitchSequence) return;
          set({ dsp: bypassed });
          await invoke('set_volume', { volume: 1 });
          if (sequence !== deviceSwitchSequence) return;
        } else {
          const saved = readDeviceProfile(get().currentDevice, get().dsp);
          if (saved) {
            await invoke('set_dsp_state', { dsp: saved.dsp });
            if (sequence !== deviceSwitchSequence) return;
            set({ dsp: saved.dsp });
          }
        }
        set(s => ({
          exclusiveMode: nextMode ? true : s.playback.exclusive,
          bitPerfectMode: nextMode,
          playbackRate: nextMode ? 1.0 : s.playbackRate,
          playback: {
            ...s.playback,
            bit_perfect: nextMode,
            volume: nextMode ? 1 : s.playback.volume,
            exclusive: nextMode ? true : s.playback.exclusive,
          }
        }));
        safeSetStorage(BIT_PERFECT_MODE_STORAGE_KEY, String(nextMode));
        set({ requestedAudioModes: { exclusive: nextMode || get().requestedAudioModes.exclusive, bitPerfect: target ?? nextMode } });
        if (nextMode) {
          safeSetStorage(EXCLUSIVE_MODE_STORAGE_KEY, 'true');
        }
        saveDeviceProfile(get());
        if (nextMode) {
          toast.info('Bit-perfect output requested. Sample integrity is unverified until the effective path confirms it.', { title: 'Bit-Perfect Mode' });
        } else {
          toast.info('Bit-perfect output request disabled.', { title: 'Bit-Perfect Mode' });
        }
      })();
      await activeModeInvoke;
    } catch (e) {
      console.error(e);
      toast.error(`Could not toggle bit-perfect mode: ${e}`, { title: 'Bit-Perfect' });
    }
  },

  restoreAudioModes: async () => {
    if (audioModesRestored) return;
    await get().fetchDevices();
    audioModesRestored = get().currentDevice !== null;
  },
  keepAwake: localStorage.getItem('aideo_keep_awake') === 'true',

  toggleKeepAwake: async () => {
    const nextState = !get().keepAwake;
    set({ keepAwake: nextState });
    localStorage.setItem('aideo_keep_awake', String(nextState));
    try {
      await invoke('toggle_keep_awake', { enable: nextState });
      if (nextState) {
        toast.info('Keep Awake Enabled — Preventing system sleep during active playback.', { title: 'Power Management' });
      } else {
        toast.info('Keep Awake Disabled — Standard Windows sleep timers restored.', { title: 'Power Management' });
      }
    } catch (e) { console.error(e); }
  },

  discordEnabled: localStorage.getItem('aideo_discord_enabled') !== 'false',

  toggleDiscord: async () => {
    const nextState = !get().discordEnabled;
    set({ discordEnabled: nextState });
    localStorage.setItem('aideo_discord_enabled', String(nextState));
    try {
      await invoke('set_discord_enabled', { enabled: nextState });
      if (nextState) {
        toast.success('Discord Rich Presence Enabled — Displaying current track on Discord profile.', { title: 'Discord Presence' });
      } else {
        toast.info('Discord Rich Presence Disabled.', { title: 'Discord Presence' });
      }
    } catch (e) {
      console.error(e);
    }
    if (!nextState) {
      invoke('clear_discord_presence').catch(console.error);
    } else {
      get().updateDiscordPresence();
    }
  },

  fetchDevices: async () => {
    try {
      const result = await invoke<string[]>('get_audio_devices');
      const ds = Array.isArray(result) ? result.filter(name => typeof name === 'string') : [];
      set({ devices: ds });
      if (get().currentDevice !== null || get().audioDeviceSwitching) return;
      const saved = safeGetStorage('aideo_target_device');
      await get().setAudioDevice(saved && ds.includes(saved) ? saved : '[System Default Device]', { fallback: !!saved && !ds.includes(saved) });
    } catch (e) { console.error(e); }
  },

  setAudioDevice: async (name: string, options: { backendSelected?: boolean; fallback?: boolean } = {}) => {
    if (typeof name !== 'string' || !name.trim() || name.length > 4096) return;
    if (isAmbiguousDevice(name, get().devices)) {
      toast.error('This output name identifies multiple devices. Rename an output in Windows before selecting it.', { title: 'Ambiguous output' });
      return;
    }
    saveDeviceProfile(get());
    const sequence = ++deviceSwitchSequence;
    set({ audioDeviceSwitching: true });
    const devName = ['[System Default Device]', 'Default Device', 'System Default Device'].includes(name) ? '' : name;
    const run = async () => {
      if (sequence !== deviceSwitchSequence) return;
      const state = get();
      const profile = readDeviceProfile(devName, state.dsp);
      const currentVolume = state.playback.volume;
      const volume = options.fallback ? Math.min(currentVolume, profile?.volume ?? 1) : profile?.volume ?? currentVolume;
      const startup = state.currentDevice === null;
      const wantsBitPerfect = profile?.bitPerfect ?? (startup && !options.fallback && safeGetStorage(BIT_PERFECT_MODE_STORAGE_KEY) === 'true');
      const wantsExclusive = wantsBitPerfect || (profile?.exclusive ?? (startup && !options.fallback && safeGetStorage(EXCLUSIVE_MODE_STORAGE_KEY) === 'true'));
      const savedDsp = profile?.dsp ?? state.dsp;
      let selected = !!options.backendSelected;
      const stillCurrent = () => sequence === deviceSwitchSequence;
      try {
        if (dspThrottleTimeout) { clearTimeout(dspThrottleTimeout); dspThrottleTimeout = null; }
        pendingDspState = null;
        await activeDspInvoke.catch(() => {});
        await activeModeInvoke.catch(() => {});
        // Mute before changing the route; never let a previous DAC's unity gain leak to a fallback.
        await invoke('set_volume', { volume: 0 });
        if (!stillCurrent()) return;
        if (!options.backendSelected) await invoke('set_audio_device', { name });
        selected = true;
        if (!stillCurrent()) return;
        await invoke('toggle_bit_perfect_mode', { enable: false });
        if (!stillCurrent()) return;
        const exclusiveResult = await invoke<boolean>('toggle_exclusive_mode', { enable: wantsExclusive });
        if (!stillCurrent()) return;
        let exclusive = exclusiveResult === true;
        let bitPerfect = false;
        // An automatic fallback must retain attenuation, even if the saved profile requests unity gain.
        if (wantsBitPerfect && (!options.fallback || volume === 1)) {
          bitPerfect = (await invoke<boolean>('toggle_bit_perfect_mode', { enable: true })) === true;
          exclusive = exclusive || bitPerfect;
          if (!stillCurrent()) return;
        }
        const dsp = bitPerfect ? { ...savedDsp, enabled: false, upsample_rate: 0 } : savedDsp;
        await invoke('set_dsp_state', { dsp });
        if (!stillCurrent()) return;
        const appliedVolume = bitPerfect && volume > 0 ? 1 : volume;
        await invoke('set_volume', { volume: appliedVolume });
        if (!stillCurrent()) return;
        set(s => ({ currentDevice: devName, dsp, activeAutoEq: profile?.autoEq ?? null,
          exclusiveMode: exclusive, bitPerfectMode: bitPerfect,
          requestedAudioModes: { exclusive: wantsExclusive, bitPerfect: wantsBitPerfect },
          playback: { ...s.playback, volume: appliedVolume, exclusive, bit_perfect: bitPerfect },
          isMuted: appliedVolume === 0, mutedPrevVolume: appliedVolume > 0 ? appliedVolume : s.mutedPrevVolume }));
        safeSetStorage('aideo_target_device', name);
        safeSetStorage('aideo_volume', String(appliedVolume));
        safeSetStorage(EXCLUSIVE_MODE_STORAGE_KEY, String(exclusive));
        safeSetStorage(BIT_PERFECT_MODE_STORAGE_KEY, String(bitPerfect));
        set({ audioDeviceSwitching: false });
        saveDeviceProfile(get());
        if (wantsExclusive && !exclusive || wantsBitPerfect && !bitPerfect) {
          toast.warning('Saved output mode could not be applied. Check the effective output path; software gain remains protected.', { title: 'Output mode' });
        }
      } catch (error) {
        if (!stillCurrent()) return;
        // Route changes are not transactional. A partial failure stays muted and reports the selected path.
        await invoke('set_volume', { volume: 0 }).catch(() => {});
        set(s => ({ currentDevice: selected ? devName : s.currentDevice, playback: { ...s.playback, volume: 0, exclusive: selected ? false : s.playback.exclusive, bit_perfect: selected ? false : s.playback.bit_perfect }, isMuted: true }));
        toast.error(`Could not apply output settings: ${error}`, { title: 'Output Device' });
      } finally {
        if (stillCurrent()) set({ audioDeviceSwitching: false });
      }
    };
    deviceSwitchPromise = deviceSwitchPromise.then(run, run);
    await deviceSwitchPromise;
  },
  playbackRate: 1.0,
  setPlaybackRate: async (rate: number) => {
    if (!Number.isFinite(rate)) return;
    const clamped = Math.max(0.5, Math.min(2.0, rate));
    if (get().playback.bit_perfect && clamped !== 1.0) {
      toast.warning('Disable Bit-Perfect mode to change playback speed. Speed changes also change pitch.', { title: 'Playback Speed', dedupKey: 'playback-speed' });
      return;
    }
    try {
      await invoke('set_playback_rate', { rate: clamped });
      set({ playbackRate: clamped });
      if (clamped !== 1.0) {
        toast.info(`Playback speed: ${clamped.toFixed(2)}x (Pitch changes with speed)`, {
          title: 'Playback Speed',
          dedupKey: 'playback-speed',
        });
      } else {
        toast.info('Playback speed reset to 1.0x (Normal)', {
          title: 'Playback Speed',
          dedupKey: 'playback-speed',
        });
      }
    } catch (e) {
      console.error('Failed to set playback rate:', e);
      toast.error(`Playback speed unchanged: ${e}`, { title: 'Playback Speed', dedupKey: 'playback-speed' });
    }
  },

  setDriverType: (type: 'WASAPI' | 'ASIO') => {
    set(s => ({ playback: { ...s.playback, driver_type: type } }));
  },

  playStream: async (url: string, metadata?: { title?: string; artist?: string; duration?: number; cover_url?: string | null }, triggerAutoplay = true) => {
    cancelSourcePlayback();
    // Only a stable path identifies an existing copy.
    const allTracks = get().tracks || [];
    const localMatch = allTracks.find(t => pathsEqual(t.path, url));
    if (localMatch) {
      return get().playTrack(localMatch);
    }

    const isOnline = url.startsWith('http://') || url.startsWith('https://');
    if (isOnline && get().appMode === 'local') {
      const msg = 'Online streaming is disabled in Local File Only Mode.';
      set({ playbackError: msg });
      window.dispatchEvent(new CustomEvent('ui-toast', { detail: { message: msg, type: 'warning' } }));
      return;
    }
    if (!isOnline) {
      const ext = url.split('.').pop()?.split('?')[0].toUpperCase();
      const localVirtualTrack: Track = {
        id: -9999,
        path: url,
        title: metadata?.title || baseName(url),
        artist: metadata?.artist || 'Unknown Artist',
        duration: metadata?.duration || null,
        format: ext || 'Local File',
        lyric_offset: 0,
        cover_url: metadata?.cover_url || null,
      };
      return get().playTrack(localVirtualTrack);
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      console.warn('[stream] navigator.onLine reported false; continuing playback attempt via native backend.');
    }
    try {
      const attemptId = `radio_attempt_${Date.now()}_${++radioAttemptSequence}`;
      set(s => ({ currentAttemptId: attemptId, playback: { ...s.playback,
        attempt_id: attemptId, effective_audio_path: null } }));
      // Clear or de-duplicate queue when starting playback
      if (triggerAutoplay) {
        set({ queue: [] });
        localStorage.setItem('aideo_queue', JSON.stringify([]));
        await chainQueueOperation(async () => {
          await invoke('clear_queue').catch(console.error);
        });
      } else {
        const currentQueue = get().queue;
        const matchingIndices: number[] = [];
        currentQueue.forEach((t, i) => {
          if (pathsEqual(t.path, url)) {
            matchingIndices.push(i);
          }
        });

        if (matchingIndices.length > 0) {
          const newQueue = currentQueue.filter(t => !pathsEqual(t.path, url));
          set({ queue: newQueue });
          localStorage.setItem('aideo_queue', JSON.stringify(newQueue));

          // Remove from the Rust backend queue in reverse order
          for (let i = matchingIndices.length - 1; i >= 0; i--) {
            const indexToRemove = matchingIndices[i];
            chainQueueOperation(() => invoke('remove_from_queue', { index: indexToRemove }));
          }
        }
      }

      const streamName = metadata?.title || getStreamName(url);
      const isYoutube = url.includes('youtube.com') || url.includes('youtu.be') || url.includes('googlevideo.com');
      const formatStr = isYoutube ? 'YouTube Direct' : 'Web Stream';

      const virtualTrack: Track = {
        id: -9999,
        path: url,
        title: streamName,
        artist: metadata?.artist || 'Online Stream',
        duration: metadata?.duration || null,
        format: formatStr,
        lyric_offset: 0,
        cover_url: metadata?.cover_url || null
      };
      await get().recordPlaybackTransition(virtualTrack);
      if (get().currentAttemptId !== attemptId) return;
      setOnlineTrackCache(url, virtualTrack);
      localStorage.setItem('aideo_current_track', JSON.stringify(virtualTrack));
      set({
        coverArt: metadata?.cover_url || null,
        accentColor: '#8b5cf6',
        lyrics: [],
        lyricStatus: 'idle',
        currentTrack: virtualTrack,
        playback: {
          ...get().playback,
          current_track: url,
          status: 'Playing',
          position_secs: 0,
          backend_position_secs: 0,
          is_buffering: true,
          last_skip_time: Date.now()
        },
      });
      get().updateDiscordPresence();

      if (metadata?.cover_url) {
        if (metadata.cover_url.startsWith('http://') || metadata.cover_url.startsWith('https://')) {
          invoke('get_cover_art', { path: metadata.cover_url }).then(async (art: any) => {
             if (!pathsEqual(get().playback.current_track, url)) return;
            if (art && typeof art === 'string') {
              set({ coverArt: art });
              try {
                const color = await extractDominantColor(art);
                set({ accentColor: color });
              } catch (_) {}
              invoke('update_media_metadata', {
                title: streamName,
                artist: metadata?.artist || 'Online Stream',
                coverUrl: art,
                duration: metadata?.duration || 0,
              }).catch(() => {});
            }
          }).catch(() => {});
        } else {
          extractDominantColor(metadata.cover_url).then((color) => {
            set({ accentColor: color });
          }).catch(() => {});
        }
      }

      if (get().chromecast_connected) {
        try {
          await invoke('chromecast_play', {
            path: url,
            title: streamName,
            artist: metadata?.artist || 'Online Stream',
            contentType: 'audio/mpeg',
            coverUrl: metadata?.cover_url || null,
            duration: metadata?.duration || null
          });
        } catch (e) {
          console.error('Chromecast playStream error:', e);
          set(s => ({
            playback: {
              ...s.playback,
              status: 'Stopped',
              current_track: null,
              position_secs: 0
            },
            currentTrack: null
          }));
          window.dispatchEvent(new CustomEvent('ui-toast', {
            detail: { message: `Casting failed: ${e}`, type: 'error' }
          }));
          return;
        }
      } else {
        await invoke('play_track', { path: url, startPos: 0.0, attemptId });
      }
      if (get().currentAttemptId !== attemptId) return;
      if (get().chromecast_connected) {
        set(s => ({ playback: { ...s.playback, is_buffering: false } }));
      }
      if (triggerAutoplay) {
        get().triggerAutoplayRadio(virtualTrack, true).catch(console.error);
      }

      // Trigger high-fidelity lyric lookup for stream/preview
      set({ lyricStatus: 'loading' });
      invoke('get_lyrics', { path: url }).then((lrc: any) => {
        if (!pathsEqual(get().playback.current_track, url)) return;
        if (Array.isArray(lrc) && lrc.length > 0) {
          set({ lyrics: sortLyricLines(lrc), lyricStatus: 'found' });
          const hasWordSync = lrc.some((l: any) => l.words && l.words.length > 0);
          if (!hasWordSync && pathsEqual(get().playback.current_track, url)) {
            get().autoFetchLyricsOnline(virtualTrack);
          }
        } else {
          get().autoFetchLyricsOnline(virtualTrack);
        }
      }).catch(() => {
        if (pathsEqual(get().playback.current_track, url)) get().autoFetchLyricsOnline(virtualTrack);
      });

      // Update OS media controls
      invoke('update_media_metadata', {
        title: streamName,
        artist: metadata?.artist || 'Online Stream',
        coverUrl: metadata?.cover_url || null,
        duration: metadata?.duration || 0,
      }).catch(() => { });

    } catch (e) {
      console.error('playStream error:', e);
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: `Streaming failed: ${e}`, type: 'error' }
      }));
      set((s: any) => ({
        playback: {
          ...s.playback,
          status: 'Stopped',
          current_track: null,
          position_secs: 0
        },
        currentTrack: null
      }));
    }
  },

  addToQueue: async (track: Track) => {
    const requestedQuality = get().streamingQuality;
    try {
      const occurrenceTrack: Track = {
        ...applySourcePreference(track),
        queue_occurrence_id: track.queue_occurrence_id || createQueueOccurrenceId(),
      };
      const requiresSourceQueue = track.source_context ? !isLocalUnifiedTrack(occurrenceTrack) : get().sourceQueueManaged;
      if (requiresSourceQueue) {
        await manageSourceQueue(set);
        const queue = [...get().queue, occurrenceTrack];
        set({ queue });
        localStorage.setItem('aideo_queue', JSON.stringify(queue));
        return true;
      }

      let finalPath = track.path;
      if ((track.format === 'Tidal FLAC' || track.format === 'Qobuz FLAC') && !track.path.startsWith('http://') && !track.path.startsWith('https://')) {
        try {
          const cachedResolved = trackIdToStreamUrl.get(streamCacheKey(track, requestedQuality));
          if (cachedResolved && (Date.now() - cachedResolved.resolvedAt < 30 * 1000)) {
            finalPath = cachedResolved.url;
            console.log('[Streaming] Using pre-resolved stream URL for track in addToQueue:', track.title);
          } else {
            const resolver = track.format === 'Qobuz FLAC' ? 'qobuz_get_stream_url' : 'tidal_get_stream_url';
            finalPath = await invoke<string>(resolver, { trackId: track.path, requestedQuality });
            trackIdToStreamUrl.set(streamCacheKey(track, requestedQuality), { url: finalPath, resolvedAt: Date.now() });
          }
          rememberResolvedPath(finalPath, track.path);
          setOnlineTrackCache(finalPath, track);
        } catch (err) {
          trackIdToStreamUrl.delete(streamCacheKey(track, requestedQuality));
          console.error('Failed to resolve stream in addToQueue:', err);
          const notified = (track.format === 'Tidal FLAC' && notifyTidalAuthFailure(err, set)) ||
                           (track.format === 'Qobuz FLAC' && notifyQobuzAuthFailure(err, set));
          if (!notified) {
            window.dispatchEvent(new CustomEvent('ui-toast', {
              detail: { message: `Cannot queue track: ${err}`, type: 'error' }
            }));
          }
          return;
        }
      }

      if ((track.format === 'Tidal FLAC' || track.format === 'Qobuz FLAC') && !finalPath.startsWith('http://') && !finalPath.startsWith('https://')) {
        return;
      }

      const newQueue = [...get().queue, occurrenceTrack];
      set({ queue: newQueue });
      localStorage.setItem('aideo_queue', JSON.stringify(newQueue));
      await get().syncBackendQueue();
      return true;
    } catch (e) {
      console.error(e);
      window.dispatchEvent(new CustomEvent('ui-toast', { detail: { message: `Could not add to queue: ${String(e)}`, type: 'error' } }));
      return false;
    }
  },

  playNextInQueue: async (track: Track) => {
    const requestedQuality = get().streamingQuality;
    try {
      const occurrenceTrack: Track = {
        ...applySourcePreference(track),
        queue_occurrence_id: track.queue_occurrence_id || createQueueOccurrenceId(),
      };
      const requiresSourceQueue = track.source_context ? !isLocalUnifiedTrack(occurrenceTrack) : get().sourceQueueManaged;
      if (requiresSourceQueue) {
        await manageSourceQueue(set);
        const queue = [occurrenceTrack, ...get().queue];
        set({ queue });
        localStorage.setItem('aideo_queue', JSON.stringify(queue));
        return true;
      }

      let finalPath = track.path;
      if ((track.format === 'Tidal FLAC' || track.format === 'Qobuz FLAC') && !track.path.startsWith('http://') && !track.path.startsWith('https://')) {
        try {
          const cachedResolved = trackIdToStreamUrl.get(streamCacheKey(track, requestedQuality));
          if (cachedResolved && (Date.now() - cachedResolved.resolvedAt < 30 * 1000)) {
            finalPath = cachedResolved.url;
            console.log('[Streaming] Using pre-resolved stream URL for track in playNextInQueue:', track.title);
          } else {
            const resolver = track.format === 'Qobuz FLAC' ? 'qobuz_get_stream_url' : 'tidal_get_stream_url';
            finalPath = await invoke<string>(resolver, { trackId: track.path, requestedQuality });
            trackIdToStreamUrl.set(streamCacheKey(track, requestedQuality), { url: finalPath, resolvedAt: Date.now() });
          }
          rememberResolvedPath(finalPath, track.path);
          setOnlineTrackCache(finalPath, track);
        } catch (err) {
          trackIdToStreamUrl.delete(streamCacheKey(track, requestedQuality));
          console.error('Failed to resolve stream in playNextInQueue:', err);
          const notified = (track.format === 'Tidal FLAC' && notifyTidalAuthFailure(err, set)) ||
                           (track.format === 'Qobuz FLAC' && notifyQobuzAuthFailure(err, set));
          if (!notified) {
            window.dispatchEvent(new CustomEvent('ui-toast', {
              detail: { message: `Cannot queue next: ${err}`, type: 'error' }
            }));
          }
          return;
        }
      }

      if ((track.format === 'Tidal FLAC' || track.format === 'Qobuz FLAC') && !finalPath.startsWith('http://') && !finalPath.startsWith('https://')) {
        return;
      }

      const newQueue = [occurrenceTrack, ...get().queue];
      set({ queue: newQueue });
      localStorage.setItem('aideo_queue', JSON.stringify(newQueue));
      await get().syncBackendQueue();
      return true;
    } catch (e) {
      console.error(e);
      window.dispatchEvent(new CustomEvent('ui-toast', { detail: { message: `Could not add to queue: ${String(e)}`, type: 'error' } }));
      return false;
    }
  },

  playFromQueue: async (index: number) => {
    if (get().albumSession) await get().cancelAlbumSession();
    else if (get().stopBoundary) await get().cancelStopAfter();
    if (get().albumSession) await get().cancelAlbumSession();
    else if (get().stopBoundary) await get().cancelStopAfter();
    const { queue } = get();
    if (index < 0 || index >= queue.length) return;

    const trackToPlay = queue[index];
    const newQueue = [...queue];
    newQueue.splice(index, 1);

    // SSOT: Update React state immediately so rapid clicks don't double-pop
    set({ queue: newQueue });
    localStorage.setItem('aideo_queue', JSON.stringify(newQueue));

    await get().syncBackendQueue();
    await get().playTrack(trackToPlay, undefined, false);
  },

  removeFromQueue: async (index: number) => {
    const { queue } = get();
    if (index < 0 || index >= queue.length) return;

    const newQueue = [...queue];
    newQueue.splice(index, 1);
    set({ queue: newQueue });
    localStorage.setItem('aideo_queue', JSON.stringify(newQueue));

    await get().syncBackendQueue();
  },

  clearQueue: async () => {
    cancelSourcePlayback();
    try {
      // Remember cleared autoplay tracks so a later radio refill doesn't re-add them
      const currentQueue = get().queue;
      const clearedPaths = currentQueue.map(t => t.path);
      if (clearedPaths.length > 0) {
        const existingCleared = get().recentlyClearedAutoplayPaths || [];
        const newCleared = Array.from(new Set([...existingCleared, ...clearedPaths])).slice(-100);
        set({ recentlyClearedAutoplayPaths: newCleared });
      }

      set({ queue: [] });
      localStorage.setItem('aideo_queue', JSON.stringify([]));

      await get().syncBackendQueue();

      if (currentQueue.length > 0) {
        const previousQueue = [...currentQueue];
        toast.info(`Cleared ${previousQueue.length} track${previousQueue.length === 1 ? '' : 's'} from queue`, {
          title: 'Queue',
          action: {
            label: 'Undo',
            onClick: async () => {
              set({ queue: previousQueue });
              localStorage.setItem('aideo_queue', JSON.stringify(previousQueue));
              await get().syncBackendQueue();
              toast.success(`Restored ${previousQueue.length} track${previousQueue.length === 1 ? '' : 's'} to queue`, { title: 'Queue' });
            },
          },
        });
      }
    } catch (e) { console.error(e); }
  },

  reorderQueue: async (from: number, to: number) => {
    const { queue } = get();
    if (from < 0 || from >= queue.length || to < 0 || to >= queue.length) return;

    try {
      const newQueue = [...queue];
      const [moved] = newQueue.splice(from, 1);
      newQueue.splice(to, 0, moved);
      set({ queue: newQueue });
      localStorage.setItem('aideo_queue', JSON.stringify(newQueue));

      await get().syncBackendQueue();
    } catch (e) { console.error(e); }
  },

  syncBackendQueue: async () => {
    await chainQueueOperation(async () => {
      if (get().sourceQueueManaged) return;
      await invoke('clear_queue');
      if (get().sourceQueueManaged) return;
      const localPrefix = get().repeat === 'one' && get().queue[0]?.is_autoplay
        ? [] : getContiguousLocalPrefix(get().queue);
      if (localPrefix.length > 0) {
        await invoke('add_to_queue_bulk', { paths: localPrefix });
      }
    });
  },

  initializeQueue: async () => {
    if (get().albumSession) {
      const saved = JSON.parse(localStorage.getItem('aideo_queue') || '[]');
      if (Array.isArray(saved)) set({ queue: saved });
      await manageSourceQueue(set);
      return;
    }
    const requestedQuality = get().streamingQuality;
    try {
      const saved = localStorage.getItem('aideo_queue');
      if (saved) {
        const parsed: Track[] = JSON.parse(saved);
        const hasOnlineTrack = parsed.some(t => t.source_context && !isLocalUnifiedTrack(t));
        if (hasOnlineTrack) {
          await manageSourceQueue(set);
          const queue = parsed.map(applySourcePreference);
          set({ queue });
          localStorage.setItem('aideo_queue', JSON.stringify(queue));
          return;
        }
        if (parsed.length > 0) {
          const localTracks = parsed.filter(t => !t.path.startsWith('http://') && !t.path.startsWith('https://') && t.format !== 'Tidal FLAC' && t.format !== 'Qobuz FLAC');
          let validTracks = parsed;

          const isAutoplayEnabled = localStorage.getItem('aideo_autoplay') !== 'false';
          if (!isAutoplayEnabled) {
            validTracks = validTracks.filter(t => !t.is_autoplay);
          }

          // Heal entries corrupted by earlier queue rebuilds: stream URLs that lost
          // their metadata show a bare hostname (e.g. "Lgf.audio.tidal.com") as title.
          // Re-derive from the persisted online track cache where possible.
          validTracks = validTracks.map(t => {
            if (!t.path.startsWith('http://') && !t.path.startsWith('https://')) return t;
            if (!isGenericStreamTitle(t.title)) return t;
            const meta = parseStreamMetadata(t.path);
            if (meta.title && meta.title !== t.title) {
              return { ...t, title: meta.title, artist: t.artist && t.artist !== 'Online Stream' ? t.artist : meta.artist };
            }
            return t;
          });

          if (localTracks.length > 0) {
            const localPaths = localTracks.map(t => t.path);
            const existence: boolean[] = await invoke('check_files_exist', { paths: localPaths });
            const missingPaths = new Set<string>();
            localPaths.forEach((p, idx) => {
              if (!existence[idx]) {
                missingPaths.add(p);
              }
            });

            if (missingPaths.size > 0) {
              validTracks = parsed.filter(t => !missingPaths.has(t.path));
            }
          }

          await invoke('clear_queue');
          if (validTracks.length > 0) {
            // Resolve Tidal/Qobuz track IDs to stream URLs first — the backend queue
            // stores raw paths and cannot resolve provider IDs itself.
            const paths: string[] = [];
            for (const t of validTracks) {
              let p = t.path;
              if ((t.format === 'Tidal FLAC' || t.format === 'Qobuz FLAC') && !p.startsWith('http://') && !p.startsWith('https://')) {
                try {
                  const cachedResolved = trackIdToStreamUrl.get(streamCacheKey(t, requestedQuality));
                  if (cachedResolved && (Date.now() - cachedResolved.resolvedAt < 30 * 1000)) {
                    p = cachedResolved.url;
                  } else {
                    const resolver = t.format === 'Qobuz FLAC' ? 'qobuz_get_stream_url' : 'tidal_get_stream_url';
                    p = await invoke<string>(resolver, { trackId: t.path, requestedQuality });
                    trackIdToStreamUrl.set(streamCacheKey(t, requestedQuality), { url: p, resolvedAt: Date.now() });
                  }
                  rememberResolvedPath(p, t.path);
                  setOnlineTrackCache(p, t);
                } catch (err) {
                  trackIdToStreamUrl.delete(streamCacheKey(t, requestedQuality));
                  console.error('Failed to resolve stream in initializeQueue:', err);
                  notifyTidalAuthFailure(err, set);
                  notifyQobuzAuthFailure(err, set);
                  continue;
                }
              }
              if ((t.format === 'Tidal FLAC' || t.format === 'Qobuz FLAC') && !p.startsWith('http://') && !p.startsWith('https://')) {
                continue;
              }
              paths.push(p);
            }
            await invoke('add_to_queue_bulk', { paths });
          }
          set({ queue: validTracks });
          localStorage.setItem('aideo_queue', JSON.stringify(validTracks));
        }
      }
    } catch (e) { console.error("Failed to initialize queue:", e); }
  },

  fetchQueue: async () => {
    if (get().sourceQueueManaged) return;
    try {
      // Read the backend queue through the same serialized chain as clear/add/remove,
      // otherwise a concurrent clear_queue could execute AFTER this read and its
      // result would resurrect the just-cleared items into state + localStorage.
      const queueTracks = await chainQueueOperation(async () => {
        const rawPaths = await invoke<string[]>('get_queue');
        const paths: string[] = Array.isArray(rawPaths) ? rawPaths : [];
        const { tracks, queue: currentQueue = [] } = get();

        // If frontend already has tracks in the queue, preserve the frontend queue as SSOT.
        if (currentQueue.length > 0) {
          return currentQueue;
        }

        const remainingQueue = [...currentQueue];
        return paths.map((p, idx) => {
          // Consume each queued occurrence once so same-path entries retain their own choices.
          const originalId = resolvedPathMap.get(p);
          const queueIndex = remainingQueue.findIndex(t => pathsEqual(t.path, originalId || p));
          if (queueIndex !== -1) return remainingQueue.splice(queueIndex, 1)[0];

          const libTrack = tracks.find(t => pathsEqual(t.path, p));
          if (libTrack) return libTrack;

          // 3. Fallback: Construct a high-fidelity virtual Track object for online/streaming paths
          const isOnline = p.startsWith('http://') || p.startsWith('https://');
          const cachedMeta = onlineTrackCache.get(p) || (originalId ? onlineTrackCache.get(originalId) : null);
          const meta = isOnline ? parseStreamMetadata(p) : { title: baseName(p), artist: 'Web Stream' };
          const virtualTrack: Track = {
            id: -1000 - idx, // ensure a unique negative ID to prevent conflicts with database IDs
            path: originalId || p,
            title: cachedMeta?.title || meta.title,
            artist: cachedMeta?.artist || meta.artist,
            duration: cachedMeta?.duration ?? null,
            format: cachedMeta?.format || (isOnline ? 'URL' : 'MP3/FLAC'),
            lyric_offset: 0,
            cover_url: cachedMeta?.cover_url || null,
            is_autoplay: cachedMeta?.is_autoplay || undefined,
            source_context: cachedMeta?.source_context,
            playlist_entry_id: cachedMeta?.playlist_entry_id,
          };
          return virtualTrack;
        });
      });

      if (!queueTracks) return;
      set({ queue: queueTracks });
      localStorage.setItem('aideo_queue', JSON.stringify(queueTracks));
    } catch (e) { console.error("Failed to fetch queue:", e); }
  },

  toggleQueue: () => {
    set(s => {
      const next = !s.showQueue;
      return {
        showQueue: next,
        showLyricsDrawer: next ? false : s.showLyricsDrawer,
      };
    });
  },

  openQueue: () => {
    set({ showQueue: true, showLyricsDrawer: false });
  },

  closeQueue: () => {
    set({ showQueue: false });
  },

  toggleLyricsDrawer: () => {
    set(s => {
      const next = !s.showLyricsDrawer;
      return {
        showLyricsDrawer: next,
        showQueue: next ? false : s.showQueue,
      };
    });
  },

  openLyricsDrawer: () => {
    set({ showLyricsDrawer: true, showQueue: false });
  },

  closeLyricsDrawer: () => {
    set({ showLyricsDrawer: false });
  },

  lowSpecMode: localStorage.getItem('aideo_low_spec') === 'true',

  toggleLowSpecMode: () => {
    const next = !get().lowSpecMode;
    set({ lowSpecMode: next });
    localStorage.setItem('aideo_low_spec', String(next));
    get().setDSP({ low_spec_mode: next });
  },

  discoverCastDevices: async () => {
    set({ chromecast_scanning: true });
    try {
      const devices = await invoke<any[]>('chromecast_discover');
      set({ chromecast_devices: devices, chromecast_scanning: false });
    } catch (e) {
      console.error('Failed to discover Chromecast devices:', e);
      set({ chromecast_scanning: false });
    }
  },

  connectCastDevice: async (device: { name: string; ip: string; port: number }) => {
    try {
      const activeTrack = get().currentTrack;
      const startPos = get().playback.position_secs;
      const wasPaused = get().playback.status === 'Paused';
      cancelSourcePlayback();
      if (get().upnp_connected) {
        await invoke('upnp_control', { action: 'stop' });
        await invoke('upnp_disconnect');
        set({ upnp_active_device: null, upnp_connected: false });
      }
      if (get().chromecast_connected) {
        await invoke('chromecast_control', { action: 'stop' });
        await invoke('chromecast_disconnect');
        set({ chromecast_active_device: null, chromecast_connected: false });
      }
      await invoke('stop_track');
      await invoke('chromecast_connect', { ip: device.ip, port: device.port });
      set(s => ({ chromecast_active_device: device.ip, chromecast_connected: true,
        currentAttemptId: undefined,
        playback: { ...s.playback, attempt_id: undefined, effective_audio_path: null } }));

      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: `Connected to ${device.name}`, type: 'success' }
      }));

      if (activeTrack) {
        await get().playTrack(activeTrack, true, false, undefined, startPos);
        if (wasPaused && get().playback.status === 'Playing' && get().chromecast_connected) await get().pauseTrack();
      } else {
        set({ playback: { ...get().playback, status: 'Stopped', current_track: null, position_secs: 0 }, currentTrack: null, coverArt: null });
      }
    } catch (e) {
      console.error('Failed to connect to Chromecast:', e);
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: 'Failed to connect to Chromecast', type: 'error' }
      }));
    }
  },

  disconnectCastDevice: async () => {
    try {
      // Capture currently playing track, status, and position before disconnecting
      const activeTrack = get().currentTrack;
      const currentPos = get().playback.position_secs;
      const wasPlaying = get().playback.status === 'Playing';

      if (get().chromecast_connected) {
        await invoke('chromecast_control', { action: 'stop' });
        await invoke('chromecast_disconnect');
      }
      set({
        chromecast_active_device: null,
        chromecast_connected: false,
      });
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: 'Disconnected from Chromecast', type: 'info' }
      }));

      // Seamlessly transfer playback back to local player
      if (activeTrack) {
        await get().playTrack(activeTrack, true, false, undefined, currentPos);
        if (!wasPlaying) {
          await get().pauseTrack();
        }
      }
    } catch (e) {
      console.error('Failed to disconnect from Chromecast:', e);
    }
  },

  discoverUpnpDevices: async () => {
    set({ upnp_scanning: true });
    try {
      const devices = await invoke<any[]>('upnp_discover');
      set({ upnp_devices: devices, upnp_scanning: false });
    } catch (e) {
      console.error('Failed to discover UPnP devices:', e);
      set({ upnp_scanning: false });
    }
  },

  connectUpnpDevice: async (device: any) => {
    try {
      const activeTrack = get().currentTrack;
      const startPos = get().playback.position_secs;
      const wasPaused = get().playback.status === 'Paused';
      cancelSourcePlayback();
      if (get().chromecast_connected) {
        await invoke('chromecast_control', { action: 'stop' });
        await invoke('chromecast_disconnect');
        set({ chromecast_active_device: null, chromecast_connected: false });
      }
      if (get().upnp_connected) {
        await invoke('upnp_control', { action: 'stop' });
        await invoke('upnp_disconnect');
        set({ upnp_active_device: null, upnp_connected: false });
      }
      await invoke('stop_track');
      await invoke('upnp_connect', { deviceId: device.id });
      set(s => ({ upnp_active_device: device.id, upnp_connected: true,
        currentAttemptId: undefined,
        playback: { ...s.playback, attempt_id: undefined, effective_audio_path: null } }));

      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: `Connected to ${device.name} [Hi-Res Lossless DLNA]`, type: 'success' }
      }));

      if (activeTrack) {
        await get().playTrack(activeTrack, true, false, undefined, startPos);
        if (wasPaused && get().playback.status === 'Playing' && get().upnp_connected) await get().pauseTrack();
      } else {
        set({ playback: { ...get().playback, status: 'Stopped', current_track: null, position_secs: 0 }, currentTrack: null, coverArt: null });
      }
    } catch (e) {
      console.error('Failed to connect to UPnP device:', e);
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: `Failed to connect to ${device.name}: ${e}`, type: 'error' }
      }));
    }
  },

  disconnectUpnpDevice: async () => {
    try {
      const activeTrack = get().currentTrack;
      const currentPos = get().playback.position_secs;
      const wasPlaying = get().playback.status === 'Playing';

      await invoke('upnp_control', { action: 'stop' });
      await invoke('upnp_disconnect');
      set({
        upnp_active_device: null,
        upnp_connected: false,
      });
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: 'Disconnected from UPnP MediaRenderer', type: 'info' }
      }));

      if (activeTrack) {
        await get().playTrack(activeTrack, true, false, undefined, currentPos);
        if (!wasPlaying) {
          await get().pauseTrack();
        }
      }
    } catch (e) {
      console.error('Failed to disconnect UPnP device:', e);
    }
  },
});
