import { C2S, itemById } from '@bb/shared';
import { useGame } from '../../store/game';
import { useProfile } from '../../store/profile';
import { itemIcon } from './text';

/** Plays my equipped emote for everyone (lobby / after the match; the server checks phase + rate). */
export function EmoteButton() {
  const id = useProfile((s) => s.loadout.emote) ?? 'emote.wave';
  const item = itemById(id);
  return (
    <button className="btn ghost small emote-btn" onClick={() => void useGame.getState().request(C2S.emote, {}, true)} data-testid="emote-btn" title={item?.name}>
      {itemIcon(id, 'emote')} {item?.name ?? 'Emote'}
    </button>
  );
}
