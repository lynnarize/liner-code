import { EDGE_MARGIN_PIXELS } from "../constants.ts";
import type { Frame, Rgb } from "../drawing.ts";
import type { Primitives } from "./primitives.ts";
import { createProgram } from "./program.ts";
import type { Program } from "./program.ts";
import { bodyFragment } from "./shaders/body.frag.ts";
import { quadVertex } from "./shaders/quad.vert.ts";

/** Multiplier on the largest sampled radius to avoid clipping the body. */
const BODY_BOUNDS_SCALE = 1.125;

/** Helpers draw only the requested part of the current frame, in body space. */
interface Paint {
  body(color: Rgb): void;
  eyes(color: Rgb): void;
}

function createPainter(gl: WebGL2RenderingContext, primitives: Primitives) {
  let program: Program | undefined;
  const { place, path, drawPath } = primitives;

  function prepare(frame: Frame, pixel: number, bind?: () => void): Paint {
    const {
      transform,
      eyes,
      body: { radii },
    } = frame;
    const margin = (EDGE_MARGIN_PIXELS * pixel) / Math.min(transform.scaleX, transform.scaleY);

    function unbind() {
      if (bind) {
        gl.bindVertexArray(null);
      }
    }
    return {
      body(color) {
        bind?.();
        program ??= createProgram(gl, quadVertex, bodyFragment);
        const body = program;
        const reach = Math.max(...radii) * BODY_BOUNDS_SCALE + margin;
        place(body, transform, pixel);
        body.set("bounds", 0, 0, reach, reach);
        body.setArray("radii", radii, 4);
        body.set("ink", ...color);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        unbind();
      },
      eyes(color) {
        if (eyes.length) {
          bind?.();
          place(path, transform, pixel);
          for (const eye of eyes) {
            drawPath(eye.points, color, margin);
          }
          unbind();
        }
      },
    };
  }
  return { prepare, dispose: () => program?.dispose() };
}

export { createPainter };
export type { Paint };
