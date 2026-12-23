import { useEffect, useState } from 'react';
import { Check, Edit3, Sparkles, Star, Trash2, X } from 'lucide-react';
import type { ChristmasWish } from '../../../types';
import { WISH_TAGS } from '../../../utils/wishStorage';
import { playCozyInteractionSfx } from '../../../utils/cozyInteractionAudio';

interface ChristmasWishesModalProps {
  wishes: ChristmasWish[];
  onAddWish: (text: string, tag: string, sealColor: ChristmasWish['sealColor']) => void;
  onUpdateWish: (id: string, text: string, tag: string) => void;
  onDeleteWish: (id: string) => void;
  onClose: () => void;
}

const SEAL_PALETTE: Record<
  ChristmasWish['sealColor'],
  { label: string; bg: string; ring: string; ink: string }
> = {
  burgundy: {
    label: '复古酒红',
    bg: 'radial-gradient(circle at 35% 32%, #9a2f3d 0%, #681a26 68%, #471019 100%)',
    ring: 'rgba(232, 198, 134, 0.42)',
    ink: '#f6e4c4',
  },
  gold: {
    label: '香槟烫金',
    bg: 'radial-gradient(circle at 35% 32%, #e0be7c 0%, #a88243 68%, #735526 100%)',
    ring: 'rgba(255, 244, 218, 0.48)',
    ink: '#fff7e6',
  },
  pine: {
    label: '冷杉墨绿',
    bg: 'radial-gradient(circle at 35% 32%, #3a644e 0%, #214030 68%, #14291e 100%)',
    ring: 'rgba(216, 183, 123, 0.42)',
    ink: '#f2e2bf',
  },
};

function formatWishDate(ts: number): string {
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}.${m}.${day} · ${hh}:${mm}`;
}

/**
 * Vintage Noel Christmas Wishes Keepsake Studio:
 * - Compose a personal wish -> seals & creates a tactile cream wish card persisted in localStorage.
 * - Revisit, edit, or delete saved wishes anytime across page reloads.
 */
export function ChristmasWishesModal({
  wishes,
  onAddWish,
  onUpdateWish,
  onDeleteWish,
  onClose,
}: ChristmasWishesModalProps) {
  const [draft, setDraft] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>(WISH_TAGS[0]);
  const [sealColor, setSealColor] = useState<ChristmasWish['sealColor']>('burgundy');
  const [justSealed, setJustSealed] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editTag, setEditTag] = useState<string>(WISH_TAGS[0]);

  useEffect(() => {
    playCozyInteractionSfx('wish-open');
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    onAddWish(cleaned, selectedTag, sealColor);
    playCozyInteractionSfx('wish-seal');
    setDraft('');
    setJustSealed(true);
    window.setTimeout(() => setJustSealed(false), 1800);
  };

  const beginEdit = (wish: ChristmasWish) => {
    setEditingId(wish.id);
    setEditDraft(wish.text);
    setEditTag(wish.tag);
  };

  const commitEdit = () => {
    if (!editingId) return;
    const cleaned = editDraft.trim();
    if (!cleaned) return;
    onUpdateWish(editingId, cleaned, editTag);
    setEditingId(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="圣诞心愿笺"
      data-interaction-modal="wishes"
      className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-6 animate-vintage-backdrop"
      style={{
        background:
          'radial-gradient(ellipse at 50% 45%, rgba(25, 16, 11, 0.56) 0%, rgba(10, 7, 5, 0.80) 100%)',
        backdropFilter: 'blur(6px)',
      }}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[780px] max-h-[88dvh] flex flex-col rounded-[4px] border shadow-[0_34px_94px_rgba(0,0,0,0.72)] overflow-hidden animate-vintage-card"
        style={{
          background: 'linear-gradient(160deg, #211510 0%, #150e0a 100%)',
          borderColor: 'rgba(216, 183, 123, 0.40)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 sm:px-7 py-4 border-b shrink-0"
          style={{ borderColor: 'rgba(216, 183, 123, 0.18)' }}
        >
          <div>
            <div className="flex items-center gap-2 font-cinzel text-[9.5px] tracking-[0.26em] uppercase text-[#D8B77B]">
              <Star size={11} strokeWidth={1.6} />
              <span>Christmas Wishes · {String(wishes.length).padStart(2, '0')} Sealed</span>
            </div>
            <h2 className="font-editorial italic text-[24px] sm:text-[26px] leading-tight text-[#F4EBDC] mt-0.5">
              Make a Wish
              <span className="not-italic text-[13px] ml-2 text-[#F4EBDC]/60 tracking-[0.12em]">
                圣诞心愿笺
              </span>
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 -mr-1 text-[#F4EBDC]/60 hover:text-[#F4EBDC] transition-colors cursor-pointer"
            aria-label="关闭心愿笺"
          >
            <X size={17} strokeWidth={1.5} />
          </button>
        </div>

        {/* Body: Left Compose Card + Right Saved Wishes Archive */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-5 sm:p-7 grid grid-cols-1 md:grid-cols-[310px_1fr] gap-6">
          {/* Compose Form */}
          <form
            onSubmit={handleSubmit}
            className="vintage-paper-surface rounded-[3px] p-5 border text-[#2b1a11] flex flex-col justify-between gap-4 shadow-inner"
            style={{ borderColor: 'rgba(185, 151, 91, 0.5)' }}
          >
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="font-cinzel text-[9px] tracking-[0.24em] uppercase text-[#7b2532]">
                  New Wish Card
                </span>
                <span className="text-[10px] text-[#8a6d50] tabular-nums">{draft.length}/160</span>
              </div>

              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value.slice(0, 160))}
                rows={4}
                placeholder="写下一个留给冬夜与明年的心愿……"
                aria-label="输入你的圣诞愿望"
                className="w-full resize-none rounded-[2px] border bg-[#fbf7ee]/85 px-3 py-2.5 text-[13.5px] leading-relaxed text-[#2c1a11] placeholder:text-[#9c8267] focus:outline-none focus:border-[#9e7840] select-text"
                style={{
                  borderColor: 'rgba(138, 108, 76, 0.30)',
                  userSelect: 'text',
                  WebkitUserSelect: 'text',
                }}
              />

              {/* Tag Picker */}
              <div className="space-y-1.5">
                <div className="text-[10.5px] tracking-[0.14em] text-[#7c6148]">心愿签注</div>
                <div className="flex flex-wrap gap-1.5">
                  {WISH_TAGS.map((tag) => {
                    const active = selectedTag === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setSelectedTag(tag)}
                        className="px-2.5 py-1 rounded-[2px] border text-[10.5px] tracking-wider transition-all cursor-pointer"
                        style={{
                          borderColor: active ? '#6e1e2b' : 'rgba(138, 108, 76, 0.28)',
                          backgroundColor: active ? '#6e1e2b' : 'rgba(255,255,255,0.45)',
                          color: active ? '#f6efe2' : '#573c2b',
                        }}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Wax Seal Color Picker */}
              <div className="space-y-1.5">
                <div className="text-[10.5px] tracking-[0.14em] text-[#7c6148]">封缄火漆色</div>
                <div className="flex items-center gap-2.5">
                  {(['burgundy', 'gold', 'pine'] as const).map((colorKey) => {
                    const active = sealColor === colorKey;
                    return (
                      <button
                        key={colorKey}
                        type="button"
                        onClick={() => setSealColor(colorKey)}
                        className="flex items-center gap-1.5 px-2 py-1 rounded-[2px] border text-[10px] transition-all cursor-pointer"
                        style={{
                          borderColor: active ? '#8b6332' : 'rgba(138, 108, 76, 0.22)',
                          backgroundColor: active ? 'rgba(185, 151, 91, 0.18)' : 'transparent',
                          color: '#4b3123',
                        }}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full border shrink-0"
                          style={{
                            background: SEAL_PALETTE[colorKey].bg,
                            borderColor: SEAL_PALETTE[colorKey].ring,
                          }}
                        />
                        <span>{SEAL_PALETTE[colorKey].label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="submit"
                disabled={!draft.trim()}
                className="w-full py-2.5 px-4 rounded-[2px] border text-[12px] tracking-[0.2em] flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                style={{
                  backgroundColor: '#6e1e2b',
                  borderColor: 'rgba(216, 183, 123, 0.55)',
                  color: '#f6efe2',
                }}
              >
                <Sparkles size={13} strokeWidth={1.6} />
                <span>封存这张心愿卡</span>
              </button>

              {justSealed && (
                <p className="text-center text-[11px] text-[#6e1e2b] tracking-wider animate-editorial-panel">
                  ✦ 心愿已落印保存于小屋
                </p>
              )}
            </div>
          </form>

          {/* Saved Wishes Archive */}
          <div className="flex flex-col min-h-[240px]">
            <div className="flex items-baseline justify-between mb-3">
              <span className="font-cinzel text-[9.5px] tracking-[0.24em] uppercase text-[#D8B77B]">
                Saved Keepsakes
              </span>
              <span className="text-[10.5px] text-[#F4EBDC]/45">自动保存在本地浏览器</span>
            </div>

            {wishes.length === 0 ? (
              <div
                className="flex-1 rounded-[3px] border border-dashed flex flex-col items-center justify-center text-center p-8 text-[#F4EBDC]/50"
                style={{ borderColor: 'rgba(216, 183, 123, 0.22)' }}
              >
                <Star size={20} strokeWidth={1.3} className="mb-2.5 text-[#D8B77B]/65" />
                <p className="text-[13px] tracking-wider">还没有收藏的心愿</p>
                <p className="text-[11px] mt-1 text-[#F4EBDC]/40">
                  在左侧写下你的愿望，它将化作一张火漆心愿卡留在这里
                </p>
              </div>
            ) : (
              <div className="space-y-3.5">
                {wishes.map((wish) => {
                  const seal = SEAL_PALETTE[wish.sealColor] ?? SEAL_PALETTE.burgundy;
                  const isEditing = editingId === wish.id;
                  return (
                    <div
                      key={wish.id}
                      data-wish-card-id={wish.id}
                      className="vintage-paper-surface relative rounded-[3px] p-4 sm:p-5 border text-[#2b1a11] shadow-[0_12px_30px_rgba(0,0,0,0.42)] animate-editorial-panel"
                      style={{ borderColor: 'rgba(185, 151, 91, 0.45)' }}
                    >
                      <div className="flex items-start gap-3.5">
                        {/* Miniature Wax Seal Badge */}
                        <div
                          className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5 border shadow-sm"
                          style={{
                            background: seal.bg,
                            borderColor: seal.ring,
                            color: seal.ink,
                          }}
                          aria-hidden="true"
                        >
                          <Star size={11} strokeWidth={1.7} />
                        </div>

                        <div className="flex-1 min-w-0">
                          {isEditing ? (
                            <div className="space-y-2.5">
                              <textarea
                                value={editDraft}
                                onChange={(e) => setEditDraft(e.target.value.slice(0, 160))}
                                rows={3}
                                aria-label="编辑心愿内容"
                                className="w-full resize-none rounded-[2px] border bg-white/85 px-2.5 py-2 text-[13px] leading-relaxed text-[#2b1a11] focus:outline-none focus:border-[#9e7840] select-text"
                                style={{
                                  borderColor: 'rgba(138, 108, 76, 0.35)',
                                  userSelect: 'text',
                                  WebkitUserSelect: 'text',
                                }}
                              />
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap gap-1">
                                  {WISH_TAGS.map((tag) => (
                                    <button
                                      key={tag}
                                      type="button"
                                      onClick={() => setEditTag(tag)}
                                      className="px-2 py-0.5 rounded-[2px] border text-[10px] cursor-pointer"
                                      style={{
                                        borderColor:
                                          editTag === tag ? '#6e1e2b' : 'rgba(138, 108, 76, 0.25)',
                                        backgroundColor:
                                          editTag === tag ? '#6e1e2b' : 'transparent',
                                        color: editTag === tag ? '#f6efe2' : '#5e4030',
                                      }}
                                    >
                                      {tag}
                                    </button>
                                  ))}
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={commitEdit}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] bg-[#6e1e2b] text-[#f6efe2] text-[10.5px] cursor-pointer"
                                  >
                                    <Check size={11} />
                                    <span>保存</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingId(null)}
                                    className="px-2 py-1 text-[10.5px] text-[#7a5d44] hover:text-[#2b1a11] cursor-pointer"
                                  >
                                    取消
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="inline-block px-2 py-0.5 rounded-[2px] text-[9.5px] tracking-[0.14em] border"
                                  style={{
                                    borderColor: 'rgba(110, 30, 43, 0.25)',
                                    backgroundColor: 'rgba(110, 30, 43, 0.08)',
                                    color: '#6e1e2b',
                                  }}
                                >
                                  {wish.tag}
                                </span>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => beginEdit(wish)}
                                    className="p-1 text-[#7c6148] hover:text-[#2c1a11] transition-colors cursor-pointer"
                                    aria-label="修改愿望"
                                    title="修改愿望"
                                  >
                                    <Edit3 size={12.5} strokeWidth={1.6} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteWish(wish.id)}
                                    className="p-1 text-[#8f4953] hover:text-[#6e1e2b] transition-colors cursor-pointer"
                                    aria-label="删除愿望"
                                    title="删除愿望"
                                  >
                                    <Trash2 size={12.5} strokeWidth={1.6} />
                                  </button>
                                </div>
                              </div>

                              <p className="mt-2.5 text-[14px] leading-[1.85] text-[#2f1d13] break-words">
                                {wish.text}
                              </p>

                              <div className="mt-2.5 font-cinzel text-[8.5px] tracking-[0.16em] text-[#8f7153]">
                                {formatWishDate(wish.updatedAt)}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
