import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import { useShallow } from 'zustand/react/shallow';
import { motion } from 'framer-motion';
import { 
  SkipBack, SkipForward, Play, Pause, Square, Shuffle, Repeat, Repeat1, 
  Volume2, Volume1, VolumeX, SlidersHorizontal, ListMusic, Activity, 
  Infinity as InfinityIcon, Maximize2, Minimize2, Heart, ThumbsDown, Tv2,
  Disc, Sparkles, Loader2, Mic2, X
} from 'lucide-react';
import defaultCover from '../assets/default_cover.png';
import { CastSelector } from './CastSelector';
import { fmt, parseDuration, baseName, getStreamName, isRadioStream } from '../utils';
import { generateWaveformPeaks } from '../utils/waveform';
import { getAudioPathPresentation } from '../utils/audioPath';
import type { LyricLine } from '../store/types';
import { TheaterSignalPathModal } from './theater/TheaterSignalPathModal';

function PlayerBarLyricPreview({
  lyrics,
  lyricOffset,
  className,
  onClick,
  icon,
}: {
  lyrics: LyricLine[];
  lyricOffset: number;
  className?: string;
  onClick?: () => void;
  icon?: React.ReactNode;
}) {
  const positionSecs = useStore((s) => s.playback.position_secs);
  const activeLyric = useMemo(() => {
    if (!lyrics.length) return null;
    const now = positionSecs + lyricOffset / 1000;
    let current = null;
    for (let i = 0; i < lyrics.length; i++) {
      if (lyrics[i].time_secs <= now) current = lyrics[i];
    }
    return current;
  }, [lyrics, positionSecs, lyricOffset]);

  if (!activeLyric) return null;
  return (
    <div className={className} onClick={onClick}>
      {icon}
      <span>{activeLyric.text}</span>
    </div>
  );
}


function PlayerBarCurrentTime() {
  const positionSecs = useStore((s) => s.playback.position_secs);
  return (
    <span className="timecode" style={{ fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)", fontSize: 11, color: 'var(--text-dim)', fontVariantNumeric: 'tabular-nums', minWidth: 34, textAlign: 'right' }}>
      {fmt(positionSecs)}
    </span>
  );
}

function PlayerBarCapsuleScrubber({
  duration,
  isLive,
  onSeek,
  inline,
}: {
  duration: number;
  isLive: boolean;
  onSeek: (secs: number) => void;
  inline?: boolean;
}) {
  const positionSecs = useStore((s) => s.playback.position_secs);
  const pct = duration > 0 ? Math.min(100, Math.max(0, (positionSecs / duration) * 100)) : 0;
  const [hoverPct, setHoverPct] = useState<number | null>(null);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isLive || duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(clickPct * duration);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isLive || duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverPct(p);
  };

  return (
    <div
      className={`pb-capsule-scrubber-wrap ${inline ? 'pb-capsule-scrubber-inline' : ''}`}
      onClick={handleSeek}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setHoverPct(null)}
      title={isLive ? "Live stream" : "Seek"}
    >
      <div className="pb-capsule-scrubber-track">
        <div
          className="pb-capsule-scrubber-fill"
          style={{ width: isLive ? '100%' : `${pct}%` }}
        />
        {hoverPct !== null && !isLive && (
          <div
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: `${hoverPct * 100}%`,
              width: 2,
              background: 'rgba(255, 255, 255, 0.85)',
            }}
          />
        )}
      </div>
      {!isLive && (
        <div
          className="pb-capsule-scrubber-thumb"
          style={{ left: `${pct}%` }}
        />
      )}
    </div>
  );
}

function FloatingSeekRow({
  duration,
  isLive,
  onSeek,
}: {
  duration: number;
  isLive: boolean;
  onSeek: (pct: number) => void;
}) {
  const positionSecs = useStore((s) => s.playback.position_secs);
  const pct = duration > 0 ? (positionSecs / duration) * 100 : 0;
  const [hoverSeekPct, setHoverSeekPct] = useState<number | null>(null);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(clickPct * duration);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverSeekPct(p);
  };

  return (
    <div className="floating-seek-row">
      <span className="floating-time-num" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(positionSecs)}</span>
      <div 
        className="floating-progress-track"
        onClick={handleSeek}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverSeekPct(null)}
      >
        <div className="floating-progress-fill" style={{ width: `${pct}%` }} />
        {hoverSeekPct !== null && (
          <div className="floating-hover-indicator" style={{ left: `${hoverSeekPct * 100}%` }} />
        )}
      </div>
      <span className="floating-time-num" style={{ fontVariantNumeric: 'tabular-nums' }}>{isLive ? 'LIVE' : fmt(duration)}</span>
    </div>
  );
}

function WaveformStudioTimeDisplay({ duration, isLive }: { duration: number; isLive: boolean }) {
  const positionSecs = useStore((s) => s.playback.position_secs);
  return (
    <div className="studio-time-display">
      <span className="studio-time-current" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(positionSecs)}</span>
      <span className="studio-time-sep">/</span>
      <span className="studio-time-total" style={{ fontVariantNumeric: 'tabular-nums' }}>{isLive ? 'LIVE' : fmt(duration)}</span>
    </div>
  );
}

function WaveformDeckTopScrubber({
  duration,
  waveformPeaks,
  onSeek,
}: {
  duration: number;
  waveformPeaks: number[];
  onSeek: (pct: number) => void;
}) {
  const positionSecs = useStore((s) => s.playback.position_secs);
  const pct = duration > 0 ? (positionSecs / duration) * 100 : 0;
  const [hoverSeekPct, setHoverSeekPct] = useState<number | null>(null);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(clickPct * duration);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverSeekPct(p);
  };

  return (
    <div 
      className="waveform-deck-top"
      onClick={handleSeek}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setHoverSeekPct(null)}
      title="Seek in waveform"
    >
      {waveformPeaks.length > 0 ? (
        <div className="waveform-full-bars">
          {waveformPeaks.map((peak, idx) => {
            const barPct = (idx / waveformPeaks.length) * 100;
            const isPlayed = barPct <= pct;
            const isHovered = hoverSeekPct !== null && barPct <= hoverSeekPct * 100;
            return (
              <div
                key={idx}
                className="waveform-peak-bar"
                style={{
                  height: `${Math.max(18, peak * 100)}%`,
                  background: isPlayed 
                    ? 'linear-gradient(180deg, var(--art-primary, var(--accent)), rgba(var(--accent-rgb), 0.7))' 
                    : isHovered 
                    ? 'var(--wave-hover)' 
                    : 'var(--wave-idle)',
                  boxShadow: isPlayed ? '0 0 6px rgba(var(--accent-rgb), 0.35)' : 'none'
                }}
              />
            );
          })}
        </div>
      ) : (
        <div className="waveform-flat-line" />
      )}
      <div className="waveform-cursor-line" style={{ left: `${pct}%` }} />
      {hoverSeekPct !== null && (
        <div className="waveform-hover-tag" style={{ left: `${hoverSeekPct * 100}%` }}>
          {fmt(hoverSeekPct * duration)}
        </div>
      )}
    </div>
  );
}

function MinimalHairlineScrubber({ duration, onSeek }: { duration: number; onSeek: (pct: number) => void }) {
  const positionSecs = useStore((s) => s.playback.position_secs);
  const pct = duration > 0 ? (positionSecs / duration) * 100 : 0;
  const [hoverSeekPct, setHoverSeekPct] = useState<number | null>(null);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(clickPct * duration);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverSeekPct(p);
  };

  return (
    <div 
      className="minimal-hairline-scrubber"
      onClick={handleSeek}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setHoverSeekPct(null)}
      title="Scrub Track"
    >
      <div className="minimal-hairline-fill" style={{ width: `${pct}%` }} />
      {hoverSeekPct !== null && (
        <div className="minimal-hairline-hover" style={{ left: `${hoverSeekPct * 100}%` }} />
      )}
    </div>
  );
}

function MinimalTimeReadout({ duration, isLive }: { duration: number; isLive: boolean }) {
  const positionSecs = useStore((s) => s.playback.position_secs);
  return (
    <div className="minimal-time-readout" style={{ fontVariantNumeric: 'tabular-nums' }}>
      <span>{fmt(positionSecs)}</span>
      <span style={{ opacity: 0.4 }}>/</span>
      <span>{isLive ? 'LIVE' : fmt(duration)}</span>
    </div>
  );
}

function VinylProgressRow({ duration, isLive, onSeek }: { duration: number; isLive: boolean; onSeek: (pct: number) => void }) {
  const positionSecs = useStore((s) => s.playback.position_secs);
  const pct = duration > 0 ? (positionSecs / duration) * 100 : 0;
  const [hoverSeekPct, setHoverSeekPct] = useState<number | null>(null);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(clickPct * duration);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverSeekPct(p);
  };

  return (
    <div className="vinyl-progress-row">
      <span className="vinyl-amber-time" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(positionSecs)}</span>
      <div className="vinyl-prog-track" onClick={handleSeek} onMouseMove={handleMouseMove} onMouseLeave={() => setHoverSeekPct(null)} title="Scrub Track">
        <div className="vinyl-prog-grooves">
          {Array.from({ length: 32 }).map((_, i) => (
            <div key={i} className="vinyl-tick" style={{ opacity: (i / 32) * 100 <= pct ? 0.9 : 0.25 }} />
          ))}
        </div>
        <div className="vinyl-prog-fill" style={{ width: `${pct}%` }} />
        {hoverSeekPct !== null && (
          <div className="vinyl-prog-hover" style={{ left: `${hoverSeekPct * 100}%` }} />
        )}
      </div>
      <span className="vinyl-amber-time" style={{ fontVariantNumeric: 'tabular-nums' }}>{isLive ? 'LIVE' : fmt(duration)}</span>
    </div>
  );
}

function ClassicProgressRow({
  duration,
  isLive,
  waveformPeaks,
  onSeek,
}: {
  duration: number;
  isLive: boolean;
  waveformPeaks: number[];
  onSeek: (pct: number) => void;
}) {
  const positionSecs = useStore((s) => s.playback.position_secs);
  const pct = duration > 0 ? (positionSecs / duration) * 100 : 0;

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(clickPct * duration);
  };

  return (
    <div className="progress-row">
      <span className="prog-time" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(positionSecs)}</span>
      {isLive ? (
        <div className="prog-track stream-active">
          <motion.div 
            className="stream-progress-fill"
            animate={{ x: ['-100%', '100%'] }}
            transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
          />
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, fontWeight: 800, letterSpacing: 2, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
            Streaming Live
          </div>
        </div>
      ) : (
        <div className="prog-track" onClick={handleSeek} style={{ position: 'relative', overflow: 'hidden' }}>
          {waveformPeaks.length > 0 ? (
            <div className="waveform-bar-container" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', gap: 2, padding: '0 4px', pointerEvents: 'none', zIndex: 1 }}>
              {waveformPeaks.map((peak, idx) => {
                const barPct = (idx / waveformPeaks.length) * 100;
                const isPlayed = barPct <= pct;
                return (
                  <div
                    key={idx}
                    style={{
                      flex: 1,
                      height: `${Math.max(25, peak * 100)}%`,
                      background: isPlayed ? 'var(--accent)' : 'var(--wave-idle)',
                      borderRadius: 1,
                      transition: 'background 0.1s ease',
                    }}
                  />
                );
              })}
            </div>
          ) : (
            <div style={{ position: 'absolute', inset: 0, background: 'var(--wave-idle)' }} />
          )}
          <div className="prog-fill" style={{ width: `${pct}%`, opacity: 0.25 }} />
        </div>
      )}
      <span className="prog-time" style={{ fontVariantNumeric: 'tabular-nums' }}>{isLive ? 'LIVE' : fmt(duration)}</span>
    </div>
  );
}

export function PlayerBar() {
  const {
    view, isMuted, toggleMute, coverArt, lyrics, lyricOffset,
    pauseTrack, resumeTrack, stopTrack, setVolume, seek, setView,
    playNext, playPrev, shuffle, toggleShuffle, repeat, toggleRepeat,
    dsp, currentTrack, showQueue, toggleQueue, toggleControlCenter,
    autoplayEnabled, toggleAutoplay, toggleLoveTrack, toggleDislikeTrack,
    setMiniPlayerMode, desktopLyricsOpen, toggleDesktopLyrics,
    desktopLyricsLocked, toggleDesktopLyricsLocked,
    legacyUiMode,
    uiVersion,
    playerBarDesign,
    playbackStatus,
    playbackCurrentTrack,
    playbackIsBuffering,
    playbackVolume,
    playbackEffectiveAudioPath,
  } = useStore(useShallow(s => ({
    view: s.view,
    isMuted: s.isMuted,
    toggleMute: s.toggleMute,
    coverArt: s.coverArt,
    lyrics: s.lyrics,
    lyricOffset: s.lyricOffset,
    pauseTrack: s.pauseTrack,
    resumeTrack: s.resumeTrack,
    stopTrack: s.stopTrack,
    setVolume: s.setVolume,
    seek: s.seek,
    setView: s.setView,
    playNext: s.playNext,
    playPrev: s.playPrev,
    shuffle: s.shuffle,
    toggleShuffle: s.toggleShuffle,
    repeat: s.repeat,
    toggleRepeat: s.toggleRepeat,
    dsp: s.dsp,
    currentTrack: s.currentTrack,
    showQueue: s.showQueue,
    toggleQueue: s.toggleQueue,
    toggleControlCenter: s.toggleControlCenter,
    autoplayEnabled: s.autoplayEnabled,
    toggleAutoplay: s.toggleAutoplay,
    toggleLoveTrack: s.toggleLoveTrack,
    toggleDislikeTrack: s.toggleDislikeTrack,
    setMiniPlayerMode: s.setMiniPlayerMode,
    desktopLyricsOpen: s.desktopLyricsOpen,
    toggleDesktopLyrics: s.toggleDesktopLyrics,
    desktopLyricsLocked: s.desktopLyricsLocked,
    toggleDesktopLyricsLocked: s.toggleDesktopLyricsLocked,
    legacyUiMode: s.legacyUiMode,
    uiVersion: s.uiVersion,
    playerBarDesign: s.playerBarDesign,
    playbackStatus: s.playback.status,
    playbackCurrentTrack: s.playback.current_track,
    playbackIsBuffering: s.playback.is_buffering,
    playbackVolume: s.playback.volume,
    playbackEffectiveAudioPath: s.playback.effective_audio_path,
  })));

  const [showSignalPathModal, setShowSignalPathModal] = useState(false);

  const audioPathPresentation = getAudioPathPresentation({
    effective_audio_path: playbackEffectiveAudioPath,
    status: playbackStatus,
  } as any);

  const current = currentTrack;
  const duration = current?.duration || (current?.duration_raw ? parseDuration(current.duration_raw) : 0);
  const isPlaying = playbackStatus === 'Playing';
  const isBuffering = Boolean(playbackIsBuffering);
  const effectiveCover = coverArt || current?.cover_url || defaultCover;

  const waveformPeaks = useMemo(() => {
    const barCount = playerBarDesign === 'waveform' ? 64 : 48;
    return generateWaveformPeaks(current?.path || current?.title || 'aideo', barCount);
  }, [current?.path, current?.title, playerBarDesign]);

  const trackTitle = current?.title || (playbackCurrentTrack?.startsWith('http') ? getStreamName(playbackCurrentTrack) : baseName(playbackCurrentTrack)) || 'No Media Loaded';
  const trackArtist = current?.artist || (playbackCurrentTrack?.startsWith('http') ? 'Online Stream' : '—');
  const isLive = isRadioStream(current, playbackCurrentTrack, duration);

  const losslessPillText = useMemo(() => {
    if (audioPathPresentation.isBitPerfect) return 'BIT-PERFECT';
    if (current?.format) {
      const fmtUpper = current.format.toUpperCase() === 'YOUTUBE DIRECT' ? 'STREAM' : current.format.toUpperCase();
      const rawRate = audioPathPresentation.outputRate > 0 ? audioPathPresentation.outputRate : ((current as any)?.sample_rate || 0);
      const rateStr = rawRate > 0 ? `${Math.round(rawRate / 1000)}` : '';
      const bitDepth = (current as any)?.bit_depth || (current as any)?.bits_per_sample;
      const bitsStr = bitDepth ? `${bitDepth}` : '';
      if (bitsStr && rateStr) return `${bitsStr}/${rateStr} ${fmtUpper}`;
      if (rateStr) return `${rateStr}k ${fmtUpper}`;
      return fmtUpper;
    }
    if (audioPathPresentation.badge?.label) return audioPathPresentation.badge.label;
    return 'LOSSLESS';
  }, [audioPathPresentation, current]);

  // Render Quality Tag Helper
  const renderQualityTag = () => {
    if (!current?.format) return null;
    const fmtLower = current.format.toLowerCase();
    const isHighRes = fmtLower === 'flac' || fmtLower === 'wav';
    const isDsd = fmtLower.includes('dsf') || fmtLower.includes('dff') || fmtLower.includes('dsd');
    const isDolby = fmtLower.includes('dolby') || fmtLower.includes('atmos');

    return (
      <span 
        className={`quality-tag ${isHighRes ? 'high-res' : ''} ${isDsd ? 'dsd-gold' : ''} ${isDolby ? 'dolby-atmos' : ''}`}
        style={{ 
          fontSize: 8, 
          padding: '1px 5px', 
          flexShrink: 0,
          background: isDsd
            ? 'linear-gradient(135deg, #FFE082, #FFB300, #FF8F00)'
            : undefined,
          boxShadow: isDsd
            ? '0 0 10px rgba(255, 179, 0, 0.45)'
            : undefined,
          border: isDsd
            ? '1px solid rgba(255, 224, 130, 0.4)'
            : undefined,
          color: isDsd ? '#0a0a0f' : undefined,
          fontWeight: isDsd ? 800 : undefined
        }}
      >
        {current.format.toUpperCase() === 'YOUTUBE DIRECT' ? 'WEB STREAM' : current.format.toUpperCase()}
      </span>
    );
  };

  // Render Love & Dislike Buttons Helper
  const renderLoveDislike = () => {
    if (!current || isRadioStream(current)) return null;
    return (
      <div className="pb-love-group" style={{ display: 'flex', alignItems: 'center', gap: 2, marginLeft: 4 }}>
        <button
          onClick={(e) => {
            e.stopPropagation();
            toggleLoveTrack(current.path);
          }}
          className="pb-love-btn"
          style={{
            background: 'transparent',
            border: 'none',
            color: current.loved === 1 ? '#ef4444' : 'var(--text-dim)',
            cursor: 'pointer',
            padding: 6,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'color 0.2s ease, transform 0.2s ease',
          }}
          title={current.loved === 1 ? "Remove from Loved Streams" : "Add to Loved Streams"}
        >
          <Heart size={16} fill={current.loved === 1 ? '#ef4444' : 'transparent'} />
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            toggleDislikeTrack(current.path, current);
          }}
          className="pb-dislike-btn"
          style={{
            background: 'transparent',
            border: 'none',
            color: current.disliked === 1 ? '#f43f5e' : 'var(--text-dim)',
            cursor: 'pointer',
            padding: 6,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'color 0.2s ease, transform 0.2s ease',
          }}
          title={current.disliked === 1 ? "Undislike track" : "Dislike track"}
        >
          <ThumbsDown size={16} fill={current.disliked === 1 ? '#f43f5e' : 'transparent'} />
        </button>
      </div>
    );
  };

  // Render Volume Control Helper
  const renderVolume = (compact: boolean = false) => {
    return (
      <div className="pb-vol-group" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <button
          className="pb-btn pb-btn-vol"
          onClick={toggleMute}
          title={isMuted || playbackVolume === 0 ? "Unmute (M)" : "Mute (M)"}
          style={{ padding: 4, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          {isMuted || playbackVolume === 0 ? (
            <VolumeX size={16} color="var(--art-primary, var(--accent))" />
          ) : playbackVolume < 0.5 ? (
            <Volume1 size={16} color="var(--text-dim)" />
          ) : (
            <Volume2 size={16} color="var(--text-dim)" />
          )}
        </button>
        <input 
          className="vol-slider" 
          type="range" 
          min={0} 
          max={1} 
          step={0.01} 
          style={{ width: compact ? 65 : 85 }}
          value={playbackVolume} 
          onChange={e => setVolume(+e.target.value)} 
        />
      </div>
    );
  };

  // Render Audio Badges Helper
  const renderAudioBadges = () => {
    const { badge } = audioPathPresentation;
    const hasBadge = Boolean(badge || (playbackEffectiveAudioPath?.active && playbackEffectiveAudioPath.resampling && dsp.upsample_rate > 0));
    if (!hasBadge) return null;
    return (
      <button
        type="button"
        onClick={() => setShowSignalPathModal(true)}
        title="Inspect Audio Signal Path"
        style={{
          background: 'none',
          border: 'none',
          padding: 0,
          margin: 0,
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6
        }}
      >
        {badge && (
          <span
            className="bit-badge"
            style={badge.kind === 'bit-perfect'
              ? { transform: 'none', background: 'linear-gradient(135deg, #06b6d4, #3b82f6)', cursor: 'pointer' }
              : { transform: 'none', cursor: 'pointer' }}
          >
            {badge.label}
          </span>
        )}
        {!badge && playbackEffectiveAudioPath?.active && playbackEffectiveAudioPath.resampling && dsp.upsample_rate > 0 && (
          <span className="bit-badge" style={{ transform: 'none', background: 'linear-gradient(135deg, #a855f7, #6366f1)', cursor: 'pointer' }}>
            HI-RES · {audioPathPresentation.outputRate / 1000}kHz
          </span>
        )}
      </button>
    );
  };

  // Render Utility Quick-Tools Helper
  const renderQuickTools = (compact: boolean = false) => {
    return (
      <div className="pb-tools-group" style={{ display: 'flex', alignItems: 'center', gap: compact ? 8 : 12 }}>
        <button className={`pb-btn ${showQueue ? 'active' : ''}`} onClick={toggleQueue} title="Up Next (Queue)">
          <ListMusic size={17} />
        </button>
        {!compact && (
          <button className={`pb-btn ${view === 'aideo_lab' ? 'active' : ''}`} onClick={() => setView(view === 'aideo_lab' ? 'nowplaying' : 'aideo_lab')} title="Equalizer and DSP">
            <Activity size={17} />
          </button>
        )}
        <button
          className={`pb-btn ${desktopLyricsOpen ? 'active' : ''}`}
          onClick={toggleDesktopLyrics}
          onContextMenu={(e) => {
            e.preventDefault();
            toggleDesktopLyricsLocked();
          }}
          title={desktopLyricsOpen ? (desktopLyricsLocked ? "Desktop Lyrics: Locked (Right-click to Unlock)" : "Desktop Lyrics: Unlocked (Right-click to Lock)") : "Floating Transparent Desktop Lyric Bar"}
          style={{ position: 'relative' }}
        >
          <Tv2 size={17} />
          {desktopLyricsOpen && desktopLyricsLocked && (
            <span
              style={{
                position: 'absolute',
                top: 2,
                right: 2,
                width: 6,
                height: 6,
                borderRadius: '50%',
                backgroundColor: '#10b981',
                boxShadow: '0 0 6px #10b981',
              }}
            />
          )}
        </button>
        <CastSelector />
        <button className="pb-btn" onClick={toggleControlCenter} title="Audio Engine Settings">
          <SlidersHorizontal size={17} />
        </button>
        <button className="pb-btn" onClick={() => setMiniPlayerMode(true)} title="Mini Player">
          <Minimize2 size={17} />
        </button>
        <button className="pb-btn" onClick={() => setView('fullscreen')} title="Enter Theater Fullscreen">
          <Maximize2 size={17} />
        </button>
      </div>
    );
  };

  let content: React.ReactNode = null;

  // -------------------------------------------------------------
  // VARIANT 0: LIQUID GLASS (v2 Floating Capsule Dock)
  // -------------------------------------------------------------
  const isV2 = uiVersion !== 'v1-legacy' && !legacyUiMode && (playerBarDesign === 'liquid' || !playerBarDesign);
  if (isV2) {
    content = (
      <div className="player-bar design-liquid v2-liquid-glass v2-floating-capsule">
        {/* LEFT ZONE: 52x52px rounded album cover, Track Title, Artist Name, Heart toggle, and Audio Quality Pill */}
        <div className="pb-left" style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 260px', maxWidth: '320px' }}>
          <motion.div
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.96 }}
            className="pb-thumb"
            onClick={() => setView('nowplaying')}
            style={{
              width: 52,
              height: 52,
              borderRadius: 12,
              overflow: 'hidden',
              position: 'relative',
              flexShrink: 0,
              cursor: 'pointer',
              boxShadow: '0 8px 24px -4px rgba(0, 0, 0, 0.65), 0 0 14px rgba(var(--accent-rgb), 0.25)',
            }}
          >
            <img src={effectiveCover} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            {isLive && <div className="stream-badge-mini">LIVE</div>}
          </motion.div>

          <div className="pb-info" style={{ minWidth: 0, flex: 1, overflow: 'hidden' }} onClick={() => setView('nowplaying')}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden' }}>
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  color: 'var(--text)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  letterSpacing: '-0.2px',
                  lineHeight: 1.3,
                }}
                title={trackTitle}
              >
                {trackTitle}
              </span>
              {renderQualityTag()}
              {isLive && (
                <motion.div 
                  animate={{ opacity: [1, 0.4, 1] }} 
                  transition={{ duration: 1.5, repeat: Infinity }}
                  style={{ width: 7, height: 7, borderRadius: '50%', background: '#ef4444', boxShadow: '0 0 8px #ef4444', flexShrink: 0 }} 
                />
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
              <span
                style={{
                  fontSize: 13,
                  color: 'var(--text-dim)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: '130px',
                }}
              >
                {trackArtist}
              </span>
              {/* Clickable JetBrains Mono Audio Quality Pill (opens AudioControlCenter) */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleControlCenter();
                }}
                title="Open Audio Control Center"
                className="audio-quality-pill"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  padding: '1px 6px',
                  borderRadius: 6,
                  background: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: audioPathPresentation.isBitPerfect ? 'var(--cyan-ink, #22d3ee)' : 'var(--text-dim)',
                  fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)",
                  fontSize: 10,
                  fontWeight: 600,
                  cursor: 'pointer',
                  flexShrink: 0,
                  letterSpacing: '0.3px',
                }}
              >
                {losslessPillText}
              </button>
            </div>
          </div>
          {current && !isRadioStream(current) && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleLoveTrack(current.path);
              }}
              className="pb-love-btn"
              style={{
                background: 'transparent',
                border: 'none',
                color: current.loved === 1 ? '#ef4444' : 'var(--text-dim)',
                cursor: 'pointer',
                padding: 4,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'color 0.2s ease, transform 0.2s ease',
              }}
              title={current.loved === 1 ? "Remove from Loved Streams" : "Add to Loved Streams"}
            >
              <Heart size={16} fill={current.loved === 1 ? '#ef4444' : 'transparent'} />
            </button>
          )}
        </div>

        {/* CENTER ZONE: Shuffle, Prev, circular Play/Pause button with spring scale feedback, Next, Repeat, sleek scrub bar with JetBrains Mono timecodes */}
        <div className="pb-center" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: '1 1 auto', minWidth: 0, gap: 4 }}>
          <div className="pb-buttons" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button className={`pb-btn ${shuffle ? 'active' : ''}`} onClick={toggleShuffle} title="Shuffle">
              <Shuffle size={15} />
            </button>
            <button className="pb-btn" onClick={playPrev} title="Previous">
              <SkipBack size={19} fill="currentColor" />
            </button>
            <motion.button
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
              className="pb-btn play"
              onClick={isPlaying ? pauseTrack : resumeTrack}
              title={isBuffering ? "Buffering stream..." : isPlaying ? "Pause" : "Play"}
              style={{
                width: 38,
                height: 38,
                borderRadius: 19,
                background: '#ffffff',
                color: '#07070d',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 4px 14px rgba(0, 0, 0, 0.4), 0 0 16px rgba(var(--accent-rgb), 0.3)',
                border: 'none',
                cursor: 'pointer',
              }}
            >
              {isBuffering ? (
                <Loader2 size={19} className="animate-spin" color="#07070d" />
              ) : isPlaying ? (
                <Pause size={19} fill="currentColor" color="#07070d" />
              ) : (
                <Play size={19} fill="currentColor" color="#07070d" style={{ marginLeft: 2 }} />
              )}
            </motion.button>
            <button className="pb-btn" onClick={playNext} title="Next">
              <SkipForward size={19} fill="currentColor" />
            </button>
            <button className={`pb-btn ${repeat !== 'none' ? 'active' : ''}`} onClick={toggleRepeat} title={`Repeat: ${repeat === 'none' ? 'Off' : repeat === 'all' ? 'All' : 'One'}`}>
              {repeat === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', maxWidth: 420 }}>
            <PlayerBarCurrentTime />
            <div style={{ flex: 1, position: 'relative', display: 'flex', alignItems: 'center' }}>
              <PlayerBarCapsuleScrubber duration={duration} isLive={isLive} onSeek={seek} inline />
            </div>
            <span className="timecode" style={{ fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)", fontSize: 11, color: 'var(--text-dim)', fontVariantNumeric: 'tabular-nums', minWidth: 34, textAlign: 'left' }}>
              {isLive ? 'LIVE' : fmt(duration)}
            </span>
          </div>
        </div>

        {/* RIGHT ZONE: Lyrics drawer button, Queue drawer button, Audio Studio button, and smooth pill Volume slider */}
        <div className="pb-right" style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'flex-end', flex: '1 1 260px', maxWidth: '320px' }}>
          <button
            className={`pb-btn ${view === 'fullscreen' || desktopLyricsOpen ? 'active' : ''}`}
            onClick={() => setView(view === 'fullscreen' ? 'nowplaying' : 'fullscreen')}
            onContextMenu={(e) => {
              e.preventDefault();
              toggleDesktopLyrics();
            }}
            title="Synced Lyrics (Left-click: Fullscreen Theater, Right-click: Desktop Bar)"
          >
            <Mic2 size={17} />
          </button>
          <button className={`pb-btn ${showQueue ? 'active' : ''}`} onClick={toggleQueue} title="Up Next (Queue)">
            <ListMusic size={17} />
          </button>
          <button className={`pb-btn ${dsp.enabled ? 'active' : ''}`} onClick={toggleControlCenter} title="Audio Engine & DSP Studio">
            <SlidersHorizontal size={17} />
          </button>
          {renderVolume(true)}
        </div>
      </div>
    );
  } else if (playerBarDesign === 'classic' || !playerBarDesign || playerBarDesign === 'liquid') {
    // -------------------------------------------------------------
    // VARIANT 1: ORIGINAL CLASSIC STUDIO (96px Legacy Docked Bar)
    // -------------------------------------------------------------
    content = (
      <div className="player-bar design-classic">
        {/* LEFT */}
        <div className="pb-left">
          <div className="pb-thumb" onClick={() => setView('nowplaying')}>
            <img src={effectiveCover} alt="" />
            {isLive && <div className="stream-badge-mini">LIVE</div>}
          </div>
          <div className="pb-info" onClick={() => setView('nowplaying')}>
            <div className="pb-title" style={{ display: 'flex', alignItems: 'center', gap: 8, maxWidth: '240px', overflow: 'hidden' }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 1 }}>
                {trackTitle}
              </span>
              {renderQualityTag()}
              {isLive && (
                <motion.div 
                  animate={{ opacity: [1, 0.4, 1] }} 
                  transition={{ duration: 1.5, repeat: Infinity }}
                  style={{ width: 8, height: 8, borderRadius: '50%', background: '#ef4444', boxShadow: '0 0 8px #ef4444', flexShrink: 0 }} 
                />
              )}
            </div>
            <div className="pb-artist" style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#a1a1aa' }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {trackArtist}
              </span>
              {isLive && (
                <button 
                  className="icon-btn-danger" 
                  title="Stop and Close Stream"
                  onClick={(e) => { e.stopPropagation(); stopTrack(); }}
                  style={{ padding: 2, borderRadius: 4, background: 'rgba(239, 68, 68, 0.1)', border: 'none', color: '#ef4444', cursor: 'pointer' }}
                >
                  <X size={12} strokeWidth={3} />
                </button>
              )}
            </div>
          </div>
          {renderLoveDislike()}
        </div>

        {/* CENTER */}
        <div className="pb-center">
          {view !== 'nowplaying' && (
            <PlayerBarLyricPreview
              lyrics={lyrics}
              lyricOffset={lyricOffset}
              className="pb-lyric"
              onClick={() => setView('nowplaying')}
            />
          )}
          <div className="pb-buttons">
            <button className={`pb-btn ${shuffle ? 'active' : ''}`} onClick={toggleShuffle} title="Shuffle">
              <Shuffle size={16} />
            </button>
            <button className="pb-btn" onClick={playPrev} title="Previous">
              <SkipBack size={20} fill="currentColor" />
            </button>
            <button className="pb-btn play" onClick={isPlaying ? pauseTrack : resumeTrack} title={isBuffering ? "Buffering stream..." : isPlaying ? "Pause" : "Play"}>
              {isBuffering ? <Loader2 size={20} className="animate-spin" /> : isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" style={{ marginLeft: 3 }} />}
            </button>
            <button className="pb-btn" onClick={playNext} title="Next">
              <SkipForward size={20} fill="currentColor" />
            </button>
            <button className="pb-btn" onClick={stopTrack} title="Stop">
              <Square size={14} fill="currentColor" />
            </button>
            <button className={`pb-btn ${repeat !== 'none' ? 'active' : ''}`} onClick={toggleRepeat} title={`Repeat: ${repeat === 'none' ? 'Off' : repeat === 'all' ? 'All' : 'One'}`}>
              {repeat === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
            </button>
            <button className={`pb-btn ${autoplayEnabled ? 'active autoplay-active' : ''}`} onClick={toggleAutoplay} title={`Endless Autoplay (Radio): ${autoplayEnabled ? 'On' : 'Off'}`} style={{ marginLeft: 4 }}>
              <InfinityIcon size={18} />
            </button>
          </div>
          <ClassicProgressRow duration={duration} isLive={isLive} waveformPeaks={waveformPeaks} onSeek={seek} />
        </div>

        {/* RIGHT */}
        <div className="pb-right" style={{ gap: 16 }}>
          {renderAudioBadges()}
          {renderVolume()}
          {renderQuickTools()}
        </div>
      </div>
    );
  } else if (playerBarDesign === 'floating') {
    content = (
      <div className="player-bar design-floating">
        <div className="floating-island-capsule">
          {/* LEFT: Mini Circular Artwork & Track Info */}
          <div className="floating-island-left" onClick={() => setView('nowplaying')}>
            <div className="floating-thumb-circle">
              <img src={effectiveCover} alt="" />
              {isLive && <div className="floating-live-dot" />}
            </div>
            <div className="floating-info">
              <div className="floating-title-row">
                <span className="floating-title">{trackTitle}</span>
                {renderQualityTag()}
              </div>
              <div className="floating-artist">{trackArtist}</div>
            </div>
            {renderLoveDislike()}
          </div>

          {/* CENTER: Main Floating Controls & Progress */}
          <div className="floating-island-center">
            {view !== 'nowplaying' && (
              <PlayerBarLyricPreview
                lyrics={lyrics}
                lyricOffset={lyricOffset}
                className="floating-mini-lyric"
                onClick={() => setView('nowplaying')}
                icon={<Sparkles size={11} color="var(--accent)" />}
              />
            )}
            <div className="floating-ctrl-row">
              <button className={`pb-btn mini ${shuffle ? 'active' : ''}`} onClick={toggleShuffle} title="Shuffle">
                <Shuffle size={14} />
              </button>
              <button className="pb-btn" onClick={playPrev} title="Previous">
                <SkipBack size={17} fill="currentColor" />
              </button>
              <button 
                className="floating-play-btn" 
                onClick={isPlaying ? pauseTrack : resumeTrack}
                title={isBuffering ? "Buffering stream..." : isPlaying ? "Pause" : "Play"}
              >
                {isBuffering ? <Loader2 size={18} className="animate-spin" /> : isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />}
              </button>
              <button className="pb-btn" onClick={playNext} title="Next">
                <SkipForward size={17} fill="currentColor" />
              </button>
              <button className="pb-btn mini" onClick={stopTrack} title="Stop">
                <Square size={12} fill="currentColor" />
              </button>
              <button className={`pb-btn mini ${repeat !== 'none' ? 'active' : ''}`} onClick={toggleRepeat} title="Repeat">
                {repeat === 'one' ? <Repeat1 size={14} /> : <Repeat size={14} />}
              </button>
              <button className={`pb-btn mini ${autoplayEnabled ? 'active autoplay-active' : ''}`} onClick={toggleAutoplay} title={`Endless Autoplay (Radio): ${autoplayEnabled ? 'On' : 'Off'}`}>
                <InfinityIcon size={15} />
              </button>
            </div>
            <FloatingSeekRow duration={duration} isLive={isLive} onSeek={seek} />
          </div>

          {/* RIGHT: Volume & Floating Tools */}
          <div className="floating-island-right">
            {renderAudioBadges()}
            {renderVolume(true)}
            {renderQuickTools(true)}
          </div>
        </div>
      </div>
    );
  } else if (playerBarDesign === 'waveform') {
    content = (
      <div className="player-bar design-waveform">
        {/* UPPER DECK: Full-Width Audio Waveform Scrubber */}
        <WaveformDeckTopScrubber duration={duration} waveformPeaks={waveformPeaks} onSeek={seek} />

        {/* LOWER DECK: 3-Column Studio Console */}
        <div className="waveform-deck-bottom">
          {/* Left Console */}
          <div className="waveform-deck-left" onClick={() => setView('nowplaying')}>
            <div className="pb-thumb-studio">
              <img src={effectiveCover} alt="" />
            </div>
            <div className="waveform-track-info">
              <div className="waveform-title-row">
                <span className="waveform-title">{trackTitle}</span>
                {renderQualityTag()}
              </div>
              <div className="waveform-artist">{trackArtist}</div>
            </div>
            {renderLoveDislike()}
          </div>

          {/* Center Transport & Studio Clocks */}
          <div className="waveform-deck-center">
            <WaveformStudioTimeDisplay duration={duration} isLive={isLive} />
            <div className="studio-transport-buttons">
              <button className={`pb-btn ${shuffle ? 'active' : ''}`} onClick={toggleShuffle} title="Shuffle">
                <Shuffle size={15} />
              </button>
              <button className="pb-btn" onClick={playPrev} title="Previous">
                <SkipBack size={19} fill="currentColor" />
              </button>
              <button className="pb-btn studio-play" onClick={isPlaying ? pauseTrack : resumeTrack} title={isBuffering ? "Buffering stream..." : isPlaying ? "Pause" : "Play"}>
                {isBuffering ? <Loader2 size={20} className="animate-spin" /> : isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />}
              </button>
              <button className="pb-btn" onClick={playNext} title="Next">
                <SkipForward size={19} fill="currentColor" />
              </button>
              <button className="pb-btn" onClick={stopTrack} title="Stop">
                <Square size={13} fill="currentColor" />
              </button>
              <button className={`pb-btn ${repeat !== 'none' ? 'active' : ''}`} onClick={toggleRepeat} title="Repeat">
                {repeat === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
              </button>
              <button className={`pb-btn ${autoplayEnabled ? 'active' : ''}`} onClick={toggleAutoplay} title="Autoplay">
                <InfinityIcon size={16} />
              </button>
            </div>
          </div>

          {/* Right Audiophile HUD & Master Volume */}
          <div className="waveform-deck-right">
            <div className="audiophile-hud-chip" title="Audio path details">
              <Activity size={12} color="var(--accent)" />
              <span>{audioPathPresentation.hudLabel}</span>
              {audioPathPresentation.outputRate > 0 && <span>· {audioPathPresentation.outputRate / 1000}kHz</span>}
            </div>
            {renderVolume()}
            {renderQuickTools()}
          </div>
        </div>
      </div>
    );
  } else if (playerBarDesign === 'minimal') {
    content = (
      <div className="player-bar design-minimal">
        {/* Hairline Progress Scrubber on Top Border */}
        <MinimalHairlineScrubber duration={duration} onSeek={seek} />

        {/* Single Row Minimalist Bar */}
        <div className="minimal-bar-row">
          {/* Left: Mini Cover + Single-line Info */}
          <div className="minimal-left" onClick={() => setView('nowplaying')}>
            <div className="minimal-thumb">
              <img src={effectiveCover} alt="" />
            </div>
            <div className="minimal-meta">
              <span className="minimal-title">{trackTitle}</span>
              <span className="minimal-sep">·</span>
              <span className="minimal-artist">{trackArtist}</span>
              {renderQualityTag()}
            </div>
          </div>

          {/* Center: Clean Transport Controls */}
          <div className="minimal-center">
            <button className={`pb-btn mini ${shuffle ? 'active' : ''}`} onClick={toggleShuffle} title="Shuffle">
              <Shuffle size={14} />
            </button>
            <button className="pb-btn mini" onClick={playPrev} title="Previous">
              <SkipBack size={16} fill="currentColor" />
            </button>
            <button className="minimal-play-btn" onClick={isPlaying ? pauseTrack : resumeTrack} title={isBuffering ? "Buffering stream..." : isPlaying ? "Pause" : "Play"}>
              {isBuffering ? <Loader2 size={15} className="animate-spin" /> : isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" style={{ marginLeft: 2 }} />}
            </button>
            <button className="pb-btn mini" onClick={playNext} title="Next">
              <SkipForward size={16} fill="currentColor" />
            </button>
            <button className="pb-btn mini" onClick={stopTrack} title="Stop">
              <Square size={11} fill="currentColor" />
            </button>
            <button className={`pb-btn mini ${repeat !== 'none' ? 'active' : ''}`} onClick={toggleRepeat} title="Repeat">
              {repeat === 'one' ? <Repeat1 size={14} /> : <Repeat size={14} />}
            </button>
          </div>

          {/* Right: Tabular Time & Compact Actions */}
          <div className="minimal-right">
            <MinimalTimeReadout duration={duration} isLive={isLive} />
            {renderVolume(true)}
            <button className={`pb-btn mini ${showQueue ? 'active' : ''}`} onClick={toggleQueue} title="Queue">
              <ListMusic size={16} />
            </button>
            <button className="pb-btn mini" onClick={() => setMiniPlayerMode(true)} title="Mini Player">
              <Minimize2 size={16} />
            </button>
            <button className="pb-btn mini" onClick={() => setView('fullscreen')} title="Fullscreen">
              <Maximize2 size={16} />
            </button>
          </div>
        </div>
      </div>
    );
  } else if (playerBarDesign === 'vinyl') {
    content = (
      <div className="player-bar design-vinyl">
        {/* LEFT: Spinning Vinyl Record & Analog Typography */}
        <div className="vinyl-deck-left">
          <div 
            className={`vinyl-disc-container ${isPlaying ? 'spinning-vinyl' : 'paused-vinyl'}`} 
            onClick={() => setView('nowplaying')}
            title="Vinyl Turntable Deck (Click to open Now Playing)"
          >
            <div className="vinyl-disc-body">
              <div className="vinyl-groove-ring ring-1" />
              <div className="vinyl-groove-ring ring-2" />
              <div className="vinyl-groove-ring ring-3" />
              <div className="vinyl-center-art">
                <img src={effectiveCover} alt="" />
                <div className="vinyl-spindle-hole" />
              </div>
            </div>
          </div>

          <div className="vinyl-info" onClick={() => setView('nowplaying')}>
            <div className="vinyl-title-row">
              <span className="vinyl-title">{trackTitle}</span>
              {renderQualityTag()}
            </div>
            <div className="vinyl-artist">{trackArtist}</div>
          </div>
          {renderLoveDislike()}
        </div>

        {/* CENTER: Vintage Mechanical Buttons & Analog Progress */}
        <div className="vinyl-deck-center">
          <div className="vinyl-status-strip">
            <span className="vinyl-needle-indicator">
              <Disc size={12} color="var(--accent)" className={isPlaying ? 'icon-spin-slow' : ''} />
              <span>{isPlaying ? 'TURNTABLE ROTATING' : 'DECK STANDBY'}</span>
            </span>
            <PlayerBarLyricPreview
              lyrics={lyrics}
              lyricOffset={lyricOffset}
              className="vinyl-lyric-glow"
              onClick={() => setView('nowplaying')}
            />
          </div>

          <div className="vinyl-buttons-row">
            <button className={`vinyl-btn ${shuffle ? 'active' : ''}`} onClick={toggleShuffle} title="Shuffle">
              <Shuffle size={15} />
            </button>
            <button className="vinyl-btn" onClick={playPrev} title="Previous">
              <SkipBack size={18} fill="currentColor" />
            </button>
            <button className="vinyl-btn play-major" onClick={isPlaying ? pauseTrack : resumeTrack} title={isBuffering ? "Buffering stream..." : isPlaying ? "Pause" : "Play"}>
              {isBuffering ? <Loader2 size={20} className="animate-spin" /> : isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />}
            </button>
            <button className="vinyl-btn" onClick={playNext} title="Next">
              <SkipForward size={18} fill="currentColor" />
            </button>
            <button className="vinyl-btn" onClick={stopTrack} title="Stop">
              <Square size={13} fill="currentColor" />
            </button>
            <button className={`vinyl-btn ${repeat !== 'none' ? 'active' : ''}`} onClick={toggleRepeat} title="Repeat">
              {repeat === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
            </button>
            <button className={`vinyl-btn ${autoplayEnabled ? 'active autoplay-active' : ''}`} onClick={toggleAutoplay} title="Autoplay">
              <InfinityIcon size={16} />
            </button>
          </div>

          <VinylProgressRow duration={duration} isLive={isLive} onSeek={seek} />
        </div>

        {/* RIGHT: Warm Analog LED Badges & Vintage Master Dial */}
        <div className="vinyl-deck-right">
          <div className="vinyl-led-bank">
            <div className={`vinyl-led-item ${audioPathPresentation.isBitPerfect ? 'lit-cyan' : ''}`}>
              <div className="led-dot" />
              <span>BIT-PERFECT</span>
            </div>
            <div className={`vinyl-led-item ${dsp.upsample_rate > 0 || current?.format?.toLowerCase().includes('flac') ? 'lit-gold' : ''}`}>
              <div className="led-dot" />
              <span>HI-RES</span>
            </div>
            <div className={`vinyl-led-item ${audioPathPresentation.isExclusive ? 'lit-emerald' : ''}`}>
              <div className="led-dot" />
              <span>EXCLUSIVE</span>
            </div>
          </div>
          {renderVolume(true)}
          {renderQuickTools(true)}
        </div>
      </div>
    );
  }

  return (
    <>
      {content}
      <TheaterSignalPathModal
        isOpen={showSignalPathModal}
        onClose={() => setShowSignalPathModal(false)}
      />
    </>
  );
}
