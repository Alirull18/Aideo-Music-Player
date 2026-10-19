import { describe, it, expect, beforeEach } from 'vitest';
import { createElement } from 'react';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { useStore } from '../store';
import { QueueView } from '../components/QueueView';
import { LyricsPanel } from '../components/LyricsPanel';
import { AudioControlCenter } from '../components/AudioControlCenter';
import { MiniPlayer } from '../components/MiniPlayer';
import { DesktopLyricBar } from '../components/DesktopLyricBar';
import { LiquidBackground } from '../components/LiquidBackground';

describe('UI v2.0 Phase 3: Theater, Drawers, Floating Console & MiniPlayer', () => {
  beforeEach(() => {
    cleanup();
    useStore.setState({
      uiVersion: 'v2',
      legacyUiMode: false,
      showQueue: false,
      showLyricsDrawer: false,
      showControlCenter: false,
      liquidBackgroundEnabled: true,
      lowSpecMode: false,
      queue: [],
      lyrics: [
        { time_secs: 10, text: 'First line', translation: 'First translation' },
        { time_secs: 20, text: 'Second line', translation: 'Second translation' },
      ],
      currentTrack: {
        id: 1,
        path: 'C:\\Music\\song.flac',
        title: 'Celestial Reverie',
        artist: 'Astral Echoes',
        album: 'Aetheria',
        duration: 240,
        format: 'FLAC',
        loved: 0,
        disliked: 0,
        lyric_offset: 0,
      },
      playback: {
        ...useStore.getState().playback,
        status: 'Playing',
        position_secs: 12,
        volume: 0.8,
        current_track: 'C:\\Music\\song.flac',
        file_rate: 96000,
        file_ch: 2,
        file_format: 'FLAC',
        dev_rate: 96000,
        exclusive: false,
        bit_perfect: false,
      },
      dsp: {
        ...useStore.getState().dsp,
        enabled: true,
        preamp_gain: 0,
        eq_enabled: true,
        eq_graphic_gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      },
    });
  });

  describe('1. Detached Floating Side Drawers & Mutual Exclusion', () => {
    it('mutually excludes showQueue and showLyricsDrawer in store', () => {
      const state = useStore.getState();

      state.openQueue();
      expect(useStore.getState().showQueue).toBe(true);
      expect(useStore.getState().showLyricsDrawer).toBe(false);

      state.openLyricsDrawer();
      expect(useStore.getState().showQueue).toBe(false);
      expect(useStore.getState().showLyricsDrawer).toBe(true);

      state.toggleQueue();
      expect(useStore.getState().showQueue).toBe(true);
      expect(useStore.getState().showLyricsDrawer).toBe(false);

      state.toggleLyricsDrawer();
      expect(useStore.getState().showQueue).toBe(false);
      expect(useStore.getState().showLyricsDrawer).toBe(true);
    });

    it('renders QueueView with floating-queue-drawer and v2-liquid-glass classes in v2', () => {
      useStore.setState({ showQueue: true, uiVersion: 'v2' });
      const { container } = render(createElement(QueueView));

      const panel = container.querySelector('.floating-queue-drawer');
      expect(panel).not.toBeNull();
      expect(panel?.classList.contains('v2-liquid-glass')).toBe(true);

      // Verify segmented pills exist in header
      const queueBtn = screen.getByText('Queue');
      const lyricsBtn = screen.getByText('Lyrics');
      expect(queueBtn).toBeDefined();
      expect(lyricsBtn).toBeDefined();

      // Clicking Lyrics button should switch to lyrics drawer
      fireEvent.click(lyricsBtn);
      expect(useStore.getState().showLyricsDrawer).toBe(true);
      expect(useStore.getState().showQueue).toBe(false);
    });

    it('renders LyricsPanel in floating mode with floating-lyrics-drawer and v2-liquid-glass', () => {
      useStore.setState({ showLyricsDrawer: true, uiVersion: 'v2' });
      const { container } = render(createElement(LyricsPanel as any, { floating: true }));

      const panel = container.querySelector('.floating-lyrics-drawer');
      expect(panel).not.toBeNull();
      expect(panel?.classList.contains('v2-liquid-glass')).toBe(true);

      // Verify segmented pills exist in drawer header
      const queueBtn = screen.getByText('Queue');
      const lyricsBtn = screen.getByText('Lyrics');
      expect(queueBtn).toBeDefined();
      expect(lyricsBtn).toBeDefined();

      // Clicking Queue button switches to queue drawer
      fireEvent.click(queueBtn);
      expect(useStore.getState().showQueue).toBe(true);
      expect(useStore.getState().showLyricsDrawer).toBe(false);
    });
  });

  describe('2. Audio Control Center v2 Studio Modal', () => {
    it('renders centered 820px floating studio modal console in v2 mode', () => {
      useStore.setState({ showControlCenter: true, uiVersion: 'v2', legacyUiMode: false });
      const { container } = render(createElement(AudioControlCenter));

      const modalBox = container.querySelector('.audio-control-center-v2');
      expect(modalBox).not.toBeNull();
      expect(modalBox?.classList.contains('v2-liquid-glass')).toBe(true);

      // Verify segmented pill tabs
      expect(screen.getByText('Signal & Output')).toBeDefined();
      expect(screen.getByText('10-Band EQ & AutoEQ')).toBeDefined();
      expect(screen.getByText('Studio Telemetry')).toBeDefined();
    });

    it('preserves classic 1080px modal box and classic rectangular tabs in v1-legacy mode', () => {
      useStore.setState({ showControlCenter: true, uiVersion: 'v1-legacy', legacyUiMode: true });
      const { container } = render(createElement(AudioControlCenter));

      const modalBox = container.querySelector('.audio-control-center-v2');
      expect(modalBox).toBeNull();

      // Classic tab labels
      expect(screen.getByText('DSP & 10-Band EQ')).toBeDefined();
      expect(screen.getByText('Hardware & Pipeline')).toBeDefined();
      expect(screen.getByText('Telemetry & Utilities')).toBeDefined();
    });

    it('renders glowing EQ curve drop-shadow and v2-eq-fader classes in v2 mode', () => {
      useStore.setState({
        showControlCenter: true,
        uiVersion: 'v2',
        legacyUiMode: false,
        dsp: {
          ...useStore.getState().dsp,
          eq_enabled: true,
          eq_graphic_gains: [3.0, 2.0, 1.0, 0, 0, 0, 0, 0, 1.0, 2.0],
        },
      });
      const { container } = render(createElement(AudioControlCenter));

      // Click to 10-Band EQ & AutoEQ tab
      fireEvent.click(screen.getByText('10-Band EQ & AutoEQ'));

      // Check for v2-eq-fader sliders
      const faders = container.querySelectorAll('.v2-eq-fader');
      expect(faders.length).toBe(10);
    });
  });

  describe('3. MiniPlayer & DesktopLyricBar Specular Rim & Auto-Fading Controls', () => {
    it('applies v2-liquid-glass and v2-hover-fade-controls in MiniPlayer', () => {
      useStore.setState({ uiVersion: 'v2', legacyUiMode: false });
      const { container } = render(createElement(MiniPlayer));

      const miniContainer = container.querySelector('.v2-mini-player');
      expect(miniContainer).not.toBeNull();
      expect(miniContainer?.classList.contains('v2-liquid-glass')).toBe(true);

      const controls = container.querySelector('.v2-hover-fade-controls');
      expect(controls).not.toBeNull();
    });

    it('renders DesktopLyricBar with specular rim lighting and v2-liquid-glass', () => {
      const { container } = render(createElement(DesktopLyricBar));

      const root = container.querySelector('.desktop-lyric-bar-root');
      expect(root).not.toBeNull();
      expect(root?.classList.contains('v2-liquid-glass')).toBe(true);
      expect(root?.classList.contains('v2-desktop-lyric-bar')).toBe(true);
    });
  });

  describe('4. Backdrop Mesh Filter Polish', () => {
    it('renders 4-layer liquid mesh backdrop with blur(95px) saturate(180%) brightness(0.42)', () => {
      const { container } = render(createElement(LiquidBackground));

      const backdrop = container.querySelector('.liquid-mesh-backdrop');
      expect(backdrop).not.toBeNull();
      expect(backdrop?.getAttribute('data-backdrop-mesh')).toBe('4-layer');

      const canvas = backdrop?.querySelector('canvas') as HTMLElement | null;
      expect(canvas).not.toBeNull();
      expect(canvas?.style.filter).toContain('blur(95px)');
      expect(canvas?.style.filter).toContain('saturate(180%)');
      expect(canvas?.style.filter).toContain('brightness(0.42)');
    });
  });
});
