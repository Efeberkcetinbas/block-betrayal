import { randomBytes, randomInt } from 'node:crypto';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@bb/shared';

export const newToken = () => randomBytes(24).toString('hex');
export const newPlayerId = () => `p_${randomBytes(8).toString('hex')}`;
export const newRoomCode = () =>
  Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]).join('');
export const secureRng = (max: number) => (max <= 1 ? 0 : randomInt(max));
