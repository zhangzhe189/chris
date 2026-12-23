import { useEffect, useState } from 'react';
import { Gift, Image as ImageIcon, Sparkles, X } from 'lucide-react';
import {
  ATTIC_GIFT_ORDER,
  ATTIC_PRIVATE_GIFTS,
  type AtticGiftId,
} from '../atticInteractiveData';
import { playCozyInteractionSfx } from '../../../utils/cozyInteractionAudio';

interface AtticGiftModalProps {
  giftId: AtticGiftId;
  openedGiftIds: AtticGiftId[];
  onMarkOpened: (id: AtticGiftId) => void;
  onSwitchGift: (id: AtticGiftId) => void;
  onClose: () => void;
}

/**
 * Hidden Christmas Attic — Personal Gift Unboxing Experience
 *
 * Avoids ghosting over the Gaussian gift mesh: once the 3D camera glides smoothly toward
 * the clicked gift box, this tactile vintage kraft-and-burgundy ribbon reveal opens cleanly
 * with warm amber light, sparse floating gold dust, and each box's independent private content
 * (private text, optional photo slot, and commemorative keepsake card).
 */
export function AtticGiftModal({
  giftId,
  openedGiftIds,
  onMarkOpened,
  onSwitchGift,
  onClose,
}: AtticGiftModalProps) {
  const gift = ATTIC_PRIVATE_GIFTS[giftId];
  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [stage, setStage] = useState<'sealed' | 'lifting' | 'revealed'>(
    reducedMotion ? 'revealed' : 'sealed'
  );

  useEffect(() => {
    playCozyInteractionSfx('gift-unbox');
    if (reducedMotion) {
      setStage('revealed');
      onMarkOpened(giftId);
      return;
    }
    setStage('sealed');
    const t1 = window.setTimeout(() => setStage('lifting'), 130);
    const t2 = window.setTimeout(() => {
      setStage('revealed');
      onMarkOpened(giftId);
    }, 660);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [giftId, onMarkOpened, reducedMotion]);

  const isLifting = stage === 'lifting' || stage === 'revealed';
  const isRevealed = stage === 'revealed';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`阁楼礼物：${gift.title}`}
      data-attic-modal="gift"
      data-attic-gift-id={giftId}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 animate-vintage-backdrop"
      style={{
        background:
          'radial-gradient(ellipse at 50% 48%, rgba(28, 17, 11, 0.58) 0%, rgba(10, 6, 4, 0.82) 100%)',
        backdropFilter: 'blur(7px)',
      }}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[660px] max-h-[90dvh] flex flex-col items-center"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Soft Warm Amber Glow Emerging from Gift */}
        <div
          className="pointer-events-none absolute -top-12 left-1/2 -translate-x-1/2 w-[360px] h-[240px] rounded-full animate-vintage-aura"
          style={{
            background:
              'radial-gradient(ellipse at 50% 62%, rgba(242, 200, 122, 0.32) 0%, rgba(212, 160, 88, 0.12) 46%, transparent 74%)',
            filter: 'blur(14px)',
          }}
          aria-hidden="true"
        />

        {/* Sparse Floating Golden Dust Motes */}
        {!reducedMotion && (
          <div
            className="pointer-events-none absolute inset-x-0 top-4 h-32 overflow-hidden"
            aria-hidden="true"
          >
            {[20, 35, 48, 62, 76].map((leftPct, i) => (
              <span
                key={leftPct}
                className="absolute bottom-2 w-1 h-1 rounded-full animate-vintage-mote"
                style={{
                  left: `${leftPct}%`,
                  backgroundColor: '#F5DCA4',
                  boxShadow: '0 0 8px rgba(245, 220, 164, 0.85)',
                  animationDelay: `${i * 0.34}s`,
                  animationDuration: `${2.3 + (i % 3) * 0.4}s`,
                }}
              />
            ))}
          </div>
        )}

        {/* Stage 1: Kraft & Burgundy Ribbon Box Lid-Lift Moment */}
        <div
          className="relative flex flex-col items-center justify-center overflow-hidden transition-all duration-600 ease-out"
          style={{
            height: isRevealed ? '0px' : '214px',
            transform: isRevealed ? 'scale(0.76) translateY(-16px)' : 'scale(1)',
            opacity: isRevealed ? 0 : 1,
            pointerEvents: isRevealed ? 'none' : 'auto',
          }}
        >
          <div
            className="relative w-44 h-10 rounded-[2px] border shadow-[0_8px_24px_rgba(0,0,0,0.48)] transition-all duration-700 ease-out"
            style={{
              background: `linear-gradient(135deg, ${gift.boxColor}, ${gift.boxShade})`,
              borderColor: 'rgba(244, 235, 220, 0.24)',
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

          <div
            className="relative w-40 h-28 rounded-b-[3px] border-x border-b shadow-[0_18px_40px_rgba(0,0,0,0.58)] overflow-hidden"
            style={{
              background: `linear-gradient(180deg, ${gift.boxShade} 0%, ${gift.boxColor} 38%, ${gift.boxShade} 100%)`,
              borderColor: 'rgba(244, 235, 220, 0.18)',
            }}
          >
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
            <p className="mt-4 font-cinzel text-[10px] tracking-[0.28em] uppercase text-[#F4EBDC]/82">
              Opening {gift.orderLabel}…
            </p>
          )}
        </div>

        {/* Stage 2: Revealed Personal Gift Keepsake Container */}
        <div
          className="relative w-full overflow-y-auto custom-scrollbar rounded-[4px] border shadow-[0_32px_90px_rgba(0,0,0,0.72)] transition-all duration-700 ease-out"
          style={{
            background: 'linear-gradient(160deg, #22150f 0%, #160e0a 100%)',
            borderColor: 'rgba(216, 183, 123, 0.42)',
            opacity: isRevealed ? 1 : 0,
            transform: isRevealed ? 'translateY(0) scale(1)' : 'translateY(24px) scale(0.95)',
            pointerEvents: isRevealed ? 'auto' : 'none',
            maxHeight: isRevealed ? '88dvh' : '0px',
          }}
        >
          {/* Walnut Header Bar */}
          <div
            className="flex items-center justify-between px-4 sm:px-7 py-3.5 border-b"
            style={{ borderColor: 'rgba(216, 183, 123, 0.18)' }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Gift size={14} strokeWidth={1.5} style={{ color: '#D8B77B' }} className="shrink-0" />
              <span className="font-cinzel text-[10px] tracking-[0.24em] uppercase text-[#D8B77B] truncate">
                {gift.orderLabel} · {gift.titleEn}
              </span>
              <span className="hidden sm:inline text-[11px] text-[#F4EBDC]/45">
                · {gift.locationLabel}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              data-attic-modal-close="true"
              className="p-1.5 -mr-1.5 text-[#F4EBDC]/60 hover:text-[#F4EBDC] transition-colors cursor-pointer"
              aria-label="收好礼物并返回阁楼"
            >
              <X size={16} strokeWidth={1.6} />
            </button>
          </div>

          {/* Content Body: Photo Mount + Personal Message + Commemorative Keepsake Card */}
          <div className="p-5 sm:p-7 grid grid-cols-1 sm:grid-cols-12 gap-5 sm:gap-6 items-start">
            {/* Left: Framed Photo Slot (renders real photo if configured, else clean archival mount) */}
            <div className="sm:col-span-5 flex flex-col items-center">
              <div
                className="vintage-paper-surface w-full max-w-[230px] p-2.5 pb-6 rounded-[2px] border shadow-[0_14px_34px_rgba(0,0,0,0.48)]"
                style={{ borderColor: 'rgba(138, 108, 76, 0.34)' }}
              >
                <div className="aspect-[4/4.3] w-full overflow-hidden rounded-[1px] bg-[#211711] flex flex-col items-center justify-center text-center p-4">
                  {gift.photoUrl ? (
                    <img
                      src={gift.photoUrl}
                      alt={gift.photoCaption}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <>
                      <ImageIcon
                        size={22}
                        strokeWidth={1.3}
                        className="text-[#D8B77B]/55 mb-2"
                      />
                      <span className="font-cinzel text-[9px] tracking-[0.22em] uppercase text-[#D8B77B]/70">
                        Photo Mount
                      </span>
                      <span className="mt-1.5 text-[11px] leading-relaxed text-[#F4EBDC]/55">
                        待放入你的真实照片
                      </span>
                    </>
                  )}
                </div>
                <p className="mt-2.5 px-1 text-[11.5px] leading-snug text-[#4e3526] text-center">
                  {gift.photoCaption}
                </p>
              </div>
            </div>

            {/* Right: Custom Title, Personal Note & Commemorative Card */}
            <div className="sm:col-span-7 flex flex-col gap-4">
              <div>
                <h2 className="font-editorial text-[25px] sm:text-[28px] leading-tight text-[#F4EBDC]">
                  {gift.title}
                </h2>
                <p className="mt-3 text-[13.5px] sm:text-[14px] leading-[1.9] text-[#F4EBDC]/82">
                  {gift.privateText}
                </p>
              </div>

              {/* Commemorative Keepsake Card */}
              <div
                className="vintage-paper-surface rounded-[3px] border p-4 text-[#2f1d14] shadow-[0_10px_28px_rgba(0,0,0,0.36)]"
                style={{ borderColor: 'rgba(185, 151, 91, 0.48)' }}
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#8a6c4c]/22">
                  <span className="inline-flex items-center gap-1.5 font-cinzel text-[9.5px] tracking-[0.2em] uppercase text-[#7b2330]">
                    <Sparkles size={11} strokeWidth={1.6} />
                    {gift.keepsakeCard.heading}
                  </span>
                  <span className="font-cinzel text-[9px] tracking-[0.22em] text-[#7c6148]">
                    {gift.keepsakeCard.date}
                  </span>
                </div>
                <p className="mt-2.5 text-[12.5px] leading-[1.8] text-[#3f281c]">
                  {gift.keepsakeCard.note}
                </p>
                <div className="mt-3 flex justify-end">
                  <span
                    className="font-cinzel text-[8.5px] tracking-[0.24em] uppercase px-2 py-0.5 rounded-[2px] border"
                    style={{
                      borderColor: 'rgba(123, 35, 48, 0.34)',
                      color: '#7b2330',
                    }}
                  >
                    {gift.keepsakeCard.stamp}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Strip: Switch cleanly across the 3 physical attic gift boxes */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-7 py-3.5 border-t bg-black/20"
            style={{ borderColor: 'rgba(216, 183, 123, 0.16)' }}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {ATTIC_GIFT_ORDER.map((id, idx) => {
                const active = id === giftId;
                const opened = openedGiftIds.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSwitchGift(id)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border text-[11px] tracking-wider transition-colors cursor-pointer"
                    style={{
                      borderColor: active
                        ? 'rgba(216, 183, 123, 0.65)'
                        : 'rgba(244, 235, 220, 0.14)',
                      background: active ? 'rgba(216, 183, 123, 0.16)' : 'transparent',
                      color: active ? '#F4EBDC' : 'rgba(244, 235, 220, 0.62)',
                    }}
                  >
                    <span className="font-cinzel text-[9px] text-[#D8B77B]">0{idx + 1}</span>
                    <span>{ATTIC_PRIVATE_GIFTS[id].locationLabel}</span>
                    {opened && !active && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-[#D8B77B]/75"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-[2px] border text-[11px] tracking-[0.16em] text-[#F4EBDC]/85 hover:bg-white/[0.06] transition-colors cursor-pointer"
              style={{ borderColor: 'rgba(216, 183, 123, 0.34)' }}
            >
              返回阁楼
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
