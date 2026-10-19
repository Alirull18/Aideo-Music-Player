import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createElement } from 'react';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { useStore } from '../store';
import { LiquidPageHeader } from '../components/common/LiquidPageHeader';
import { LiquidGlassHome } from '../components/aideo/LiquidGlassHome';
import { AideoView } from '../components/AideoView';
import { LibraryView } from '../components/LibraryView';
import { AlbumsView } from '../components/AlbumsView';
import { ChartsView } from '../components/ChartsView';
import { DownloadedView } from '../components/DownloadedView';
import type { ChartPage } from '../utils/charts';

const mockTracks: any[] = [
  {
    id: 1,
    path: 'C:\\Music\\track1.flac',
    title: 'Autumn Leaves',
    artist: 'Miles Davis',
    album: 'Somethin Else',
    duration: 360,
    format: 'FLAC',
    bitrate: 960000,
    sample_rate: 96000,
    bit_depth: 24,
    channels: 2,
    year: 1958,
    genre: 'Jazz',
    lyric_offset: 0,
  },
  {
    id: 2,
    path: 'C:\\Music\\track2.mp3',
    title: 'Blue in Green',
    artist: 'Bill Evans',
    album: 'Kind of Blue',
    duration: 327,
    format: 'MP3',
    bitrate: 320000,
    sample_rate: 44100,
    channels: 2,
    year: 1959,
    genre: 'Jazz',
    lyric_offset: 0,
  },
  {
    id: 3,
    path: 'C:\\Music\\track3.flac',
    title: 'So What',
    artist: 'Miles Davis',
    album: 'Kind of Blue',
    duration: 562,
    format: 'FLAC',
    bitrate: 1411000,
    sample_rate: 44100,
    bit_depth: 16,
    channels: 2,
    year: 1959,
    genre: 'Jazz',
    lyric_offset: 0,
  },
  {
    id: 4,
    path: 'C:\\Music\\track4.wav',
    title: 'Freddie Freeloader',
    artist: 'Miles Davis',
    album: 'Kind of Blue',
    duration: 589,
    format: 'WAV',
    bitrate: 1411000,
    sample_rate: 44100,
    channels: 2,
    year: 1959,
    genre: 'Jazz',
    lyric_offset: 0,
  },
  {
    id: 5,
    path: 'C:\\Music\\track5.flac',
    title: 'Flamenco Sketches',
    artist: 'Miles Davis',
    album: 'Kind of Blue',
    duration: 566,
    format: 'FLAC',
    bitrate: 960000,
    sample_rate: 96000,
    channels: 2,
    year: 1959,
    genre: 'Jazz',
    lyric_offset: 0,
  },
  {
    id: 6,
    path: 'C:\\Music\\track6.flac',
    title: 'All Blues',
    artist: 'Miles Davis',
    album: 'Kind of Blue',
    duration: 693,
    format: 'FLAC',
    bitrate: 960000,
    sample_rate: 96000,
    channels: 2,
    year: 1959,
    genre: 'Jazz',
    lyric_offset: 0,
  },
  {
    id: 7,
    path: 'C:\\Users\\User\\Music\\Aideo Downloads\\Offline Song.mp3',
    title: 'Offline Song',
    artist: 'Local Hero',
    album: 'Offline Album',
    duration: 200,
    format: 'MP3',
    bitrate: 320000,
    sample_rate: 44100,
    channels: 2,
    year: 2024,
    genre: 'Indie',
    lyric_offset: 0,
  },
];

const mockChartPage: ChartPage = {
  source: 'lastfm',
  source_label: 'Last.fm',
  scope_label: 'Worldwide',
  period_label: 'Current popularity',
  updated_at: null,
  offset: 0,
  limit: 20,
  total: null,
  has_more: false,
  fallback: null,
  entries: [
    {
      chart_id: 'lastfm:1:solar:pulse',
      rank: 1,
      title: 'Solar Pulse',
      artist: 'Stellar Unit',
      artwork_url: null,
      previous_rank: 2,
      weeks_on_chart: 5,
      listen_count: 5000000,
      recording_mbid: null,
      playback_track: {
        id: 'vid-1',
        title: 'Solar Pulse',
        artist: 'Stellar Unit',
        cover_url: null,
        duration_raw: '4:15',
        url: 'https://youtube.test/solar-pulse',
        recommendation_source: 'Last.fm chart',
      },
    },
    {
      chart_id: 'lastfm:2:lunar:drift',
      rank: 2,
      title: 'Lunar Drift',
      artist: 'Orbit Collective',
      artwork_url: null,
      previous_rank: 1,
      weeks_on_chart: 8,
      listen_count: 3200000,
      recording_mbid: null,
      playback_track: null,
    },
  ],
};

describe('Aideo UI v2.0 ("Liquid Glass Edition") Phase 2 Suite', () => {
  beforeEach(() => {
    localStorage.clear();
    cleanup();
    vi.clearAllMocks();
    useStore.setState({
      uiVersion: 'v2',
      legacyUiMode: false,
      aideoPageDesign: 'liquid',
      libraryDesign: 'liquid',
      tracks: [...mockTracks],
      history: [mockTracks[0], mockTracks[1]], // only 2 recent tracks
      currentTrack: null,
      isPlaying: false,
      queue: [],
      discoveryData: {
        recommendations: mockTracks.slice(2, 4).map(t => ({ ...t, url: t.path, source_context: { recording_id: String(t.id), sources: [] } })),
        recommended: mockTracks.slice(2, 4),
        trending: mockTracks.slice(4, 6),
        global_charts: mockTracks.slice(4, 6),
        recently_played: [],
        heavy_rotation: [],
        forgotten_gems: [],
        mixed_for_you: [],
        playlist_mixes: [],
        deep_cuts: [],
        forgotten_favorites: [],
        because_you_listened_to: null,
      } as any,
    } as any);

    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === 'get_worldwide_leaderboard') return mockChartPage;
      if (cmd === 'get_cache_size_info') {
        return { total_mb: 48.5, file_count: 6, limit_gb: 2.5 };
      }
      if (cmd === 'clean_missing_tracks') return 3;
      if (cmd === 'get_library') return mockTracks;
      return null;
    });
  });

  describe('1. Reusable Translucent Page Header (LiquidPageHeader.tsx)', () => {
    it('renders title, subtitle, pill search input, and filter chips', () => {
      const handleFilter = vi.fn();
      const handleSearch = vi.fn();

      render(
        createElement(LiquidPageHeader, {
          title: 'Top Charts',
          subtitle: 'Global music trends',
          search: {
            value: 'Miles',
            onChange: handleSearch,
            placeholder: 'Search charts...',
          },
          filterChips: [
            { id: 'lastfm', label: 'Last.fm', role: 'tab' },
            { id: 'billboard', label: 'Billboard', role: 'tab' },
          ],
          activeFilter: 'lastfm',
          onFilterChange: handleFilter,
        })
      );

      expect(screen.getByText('Top Charts')).toBeInTheDocument();
      expect(screen.getByText('Global music trends')).toBeInTheDocument();

      const searchInput = screen.getByPlaceholderText('Search charts...');
      expect(searchInput).toHaveValue('Miles');
      fireEvent.change(searchInput, { target: { value: 'Coltrane' } });
      expect(handleSearch).toHaveBeenCalledWith('Coltrane');

      const billboardTab = screen.getByRole('tab', { name: 'Billboard' });
      expect(billboardTab).toBeInTheDocument();
      fireEvent.click(billboardTab);
      expect(handleFilter).toHaveBeenCalledWith('billboard');
    });

    it('clears search query when clear button is clicked', () => {
      const handleSearch = vi.fn();
      const handleClear = vi.fn();

      render(
        createElement(LiquidPageHeader, {
          title: 'Library',
          search: {
            value: 'Jazz',
            onChange: handleSearch,
            onClear: handleClear,
          },
        })
      );

      const clearBtn = screen.getByLabelText('Clear search');
      fireEvent.click(clearBtn);
      expect(handleClear).toHaveBeenCalled();
    });
  });

  describe('2. LiquidGlassHome Quick Picks Backfill (LiquidGlassHome.tsx)', () => {
    it('backfills recent quick picks to guarantee 6 tracks even with fewer local history items', () => {
      render(createElement(LiquidGlassHome));

      // With only 2 local history items, it backfills from discovery (recommended & trending) to get 6 tracks
      const quickPillButtons = screen.getAllByRole('button', { name: /Play / });
      // There must be at least 6 quick pick cards
      expect(quickPillButtons.length).toBeGreaterThanOrEqual(6);

      // Verify history items are present
      expect(screen.getByText('Autumn Leaves')).toBeInTheDocument();
      expect(screen.getByText('Blue in Green')).toBeInTheDocument();

      // Verify backfilled items from discovery are present
      expect(screen.getAllByText('So What').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Freddie Freeloader').length).toBeGreaterThan(0);

      // Verify circular Play button on hero card
      const heroPlayBtn = screen.getByRole('button', { name: 'Play' });
      expect(heroPlayBtn).toBeInTheDocument();
      expect(heroPlayBtn.style.borderRadius).toBe('50%');
    });

    it('handles tracks with name instead of title and backfills successfully', () => {
      useStore.setState({
        history: [],
        tracks: [],
        discoveryData: {
          recommendations: [
            { id: 'c1', name: 'Chart Track Alpha', artist: 'Chart Artist', url: 'https://test/1' } as any,
            { id: 'c2', name: 'Chart Track Beta', artist: 'Chart Artist', url: 'https://test/2' } as any,
          ],
          global_charts: [
            { id: 'c3', name: 'Chart Track Gamma', artist: 'Chart Artist', url: 'https://test/3' } as any,
            { id: 'c4', name: 'Chart Track Delta', artist: 'Chart Artist', url: 'https://test/4' } as any,
            { id: 'c5', name: 'Chart Track Epsilon', artist: 'Chart Artist', url: 'https://test/5' } as any,
            { id: 'c6', name: 'Chart Track Zeta', artist: 'Chart Artist', url: 'https://test/6' } as any,
          ],
        } as any,
      } as any);

      render(createElement(LiquidGlassHome));
      expect(screen.getByText('Chart Track Alpha')).toBeInTheDocument();
      expect(screen.getByText('Chart Track Zeta')).toBeInTheDocument();
    });
  });

  describe('3. AideoView UI v2 Defaults and Preservation (AideoView.tsx)', () => {
    it('defaults to LiquidGlassHome and hides multi-theme switcher in v2 mode', () => {
      useStore.setState({ uiVersion: 'v2', aideoPageDesign: undefined });
      const { container } = render(createElement(AideoView));

      // Layout selector switcher should be hidden in v2
      expect(container.querySelector('.unified-layout-filter')).toBeNull();
      // LiquidGlassHome content should be visible
      expect(container.querySelector('.ah-liquid-root')).toBeInTheDocument();
      expect(screen.getByText('All Sources')).toBeInTheDocument();
    });

    it('renders LiquidGlassHome and hides multi-theme switcher when design is liquid', () => {
      useStore.setState({ uiVersion: 'v2', aideoPageDesign: 'liquid' });
      const { container } = render(createElement(AideoView));

      expect(container.querySelector('.unified-layout-filter')).toBeNull();
      expect(container.querySelector('.ah-liquid-root')).toBeInTheDocument();
    });

    it('renders layout selector and classic view in v1-legacy mode', () => {
      useStore.setState({
        uiVersion: 'v1-legacy',
        legacyUiMode: true,
        aideoPageDesign: 'classic',
      });
      const { container } = render(createElement(AideoView));

      // Layout switcher must be present in legacy mode
      expect(container.querySelector('.unified-layout-filter')).toBeInTheDocument();
      expect(container.querySelector('.aideo-greeting-header')).toBeInTheDocument();
      expect(screen.getByText('Your library, listening history, and recommendations.')).toBeInTheDocument();
    });
  });

  describe('4. LibraryView v2 Hover-Pill Rows & Ghost Header (LibraryView.tsx)', () => {
    it('renders 56px hover-pill rows, 42x42px art, and JetBrains Mono metrics in v2', () => {
      useStore.setState({ uiVersion: 'v2', libraryDesign: 'liquid' });
      const { container } = render(createElement(LibraryView));

      // v2 hover pill rows have .v2-hover-pill-row
      const pillRows = container.querySelectorAll('.v2-hover-pill-row');
      expect(pillRows.length).toBeGreaterThan(0);

      // 42x42px thumbnails
      const thumbs = container.querySelectorAll('.v2-thumb-42');
      expect(thumbs.length).toBeGreaterThan(0);

      // Header should be LiquidPageHeader
      expect(screen.getByTestId('liquid-page-header')).toBeInTheDocument();

      // Ghost table header sort column and select all checkbox
      expect(container.querySelector('.v2-ghost-header')).toBeInTheDocument();
      expect(screen.getByText('Title')).toBeInTheDocument();
      expect(screen.getByLabelText('Select all tracks')).toBeInTheDocument();
    });

    it('shows preview sort direction arrow on hover over sortable table headers', () => {
      useStore.setState({ uiVersion: 'v2', libraryDesign: 'liquid' });
      render(createElement(LibraryView));

      const titleHeader = screen.getByText('Title').closest('th');
      expect(titleHeader).toBeInTheDocument();
      expect(titleHeader).toHaveClass('v2-th-sortable');

      // Hover over Title header
      fireEvent.mouseEnter(titleHeader!);
      expect(titleHeader?.querySelector('.v2-sort-arrow.hover-preview')).toBeInTheDocument();

      fireEvent.mouseLeave(titleHeader!);
      expect(titleHeader?.querySelector('.v2-sort-arrow.hover-preview')).toBeNull();
    });

    it('displays mini-equalizer indicator for actively playing track in v2', () => {
      useStore.setState({
        uiVersion: 'v2',
        currentTrack: mockTracks[0],
        playback: { current_track: mockTracks[0].path, is_playing: true } as any,
        isPlaying: true,
      } as any);
      const { container } = render(createElement(LibraryView));

      const miniEq = container.querySelector('.v2-mini-equalizer');
      expect(miniEq).toBeInTheDocument();
      expect(miniEq?.querySelectorAll('span').length).toBe(3);
    });

    it('preserves classic table when in v1-legacy mode', () => {
      useStore.setState({
        uiVersion: 'v1-legacy',
        legacyUiMode: true,
        libraryDesign: 'classic',
      });
      const { container } = render(createElement(LibraryView));

      // In legacy mode, classic track-table is rendered without LiquidPageHeader
      expect(container.querySelector('.v2-liquid-header')).toBeNull();
      expect(container.querySelector('.track-table')).toBeInTheDocument();
    });
  });

  describe('5. AlbumsView Responsive Grid & Bottom Slide-Up Sheet (AlbumsView.tsx)', () => {
    it('renders responsive grid with 18px rounded art in v2 mode', () => {
      useStore.setState({ uiVersion: 'v2' });
      const { container } = render(createElement(AlbumsView));

      const grid = container.querySelector('.v2-album-grid');
      expect(grid).toBeInTheDocument();
      expect(screen.getByText('Somethin Else')).toBeInTheDocument();
      expect(screen.getAllByText('Kind of Blue').length).toBeGreaterThan(0);
    });

    it('opens bottom slide-up sheet (.v2-liquid-glass) on album click in v2', async () => {
      useStore.setState({ uiVersion: 'v2' });
      const { container } = render(createElement(AlbumsView));

      const albumCard = screen.getByText('Somethin Else');
      fireEvent.click(albumCard);

      await waitFor(() => {
        const sheet = container.querySelector('.gatefold-drawer.v2-liquid-glass');
        expect(sheet).toBeInTheDocument();
        expect(screen.getByLabelText('Close Drawer')).toBeInTheDocument();
        // Verify JetBrains Mono hi-res badge in drawer
        expect(screen.getAllByText('FLAC').length).toBeGreaterThan(0);
      });
    });
  });

  describe('6. ChartsView Responsive Grid & Slide-Up Telemetry Sheet (ChartsView.tsx)', () => {
    it('renders LiquidPageHeader, source tabs, and responsive card grid in v2', async () => {
      useStore.setState({ uiVersion: 'v2' });
      render(createElement(ChartsView));

      expect(await screen.findByText('Solar Pulse')).toBeInTheDocument();
      expect(screen.getByText('Lunar Drift')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Billboard' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Play Solar Pulse' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Playback unavailable for Lunar Drift' })).toBeDisabled();
    });

    it('opens bottom slide-up sheet on chart card click in v2', async () => {
      useStore.setState({ uiVersion: 'v2' });
      const { container } = render(createElement(ChartsView));

      const songText = await screen.findByText('Solar Pulse');
      fireEvent.click(songText);

      await waitFor(() => {
        const sheet = container.querySelector('.v2-liquid-glass');
        expect(sheet).toBeInTheDocument();
        expect(screen.getByText('RANK #1')).toBeInTheDocument();
        expect(screen.getByText('HI-FI STREAM')).toBeInTheDocument();
        expect(screen.getByText('5.0M')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Play Track' })).toBeInTheDocument();
      });
    });

    it('preserves legacy ledger table in v1-legacy mode', async () => {
      useStore.setState({ uiVersion: 'v1-legacy', legacyUiMode: true });
      const { container } = render(createElement(ChartsView));

      expect(await screen.findByText('Solar Pulse')).toBeInTheDocument();
      expect(container.querySelector('.charts-ledger')).toBeInTheDocument();
      expect(container.querySelector('.charts-number-one')).toBeInTheDocument();
    });
  });

  describe('7. DownloadedView v2 Surface Cards & Clean Missing Files (DownloadedView.tsx)', () => {
    it('renders LiquidPageHeader, 3 v2 surface cards, and offline tracks', async () => {
      useStore.setState({
        uiVersion: 'v2',
        tracks: [
          {
            id: 10,
            path: 'C:\\Users\\User\\Music\\Aideo Downloads\\Offline Song.mp3',
            title: 'Offline Song',
            artist: 'Local Hero',
            format: 'MP3',
            duration: 200,
          } as any,
        ],
      });

      const { container } = render(createElement(DownloadedView));

      expect(screen.getByText('Downloaded & Offline Cache')).toBeInTheDocument();

      await waitFor(() => {
        const surfaceCards = container.querySelectorAll('.v2-surface-card');
        expect(surfaceCards.length).toBe(3);
        expect(screen.getByText('Storage Utilization')).toBeInTheDocument();
        expect(screen.getByText('Cache Policy')).toBeInTheDocument();
        expect(screen.getByText('Library Maintenance')).toBeInTheDocument();
      });

      expect(screen.getByText('Offline Song')).toBeInTheDocument();
    });

    it('invokes clean_missing_tracks on 1-click Clean Missing Files button click', async () => {
      useStore.setState({ uiVersion: 'v2' });
      render(createElement(DownloadedView));

      const cleanBtn = await screen.findByRole('button', { name: 'Clean Missing Files' });
      fireEvent.click(cleanBtn);

      await waitFor(() => {
        expect(invoke).toHaveBeenCalledWith('clean_missing_tracks');
      });
    });

    it('preserves legacy layout in v1-legacy mode', () => {
      useStore.setState({ uiVersion: 'v1-legacy', legacyUiMode: true });
      const { container } = render(createElement(DownloadedView));

      expect(container.querySelector('.v2-surface-card')).toBeNull();
      expect(screen.getByText('Downloaded & Offline Cache')).toBeInTheDocument();
    });
  });
});
