// Draws the body with WebGL2: scene, soft light, tone curve.
import { ANGLES, IMPACTS, faceOn, lightTable } from './geometry.js';
import { BLUR, COMPOSE, EMBERS, SCENE, VERTEX } from './shaders.js';

export function createGl(canvas) {
  // Software rendering would take seconds per frame; those devices get the line drawing instead.
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return null;
  const deep = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
  const parallel = gl.getExtension('KHR_parallel_shader_compile');

  function build(source) {
    const program = gl.createProgram();
    for (const [type, text] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, source],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'p');
    gl.linkProgram(program);
    return { program, at: null };
  }
  const programs = [build(SCENE), build(BLUR), build(COMPOSE)];
  let ready = false;

  function finish() {
    for (const item of programs) {
      const { program } = item;
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        const logs = gl.getAttachedShaders(program).map((shader) => gl.getShaderInfoLog(shader));
        throw new Error([gl.getProgramInfoLog(program), ...logs].filter(Boolean).join('\n'));
      }
      item.at = {};
      const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < count; i++) {
        const { name } = gl.getActiveUniform(program, i);
        item.at[name.replace('[0]', '')] = gl.getUniformLocation(program, name);
      }
    }
    ready = true;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const texture = (filter) => {
    const own = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, own);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return own;
  };
  const light = texture(gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, IMPACTS, ANGLES, 0, gl.RED, gl.FLOAT, lightTable());
  const cells = texture(gl.NEAREST);
  const more = texture(gl.NEAREST);
  const buffers = [0, 1, 2].map(() => ({ texture: texture(gl.LINEAR), frame: gl.createFramebuffer(), w: 0, h: 0 }));

  const bind = (unit, own) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, own);
  };

  let width = 0;
  let height = 0;
  function resize(w, h) {
    if (w === width && h === height) return;
    width = canvas.width = w;
    height = canvas.height = h;
    const [inner, type] = deep ? [gl.RGBA16F, gl.HALF_FLOAT] : [gl.RGBA8, gl.UNSIGNED_BYTE];
    buffers.forEach((buffer, i) => {
      buffer.w = i ? Math.max(1, w >> 2) : w;
      buffer.h = i ? Math.max(1, h >> 2) : h;
      bind(0, buffer.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, inner, buffer.w, buffer.h, 0, gl.RGBA, type, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, buffer.texture, 0);
    });
  }

  const target = (buffer) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer ? buffer.frame : null);
    gl.viewport(0, 0, buffer ? buffer.w : width, buffer ? buffer.h : height);
  };
  const fill = () => gl.drawArrays(gl.TRIANGLES, 0, 3);

  let pending = null;
  return {
    kind: 'gl',
    canvas,
    /** False while the driver is still compiling, so the page never waits for it. */
    get ready() {
      if (ready) return true;
      if (parallel && programs.some(({ program }) => !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)))
        return false;
      finish();
      return true;
    },
    resize,
    /** Milliseconds the graphics chip needed for a frame, once it is known. */
    cost(now) {
      if (!pending) return null;
      const state = gl.clientWaitSync(pending.sync, 0, 0);
      if (state === gl.TIMEOUT_EXPIRED) return now - pending.since > 400 ? now - pending.since : null;
      gl.deleteSync(pending.sync);
      const spent = now - pending.since;
      pending = null;
      return spent;
    },
    draw(scene, k) {
      const { view, rows, cols, cell, extra, embers, time, day, background, reveal, show, seal, rays } = scene;
      let { program, at } = programs[0];
      bind(1, cells);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, rows, cols, 0, gl.RGBA, gl.FLOAT, cell);
      bind(3, more);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, rows, cols, 0, gl.RGBA, gl.FLOAT, extra);
      bind(0, light);
      gl.useProgram(program);
      gl.uniform1i(at.uLight_, 0);
      gl.uniform1i(at.uCell, 1);
      gl.uniform1i(at.uMore, 3);
      gl.uniform2f(at.uC, view.cx * k, view.cy * k);
      gl.uniform1f(at.uS, view.s * k);
      gl.uniform1f(at.uInc, view.inc);
      gl.uniform1f(at.uRoll, view.roll);
      gl.uniform1f(at.uRin, view.rin);
      gl.uniform1f(at.uRout, view.rout);
      gl.uniform1f(at.uRows, rows);
      gl.uniform1f(at.uCols, cols);
      gl.uniform1f(at.uT, time);
      gl.uniform1f(at.uDay, day);
      gl.uniform1f(at.uClose, view.close);
      gl.uniform1f(at.uSpin, view.spin);
      gl.uniform1f(at.uH, height);
      gl.uniform1f(at.uReveal, reveal);
      gl.uniform1f(at.uSeal, seal);
      gl.uniform1f(at.uRim, seal > 0.001 ? faceOn(view.rout) : 99);
      if (rays) gl.uniform4fv(at.uRays, rays);
      const count = Math.min(EMBERS, embers.length / 3);
      gl.uniform1i(at.uEmbers, count);
      if (count) gl.uniform3fv(at.uEmber, embers.slice(0, count * 3));
      target(buffers[0]);
      fill();

      ({ program, at } = programs[1]);
      gl.useProgram(program);
      gl.uniform1i(at.uTex, 0);
      for (const [from, to, threshold, x, y] of [
        [0, 1, day ? 2 : 1, 1, 1],
        [1, 2, 0, 1, 0],
        [2, 1, 0, 0, 1],
      ]) {
        bind(0, buffers[from].texture);
        gl.uniform1f(at.uThr, threshold);
        gl.uniform2f(at.uD, x, y);
        target(buffers[to]);
        fill();
      }

      ({ program, at } = programs[2]);
      gl.useProgram(program);
      gl.uniform1i(at.uTex, 0);
      gl.uniform1i(at.uBloom, 2);
      bind(0, buffers[0].texture);
      bind(2, buffers[1].texture);
      gl.uniform1f(at.uDay, day);
      gl.uniform1f(at.uShow, show);
      gl.uniform3fv(at.uBg, background);
      gl.uniform2f(at.uSize, width, height);
      target(null);
      fill();
      if (!pending) {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) pending = { sync, since: performance.now() };
        gl.flush();
      }
    },
    destroy() {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
