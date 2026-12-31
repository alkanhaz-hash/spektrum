export type CoverCropOffset = { x: number; y: number };
export type CoverCropRect = { originX: number; originY: number; width: number; height: number };

export function getCoverCropRect(input: {
  sourceWidth: number;
  sourceHeight: number;
  frameWidth: number;
  frameHeight: number;
  zoom: number;
  offset: CoverCropOffset;
}): CoverCropRect {
  const sourceWidth = Math.max(1, input.sourceWidth);
  const sourceHeight = Math.max(1, input.sourceHeight);
  const frameWidth = Math.max(1, input.frameWidth);
  const frameHeight = Math.max(1, input.frameHeight);
  const zoom = Math.max(1, input.zoom);
  const scale = Math.max(frameWidth / sourceWidth, frameHeight / sourceHeight) * zoom;
  const width = Math.max(1, Math.min(sourceWidth, Math.round(frameWidth / scale)));
  const height = Math.max(1, Math.min(sourceHeight, Math.round(frameHeight / scale)));
  const originX = Math.max(0, Math.min(
    sourceWidth - width,
    Math.round(sourceWidth / 2 - frameWidth / (2 * scale) - input.offset.x / scale),
  ));
  const originY = Math.max(0, Math.min(
    sourceHeight - height,
    Math.round(sourceHeight / 2 - frameHeight / (2 * scale) - input.offset.y / scale),
  ));

  return { originX, originY, width, height };
}
