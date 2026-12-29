import React, { useRef, useState } from "react";
import "./Laptop3D.css";

const DEFAULT_ROT = { x: -8, y: -14 };

const clamp = (val, min, max) => Math.min(Math.max(val, min), max);

const KEYBOARD_ROWS = [
  { id: "fn", className: "kb-row kb-row-fn", keys: [1.3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] },
  { id: "num", className: "kb-row", keys: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.6] },
  { id: "qwe", className: "kb-row", keys: [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.1] },
  { id: "asd", className: "kb-row", keys: [1.8, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.8] },
  { id: "zxc", className: "kb-row", keys: [2.3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.3] },
  { id: "mod", className: "kb-row kb-row-mod", keys: [1, 1, 1, 1.3, 5.2, 1.3, 1, 0.95, 0.95, 0.95] },
];

const Laptop3D = ({ image, alt }) => {
  const sceneRef = useRef(null);
  const dragRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    baseX: DEFAULT_ROT.x,
    baseY: DEFAULT_ROT.y,
  });
  const [rot, setRot] = useState(DEFAULT_ROT);
  const [glare, setGlare] = useState({ x: 32, y: 22, opacity: 0.16 });
  const [isDragging, setIsDragging] = useState(false);

  const handlePointerDown = (e) => {
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      baseX: rot.x,
      baseY: rot.y,
    };
    setIsDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e) => {
    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      const nextY = clamp(dragRef.current.baseY + dx * 0.35, -36, 36);
      const nextX = clamp(dragRef.current.baseX - dy * 0.25, -24, 18);
      setRot({ x: nextX, y: nextY });
      setGlare({
        x: clamp(50 + nextY * 1.3, 12, 88),
        y: clamp(45 - nextX * 1.2, 12, 88),
        opacity: 0.22,
      });
      return;
    }

    const rect = sceneRef.current?.getBoundingClientRect();
    if (!rect) return;
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setRot({
      x: clamp(DEFAULT_ROT.x - ny * 16, -22, 10),
      y: clamp(DEFAULT_ROT.y + nx * 26, -30, 18),
    });
    setGlare({
      x: clamp((nx + 0.5) * 100, 12, 88),
      y: clamp((ny + 0.5) * 100, 12, 88),
      opacity: 0.2,
    });
  };

  const handlePointerUp = (e) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setIsDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  const handlePointerLeave = () => {
    if (dragRef.current.active) return;
    setRot(DEFAULT_ROT);
    setGlare({ x: 32, y: 22, opacity: 0.14 });
  };

  return (
    <div
      ref={sceneRef}
      className={`laptop3d-scene ${isDragging ? "is-dragging" : ""}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={handlePointerLeave}
    >
      <span className="laptop3d-hint" aria-hidden="true">
        <span className="laptop3d-hint-dot" />
        Drag to rotate 3D
      </span>

      <div
        className="laptop3d-assembly"
        style={{
          transform: `rotateX(${rot.x.toFixed(2)}deg) rotateY(${rot.y.toFixed(2)}deg)`,
        }}
      >
        {/* Lid (Screen) */}
        <div className="laptop3d-lid">
          <div className="laptop3d-lid-front">
            <div className="laptop3d-camera-bar">
              <span className="laptop3d-camera-dot" />
            </div>

            <div className="laptop3d-screen">
              <img
                src={image}
                alt={alt}
                className="laptop3d-screen-img"
                draggable={false}
              />
              <div
                className="laptop3d-screen-glare"
                style={{
                  opacity: glare.opacity,
                  background: `radial-gradient(circle at ${glare.x}% ${glare.y}%, rgba(255,255,255,0.34) 0%, rgba(255,255,255,0.06) 40%, transparent 68%)`,
                }}
              />
            </div>

            <div className="laptop3d-lid-brand">MacBook Pro</div>
          </div>

          <div className="laptop3d-lid-back">
            <span className="laptop3d-back-emblem" />
          </div>
          <div className="laptop3d-lid-top-edge" />
        </div>

        {/* Watertight 3D Unibody Base */}
        <div className="laptop3d-base">
          <div className="laptop3d-hinge" />

          {/* Top Keyboard Deck (lies flat in XZ plane via rotateX(90deg)) */}
          <div className="laptop3d-deck">
            <div className="laptop3d-kb-area">
              <div className="laptop3d-speaker" aria-hidden="true" />
              <div className="laptop3d-keyboard" aria-hidden="true">
                {KEYBOARD_ROWS.map((row) => (
                  <div key={row.id} className={row.className}>
                    {row.keys.map((grow, i) => (
                      <span
                        key={i}
                        className="kb-key"
                        style={{ flexGrow: grow }}
                      />
                    ))}
                  </div>
                ))}
              </div>
              <div className="laptop3d-speaker" aria-hidden="true" />
            </div>
            <div className="laptop3d-trackpad" aria-hidden="true" />
          </div>

          {/* Front, Left & Right aluminum edges flush with deck */}
          <div className="laptop3d-base-front">
            <div className="laptop3d-notch" />
          </div>
          <div className="laptop3d-base-side is-left" />
          <div className="laptop3d-base-side is-right" />

          <div className="laptop3d-shadow" />
        </div>
      </div>
    </div>
  );
};

export default Laptop3D;
