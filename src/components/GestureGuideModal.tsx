import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Sparkles, X } from 'lucide-react';
import { playCozyInteractionSfx } from '../utils/cozyInteractionAudio';

export type GestureGuideMode = 'cabin' | 'outdoor';

const GESTURE_GUIDE_DISMISSED_KEY = 'christmas-wonderland:gesture-guide-dismissed:v1';

export function loadGestureGuideDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(GESTURE_GUIDE_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveGestureGuideDismissed(dismissed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (dismissed) {
      window.localStorage.setItem(GESTURE_GUIDE_DISMISSED_KEY, '1');
    } else {
      window.localStorage.removeItem(GESTURE_GUIDE_DISMISSED_KEY);
    }
  } catch {
    // Ignore private mode / storage quota restrictions
  }
}

interface GestureGuideModalProps {
  mode: GestureGuideMode;
  onClose: () => void;
}

/**
 * Fine-line sepia-ink editorial vector illustrations for each canonical hand gesture.
 * Styled to resemble vintage engraved stationery diagrams rather than generic icons.
 */
function GestureSketch({
  kind,
}: {
  kind: 'point' | 'pinch' | 'palm' | 'fist';
}) {
  const ink = '#3c2a1c';
  const gold = '#b38338';

  if (kind === 'point') {
    return (
      <svg viewBox="0 0 64 64" className="w-11 h-11 shrink-0" fill="none" aria-hidden="true">
        {/* Soft cursor glow tip */}
        <circle cx="31" cy="11" r="7.5" fill={gold} fillOpacity="0.16" />
        <circle cx="31" cy="11" r="2.2" fill={gold} />
        {/* Delicate horizontal glide arc */}
        <path
          d="M17 14C21.5 10.5 26 9.5 31 11C36 12.5 41 11.5 46 8.5"
          stroke={gold}
          strokeWidth="1.2"
          strokeDasharray="2.5 2.5"
          strokeLinecap="round"
        />
        {/* Index finger raised */}
        <path
          d="M27.5 34V16.5C27.5 14.5 29 13 31 13C33 13 34.5 14.5 34.5 16.5V33"
          stroke={ink}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Curled middle / ring / pinky */}
        <path
          d="M34.5 29.5C36.5 28.5 39.2 29.5 39.2 32V35.5M39.2 31.5C41.2 30.8 43.5 32 43.5 34.2V38M43.5 34.8C45.3 34.5 47 35.8 47 37.8V42.5C47 48.2 42.6 52.5 36.2 52.5H31.2C26.2 52.5 22.8 49.5 20.6 45L17.4 38.6C16.5 36.8 17.3 34.6 19.1 33.9C20.9 33.2 22.8 34.1 23.8 35.8L27.5 41.2"
          stroke={ink}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (kind === 'pinch') {
    return (
      <svg viewBox="0 0 64 64" className="w-11 h-11 shrink-0" fill="none" aria-hidden="true">
        {/* Click ripple rings at thumb-index contact point */}
        <circle cx="24.5" cy="23.5" r="9.5" stroke={gold} strokeWidth="1.1" strokeOpacity="0.45" />
        <circle cx="24.5" cy="23.5" r="5" fill={gold} fillOpacity="0.22" />
        <circle cx="24.5" cy="23.5" r="2.1" fill={gold} />
        {/* Thumb + Index pinching together */}
        <path
          d="M27.2 21.8C29.5 17.8 34.8 18.2 36.2 22.5L38 29.5M23.5 26.5C21.2 30.2 22.4 35.4 26.5 37.2L30 38.6"
          stroke={ink}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Palm & relaxed remaining fingers */}
        <path
          d="M36.8 25.5C39.2 24.4 42 25.8 42.4 28.4L43.2 33M42.6 30C44.8 29.3 47 30.8 47 33.2V41.8C47 48.2 42.2 52.5 35.8 52.5H31.8C26.5 52.5 22.2 48.8 21.2 43.6L20.4 38.8"
          stroke={ink}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (kind === 'palm') {
    return (
      <svg viewBox="0 0 64 64" className="w-11 h-11 shrink-0" fill="none" aria-hidden="true">
        {/* Subtle left-right pan arrows */}
        <path
          d="M11 22H17M11 22L13.6 19.6M11 22L13.6 24.4M53 22H47M53 22L50.4 19.6M53 22L50.4 24.4"
          stroke={gold}
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Spread five-finger open palm */}
        <path
          d="M24 35V18.5C24 16.8 25.3 15.5 27 15.5C28.7 15.5 30 16.8 30 18.5V32M30 29V15.5C30 13.8 31.3 12.5 33 12.5C34.7 12.5 36 13.8 36 15.5V31.5M36 29.5V17.5C36 15.8 37.3 14.5 39 14.5C40.7 14.5 42 15.8 42 17.5V33M42 31.5V23.5C42 21.8 43.3 20.5 45 20.5C46.7 20.5 48 21.8 48 23.5V40.5C48 47.4 42.8 52.5 35.8 52.5H31.6C26.4 52.5 22.5 49.4 20.2 44.8L16.2 36.8C15.4 35.2 16.1 33.2 17.8 32.5C19.4 31.8 21.3 32.6 22.2 34.2L24 37.5"
          stroke={ink}
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 64 64" className="w-11 h-11 shrink-0" fill="none" aria-hidden="true">
      {/* Hold-timer calm gold arc around fist */}
      <path
        d="M17.5 26C19.5 16.5 27.2 11.5 36.5 12.5C43.5 13.3 49 18.2 50.8 24.8"
        stroke={gold}
        strokeWidth="1.35"
        strokeDasharray="3 2.5"
        strokeLinecap="round"
      />
      {/* Closed curled fist */}
      <path
        d="M21 31C21 27.8 23.4 25.5 26.2 25.5C28.8 25.5 30.8 27.4 30.8 30.2V33M30.8 28.5C30.8 25.8 33 24 35.6 24C38.2 24 40.2 25.8 40.2 28.6V33M40.2 29.8C40.2 27.5 42.2 25.8 44.5 25.8C46.8 25.8 48.6 27.6 48.6 30.2V40.5C48.6 47.2 43.4 52 36.2 52H31.2C24.8 52 20.4 47.4 20.4 41V32.5"
        stroke={ink}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Thumb folded across knuckles */}
      <path
        d="M21.2 36.5C23.8 33.8 28.5 33.4 33.2 34.6C35.8 35.2 37.2 37.2 36.5 39.2C35.8 41 33.6 41.8 31 41.2L24.5 39.8"
        stroke={ink}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Tactile Vintage Ivory Cotton Paper Gesture Field Guide (1–2 Pages).
 *
 * - Cabin mode (1F Vintage Noel & 2F Hidden Attic): 2 curated paper pages covering
 *   Page I (4 core spatial gestures) and Page II (card controls, 1F secret ritual & 2F attic tips).
 * - Outdoor mode (Midnight Glow snow night): 1 concise paper page covering Bloom / Gather / Sparkle / Pinch.
 * - Uses `role="dialog"` at `z-[54]` so the live mirrored camera card (`sm:z-[55]`) and warm-white
 *   gesture cursor (`z-[65]`) remain active — letting users test gestures directly on the guide itself!
 */
export function GestureGuideModal({ mode, onClose }: GestureGuideModalProps) {
  const totalPages = mode === 'cabin' ? 2 : 1;
  const [page, setPage] = useState<0 | 1>(0);
  const [dontAutoShow, setDontAutoShow] = useState<boolean>(() => loadGestureGuideDismissed());

  useEffect(() => {
    setPage(0);
    playCozyInteractionSfx('letter-unfold', true, 1.04);
  }, [mode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' && page < totalPages - 1) {
        e.preventDefault();
        playCozyInteractionSfx('photo-flip', true, 1.06);
        setPage(1);
      } else if (e.key === 'ArrowLeft' && page > 0) {
        e.preventDefault();
        playCozyInteractionSfx('photo-flip', true, 0.96);
        setPage(0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [page, totalPages, onClose]);

  const handleTurnPage = (next: 0 | 1) => {
    if (next === page) return;
    playCozyInteractionSfx('photo-flip', true, next > page ? 1.06 : 0.95);
    setPage(next);
  };

  const handleToggleDontAutoShow = () => {
    setDontAutoShow((prev) => {
      const next = !prev;
      saveGestureGuideDismissed(next);
      return next;
    });
  };

  const handleClose = () => {
    playCozyInteractionSfx('photo-flip', true, 0.92);
    onClose();
  };

  const pageHeading =
    mode === 'outdoor'
      ? { folio: 'FOLIO I / I', en: 'Snowy Night Gestures', zh: '雪夜星光手势指南' }
      : page === 0
        ? { folio: 'FOLIO I / II', en: 'Hands-Free Spatial Craft', zh: '冬夜小屋 · 手势操控指南' }
        : { folio: 'FOLIO II / II', en: 'Cards & Cabin Secrets', zh: '卡片收起与空间秘诀' };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="手势交互指南"
      data-gesture-guide-modal="true"
      data-gesture-guide-mode={mode}
      data-gesture-guide-page={page + 1}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className="fixed inset-0 z-[54] flex items-center justify-center px-3.5 sm:px-6 py-4 bg-[#0b0705]/62 backdrop-blur-[4px] animate-editorial-panel"
    >
      {/* Tactile Vintage Cotton Stationery Card */}
      <article
        className="relative w-full max-w-[580px] max-h-[86dvh] overflow-y-auto custom-scrollbar rounded-[3px] shadow-[0_32px_90px_rgba(0,0,0,0.72),0_0_0_1px_rgba(196,158,96,0.34)]"
        style={{
          background:
            'radial-gradient(ellipse at 20% 0%, #fbf4e4 0%, #f3e7cf 54%, #e9d8ba 100%)',
          color: '#2e1f14',
        }}
      >
        {/* Subtle Warm Cotton Paper Texture + Double Brass Frame */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[8px] rounded-[2px] border"
          style={{ borderColor: 'rgba(148, 112, 62, 0.30)' }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[12px] rounded-[1px] border"
          style={{ borderColor: 'rgba(148, 112, 62, 0.14)' }}
        />

        <div className="relative px-6 sm:px-9 pt-6 sm:pt-7 pb-5 sm:pb-6">
          {/* Editorial Header */}
          <header
            className="flex items-start justify-between gap-3 pb-3.5 border-b"
            style={{ borderColor: 'rgba(128, 96, 54, 0.22)' }}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 text-[9px] font-cinzel tracking-[0.26em] uppercase text-[#8f6731]">
                <span>Gesture Field Guide</span>
                <span className="opacity-35">·</span>
                <span>{pageHeading.folio}</span>
              </div>
              <h2 className="mt-1 font-editorial italic text-[22px] sm:text-[26px] leading-tight text-[#2b1c12] font-normal">
                {pageHeading.zh}
              </h2>
              <p className="mt-0.5 font-cinzel text-[9px] tracking-[0.2em] uppercase text-[#7a5b39]/75">
                {pageHeading.en}
              </p>
            </div>

            <button
              type="button"
              onClick={handleClose}
              aria-label="关闭手势引导"
              data-gesture-guide-close="true"
              className="p-1.5 rounded-full text-[#6a4f34]/75 hover:text-[#2a1b10] hover:bg-[#3a2414]/[0.06] transition-colors cursor-pointer shrink-0"
            >
              <X size={16} strokeWidth={1.6} />
            </button>
          </header>

          {/* =================================================================
              CONTENT BODY — PAGE 1 / PAGE 2 (CABIN) OR SINGLE PAGE (OUTDOOR)
             ================================================================= */}
          <div className="mt-4 sm:mt-5 min-h-[270px] sm:min-h-[292px]">
            {mode === 'outdoor' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    sketch: 'palm' as const,
                    code: '01 · OPEN PALM',
                    title: '张开五指 · 星光绽放',
                    desc: '在镜头前舒展五指触发 Bloom，唤醒飘浮于夜空的冬日拍立得回忆。',
                  },
                  {
                    sketch: 'fist' as const,
                    code: '02 · FIST',
                    title: '握紧拳头 · 聚拢星光',
                    desc: '合拢握拳即可收起绽放的星光，回到宁静温暖的圣诞雪夜庭院。',
                  },
                  {
                    sketch: 'point' as const,
                    code: '03 · POINT',
                    title: '食指划空 · 雪花星尘',
                    desc: '伸出食指轻划夜空，指尖将随手势洒下柔和细腻的暖金微光光尾。',
                  },
                  {
                    sketch: 'pinch' as const,
                    code: '04 · PINCH',
                    title: '拇指轻捏 · 拾取回忆',
                    desc: '在星光绽放状态下轻捏拇指与食指，即可拾起最近的拍立得放大细赏。',
                  },
                ].map((item) => (
                  <div
                    key={item.code}
                    className="flex items-start gap-3 p-3 sm:p-3.5 rounded-[2px] border"
                    style={{
                      background: 'rgba(255, 250, 239, 0.56)',
                      borderColor: 'rgba(148, 112, 62, 0.20)',
                    }}
                  >
                    <div
                      className="rounded-[2px] p-1 border shrink-0"
                      style={{
                        background: 'rgba(233, 216, 184, 0.45)',
                        borderColor: 'rgba(148, 112, 62, 0.18)',
                      }}
                    >
                      <GestureSketch kind={item.sketch} />
                    </div>
                    <div className="min-w-0">
                      <div className="font-cinzel text-[8.5px] tracking-[0.18em] text-[#966a2f]">
                        {item.code}
                      </div>
                      <div className="mt-0.5 text-[13px] font-medium tracking-[0.04em] text-[#2c1d12]">
                        {item.title}
                      </div>
                      <p className="mt-1 text-[11px] leading-[1.6] text-[#59422e]">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : page === 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 animate-editorial-panel">
                {[
                  {
                    sketch: 'point' as const,
                    code: '01 · POINT',
                    title: '食指轻移 · 瞄准物件',
                    desc: '如空气触控板般相对移动暖白光点，悬停即可轻柔瞄准房间内的互动摆件与按钮。',
                  },
                  {
                    sketch: 'pinch' as const,
                    code: '02 · PINCH',
                    title: '拇指轻捏 · 触发互动',
                    desc: '双指靠近时会自动定住光点防手抖，轻捏一下即可拆礼盒、启信笺、点灯或切歌。',
                  },
                  {
                    sketch: 'palm' as const,
                    code: '03 · OPEN PALM',
                    title: '张掌移镜 · 停顿切锚点',
                    desc: '张开五指轻推平滑转镜；调节好方向后停顿约 0.6 秒，镜头自动吸附至最近视角锚点。',
                  },
                  {
                    sketch: 'fist' as const,
                    code: '04 · FIST',
                    title: '握拳刹停 · 保持回全景',
                    desc: '握拳可立即刹停镜头并复位手位；浏览场景时保持握拳约 0.4 秒平滑返回房间全景。',
                  },
                ].map((item) => (
                  <div
                    key={item.code}
                    className="flex items-start gap-3 p-3 sm:p-3.5 rounded-[2px] border"
                    style={{
                      background: 'rgba(255, 250, 239, 0.56)',
                      borderColor: 'rgba(148, 112, 62, 0.20)',
                    }}
                  >
                    <div
                      className="rounded-[2px] p-1 border shrink-0"
                      style={{
                        background: 'rgba(233, 216, 184, 0.45)',
                        borderColor: 'rgba(148, 112, 62, 0.18)',
                      }}
                    >
                      <GestureSketch kind={item.sketch} />
                    </div>
                    <div className="min-w-0">
                      <div className="font-cinzel text-[8.5px] tracking-[0.18em] text-[#966a2f]">
                        {item.code}
                      </div>
                      <div className="mt-0.5 text-[13px] font-medium tracking-[0.04em] text-[#2c1d12]">
                        {item.title}
                      </div>
                      <p className="mt-1 text-[11px] leading-[1.6] text-[#59422e]">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5 animate-editorial-panel">
                {[
                  {
                    num: 'I',
                    title: '翻阅信件与礼盒卡片 · 握拳柔和收起',
                    body: '查看信件、礼物、相册或心愿卡时，握拳保持约 0.45 秒即可轻轻合上卡片；也可食指移至卡片内按钮或外部暗幕轻捏关闭。',
                  },
                  {
                    num: 'II',
                    title: '一楼小屋秘诀 · 树顶心愿星与三步密信',
                    body: '轻捏圣诞树顶星可写下圣诞心愿，轻捏书桌相框可翻阅相册；按顺序轻触「壁炉 → 圣诞树 → 小熊」会飘落一封密信，可直接捏合拆阅并比划 5 · 1 · 4 解锁阁楼。',
                  },
                  {
                    num: 'III',
                    title: '二楼秘密阁楼 · 音乐盒切歌与地毯暗门',
                    body: '轻触右侧复古唱片音乐盒可切换圣诞背景配乐；将光点悬停在床前波斯地毯片刻待暖金微光浮现，轻捏即可顺着地板暗门返回一楼。',
                  },
                ].map((tip) => (
                  <div
                    key={tip.num}
                    className="flex items-start gap-3.5 px-3.5 py-3 rounded-[2px] border"
                    style={{
                      background: 'rgba(255, 250, 239, 0.56)',
                      borderColor: 'rgba(148, 112, 62, 0.20)',
                    }}
                  >
                    <span
                      className="font-cinzel w-6 h-6 rounded-full border flex items-center justify-center text-[10px] shrink-0 mt-0.5"
                      style={{
                        borderColor: 'rgba(148, 112, 62, 0.42)',
                        color: '#8f6731',
                        background: 'rgba(233, 216, 184, 0.48)',
                      }}
                    >
                      {tip.num}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium tracking-[0.04em] text-[#2b1c12]">
                        {tip.title}
                      </div>
                      <p className="mt-1 text-[11px] leading-[1.68] text-[#59422e]">
                        {tip.body}
                      </p>
                    </div>
                  </div>
                ))}

                <div className="flex items-center gap-2 pt-1 text-[10.5px] text-[#7a5d40]/85">
                  <Sparkles size={12} className="text-[#a87932] shrink-0" />
                  <span>全程仅在浏览器本地运行手部关键点识别，绝不上传或保存摄像头画面。</span>
                </div>
              </div>
            )}
          </div>

          {/* Editorial Footer: Privacy/Preference + Page Dots + Turn/Confirm Controls */}
          <footer
            className="mt-5 pt-3.5 border-t flex flex-wrap items-center justify-between gap-3"
            style={{ borderColor: 'rgba(128, 96, 54, 0.22)' }}
          >
            {/* Opt-out checkbox + Folio indicator */}
            <div className="flex items-center gap-3.5">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#6d5339] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={dontAutoShow}
                  onChange={handleToggleDontAutoShow}
                  className="accent-[#7a242d] w-3.5 h-3.5 rounded-[2px] cursor-pointer"
                />
                <span>下次打开不再自动弹出</span>
              </label>

              {totalPages > 1 && (
                <div className="hidden sm:flex items-center gap-1.5" aria-label="页码">
                  {[0, 1].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleTurnPage(idx as 0 | 1)}
                      aria-label={`第 ${idx + 1} 页`}
                      className="h-1.5 rounded-full transition-all duration-250 cursor-pointer"
                      style={{
                        width: page === idx ? '18px' : '6px',
                        backgroundColor:
                          page === idx ? '#8f6731' : 'rgba(143, 103, 49, 0.28)',
                      }}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Page Navigation & Confirm CTA */}
            <div className="flex items-center gap-2 ml-auto">
              {totalPages > 1 && page === 0 ? (
                <>
                  <button
                    type="button"
                    onClick={handleClose}
                    className="px-3 py-1.5 text-[11.5px] tracking-[0.08em] text-[#6d5339] hover:text-[#2b1c12] transition-colors cursor-pointer"
                  >
                    跳过
                  </button>
                  <button
                    type="button"
                    data-gesture-guide-next="true"
                    onClick={() => handleTurnPage(1)}
                    className="inline-flex items-center gap-1 px-4 py-1.5 rounded-[2px] border text-[11.5px] tracking-[0.1em] transition-colors cursor-pointer"
                    style={{
                      background: '#2f1e14',
                      borderColor: '#2f1e14',
                      color: '#f8efdd',
                    }}
                  >
                    <span>下一页 · 进阶秘诀</span>
                    <ChevronRight size={13} strokeWidth={1.7} />
                  </button>
                </>
              ) : (
                <>
                  {totalPages > 1 && (
                    <button
                      type="button"
                      data-gesture-guide-prev="true"
                      onClick={() => handleTurnPage(0)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[2px] border text-[11.5px] tracking-[0.08em] text-[#553d29] hover:bg-[#3a2414]/[0.05] transition-colors cursor-pointer"
                      style={{ borderColor: 'rgba(128, 96, 54, 0.34)' }}
                    >
                      <ChevronLeft size={13} strokeWidth={1.7} />
                      <span>上一页</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-gesture-guide-done="true"
                    onClick={handleClose}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-[2px] border text-[11.5px] tracking-[0.12em] transition-colors cursor-pointer"
                    style={{
                      background: '#6e1e28',
                      borderColor: '#6e1e28',
                      color: '#fbf3e4',
                    }}
                  >
                    <span>开始手势体验</span>
                  </button>
                </>
              )}
            </div>
          </footer>
        </div>
      </article>
    </div>
  );
}
