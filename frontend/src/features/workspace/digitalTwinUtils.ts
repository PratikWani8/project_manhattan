import { VenueLayoutElement } from '../../types';

export const ELEMENT_COLORS: Record<VenueLayoutElement['type'], string> = {
  stage: '#8AA4FF',
  seating: '#55C995',
  entrance: '#F5F5F5',
  exit: '#9299A4',
  emergency_exit: '#EF7777',
  food_counter: '#E6B85C',
  equipment: '#7C8594',
};

export const ELEMENT_COLORS_LIGHT: Record<VenueLayoutElement['type'], string> = {
  stage: '#C8785D',
  seating: '#2E7D5B',
  entrance: '#292824',
  exit: '#6D6860',
  emergency_exit: '#B84A44',
  food_counter: '#B57B1C',
  equipment: '#858078',
};

export function getElementColors(isDark: boolean): Record<VenueLayoutElement['type'], string> {
  return isDark ? ELEMENT_COLORS : ELEMENT_COLORS_LIGHT;
}

export const ELEMENT_DEFAULTS: Record<
  VenueLayoutElement['type'],
  { width: number; depth: number; capacity?: number }
> = {
  stage: { width: 6, depth: 3 },
  seating: { width: 8, depth: 5, capacity: 50 },
  entrance: { width: 3, depth: 1.5 },
  exit: { width: 3, depth: 1.5 },
  emergency_exit: { width: 3, depth: 1.5 },
  food_counter: { width: 4, depth: 2 },
  equipment: { width: 3, depth: 2 },
};

export function snapValue(value: number, step: number): number {
  if (step <= 0) return Math.round(value * 10) / 10;
  return Math.round(value / step) * step;
}

export function clampElementPosition(
  rawX: number,
  rawY: number,
  elWidth: number,
  elDepth: number,
  widthMeters: number,
  depthMeters: number,
  snapStep = 0.5
): { x: number; y: number } {
  const halfW = elWidth / 2;
  const halfD = elDepth / 2;

  const minX = Math.min(halfW, widthMeters / 2);
  const maxX = Math.max(widthMeters - halfW, widthMeters / 2);
  const minY = Math.min(halfD, depthMeters / 2);
  const maxY = Math.max(depthMeters - halfD, depthMeters / 2);

  const safeX = Number.isFinite(rawX) ? rawX : widthMeters / 2;
  const safeY = Number.isFinite(rawY) ? rawY : depthMeters / 2;
  const snappedX = snapValue(safeX, snapStep);
  const snappedY = snapValue(safeY, snapStep);

  return {
    x: Math.round(Math.min(maxX, Math.max(minX, snappedX)) * 100) / 100,
    y: Math.round(Math.min(maxY, Math.max(minY, snappedY)) * 100) / 100,
  };
}

export function svgClientToMeters(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  widthMeters: number,
  depthMeters: number
): { x: number; y: number } {
  if (
    rect.width <= 0 ||
    rect.height <= 0 ||
    !Number.isFinite(clientX) ||
    !Number.isFinite(clientY)
  ) {
    return { x: widthMeters / 2, y: depthMeters / 2 };
  }
  const relX = (clientX - rect.left) / rect.width;
  const relY = (clientY - rect.top) / rect.height;
  return {
    x: relX * widthMeters,
    y: relY * depthMeters,
  };
}

export interface VenueLayoutAnalysis {
  floorArea: number;
  totalSeatingCapacity: number;
  areaPerGuest: number;
  warnings: string[];
  overlappingIds: Set<string>;
}

export function analyzeVenueLayout(
  elements: VenueLayoutElement[],
  widthMeters: number,
  depthMeters: number,
  guestCount: number
): VenueLayoutAnalysis {
  const floorArea = widthMeters * depthMeters;
  const totalSeatingCapacity = elements
    .filter((e) => e.type === 'seating')
    .reduce((sum, e) => sum + (e.capacity || Math.floor(e.width * e.depth * 1.1)), 0);

  const emergencyExits = elements.filter((e) => e.type === 'emergency_exit').length;
  const entrances = elements.filter((e) => e.type === 'entrance').length;
  const areaPerGuest = guestCount > 0 ? Math.round((floorArea / guestCount) * 10) / 10 : floorArea;

  const warnings: string[] = [];
  const overlappingIds = new Set<string>();

  if (totalSeatingCapacity < guestCount) {
    warnings.push(
      `Estimated seating capacity (${totalSeatingCapacity}) is below target guest count (${guestCount}).`
    );
  }
  if (areaPerGuest < 1.2) {
    warnings.push(
      `High estimated crowd density (${areaPerGuest} m²/guest). Recommended planning minimum is >= 1.2 m²/guest.`
    );
  }
  if (emergencyExits < 1) {
    warnings.push('No emergency exit placed on floor plan.');
  }
  if (entrances < 1) {
    warnings.push('No entrance placed on floor plan.');
  }

  for (let i = 0; i < elements.length; i++) {
    for (let j = i + 1; j < elements.length; j++) {
      const a = elements[i];
      const b = elements[j];
      const overlapX = Math.abs(a.x - b.x) * 2 < a.width + b.width;
      const overlapY = Math.abs(a.y - b.y) * 2 < a.depth + b.depth;
      if (overlapX && overlapY) {
        overlappingIds.add(a.id);
        overlappingIds.add(b.id);
        warnings.push(`Potential pathway blockage: "${a.label}" overlaps "${b.label}".`);
      }
    }
  }

  return { floorArea, totalSeatingCapacity, areaPerGuest, warnings, overlappingIds };
}
