/** A view's zoom: the level (1 shows everything), the deepest level, and whether it applies now. */
export interface ZoomState {
  level: number;
  max: number;
  enabled: boolean;
}
