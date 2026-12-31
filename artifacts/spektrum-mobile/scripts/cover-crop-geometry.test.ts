import assert from "node:assert/strict";
import { test } from "node:test";
import { getCoverCropRect } from "../lib/cover-crop-geometry";

test("cover crop centers a landscape image inside the portrait frame", () => {
  const crop = getCoverCropRect({
    sourceWidth: 1800,
    sourceHeight: 1200,
    frameWidth: 300,
    frameHeight: 450,
    zoom: 1,
    offset: { x: 0, y: 0 },
  });

  assert.deepEqual(crop, { originX: 500, originY: 0, width: 800, height: 1200 });
});

test("cover crop respects pan and never exceeds source bounds", () => {
  const crop = getCoverCropRect({
    sourceWidth: 2400,
    sourceHeight: 1600,
    frameWidth: 300,
    frameHeight: 450,
    zoom: 2,
    offset: { x: 500, y: -100 },
  });

  assert.ok(crop.originX >= 0 && crop.originX + crop.width <= 2400);
  assert.ok(crop.originY >= 0 && crop.originY + crop.height <= 1600);
  assert.ok(Math.abs(crop.width / crop.height - 2 / 3) < 0.01);
});
