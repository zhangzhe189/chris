import { useEffect } from 'react';
import { X } from 'lucide-react';
import { CABIN_STOCKINGS, type StockingId } from '../cabinInteractiveData';
import { playCozyInteractionSfx } from '../../../utils/cozyInteractionAudio';

const STOCKING_IDS: StockingId[] = ['stocking-1', 'stocking-2', 'stocking-3'];

interface StockingCardModalProps {
  stockingId: StockingId;
  onSwitchStocking: (id: StockingId) => void;
  onClose: () => void;
}

/**
 * Vintage Cotton-Paper Blessing Card drawn from each of the 3 Fireplace Stockings.
 * Palette: Warm Ivory (#F5EEE0), Vintage Burgundy (#6E1E2B), Champagne Gold (#B9975B).
 */
export function StockingCardModal({
  stockingId,
  onSwitchStocking,
  onClose,
}: StockingCardModalProps) {
  const stocking = CABIN_STOCKINGS[stockingId];

  useEffect(() => {
    const pitch = stockingId === 'stocking-1' ? 1.06 : stockingId === 'stocking-3' ? 0.94 : 1.0;
    playCozyInteractionSfx('stocking-card', undefined, pitch);
  }, [stockingId]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={stocking.titleZh}
      data-interaction-modal="stocking"
      data-stocking-id={stockingId}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 animate-vintage-backdrop"
      style={{
        background:
          'radial-gradient(ellipse at 50% 45%, rgba(28, 16, 11, 0.54) 0%, rgba(10, 7, 5, 0.76) 100%)',
        backdropFilter: 'blur(6px)',
      }}
      onClick={onClose}
    >
      <div
        key={stockingId}
        className="relative w-full max-w-[460px] flex flex-col items-center animate-vintage-card"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Crimson Satin Hanging Ribbon & Brass Eyelet Accent */}
        <div className="flex flex-col items-center -mb-2.5 z-10 pointer-events-none" aria-hidden="true">
          <div
            className="w-[3px] h-9 rounded-t-full"
            style={{
              background: `linear-gradient(to bottom, transparent, ${stocking.accentHex})`,
            }}
          />
          <div
            className="w-5 h-5 rounded-full border-2 flex items-center justify-center shadow-md"
            style={{
              borderColor: '#C9A563',
              backgroundColor: '#251711',
            }}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#E8D2A4]" />
          </div>
        </div>

        {/* Cream Cotton-Paper Blessing Tag */}
        <div
          className="vintage-paper-surface relative w-full rounded-[4px] p-2.5 shadow-[0_30px_80px_rgba(0,0,0,0.65)] border"
          style={{ borderColor: 'rgba(185, 151, 91, 0.55)' }}
        >
          {/* Inner Burgundy & Champagne Filigree Frame */}
          <div
            className="relative rounded-[2px] border px-6 sm:px-8 pt-7 pb-6 text-center"
            style={{ borderColor: 'rgba(110, 30, 43, 0.28)' }}
          >
            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              className="absolute top-3 right-3 p-1.5 text-[#5e4030]/60 hover:text-[#2c1a11] transition-colors cursor-pointer"
              aria-label="关闭祝福卡片"
            >
              <X size={16} strokeWidth={1.6} />
            </button>

            {/* Eyebrow */}
            <div className="font-cinzel text-[9.5px] tracking-[0.26em] uppercase text-[#7c2633]">
              {stocking.orderLabel}
            </div>
            <div className="mt-1 text-[11px] tracking-[0.16em] text-[#84694f]">
              {stocking.knitLabel}
            </div>

            {/* Minimalist Engraved Gold Snowflake Emblem */}
            <div className="my-4 flex items-center justify-center gap-3" aria-hidden="true">
              <span className="w-10 h-px bg-[#b9975b]/45" />
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9e7a43" strokeWidth="1.4">
                <path d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9L4.9 19.1" />
                <circle cx="12" cy="12" r="2.2" fill="#f5eee0" />
              </svg>
              <span className="w-10 h-px bg-[#b9975b]/45" />
            </div>

            {/* Headline */}
            <h2 className="font-editorial text-[26px] sm:text-[28px] leading-snug text-[#27160d]">
              {stocking.headline}
            </h2>

            {/* Blessing Copy */}
            <p className="mt-4 text-[14.5px] leading-[1.95] text-[#3f291c] tracking-[0.04em]">
              {stocking.blessing}
            </p>

            {/* Poetic Handwritten English Line */}
            <p className="mt-5 font-handwriting text-[18px] leading-snug text-[#732330]/90">
              {stocking.poemLine}
            </p>

            <div className="mt-4 font-cinzel text-[9.5px] tracking-[0.2em] uppercase text-[#8f7153]">
              {stocking.signature}
            </div>

            {/* Stocking Switcher (3 independent fireplace stockings) */}
            <div
              className="mt-6 pt-4 border-t flex items-center justify-between gap-2"
              style={{ borderColor: 'rgba(138, 108, 76, 0.22)' }}
            >
              <div className="flex items-center gap-1.5">
                {STOCKING_IDS.map((id, i) => {
                  const active = id === stockingId;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSwitchStocking(id)}
                      className="px-2.5 py-1 rounded-[2px] border text-[10.5px] font-cinzel tracking-[0.14em] transition-all cursor-pointer"
                      style={{
                        borderColor: active ? '#6e1e2b' : 'rgba(110, 30, 43, 0.22)',
                        backgroundColor: active ? '#6e1e2b' : 'transparent',
                        color: active ? '#f6efe2' : '#5f3b2c',
                      }}
                    >
                      袜 {i + 1}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1 rounded-[2px] border text-[11px] tracking-[0.14em] transition-colors cursor-pointer hover:bg-[#6e1e2b]/10"
                style={{
                  borderColor: 'rgba(110, 30, 43, 0.32)',
                  color: '#4f2228',
                }}
              >
                收起卡片
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
