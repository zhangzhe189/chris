import { useEffect } from 'react';
import type { ChangeEvent } from 'react';
import type { CabinInteractionState, ChristmasWish, GalleryPhoto } from '../../../types';
import type { GiftId, StockingId } from '../cabinInteractiveData';
import { GiftUnboxModal } from './GiftUnboxModal';
import { StockingCardModal } from './StockingCardModal';
import { ChristmasLetterModal } from './ChristmasLetterModal';
import { MemoryAlbumModal } from './MemoryAlbumModal';
import { ChristmasWishesModal } from './ChristmasWishesModal';

interface CabinInteractionLayerProps {
  interaction: CabinInteractionState;
  onChangeInteraction: (next: CabinInteractionState) => void;
  openedGiftIds: string[];
  onMarkGiftOpened: (id: GiftId) => void;
  photos: GalleryPhoto[];
  hasRemovedDefaults: boolean;
  onPhotoUpload: (e: ChangeEvent<HTMLInputElement>) => void;
  onRemovePhoto: (photo: GalleryPhoto) => void;
  onRestoreDefaultPhotos: () => void;
  wishes: ChristmasWish[];
  onAddWish: (text: string, tag: string, sealColor: ChristmasWish['sealColor']) => void;
  onUpdateWish: (id: string, text: string, tag: string) => void;
  onDeleteWish: (id: string) => void;
}

/**
 * Unified Vintage Noel Phase 2 Interaction Overlay Manager.
 * Mounts only the active immersive experience directly above the live 3D cabin,
 * locks background camera/object events while open, and cleanly restores prior view on close.
 */
export function CabinInteractionLayer({
  interaction,
  onChangeInteraction,
  openedGiftIds,
  onMarkGiftOpened,
  photos,
  hasRemovedDefaults,
  onPhotoUpload,
  onRemovePhoto,
  onRestoreDefaultPhotos,
  wishes,
  onAddWish,
  onUpdateWish,
  onDeleteWish,
}: CabinInteractionLayerProps) {
  useEffect(() => {
    if (!interaction || interaction.kind === 'album') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onChangeInteraction(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [interaction, onChangeInteraction]);

  if (!interaction) return null;

  const close = () => onChangeInteraction(null);

  if (interaction.kind === 'gift') {
    return (
      <GiftUnboxModal
        giftId={interaction.id}
        photos={photos}
        openedGiftIds={openedGiftIds}
        onMarkOpened={onMarkGiftOpened}
        onSwitchGift={(id: GiftId) => onChangeInteraction({ kind: 'gift', id })}
        onClose={close}
      />
    );
  }

  if (interaction.kind === 'stocking') {
    return (
      <StockingCardModal
        stockingId={interaction.id}
        onSwitchStocking={(id: StockingId) => onChangeInteraction({ kind: 'stocking', id })}
        onClose={close}
      />
    );
  }

  if (interaction.kind === 'letter') {
    return <ChristmasLetterModal onClose={close} />;
  }

  if (interaction.kind === 'album') {
    return (
      <MemoryAlbumModal
        photos={photos}
        initialPhotoId={interaction.initialPhotoId ?? null}
        hasRemovedDefaults={hasRemovedDefaults}
        onPhotoUpload={onPhotoUpload}
        onRemovePhoto={onRemovePhoto}
        onRestoreDefaultPhotos={onRestoreDefaultPhotos}
        onClose={close}
      />
    );
  }

  if (interaction.kind === 'wishes') {
    return (
      <ChristmasWishesModal
        wishes={wishes}
        onAddWish={onAddWish}
        onUpdateWish={onUpdateWish}
        onDeleteWish={onDeleteWish}
        onClose={close}
      />
    );
  }

  return null;
}
