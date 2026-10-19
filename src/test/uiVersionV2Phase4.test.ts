import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createElement } from 'react';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import { useStore } from '../store';
import { LastfmView } from '../components/LastfmView';
import { ListenbrainzView } from '../components/ListenbrainzView';
import { ListeningInsightsView } from '../components/ListeningInsightsView';
import { AideoLabView } from '../components/AideoLabView';
import { SettingsView } from '../components/SettingsView';
import { AddToPlaylistModal } from '../components/AddToPlaylistModal';
import { CastSelector } from '../components/CastSelector';
import { AideoPrompt } from '../components/AideoPrompt';
import { TagEditorModal } from '../components/TagEditorModal';
import { TrackContextMenu } from '../components/TrackContextMenu';
import { ToastContainer } from '../components/Toast';

// Mock Tauri invoke & dialog APIs
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockImplementation((cmd: string) => {
    if (cmd === 'get_close_to_tray') return Promise.resolve(false);
    if (cmd === 'get_cache_size_info') return Promise.resolve({ bytes: 1048576, formatted: '1.0 MB', count: 12 });
    if (cmd === 'get_dependencies_status') return Promise.resolve({});
    if (cmd === 'get_remote_connection_url') return Promise.resolve('http://192.168.1.50:1420');
    if (cmd === 'get_recommendation_exclusions') return Promise.resolve([]);
    if (cmd === 'get_recommendation_recordings') return Promise.resolve([]);
    if (cmd === 'get_listening_insights') {
      return Promise.resolve({
        total_plays: 100,
        total_listening_time_secs: 18000,
        skip_count: 10,
        skip_rate: 10.5,
        audiophile_stats: {
          total_analyzed: 100,
          bit_perfect_count: 85,
          hi_res_count: 50,
          lossless_count: 90,
          avg_sample_rate: 44100,
        },
        top_artists: [{ artist: 'Astral Echoes', play_count: 42 }],
        top_songs: [{ title: 'Celestial Reverie', artist: 'Astral Echoes', play_count: 24, track_path: 'C:\\Music\\song1.flac' }],
        top_albums: [{ album: 'Aetheria', artist: 'Astral Echoes', play_count: 30 }],
        top_genres: [{ genre: 'Electronic', play_count: 55 }],
        hourly_activity: [{ hour: 14, play_count: 20 }],
        daily_activity: [{ day: 1, play_count: 15 }],
        source_distribution: [{ source: 'local', play_count: 100 }],
      });
    }
    return Promise.resolve(null);
  }),
}));

vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: vi.fn().mockResolvedValue(null),
}));

vi.mock('@tauri-apps/plugin-opener', () => ({
  openUrl: vi.fn().mockResolvedValue(undefined),
}));

describe('UI v2.0 Phase 4: Bento Grids, Echo Grouped Settings & Unified Modals', () => {
  beforeEach(() => {
    cleanup();
    useStore.setState({
      uiVersion: 'v2',
      legacyUiMode: false,
      lastfmSessionKey: 'test_session_key',
      lastfmUser: {
        name: 'test_lastfm_user',
        realname: 'Test Listener',
        playcount: '1500',
        artist_count: '240',
        track_count: '980',
        country: 'United States',
      },
      lastfmRecent: [
        { name: 'Song 1', artist: { '#text': 'Artist 1' }, date: { '#text': '12 Oct 2026' } },
      ],
      lastfmTopArtists: [
        { name: 'Artist 1', playcount: '120' },
      ],
      fetchLastfmDashboard: vi.fn().mockResolvedValue(undefined),
      listenbrainzToken: 'test_lb_token',
      listenbrainzUsername: 'test_lb_user',
      playlistModalTrack: null,
      tagEditorTrack: null,
      tagEditorBatchTracks: [],
      upnp_devices: [],
      chromecast_devices: [],
      tracks: [
        {
          id: 1,
          path: 'C:\\Music\\song1.flac',
          title: 'Celestial Reverie',
          artist: 'Astral Echoes',
          album: 'Aetheria',
          duration: 240,
          format: 'FLAC',
          loved: 0,
          disliked: 0,
          lyric_offset: 0,
        },
      ],
      playlists: [
        { id: 1, name: 'Ambient Chill' },
      ],
      playback: {
        ...useStore.getState().playback,
        status: 'Stopped',
        position_secs: 0,
        volume: 0.8,
      },
      dsp: {
        ...useStore.getState().dsp,
        enabled: true,
        eq_enabled: true,
        eq_graphic_gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      },
    });
  });

  describe('1. Bento-Grid Listening Insights & Scrobbling Views', () => {
    it('renders LastfmView with v2-surface-card, v2-bento-card, and v2-stat-mono in v2', () => {
      useStore.setState({ uiVersion: 'v2' });
      const { container } = render(createElement(LastfmView));

      const cards = container.querySelectorAll('.v2-surface-card');
      expect(cards.length).toBeGreaterThan(0);

      const monoStats = container.querySelectorAll('.v2-stat-mono');
      expect(monoStats.length).toBeGreaterThan(0);
    });

    it('renders ListenbrainzView with v2-surface-card and v2-stat-mono counters in v2', () => {
      useStore.setState({ uiVersion: 'v2' });
      const { container } = render(createElement(ListenbrainzView));

      const cards = container.querySelectorAll('.v2-surface-card');
      expect(cards.length).toBeGreaterThan(0);

      const monoStats = container.querySelectorAll('.v2-stat-mono');
      expect(monoStats.length).toBeGreaterThan(0);
    });

    it('renders ListeningInsightsView with v2-bento-grid, v2-surface-card and v2-stat-mono', async () => {
      useStore.setState({ uiVersion: 'v2' });
      let rendered: any;
      await act(async () => {
        rendered = render(createElement(ListeningInsightsView));
      });

      const grid = rendered.container.querySelector('.v2-bento-grid');
      expect(grid).not.toBeNull();

      const cards = rendered.container.querySelectorAll('.v2-surface-card');
      expect(cards.length).toBeGreaterThan(0);

      const monoStats = rendered.container.querySelectorAll('.v2-stat-mono');
      expect(monoStats.length).toBeGreaterThan(0);
    });

    it('renders AideoLabView with v2-bento-card toolbar in v2', () => {
      useStore.setState({ uiVersion: 'v2' });
      const { container } = render(createElement(AideoLabView));

      const bentoCards = container.querySelectorAll('.v2-bento-card');
      expect(bentoCards.length).toBeGreaterThan(0);
    });
  });

  describe('2. Echo-Music / iOS Grouped Settings & UI Version Switcher', () => {
    it('renders SettingsView with sticky category pill bar and 5 grouped categories', () => {
      useStore.setState({ uiVersion: 'v2' });
      const { container } = render(createElement(SettingsView));

      const pillBar = container.querySelector('.settings-category-pill-bar');
      expect(pillBar).not.toBeNull();

      // Check category pills with proper accessibility names
      expect(screen.getByRole('button', { name: 'Appearance' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Audio & Hardware' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Library' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Accounts & Scrobbling' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Remote & System' })).toBeInTheDocument();

      const groupedContainer = container.querySelector('.settings-grouped-container');
      expect(groupedContainer).not.toBeNull();
    });

    it('displays UI Version Card and toggles uiVersion between v2 and v1-legacy', () => {
      useStore.setState({ uiVersion: 'v2', legacyUiMode: false });
      render(createElement(SettingsView));

      expect(screen.getByText('Aideo UI Version')).toBeInTheDocument();
      expect(screen.getByText(/Aideo UI v2\.0 — Liquid Glass/)).toBeInTheDocument();
      expect(screen.getByText(/Aideo UI v1\.0 — Legacy Mode/)).toBeInTheDocument();

      // Click Legacy Mode card
      const legacyOption = screen.getByText(/Aideo UI v1\.0 — Legacy Mode/);
      act(() => {
        fireEvent.click(legacyOption);
      });

      expect(useStore.getState().uiVersion).toBe('v1-legacy');
      expect(useStore.getState().legacyUiMode).toBe(true);

      // Click Liquid Glass card
      const v2Option = screen.getByText(/Aideo UI v2\.0 — Liquid Glass/);
      act(() => {
        fireEvent.click(v2Option);
      });

      expect(useStore.getState().uiVersion).toBe('v2');
      expect(useStore.getState().legacyUiMode).toBe(false);
    });

    it('hides classic layout controls in v2 and expands them in v1-legacy mode', () => {
      // In v2 mode
      useStore.setState({ uiVersion: 'v2', legacyUiMode: false });
      const viewV2 = render(createElement(SettingsView));

      expect(screen.queryByText('Home Page Layout')).toBeNull();
      expect(screen.queryByText('Theater & Fullscreen Style')).toBeNull();
      viewV2.unmount();

      // In v1-legacy mode
      useStore.setState({ uiVersion: 'v1-legacy', legacyUiMode: true });
      render(createElement(SettingsView));

      expect(screen.getByText('Home Page Layout')).toBeInTheDocument();
      expect(screen.getByText('Theater & Fullscreen Style')).toBeInTheDocument();
      expect(screen.getByText('Theater Playback HUD Style')).toBeInTheDocument();
      expect(screen.getByText('Player Bar Style')).toBeInTheDocument();
      expect(screen.getByText('Library Page Style')).toBeInTheDocument();
    });
  });

  describe('3. Unified Liquid Glass Modals & Context Menus', () => {
    it('renders AddToPlaylistModal with v2-liquid-glass and v2-modal-overlay in v2', () => {
      useStore.setState({
        uiVersion: 'v2',
        playlistModalTrack: {
          id: 1,
          path: 'C:\\Music\\song1.flac',
          title: 'Celestial Reverie',
          artist: 'Astral Echoes',
          album: 'Aetheria',
          duration: 240,
          format: 'FLAC',
          loved: 0,
          disliked: 0,
          lyric_offset: 0,
        },
      });

      const { container } = render(createElement(AddToPlaylistModal));
      const overlay = container.querySelector('.modal-overlay');
      expect(overlay).not.toBeNull();
      expect(overlay?.classList.contains('v2-modal-overlay')).toBe(true);

      const content = container.querySelector('.modal-content');
      expect(content).not.toBeNull();
      expect(content?.classList.contains('v2-liquid-glass')).toBe(true);
    });

    it('renders CastSelector dropdown with v2-liquid-glass in v2', () => {
      useStore.setState({ uiVersion: 'v2', upnp_devices: [], chromecast_devices: [] });
      const { container } = render(createElement(CastSelector));

      const toggleBtn = screen.getByTitle('Network Audio Streamer (DLNA & Cast)');
      act(() => {
        fireEvent.click(toggleBtn);
      });

      const dropdown = container.querySelector('.cast-selector-dropdown');
      expect(dropdown).not.toBeNull();
      expect(dropdown?.classList.contains('v2-liquid-glass')).toBe(true);
    });

    it('renders AideoPrompt with v2-liquid-glass and v2-modal-overlay in v2', () => {
      useStore.setState({ uiVersion: 'v2' });
      const { container } = render(
        createElement(AideoPrompt, {
          title: 'Enter New Name',
          placeholder: 'Playlist name...',
          actionLabel: 'Confirm',
          onClose: vi.fn(),
          onSubmit: vi.fn(),
        })
      );

      const overlay = container.querySelector('.modal-overlay');
      expect(overlay).not.toBeNull();
      expect(overlay?.classList.contains('v2-modal-overlay')).toBe(true);

      const content = container.querySelector('.modal-content');
      expect(content).not.toBeNull();
      expect(content?.classList.contains('v2-liquid-glass')).toBe(true);
    });

    it('renders TagEditorModal with v2-liquid-glass and v2-modal-overlay in v2', () => {
      useStore.setState({
        uiVersion: 'v2',
        tagEditorTrack: {
          id: 1,
          path: 'C:\\Music\\song1.flac',
          title: 'Celestial Reverie',
          artist: 'Astral Echoes',
          album: 'Aetheria',
          duration: 240,
          format: 'FLAC',
          loved: 0,
          disliked: 0,
          lyric_offset: 0,
        },
      });

      const { container } = render(createElement(TagEditorModal));
      const overlay = container.querySelector('.modal-overlay');
      expect(overlay).not.toBeNull();
      expect(overlay?.classList.contains('v2-modal-overlay')).toBe(true);

      const box = container.querySelector('.modal-box');
      expect(box).not.toBeNull();
      expect(box?.classList.contains('v2-liquid-glass')).toBe(true);
    });

    it('renders TrackContextMenu with v2-liquid-glass in v2', () => {
      useStore.setState({ uiVersion: 'v2' });
      render(
        createElement(TrackContextMenu, {
          track: {
            id: 1,
            path: 'C:\\Music\\song1.flac',
            title: 'Celestial Reverie',
            artist: 'Astral Echoes',
            album: 'Aetheria',
            duration: 240,
            format: 'FLAC',
            loved: 0,
            disliked: 0,
            lyric_offset: 0,
          },
          anchor: { x: 100, y: 100 },
          onClose: vi.fn(),
        })
      );

      const menu = document.querySelector('.track-action-menu');
      expect(menu).not.toBeNull();
      expect(menu?.classList.contains('v2-liquid-glass')).toBe(true);
    });

    it('renders Toast card with v2-liquid-glass in v2', () => {
      useStore.setState({ uiVersion: 'v2' });
      render(createElement(ToastContainer));

      act(() => {
        window.dispatchEvent(
          new CustomEvent('ui-toast', {
            detail: { message: 'Liquid Glass Toast Notification', type: 'success' },
          })
        );
      });

      const toastCard = document.querySelector('.toast-card');
      expect(toastCard).not.toBeNull();
      expect(toastCard?.classList.contains('v2-liquid-glass')).toBe(true);
    });
  });
});
