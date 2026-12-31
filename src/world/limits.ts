/** Haze is complete by this distance. The world must always extend past it. */
export const VIEW_DISTANCE = 185;
/** The opening shot circles the bird and looks back up the river, so haze must close there too. */
export const CHUNKS_BEHIND = 3;
/** Enough that the newest chunk starts beyond the haze even on the sharpest heading. */
export const CHUNKS_AHEAD = 5;
/** Distances over which trees dissolve from full to light models, and from light models to pictures. */
export const TREE_BANDS = [[30, 40], [74, 88]] as const;
