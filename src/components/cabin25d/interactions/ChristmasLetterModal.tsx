import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { CHRISTMAS_LETTER_CONTENT } from '../cabinInteractiveData';
import { playCozyInteractionSfx } from '../../../utils/cozyInteractionAudio';

interface ChristmasLetterModalProps {
  onClose: () => void;
}

/**
 * Desk Christmas Letter Experience:
 * Opens smoothly from a burgundy wax-sealed cream envelope into full vintage lined cotton stationery
 * with handwritten typography, date, location, wax seal stamp & postscript.
 * All copy is loaded from `CHRISTMAS_LETTER_CONTENT` for effortless personalization.
 */
export function ChristmasLetterModal({ onClose }: ChristmasLetterModalProps) {
  const letter = CHRISTMAS_LETTER_CONTENT;
  const [unfolded, setUnfolded] = useState(false);
  const unfoldSoundPlayedRef = useRef(false);

  useEffect(() => {
    playCozyInteractionSfx('letter-unseal');
    const timer = window.setTimeout(() => setUnfolded(true), 420);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (unfolded && !unfoldSoundPlayedRef.current) {
      unfoldSoundPlayedRef.current = true;
      playCozyInteractionSfx('letter-unfold');
    }
  }, [unfolded]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="书桌上的圣诞信件"
      data-interaction-modal="letter"
      className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-6 animate-vintage-backdrop"
      style={{
        background:
          'radial-gradient(ellipse at 50% 45%, rgba(25, 16, 11, 0.56) 0%, rgba(10, 7, 5, 0.80) 100%)',
        backdropFilter: 'blur(6px)',
      }}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[600px] max-h-[88dvh] flex flex-col items-center"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Envelope Wax-Seal Opening Beat (fades effortlessly into the unfolded full letter) */}
        {!unfolded && (
          <button
            type="button"
            onClick={() => setUnfolded(true)}
            className="vintage-paper-surface relative w-72 h-44 rounded-[3px] border shadow-[0_24px_60px_rgba(0,0,0,0.62)] flex flex-col items-center justify-center cursor-pointer animate-vintage-card"
            style={{ borderColor: 'rgba(185, 151, 91, 0.55)' }}
          >
            {/* Envelope Flap Hairline */}
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              viewBox="0 0 288 176"
              fill="none"
              aria-hidden="true"
            >
              <path d="M2 2 L144 96 L286 2" stroke="rgba(138, 108, 76, 0.35)" strokeWidth="1.2" />
            </svg>
            {/* Embossed Burgundy Wax Seal */}
            <div
              className="relative z-10 w-12 h-12 rounded-full flex items-center justify-center shadow-[0_6px_16px_rgba(68,14,22,0.55)] border"
              style={{
                background: 'radial-gradient(circle at 35% 32%, #9a2f3d 0%, #681a26 68%, #471019 100%)',
                borderColor: 'rgba(232, 198, 134, 0.35)',
              }}
            >
              <span className="font-cinzel text-[17px] text-[#f4dfba] tracking-wider">
                {letter.waxSealMonogram}
              </span>
            </div>
            <span className="mt-5 font-cinzel text-[9px] tracking-[0.28em] uppercase text-[#7d5e42]">
              Unsealing Letter…
            </span>
          </button>
        )}

        {/* Full Unfolded Vintage Stationery Sheet */}
        {unfolded && (
          <article
            className="vintage-letter-lines relative w-full max-h-[86dvh] overflow-y-auto custom-scrollbar rounded-[4px] border shadow-[0_34px_92px_rgba(0,0,0,0.72)] animate-vintage-card"
            style={{ borderColor: 'rgba(185, 151, 91, 0.58)' }}
          >
            {/* Top Subtle Gold Corner Filigree */}
            <div className="sticky top-0 z-20 flex items-center justify-between px-6 sm:px-9 py-3.5 border-b backdrop-blur-sm bg-[#f6efe2]/90"
              style={{ borderColor: 'rgba(138, 108, 76, 0.20)' }}
            >
              <span className="font-cinzel text-[9.5px] tracking-[0.24em] uppercase text-[#7d2431]">
                {letter.eyebrow}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 -mr-1.5 text-[#5e4030]/65 hover:text-[#23140c] transition-colors cursor-pointer"
                aria-label="合上信件"
              >
                <X size={16} strokeWidth={1.6} />
              </button>
            </div>

            <div className="px-6 sm:px-11 pt-6 pb-8 text-[#2e1c13]">
              {/* Date & Cozy Cabin Location Header */}
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-[11.5px] text-[#7c6148]">
                <span className="font-editorial italic text-[14px] tracking-wide">
                  {letter.dateLabel}
                </span>
                <span className="font-cinzel text-[9.5px] tracking-[0.18em] uppercase">
                  {letter.locationLabel}
                </span>
              </div>

              <div
                className="my-4 h-px w-full"
                style={{
                  background:
                    'linear-gradient(to right, rgba(185, 151, 91, 0.5), rgba(185, 151, 91, 0.12))',
                }}
              />

              {/* Salutation */}
              <h2 className="font-editorial text-[24px] sm:text-[26px] text-[#24130b] tracking-wide">
                {letter.salutation}
              </h2>

              {/* Handwritten-feeling Paragraphs */}
              <div className="mt-4 space-y-4 text-[14.5px] sm:text-[15.5px] leading-[2.0] text-[#3a251a] tracking-[0.03em]">
                {letter.paragraphs.map((para, idx) => (
                  <p key={idx} className="indent-7">
                    {para}
                  </p>
                ))}
              </div>

              {/* Closing + Handwritten Signature + Embossed Wax Seal */}
              <div className="mt-8 flex items-end justify-between gap-4">
                {/* Burgundy Wax Seal Stamp */}
                <div className="flex items-center gap-3 shrink-0">
                  <div
                    className="w-12 h-12 rounded-full flex items-center justify-center shadow-[0_5px_14px_rgba(68,14,22,0.45)] border"
                    style={{
                      background:
                        'radial-gradient(circle at 34% 30%, #9b303e 0%, #6d1b27 66%, #491019 100%)',
                      borderColor: 'rgba(232, 198, 134, 0.42)',
                    }}
                    aria-hidden="true"
                  >
                    <span className="font-cinzel text-[17px] text-[#f3deba]">
                      {letter.waxSealMonogram}
                    </span>
                  </div>
                  <div className="hidden sm:block text-[10px] font-cinzel tracking-[0.18em] uppercase text-[#8a6c4e]">
                    <div>Sealed in Wax</div>
                    <div>Winter 2025</div>
                  </div>
                </div>

                <div className="text-right">
                  <p className="text-[12.5px] text-[#6a4e39] tracking-wide">{letter.closing}</p>
                  <p className="mt-1 font-handwriting text-[28px] leading-none text-[#6e1e2b]">
                    {letter.signature}
                  </p>
                </div>
              </div>

              {/* Postscript */}
              <p
                className="mt-6 pt-4 border-t text-[12px] italic text-[#7a5d44] leading-relaxed"
                style={{ borderColor: 'rgba(138, 108, 76, 0.22)' }}
              >
                {letter.postscript}
              </p>

              {/* Close CTA */}
              <div className="mt-6 flex justify-center">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-6 py-2 rounded-[2px] border text-[11.5px] tracking-[0.18em] transition-colors cursor-pointer hover:bg-[#6e1e2b]/10"
                  style={{
                    borderColor: 'rgba(110, 30, 43, 0.36)',
                    color: '#531b23',
                  }}
                >
                  折好信纸 · 返回书房
                </button>
              </div>
            </div>
          </article>
        )}
      </div>
    </div>
  );
}
