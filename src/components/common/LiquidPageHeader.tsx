import React, { memo } from 'react';
import { Search, X } from 'lucide-react';

export interface LiquidFilterChip<T = string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  count?: number | string;
  role?: string;
}

export interface LiquidPageHeaderProps<T = string> {
  title: string;
  subtitle?: React.ReactNode;
  search?: {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    onClear?: () => void;
  };
  filterChips?: LiquidFilterChip<T>[];
  activeFilter?: T;
  onFilterChange?: (filterId: T) => void;
  rightActions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

export const LiquidPageHeader = memo(<T extends string = string>({
  title,
  subtitle,
  search,
  filterChips,
  activeFilter,
  onFilterChange,
  rightActions,
  children,
  className = '',
  style,
}: LiquidPageHeaderProps<T>) => {
  return (
    <header
      className={`liquid-page-header v2-liquid-header ${className}`}
      data-testid="liquid-page-header"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 30,
        backdropFilter: 'blur(24px) saturate(160%)',
        WebkitBackdropFilter: 'blur(24px) saturate(160%)',
        background: 'color-mix(in srgb, var(--bg-surface, #0e1017) 74%, transparent)',
        borderBottom: '1px solid rgba(255, 255, 255, 0.07)',
        padding: '16px 28px',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        transition: 'background 0.3s ease, border-color 0.3s ease',
        ...style,
      }}
    >
      {/* Top Row: Title, Subtitle & Right Actions */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <h1
            className="v2-page-title"
            style={{
              fontFamily: "'Bricolage Grotesque', var(--font-display, sans-serif)",
              fontSize: 'clamp(1.5rem, 2.2vw, 2.1rem)',
              fontWeight: 800,
              letterSpacing: '-0.03em',
              lineHeight: 1.15,
              color: '#ffffff',
              margin: 0,
            }}
          >
            {title}
          </h1>
          {subtitle && (
            <div
              className="v2-page-subtitle"
              style={{
                fontSize: 13,
                fontWeight: 500,
                color: 'var(--text-dim, rgba(255, 255, 255, 0.6))',
                marginTop: 3,
              }}
            >
              {subtitle}
            </div>
          )}
        </div>

        {/* Right Action slot (Search & Actions) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          {search && (
            <div
              className="v2-pill-search-wrap"
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                minWidth: 220,
              }}
            >
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: 14,
                  color: 'var(--text-dim, rgba(255, 255, 255, 0.5))',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="text"
                className="v2-pill-search-input"
                aria-label={search.placeholder || 'Search'}
                placeholder={search.placeholder || 'Search...'}
                value={search.value}
                onChange={(e) => search.onChange(e.target.value)}
                style={{
                  width: '100%',
                  borderRadius: 999,
                  background: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  boxShadow: 'inset 0 1px 0.5px rgba(255, 255, 255, 0.12)',
                  padding: '8px 34px 8px 36px',
                  fontSize: 13,
                  color: '#ffffff',
                  outline: 'none',
                  transition: 'all 0.2s cubic-bezier(0.2, 0, 0, 1)',
                }}
              />
              {search.value && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    if (search.onClear) search.onClear();
                    else search.onChange('');
                  }}
                  style={{
                    position: 'absolute',
                    right: 10,
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-dim, rgba(255, 255, 255, 0.5))',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 2,
                  }}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          )}

          {rightActions}
        </div>
      </div>

      {/* Bottom Row: Filter Chips or Custom Sub-bar */}
      {filterChips && filterChips.length > 0 && (
        <div
          className="v2-header-chips-bar"
          role={filterChips.some((c) => c.role === 'tab') ? 'tablist' : undefined}
          aria-label="Filter"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            overflowX: 'auto',
            paddingBottom: 2,
            scrollbarWidth: 'none',
          }}
        >
          {filterChips.map((chip) => {
            const isSelected = activeFilter === chip.id;
            return (
              <button
                key={String(chip.id)}
                type="button"
                role={chip.role}
                className={`v2-filter-chip ${isSelected ? 'active' : ''}`}
                onClick={() => onFilterChange?.(chip.id)}
                aria-pressed={chip.role === 'tab' ? undefined : isSelected}
                aria-selected={chip.role === 'tab' ? isSelected : undefined}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 14px',
                  borderRadius: 999,
                  border: isSelected
                    ? '1px solid rgba(255, 255, 255, 0.28)'
                    : '1px solid rgba(255, 255, 255, 0.08)',
                  fontSize: 12.5,
                  fontWeight: isSelected ? 700 : 500,
                  cursor: 'pointer',
                  background: isSelected
                    ? 'rgba(255, 255, 255, 0.16)'
                    : 'rgba(255, 255, 255, 0.04)',
                  color: isSelected
                    ? '#ffffff'
                    : 'var(--text-dim, rgba(255, 255, 255, 0.65))',
                  boxShadow: isSelected
                    ? 'inset 0 1px 0.5px rgba(255, 255, 255, 0.3), 0 4px 12px rgba(0, 0, 0, 0.2)'
                    : 'none',
                  transition: 'all 0.2s cubic-bezier(0.2, 0, 0, 1)',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {chip.icon}
                <span>{chip.label}</span>
                {chip.count !== undefined && (
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: isSelected
                        ? 'rgba(255, 255, 255, 0.25)'
                        : 'rgba(255, 255, 255, 0.08)',
                      color: isSelected ? '#ffffff' : 'var(--text-dim)',
                    }}
                  >
                    {chip.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {children}
    </header>
  );
}) as <T extends string = string>(props: LiquidPageHeaderProps<T>) => React.ReactElement;
