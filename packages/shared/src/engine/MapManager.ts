import { layoutHoles, MAP_IDS, WORLDS } from '../maps';
import { computeSpawns, gridSizeForPlayers, type BoardInfo, type Rng } from '../rules';
import type { Cell, GridSizeChoice, MapChoice, MapId } from '../types';

export interface Board extends BoardInfo {
  holes: Set<string>;
  mapId: MapId;
}

export class MapManager {
  constructor(private readonly rng: Rng) {}

  resolveMap(choice: MapChoice): MapId {
    return choice === 'random' ? MAP_IDS[this.rng(MAP_IDS.length)] : choice;
  }

  resolveSize(choice: GridSizeChoice, players: number): number {
    return choice === 'auto' ? gridSizeForPlayers(players) : choice;
  }

  createBoard(mapId: MapId, size: number): Board {
    return { mapId, size, holes: layoutHoles(WORLDS[mapId].layout, size) };
  }

  spawns(board: Board, count: number): Cell[] {
    return computeSpawns(board, count, this.rng);
  }
}
