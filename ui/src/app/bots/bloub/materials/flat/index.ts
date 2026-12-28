import { createPainter } from "../../webgl/paint.ts";
import type { Primitives } from "../../webgl/primitives.ts";
import type { Surface } from "../../webgl/surface.ts";

function createFlat(gl: WebGL2RenderingContext, primitives: Primitives): Surface {
  const painter = createPainter(gl, primitives);
  return {
    drawBody(frame, colors, pixel) {
      const paint = painter.prepare(frame, pixel);
      paint.body(colors.body);
      paint.eyes(colors.eyes);
    },
    dispose: painter.dispose,
  };
}

export { createFlat };
