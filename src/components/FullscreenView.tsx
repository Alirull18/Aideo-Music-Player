import { useEffect, useState, useRef, useMemo } from 'react';
import { useStore } from '../store';
import { useShallow } from 'zustand/react/shallow';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  Volume2,
  VolumeX,
  X,
  Maximize2,
  Minimize2,
  Sparkles,
  LayoutGrid,
  Languages,
  Type,
  Mic,
  AlignLeft,
  FileText,
  Loader2,
  ListMusic,
  Sliders,
  Shuffle,
  Repeat,
  Repeat1,
  Heart,
  Activity,
  Infinity as InfinityIcon,
  Tv2,
  MoreHorizontal
} from 'lucide-react';
import defaultCover from '../assets/default_cover.png';
import { LiquidBackground } from './LiquidBackground';
import { Visualizer, VisualizerMode } from './Visualizer';
import { CanvasVideoPlayer } from './CanvasVideoPlayer';

import { generateWaveformPeaks } from '../utils/waveform';
import { TheaterModeDesign, TheaterHudStyle, LyricsDisplayMode, CanvasMode, CanvasResult } from '../store/types';

import { TheaterLayoutSwitch } from './theater/TheaterLayoutSwitch';
import { TheaterQueueDrawer } from './theater/TheaterQueueDrawer';
import { TheaterSignalPathModal } from './theater/TheaterSignalPathModal';
import { getAudioPathPresentation } from '../utils/audioPath';

const THEATER_NAMES: Record<TheaterModeDesign, string> = {
  liquid: 'Liquid Glass',
  stage: 'Stage View',
  zen: 'Zen Mode',
  studio: 'Studio Deck',
  vinyl: 'Vinyl Turntable',
  poster: 'Poster',
  scope: 'Scope',
};

export const THEATER_HUD_NAMES: Record<TheaterHudStyle, string> = {
  capsule: 'Floating',
  master: 'Rack',
  minimal: 'Minimal',
  analog: 'Analog style',
};

export function FullscreenView() {
  const {
    isMuted,
    toggleMute,
    currentTrack,
    coverArt,
    lyrics,
    lyricOffset,
    lyricStatus,
    lyricsDisplayMode,
    setLyricsDisplayMode,
    accentColor,
    dsp,
    setView,
    seek,
    setVolume,
    playNext,
    playPrev,
    pauseTrack,
    resumeTrack,
    liquidBackgroundEnabled,
    toggleLiquidBackground,
    showRomaji,
    showTranslation,
    translateLyrics,
    isTranslating,
    getRomaji,
    albumArtFit,
    legacyUiMode,
    theaterModeDesign,
    setTheaterModeDesign,
    theaterHudStyle,
    setTheaterHudStyle,
    playbackPositionSecs,
    playbackCurrentTrack,
    playbackStatus,
    playbackVolume,
    playback,
    chromecastConnected,
    playbackIsBuffering,
    queue,
    shuffle,
    toggleShuffle,
    repeat,
    toggleRepeat,
    autoplayEnabled,
    toggleAutoplay,
    toggleLoveTrack,
    canvasEnabled,
    canvasMode,
    canvasAllowOnline,
    currentCanvas,
    cycleCanvasMode,
    setCurrentCanvas,
    uiVersion,
    playbackRate,
    setPlaybackRate,
    adjustLyricOffset,
    setLyricOffset,
  } = useStore(useShallow(s => ({
    playbackPositionSecs: s.playback.position_secs,
    playbackCurrentTrack: s.playback.current_track,
    playbackStatus: s.playback.status,
    playbackIsBuffering: Boolean(s.playback.is_buffering),
    playbackVolume: s.playback.volume,
    playback: s.playback,
    chromecastConnected: s.chromecast_connected,
    isMuted: s.isMuted,
    toggleMute: s.toggleMute,
    currentTrack: s.currentTrack,
    coverArt: s.coverArt,
    lyrics: s.lyrics,
    lyricOffset: s.lyricOffset,
    lyricStatus: s.lyricStatus,
    lyricsDisplayMode: s.lyricsDisplayMode,
    setLyricsDisplayMode: s.setLyricsDisplayMode,
    accentColor: s.accentColor,
    dsp: s.dsp,
    setView: s.setView,
    seek: s.seek,
    setVolume: s.setVolume,
    playNext: s.playNext,
    playPrev: s.playPrev,
    pauseTrack: s.pauseTrack,
    resumeTrack: s.resumeTrack,
    liquidBackgroundEnabled: s.liquidBackgroundEnabled,
    toggleLiquidBackground: s.toggleLiquidBackground,
    showRomaji: s.showRomaji,
    showTranslation: s.showTranslation,
    translateLyrics: s.translateLyrics,
    isTranslating: s.isTranslating,
    getRomaji: s.getRomaji,
    albumArtFit: s.albumArtFit,
    legacyUiMode: s.legacyUiMode,
    theaterModeDesign: s.theaterModeDesign,
    setTheaterModeDesign: s.setTheaterModeDesign,
    theaterHudStyle: s.theaterHudStyle,
    setTheaterHudStyle: s.setTheaterHudStyle,
    queue: s.queue,
    shuffle: s.shuffle,
    toggleShuffle: s.toggleShuffle,
    repeat: s.repeat,
    toggleRepeat: s.toggleRepeat,
    autoplayEnabled: s.autoplayEnabled,
    toggleAutoplay: s.toggleAutoplay,
    toggleLoveTrack: s.toggleLoveTrack,
    canvasEnabled: s.canvasEnabled,
    canvasMode: s.canvasMode,
    canvasAllowOnline: s.canvasAllowOnline,
    currentCanvas: s.currentCanvas,
    cycleCanvasMode: s.cycleCanvasMode,
    setCurrentCanvas: s.setCurrentCanvas,
    uiVersion: s.uiVersion,
    playbackRate: s.playbackRate,
    setPlaybackRate: s.setPlaybackRate,
    adjustLyricOffset: s.adjustLyricOffset,
    setLyricOffset: s.setLyricOffset,
  })));

  const [isQueueDrawerOpen, setIsQueueDrawerOpen] = useState(false);
  const [isSignalPathOpen, setIsSignalPathOpen] = useState(false);
  const [isSecondarySettingsOpen, setIsSecondarySettingsOpen] = useState(false);

  const isV2 = uiVersion === 'v2' || (!legacyUiMode && uiVersion !== 'v1-legacy');
  const effectiveCover = coverArt || currentTrack?.cover_url || defaultCover;
  const trackDuration = currentTrack?.duration || 0;

  const [isNativeFullscreen, setIsNativeFullscreen] = useState(true);
  const [isHUDHidden, setIsHUDHidden] = useState(false);

  // Persistent Visualizer Mode Preference
  const [vizMode, setVizMode] = useState<VisualizerMode>(() => {
    return (localStorage.getItem('aideo-fullscreen-viz-mode') as VisualizerMode) || 'baseline';
  });

  const hudRef = useRef<HTMLDivElement>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const activityTimer = useRef<number | null>(null);

  // Sync Visualizer preference
  useEffect(() => {
    localStorage.setItem('aideo-fullscreen-viz-mode', vizMode);
  }, [vizMode]);

  // Auto-fetch Romaji and Translations for the new track if enabled
  useEffect(() => {
    if (!currentTrack || lyrics.length === 0 || isTranslating) return;

    const checkAndFetch = async () => {
      // 1. Auto Translation
      if (showTranslation) {
        const hasTranslation = lyrics.some(l => l.translation);
        if (!hasTranslation) {
          try {
            await translateLyrics();
          } catch (err) {
            console.error("Auto-translation failed:", err);
          }
          return;
        }
      }

      // 2. Auto Romaji
      if (showRomaji) {
        const hasRomaji = lyrics.some(l => l.romaji);
        if (!hasRomaji) {
          try {
            await getRomaji();
          } catch (err) {
            console.error("Auto-romaji failed:", err);
          }
        }
      }
    };

    checkAndFetch();
  }, [currentTrack?.path, lyrics.length, showRomaji, showTranslation, isTranslating, getRomaji, translateLyrics]);

  // Resolve Animated Video Canvas when track or settings change
  useEffect(() => {
    if (!canvasEnabled || !currentTrack?.title) {
      setCurrentCanvas(null);
      return;
    }

    let isMounted = true;
    invoke<CanvasResult | null>('get_track_canvas', {
      title: currentTrack.title,
      artist: currentTrack.artist || '',
      album: currentTrack.album || null,
      trackPath: currentTrack.path || null,
      allowOnline: canvasAllowOnline,
    })
      .then(res => {
        if (isMounted) {
          setCurrentCanvas(res);
        }
      })
      .catch(err => {
        console.warn('[Canvas] Resolution failed:', err);
        if (isMounted) {
          setCurrentCanvas(null);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [currentTrack?.title, currentTrack?.artist, currentTrack?.album, currentTrack?.path, canvasEnabled, canvasAllowOnline, setCurrentCanvas]);

  // Native Fullscreen on mount, restore on unmount
  useEffect(() => {
    const appWindow = getCurrentWindow();
    invoke('enter_borderless_fullscreen', { fullscreen: true }).catch(() => {
      appWindow.setFullscreen(true).catch(err => console.error("Tauri fullscreen error:", err));
    });

    // Check initial native fullscreen status
    appWindow.isFullscreen().then(setIsNativeFullscreen).catch(() => { });

    return () => {
      invoke('enter_borderless_fullscreen', { fullscreen: false }).catch(() => {
        appWindow.setFullscreen(false).catch(err => console.error("Tauri restore window error:", err));
      });
    };
  }, []);

  // Keyboard navigation & ambient hotkeys
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
      const target = e.target instanceof HTMLElement ? e.target : document.activeElement;
      if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
      if (e.repeat && !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;

      const state = useStore.getState();
      const key = e.key.toLowerCase();
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isSignalPathOpen) {
          setIsSignalPathOpen(false);
        } else if (isQueueDrawerOpen) {
          setIsQueueDrawerOpen(false);
        } else {
          setView('nowplaying');
        }
      } else if (key === 'i') {
        e.preventDefault();
        setIsSignalPathOpen(prev => !prev);
      } else if (key === 'q') {
        e.preventDefault();
        setIsQueueDrawerOpen(prev => !prev);
      } else if (key === 'f' || e.key === 'F11') {
        e.preventDefault();
        const appWindow = getCurrentWindow();
        appWindow.isFullscreen().then(isFS => {
          const nextFS = !isFS;
          invoke('enter_borderless_fullscreen', { fullscreen: nextFS }).catch(() => {
            appWindow.setFullscreen(nextFS).catch(() => {});
          });
          setIsNativeFullscreen(nextFS);
        });
      } else if (e.code === 'Space' || key === ' ') {
        e.preventDefault();
        if (state.playback.status === 'Playing') {
          state.pauseTrack();
        } else {
          state.resumeTrack();
        }
      } else if (key === 'l') {
        e.preventDefault();
        const currentTheaterDesign = useStore.getState().theaterModeDesign;
        if (useStore.getState().legacyUiMode || (currentTheaterDesign && currentTheaterDesign !== 'liquid')) {
          const order: TheaterModeDesign[] = ['stage', 'zen', 'studio', 'vinyl', 'poster', 'scope'];
          const cur = currentTheaterDesign || 'stage';
          const next = order[(order.indexOf(cur) + 1) % order.length];
          useStore.getState().setTheaterModeDesign(next);
          window.dispatchEvent(new CustomEvent('ui-toast', {
            detail: { message: `Fullscreen layout: ${THEATER_NAMES[next]}`, type: 'info' }
          }));
        }
      } else if (key === 'h') {
        e.preventDefault();
        const currentTheaterDesign = useStore.getState().theaterModeDesign;
        if (useStore.getState().legacyUiMode || (currentTheaterDesign && currentTheaterDesign !== 'liquid')) {
          const hudOrder: TheaterHudStyle[] = ['capsule', 'master', 'minimal', 'analog'];
          const curHud = useStore.getState().theaterHudStyle;
          const nextHud = hudOrder[(hudOrder.indexOf(curHud) + 1) % hudOrder.length];
          useStore.getState().setTheaterHudStyle(nextHud);
          window.dispatchEvent(new CustomEvent('ui-toast', {
            detail: { message: `Theater HUD: ${THEATER_HUD_NAMES[nextHud]}`, type: 'info' }
          }));
        }
      } else if (key === 'v') {
        e.preventDefault();
        const modes: ('baseline' | 'circle' | 'wave')[] = ['baseline', 'circle', 'wave'];
        setVizMode((prev: 'baseline' | 'circle' | 'wave') => {
          const nextIdx = (modes.indexOf(prev) + 1) % modes.length;
          return modes[nextIdx];
        });
      } else if (key === 't') {
        e.preventDefault();
        handleTranslate();
      } else if (key === 'r') {
        e.preventDefault();
        handleRomajiToggle();
      } else if (key === 'm') {
        e.preventDefault();
        if (!state.chromecast_connected) state.toggleMute();
      } else if (key === 's') {
        e.preventDefault();
        state.toggleShuffle();
      } else if (key === 'p') {
        e.preventDefault();
        state.toggleRepeat();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        state.seek(Math.max(0, state.playback.position_secs - 5));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const duration = state.currentTrack?.duration || 0;
        state.seek(Math.min(duration, state.playback.position_secs + 5));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const nextVol = Math.min(1, Math.round((state.playback.volume + 0.05) * 100) / 100);
        if (!state.chromecast_connected) state.setVolume(nextVol);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextVol = Math.max(0, Math.round((state.playback.volume - 0.05) * 100) / 100);
        if (!state.chromecast_connected) state.setVolume(nextVol);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setView, isQueueDrawerOpen, isSignalPathOpen]);

  // Autohide HUD timer: 3.0 seconds of inactivity
  useEffect(() => {
    const resetTimer = () => {
      setIsHUDHidden(false);
      if (activityTimer.current) {
        clearTimeout(activityTimer.current);
      }
      if (!isQueueDrawerOpen && !isSignalPathOpen && !isSecondarySettingsOpen) {
        activityTimer.current = window.setTimeout(() => {
          setIsHUDHidden(true);
        }, 3000);
      }
    };

    window.addEventListener('mousemove', resetTimer, { passive: true });
    window.addEventListener('pointermove', resetTimer, { passive: true });
    window.addEventListener('keydown', resetTimer);
    window.addEventListener('wheel', resetTimer, { passive: true });
    window.addEventListener('click', resetTimer);

    // Initial trigger
    resetTimer();

    return () => {
      window.removeEventListener('mousemove', resetTimer);
      window.removeEventListener('pointermove', resetTimer);
      window.removeEventListener('keydown', resetTimer);
      window.removeEventListener('wheel', resetTimer);
      window.removeEventListener('click', resetTimer);
      if (activityTimer.current) {
        clearTimeout(activityTimer.current);
      }
    };
  }, []);

  // Audio spectrum/DSD/Upsampler format badge computation
  const telemetryText = useMemo(() => {
    if (currentTrack?.format) {
      const fmtLower = currentTrack.format.toLowerCase();
      if (fmtLower.includes('dsf') || fmtLower.includes('dff') || fmtLower.includes('dsd')) {
        return `DSD · ${currentTrack.format.toUpperCase()}`;
      }
      const path = getAudioPathPresentation(playback);
      if (path.badge) return path.badge.label;
      if (dsp.upsample_rate > 0) {
        return `UPSAMPLE REQUESTED · ${dsp.upsample_rate / 1000}kHz`;
      }
      const upperFmt = currentTrack.format.toUpperCase();
      return upperFmt === 'YOUTUBE DIRECT' ? 'WEB STREAM' : upperFmt;
    }
    return 'STANDARD AUDIO';
  }, [currentTrack, playback, dsp.upsample_rate]);

  // Lyrics indexing & smooth scroll
  const activeIdx = useMemo(() => {
    if (!lyrics.length) return -1;
    const now = playbackPositionSecs + lyricOffset / 1000;
    let idx = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (lyrics[i].time_secs <= now) idx = i; else break;
    }
    return idx;
  }, [lyrics, playbackPositionSecs, lyricOffset]);

  useEffect(() => {
    if (lyricsDisplayMode === 'static' || !scrollRef.current || activeIdx === -1) return;
    const el = scrollRef.current.querySelector(`[data-idx="${activeIdx}"]`) as HTMLElement | null;
    if (el) {
      const container = scrollRef.current;
      const targetTop = el.offsetTop - (container.clientHeight / 2) + (el.clientHeight / 2);
      container.scrollTo({ top: targetTop, behavior: 'smooth' });
    }
  }, [activeIdx, theaterModeDesign, lyricsDisplayMode]);

  // Play/Pause handler
  const handlePlayPause = () => {
    if (playbackStatus === 'Playing') {
      pauseTrack();
    } else {
      resumeTrack();
    }
  };

  // Mute volume helper
  const handleMuteToggle = () => {
    if (!chromecastConnected) toggleMute();
  };

  // Romaji toggle handler
  const handleRomajiToggle = async () => {
    const s = useStore.getState();
    const hasRomaji = s.lyrics.some(l => l.romaji);
    if (!hasRomaji && s.lyrics.length > 0) {
      try {
        await s.getRomaji();
        s.setShowRomaji(true);
      } catch (err) {
        console.error("Failed to fetch Romaji:", err);
      }
    } else {
      s.setShowRomaji(!s.showRomaji);
    }
  };

  // Translate toggle handler
  const handleTranslate = async () => {
    const s = useStore.getState();
    const hasTranslation = s.lyrics.some(l => l.translation);
    if (!hasTranslation && s.lyrics.length > 0) {
      try {
        await s.translateLyrics();
        s.setShowTranslation(true);
      } catch (err) {
        console.error("Translation failed:", err);
      }
    } else {
      s.setShowTranslation(!s.showTranslation);
    }
  };

  // Safe track progress values
  const progressPercent = trackDuration > 0 ? (playbackPositionSecs / trackDuration) * 100 : 0;

  const waveformPeaks = useMemo(() => {
    return generateWaveformPeaks(currentTrack?.path || currentTrack?.title || 'aideo-fs', 60);
  }, [currentTrack?.path, currentTrack?.title]);

  // Simple formatting helper
  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs < 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <div className={`fullscreen-overlay ${isHUDHidden ? 'hud-hidden' : ''}`}>
      {/* Immersive backdrop visualizer or Motion Video Canvas */}
      {theaterModeDesign !== 'scope' && (
        canvasEnabled && !dsp.low_spec_mode && currentCanvas && (canvasMode === 'backdrop' || canvasMode === 'both') ? (
          <CanvasVideoPlayer
            canvas={currentCanvas}
            isPlaying={playbackStatus === 'Playing'}
            variant="backdrop"
          />
        ) : (
          <LiquidBackground />
        )
      )}

      {/* Floating Top Actions Bar */}
      <div className="fullscreen-top-bar">
        {/* Floating HUD Style Toggle */}
        <button
          className="fullscreen-layout-toggle fullscreen-hud-toggle"
          onClick={() => {
            const hudOrder: TheaterHudStyle[] = ['capsule', 'master', 'minimal', 'analog'];
            const nextHud = hudOrder[(hudOrder.indexOf(theaterHudStyle) + 1) % hudOrder.length];
            setTheaterHudStyle(nextHud);
            window.dispatchEvent(new CustomEvent('ui-toast', {
              detail: { message: `Theater HUD: ${THEATER_HUD_NAMES[nextHud]}`, type: 'info' }
            }));
          }}
          title={`HUD: ${THEATER_HUD_NAMES[theaterHudStyle]} (Click or press H to cycle style)`}
          style={isV2 ? { display: 'none' } : undefined}
        >
          <Sliders size={16} />
          <span>{THEATER_HUD_NAMES[theaterHudStyle]}</span>
        </button>

        {/* Floating Layout Toggle */}
        <button
          className="fullscreen-layout-toggle"
          onClick={() => {
            const order: TheaterModeDesign[] = ['stage', 'zen', 'studio', 'vinyl', 'poster', 'scope'];
            const next = order[(order.indexOf(theaterModeDesign || 'stage') + 1) % order.length];
            setTheaterModeDesign(next);
          }}
          title={`Current: ${THEATER_NAMES[theaterModeDesign || 'stage']} (Click or press L to change layout)`}
          style={isV2 ? { display: 'none' } : undefined}
        >
          <LayoutGrid size={16} />
          <span>{THEATER_NAMES[theaterModeDesign || 'stage']}</span>
        </button>

        {/* Discreet Secondary Settings Glass Pill */}
        <div style={{ position: 'relative' }}>
          <button
            className={`fullscreen-layout-toggle ${isSecondarySettingsOpen ? 'active' : ''}`}
            onClick={() => setIsSecondarySettingsOpen(prev => !prev)}
            title="Secondary settings & audio controls (...)"
            aria-label="Secondary settings"
            style={{ width: 44, height: 44, padding: 0, justifyContent: 'center', borderRadius: '50%' }}
          >
            <MoreHorizontal size={18} />
          </button>

          {isSecondarySettingsOpen && (
            <div
              className="liquid-glass v2-liquid-glass"
              style={{
                position: 'absolute',
                top: 52,
                right: 0,
                padding: '16px',
                borderRadius: 20,
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                zIndex: 200,
                minWidth: 260,
                boxShadow: '0 20px 48px rgba(0,0,0,0.6)',
              }}
            >
              {/* Secondary Control 1: Lyric Timing Offset (–100ms / reset / +100ms) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: 0.8 }}>
                  Lyric Sync Offset
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(255, 255, 255, 0.06)', borderRadius: 10, padding: 4 }}>
                  <button
                    onClick={() => adjustLyricOffset(-100)}
                    style={{ flex: 1, padding: '6px 8px', borderRadius: 8, border: 'none', background: 'rgba(255, 255, 255, 0.08)', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                    title="Lyrics 100ms earlier"
                  >
                    –100ms
                  </button>
                  <button
                    onClick={() => setLyricOffset(0)}
                    style={{ flex: 1, padding: '6px 8px', borderRadius: 8, border: 'none', background: 'transparent', color: lyricOffset !== 0 ? (accentColor || '#22d3ee') : 'var(--text-dim)', fontSize: 11, cursor: 'pointer', fontWeight: 800 }}
                    title="Click to reset offset to 0ms"
                  >
                    {lyricOffset > 0 ? `+${lyricOffset}` : lyricOffset}ms
                  </button>
                  <button
                    onClick={() => adjustLyricOffset(100)}
                    style={{ flex: 1, padding: '6px 8px', borderRadius: 8, border: 'none', background: 'rgba(255, 255, 255, 0.08)', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                    title="Lyrics 100ms later"
                  >
                    +100ms
                  </button>
                </div>
              </div>

              {/* Secondary Control 2: Pitch & Playback Speed */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: 0.8 }}>
                  Playback Speed
                </span>
                <div style={{ display: 'flex', gap: 4, background: 'rgba(255, 255, 255, 0.06)', borderRadius: 10, padding: 4 }}>
                  {[0.8, 1.0, 1.25, 1.5].map(rate => (
                    <button
                      key={rate}
                      onClick={() => setPlaybackRate(rate)}
                      style={{
                        flex: 1,
                        padding: '6px 6px',
                        borderRadius: 8,
                        border: 'none',
                        background: Math.abs(playbackRate - rate) < 0.05 ? (accentColor || '#22d3ee') : 'transparent',
                        color: Math.abs(playbackRate - rate) < 0.05 ? '#000000' : 'var(--text-dim)',
                        fontSize: 11,
                        fontWeight: 800,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {rate}x
                    </button>
                  ))}
                </div>
              </div>

              {/* Secondary Control 3: Theater Layout Switcher */}
              <button
                className="fullscreen-layout-toggle"
                style={{ width: '100%', justifyContent: 'flex-start' }}
                onClick={() => {
                  const order: TheaterModeDesign[] = ['liquid', 'stage', 'zen', 'studio', 'vinyl', 'poster', 'scope'];
                  const cur = theaterModeDesign || 'liquid';
                  const next = order[(order.indexOf(cur) + 1) % order.length];
                  setTheaterModeDesign(next);
                  window.dispatchEvent(new CustomEvent('ui-toast', {
                    detail: { message: `Layout: ${THEATER_NAMES[next]}`, type: 'info' }
                  }));
                }}
                title="Switch Theater Layout"
              >
                <LayoutGrid size={16} />
                <span>Layout: {THEATER_NAMES[theaterModeDesign || 'liquid']}</span>
              </button>

              {/* Floating Canvas Mode Toggle */}
              <button
                className="fullscreen-layout-toggle fullscreen-canvas-toggle"
                style={{ width: '100%', justifyContent: 'flex-start' }}
                onClick={() => {
                  cycleCanvasMode();
                  const modes: Record<CanvasMode, string> = {
                    artwork: 'Artwork Only',
                    backdrop: 'Backdrop Only',
                    both: 'Artwork & Backdrop',
                    off: 'Disabled',
                  };
                  const nextMode: CanvasMode = (['artwork', 'backdrop', 'both', 'off'] as CanvasMode[])[
                    ((['artwork', 'backdrop', 'both', 'off'] as CanvasMode[]).indexOf(canvasMode) + 1) % 4
                  ];
                  window.dispatchEvent(new CustomEvent('ui-toast', {
                    detail: { message: `Theater Canvas: ${modes[nextMode]}`, type: 'info' }
                  }));
                }}
                title={`Motion Canvas: ${canvasMode.toUpperCase()} (Click to cycle mode)`}
              >
                <Tv2 size={16} />
                <span>Canvas: {canvasMode === 'off' ? 'Off' : canvasMode.charAt(0).toUpperCase() + canvasMode.slice(1)}</span>
              </button>

              {/* Visualizer Mode Toggle */}
              <button
                className="fullscreen-layout-toggle"
                style={{ width: '100%', justifyContent: 'flex-start' }}
                onClick={() => {
                  const modes: ('baseline' | 'circle' | 'wave')[] = ['baseline', 'circle', 'wave'];
                  const nextIdx = (modes.indexOf(vizMode) + 1) % modes.length;
                  setVizMode(modes[nextIdx]);
                }}
                title={`Visualizer: ${vizMode.toUpperCase()}`}
              >
                <Activity size={16} />
                <span>Visualizer: {vizMode.toUpperCase()}</span>
              </button>

              {/* Liquid Backdrop Toggle */}
              <button
                className="fullscreen-layout-toggle"
                style={{ width: '100%', justifyContent: 'flex-start' }}
                onClick={toggleLiquidBackground}
                title={liquidBackgroundEnabled ? 'Disable animated background' : 'Enable animated background'}
              >
                <Sparkles size={16} />
                <span>Mesh Bg: {liquidBackgroundEnabled ? 'On' : 'Off'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Floating Exit Button */}
        <button
          className="fullscreen-exit-btn"
          onClick={() => setView('nowplaying')}
          title="Exit Fullscreen Mode"
        >
          <X size={20} />
        </button>
      </div>

      {/* Main Content Pane */}
      <TheaterLayoutSwitch
        design={(theaterModeDesign === 'liquid' || (!legacyUiMode && !theaterModeDesign)) ? 'liquid' : (theaterModeDesign || 'stage')}
        currentTrack={currentTrack}
        effectiveCover={effectiveCover}
        playbackCurrentTrack={playbackCurrentTrack}
        lyrics={lyrics}
        lyricStatus={lyricStatus}
        lyricsDisplayMode={lyricsDisplayMode}
        activeIdx={activeIdx}
        playbackPositionSecs={playbackPositionSecs}
        playbackStatus={playbackStatus}
        lyricOffset={lyricOffset}
        showRomaji={showRomaji}
        showTranslation={showTranslation}
        accentColor={accentColor}
        telemetryText={telemetryText}
        albumArtFit={albumArtFit}
        vizMode={vizMode}
        seek={seek}
        scrollRef={scrollRef}
        lowSpecMode={dsp.low_spec_mode}
        canvas={canvasEnabled ? currentCanvas : null}
        canvasMode={canvasMode}
        isInactive={isHUDHidden}
      />

      {/* Sharp Glowing Neon Visualizer Baseline / Wave */}
      {vizMode !== 'circle' && theaterModeDesign !== 'scope' && (
        <div className="fullscreen-visualizer-container">
          <Visualizer mode={vizMode} />
        </div>
      )}

      {/* Floating Premium Playback HUD */}
      <div ref={hudRef} className={`fullscreen-hud hud-${theaterHudStyle}`}>
        {/* Master Deck Hardware Screws */}
        {theaterHudStyle === 'master' && (
          <>
            <div className="hud-master-screw top-left" aria-hidden="true" />
            <div className="hud-master-screw top-right" aria-hidden="true" />
            <div className="hud-master-screw bottom-left" aria-hidden="true" />
            <div className="hud-master-screw bottom-right" aria-hidden="true" />
          </>
        )}

        {/* Progress Bar & Durations */}
        <div className="fullscreen-hud-progress-wrap">
          <span className="fullscreen-hud-time">{formatTime(playbackPositionSecs)}</span>
          <div style={{ flex: 1, position: 'relative', height: 24, display: 'flex', alignItems: 'center' }}>
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', gap: 2, pointerEvents: 'none', padding: '0 2px' }}>
              {waveformPeaks.map((peak, idx) => {
                const barPct = (idx / waveformPeaks.length) * 100;
                const isPlayed = barPct <= progressPercent;
                return (
                  <div
                    key={idx}
                    style={{
                      flex: 1,
                      height: `${Math.max(15, peak * 100)}%`,
                      backgroundColor: isPlayed ? accentColor : 'rgba(255, 255, 255, 0.15)',
                      borderRadius: 1,
                      transition: 'background-color 0.1s ease'
                    }}
                  />
                );
              })}
            </div>
            <input
              type="range"
              min={0}
              max={trackDuration || 100}
              step={0.1}
              value={playbackPositionSecs}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                seek(val);
              }}
              className="fullscreen-hud-progress-bar"
              style={{
                background: 'transparent',
                zIndex: 2,
                opacity: 0,
                position: 'relative'
              }}
            />
          </div>
          <span className="fullscreen-hud-time">{formatTime(trackDuration)}</span>
        </div>

        {/* HUD Controls Row */}
        <div className="fullscreen-hud-controls">
          {/* Left info snippet & telemetry button */}
          <div className="fullscreen-hud-left">
            <button
              className="fullscreen-telemetry-btn"
              onClick={() => setIsSignalPathOpen(true)}
              title="Inspect Audio Signal Path & Telemetry (I)"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                padding: '6px 12px',
                borderRadius: 20,
                color: '#ffffff',
                fontSize: 12,
                cursor: 'pointer',
                maxWidth: 200,
                minWidth: 0,
                flexShrink: 1,
                transition: 'all 0.2s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)';
                e.currentTarget.style.borderColor = accentColor;
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
                e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
              }}
            >
              <span className="fullscreen-telemetry-dot" style={{ backgroundColor: accentColor, flexShrink: 0 }}></span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{telemetryText}</span>
            </button>

            {theaterHudStyle === 'master' && (
              <div className="hud-master-led-meter" title="Playback status">
                <span className={`hud-meter-dot green ${playbackStatus === 'Playing' ? 'lit' : ''}`} />
                <span className={`hud-meter-dot green ${playbackStatus === 'Playing' ? 'lit' : ''}`} />
                <span className={`hud-meter-dot green ${playbackStatus === 'Playing' ? 'lit' : ''}`} />
                <span className={`hud-meter-dot yellow ${playbackStatus === 'Playing' && playbackVolume > 0.35 ? 'lit' : ''}`} />
                <span className={`hud-meter-dot yellow ${playbackStatus === 'Playing' && playbackVolume > 0.7 ? 'lit' : ''}`} />
                <span className={`hud-meter-dot red ${playbackStatus === 'Playing' && playbackVolume > 0.9 ? 'lit' : ''}`} />
              </div>
            )}

            {theaterHudStyle === 'analog' && (
              <div className="hud-analog-tube-badge" title="Analog-style controls">
                <span className="hud-analog-tube-glow" />
                <span className="hud-analog-badge-text">PLAYBACK</span>
              </div>
            )}

            {currentTrack && (
              <button
                className={`fullscreen-hud-btn fullscreen-love-btn ${currentTrack.loved === 1 ? 'loved' : ''}`}
                onClick={() => toggleLoveTrack(currentTrack.path, currentTrack)}
                title={currentTrack.loved === 1 ? "Remove from Loved Tracks" : "Add to Loved Tracks"}
                aria-label={currentTrack.loved === 1 ? "Remove from Loved Tracks" : "Add to Loved Tracks"}
              >
                <Heart size={18} fill={currentTrack.loved === 1 ? '#ef4444' : 'transparent'} />
              </button>
            )}
          </div>

          {/* Central Playback buttons */}
          <div className="fullscreen-hud-center">
            <button
              className={`fullscreen-hud-btn fullscreen-hud-btn-sub ${shuffle ? 'active' : ''}`}
              onClick={toggleShuffle}
              title={`Shuffle: ${shuffle ? 'On' : 'Off'} (S)`}
              aria-label={`Shuffle: ${shuffle ? 'On' : 'Off'}`}
            >
              <Shuffle size={18} />
            </button>

            <button className="fullscreen-hud-btn" onClick={playPrev} title="Previous Track" aria-label="Previous Track">
              <SkipBack size={22} fill="currentColor" />
            </button>

            <button
              className="fullscreen-hud-btn fullscreen-hud-btn-play"
              onClick={handlePlayPause}
              title={playbackIsBuffering ? 'Buffering stream...' : playbackStatus === 'Playing' ? 'Pause (Space)' : 'Play (Space)'}
              aria-label={playbackIsBuffering ? 'Buffering stream' : playbackStatus === 'Playing' ? 'Pause' : 'Play'}
            >
              {playbackIsBuffering ? (
                <Loader2 size={24} className="animate-spin" />
              ) : playbackStatus === 'Playing' ? (
                <Pause size={24} fill="currentColor" />
              ) : (
                <Play size={24} fill="currentColor" style={{ marginLeft: 3 }} />
              )}
            </button>

            <button className="fullscreen-hud-btn" onClick={playNext} title="Next Track" aria-label="Next Track">
              <SkipForward size={22} fill="currentColor" />
            </button>

            <button
              className={`fullscreen-hud-btn fullscreen-hud-btn-sub ${repeat !== 'none' ? 'active' : ''}`}
              onClick={toggleRepeat}
              title={`Repeat: ${repeat === 'none' ? 'Off' : repeat === 'all' ? 'All' : 'One'} (P)`}
              aria-label={`Repeat: ${repeat === 'none' ? 'Off' : repeat === 'all' ? 'All' : 'One'}`}
            >
              {repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
            </button>

            <button
              className={`fullscreen-hud-btn fullscreen-hud-btn-sub ${autoplayEnabled ? 'active' : ''}`}
              onClick={toggleAutoplay}
              title={`Endless Radio Autoplay: ${autoplayEnabled ? 'On' : 'Off'}`}
              aria-label={`Endless Radio Autoplay: ${autoplayEnabled ? 'On' : 'Off'}`}
            >
              <InfinityIcon size={18} />
            </button>
          </div>

          {/* Right utility buttons */}
          <div className="fullscreen-hud-right">
            {/* Display Mode Toggle */}
            <button
              className={`fullscreen-hud-btn ${lyricsDisplayMode === 'karaoke' ? 'active' : ''}`}
              onClick={() => {
                const nextMode: LyricsDisplayMode =
                  lyricsDisplayMode === 'karaoke' ? 'line_sync' :
                  lyricsDisplayMode === 'line_sync' ? 'static' : 'karaoke';
                setLyricsDisplayMode(nextMode);
              }}
              title={`Display Mode: ${lyricsDisplayMode === 'karaoke' ? '🎤 Karaoke (Word-by-word wipe)' : lyricsDisplayMode === 'line_sync' ? '⏱️ Line Sync (Smooth highlight)' : '📄 Static Text (Plain reading)'} (Click to switch)`}
            >
              {lyricsDisplayMode === 'karaoke' && <Mic size={18} />}
              {lyricsDisplayMode === 'line_sync' && <AlignLeft size={18} />}
              {lyricsDisplayMode === 'static' && <FileText size={18} />}
            </button>

            {/* Romaji Characters Toggle */}
            <button
              className={`fullscreen-hud-btn ${showRomaji ? 'active' : ''}`}
              onClick={handleRomajiToggle}
              disabled={isTranslating}
              title={isTranslating ? 'Translating...' : showRomaji ? 'Hide Romaji Characters' : 'Show Romaji Characters'}
            >
              <Type size={18} />
            </button>

            {/* Translation Action Toggle */}
            <button
              className={`fullscreen-hud-btn ${showTranslation ? 'active' : ''}`}
              onClick={handleTranslate}
              disabled={isTranslating}
              title={isTranslating ? 'Translating...' : showTranslation ? 'Hide Translation' : 'Translate Lyrics'}
            >
              <Languages size={18} />
            </button>

            {/* Visualizer Mode Toggle */}
            <button
              className="fullscreen-hud-btn"
              onClick={() => {
                const modes: ('baseline' | 'circle' | 'wave')[] = ['baseline', 'circle', 'wave'];
                const nextIdx = (modes.indexOf(vizMode) + 1) % modes.length;
                setVizMode(modes[nextIdx]);
              }}
              title={`Switch Visualizer Mode (Current: ${vizMode.toUpperCase()})`}
            >
              <Activity size={18} style={{ color: vizMode !== 'baseline' ? 'var(--accent)' : 'inherit' }} />
            </button>

            {/* Liquid Backdrop Toggle */}
            <button
              className={`fullscreen-hud-btn ${liquidBackgroundEnabled ? 'active' : ''}`}
              onClick={toggleLiquidBackground}
              title={liquidBackgroundEnabled ? 'Disable animated background' : 'Enable animated background'}
            >
              <Sparkles size={18} />
            </button>

            {/* Volume slider */}
            <div className="fullscreen-hud-volume-wrap">
              <button className="fullscreen-hud-btn" onClick={handleMuteToggle} disabled={chromecastConnected} title={chromecastConnected ? 'Cast receiver volume unavailable' : 'Mute/Unmute'}>
                {isMuted || playbackVolume === 0 ? <VolumeX size={20} /> : <Volume2 size={20} />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                disabled={chromecastConnected}
                value={isMuted ? 0 : playbackVolume}
                onChange={(e) => {
                  const vol = parseFloat(e.target.value);
                  setVolume(vol);
                }}
                className="fullscreen-hud-volume-slider"
                style={{
                  background: `linear-gradient(to right, ${accentColor} ${(isMuted ? 0 : playbackVolume) * 100}%, rgba(255, 255, 255, 0.15) ${(isMuted ? 0 : playbackVolume) * 100}%)`
                }}
              />
              {chromecastConnected && <span title="Cast receiver volume unavailable">Cast volume unavailable</span>}
            </div>

            {/* Up Next Queue Drawer Toggle */}
            <button
              className={`fullscreen-hud-btn ${isQueueDrawerOpen ? 'active' : ''}`}
              onClick={() => setIsQueueDrawerOpen(prev => !prev)}
              title="Up Next Queue (Q)"
              style={{ position: 'relative' }}
            >
              <ListMusic size={18} />
              {queue.length > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: -4,
                    right: -6,
                    minWidth: 16,
                    height: 16,
                    padding: '0 4px',
                    borderRadius: 8,
                    fontSize: 9,
                    fontWeight: 700,
                    backgroundColor: accentColor,
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    lineHeight: 1,
                    border: '1.5px solid rgba(14, 14, 22, 0.9)',
                    boxShadow: '0 2px 6px rgba(0, 0, 0, 0.4)',
                    pointerEvents: 'none',
                    zIndex: 3,
                  }}
                >
                  {queue.length > 99 ? '99+' : queue.length}
                </span>
              )}
            </button>

            {/* Native OS Fullscreen Toggle */}
            <button
              className="fullscreen-hud-btn"
              onClick={async () => {
                const appWindow = getCurrentWindow();
                const isFS = await appWindow.isFullscreen();
                await appWindow.setFullscreen(!isFS);
                setIsNativeFullscreen(!isFS);
              }}
              title="Toggle Native OS Fullscreen"
            >
              {isNativeFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
          </div>
        </div>
      </div>

      {/* Up Next Queue Drawer */}
      <TheaterQueueDrawer
        isOpen={isQueueDrawerOpen}
        onClose={() => setIsQueueDrawerOpen(false)}
      />

      {/* Audio Signal Path & Telemetry Inspector */}
      <TheaterSignalPathModal
        isOpen={isSignalPathOpen}
        onClose={() => setIsSignalPathOpen(false)}
      />
    </div>
  );
}
