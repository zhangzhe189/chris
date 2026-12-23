import { useEffect } from 'react';
import type { AtticGiftId, AtticInteractionState } from '../atticInteractiveData';
import { AtticLetterModal } from './AtticLetterModal';
import { AtticGiftModal } from './AtticGiftModal';
import { AtticMemoryModal } from './AtticMemoryModal';

interface AtticInteractionLayerProps {
  interaction: AtticInteractionState;
  onChangeInteraction: (next: AtticInteractionState) => void;
  openedGiftIds: AtticGiftId[];
  onMarkGiftOpened: (id: AtticGiftId) => void;
}

/**
 * Hidden Christmas Attic — Unified Interaction Overlay Manager
 * Mounts only the active personal content view while locking the background 3D camera.
 */
export function AtticInteractionLayer({
  interaction,
  onChangeInteraction,
  openedGiftIds,
  onMarkGiftOpened,
}: AtticInteractionLayerProps) {
  useEffect(() => {
    if (!interaction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onChangeInteraction(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [interaction, onChangeInteraction]);

  if (!interaction) return null;

  const close = () => onChangeInteraction(null);

  if (interaction.kind === 'letter') {
    return <AtticLetterModal variant="desk" onClose={close} />;
  }

  if (interaction.kind === 'hidden-letter') {
    return <AtticLetterModal variant="hidden-pillow" onClose={close} />;
  }

  if (interaction.kind === 'gift') {
    return (
      <AtticGiftModal
        giftId={interaction.id}
        openedGiftIds={openedGiftIds}
        onMarkOpened={onMarkGiftOpened}
        onSwitchGift={(id) => onChangeInteraction({ kind: 'gift', id })}
        onClose={close}
      />
    );
  }

  if (interaction.kind === 'memory') {
    return <AtticMemoryModal initialFrameId={interaction.frameId} onClose={close} />;
  }

  return null;
}
