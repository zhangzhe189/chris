import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { ATTIC_PRIVATE_LETTER } from '../atticInteractiveData';

interface AtticLetterModalProps {
  onClose: () => void;
}

/**
 * Hidden Christmas Attic — Personal Handwritten Letter Experience
 *
 * Opens gently from a wax-sealed warm ivory envelope into lined cotton stationery
 * with vintage serif typography, generous margins, and restrained unfolding motion.
 * All content is loaded strictly from `ATTIC_PRIVATE_LETTER` in `atticInteractiveData.ts`.
 */
export function AtticLetterModal({ onClose }: AtticLetterModalProps) {
  const letter = ATTIC_PRIVATE_LETTER;
  const [unfolded, setUnfolded] = useState(() =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );

  useEffect(() => {
    if (unfolded) return;
    const timer = window.setTimeout(() => setUnfolded(true), 460);
    return () => window.clearTimeout(timer);
  }, [unfolded]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={letter.title}
      data-attic-modal="letter"
      className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-6 animate-vintage-backdrop"
      style={{
        background:
          'radial-gradient(ellipse at 50% 44%, rgba(28, 17, 11, 0.58) 0%, rgba(10, 6, 4, 0.84) 100%)',
        backdropFilter: 'blur(7px)',
      }}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[610px] max-h-[88dvh] flex flex-col items-center"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Beat 1: Wax-sealed warm ivory envelope before unfolding */}
        {!unfolded && (
          <button
            type="button"
            onClick={() => setUnfolded(true)}
            className="vintage-paper-surface relative w-72 h-44 rounded-[3px] border shadow-[0_26px_64px_rgba(0,0,0,0.68)] flex flex-col items-center justify-center cursor-pointer animate-vintage-card"
            style={{ borderColor: 'rgba(185, 151, 91, 0.58)' }}
          >
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              viewBox="0 0 288 176"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M2 2 L144 96 L286 2"
                stroke="rgba(138, 108, 76, 0.36)"
                strokeWidth="1.2"
              />
              <path
                d="M2 174 L108 86 M286 174 L180 86"
                stroke="rgba(138, 108, 76, 0.16)"
                strokeWidth="1"
              />
            </svg>
            <div
              className="relative z-10 w-12 h-12 rounded-full flex items-center justify-center shadow-[0_6px_16px_rgba(68,14,22,0.58)] border"
              style={{
                background:
                  'radial-gradient(circle at 35% 32%, #9a2f3d 0%, #681a26 68%, #471019 100%)',
                borderColor: 'rgba(232, 198, 134, 0.38)',
              }}
            >
              <span className="font-cinzel text-[17px] text-[#f4dfba] tracking-wider">
                {letter.waxSealMonogram}
              </span>
            </div>
            <span className="mt-5 font-cinzel text-[9px] tracking-[0.28em] uppercase text-[#7d5e42]">
              Unfolding Letter…
            </span>
          </button>
        )}

        {/* Beat 2: Unfolded Warm Ivory Cotton Stationery */}
        {unfolded && (
          <article
            className="vintage-letter-lines relative w-full max-h-[86dvh] overflow-y-auto custom-scrollbar rounded-[4px] border shadow-[0_36px_96px_rgba(0,0,0,0.76)] animate-vintage-card"
            style={{ borderColor: 'rgba(185, 151, 91, 0.58)' }}
          >
            {/* Subtle Sticky Letter Header */}
            <div
              className="sticky top-0 z-20 flex items-center justify-between px-6 sm:px-9 py-3.5 border-b backdrop-blur-sm bg-[#f6efe2]/92"
              style={{ borderColor: 'rgba(138, 108, 76, 0.22)' }}
            >
              <span className="font-cinzel text-[9.5px] tracking-[0.24em] uppercase text-[#7d2431]">
                {letter.eyebrow}
              </span>
              <button
                type="button"
                onClick={onClose}
                data-attic-modal-close="true"
                className="p-1.5 -mr-1.5 text-[#5e4030]/65 hover:text-[#23140c] transition-colors cursor-pointer"
                aria-label="折好信件并返回阁楼"
              >
                <X size={16} strokeWidth={1.6} />
              </button>
            </div>

            <div className="px-6 sm:px-11 pt-6 pb-8 text-[#2e1c13]">
              {/* Title + Date & Location */}
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-[11.5px] text-[#7c6148]">
                <span className="font-editorial italic text-[14.5px] tracking-wide">
                  {letter.date}
                </span>
                <span className="font-cinzel text-[9px] tracking-[0.2em] uppercase">
                  {letter.locationLabel}
                </span>
              </div>

              <h2 className="mt-2 font-editorial text-[26px] sm:text-[29px] text-[#24130b] tracking-wide leading-snug">
                {letter.title}
              </h2>

              <div
                className="my-4 h-px w-full"
                style={{
                  background:
                    'linear-gradient(to right, rgba(185, 151, 91, 0.52), rgba(185, 151, 91, 0.12))',
                }}
              />

              {/* Recipient Salutation */}
              <p className="font-editorial text-[20px] sm:text-[22px] text-[#2c170d] tracking-wide">
                {letter.recipient}
              </p>

              {/* Full Body Paragraphs */}
              <div className="mt-4 space-y-4 text-[14.5px] sm:text-[15.5px] leading-[2.05] text-[#3a251a] tracking-[0.03em]">
                {letter.body.map((para, idx) => (
                  <p key={idx} className="indent-7">
                    {para}
                  </p>
                ))}
              </div>

              {/* Closing + Signature + Burgundy Wax Seal */}
              <div className="mt-8 flex items-end justify-between gap-4">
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
                  <div className="hidden sm:block text-[9.5px] font-cinzel tracking-[0.18em] uppercase text-[#8a6c4e]">
                    <div>Private Keepsake</div>
                    <div>Hidden Attic</div>
                  </div>
                </div>

                <div className="text-right">
                  <p className="text-[12.5px] text-[#6a4e39] tracking-wide">{letter.closing}</p>
                  <p className="mt-1 font-handwriting text-[28px] leading-none text-[#6e1e2b]">
                    {letter.signature}
                  </p>
                </div>
              </div>

              {/* Optional Postscript */}
              {letter.postscript && (
                <p
                  className="mt-6 pt-4 border-t text-[12px] italic text-[#7a5d44] leading-relaxed"
                  style={{ borderColor: 'rgba(138, 108, 76, 0.22)' }}
                >
                  {letter.postscript}
                </p>
              )}

              {/* Close CTA */}
              <div className="mt-7 flex justify-center">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-6 py-2 rounded-[2px] border text-[11.5px] tracking-[0.18em] transition-colors cursor-pointer hover:bg-[#6e1e2b]/10"
                  style={{
                    borderColor: 'rgba(110, 30, 43, 0.36)',
                    color: '#531b23',
                  }}
                >
                  折好信纸 · 返回阁楼
                </button>
              </div>
            </div>
          </article>
        )}
      </div>
    </div>
  );
}
