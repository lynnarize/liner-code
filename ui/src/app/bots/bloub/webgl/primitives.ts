import { MAX_PATH_POINTS } from "../constants.ts";
import type { Rgb, Transform } from "../drawing.ts";
import type { Point } from "../geometry/silhouette.ts";
import { createProgram } from "./program.ts";
import type { Program } from "./program.ts";
import { pathFragment } from "./shaders/path.frag.ts";
import { quadVertex } from "./shaders/quad.vert.ts";

type Primitives = ReturnType<typeof createPrimitives>;

function createPrimitives(gl: WebGL2RenderingContext) {
  const vertexArray = gl.createVertexArray();
  if (!vertexArray) {
    throw new Error("Unable to allocate a vertex array");
  }
  const coordinates = new Float32Array(MAX_PATH_POINTS * 2);
  /** Side in device pixels of the square being drawn, which may be one cell of a larger target. */
  let side = 1;
  let path: Program;

  try {
    path = createProgram(gl, quadVertex, pathFragment);
  } catch (error) {
    gl.deleteVertexArray(vertexArray);
    throw error;
  }

  function dispose() {
    gl.useProgram(null);
    gl.deleteVertexArray(vertexArray);
    path.dispose();
  }

  function bind() {
    gl.bindVertexArray(vertexArray);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  function fit(pixels: number) {
    side = pixels;
  }

  function place(program: Program, { scaleX, scaleY, x, y, roll }: Transform, pixel: number) {
    const cos = Math.cos(roll);
    const sin = Math.sin(roll);
    program.use();
    program.set("model", cos * scaleX, sin * scaleX, -sin * scaleY, cos * scaleY);
    program.set("view", x, y, 2 / (pixel * side), -2 / (pixel * side));
  }

  function uploadPath(program: Program, points: readonly Point[], margin: number) {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (let i = 0; i < points.length; i++) {
      const { x, y } = points[i]!;
      coordinates[i * 2] = x;
      coordinates[i * 2 + 1] = y;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }

    // Limit the distance calculation to the bounding box of this eye.
    program.use();
    program.set(
      "bounds",
      (left + right) / 2,
      (top + bottom) / 2,
      (right - left) / 2 + margin,
      (bottom - top) / 2 + margin,
    );
    // Each point maps to one vec2 in path.frag.ts.
    const valid =
      points.length === MAX_PATH_POINTS ? coordinates : coordinates.subarray(0, points.length * 2);
    program.setArray("points", valid, 2);
    program.set("count", points.length);
  }

  function drawPath(points: readonly Point[], color: Rgb, margin: number) {
    uploadPath(path, points, margin);
    path.set("tint", ...color);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  return { bind, dispose, fit, place, drawPath, uploadPath, path };
}

export { createPrimitives };
export type { Primitives };
