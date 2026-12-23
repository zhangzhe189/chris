import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Image as ImageIcon, X } from 'lucide-react';
import { ATTIC_PHOTO_MEMORIES, type AtticFrameId } from '../atticInteractiveData';
import { playCozyInteractionSfx } from '../../../utils/cozyInteractionAudio';

interface AtticMemoryModalProps {
  initialFrameId: AtticFrameId;
  onClose: () => void;
}

/**
 * Hidden Christmas Attic — Private Photo Memories Showcase
 *
 * Dedicated archival framed-print viewer mounted over the live attic Gaussian scene.
 * Strictly respects the Phase 1 requirement:
 * - No fictional / auto-generated photos are displayed.
 * - Pre-wired to `ATTIC_PHOTO_MEMORIES` in `atticInteractiveData.ts` so replacing `imageUrl`
 *   with your real photos immediately displays them inside warm linen archival mounts.
 */
export function AtticMemoryModal({ initialFrameId, onClose }: AtticMemoryModalProps) {
  const initialIndex = Math.max(
    0,
    ATTIC_PHOTO_MEMORIES.findIndex((item) => item.frameId === initialFrameId)
  );
  const [activeIndex, setActiveIndex] = useState(initialIndex);

  useEffect(() => {
    playCozyInteractionSfx('photo-open');
  }, []);

  useEffect(() => {
    const idx = ATTIC_PHOTO_MEMORIES.findIndex((item) => item.frameId === initialFrameId);
    if (idx >= 0) setActiveIndex(idx);
  }, [initialFrameId]);

  const total = ATTIC_PHOTO_MEMORIES.length;
  const current = ATTIC_PHOTO_MEMORIES[activeIndex] ?? ATTIC_PHOTO_MEMORIES[0];

  const step = (dir: -1 | 1) => {
    if (total === 0) return;
    playCozyInteractionSfx('photo-flip', undefined, dir > 0 ? 1.04 : 0.96);
    setActiveIndex((prev) => (prev + dir + total) % total);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        step(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        step(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!current) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="阁楼私人照片回忆"
      data-attic-modal="memory"
      data-attic-frame-id={initialFrameId}
      className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-6 animate-vintage-backdrop"
      style={{
        background:
          'radial-gradient(ellipse at 50% 45%, rgba(26, 16, 10, 0.60) 0%, rgba(9, 6, 4, 0.84) 100%)',
        backdropFilter: 'blur(7px)',
      }}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[760px] max-h-[89dvh] flex flex-col rounded-[4px] border shadow-[0_34px_96px_rgba(0,0,0,0.74)] overflow-hidden animate-vintage-card"
        style={{
          background: 'linear-gradient(162deg, rgba(32, 20, 14, 0.94) 0%, rgba(18, 11, 8, 0.96) 100%)',
          borderColor: 'rgba(216, 183, 123, 0.38)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between gap-3 px-5 sm:px-8 py-4 border-b shrink-0"
          style={{ borderColor: 'rgba(216, 183, 123, 0.18)' }}
        >
          <div className="min-w-0">
            <div className="font-cinzel text-[9.5px] tracking-[0.26em] uppercase text-[#D8B77B]">
              Private Memories · {current.frameLabelZh}
            </div>
            <h2 className="font-editorial italic text-[23px] sm:text-[26px] leading-tight text-[#F4EBDC] truncate">
              Framed Keepsakes
              <span className="not-italic text-[12.5px] ml-2.5 text-[#F4EBDC]/58 tracking-[0.12em]">
                阁楼私人照片回忆
              </span>
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            data-attic-modal-close="true"
            className="p-2 -mr-1.5 text-[#F4EBDC]/60 hover:text-[#F4EBDC] transition-colors cursor-pointer"
            aria-label="关闭照片回忆"
          >
            <X size={17} strokeWidth={1.6} />
          </button>
        </div>

        {/* Archival Framed Print Display */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-5 sm:px-9 py-6 sm:py-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            {/* Walnut + Linen Archival Photo Frame */}
            <div className="md:col-span-7 flex justify-center">
              <div
                className="w-full max-w-[380px] p-3.5 rounded-[3px] border shadow-[0_22px_52px_rgba(0,0,0,0.62)]"
                style={{
                  background: 'linear-gradient(145deg, #3c2618 0%, #24150d 100%)',
                  borderColor: 'rgba(216, 183, 123, 0.36)',
                }}
              >
                <div className="vintage-paper-surface p-3 sm:p-4 rounded-[1px]">
                  <div className="aspect-[4/3] w-full overflow-hidden bg-[#1e140e] border border-[#8a6c4c]/25 flex flex-col items-center justify-center text-center p-5">
                    {current.imageUrl ? (
                      <img
                        src={current.imageUrl}
                        alt={current.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <>
                        <ImageIcon
                          size={28}
                          strokeWidth={1.25}
                          className="text-[#D8B77B]/60 mb-3"
                        />
                        <div className="font-cinzel text-[10px] tracking-[0.24em] uppercase text-[#D8B77B]/80">
                          Reserved Photo Slot
                        </div>
                        <p className="mt-2 text-[12px] leading-relaxed text-[#F4EBDC]/62 max-w-[230px]">
                          未生成虚构照片 · 预留给你的真实回忆照片
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Archival Caption & Metadata */}
            <div className="md:col-span-5 flex flex-col gap-3">
              <div className="font-cinzel text-[10px] tracking-[0.22em] uppercase text-[#D8B77B]/85">
                {String(activeIndex + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
              </div>
              <h3 className="font-editorial text-[24px] leading-snug text-[#F4EBDC]">
                {current.title}
              </h3>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#D8B77B]/72">
                <span>{current.date}</span>
                <span className="opacity-40">·</span>
                <span>{current.location}</span>
              </div>
              <div
                className="h-px w-full my-1"
                style={{
                  background:
                    'linear-gradient(to right, rgba(216, 183, 123, 0.36), transparent)',
                }}
              />
              <p className="text-[13.5px] leading-[1.9] text-[#F4EBDC]/78">{current.caption}</p>
              <p className="mt-2 text-[11px] leading-relaxed text-[#F4EBDC]/42">
                接口位置：src/components/attic/atticInteractiveData.ts → ATTIC_PHOTO_MEMORIES
              </p>
            </div>
          </div>
        </div>

        {/* Footer Navigation Bar */}
        <div
          className="flex items-center justify-between px-5 sm:px-8 py-3.5 border-t bg-black/22 shrink-0"
          style={{ borderColor: 'rgba(216, 183, 123, 0.16)' }}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => step(-1)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border text-[11px] text-[#F4EBDC]/78 hover:text-[#F4EBDC] hover:bg-white/[0.05] transition-colors cursor-pointer"
              style={{ borderColor: 'rgba(244, 235, 220, 0.16)' }}
              aria-label="上一张回忆"
            >
              <ChevronLeft size={13} strokeWidth={1.6} />
              <span>上一张</span>
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border text-[11px] text-[#F4EBDC]/78 hover:text-[#F4EBDC] hover:bg-white/[0.05] transition-colors cursor-pointer"
              style={{ borderColor: 'rgba(244, 235, 220, 0.16)' }}
              aria-label="下一张回忆"
            >
              <span>下一张</span>
              <ChevronRight size={13} strokeWidth={1.6} />
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-[2px] border text-[11px] tracking-[0.16em] text-[#F4EBDC]/85 hover:bg-white/[0.06] transition-colors cursor-pointer"
            style={{ borderColor: 'rgba(216, 183, 123, 0.34)' }}
          >
            合上相册 · 返回阁楼
          </button>
        </div>
      </div>
    </div>
  );
}
