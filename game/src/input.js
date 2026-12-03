// input.js — keyboard and mouse.
// Arrows / WASD drive, Space is the handbrake, R restarts, P pauses,
// M mutes, Enter confirms. The mouse clicks title-screen cards; the
// renderer publishes its clickable regions here each frame.

export function makeInput(canvas) {
  const keys = new Set();
  const input = {
    keys,
    mouse: { x: 0, y: 0, clicked: false },
    hotspots: [], // { x, y, w, h, id } in canvas CSS pixels, set by the renderer
    pressed: new Set(), // keys pressed since last consume (edge-triggered)
  };

  function keyName(e) {
    return e.key.length === 1 ? e.key.toLowerCase() : e.key;
  }

  window.addEventListener('keydown', (e) => {
    const k = keyName(e);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
      e.preventDefault();
    }
    if (!keys.has(k)) input.pressed.add(k);
    keys.add(k);
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(keyName(e));
  });
  window.addEventListener('blur', () => {
    keys.clear();
  });

  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    input.mouse.x = e.clientX - rect.left;
    input.mouse.y = e.clientY - rect.top;
  });
  canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    input.mouse.x = e.clientX - rect.left;
    input.mouse.y = e.clientY - rect.top;
    input.mouse.clicked = true;
  });

  input.isDown = function isDown(...names) {
    return names.some((n) => keys.has(n));
  };

  // Edge-triggered: true once per physical press.
  input.wasPressed = function wasPressed(...names) {
    return names.some((n) => input.pressed.has(n));
  };

  input.consumePressed = function consumePressed() {
    input.pressed.clear();
    input.mouse.clicked = false;
  };

  // Driving state for one frame.
  input.drive = function drive() {
    const up = input.isDown('ArrowUp', 'w');
    const down = input.isDown('ArrowDown', 's');
    const left = input.isDown('ArrowLeft', 'a');
    const right = input.isDown('ArrowRight', 'd');
    return {
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      steer: (left ? -1 : 0) + (right ? 1 : 0),
      drift: input.isDown(' '),
    };
  };

  // Which title-screen hotspot, if any, the mouse just clicked.
  input.clickedHotspot = function clickedHotspot() {
    if (!input.mouse.clicked) return null;
    for (const h of input.hotspots) {
      if (
        input.mouse.x >= h.x && input.mouse.x <= h.x + h.w &&
        input.mouse.y >= h.y && input.mouse.y <= h.y + h.h
      ) {
        return h.id;
      }
    }
    return null;
  };

  input.hoverHotspot = function hoverHotspot() {
    for (const h of input.hotspots) {
      if (
        input.mouse.x >= h.x && input.mouse.x <= h.x + h.w &&
        input.mouse.y >= h.y && input.mouse.y <= h.y + h.h
      ) {
        return h.id;
      }
    }
    return null;
  };

  return input;
}
