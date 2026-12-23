import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { ChevronLeft, ChevronRight, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { GalleryPhoto } from '../../../types';
import { playCozyInteractionSfx } from '../../../utils/cozyInteractionAudio';

interface MemoryAlbumModalProps {
  photos: GalleryPhoto[];
  initialPhotoId?: string | null;
  hasRemovedDefaults: boolean;
  onPhotoUpload: (e: ChangeEvent<HTMLInputElement>) => void;
  onRemovePhoto: (photo: GalleryPhoto) => void;
  onRestoreDefaultPhotos: () => void;
  onClose: () => void;
}

const POLAROID_TILTS = [-3.2, 2.4, -1.9, 3.1, -2.5, 1.8, -3.0, 2.2];
const POLAROID_OFFSETS_SM = [0, 18, -8, 14, 6, -12, 16, 2];

/**
 * Vintage Noel Immersive Polaroid Memory Album:
 * - Renders directly over the live 3D cabin (zero page navigation, warm cabin softly visible behind).
 * - Desktop: organic, tastefully staggered Polaroid table collage with antique tape accents.
 * - Mobile: clean 2-column scrapbook collage with generous touch areas.
 * - Lightbox: click any Polaroid to inspect large view with Prev/Next, keyboard arrows & swipe support.
 */
export function MemoryAlbumModal({
  photos,
  initialPhotoId = null,
  hasRemovedDefaults,
  onPhotoUpload,
  onRemovePhoto,
  onRestoreDefaultPhotos,
  onClose,
}: MemoryAlbumModalProps) {
  const [activePhotoId, setActivePhotoId] = useState<string | null>(initialPhotoId);
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const activeIndex = activePhotoId ? photos.findIndex((p) => p.id === activePhotoId) : -1;
  const activePhoto = activeIndex >= 0 ? photos[activeIndex] : null;

  useEffect(() => {
    playCozyInteractionSfx('photo-open');
  }, []);

  useEffect(() => {
    if (activePhotoId && !photos.some((p) => p.id === activePhotoId)) {
      setActivePhotoId(null);
    }
  }, [activePhotoId, photos]);

  const stepPhoto = (dir: -1 | 1) => {
    if (photos.length === 0) return;
    playCozyInteractionSfx('photo-flip', undefined, dir > 0 ? 1.04 : 0.96);
    const base = activeIndex >= 0 ? activeIndex : 0;
    const nextIdx = (base + dir + photos.length) % photos.length;
    setActivePhotoId(photos[nextIdx].id);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (activePhoto) {
          setActivePhotoId(null);
        } else {
          onClose();
        }
      } else if (activePhoto && e.key === 'ArrowLeft') {
        e.preventDefault();
        stepPhoto(-1);
      } else if (activePhoto && e.key === 'ArrowRight') {
        e.preventDefault();
        stepPhoto(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="冬日回忆相册"
      data-interaction-modal="album"
      data-album-lightbox={activePhoto ? 'open' : 'grid'}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center p-3.5 sm:p-7 animate-vintage-backdrop"
      style={{
        background:
          'radial-gradient(ellipse at 50% 44%, rgba(24, 15, 10, 0.58) 0%, rgba(9, 6, 4, 0.82) 100%)',
        backdropFilter: 'blur(7px)',
      }}
      onClick={() => {
        if (activePhoto) setActivePhotoId(null);
        else onClose();
      }}
    >
      <input
        ref={uploadRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        onChange={onPhotoUpload}
        className="hidden"
      />

      {/* =====================================================================
          MODE A: ORGANIC POLAROID SCRAPBOOK COLLAGE OVER LIVE 3D CABIN
         ===================================================================== */}
      {!activePhoto && (
        <div
          className="relative w-full max-w-[980px] max-h-[88dvh] flex flex-col rounded-[4px] border shadow-[0_32px_96px_rgba(0,0,0,0.68)] overflow-hidden animate-vintage-card"
          style={{
            background: 'linear-gradient(165deg, rgba(28, 18, 13, 0.88) 0%, rgba(16, 11, 8, 0.90) 100%)',
            borderColor: 'rgba(216, 183, 123, 0.34)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Editorial Album Header */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-8 py-4 border-b shrink-0"
            style={{ borderColor: 'rgba(216, 183, 123, 0.18)' }}
          >
            <div>
              <div className="font-cinzel text-[9.5px] tracking-[0.28em] uppercase text-[#D8B77B]">
                Memory Album · {String(photos.length).padStart(2, '0')} Keepsakes
              </div>
              <h2 className="font-editorial italic text-[24px] sm:text-[28px] leading-tight text-[#F4EBDC]">
                Winter Memories
                <span className="not-italic text-[13px] ml-2.5 text-[#F4EBDC]/60 tracking-[0.12em]">
                  冬日拍立得相册
                </span>
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => uploadRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] border text-[11px] tracking-[0.12em] transition-colors cursor-pointer hover:bg-white/[0.06]"
                style={{
                  borderColor: 'rgba(216, 183, 123, 0.44)',
                  color: '#F4EBDC',
                }}
              >
                <Plus size={12} strokeWidth={1.7} style={{ color: '#D8B77B' }} />
                <span>添加照片</span>
              </button>

              {hasRemovedDefaults && (
                <button
                  type="button"
                  onClick={onRestoreDefaultPhotos}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border text-[10.5px] tracking-wider text-[#F4EBDC]/70 hover:text-[#F4EBDC] transition-colors cursor-pointer"
                  style={{ borderColor: 'rgba(244, 235, 220, 0.16)' }}
                >
                  <RotateCcw size={11} strokeWidth={1.6} />
                  <span className="hidden sm:inline">恢复默认</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="p-2 text-[#F4EBDC]/60 hover:text-[#F4EBDC] transition-colors cursor-pointer"
                aria-label="关闭回忆相册"
              >
                <X size={17} strokeWidth={1.5} />
              </button>
            </div>
          </div>

          {/* Polaroid Collage Grid (Organic staggered tilts on desktop; 2-col scrapbook on mobile) */}
          <div className="flex-1 overflow-y-auto custom-scrollbar px-5 sm:px-9 py-7 sm:py-9">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5 sm:gap-7 items-start">
              {photos.map((photo, idx) => {
                const tilt = POLAROID_TILTS[idx % POLAROID_TILTS.length];
                const yOff = POLAROID_OFFSETS_SM[idx % POLAROID_OFFSETS_SM.length];
                return (
                  <div
                    key={photo.id}
                    className="group relative flex justify-center transition-transform duration-300 ease-out hover:z-10"
                    style={{
                      transform: `translateY(${yOff * 0.45}px)`,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setActivePhotoId(photo.id)}
                      data-album-photo-id={photo.id}
                      className="vintage-paper-surface relative w-full max-w-[205px] p-2.5 pb-7 rounded-[2px] border shadow-[0_16px_38px_rgba(0,0,0,0.48)] transition-all duration-300 ease-out cursor-pointer text-left group-hover:scale-[1.04] group-hover:rotate-0 group-hover:shadow-[0_22px_48px_rgba(0,0,0,0.62)] focus:outline-none"
                      style={{
                        borderColor: 'rgba(138, 108, 76, 0.28)',
                        transform: `rotate(${tilt}deg)`,
                      }}
                    >
                      {/* Translucent Washi Tape Strip Accent */}
                      <span
                        className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 w-12 h-4 rounded-[1px] opacity-70"
                        style={{
                          background:
                            idx % 2 === 0
                              ? 'rgba(222, 198, 152, 0.56)'
                              : 'rgba(146, 62, 70, 0.34)',
                          transform: `rotate(${idx % 2 === 0 ? -3 : 4}deg)`,
                        }}
                        aria-hidden="true"
                      />

                      <div className="aspect-square w-full overflow-hidden rounded-[1px] bg-[#1a120d]">
                        <img
                          src={photo.url}
                          alt={photo.caption}
                          loading="lazy"
                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.05]"
                        />
                      </div>

                      <div className="mt-2.5 px-0.5 flex items-baseline justify-between gap-1">
                        <span className="font-handwriting text-[16px] leading-tight text-[#3d281c] truncate">
                          {photo.caption}
                        </span>
                        <span className="font-cinzel text-[8px] tracking-[0.14em] text-[#8d7053] shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                      </div>
                    </button>

                    {/* Subtle Delete Action on Hover / Mobile Corner */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemovePhoto(photo);
                      }}
                      className="absolute top-1 right-2 p-1.5 rounded-full opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-200 cursor-pointer z-20"
                      style={{ backgroundColor: 'rgba(24, 14, 10, 0.84)', color: '#e599a4' }}
                      aria-label={`删除照片：${photo.caption}`}
                      title="删除此照片"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                );
              })}

              {/* Tactile "+ Add Memory" Polaroid Slot */}
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => uploadRef.current?.click()}
                  className="w-full max-w-[205px] aspect-[4/4.85] rounded-[2px] border border-dashed flex flex-col items-center justify-center gap-2.5 transition-all duration-250 hover:bg-white/[0.04] cursor-pointer"
                  style={{
                    borderColor: 'rgba(216, 183, 123, 0.36)',
                    color: 'rgba(244, 235, 220, 0.72)',
                  }}
                >
                  <span
                    className="w-9 h-9 rounded-full border flex items-center justify-center"
                    style={{ borderColor: 'rgba(216, 183, 123, 0.45)', color: '#D8B77B' }}
                  >
                    <Plus size={16} strokeWidth={1.5} />
                  </span>
                  <span className="text-[11.5px] tracking-[0.16em]">放入珍藏照片</span>
                  <span className="text-[9.5px] text-[#F4EBDC]/40 tracking-wider">仅保存于本地浏览器</span>
                </button>
              </div>
            </div>
          </div>

          {/* Quiet Footer Note */}
          <div
            className="flex items-center justify-between px-5 sm:px-8 py-3 border-t text-[10.5px] text-[#F4EBDC]/50 shrink-0"
            style={{
              borderColor: 'rgba(216, 183, 123, 0.14)',
              backgroundColor: 'rgba(11, 7, 5, 0.45)',
            }}
          >
            <span>轻点任意拍立得进入大图浏览 · 支持上传本地照片</span>
            <button
              type="button"
              onClick={onClose}
              className="font-cinzel text-[9.5px] tracking-[0.2em] uppercase text-[#D8B77B] hover:text-[#F4EBDC] transition-colors cursor-pointer"
            >
              Return to Cabin
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODE B: FULL-SIZE POLAROID LIGHTBOX VIEW (Prev / Next / Swipe / Close)
         ===================================================================== */}
      {activePhoto && (
        <div
          className="relative w-full max-w-[680px] flex flex-col items-center animate-vintage-card"
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => {
            touchStartXRef.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            const startX = touchStartXRef.current;
            const endX = e.changedTouches[0]?.clientX ?? null;
            touchStartXRef.current = null;
            if (startX !== null && endX !== null) {
              const dx = endX - startX;
              if (Math.abs(dx) > 42) {
                stepPhoto(dx < 0 ? 1 : -1);
              }
            }
          }}
        >
          {/* Large Framed Vintage Polaroid */}
          <div
            className="vintage-paper-surface relative w-full max-w-[440px] p-3.5 sm:p-4 pb-8 sm:pb-9 rounded-[3px] border shadow-[0_34px_92px_rgba(0,0,0,0.75)]"
            style={{ borderColor: 'rgba(185, 151, 91, 0.5)' }}
          >
            <div className="aspect-square w-full overflow-hidden rounded-[2px] bg-[#160f0b]">
              <img
                src={activePhoto.url}
                alt={activePhoto.caption}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="mt-4 flex items-baseline justify-between gap-3 px-1">
              <p className="font-handwriting text-[24px] sm:text-[26px] leading-tight text-[#332015] truncate">
                {activePhoto.caption}
              </p>
              <span className="font-cinzel text-[10px] tracking-[0.2em] text-[#7c6148] tabular-nums shrink-0">
                {String(activeIndex + 1).padStart(2, '0')} / {String(photos.length).padStart(2, '0')}
              </span>
            </div>
          </div>

          {/* Lightbox Navigation Controls */}
          <div
            className="mt-5 flex items-center gap-2.5 sm:gap-4 px-4 py-2 rounded-[2px] border backdrop-blur-xl shadow-2xl"
            style={{
              backgroundColor: 'rgba(20, 13, 9, 0.86)',
              borderColor: 'rgba(216, 183, 123, 0.36)',
            }}
          >
            <button
              type="button"
              onClick={() => stepPhoto(-1)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-[#F4EBDC]/80 hover:text-white transition-colors cursor-pointer"
              aria-label="上一张照片"
            >
              <ChevronLeft size={15} strokeWidth={1.6} />
              <span>上一张</span>
            </button>

            <span className="w-px h-3.5 bg-white/15" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setActivePhotoId(null)}
              className="px-2.5 py-1 text-[11px] tracking-[0.12em] text-[#D8B77B] hover:text-[#F4EBDC] transition-colors cursor-pointer"
            >
              返回相册墙
            </button>

            <span className="w-px h-3.5 bg-white/15" aria-hidden="true" />

            <button
              type="button"
              onClick={() => stepPhoto(1)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-[#F4EBDC]/80 hover:text-white transition-colors cursor-pointer"
              aria-label="下一张照片"
            >
              <span>下一张</span>
              <ChevronRight size={15} strokeWidth={1.6} />
            </button>

            <span className="w-px h-3.5 bg-white/15" aria-hidden="true" />

            <button
              type="button"
              onClick={onClose}
              className="p-1 text-[#F4EBDC]/60 hover:text-white transition-colors cursor-pointer"
              aria-label="关闭相册返回小屋"
              title="关闭并返回小屋"
            >
              <X size={15} strokeWidth={1.6} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
