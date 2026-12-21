export const SwipeMinDistance = 60;
export const SwipeDominance = 1.5;
export const SwipeMaxDuration = 800;

export interface SwipeGesture {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    startTime: number;
    endTime: number;
    /** Highest number of simultaneous pointers during the gesture. */
    pointers: number;
}

/** Finger moved left = next song (1), right = previous (-1); null when it is not a swipe. */
export function classifySwipe(g: SwipeGesture): -1 | 1 | null {
    if (g.pointers !== 1) {
        return null;
    }
    const dx = g.endX - g.startX;
    const dy = g.endY - g.startY;
    if (Math.abs(dx) < SwipeMinDistance) {
        return null;
    }
    if (Math.abs(dx) <= SwipeDominance * Math.abs(dy)) {
        return null;
    }
    if (g.endTime - g.startTime > SwipeMaxDuration) {
        return null;
    }
    return dx < 0 ? 1 : -1;
}
