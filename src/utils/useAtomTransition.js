// Shared by the web app (src/App.jsx) and the desktop menu-bar widget
// (desktop/src/renderer/atom-view.jsx, imported by relative path the same way that file already
// pulls in AtomSketch/generateAtomLayout from src/) — one dissolve/materialize implementation, not
// two. Pure JS + React hooks only, no DOM/Electron-specific APIs, so it works unmodified in both.
//
// Core idea: size and rotation speed move in opposite directions on purpose. Dissolving something
// spins it up as it shrinks away (like it's being flung into a point); materializing something
// spins down as it grows into place (like it's decelerating into rest). Dissolve eases in
// (accelerates); materialize eases out (decelerates) — that pairing is intentional, not
// interchangeable with a generic spring.
//
// This hook does NOT run its own requestAnimationFrame loop. It used to — but both consumers
// (App.jsx and atom-view.jsx) already run their own long-lived rAF loop for the atom's idle
// rotation (the one that reads transitionAngularVelocityRef.current every frame to add spin on
// top of ambient drift). Two independent rAF callbacks racing per frame means two separate
// React state-update-and-commit passes per frame instead of one — each rAF callback is its own
// top-level invocation, not something React's automatic batching folds together across callbacks
// — which is wasted work at 60fps and a plausible source of felt stutter on its own, independent
// of whatever else is happening that frame. Folding this hook's progression into the consumer's
// existing loop means exactly one state update pass per frame, from one callback, for both the
// rotation and the transition.
//
// The tradeoff: the consumer is now responsible for calling advanceTransition(now) once per
// frame, from inside its own rAF callback, passing that callback's own timestamp straight through.
// Skipping it does nothing catastrophic (dissolve()/materialize() just never progress/resolve),
// but it does mean this hook is no longer usable by a consumer that isn't already running its own
// per-frame loop — true of both current consumers, not true in general.
import { useCallback, useEffect, useRef, useState } from 'react';

const DEFAULT_DISSOLVE_DURATION_MS = 260;
const DEFAULT_MATERIALIZE_DURATION_MS = 400;
// Peak angular velocity (radians/second) during transition — tuned for silky 60fps optical flow
// (~10.5°/frame max, sweeping roughly 65°–90° smoothly per half-transition without stroboscopic
// aliasing or quaternion slerp reversals).
const TRANSITION_PEAK_ANGULAR_VELOCITY = 11;
// Clamp per-frame step so a brief main-thread/GC pause never teleports past the opening frames.
const MAX_TRANSITION_FRAME_STEP_MS = 34;

function easeInQuad(t) {
  return t * t;
}

function easeInCubic(t) {
  return t * t * t;
}

function easeOutCubic(t) {
  const inverse = 1 - t;
  return 1 - inverse * inverse * inverse;
}

function easeOutQuart(t) {
  const inverse = 1 - t;
  return 1 - inverse * inverse * inverse * inverse;
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * @returns {{
 *   scale: number,                        // 1 at rest; animates 1->0 dissolving, 0->1 materializing
 *   opacity: number,                      // 1 at rest; paired smooth fade to prevent SVG subpixel crush
 *   phase: 'idle' | 'dissolving' | 'materializing',
 *   transitionAngularVelocityRef: {current: number}, // radians/second; read directly in consumer rAF
 *   dissolve: () => Promise<void>,
 *   materialize: () => Promise<void>,
 *   advanceTransition: (now: number) => void, // call once per frame from the consumer's own rAF loop
 * }}
 */
export function useAtomTransition({
  durationMs = null,
  dissolveDurationMs = DEFAULT_DISSOLVE_DURATION_MS,
  materializeDurationMs = DEFAULT_MATERIALIZE_DURATION_MS,
  peakAngularVelocity = TRANSITION_PEAK_ANGULAR_VELOCITY,
  onScale = null,
} = {}) {
  const [scale, setScale] = useState(1);
  const [opacity, setOpacity] = useState(1);
  const [phase, setPhase] = useState('idle');
  const transitionAngularVelocityRef = useRef(0);
  const onScaleRef = useRef(onScale);
  onScaleRef.current = onScale;
  const applyProgress = useCallback((nextScale, nextOpacity, nextPhase) => {
    if (onScaleRef.current) {
      onScaleRef.current(nextScale, nextOpacity, nextPhase);
      return;
    }
    setScale(nextScale);
    setOpacity(nextOpacity);
  }, []);
  const activeRef = useRef(null);

  const stop = useCallback(() => {
    activeRef.current = null;
  }, []);

  useEffect(() => stop, [stop]);

  const run = useCallback(
    (nextPhase) =>
      new Promise((resolve) => {
        stop();

        if (prefersReducedMotion()) {
          const endValue = nextPhase === 'dissolving' ? 0 : 1;
          setPhase('idle');
          applyProgress(endValue, endValue, 'idle');
          transitionAngularVelocityRef.current = 0;
          resolve();
          return;
        }

        const phaseDurationMs =
          durationMs ?? (nextPhase === 'dissolving' ? dissolveDurationMs : materializeDurationMs);
        setPhase(nextPhase);
        if (nextPhase === 'materializing') {
          applyProgress(0, 0, nextPhase);
        } else {
          applyProgress(1, 1, nextPhase);
        }
        activeRef.current = {
          phase: nextPhase,
          durationMs: Math.max(1, phaseDurationMs),
          elapsed: 0,
          lastNow: null,
          resolve,
        };
      }),
    [applyProgress, dissolveDurationMs, durationMs, materializeDurationMs, stop],
  );

  const advanceTransition = useCallback(
    (now) => {
      const active = activeRef.current;
      if (!active) {
        return;
      }
      if (active.lastNow == null) {
        active.lastNow = now;
      } else {
        const step = Math.min(MAX_TRANSITION_FRAME_STEP_MS, Math.max(0, now - active.lastNow));
        active.elapsed += step;
        active.lastNow = now;
      }

      const t = Math.min(1, active.elapsed / active.durationMs);

      if (active.phase === 'dissolving') {
        const easedScale = easeInCubic(t);
        const nextScale = 1 - easedScale;
        const nextOpacity = 1 - easeInQuad(Math.min(1, t * 1.15));
        transitionAngularVelocityRef.current = easeInQuad(t) * peakAngularVelocity;
        if (t >= 1) {
          activeRef.current = null;
          setPhase('idle');
          transitionAngularVelocityRef.current = 0;
          applyProgress(0, 0, 'idle');
          active.resolve();
          return;
        }
        applyProgress(nextScale, nextOpacity, 'dissolving');
      } else {
        const easedScale = easeOutQuart(t);
        const nextOpacity = easeOutCubic(Math.min(1, t * 1.45));
        transitionAngularVelocityRef.current = (1 - easedScale) * peakAngularVelocity;
        if (t >= 1) {
          activeRef.current = null;
          setPhase('idle');
          transitionAngularVelocityRef.current = 0;
          applyProgress(1, 1, 'idle');
          active.resolve();
          return;
        }
        applyProgress(easedScale, nextOpacity, 'materializing');
      }
    },
    [applyProgress, peakAngularVelocity],
  );

  const dissolve = useCallback(() => run('dissolving'), [run]);
  const materialize = useCallback(() => run('materializing'), [run]);

  return {
    scale,
    opacity,
    phase,
    transitionAngularVelocityRef,
    dissolve,
    materialize,
    advanceTransition,
  };
}
