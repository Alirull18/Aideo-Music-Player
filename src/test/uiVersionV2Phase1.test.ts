import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createElement } from 'react';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { useStore } from '../store';
import { safeGetStorage } from '../utils/storage';
import { extractTopColors } from '../utils/colorExtractor';
import { PlayerBar } from '../components/PlayerBar';
import { Sidebar } from '../components/Sidebar';

const cssPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'App.css');
const css = readFileSync(cssPath, 'utf-8');

describe('Aideo UI v2.0 ("Liquid Glass Edition") Phase 1 Suite', () => {
  beforeEach(() => {
    localStorage.clear();
    cleanup();
    useStore.getState().setUiVersion('v2');
  });

  describe('1. Global UI Version Switcher State (uiSlice.ts)', () => {
    it('defaults to v2 mode and liquid designs when storage is empty', () => {
      const state = useStore.getState();
      expect(state.uiVersion).toBe('v2');
      expect(state.legacyUiMode).toBe(false);
      expect(state.aideoPageDesign).toBe('liquid');
      expect(state.theaterModeDesign).toBe('liquid');
      expect(state.playerBarDesign).toBe('liquid');
      expect(state.libraryDesign).toBe('liquid');
    });

    it('syncs legacyUiMode and safe storage when setUiVersion("v1-legacy") is called', () => {
      const { setUiVersion } = useStore.getState();
      setUiVersion('v1-legacy');

      const state = useStore.getState();
      expect(state.uiVersion).toBe('v1-legacy');
      expect(state.legacyUiMode).toBe(true);
      expect(safeGetStorage('aideo-ui-version')).toBe('v1-legacy');
      expect(safeGetStorage('aideo-legacy-ui-mode')).toBe('true');
      expect(state.aideoPageDesign).toBe('classic');
      expect(state.theaterModeDesign).toBe('stage');
      expect(state.playerBarDesign).toBe('classic');
      expect(state.libraryDesign).toBe('classic');
    });

    it('syncs uiVersion when setLegacyUiMode is called directly', () => {
      const { setLegacyUiMode } = useStore.getState();

      setLegacyUiMode(true);
      expect(useStore.getState().uiVersion).toBe('v1-legacy');
      expect(useStore.getState().legacyUiMode).toBe(true);
      expect(safeGetStorage('aideo-ui-version')).toBe('v1-legacy');

      setLegacyUiMode(false);
      expect(useStore.getState().uiVersion).toBe('v2');
      expect(useStore.getState().legacyUiMode).toBe(false);
      expect(safeGetStorage('aideo-ui-version')).toBe('v2');
      expect(useStore.getState().aideoPageDesign).toBe('liquid');
      expect(useStore.getState().playerBarDesign).toBe('liquid');
    });

    it('preserves user custom classic selections when toggling between v2 and v1-legacy', () => {
      const store = useStore.getState();

      store.setUiVersion('v1-legacy');
      store.setAideoPageDesign('editorial');
      store.setTheaterModeDesign('zen');
      store.setPlayerBarDesign('waveform');
      store.setLibraryDesign('crate');

      expect(useStore.getState().aideoPageDesign).toBe('editorial');
      expect(useStore.getState().theaterModeDesign).toBe('zen');

      // Switch back to v2
      store.setUiVersion('v2');
      expect(useStore.getState().uiVersion).toBe('v2');
      expect(useStore.getState().aideoPageDesign).toBe('liquid');
      expect(useStore.getState().theaterModeDesign).toBe('liquid');
      expect(useStore.getState().playerBarDesign).toBe('liquid');
      expect(useStore.getState().libraryDesign).toBe('liquid');

      // Switch back to v1-legacy
      store.setUiVersion('v1-legacy');
      expect(useStore.getState().uiVersion).toBe('v1-legacy');
      expect(useStore.getState().aideoPageDesign).toBe('editorial');
      expect(useStore.getState().theaterModeDesign).toBe('zen');
      expect(useStore.getState().playerBarDesign).toBe('waveform');
      expect(useStore.getState().libraryDesign).toBe('crate');
    });
  });

  describe('2. UI v2.0 Design System & Utility Tokens (App.css)', () => {
    it('defines .v2-liquid-glass with backdrop-filter, saturation and specular insets', () => {
      expect(css).toMatch(/\.v2-liquid-glass\s*\{[^}]*backdrop-filter:\s*blur\(18px\)\s*saturate\(140%\)/);
      expect(css).toMatch(/\.v2-liquid-glass\s*\{[^}]*border:\s*none/);
      expect(css).toMatch(/\.v2-liquid-glass\s*\{[^}]*box-shadow:[^;]*inset\s*0\s*1px\s*0\.5px\s*rgba\(255,\s*255,\s*255,\s*0\.22\)/);
    });

    it('defines .v2-surface-card with 18px radius and smooth transforms', () => {
      expect(css).toMatch(/\.v2-surface-card\s*\{[^}]*border-radius:\s*18px/);
      expect(css).toMatch(/\.v2-surface-card\s*\{[^}]*border:\s*none/);
      expect(css).toMatch(/\.v2-surface-card\s*\{[^}]*transition:\s*transform\s*0\.28s/);
    });

    it('defines ambient mesh layer with blur 48px and saturate 140%', () => {
      expect(css).toMatch(/\.v2-ambient-mesh-inner\s*\{[^}]*filter:\s*blur\(48px\)\s*saturate\(140%\)/);
      expect(css).toMatch(/\.v2-ambient-mesh-inner\s*\{[^}]*opacity:\s*0\.22/);
    });

    it('defines v2 floating capsule geometry for player bar', () => {
      const v2PlayerRule = css.match(/\[data-ui-version="v2"\]\s*\.player-bar[^{]*\{[^}]*\}/);
      expect(v2PlayerRule).not.toBeNull();
      expect(v2PlayerRule![0]).toMatch(/position:\s*fixed/);
      expect(v2PlayerRule![0]).toMatch(/left:\s*16px/);
      expect(v2PlayerRule![0]).toMatch(/right:\s*16px/);
      expect(v2PlayerRule![0]).toMatch(/bottom:\s*14px/);
      expect(v2PlayerRule![0]).toMatch(/height:\s*76px/);
      expect(v2PlayerRule![0]).toMatch(/border-radius:\s*24px/);
      expect(v2PlayerRule![0]).toMatch(/z-index:\s*100/);
    });

    it('defines v2 floating glass navigation rail geometry for sidebar', () => {
      const v2SidebarRule = css.match(/\[data-ui-version="v2"\]\s*\.app-sidebar[^{]*\{[^}]*\}/);
      expect(v2SidebarRule).not.toBeNull();
      expect(v2SidebarRule![0]).toMatch(/margin:\s*12px\s*0\s*98px\s*12px/);
      expect(v2SidebarRule![0]).toMatch(/border-radius:\s*22px/);
      expect(v2SidebarRule![0]).toMatch(/border-right:\s*none/);
      expect(v2SidebarRule![0]).toMatch(/width:\s*220px/);

      const v2CollapsedRule = css.match(/\[data-ui-version="v2"\]\.sidebar-collapsed\s*\.app-sidebar[^{]*\{[^}]*\}/);
      expect(v2CollapsedRule).not.toBeNull();
      expect(v2CollapsedRule![0]).toMatch(/width:\s*68px/);
    });
  });

  describe('3. Floating Glass Navigation Rail (Sidebar.tsx)', () => {
    it('renders with .v2-liquid-glass class in v2 mode', () => {
      useStore.getState().setUiVersion('v2');
      const { container } = render(createElement(Sidebar));
      const sidebar = container.querySelector('.app-sidebar');
      expect(sidebar).toHaveClass('v2-liquid-glass');
    });

    it('does not have .v2-liquid-glass class in v1-legacy mode', () => {
      useStore.getState().setUiVersion('v1-legacy');
      const { container } = render(createElement(Sidebar));
      const sidebar = container.querySelector('.app-sidebar');
      expect(sidebar).not.toHaveClass('v2-liquid-glass');
    });

    it('toggles collapse button state', () => {
      useStore.getState().setUiVersion('v2');
      useStore.setState({ sidebarCollapsed: false });
      const { container } = render(createElement(Sidebar));

      const toggleBtn = container.querySelector('.sidebar-toggle-btn');
      expect(toggleBtn).toBeInTheDocument();
      fireEvent.click(toggleBtn!);
      expect(useStore.getState().sidebarCollapsed).toBe(true);
    });
  });

  describe('4. Floating Capsule Player Dock (PlayerBar.tsx)', () => {
    it('renders v2 floating capsule dock in v2 mode', () => {
      useStore.getState().setUiVersion('v2');
      const { container } = render(createElement(PlayerBar));
      const bar = container.querySelector('.player-bar');
      expect(bar).toHaveClass('v2-floating-capsule');
      expect(bar).toHaveClass('v2-liquid-glass');
    });

    it('renders classic 96px player bar in v1-legacy mode', () => {
      useStore.getState().setUiVersion('v1-legacy');
      const { container } = render(createElement(PlayerBar));
      const bar = container.querySelector('.player-bar');
      expect(bar).toHaveClass('design-classic');
      expect(bar).not.toHaveClass('v2-floating-capsule');
    });

    it('left zone has clickable audio quality pill that invokes toggleControlCenter', () => {
      useStore.getState().setUiVersion('v2');
      useStore.setState({
        currentTrack: {
          id: 'test-1',
          title: 'High-Res Audio Track',
          artist: 'Audiophile Artist',
          format: 'FLAC',
          sample_rate: 96000,
          bit_depth: 24,
        } as any
      });

      const toggleSpy = vi.fn();
      useStore.setState({ toggleControlCenter: toggleSpy });

      const { container } = render(createElement(PlayerBar));
      const pill = container.querySelector('.audio-quality-pill');
      expect(pill).toBeInTheDocument();
      expect(pill?.textContent).toContain('24/96 FLAC');

      fireEvent.click(pill!);
      expect(toggleSpy).toHaveBeenCalled();
    });

    it('left zone displays BIT-PERFECT when audio path is bit-perfect', () => {
      useStore.getState().setUiVersion('v2');
      useStore.setState({
        currentTrack: { id: 'test-bp', title: 'Studio Master', artist: 'Artist', format: 'FLAC' } as any,
        playback: {
          ...useStore.getState().playback,
          effective_audio_path: {
            active: true,
            strict_bit_perfect: true,
            source: { format: 'flac', sample_rate: 192000, bit_depth: 24, channels: 2 },
            output: { sample_rate: 192000, bit_depth: 24, channels: 2 },
            dsp_bypassed: true,
          } as any
        }
      });

      const { container } = render(createElement(PlayerBar));
      const pill = container.querySelector('.audio-quality-pill');
      expect(pill?.textContent).toContain('BIT-PERFECT');
    });

    it('center zone contains transport buttons, play/pause and timecodes', () => {
      useStore.getState().setUiVersion('v2');
      render(createElement(PlayerBar));

      expect(screen.getByTitle('Shuffle')).toBeInTheDocument();
      expect(screen.getByTitle('Previous')).toBeInTheDocument();
      expect(screen.getByTitle('Play')).toBeInTheDocument();
      expect(screen.getByTitle('Next')).toBeInTheDocument();
      expect(screen.getByTitle(/Repeat/)).toBeInTheDocument();
      expect(screen.getByTitle('Seek')).toBeInTheDocument();
    });

    it('right zone contains lyrics, queue, audio studio and volume slider', () => {
      useStore.getState().setUiVersion('v2');
      render(createElement(PlayerBar));

      expect(screen.getByTitle(/Synced Lyrics/)).toBeInTheDocument();
      expect(screen.getByTitle(/Up Next \(Queue\)/)).toBeInTheDocument();
      expect(screen.getByTitle(/Audio Engine & DSP Studio/)).toBeInTheDocument();
      expect(screen.getByTitle(/Mute/)).toBeInTheDocument();
    });

    it('center zone is clean and does not render lyric preview in 76px dock', () => {
      useStore.getState().setUiVersion('v2');
      useStore.setState({
        lyrics: [{ time_secs: 0, text: 'Hello lyrics' }],
        view: 'library',
      });
      const { container } = render(createElement(PlayerBar));
      expect(container.querySelector('.pb-center .pb-lyric')).toBeNull();
    });

    it('renders classic non-liquid designs in v1-legacy mode without being blocked', () => {
      useStore.getState().setUiVersion('v1-legacy');
      useStore.getState().setPlayerBarDesign('waveform');
      const { container } = render(createElement(PlayerBar));
      const bar = container.querySelector('.player-bar');
      expect(bar).toHaveClass('design-waveform');
      expect(bar).not.toHaveClass('design-classic');
    });

    it('audio quality pill prioritizes track spec 24/96 FLAC even under active exclusive mode', () => {
      useStore.getState().setUiVersion('v2');
      useStore.setState({
        currentTrack: {
          id: 'test-spec',
          title: 'High-Res Track',
          artist: 'Artist',
          format: 'FLAC',
          sample_rate: 96000,
          bit_depth: 24,
        } as any,
        playback: {
          ...useStore.getState().playback,
          effective_audio_path: {
            active: true,
            strict_bit_perfect: false,
            share_mode: 'exclusive',
            engine: 'wasapi',
            source: { sample_rate: 96000, channels: 2 },
            output: { sample_rate: 96000, channels: 2 },
          } as any,
        },
      });

      const { container } = render(createElement(PlayerBar));
      const pill = container.querySelector('.audio-quality-pill');
      expect(pill?.textContent).toContain('24/96 FLAC');
    });

    it('extractTopColors falls back to studio cyan and never hardcoded purple', async () => {
      const colors = await extractTopColors('');
      expect(colors[0]).toContain('oklch(0.68 0.13 206)');
      expect(colors[0]).not.toBe('#8b5cf6');
    });

    it('scopes JetBrains Mono font to durations, bitrates, sample rates and dB metrics in v2', () => {
      expect(css).toMatch(/\[data-ui-version="v2"\]\s*\.timecode/);
      expect(css).toMatch(/\[data-ui-version="v2"\]\s*\.audio-spec/);
      expect(css).toMatch(/\[data-ui-version="v2"\]\s*\.gain-db/);
      expect(css).toMatch(/\[data-ui-version="v2"\]\s*\.sample-rate/);
      expect(css).toMatch(/\[data-ui-version="v2"\]\s*\.bitrate/);
    });

    it('scopes player-h token cleanly between v2 (76px) and v1-legacy (96px)', () => {
      expect(css).toMatch(/\[data-ui-version="v2"\]\s*\{[^}]*--player-h:\s*76px/);
      expect(css).toMatch(/\[data-ui-version="v1-legacy"\]\s*\{[^}]*--player-h:\s*96px/);
    });
  });
});
