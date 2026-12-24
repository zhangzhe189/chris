import { useState } from 'react';
import { ArrowDownLeft, Compass, Hand, Image as ImageIcon, Mail, Volume2 } from 'lucide-react';
import type { AtticCoreTargetId, AtticInteractionState, AtticViewPreset } from './atticInteractiveData';

interface AtticHudOverlayProps {
  viewPreset: AtticViewPreset;
  onSelectViewPreset: (preset: AtticViewPreset) => void;
  showHotspots: boolean;
  onToggleHotspots: () => void;
  interaction: AtticInteractionState;
  onTriggerTarget: (id: AtticCoreTargetId) => void;
  onReturnDownstairs: () => void;
  canUseGesture?: boolean;
  gestureEnabled?: boolean;
  onToggleGesture?: () => void;
  isPlaying: boolean;
  autoplayBlocked: boolean;
  onTogglePlay: () => void;
  onUnlockAudio: () => void;
}

/**
 * Hidden Christmas Attic — Restrained, Intimate Editorial HUD
 *
 * Preserves unobstructed view of the walnut A-frame attic while providing:
 * - Clean return entrance back to 1F Vintage Noel cabin
 * - Continuous holiday soundtrack control
 * - Curated viewpoint controls (especially helpful on mobile 9:16 portrait viewports)
 * - Optional object hint pins (OFF by default so the room stays completely natural)
 */
export function AtticHudOverlay({
  viewPreset,
  onSelectViewPreset,
  showHotspots,
  onToggleHotspots,
  interaction,
  onTriggerTarget,
  onReturnDownstairs,
  canUseGesture = false,
  gestureEnabled = false,
  onToggleGesture,
  isPlaying,
  autoplayBlocked,
  onTogglePlay,
  onUnlockAudio,
}: AtticHudOverlayProps) {
  const [viewStripOpen, setViewStripOpen] = useState(false);
  const soundActive = isPlaying && !autoplayBlocked;
  const hiddenForModal = interaction !== null;

  return (
    <div
      data-attic-hud="true"
      className={`pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-4 sm:p-7 md:p-9 transition-opacity duration-400 ${
        hiddenForModal ? 'opacity-20' : 'opacity-100'
      }`}
      style={{
        paddingTop: 'max(1rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1.1rem, env(safe-area-inset-bottom))',
      }}
    >
      {/* Top Editorial Header */}
      <header className="flex items-start justify-between gap-3">
        <div
          className="select-none min-w-0 max-w-[215px] sm:max-w-[340px]"
          style={{ textShadow: '0 2px 14px rgba(10, 5, 3, 0.82)' }}
        >
          <div className="flex items-center gap-2.5">
            <span className="font-cinzel text-[8.5px] sm:text-[9.5px] tracking-[0.28em] uppercase text-[#D8B77B]">
              Secret Attic
            </span>
            <span className="w-6 h-px bg-[#D8B77B]/45" aria-hidden="true" />
            <span className="hidden sm:inline font-cinzel text-[8.5px] tracking-[0.22em] uppercase text-[#F4EBDC]/58">
              Upstairs
            </span>
          </div>
          <h1 className="mt-1 font-editorial italic text-[26px] sm:text-[36px] leading-[1.04] font-normal text-[#F4EBDC]">
            Hidden Attic
          </h1>
          <p className="mt-1.5 text-[10.5px] sm:text-[12px] tracking-[0.1em] sm:tracking-[0.12em] text-[#F4EBDC]/72">
            一封私信、几份礼物，与留给你的冬夜回忆
          </p>
        </div>

        {/* Top-Right Controls: Return Downstairs + Sound */}
        <nav
          aria-label="阁楼顶部导航"
          className="pointer-events-auto shrink-0 flex flex-col sm:flex-row items-end sm:items-center gap-2 sm:gap-5 pt-0.5"
          style={{ textShadow: '0 1px 10px rgba(8, 4, 2, 0.85)' }}
        >
          <button
            type="button"
            onClick={onReturnDownstairs}
            data-attic-return="true"
            className="inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap min-h-[36px] sm:min-h-[32px] px-3 py-1.5 rounded-[2px] border backdrop-blur-md text-[11px] tracking-[0.12em] sm:tracking-[0.14em] text-[#F4EBDC] hover:bg-white/[0.08] transition-colors cursor-pointer"
            style={{
              background: 'rgba(24, 14, 9, 0.66)',
              borderColor: 'rgba(216, 183, 123, 0.36)',
            }}
          >
            <ArrowDownLeft size={13} strokeWidth={1.6} style={{ color: '#D8B77B' }} />
            <span>返回一楼</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (autoplayBlocked && isPlaying) onUnlockAudio();
              else onTogglePlay();
            }}
            className="editorial-link font-cinzel inline-flex items-center gap-1.5 min-h-[32px] py-1 text-[10px] tracking-[0.22em] uppercase text-[#F4EBDC]/82 hover:text-white transition-colors cursor-pointer"
            title={isPlaying ? '暂停圣诞音乐' : '播放圣诞音乐'}
          >
            <Volume2 size={12} strokeWidth={1.5} style={{ color: '#D8B77B' }} />
            <span>Sound</span>
            <span
              className="inline-flex items-end gap-[2px] h-[9px] ml-0.5"
              style={{ opacity: soundActive ? 0.9 : 0.3 }}
              aria-hidden="true"
            >
              <span
                className={`w-[1px] h-full ${soundActive ? 'eq-bar-1' : ''}`}
                style={{ backgroundColor: '#D8B77B', transform: soundActive ? undefined : 'scaleY(0.3)' }}
              />
              <span
                className={`w-[1px] h-full ${soundActive ? 'eq-bar-2' : ''}`}
                style={{ backgroundColor: '#D8B77B', transform: soundActive ? undefined : 'scaleY(0.55)' }}
              />
              <span
                className={`w-[1px] h-full ${soundActive ? 'eq-bar-3' : ''}`}
                style={{ backgroundColor: '#D8B77B', transform: soundActive ? undefined : 'scaleY(0.25)' }}
              />
            </span>
          </button>

          {canUseGesture && onToggleGesture && (
            <button
              type="button"
              onClick={onToggleGesture}
              data-attic-gesture-toggle="true"
              data-active={gestureEnabled}
              className="editorial-link font-cinzel inline-flex items-center gap-1.5 min-h-[32px] py-1 text-[10px] tracking-[0.22em] uppercase transition-colors cursor-pointer hover:text-white"
              style={{
                color: gestureEnabled ? '#E5C380' : 'rgba(244, 235, 220, 0.82)',
              }}
              title={gestureEnabled ? '关闭阁楼手势控制' : '开启阁楼手势控制'}
              aria-label={gestureEnabled ? '关闭阁楼手势控制' : '开启阁楼手势控制'}
            >
              {gestureEnabled && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-[#E5C380] shadow-[0_0_8px_rgba(229,195,128,0.85)] shrink-0"
                  aria-hidden="true"
                />
              )}
              <Hand size={12} strokeWidth={1.5} style={{ color: '#D8B77B' }} />
              <span>Gesture</span>
            </button>
          )}
        </nav>
      </header>

      {/* Bottom Editorial Dock */}
      <footer className="flex flex-col items-center gap-2.5 w-full">
        {/* Expandable Viewpoint & Hotspot Switcher (crucial on portrait mobile & helpful on desktop) */}
        {viewStripOpen && (
          <div
            className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 sm:gap-2 px-2.5 sm:px-3.5 py-1.5 rounded-[2px] border backdrop-blur-xl shadow-2xl animate-editorial-panel"
            style={{
              background: 'rgba(20, 12, 8, 0.86)',
              borderColor: 'rgba(216, 183, 123, 0.24)',
            }}
            role="tablist"
            aria-label="阁楼视角切换"
          >
            {(
              [
                { id: 'overview', en: 'Overview', zh: '阁楼全景' },
                { id: 'desk', en: 'Desk', zh: '左侧书桌' },
                { id: 'bed', en: 'Window', zh: '窗前床榻' },
                { id: 'memories', en: 'Keepsakes', zh: '礼物与相框' },
              ] as const
            ).map((v) => {
              const active = viewPreset === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  data-attic-view-btn={v.id}
                  onClick={() => onSelectViewPreset(v.id)}
                  className="inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 rounded-[2px] border text-[11px] sm:text-[10.5px] transition-all duration-200 cursor-pointer"
                  style={{
                    borderColor: active ? 'rgba(216, 183, 123, 0.56)' : 'transparent',
                    background: active ? 'rgba(216, 183, 123, 0.16)' : 'transparent',
                    color: active ? '#F4EBDC' : 'rgba(244, 235, 220, 0.68)',
                  }}
                >
                  <span className="hidden sm:inline font-cinzel text-[8.5px] tracking-[0.16em] uppercase text-[#D8B77B]/75">
                    {v.en}
                  </span>
                  <span className="tracking-wider">{v.zh}</span>
                </button>
              );
            })}

            <span className="w-px h-3.5 bg-white/12 mx-0.5" aria-hidden="true" />

            <button
              type="button"
              data-attic-hotspots-toggle="true"
              onClick={onToggleHotspots}
              className="inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 rounded-[2px] border text-[11px] sm:text-[10.5px] transition-all duration-200 cursor-pointer"
              style={{
                borderColor: showHotspots ? 'rgba(216, 183, 123, 0.56)' : 'transparent',
                background: showHotspots ? 'rgba(216, 183, 123, 0.16)' : 'transparent',
                color: showHotspots ? '#F4EBDC' : 'rgba(244, 235, 220, 0.68)',
              }}
            >
              <span
                className="w-1.5 h-1.5 rotate-45 border"
                style={{
                  borderColor: showHotspots ? '#F4EBDC' : '#D8B77B',
                  backgroundColor: showHotspots ? '#D8B77B' : 'transparent',
                }}
              />
              <span className="tracking-wider">物件提示</span>
            </button>
          </div>
        )}

        {/* Magazine Footer Bar */}
        <nav
          aria-label="阁楼底部交互栏"
          className="w-full max-w-3xl flex items-center justify-center gap-3 sm:gap-6 drop-shadow-[0_2px_12px_rgba(0,0,0,0.8)]"
        >
          <div
            className="hidden sm:block flex-1 h-px"
            style={{ background: 'linear-gradient(to left, rgba(216,183,123,0.28), transparent)' }}
            aria-hidden="true"
          />

          <div className="pointer-events-auto flex items-center justify-center">
            <button
              type="button"
              data-attic-dock-letter="true"
              onClick={() => onTriggerTarget('desk-letter')}
              className="editorial-link group flex flex-col items-center justify-center min-h-[44px] px-3 sm:px-5 py-1 transition-colors cursor-pointer"
            >
              <span className="font-cinzel text-[7.5px] sm:text-[8.5px] tracking-[0.16em] uppercase text-[#F4EBDC]/58">
                01 / Letter
              </span>
              <span className="mt-1 inline-flex items-center gap-1.5 text-[11.5px] sm:text-[13px] tracking-[0.1em] text-[#F4EBDC]/90 group-hover:text-white">
                <Mail size={12} strokeWidth={1.45} style={{ color: '#D8B77B' }} />
                <span>私人信件</span>
              </span>
            </button>

            <span className="w-px h-6 bg-[#E8DCC4]/15 shrink-0" aria-hidden="true" />

            <button
              type="button"
              data-attic-dock-explore="true"
              onClick={() => setViewStripOpen((v) => !v)}
              className="editorial-link group flex flex-col items-center justify-center min-h-[44px] px-3 sm:px-6 py-1 transition-colors cursor-pointer"
            >
              <span className="font-cinzel text-[7.5px] sm:text-[8.5px] tracking-[0.18em] uppercase text-[#D8B77B]">
                {viewStripOpen ? 'Close Views' : 'Attic View'}
              </span>
              <span className="mt-0.5 inline-flex items-baseline gap-1.5">
                <Compass size={12} strokeWidth={1.5} style={{ color: '#D8B77B' }} className="self-center" />
                <span className="font-editorial italic text-[19px] sm:text-[23px] leading-none text-[#F4EBDC]">
                  Explore
                </span>
                <span className="hidden md:inline text-[11px] tracking-[0.14em] text-[#F4EBDC]/72">
                  轻览阁楼
                </span>
              </span>
            </button>

            <span className="w-px h-6 bg-[#E8DCC4]/15 shrink-0" aria-hidden="true" />

            <button
              type="button"
              data-attic-dock-memories="true"
              onClick={() => onTriggerTarget('photo-frame-main')}
              className="editorial-link group flex flex-col items-center justify-center min-h-[44px] px-3 sm:px-5 py-1 transition-colors cursor-pointer"
            >
              <span className="font-cinzel text-[7.5px] sm:text-[8.5px] tracking-[0.16em] uppercase text-[#F4EBDC]/58">
                02 / Memories
              </span>
              <span className="mt-1 inline-flex items-center gap-1.5 text-[11.5px] sm:text-[13px] tracking-[0.1em] text-[#F4EBDC]/90 group-hover:text-white">
                <ImageIcon size={12} strokeWidth={1.45} style={{ color: '#D8B77B' }} />
                <span>照片回忆</span>
              </span>
            </button>
          </div>

          <div
            className="hidden sm:block flex-1 h-px"
            style={{ background: 'linear-gradient(to right, rgba(216,183,123,0.28), transparent)' }}
            aria-hidden="true"
          />
        </nav>
      </footer>
    </div>
  );
}
