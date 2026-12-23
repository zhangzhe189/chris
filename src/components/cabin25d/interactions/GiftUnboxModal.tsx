import { useEffect, useState } from 'react';
import { Gift, Sparkles, X } from 'lucide-react';
import type { GalleryPhoto } from '../../../types';
import { CABIN_GIFTS, type GiftId } from '../cabinInteractiveData';
import { playCozyInteractionSfx } from '../../../utils/cozyInteractionAudio';

const GIFT_IDS: GiftId[] = ['gift-1', 'gift-2', 'gift-3', 'gift-4'];

interface GiftUnboxModalProps {
  giftId: GiftId;
  photos: GalleryPhoto[];
  openedGiftIds: string[];
  onMarkOpened: (id: GiftId) => void;
  onSwitchGift: (id: GiftId) => void;
  onClose: () => void;
}

/**
 * Tactile Vintage Gift Unboxing Experience over the live 3D cabin:
 * Beat 1 (0–460ms): Wrapped linen/velvet gift box gently unties & lifts its lid in 3D perspective,
 *                   releasing a restrained warm champagne-gold light aura + soft floating gold motes.
 * Beat 2 (460ms+):  Keepsake Polaroid photo + cream parchment blessing card gracefully rises into view.
 */
export function GiftUnboxModal({
  giftId,
  photos,
  openedGiftIds,
  onMarkOpened,
  onSwitchGift,
  onClose,
}: GiftUnboxModalProps) {
  const gift = CABIN_GIFTS[giftId];
  const [stage, setStage] = useState<'sealed' | 'lifting' | 'revealed'>('sealed');

  useEffect(() => {
    setStage('sealed');
    playCozyInteractionSfx('gift-unbox');
    const t1 = window.setTimeout(() => setStage('lifting'), 140);
    const t2 = window.setTimeout(() => {
      setStage('revealed');
      onMarkOpened(giftId);
    }, 680);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [giftId, onMarkOpened]);

  const pairedPhoto =
    photos.find((p) => p.id === gift.pairedPhotoId) ??
    photos[GIFT_IDS.indexOf(giftId) % Math.max(1, photos.length)] ??
    null;

  const isLifting = stage === 'lifting' || stage === 'revealed';
  const isRevealed = stage === 'revealed';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`圣诞礼物：${gift.titleZh}`}
      data-interaction-modal="gift"
      data-gift-id={giftId}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 animate-vintage-backdrop"
      style={{
        background:
          'radial-gradient(ellipse at 50% 48%, rgba(28, 17, 11, 0.56) 0%, rgba(10, 7, 5, 0.78) 100%)',
        backdropFilter: 'blur(6px)',
      }}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[660px] max-h-[90dvh] flex flex-col items-center"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Restrained Warm Champagne-Gold Light Halo emerging from box */}
        <div
          className="pointer-events-none absolute -top-12 left-1/2 -translate-x-1/2 w-[380px] h-[260px] rounded-full animate-vintage-aura"
          style={{
            background:
              'radial-gradient(ellipse at 50% 62%, rgba(242, 202, 126, 0.34) 0%, rgba(216, 165, 92, 0.12) 45%, transparent 74%)',
            filter: 'blur(12px)',
          }}
          aria-hidden="true"
        />

        {/* Delicate floating gold light motes */}
        <div className="pointer-events-none absolute inset-x-0 top-6 h-36 overflow-hidden" aria-hidden="true">
          {[18, 32, 46, 58, 70, 82].map((leftPct, i) => (
            <span
              key={leftPct}
              className="absolute bottom-2 w-1 h-1 rounded-full animate-vintage-mote"
              style={{
                left: `${leftPct}%`,
                backgroundColor: '#F5DCA4',
                boxShadow: '0 0 8px rgba(245, 220, 164, 0.85)',
                animationDelay: `${i * 0.36}s`,
                animationDuration: `${2.2 + (i % 3) * 0.45}s`,
              }}
            />
          ))}
        </div>

        {/* STAGE 1 MINIATURE WRAPPED BOX (untying & lifting lid gently before keepsake rises, then folds cleanly away) */}
        <div
          className="relative flex flex-col items-center justify-center overflow-hidden transition-all duration-600 ease-out"
          style={{
            height: isRevealed ? '0px' : '220px',
            marginBottom: '0px',
            zIndex: isRevealed ? 0 : 10,
            transform: isRevealed ? 'scale(0.75) translateY(-16px)' : 'scale(1)',
            opacity: isRevealed ? 0 : 1,
            pointerEvents: isRevealed ? 'none' : 'auto',
          }}
        >
          {/* Box Lid with Silk Ribbon Bow */}
          <div
            className="relative w-44 h-10 rounded-[2px] border shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition-all duration-700 ease-out"
            style={{
              background: `linear-gradient(135deg, ${gift.boxColor}, ${gift.boxShade})`,
              borderColor: 'rgba(244, 235, 220, 0.22)',
              transform: isLifting
                ? 'translateY(-34px) rotate(-6deg) scale(0.96)'
                : 'translateY(0px) rotate(0deg)',
              opacity: isRevealed ? 0 : 1,
            }}
          >
            <div
              className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-5"
              style={{
                background: `linear-gradient(90deg, ${gift.ribbonColor}, ${gift.ribbonHighlight}, ${gift.ribbonColor})`,
              }}
            />
            {/* Minimalist Satin Bow Loops */}
            <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 flex items-center gap-0.5">
              <span
                className="w-6 h-3.5 rounded-full border"
                style={{
                  borderColor: gift.ribbonHighlight,
                  backgroundColor: `${gift.ribbonColor}cc`,
                  transform: 'rotate(-16deg)',
                }}
              />
              <span
                className="w-2.5 h-2.5 rounded-full z-10"
                style={{ backgroundColor: gift.ribbonHighlight }}
              />
              <span
                className="w-6 h-3.5 rounded-full border"
                style={{
                  borderColor: gift.ribbonHighlight,
                  backgroundColor: `${gift.ribbonColor}cc`,
                  transform: 'rotate(16deg)',
                }}
              />
            </div>
          </div>

          {/* Box Base */}
          <div
            className="relative w-40 h-28 rounded-b-[3px] border-x border-b shadow-[0_18px_40px_rgba(0,0,0,0.58)] overflow-hidden"
            style={{
              background: `linear-gradient(180deg, ${gift.boxShade} 0%, ${gift.boxColor} 38%, ${gift.boxShade} 100%)`,
              borderColor: 'rgba(244, 235, 220, 0.18)',
            }}
          >
            {/* Warm Golden Inner Glow pouring out once lid lifts */}
            <div
              className="absolute inset-x-0 top-0 h-14 transition-opacity duration-500"
              style={{
                opacity: isLifting ? 1 : 0,
                background:
                  'linear-gradient(to bottom, rgba(255, 228, 162, 0.72), rgba(216, 183, 123, 0.08) 70%, transparent)',
              }}
            />
            <div
              className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-5 opacity-95"
              style={{
                background: `linear-gradient(90deg, ${gift.ribbonColor}, ${gift.ribbonHighlight}, ${gift.ribbonColor})`,
              }}
            />
            <div
              className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-4 opacity-90"
              style={{
                background: `linear-gradient(180deg, ${gift.ribbonColor}, ${gift.ribbonHighlight}, ${gift.ribbonColor})`,
              }}
            />
          </div>

          {!isRevealed && (
            <p className="mt-4 font-cinzel text-[10px] tracking-[0.28em] uppercase text-[#F4EBDC]/80">
              Opening {gift.orderLabel}…
            </p>
          )}
        </div>

        {/* STAGE 2 REVEALED KEEPSAKE CARD (Editorial Cream Paper + Framed Photo + Blessing) */}
        <div
          className="relative w-full overflow-y-auto custom-scrollbar rounded-[4px] border shadow-[0_32px_90px_rgba(0,0,0,0.68)] transition-all duration-700 ease-out"
          style={{
            background: 'linear-gradient(160deg, #211510 0%, #170f0b 100%)',
            borderColor: 'rgba(216, 183, 123, 0.42)',
            opacity: isRevealed ? 1 : 0,
            transform: isRevealed ? 'translateY(0) scale(1)' : 'translateY(26px) scale(0.94)',
            pointerEvents: isRevealed ? 'auto' : 'none',
            maxHeight: isRevealed ? '88dvh' : '0px',
          }}
        >
          {/* Top Walnut Header Strip */}
          <div
            className="flex items-center justify-between px-4 sm:px-7 py-3 sm:py-3.5 border-b"
            style={{ borderColor: 'rgba(216, 183, 123, 0.18)' }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Gift size={14} strokeWidth={1.5} style={{ color: '#D8B77B' }} className="shrink-0" />
              <span className="font-cinzel text-[10px] tracking-[0.26em] uppercase text-[#D8B77B] truncate">
                {gift.orderLabel} · {gift.titleEn}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 -mr-1.5 text-[#F4EBDC]/60 hover:text-[#F4EBDC] transition-colors cursor-pointer"
              aria-label="关闭礼物"
            >
              <X size={16} strokeWidth={1.5} />
            </button>
          </div>

          {/* Body: Keepsake Polaroid + Cream Paper Blessing */}
          <div className="p-3.5 sm:p-7 grid grid-cols-1 sm:grid-cols-[210px_1fr] gap-3.5 sm:gap-7 items-center">
            {/* Left: Tilted Keepsake Polaroid Photo */}
            {pairedPhoto && (
              <div className="flex justify-center">
                <div
                  className="vintage-paper-surface w-[132px] sm:w-[205px] p-2 sm:p-2.5 pb-4 sm:pb-6 rounded-[2px] shadow-[0_14px_34px_rgba(0,0,0,0.52)] border"
                  style={{
                    borderColor: 'rgba(138, 108, 76, 0.25)',
                    transform: 'rotate(-2deg)',
                  }}
                >
                  <div className="aspect-square w-full overflow-hidden rounded-[1px] bg-[#1a120d]">
                    <img
                      src={pairedPhoto.url}
                      alt={gift.keepsakeCaption}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <p className="mt-2.5 text-center font-handwriting text-[15px] text-[#4b3325] tracking-wide">
                    {gift.keepsakeCaption}
                  </p>
                </div>
              </div>
            )}

            {/* Right: Cream Parchment Gift Note */}
            <div
              className="vintage-paper-surface relative rounded-[3px] p-5 sm:p-6 border text-[#2b1b12] shadow-inner"
              style={{ borderColor: 'rgba(185, 151, 91, 0.45)' }}
            >
              <div className="flex items-center gap-1.5 text-[9px] font-cinzel tracking-[0.24em] uppercase text-[#7c2633]">
                <Sparkles size={10} strokeWidth={1.7} />
                <span>{gift.tagLine}</span>
              </div>

              <h3 className="mt-2 font-editorial text-[24px] sm:text-[26px] leading-tight text-[#25150d]">
                {gift.titleZh}
              </h3>

              <p className="mt-1 text-[11px] tracking-[0.14em] text-[#7c6148]">
                {gift.wrappingName}
              </p>

              <div
                className="my-3.5 h-px w-14"
                style={{ background: 'linear-gradient(to right, #b9975b, transparent)' }}
              />

              <p className="text-[14px] sm:text-[14.5px] leading-[1.9] text-[#3a2519] tracking-[0.03em]">
                {gift.blessing}
              </p>

              <p className="mt-4 text-right font-editorial italic text-[14px] text-[#6e1e2b]">
                {gift.signature}
              </p>
            </div>
          </div>

          {/* Footer: Quick Switch across all 4 Under-Tree Gifts + Return to Cabin */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-7 py-3.5 border-t"
            style={{
              borderColor: 'rgba(216, 183, 123, 0.16)',
              background: 'rgba(12, 8, 6, 0.42)',
            }}
          >
            <div className="flex items-center gap-1.5">
              {GIFT_IDS.map((id, idx) => {
                const active = id === giftId;
                const opened = openedGiftIds.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSwitchGift(id)}
                    className="px-2.5 py-1 rounded-[2px] border text-[10.5px] font-cinzel tracking-[0.16em] transition-all cursor-pointer"
                    style={{
                      borderColor: active
                        ? '#D8B77B'
                        : opened
                          ? 'rgba(216, 183, 123, 0.34)'
                          : 'rgba(244, 235, 220, 0.14)',
                      backgroundColor: active ? 'rgba(216, 183, 123, 0.18)' : 'transparent',
                      color: active ? '#F4EBDC' : 'rgba(244, 235, 220, 0.62)',
                    }}
                  >
                    0{idx + 1}
                    {opened && !active ? ' ·' : ''}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-[2px] border text-[11px] tracking-[0.16em] transition-colors cursor-pointer hover:bg-white/[0.06]"
              style={{
                borderColor: 'rgba(216, 183, 123, 0.42)',
                color: '#F4EBDC',
              }}
            >
              收好礼物 · 返回小屋
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
