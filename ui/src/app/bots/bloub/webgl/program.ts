/** Set uniforms by name. The number of values selects a float, vec2, vec3 or vec4. */
type SetUniform = (name: string, ...values: readonly number[]) => void;

interface Program {
  use(): void;
  set: SetUniform;
  setInt(name: string, value: number): void;
  setArray(name: string, values: readonly number[] | Float32Array, components: 2 | 4): void;
  dispose(): void;
}

function attachShader(
  gl: WebGL2RenderingContext,
  handle: WebGLProgram,
  type: number,
  source: string,
) {
  const shader = gl.createShader(type);

  if (!shader) {
    throw new Error("Unable to allocate a shader");
  }

  try {
    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? "Shader compilation failed");
    }

    gl.attachShader(handle, shader);
  } finally {
    // The program keeps an attached shader alive until it is deleted itself.
    gl.deleteShader(shader);
  }
}

function linkProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const handle = gl.createProgram();

  if (!handle) {
    throw new Error("Unable to allocate a shader program");
  }

  try {
    attachShader(gl, handle, gl.VERTEX_SHADER, vertex);
    attachShader(gl, handle, gl.FRAGMENT_SHADER, fragment);
    gl.linkProgram(handle);

    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(handle) ?? "Shader linking failed");
    }
  } catch (error) {
    gl.deleteProgram(handle);
    throw error;
  }

  return handle;
}

function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const handle = linkProgram(gl, vertex, fragment);
  const locations = new Map<string, WebGLUniformLocation | null>();

  function locate(name: string): WebGLUniformLocation | null {
    let location = locations.get(name);

    if (location === undefined) {
      location = gl.getUniformLocation(handle, name);
      locations.set(name, location);
    }

    return location;
  }

  function set(name: string, ...values: readonly number[]) {
    const location = locate(name);
    const [x = 0, y = 0, z = 0, w = 0] = values;

    switch (values.length) {
      case 1:
        gl.uniform1f(location, x);
        break;
      case 2:
        gl.uniform2f(location, x, y);
        break;
      case 3:
        gl.uniform3f(location, x, y, z);
        break;
      default:
        gl.uniform4f(location, x, y, z, w);
    }
  }

  function setArray(name: string, values: readonly number[] | Float32Array, components: 2 | 4) {
    const location = locate(`${name}[0]`);
    if (components === 2) {
      gl.uniform2fv(location, values);
    } else {
      gl.uniform4fv(location, values);
    }
  }

  return {
    use: () => gl.useProgram(handle),
    set,
    setInt: (name, value) => gl.uniform1i(locate(name), value),
    setArray,
    dispose: () => gl.deleteProgram(handle),
  };
}

export { createProgram };
export type { Program };
