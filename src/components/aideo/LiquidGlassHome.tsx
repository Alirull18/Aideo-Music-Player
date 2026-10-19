import React, { useState, useMemo, useEffect, memo } from 'react';
import { motion } from 'framer-motion';
import { 
  Play, Plus, MoreVertical, RefreshCw, Disc, 
  Flame, Radio, Music, Waves
} from 'lucide-react';
import { useStore } from '../../store';
import { 
  AideoHomeProps, 
  TrackCover, 
  SHELVES, 
  ShelfId, 
  buildTaggedFeed, 
  tracksForShelf, 
  isTrackLossless,
  SongSources,
  HomeResumeInfo,
} from './HomeParts';
import { baseName } from '../../utils';

export type LiquidSourceFilter = 'all' | 'local' | 'tidal' | 'qobuz' | 'youtube';

interface SourceFilterChip {
  id: LiquidSourceFilter;
  label: string;
  icon?: React.ReactNode;
}

const SOURCE_CHIPS: SourceFilterChip[] = [
  { id: 'all', label: 'All Sources' },
  { id: 'local', label: 'Local Hi-Res', icon: <Flame size={13} color="#22d3ee" /> },
  { id: 'tidal', label: 'Tidal', icon: <Disc size={13} color="#38bdf8" /> },
  { id: 'qobuz', label: 'Qobuz', icon: <Waves size={13} color="#a855f7" /> },
  { id: 'youtube', label: 'YouTube', icon: <Radio size={13} color="#ef4444" /> },
];

export interface LiquidGlassHomeProps extends AideoHomeProps {
  resumeInfo?: HomeResumeInfo | null;
  discoveryTrack?: any;
  rankedHubs?: any;
  onQueueTrack?: (track: any) => void;
  onDownloadTrack?: (track: any) => void;
  onOpenContextMenu?: (track: any, anchor: DOMRect | { x: number; y: number }) => void;
  downloadingIds?: Set<string> | string[];
  downloadedIds?: Set<string> | string[];
}

export function matchesSourceFilter(track: any, filter: LiquidSourceFilter): boolean {
  if (!track) return false;
  if (filter === 'all') return true;

  const id = String(track.id || '').toLowerCase();
  const provider = (track.provider || '').toLowerCase();
  const p = (track.path || track.url || '').toLowerCase();
  const recSource = (track.recommendation_source || '').toLowerCase();
  const sources = track.source_context?.sources || [];

  const isOnlineUrl = p.startsWith('http://') || p.startsWith('https://');
  const isTidal = provider === 'tidal' || id.startsWith('tidal-') || recSource.includes('tidal') || sources.some((s: any) => s.provider === 'tidal');
  const isQobuz = provider === 'qobuz' || id.startsWith('qobuz-') || recSource.includes('qobuz') || sources.some((s: any) => s.provider === 'qobuz');
  const isYoutube = provider === 'youtube' || provider === 'web' || p.includes('youtube') || p.includes('youtu.be') || sources.some((s: any) => s.provider === 'youtube');
  const isLocal = Boolean(
    track.is_local ||
    provider === 'local' ||
    sources.some((s: any) => s.provider === 'local') ||
    (!isOnlineUrl && p.length > 0 && !isTidal && !isQobuz && !isYoutube)
  );

  if (filter === 'local') {
    return isLocal && !isTidal && !isQobuz && !isYoutube;
  }

  if (filter === 'tidal') {
    return isTidal;
  }

  if (filter === 'qobuz') {
    return isQobuz;
  }

  if (filter === 'youtube') {
    return isYoutube || (!isLocal && !isTidal && !isQobuz && isOnlineUrl);
  }

  return true;
}

const getTrackTitle = (t: any) => t?.title || t?.name || (t?.path ? baseName(t.path) : 'Unknown Title');
const getTrackArtist = (t: any) => t?.artist || 'Unknown Artist';
const getTrackKey = (t: any) => {
  if (t?.id) return `id::${t.id}`;
  return `${getTrackTitle(t)}::${getTrackArtist(t)}`.toLowerCase();
};

export const LiquidGlassHome: React.FC<LiquidGlassHomeProps> = ({
  discoveryData,
  isRefreshingRecs,
  onRefreshRecs,
  onPlayTrack,
  resume,
  resumeInfo,
  discoveryTrack,
  rankedHubs,
  search,
  layoutFilter,
  onContextMenu,
  onOpenContextMenu,
  onQueueTrack,
}) => {
  const [activeFilter, setActiveFilter] = useState<LiquidSourceFilter>('all');
  const storeDiscoveryData = useStore(s => s.discoveryData);
  const effectiveDiscoveryData = discoveryData || storeDiscoveryData;
  const storePlayTrack = useStore(s => s.playTrack);
  const handlePlay = onPlayTrack || storePlayTrack;
  const addToQueue = useStore(s => s.addToQueue);
  const queueTrack = onQueueTrack || addToQueue;
  const activeResume = resumeInfo || resume;
  const storeTracks = useStore(s => s.tracks);
  const storeHistory = (useStore(s => (s as any).history) as any[] | undefined) || [];

  useEffect(() => {
    if (search?.source) {
      if (search.source === 'all') setActiveFilter('all');
      else if (search.source === 'tidal') setActiveFilter('tidal');
      else if (search.source === 'qobuz') setActiveFilter('qobuz');
      else if (search.source === 'youtube') setActiveFilter('youtube');
    }
  }, [search?.source]);

  const triggerContextMenu = (track: any, anchor: DOMRect | { x: number; y: number }) => {
    if (onOpenContextMenu) {
      onOpenContextMenu(track, anchor);
    } else if (onContextMenu) {
      onContextMenu(track, anchor);
    }
  };

  // Full deduped feed from discovery hubs
  const feed = useMemo(() => buildTaggedFeed(effectiveDiscoveryData), [effectiveDiscoveryData]);

  // Filtered feed according to active source filter
  const filteredFeed = useMemo(() => {
    if (activeFilter === 'all') return feed;
    return feed.filter(item => matchesSourceFilter(item.track, activeFilter));
  }, [feed, activeFilter]);

  // Determine Hero track: active resume track (if matches filter or 'all') or discoveryTrack or top of feed
  const heroTrack = useMemo(() => {
    if (activeResume && (activeFilter === 'all' || activeFilter === 'local')) {
      return {
        isResume: true,
        title: getTrackTitle(activeResume),
        artist: getTrackArtist(activeResume),
        cover_url: activeResume.coverUrl,
        path: activeResume.coverPath || null,
        format: 'Hi-Res Lossless',
        duration_raw: activeResume.positionLabel,
        onResume: activeResume.onResume,
        raw: activeResume,
      };
    }
    if (discoveryTrack && matchesSourceFilter(discoveryTrack, activeFilter)) {
      return {
        isResume: false,
        title: getTrackTitle(discoveryTrack),
        artist: getTrackArtist(discoveryTrack),
        cover_url: discoveryTrack.cover_url,
        path: discoveryTrack.path || discoveryTrack.url,
        format: isTrackLossless(discoveryTrack) ? '24-Bit FLAC' : (discoveryTrack.format || 'Hi-Fi Audio'),
        duration_raw: discoveryTrack.duration_raw,
        raw: discoveryTrack,
      };
    }
    const first = filteredFeed[0]?.track;
    if (first) {
      return {
        isResume: false,
        title: getTrackTitle(first),
        artist: getTrackArtist(first),
        cover_url: first.cover_url,
        path: first.path || first.url,
        format: isTrackLossless(first) ? 'Lossless Stream' : (first.format || 'Master Audio'),
        duration_raw: first.duration_raw,
        raw: first,
      };
    }
    const fallbackTrack = storeHistory.find((t: any) => matchesSourceFilter(t, activeFilter)) ||
                          storeTracks.find(t => matchesSourceFilter(t, activeFilter)) ||
                          (effectiveDiscoveryData?.recommendations || []).find((t: any) => matchesSourceFilter(t, activeFilter)) ||
                          (effectiveDiscoveryData?.global_charts || []).find((t: any) => matchesSourceFilter(t, activeFilter));
    if (fallbackTrack) {
      return {
        isResume: false,
        title: getTrackTitle(fallbackTrack),
        artist: getTrackArtist(fallbackTrack),
        cover_url: fallbackTrack.cover_url,
        path: fallbackTrack.path || fallbackTrack.url,
        format: isTrackLossless(fallbackTrack) ? 'Lossless Audio' : (fallbackTrack.format || 'Hi-Fi Audio'),
        duration_raw: fallbackTrack.duration_raw || (fallbackTrack.duration ? `${Math.floor(fallbackTrack.duration / 60)}:${String(Math.floor(fallbackTrack.duration % 60)).padStart(2, '0')}` : undefined),
        raw: fallbackTrack,
      };
    }
    return null;
  }, [activeResume, discoveryTrack, filteredFeed, activeFilter, storeHistory, storeTracks, effectiveDiscoveryData]);

  // 6-Track "Speed Dial" Quick Picks (with automatic backfilling)
  const quickPicks = useMemo(() => {
    const heroRaw = heroTrack?.raw;
    const seen = new Set<string>();
    const picks: any[] = [];

    if (heroRaw) {
      seen.add(getTrackKey(heroRaw));
    }

    // 1. Gather recent local tracks first
    const recentShelfTracks = effectiveDiscoveryData ? tracksForShelf(effectiveDiscoveryData, 'recent') : [];
    const recentLocalCandidates = [
      ...storeHistory.filter((t: any) => matchesSourceFilter(t, 'local')),
      ...recentShelfTracks.filter(t => matchesSourceFilter(t, 'local')),
      ...(effectiveDiscoveryData?.recently_played || []).filter(t => matchesSourceFilter(t, 'local')),
      ...storeTracks.filter(t => matchesSourceFilter(t, 'local')).slice(0, 10),
    ];

    for (const t of recentLocalCandidates) {
      if (!t) continue;
      if (activeFilter !== 'all' && !matchesSourceFilter(t, activeFilter)) continue;
      const key = getTrackKey(t);
      if (!seen.has(key)) {
        seen.add(key);
        picks.push(t);
        if (picks.length >= 6) break;
      }
    }

    // 2. If fewer than 6 recent local tracks exist, automatically backfill from discovery / trending tracks
    if (picks.length < 6) {
      const discoveryCandidates = [
        ...filteredFeed.map(f => f.track),
        ...(effectiveDiscoveryData ? tracksForShelf(effectiveDiscoveryData, 'charts') : []),
        ...(effectiveDiscoveryData ? tracksForShelf(effectiveDiscoveryData, 'recs') : []),
        ...(effectiveDiscoveryData?.global_charts || []),
        ...(effectiveDiscoveryData?.recommendations || []),
        ...((effectiveDiscoveryData as any)?.recommended || []),
        ...((effectiveDiscoveryData as any)?.trending || []),
        ...storeTracks.slice(0, 50),
      ];

      for (const t of discoveryCandidates) {
        if (!t) continue;
        if (activeFilter !== 'all' && !matchesSourceFilter(t, activeFilter)) continue;
        const key = getTrackKey(t);
        if (!seen.has(key)) {
          seen.add(key);
          picks.push(t);
          if (picks.length >= 6) break;
        }
      }
    }

    return picks.slice(0, 6);
  }, [effectiveDiscoveryData, filteredFeed, heroTrack, activeFilter, storeTracks, storeHistory]);

  // Filtered shelves (supporting rankedHubs and discoveryData)
  const shelfList: ShelfId[] = ['recs', 'tidal', 'rotation', 'gems', 'charts', 'recent'];

  interface RenderedHub {
    id: string;
    label: string;
    reason: string;
    tracks: any[];
  }

  const hubsToRender = useMemo<RenderedHub[]>(() => {
    if (Array.isArray(rankedHubs) && rankedHubs.length > 0) {
      return rankedHubs.map((hub: any): RenderedHub => {
        const id = String(hub.id || hub.shelfId || hub.key || 'hub');
        const label = String(hub.label || hub.title || (SHELVES[id as ShelfId]?.label) || id);
        const reason = String(hub.reason || hub.subtitle || (SHELVES[id as ShelfId]?.reason) || '');
        const rawTracks = hub.tracks || (effectiveDiscoveryData ? tracksForShelf(effectiveDiscoveryData, id as ShelfId) : []);
        const tracks = (activeFilter === 'all'
          ? rawTracks
          : rawTracks.filter((t: any) => matchesSourceFilter(t, activeFilter))
        ).slice(0, 14);
        return { id, label, reason, tracks };
      }).filter((h: RenderedHub) => h.tracks.length > 0);
    }
    return shelfList.map((shelfId): RenderedHub => {
      const rawTracks = tracksForShelf(effectiveDiscoveryData, shelfId);
      const tracks = (activeFilter === 'all'
        ? rawTracks
        : rawTracks.filter(t => matchesSourceFilter(t, activeFilter))
      ).slice(0, 14);
      const meta = SHELVES[shelfId];
      return {
        id: shelfId,
        label: meta.label,
        reason: meta.reason,
        tracks,
      };
    }).filter((h: RenderedHub) => h.tracks.length > 0);
  }, [rankedHubs, effectiveDiscoveryData, activeFilter]);

  const handleSourceSelect = (id: LiquidSourceFilter) => {
    setActiveFilter(id);
    if (search && search.onSourceChange) {
      if (id === 'all') search.onSourceChange('all');
      else if (id === 'tidal') search.onSourceChange('tidal');
      else if (id === 'qobuz') search.onSourceChange('qobuz');
      else if (id === 'youtube') search.onSourceChange('youtube');
    }
  };

  return (
    <div className="ah-root ah-liquid-root" style={{ width: '100%', maxWidth: 1440, margin: '0 auto', padding: '16px 28px 48px' }}>
      
      {/* ── 1. TOP FLOATING GLASS FILTER BAR ── */}
      <div 
        className="liquid-filter-bar-wrap"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 16,
          marginBottom: 24,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            className="liquid-glass"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: '5px 6px',
              borderRadius: 9999,
              gap: 4,
              border: 'none',
              boxShadow: 'inset 0 1px 0.5px rgba(255, 255, 255, 0.16), 0 8px 28px -6px rgba(0, 0, 0, 0.45)',
            }}
          >
            {SOURCE_CHIPS.map(chip => {
              const isSelected = activeFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => handleSourceSelect(chip.id)}
                  aria-pressed={isSelected}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 14px',
                    borderRadius: 9999,
                    border: 'none',
                    fontSize: 12.5,
                    fontWeight: isSelected ? 700 : 500,
                    cursor: 'pointer',
                    background: isSelected 
                      ? 'rgba(255, 255, 255, 0.15)' 
                      : 'transparent',
                    color: isSelected ? '#ffffff' : 'var(--text-dim, rgba(255, 255, 255, 0.65))',
                    boxShadow: isSelected 
                      ? 'inset 0 1px 0.5px rgba(255, 255, 255, 0.28), 0 2px 10px rgba(0, 0, 0, 0.25)' 
                      : 'none',
                    transition: 'all 0.2s cubic-bezier(0.2, 0, 0, 1)',
                  }}
                >
                  {chip.icon}
                  <span>{chip.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Right Action Slot: Refresh or Layout Switcher (when enabled) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {layoutFilter}
          <button
            type="button"
            className="liquid-glass-btn"
            onClick={onRefreshRecs}
            disabled={isRefreshingRecs}
            title="Refresh recommendations"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 14px',
              borderRadius: 9999,
              border: 'none',
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text-dim)',
              cursor: 'pointer',
              background: 'rgba(255, 255, 255, 0.05)',
              boxShadow: 'inset 0 1px 0.5px rgba(255, 255, 255, 0.1)',
            }}
          >
            <RefreshCw size={13} className={isRefreshingRecs ? 'spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* ── 2. ASYMMETRIC HERO + 2x3 "QUICK PICKS" SPEED DIAL (1.1fr / 0.9fr Grid) ── */}
      <section 
        className="liquid-hero-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.1fr) minmax(0, 0.9fr)',
          gap: 20,
          marginBottom: 36,
        }}
      >
        {/* Left Card: Continue Listening or Featured Discovery */}
        <div
          className="liquid-glass liquid-hero-card"
          onClick={() => {
            if (heroTrack) {
              if (heroTrack.isResume && (heroTrack as any).onResume) {
                (heroTrack as any).onResume();
              } else if (heroTrack.raw) {
                handlePlay(heroTrack.raw);
              }
            }
          }}
          style={{
            position: 'relative',
            borderRadius: 24,
            padding: 24,
            display: 'flex',
            alignItems: 'center',
            gap: 22,
            minHeight: 212,
            overflow: 'hidden',
            border: 'none',
            background: 'color-mix(in srgb, var(--dynamic-accent, #8b5cf6) 14%, rgba(20, 20, 28, 0.72))',
            boxShadow: 'inset 0 1px 0.5px rgba(255, 255, 255, 0.22), 0 20px 48px -12px rgba(0, 0, 0, 0.55)',
            cursor: 'pointer',
          }}
        >
          {/* Subtle Ambient Radial Mesh Aura */}
          <div
            style={{
              position: 'absolute',
              top: '-30%',
              left: '-20%',
              width: '140%',
              height: '160%',
              background: 'radial-gradient(circle at 35% 45%, rgba(var(--accent-rgb, 139, 92, 246), 0.35), transparent 65%)',
              pointerEvents: 'none',
              zIndex: 0,
            }}
          />

          {heroTrack ? (
            <>
              {/* 136x136px rounded album cover */}
              <div
                style={{
                  width: 136,
                  height: 136,
                  borderRadius: 18,
                  overflow: 'hidden',
                  flexShrink: 0,
                  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.55), 0 0 20px rgba(var(--accent-rgb, 139, 92, 246), 0.25)',
                  position: 'relative',
                  zIndex: 1,
                }}
              >
                <TrackCover
                  src={heroTrack.cover_url}
                  path={heroTrack.path}
                  title={heroTrack.title}
                  artist={heroTrack.artist}
                  size={136}
                  radius={18}
                />
              </div>

              {/* Meta & Tactile Pill Action Buttons */}
              <div style={{ flex: 1, minWidth: 0, zIndex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <span
                    style={{
                      fontFamily: "var(--ah-mono, 'JetBrains Mono', monospace)",
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: 0.6,
                      textTransform: 'uppercase',
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: 'rgba(255, 255, 255, 0.1)',
                      border: '1px solid rgba(255, 255, 255, 0.16)',
                      color: 'var(--cyan-ink, #22d3ee)',
                    }}
                  >
                    {heroTrack.format || 'LOSSLESS'}
                  </span>
                  {heroTrack.isResume && (
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#f59e0b' }}>
                      Resume Listening
                    </span>
                  )}
                </div>

                <h2
                  style={{
                    fontFamily: "'Bricolage Grotesque', var(--font-display, sans-serif)",
                    fontSize: 'clamp(1.35rem, 2vw, 1.85rem)',
                    fontWeight: 800,
                    letterSpacing: '-0.025em',
                    lineHeight: 1.15,
                    color: '#ffffff',
                    margin: '0 0 4px 0',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={heroTrack.title}
                >
                  {heroTrack.title}
                </h2>

                <p
                  style={{
                    fontSize: 13.5,
                    fontWeight: 500,
                    color: 'var(--text-dim, rgba(255, 255, 255, 0.7))',
                    margin: '0 0 16px 0',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {heroTrack.artist || 'Unknown Artist'}
                </p>

                {/* Tactile Action Buttons */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <button
                    type="button"
                    aria-label="Play"
                    title={heroTrack.isResume ? "Resume playback" : "Play track"}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (heroTrack.isResume && (heroTrack as any).onResume) {
                        (heroTrack as any).onResume();
                      } else if (heroTrack.raw) {
                        handlePlay(heroTrack.raw);
                      }
                    }}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: '50%',
                      background: '#ffffff',
                      color: '#07070d',
                      border: 'none',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: '0 4px 14px rgba(0, 0, 0, 0.3), 0 0 16px rgba(var(--accent-rgb, 139, 92, 246), 0.3)',
                      transition: 'transform 0.15s ease',
                      flexShrink: 0,
                    }}
                  >
                    <Play size={18} fill="#07070d" color="#07070d" style={{ marginLeft: 2 }} />
                  </button>

                  {heroTrack.raw && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        queueTrack(heroTrack.raw);
                        window.dispatchEvent(new CustomEvent('ui-toast', {
                          detail: { message: `Added "${heroTrack.title}" to queue`, type: 'info' }
                        }));
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '9px 16px',
                        borderRadius: 9999,
                        background: 'rgba(255, 255, 255, 0.1)',
                        border: '1px solid rgba(255, 255, 255, 0.16)',
                        color: '#ffffff',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      <Plus size={14} />
                      <span>Queue</span>
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, color: 'var(--text-dim)', zIndex: 1 }}>
              <Music size={32} />
              <span>Select a source above to discover music.</span>
            </div>
          )}
        </div>

        {/* Right Grid: 2x3 Compact "Speed Dial" Quick Picks */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gridTemplateRows: 'repeat(3, 64px)',
            gap: 10,
          }}
        >
          {quickPicks.map((track, i) => {
            const trackTitle = getTrackTitle(track);
            const trackArtist = getTrackArtist(track);
            return (
              <motion.div
                key={track.id || `${trackTitle}-${i}`}
                role="button"
                tabIndex={0}
                aria-label={`Play ${trackTitle}`}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="liquid-glass"
                onClick={() => handlePlay(track)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handlePlay(track);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  triggerContextMenu(track, { x: e.clientX, y: e.clientY });
                }}
                style={{
                  height: 64,
                  borderRadius: 14,
                  background: 'rgba(255, 255, 255, 0.045)',
                  border: 'none',
                  boxShadow: 'inset 0 1px 0.5px rgba(255, 255, 255, 0.12), 0 4px 16px rgba(0, 0, 0, 0.25)',
                  display: 'flex',
                  alignItems: 'center',
                  padding: '8px 10px',
                  gap: 10,
                  cursor: 'pointer',
                  position: 'relative',
                  overflow: 'hidden',
                }}
              >
                {/* 48x48 rounded cover with hover play button */}
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 10,
                    overflow: 'hidden',
                    flexShrink: 0,
                    position: 'relative',
                  }}
                >
                  <TrackCover
                    src={track.cover_url}
                    path={track.path || track.url}
                    title={trackTitle}
                    artist={trackArtist}
                    size={48}
                    radius={10}
                  />
                </div>

                {/* Title & Artist */}
                <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
                  <div
                    style={{
                      fontSize: 12.5,
                      fontWeight: 650,
                      color: '#ffffff',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      lineHeight: 1.25,
                    }}
                    title={trackTitle}
                  >
                    {trackTitle}
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: 'var(--text-dim, rgba(255, 255, 255, 0.6))',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      marginTop: 2,
                    }}
                    title={trackArtist}
                  >
                    {trackArtist}
                  </div>
                </div>

              {/* Discreet hover play icon indicator */}
              <div
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 9999,
                  background: 'rgba(255, 255, 255, 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Play size={12} fill="#ffffff" color="#ffffff" style={{ marginLeft: 1 }} />
              </div>
            </motion.div>
            );
          })}
        </div>
      </section>

      {/* ── 3. EDITORIAL HORIZONTAL SHELVES (rankedHubs) ── */}
      <div className="liquid-shelves-container" style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
        {hubsToRender.map((hub) => (
          <section key={hub.id} className="liquid-shelf-section">
            <div
              style={{
                display: 'flex',
                alignItems: 'baseline',
                justifyContent: 'space-between',
                marginBottom: 14,
              }}
            >
              <div>
                <h3
                  style={{
                    fontFamily: "'Bricolage Grotesque', var(--font-display, sans-serif)",
                    fontSize: 18,
                    fontWeight: 750,
                    letterSpacing: '-0.02em',
                    color: '#ffffff',
                    margin: 0,
                  }}
                >
                  {hub.label}
                </h3>
                {hub.reason && (
                  <p
                    style={{
                      fontSize: 12.5,
                      color: 'var(--text-dim, rgba(255, 255, 255, 0.6))',
                      margin: '2px 0 0 0',
                    }}
                  >
                    {hub.reason}
                  </p>
                )}
              </div>
            </div>

            {/* Horizontal Scroll Carousel */}
            <div
              className="liquid-carousel"
              style={{
                display: 'flex',
                gap: 16,
                overflowX: 'auto',
                padding: '4px 4px 16px 4px',
                scrollBehavior: 'smooth',
                scrollbarWidth: 'none',
              }}
            >
              {hub.tracks.map((track: any) => (
                <LiquidAlbumCard
                  key={track.id || `${track.title}-${track.artist}`}
                  track={track}
                  onPlay={() => handlePlay(track)}
                  onContextMenu={(anchor) => triggerContextMenu(track, anchor)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};

// 160x160px rounded album/track card with frosted Play button on hover
const LiquidAlbumCard = memo(({
  track,
  onPlay,
  onContextMenu,
}: {
  track: any;
  onPlay: () => void;
  onContextMenu: (anchor: DOMRect | { x: number; y: number }) => void;
}) => {
  const [hovered, setHovered] = useState(false);

  return (
    <div
      className="liquid-album-card"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={onPlay}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu({ x: e.clientX, y: e.clientY });
      }}
      style={{
        flex: '0 0 160px',
        width: 160,
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* 160x160px Cover Card */}
      <div
        style={{
          width: 160,
          height: 160,
          borderRadius: 16,
          position: 'relative',
          overflow: 'hidden',
          boxShadow: hovered 
            ? '0 16px 36px -8px rgba(0, 0, 0, 0.65), 0 0 18px rgba(var(--accent-rgb, 139, 92, 246), 0.22)'
            : '0 10px 30px -10px rgba(0, 0, 0, 0.45)',
          transform: hovered ? 'translateY(-4px)' : 'translateY(0)',
          transition: 'transform 0.25s cubic-bezier(0.2, 0, 0, 1), box-shadow 0.25s cubic-bezier(0.2, 0, 0, 1)',
        }}
      >
        <TrackCover
          src={track.cover_url}
          path={track.path || track.url}
          title={track.title}
          artist={track.artist}
          size={160}
          radius={16}
        />

        {/* Bottom-right Frosted Play Button on Hover */}
        <div
          style={{
            position: 'absolute',
            right: 10,
            bottom: 10,
            width: 38,
            height: 38,
            borderRadius: 9999,
            background: 'rgba(255, 255, 255, 0.92)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 6px 18px rgba(0, 0, 0, 0.45)',
            opacity: hovered ? 1 : 0,
            transform: hovered ? 'translateY(0) scale(1)' : 'translateY(6px) scale(0.9)',
            transition: 'all 0.25s cubic-bezier(0.2, 0, 0, 1)',
            zIndex: 3,
          }}
          onClick={(e) => {
            e.stopPropagation();
            onPlay();
          }}
        >
          <Play size={16} fill="#000000" color="#000000" style={{ marginLeft: 2 }} />
        </div>

        {/* Top-right More Options Trigger */}
        <button
          type="button"
          title="More options"
          aria-label="More options"
          onClick={(e) => {
            e.stopPropagation();
            onContextMenu(e.currentTarget.getBoundingClientRect());
          }}
          style={{
            position: 'absolute',
            top: 8,
            right: 8,
            width: 28,
            height: 28,
            borderRadius: '50%',
            background: 'rgba(0, 0, 0, 0.5)',
            border: 'none',
            color: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: hovered ? 1 : 0,
            transition: 'opacity 0.2s ease',
            zIndex: 3,
            cursor: 'pointer',
          }}
        >
          <MoreVertical size={14} />
        </button>
      </div>

      {/* Title & Artist */}
      <div style={{ marginTop: 8, width: 160 }}>
        <div
          style={{
            fontSize: 13,
            fontWeight: 650,
            color: '#ffffff',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            lineHeight: 1.3,
          }}
          title={track.title}
        >
          {track.title}
        </div>
        <div
          style={{
            fontSize: 11.5,
            color: 'var(--text-dim, rgba(255, 255, 255, 0.6))',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            marginTop: 2,
          }}
          title={track.artist}
        >
          {track.artist || 'Unknown Artist'}
        </div>
        <SongSources track={track} />
      </div>
    </div>
  );
});
