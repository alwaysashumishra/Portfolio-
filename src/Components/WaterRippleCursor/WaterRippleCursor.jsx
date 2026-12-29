import { useEffect, useRef } from "react";
import { Renderer, Program, Mesh, Triangle, RenderTarget, Vec2 } from "ogl";
import "./WaterRippleCursor.css";

const baseVertexShader = `
attribute vec2 uv;
attribute vec2 position;
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

// 2D wave-equation simulation shader (height in R, velocity in G)
const simFragmentShader = `
precision highp float;

uniform sampler2D uTexture;
uniform vec2 uTexelSize;
uniform vec2 uMouse;
uniform vec2 uPrevMouse;
uniform float uMoveStrength;
uniform float uSplashStrength;
uniform vec2 uSplashPos;
uniform vec2 uAspect;

varying vec2 vUv;

float distToSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = (p - a) * uAspect;
  vec2 ba = (b - a) * uAspect;
  float denom = dot(ba, ba);
  float h = denom > 1e-7 ? clamp(dot(pa, ba) / denom, 0.0, 1.0) : 0.0;
  return length(pa - ba * h);
}

void main() {
  vec4 state = texture2D(uTexture, vUv);
  float h = state.r;
  float v = state.g;

  float hL = texture2D(uTexture, vUv - vec2(uTexelSize.x, 0.0)).r;
  float hR = texture2D(uTexture, vUv + vec2(uTexelSize.x, 0.0)).r;
  float hU = texture2D(uTexture, vUv + vec2(0.0, uTexelSize.y)).r;
  float hD = texture2D(uTexture, vUv - vec2(0.0, uTexelSize.y)).r;

  float avg = 0.25 * (hL + hR + hU + hD);
  v += (avg - h) * 1.18;
  v *= 0.985;
  h += v;
  h *= 0.996;

  // Continuous wake impulse along cursor movement segment
  if (uMoveStrength > 0.001) {
    float d = distToSegment(vUv, uPrevMouse, uMouse);
    float radius = 0.017;
    float impulse = exp(-(d * d) / (radius * radius)) * uMoveStrength;
    h -= impulse * 0.55;
    v -= impulse * 0.35;
  }

  // Concentric drop splash (clicks + fish entry/exit splashes)
  if (uSplashStrength > 0.001) {
    float d = length((vUv - uSplashPos) * uAspect);
    float radius = 0.028;
    float impulse = exp(-(d * d) / (radius * radius)) * uSplashStrength;
    h -= impulse * 0.78;
    v -= impulse * 0.48;
  }

  // Softly absorb waves near viewport boundaries to prevent harsh reflections
  float edgeX = smoothstep(0.0, 0.03, vUv.x) * smoothstep(1.0, 0.97, vUv.x);
  float edgeY = smoothstep(0.0, 0.03, vUv.y) * smoothstep(1.0, 0.97, vUv.y);
  float edgeMask = edgeX * edgeY;
  h *= mix(0.82, 1.0, edgeMask);
  v *= mix(0.82, 1.0, edgeMask);

  h = clamp(h, -2.2, 2.2);
  v = clamp(v, -1.6, 1.6);

  gl_FragColor = vec4(h, v, 0.0, 1.0);
}
`;

// Display shader converting surface gradients into crisp liquid speculars & troughs
const displayFragmentShader = `
precision highp float;

uniform sampler2D uTexture;
uniform vec2 uTexelSize;
uniform float uIsDark;

varying vec2 vUv;

void main() {
  float hC = texture2D(uTexture, vUv).r;
  float hL = texture2D(uTexture, vUv - vec2(uTexelSize.x, 0.0)).r;
  float hR = texture2D(uTexture, vUv + vec2(uTexelSize.x, 0.0)).r;
  float hU = texture2D(uTexture, vUv + vec2(0.0, uTexelSize.y)).r;
  float hD = texture2D(uTexture, vUv - vec2(0.0, uTexelSize.y)).r;

  vec2 grad = vec2(hL - hR, hD - hU) * 26.0;
  vec3 normal = normalize(vec3(grad, 1.0));
  float slope = clamp(length(grad), 0.0, 1.4);

  if (slope < 0.012 && abs(hC) < 0.008) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec3 lightDir = normalize(vec3(-0.5, 0.7, 0.75));
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  vec3 halfVec = normalize(lightDir + viewDir);

  float diff = dot(normal, lightDir);
  float specSharp = pow(max(dot(normal, halfVec), 0.0), 28.0);
  float specBroad = pow(max(dot(normal, halfVec), 0.0), 7.0);
  float waveBand = smoothstep(0.015, 0.38, slope);

  if (uIsDark > 0.5) {
    vec3 aquaSheen = vec3(0.55, 0.86, 1.0);
    vec3 crimsonGlint = vec3(1.0, 0.30, 0.34);
    vec3 col = mix(aquaSheen, crimsonGlint, 0.22 * smoothstep(0.35, 1.0, slope));
    col = mix(col, vec3(1.0), clamp(specBroad * 0.55 + specSharp * 0.95, 0.0, 1.0));

    float alpha = clamp(waveBand * 0.30 + specBroad * 0.28 + specSharp * 0.55, 0.0, 0.72);
    gl_FragColor = vec4(col, alpha);
  } else {
    // Light theme: fresh light blue sea-water ripples
    float trough = clamp(0.55 - diff * 0.9, 0.0, 1.0);
    vec3 deepLightBlue = vec3(0.22, 0.65, 0.94);
    vec3 lightSeaBlue = vec3(0.45, 0.80, 0.98);
    vec3 crestHighlight = vec3(0.76, 0.93, 1.0);
    vec3 waterCol = mix(lightSeaBlue, deepLightBlue, trough * 0.68);
    vec3 col = mix(waterCol, crestHighlight, clamp(specSharp * 0.85 + specBroad * 0.25, 0.0, 0.85));

    float alpha = clamp(waveBand * (0.28 + trough * 0.18) + specSharp * 0.30, 0.0, 0.50);
    gl_FragColor = vec4(col, alpha);
  }
}
`;

// Draw a stylized koi fish with animated fins & waterline surface clipping
function drawKoiFish(ctx, fish, isDark) {
  const angle = Math.atan2(fish.vy, fish.vx);
  const tailWag = Math.sin(fish.age * 16 + fish.phase) * 7.5;
  const finWag = Math.sin(fish.age * 12 + fish.phase) * 3.5;
  const s = fish.scale;

  // Soft surface shadow at waterline while fish is airborne
  const heightAbove = Math.max(0, fish.waterY - fish.y);
  if (heightAbove > 0 && heightAbove < 170) {
    const shadowFade = 1 - heightAbove / 170;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(
      fish.x,
      fish.waterY + 2,
      18 * s * (0.55 + 0.45 * shadowFade),
      5 * s * (0.55 + 0.45 * shadowFade),
      0,
      0,
      Math.PI * 2
    );
    ctx.fillStyle = isDark
      ? `rgba(140, 215, 255, ${(0.18 * shadowFade).toFixed(3)})`
      : `rgba(90, 178, 240, ${(0.22 * shadowFade).toFixed(3)})`;
    ctx.fill();
    ctx.restore();
  }

  // Clip strictly above the waterline so fish emerges from & dives back under the surface
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, window.innerWidth, fish.waterY);
  ctx.clip();

  ctx.translate(fish.x, fish.y);
  ctx.rotate(angle);
  if (fish.vx < 0) {
    ctx.scale(1, -1);
  }
  ctx.scale(s, s);

  // Flowing caudal (tail) fin
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-18, 0);
  ctx.quadraticCurveTo(-29, -11 + tailWag * 0.7, -38, -14 + tailWag);
  ctx.quadraticCurveTo(-30, tailWag * 0.4, -33, tailWag * 0.25);
  ctx.quadraticCurveTo(-29, 11 + tailWag * 0.7, -37, 13 + tailWag);
  ctx.quadraticCurveTo(-28, 7 + tailWag * 0.5, -18, 0);
  ctx.closePath();
  const tailGrad = ctx.createLinearGradient(-18, 0, -38, tailWag);
  tailGrad.addColorStop(0, "rgba(235, 52, 52, 0.92)");
  tailGrad.addColorStop(1, "rgba(255, 225, 215, 0.55)");
  ctx.fillStyle = tailGrad;
  ctx.fill();
  ctx.restore();

  // Pectoral fins (translucent delicate sweep)
  ctx.save();
  ctx.fillStyle = isDark ? "rgba(255, 255, 255, 0.55)" : "rgba(240, 246, 252, 0.8)";
  ctx.strokeStyle = "rgba(226, 42, 42, 0.35)";
  ctx.lineWidth = 0.8;

  ctx.beginPath();
  ctx.moveTo(4, -5);
  ctx.quadraticCurveTo(-2, -16 - finWag * 0.4, -10, -14 - finWag * 0.2);
  ctx.quadraticCurveTo(-5, -8, 1, -4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(4, 5);
  ctx.quadraticCurveTo(-1, 15 + finWag * 0.4, -9, 13 + finWag * 0.2);
  ctx.quadraticCurveTo(-4, 7, 1, 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Main koi body silhouette
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.bezierCurveTo(18, -9.5, 4, -10.5, -19, -2.2);
  ctx.lineTo(-19, 2.2);
  ctx.bezierCurveTo(4, 10.5, 18, 9.5, 22, 0);
  ctx.closePath();

  const bodyGrad = ctx.createLinearGradient(0, -10, 0, 10);
  bodyGrad.addColorStop(0, "#ffffff");
  bodyGrad.addColorStop(0.55, "#faf7f2");
  bodyGrad.addColorStop(1, "#e5ecf2");
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  ctx.lineWidth = 0.9;
  ctx.strokeStyle = isDark ? "rgba(255, 255, 255, 0.45)" : "rgba(20, 45, 70, 0.25)";
  ctx.stroke();

  // Clipped koi crimson & amber pattern patches inside body
  ctx.save();
  ctx.clip();

  // Crimson head/shoulder patch
  ctx.beginPath();
  ctx.ellipse(9, -2, 8.5, 6.2, -0.25, 0, Math.PI * 2);
  ctx.fillStyle = "#e22a2a";
  ctx.fill();

  // Warm amber-orange dorsal spot
  ctx.beginPath();
  ctx.ellipse(-5, -2.5, 7.2, 5.0, 0.2, 0, Math.PI * 2);
  ctx.fillStyle = "#ff6a2b";
  ctx.fill();

  // Secondary crimson tail-root spot
  ctx.beginPath();
  ctx.ellipse(-13, 1.5, 4.5, 3.2, 0.1, 0, Math.PI * 2);
  ctx.fillStyle = "#d92020";
  ctx.fill();

  // Glossy wet specular sheen along the spine
  ctx.beginPath();
  ctx.ellipse(3, -4.8, 13, 2.1, -0.05, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
  ctx.fill();
  ctx.restore();

  // Subtle dorsal fin ridge
  ctx.beginPath();
  ctx.moveTo(4, -7.8);
  ctx.quadraticCurveTo(-4, -12.5, -12, -5.2);
  ctx.quadraticCurveTo(-5, -6.5, 4, -7.8);
  ctx.fillStyle = "rgba(255, 255, 255, 0.65)";
  ctx.fill();

  // Eye
  ctx.beginPath();
  ctx.arc(14.5, -2.6, 1.8, 0, Math.PI * 2);
  ctx.fillStyle = "#111318";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(15.1, -3.1, 0.65, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  ctx.restore();
}

// Spawn glistening water droplets at waterline on fish jump / dive
function spawnWaterDroplets(droplets, x, y, upwardBias = 1) {
  const count = 14;
  for (let i = 0; i < count; i++) {
    const spread = (Math.random() - 0.5) * 2.2;
    const speedY = -(110 + Math.random() * 190) * upwardBias;
    const speedX = spread * (60 + Math.random() * 85);
    droplets.push({
      x: x + (Math.random() - 0.5) * 14,
      y: y - 2,
      vx: speedX,
      vy: speedY,
      r: 1.5 + Math.random() * 2.4,
      life: 0,
      maxLife: 0.45 + Math.random() * 0.35,
    });
  }
}

// High-clarity 2D Canvas fallback when WebGL float/half-float FBOs are unavailable
function initCanvasFallback(canvas, isDarkRef, onTickExtra) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return { cleanup: () => {}, triggerSplash: () => {} };

  const ripples = [];
  let lastX = null;
  let lastY = null;
  let rafId = 0;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();

  const spawnRipple = (x, y, maxR, strength, speed = 2.6) => {
    if (ripples.length > 64) ripples.shift();
    ripples.push({ x, y, r: 5, maxR, alpha: strength, speed });
  };

  const onPointerMove = (e) => {
    const x = e.clientX;
    const y = e.clientY;
    if (lastX !== null) {
      const dist = Math.hypot(x - lastX, y - lastY);
      if (dist >= 10) {
        spawnRipple(x, y, Math.min(95, 48 + dist * 0.65), 0.48, 2.4);
        lastX = x;
        lastY = y;
      }
    } else {
      lastX = x;
      lastY = y;
    }
  };

  const onPointerDown = (e) => {
    spawnRipple(e.clientX, e.clientY, 150, 0.72, 3.2);
    spawnRipple(e.clientX, e.clientY, 100, 0.55, 2.5);
  };

  let lastTime = performance.now();
  const tick = (now) => {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    const dark = isDarkRef.current;

    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.r += rp.speed;
      rp.speed *= 0.988;
      const progress = rp.r / rp.maxR;
      const opacity = rp.alpha * (1 - progress) * (1 - progress * 0.4);

      if (progress >= 1 || opacity <= 0.01) {
        ripples.splice(i, 1);
        continue;
      }

      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.strokeStyle = dark
        ? `rgba(170, 226, 255, ${opacity.toFixed(3)})`
        : `rgba(86, 182, 245, ${(opacity * 0.9).toFixed(3)})`;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      if (rp.r > 12) {
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r * 0.72, 0, Math.PI * 2);
        ctx.strokeStyle = dark
          ? `rgba(255, 255, 255, ${(opacity * 0.65).toFixed(3)})`
          : `rgba(135, 206, 250, ${(opacity * 0.75).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
    }

    onTickExtra?.(dt);
    rafId = requestAnimationFrame(tick);
  };

  window.addEventListener("resize", resize);
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerdown", onPointerDown, { passive: true });
  rafId = requestAnimationFrame(tick);

  return {
    triggerSplash: (x, y, strength) => {
      spawnRipple(x, y, 165 * Math.min(strength, 1.5), 0.8, 3.4);
      spawnRipple(x, y, 110 * Math.min(strength, 1.5), 0.6, 2.7);
    },
    cleanup: () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
    },
  };
}

const WaterRippleCursor = ({ theme = "light" }) => {
  const waterCanvasRef = useRef(null);
  const fishCanvasRef = useRef(null);
  const isDarkRef = useRef(theme === "dark");

  useEffect(() => {
    isDarkRef.current = theme === "dark";
  }, [theme]);

  useEffect(() => {
    const waterCanvas = waterCanvasRef.current;
    const fishCanvas = fishCanvasRef.current;
    if (!waterCanvas || !fishCanvas) return;

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (reducedMotion) return;

    const fishCtx = fishCanvas.getContext("2d");
    const fishes = [];
    const droplets = [];
    let splashHandler = () => {};

    const resizeFishCanvas = () => {
      if (!fishCtx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      fishCanvas.width = Math.floor(window.innerWidth * dpr);
      fishCanvas.height = Math.floor(window.innerHeight * dpr);
      fishCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resizeFishCanvas();

    const spawnFishJump = (clientX, clientY) => {
      const vw = window.innerWidth;
      const waterY = Math.max(95, clientY);
      const maxJump = Math.min(148, Math.max(75, waterY - 26));
      const gravity = 860;
      const vy = -Math.sqrt(2 * gravity * maxJump);

      // Steer inward if double-clicked near horizontal viewport edges
      let dir = Math.random() < 0.5 ? 1 : -1;
      if (clientX < 130) dir = 1;
      else if (clientX > vw - 130) dir = -1;

      const vx = dir * (78 + Math.random() * 44);

      fishes.push({
        x: clientX,
        y: waterY + 26,
        vx,
        vy,
        gravity,
        waterY,
        scale: 0.92 + Math.random() * 0.2,
        age: 0,
        phase: Math.random() * Math.PI * 2,
        emerged: false,
        dived: false,
      });
    };

    const updateAndDrawFish = (dt) => {
      if (!fishCtx) return;
      fishCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      const dark = isDarkRef.current;

      // Update & draw jumping fish
      for (let i = fishes.length - 1; i >= 0; i--) {
        const fish = fishes[i];
        fish.age += dt;
        fish.x += fish.vx * dt;
        fish.y += fish.vy * dt;
        fish.vy += fish.gravity * dt;

        // Trigger emergence splash when breaking above waterline
        if (!fish.emerged && fish.y <= fish.waterY) {
          fish.emerged = true;
          splashHandler(fish.x, fish.waterY, 1.35);
          spawnWaterDroplets(droplets, fish.x, fish.waterY, 1.0);
        }

        // Trigger re-entry splash when diving back beneath waterline
        if (fish.emerged && !fish.dived && fish.vy > 0 && fish.y >= fish.waterY) {
          fish.dived = true;
          splashHandler(fish.x, fish.waterY, 1.65);
          spawnWaterDroplets(droplets, fish.x, fish.waterY, 1.15);
        }

        drawKoiFish(fishCtx, fish, dark);

        // Remove fish once tail has slid completely below waterline
        if (fish.dived && fish.y > fish.waterY + 42) {
          fishes.splice(i, 1);
        }
      }

      // Update & draw splash droplets
      for (let i = droplets.length - 1; i >= 0; i--) {
        const d = droplets[i];
        d.life += dt;
        if (d.life >= d.maxLife) {
          droplets.splice(i, 1);
          continue;
        }
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.vy += 680 * dt;

        const alpha = (1 - d.life / d.maxLife) * 0.85;
        fishCtx.beginPath();
        fishCtx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        fishCtx.fillStyle = dark
          ? `rgba(180, 232, 255, ${alpha.toFixed(3)})`
          : `rgba(96, 188, 248, ${(alpha * 0.85).toFixed(3)})`;
        fishCtx.fill();
      }
    };

    const onDblClick = (e) => {
      spawnFishJump(e.clientX, e.clientY);
    };

    window.addEventListener("resize", resizeFishCanvas);
    window.addEventListener("dblclick", onDblClick, { passive: true });

    let renderer;
    let gl;
    let fallbackController = null;

    const setupFallback = () => {
      fallbackController = initCanvasFallback(waterCanvas, isDarkRef, updateAndDrawFish);
      splashHandler = fallbackController.triggerSplash;
      return () => {
        fallbackController.cleanup();
        window.removeEventListener("resize", resizeFishCanvas);
        window.removeEventListener("dblclick", onDblClick);
      };
    };

    try {
      renderer = new Renderer({
        canvas: waterCanvas,
        alpha: true,
        premultipliedAlpha: false,
        antialias: false,
        dpr: Math.min(window.devicePixelRatio || 1, 1.5),
      });
      gl = renderer.gl;
    } catch {
      return setupFallback();
    }

    const halfFloatExt = renderer.isWebgl2
      ? gl.getExtension("EXT_color_buffer_float")
      : gl.getExtension("OES_texture_half_float") &&
        gl.getExtension("EXT_color_buffer_half_float");

    const halfFloatLinear = renderer.isWebgl2 || gl.getExtension("OES_texture_half_float_linear");
    const texType = renderer.isWebgl2
      ? gl.HALF_FLOAT
      : halfFloatExt
        ? gl.HALF_FLOAT_OES || halfFloatExt.HALF_FLOAT_OES
        : null;

    if (!texType || !halfFloatExt || !halfFloatLinear) {
      return setupFallback();
    }

    const getSimDims = () => {
      const w = Math.max(192, Math.min(720, Math.floor(window.innerWidth * 0.5)));
      const h = Math.max(128, Math.round((w * window.innerHeight) / Math.max(window.innerWidth, 1)));
      return { w, h };
    };

    const initialDims = getSimDims();
    const rtOptions = {
      width: initialDims.w,
      height: initialDims.h,
      type: texType,
      format: gl.RGBA,
      internalFormat: renderer.isWebgl2 ? gl.RGBA16F : gl.RGBA,
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.CLAMP_TO_EDGE,
      wrapT: gl.CLAMP_TO_EDGE,
      depth: false,
      stencil: false,
    };

    let rtRead = new RenderTarget(gl, rtOptions);
    let rtWrite = new RenderTarget(gl, rtOptions);

    renderer.bindFramebuffer(rtRead);
    const fbOk = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    renderer.bindFramebuffer();

    if (!fbOk) {
      return setupFallback();
    }

    const geometry = new Triangle(gl);
    const simWidth = initialDims.w;
    const simHeight = initialDims.h;

    const mouse = new Vec2(-1, -1);
    const prevMouse = new Vec2(-1, -1);
    const splashPos = new Vec2(-1, -1);
    let pendingMoveStrength = 0;
    let pendingSplashStrength = 0;

    const simProgram = new Program(gl, {
      vertex: baseVertexShader,
      fragment: simFragmentShader,
      uniforms: {
        uTexture: { value: rtRead.texture },
        uTexelSize: { value: new Vec2(1 / simWidth, 1 / simHeight) },
        uMouse: { value: mouse },
        uPrevMouse: { value: prevMouse },
        uMoveStrength: { value: 0 },
        uSplashStrength: { value: 0 },
        uSplashPos: { value: splashPos },
        uAspect: { value: new Vec2(window.innerWidth / Math.max(window.innerHeight, 1), 1) },
      },
      depthTest: false,
      depthWrite: false,
    });

    const displayProgram = new Program(gl, {
      vertex: baseVertexShader,
      fragment: displayFragmentShader,
      uniforms: {
        uTexture: { value: rtRead.texture },
        uTexelSize: { value: new Vec2(1 / simWidth, 1 / simHeight) },
        uIsDark: { value: isDarkRef.current ? 1 : 0 },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });

    const simMesh = new Mesh(gl, { geometry, program: simProgram });
    const displayMesh = new Mesh(gl, { geometry, program: displayProgram });

    const handleResize = () => {
      const w = window.innerWidth;
      const h = Math.max(window.innerHeight, 1);
      renderer.setSize(w, h);
      simProgram.uniforms.uAspect.value.set(w / h, 1);

      const dims = getSimDims();
      rtRead.setSize(dims.w, dims.h);
      rtWrite.setSize(dims.w, dims.h);
      simProgram.uniforms.uTexelSize.value.set(1 / dims.w, 1 / dims.h);
      displayProgram.uniforms.uTexelSize.value.set(1 / dims.w, 1 / dims.h);
    };
    handleResize();

    const toUV = (clientX, clientY) => ({
      x: clientX / Math.max(window.innerWidth, 1),
      y: 1.0 - clientY / Math.max(window.innerHeight, 1),
    });

    splashHandler = (clientX, clientY, strength = 1.25) => {
      const { x, y } = toUV(clientX, clientY);
      splashPos.set(x, y);
      pendingSplashStrength = Math.max(pendingSplashStrength, strength);
    };

    const onPointerMove = (e) => {
      const { x, y } = toUV(e.clientX, e.clientY);
      if (mouse.x < 0) {
        prevMouse.set(x, y);
        mouse.set(x, y);
        return;
      }
      const dist = Math.hypot(x - mouse.x, y - mouse.y);
      if (dist > 0.0004) {
        mouse.set(x, y);
        pendingMoveStrength = Math.min(0.95, Math.max(pendingMoveStrength, 0.22) + dist * 32.0);
      }
    };

    const onPointerDown = (e) => {
      const { x, y } = toUV(e.clientX, e.clientY);
      mouse.set(x, y);
      prevMouse.set(x, y);
      splashPos.set(x, y);
      pendingSplashStrength = Math.max(pendingSplashStrength, 1.15);
    };

    const onPointerLeave = () => {
      mouse.set(-1, -1);
      prevMouse.set(-1, -1);
    };

    window.addEventListener("resize", handleResize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("mouseleave", onPointerLeave);

    gl.clearColor(0, 0, 0, 0);

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    const fixedStep = 1 / 60;

    const animate = (now) => {
      rafId = requestAnimationFrame(animate);
      if (document.hidden) {
        lastTime = now;
        return;
      }

      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      accumulator += dt;

      let steps = 0;
      while (accumulator >= fixedStep && steps < 2) {
        simProgram.uniforms.uTexture.value = rtRead.texture;
        simProgram.uniforms.uMoveStrength.value = pendingMoveStrength;
        simProgram.uniforms.uSplashStrength.value = pendingSplashStrength;

        renderer.render({ scene: simMesh, target: rtWrite, clear: false });

        const temp = rtRead;
        rtRead = rtWrite;
        rtWrite = temp;

        prevMouse.copy(mouse);
        pendingMoveStrength = 0;
        pendingSplashStrength = 0;

        accumulator -= fixedStep;
        steps++;
      }

      displayProgram.uniforms.uTexture.value = rtRead.texture;
      displayProgram.uniforms.uIsDark.value = isDarkRef.current ? 1 : 0;
      renderer.render({ scene: displayMesh, clear: true });

      updateAndDrawFish(dt);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("resize", resizeFishCanvas);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("mouseleave", onPointerLeave);
      window.removeEventListener("dblclick", onDblClick);
    };
  }, []);

  return (
    <>
      <canvas ref={waterCanvasRef} className="water-ripple-canvas" aria-hidden="true" />
      <canvas ref={fishCanvasRef} className="water-fish-canvas" aria-hidden="true" />
    </>
  );
};

export default WaterRippleCursor;
