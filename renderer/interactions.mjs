// Pure helpers for widget keyboard movement.
// Returns { moved, newX, newY, reset }.
export function widgetKeyAction(key, shiftKey, currentX, currentY, step = 10, shiftStep = 50) {
  const s = shiftKey ? shiftStep : step;
  switch (key) {
    case 'ArrowLeft':  return { moved: true, newX: currentX - s, newY: currentY, reset: false };
    case 'ArrowRight': return { moved: true, newX: currentX + s, newY: currentY, reset: false };
    case 'ArrowUp':    return { moved: true, newX: currentX, newY: currentY - s, reset: false };
    case 'ArrowDown':  return { moved: true, newX: currentX, newY: currentY + s, reset: false };
    case 'Escape':     return { moved: true, newX: 0, newY: 0, reset: true };
    default:           return { moved: false, newX: currentX, newY: currentY, reset: false };
  }
}

// Pure helpers for grabbable 3D card keyboard rotation.
// Returns { rotated, newRx, newRy, reset }.
export function grabbableKeyAction(key, shiftKey, rx, ry, maxRotate = 30, step = 3, shiftStep = 10) {
  const s = shiftKey ? shiftStep : step;
  switch (key) {
    case 'ArrowLeft':  return { rotated: true, newRx: rx, newRy: Math.max(-maxRotate, ry - s), reset: false };
    case 'ArrowRight': return { rotated: true, newRx: rx, newRy: Math.min(maxRotate, ry + s), reset: false };
    case 'ArrowUp':    return { rotated: true, newRx: Math.max(-maxRotate, rx - s), newRy: ry, reset: false };
    case 'ArrowDown':  return { rotated: true, newRx: Math.min(maxRotate, rx + s), newRy: ry, reset: false };
    case 'Enter':
    case ' ':          return { rotated: true, newRx: 0, newRy: 0, reset: true };
    default:           return { rotated: false, newRx: rx, newRy: ry, reset: false };
  }
}

// Guard: only act when the event target is the element itself.
export function isDirectTarget(eventTarget, element) {
  return eventTarget === element;
}