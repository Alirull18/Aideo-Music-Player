import { useEffect } from 'react';
import { motion } from 'framer-motion';
import { Activity, Play, Pause, SkipBack, SkipForward } from 'lucide-react';
import { TheaterLayoutProps } from './types';
import { Visualizer } from '../Visualizer';
import { KaraokeActiveLine } from '../KaraokeActiveLine';
import { baseName, getStreamName } from '../../utils';
import { CanvasVideoPlayer } from '../CanvasVideoPlayer';
import { useStore } from '../../store';

export function LiquidTheaterLayout({
  currentTrack,
  effectiveCover,
  playbackCurrentTrack,
  lyrics,
  lyricStatus,
  lyricsDisplayMode,
  activeIdx,
  playbackPositionSecs,
  playbackStatus,
  lyricOffset,
  showRomaji,
  showTranslation,
  accentColor,
  telemetryText,
  albumArtFit,
  vizMode,
  seek,
  scrollRef,
  canvas,
  canvasMode,
  lowSpecMode = false,
  isInactive = false,
}: TheaterLayoutProps) {
  const isPlaying = playbackStatus === 'Playing';
  const playNext = useStore(s => s.playNext);
  const playPrev = useStore(s => s.playPrev);
  const pauseTrack = useStore(s => s.pauseTrack);
  const resumeTrack = useStore(s => s.resumeTrack);
  const playbackFileRate = useStore(s => s.playback.file_rate);
  const playbackFileCh = useStore(s => s.playback.file_ch);
  const playbackFileFormat = useStore(s => s.playback.file_format);

  const title = currentTrack?.title || (playbackCurrentTrack?.startsWith('http') ? getStreamName(playbackCurrentTrack) : baseName(playbackCurrentTrack || ''));
  const artist = currentTrack?.artist || (playbackCurrentTrack?.startsWith('http') ? 'Online Stream' : '—');

  // Auto-scroll active lyric into view smoothly
  useEffect(() => {
    if (activeIdx < 0 || !scrollRef.current) return;
    const activeEl = scrollRef.current.querySelector(`[data-idx="${activeIdx}"]`) as HTMLElement | null;
    if (activeEl) {
      activeEl.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeIdx, scrollRef]);

  return (
    <motion.div
      key="liquid"
      className="fullscreen-content-stage liquid-theater-layout"
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -15 }}
      transition={{ duration: 0.35, ease: [0.2, 0, 0, 1] }}
      style={{
        display: 'grid',
        gridTemplateColumns: '42% 58%',
        gap: 60,
        height: '100%',
        width: '100%',
        maxWidth: 1440,
        margin: '0 auto',
        padding: '40px 32px 100px',
        alignItems: 'center',
        boxSizing: 'border-box',
      }}
    >
      {/* ── LEFT COLUMN: Floating Cover Art + Ambient Aura + Controls ── */}
      <div 
        className="liquid-theater-left"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 24,
        }}
      >
        {/* Floating Artwork Container */}
        <div 
          style={{ 
            position: 'relative', 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center', 
            width: 400, 
            height: 400 
          }}
        >
          {/* Ambient Glow Aura */}
          <div
            className="fullscreen-cover-glow-aura"
            style={{
              position: 'absolute',
              inset: -20,
              background: `radial-gradient(circle, ${accentColor || 'var(--dynamic-accent, #8b5cf6)'} 0%, rgba(var(--accent-rgb, 139, 92, 246), 0.3) 45%, transparent 70%)`,
              filter: 'blur(36px)',
              pointerEvents: 'none',
              zIndex: 0,
            }}
          />

          {vizMode === 'circle' && (
            <div style={{ position: 'absolute', width: 520, height: 520, zIndex: 1, pointerEvents: 'none' }}>
              <Visualizer mode="circle" />
            </div>
          )}

          {/* 400x400 Rounded Artwork Capsule */}
          <div 
            className={`fullscreen-cover-art-wrap ${albumArtFit === 'contain' ? 'contain-mode' : ''}`} 
            style={{ 
              width: 380,
              height: 380,
              borderRadius: 24,
              overflow: 'hidden',
              boxShadow: 'inset 0 1px 0.5px rgba(255, 255, 255, 0.25), 0 24px 60px -12px rgba(0, 0, 0, 0.75), 0 0 32px rgba(var(--accent-rgb, 139, 92, 246), 0.35)',
              position: 'relative',
              zIndex: 2, 
              margin: 0 
            }}
          >
            {albumArtFit === 'contain' && (
              <div
                className="fullscreen-cover-ambient-bg"
                style={{ backgroundImage: `url(${effectiveCover})` }}
              />
            )}
            <img
              src={effectiveCover}
              alt="Album Artwork"
              className={`fullscreen-cover-art ${albumArtFit === 'contain' ? 'contain-art' : ''}`}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
            {!lowSpecMode && canvas && (canvasMode === 'artwork' || canvasMode === 'both') && (
              <div style={{ position: 'absolute', inset: 0, zIndex: 3, borderRadius: 'inherit', overflow: 'hidden' }}>
                <CanvasVideoPlayer
                  canvas={canvas}
                  isPlaying={isPlaying}
                  variant="artwork"
                />
              </div>
            )}
          </div>
        </div>

        {/* Track Metadata */}
        <div style={{ textAlign: 'center', width: '100%', maxWidth: 380 }}>
          <h1 
            style={{
              fontFamily: "'Bricolage Grotesque', var(--font-display, sans-serif)",
              fontSize: 'clamp(1.4rem, 2.2vw, 1.95rem)',
              fontWeight: 800,
              letterSpacing: '-0.025em',
              lineHeight: 1.2,
              color: '#ffffff',
              margin: '0 0 6px 0',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={title}
          >
            {title}
          </h1>
          <p 
            style={{
              fontSize: 14.5,
              fontWeight: 500,
              color: 'var(--text-dim, rgba(255, 255, 255, 0.7))',
              margin: '0 0 14px 0',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={artist}
          >
            {artist}
          </p>

          {/* Telemetry / Audio Path JetBrains Mono Badge */}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                fontFamily: "var(--ah-mono, 'JetBrains Mono', monospace)",
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: 0.5,
                padding: '3px 10px',
                borderRadius: 8,
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                color: 'var(--cyan-ink, #22d3ee)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <span 
                style={{ 
                  width: 6, 
                  height: 6, 
                  borderRadius: '50%', 
                  background: accentColor || '#22d3ee',
                  boxShadow: `0 0 8px ${accentColor || '#22d3ee'}` 
                }} 
              />
              <span>{telemetryText || 'BIT-PERFECT DIRECT'}</span>
            </span>
          </div>

          {/* Tactile Mini Transport Controls with Mouse Inactivity Fade */}
          <div 
            className="liquid-transport-controls"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 16,
              marginTop: 18,
              opacity: isInactive ? 0.2 : 1,
              transition: 'opacity 0.4s cubic-bezier(0.2, 0, 0, 1)',
            }}
          >
            <button
              type="button"
              className="liquid-transport-btn"
              onClick={playPrev}
              title="Previous Track"
              style={{
                width: 42,
                height: 42,
                borderRadius: 9999,
                background: 'rgba(255, 255, 255, 0.08)',
                border: 'none',
                color: '#ffffff',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: 'inset 0 1px 0.5px rgba(255, 255, 255, 0.15)',
                transition: 'transform 0.15s ease',
              }}
            >
              <SkipBack size={19} fill="currentColor" />
            </button>

            <button
              type="button"
              className="liquid-transport-play-btn"
              onClick={isPlaying ? pauseTrack : resumeTrack}
              title={isPlaying ? "Pause" : "Play"}
              style={{
                width: 52,
                height: 52,
                borderRadius: 9999,
                background: '#ffffff',
                color: '#07070d',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 6px 20px rgba(0, 0, 0, 0.4), 0 0 18px rgba(var(--accent-rgb, 139, 92, 246), 0.3)',
                transition: 'transform 0.15s ease',
              }}
            >
              {isPlaying ? (
                <Pause size={22} fill="#07070d" color="#07070d" />
              ) : (
                <Play size={22} fill="#07070d" color="#07070d" style={{ marginLeft: 2 }} />
              )}
            </button>

            <button
              type="button"
              className="liquid-transport-btn"
              onClick={playNext}
              title="Next Track"
              style={{
                width: 42,
                height: 42,
                borderRadius: 9999,
                background: 'rgba(255, 255, 255, 0.08)',
                border: 'none',
                color: '#ffffff',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: 'inset 0 1px 0.5px rgba(255, 255, 255, 0.15)',
                transition: 'transform 0.15s ease',
              }}
            >
              <SkipForward size={19} fill="currentColor" />
            </button>
          </div>
        </div>
      </div>

      {/* ── RIGHT COLUMN: Uncluttered Left-Aligned Synced Lyrics with Progressive blur(1.8px) ── */}
      <div 
        className="liquid-theater-right"
        style={{
          height: '100%',
          maxHeight: 'calc(100vh - 160px)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        <div 
          className="fullscreen-lyrics-fade-wrap" 
          style={{ height: '100%', overflow: 'hidden', position: 'relative' }}
        >
          <div 
            className="fullscreen-lyrics-scroll" 
            ref={scrollRef}
            style={{
              height: '100%',
              overflowY: 'auto',
              padding: '60px 20px 140px 10px',
              scrollbarWidth: 'none',
              scrollBehavior: 'smooth',
            }}
          >
            {lyrics.length === 0 ? (
              <div
                className="liquid-right-ambient-stage"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  justifyContent: 'center',
                  gap: 22,
                  padding: '30px 10px',
                  width: '100%',
                  maxWidth: 580,
                }}
              >
                {/* Header status */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 12,
                      background: 'rgba(255, 255, 255, 0.08)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: accentColor || '#22d3ee',
                      boxShadow: 'inset 0 1px 0.5px rgba(255, 255, 255, 0.2)',
                    }}
                  >
                    {lyricStatus === 'loading' ? (
                      <Activity size={22} className="spin" />
                    ) : (
                      <Activity size={22} />
                    )}
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#ffffff' }}>
                      {lyricStatus === 'loading' ? 'Loading Synced Lyrics…' : 'Ambient Audio Spectrum'}
                    </h3>
                    <p style={{ margin: 0, fontSize: 13, color: 'var(--text-dim, rgba(255, 255, 255, 0.6))' }}>
                      {lyricStatus === 'loading' ? 'Resolving word timing data' : 'Instrumental Mode · Signal Path Telemetry Active'}
                    </p>
                  </div>
                </div>

                {/* Ambient Audio Spectrum Visualizer */}
                <div
                  style={{
                    width: '100%',
                    height: 160,
                    borderRadius: 18,
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    boxShadow: 'inset 0 1px 0.5px rgba(255, 255, 255, 0.1)',
                    position: 'relative',
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '12px 16px',
                  }}
                >
                  <Visualizer mode={vizMode === 'circle' ? 'baseline' : vizMode === 'vectorscope' ? 'wave' : (vizMode || 'wave')} />
                </div>

                {/* Studio Signal Path Telemetry Grid */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, 1fr)',
                    gap: 12,
                    width: '100%',
                  }}
                >
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: 14,
                      background: 'rgba(255, 255, 255, 0.04)',
                      border: '1px solid rgba(255, 255, 255, 0.07)',
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: 0.8 }}>
                      Output Pipeline
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#22d3ee', marginTop: 4, fontFamily: "var(--ah-mono, 'JetBrains Mono', monospace)" }}>
                      {telemetryText || 'BIT-PERFECT DIRECT'}
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: 14,
                      background: 'rgba(255, 255, 255, 0.04)',
                      border: '1px solid rgba(255, 255, 255, 0.07)',
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: 0.8 }}>
                      Format & Rate
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#ffffff', marginTop: 4, fontFamily: "var(--ah-mono, 'JetBrains Mono', monospace)" }}>
                      {playbackFileFormat || currentTrack?.format || 'FLAC'}{playbackFileRate ? ` · ${(playbackFileRate / 1000).toFixed(1)}kHz` : ''}
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: 14,
                      background: 'rgba(255, 255, 255, 0.04)',
                      border: '1px solid rgba(255, 255, 255, 0.07)',
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: 0.8 }}>
                      Bit Depth & Channels
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#ffffff', marginTop: 4, fontFamily: "var(--ah-mono, 'JetBrains Mono', monospace)" }}>
                      {playbackFileFormat === 'DSD' ? '1-bit DSD' : '24-bit PCM'} · {playbackFileCh === 1 ? 'Mono' : 'Stereo 2.0'}
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: 14,
                      background: 'rgba(255, 255, 255, 0.04)',
                      border: '1px solid rgba(255, 255, 255, 0.07)',
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: 0.8 }}>
                      Engine Status
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: isPlaying ? '#34d399' : 'var(--text-dim)', marginTop: 4 }}>
                      {isPlaying ? 'DSP Engine Active' : 'Playback Standby'}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              lyrics.map((l, i) => {
                const isActive = lyricsDisplayMode !== 'static' && i === activeIdx;
                return (
                  <div
                    key={i}
                    data-idx={i}
                    onClick={() => {
                      if (lyricsDisplayMode !== 'static') {
                        seek(l.time_secs - lyricOffset / 1000);
                      }
                    }}
                    style={{
                      cursor: lyricsDisplayMode !== 'static' ? 'pointer' : 'default',
                      padding: '12px 0',
                      textAlign: 'left',
                      fontFamily: "'Bricolage Grotesque', var(--font-display, sans-serif)",
                      fontSize: 'clamp(1.5rem, 2.4vw, 2.35rem)',
                      fontWeight: 700,
                      lineHeight: 1.3,
                      letterSpacing: '-0.02em',
                      color: isActive ? '#ffffff' : 'rgba(255, 255, 255, 0.45)',
                      opacity: isActive ? 1 : 0.30,
                      filter: isActive ? 'blur(0px)' : 'blur(1.8px)',
                      transform: isActive ? 'scale(1.03) translateX(6px)' : 'scale(1) translateX(0)',
                      transition: 'all 0.35s cubic-bezier(0.2, 0, 0, 1)',
                      willChange: 'filter, opacity, transform',
                    }}
                  >
                    <div>
                      {lyricsDisplayMode === 'karaoke' && isActive && l.words && l.words.length > 0 ? (
                        <KaraokeActiveLine
                          words={l.words}
                          positionSecs={playbackPositionSecs}
                          lyricOffset={lyricOffset}
                          isPlaying={isPlaying}
                        />
                      ) : (
                        l.text || '♪'
                      )}
                    </div>
                    {showRomaji && l.romaji && l.romaji !== l.text && (
                      <div 
                        style={{ 
                          fontSize: 14, 
                          fontWeight: 500, 
                          color: 'var(--text-dim, rgba(255, 255, 255, 0.6))', 
                          marginTop: 4,
                          letterSpacing: 0,
                          filter: 'none'
                        }}
                      >
                        {l.romaji}
                      </div>
                    )}
                    {showTranslation && l.translation && (
                      <div 
                        style={{ 
                          fontSize: 14, 
                          fontWeight: 500, 
                          color: 'var(--text-dim, rgba(255, 255, 255, 0.6))', 
                          marginTop: 4,
                          letterSpacing: 0,
                          filter: 'none'
                        }}
                      >
                        {l.translation}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
