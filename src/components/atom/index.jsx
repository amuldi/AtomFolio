import * as THREE from 'three';
import { noise, jitter, clamp, format } from '../../utils/math.js';
import { compactLabel } from '../../utils/format.js';
import {
  buildBondPath,
  buildLoopPath,
  generateAtomLayout,
  CENTER_BLOTS,
  CENTER_SPIN_LOOPS,
  DUST,
} from '../../utils/scene.js';
import { parseLabelReturn, resolveWashTone } from './washTone.js';

export { resolveWashTone };

// Draws every electron a bit larger than its layout radius so color and size read at a glance.
const NODE_EMPHASIS = 1.18;

export function SketchAtom({
  atom,
  phase,
  onPointerDown,
  onPointerEnter,
  onPointerMove,
  onPointerLeave,
  onKeyboardSelect,
}) {
  // Base offsets raised from 0.1/0.18/0.3 — this JS opacity multiplies with .stroke-*'s own CSS
  // alpha (see styles.css), so the lowest-depth (furthest-back) atoms were landing well under
  // 0.1 effective alpha, nearly invisible on a bright/glossy Retina panel. See
  // atomfolio-atom-two-layer-opacity memory note: same two-layer mechanism as the light-mode bug,
  // never revisited for dark mode's own low-depth values.
  const softOpacity = 0.12 + atom.depth * 0.14 + atom.hoverMix * 0.07;
  const shadowOpacity = 0.18 + atom.depth * 0.22 + atom.hoverMix * 0.08;
  const mainOpacity = 0.6 + atom.depth * 0.4 + atom.hoverMix * 0.08;
  const scale = atom.scale * (0.86 + atom.depth * 0.1);
  // Electron size encodes quantity held, so perspective is damped for the node itself: at full
  // strength a big holding at the back drew smaller than a small one at the front. Depth still
  // reads through bond strokes and opacity.
  const sizeScale = (1 + (atom.scale - 1) * 0.3) * (0.92 + atom.depth * 0.06);
  const nodeScale =
    NODE_EMPHASIS *
    sizeScale *
    ((atom.isSelected ? 0.92 : atom.isGroupMatch ? 0.91 : 0.9) +
      atom.hoverMix * 0.055 +
      atom.dragMix * 0.085);
  const nodeRotation =
    atom.nodeTilt + atom.position.z * 0.045 + Math.sin(phase + atom.seed) * 1.4;
  const lineLayers = [
    buildBondPath(atom, 0, phase),
    buildBondPath(atom, 1, phase),
    buildBondPath(atom, 2, phase),
  ];
  const dimFactor = atom.dimmed ? 0.18 : 1;
  const focusBoost = atom.isSelected ? 1.08 : atom.isGroupMatch ? 1.04 : 1;
  const washTone = resolveWashTone(atom);

  return (
    <>
      <path
        className="stroke-soft"
        d={lineLayers[2]}
        opacity={Math.min(1, softOpacity * dimFactor * focusBoost)}
        strokeWidth={0.6 + scale * 0.2}
      />
      <path
        className="stroke-shadow"
        d={lineLayers[1]}
        opacity={Math.min(1, shadowOpacity * dimFactor * focusBoost)}
        strokeWidth={0.8 + scale * 0.3}
      />
      <path
        className="stroke-main"
        d={lineLayers[0]}
        opacity={Math.min(1, mainOpacity * dimFactor * focusBoost)}
        strokeWidth={1.15 + scale * 0.55}
      />

      <g
        className="node-shell"
        transform={`translate(${format(atom.x)} ${format(atom.y)}) rotate(${format(
          nodeRotation,
        )}) scale(${format(nodeScale)})`}
      >
        {atom.issue ? (
          // Single attention feature for "check this holding's data": an amber dashed ring.
          // Red already means "up", so it can't be used for warnings.
          <circle className="node-issue" cx="0" cy="0" r={atom.node * 1.55} />
        ) : null}
        {washTone.glow > 0 ? (
          // Bigger gain or loss → wider, brighter halo, with a slow shimmer so strong movers
          // catch the eye while the atom spins.
          <circle
            className="node-glow"
            cx="0"
            cy="0"
            r={atom.node * (1.3 + washTone.glow * 1.2)}
            fill={washTone.direction > 0 ? 'url(#node-glow-up)' : 'url(#node-glow-down)'}
            opacity={Math.min(
              1,
              washTone.glow *
                (0.78 + Math.sin(phase * 2 + atom.seed) * 0.22 * washTone.glow) *
                (0.7 + atom.depth * 0.3) *
                dimFactor,
            )}
          />
        ) : null}
        {washTone ? (
          <path
            className={washTone.className}
            d={atom.nodePaths[1]}
            opacity={Math.min(
              1,
              (0.62 + washTone.strength * 0.38) * (0.74 + atom.depth * 0.26) * dimFactor,
            )}
          />
        ) : null}
        <path
          className="node-soft"
          d={atom.nodePaths[0]}
          opacity={Math.min(
            1,
            (0.22 + atom.depth * 0.2 + atom.hoverMix * 0.12) * dimFactor * focusBoost,
          )}
          strokeWidth={0.8}
        />
        <path
          className="node-main"
          d={atom.nodePaths[1]}
          opacity={Math.min(
            1,
            (0.74 + atom.depth * 0.26 + atom.hoverMix * 0.08) * dimFactor * focusBoost,
          )}
          strokeWidth={1.6}
        />
        <circle
          className="node-hit"
          cx="0"
          cy="0"
          r={atom.node * 2.85}
          role="button"
          tabIndex={0}
          aria-label={atom.detail ? `${atom.label} ${atom.detail}` : atom.label}
          aria-pressed={atom.isSelected ? 'true' : 'false'}
          onPointerDown={onPointerDown}
          onPointerEnter={onPointerEnter}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') {
              return;
            }

            event.preventDefault();
            event.stopPropagation();
            onKeyboardSelect?.(event);
          }}
        />
      </g>
    </>
  );
}

export function SketchAura({ atom, phase }) {
  const dimFactor = atom.dimmed ? 0.12 : 1;
  const focusBoost = atom.isSelected ? 1.18 : atom.isGroupMatch ? 1.08 : 1;

  return (
    <path
      className="aura-line"
      d={buildBondPath(atom, 0, phase)}
      // Base offsets doubled (0.03/0.04/0.05 -> 0.06/0.08/0.1), .aura-line's own CSS alpha raised
      // to match (see styles.css) — the same two-layer opacity mechanism as SketchAtom's
      // stroke-soft/shadow/main above, just never caught for this element: the old pairing put
      // the effective (JS x CSS) alpha at ~0.003-0.015 across the whole depth range, below any
      // visible threshold, so the aura rendered as nothing at all rather than the soft halo it
      // was meant to be. Still meant to read as distinctly softer than the structural bond lines
      // above it (their own floor is 0.22-0.6+), not as bright — this raise gets it into an
      // actually-visible ~0.02-0.09 effective range, not parity with them.
      opacity={Math.min(
        0.4,
        (0.06 + atom.depth * 0.08 + atom.dragMix * 0.1) * dimFactor * focusBoost,
      )}
      strokeWidth={5.4 + atom.scale * 2.5}
    />
  );
}

// atom.label runs at full length with no clamp when maxLength is null (the desktop default —
// see App.jsx's atomLabelMaxLength for why: the stage has wide margins there, nothing to overflow
// into). A holding name longer than maxLength gets a trailing "…" the same way compactLabel/
// compactFileName elsewhere in this app shorten long names — just inlined here rather than
// imported, since this is the one place in the whole app doing it inside raw SVG <text> rather
// than an HTML element, and the two existing compactLabel implementations already disagree with
// each other on edge-case behavior (see lib/toolDrawerShared.js's own comment on that) — a third,
// again-slightly-different copy would only make that worse.
function truncateLabelText(value, maxLength) {
  const text = String(value ?? '');
  if (!maxLength || text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, Math.max(1, maxLength - 1))}…`;
}

function resolveLabelLayout(atom) {
  const length = Math.hypot(atom.x, atom.y) || 1;
  const direction = {
    x: atom.x / length,
    y: atom.y / length,
  };
  const anchor =
    direction.x > 0.24 ? 'start' : direction.x < -0.24 ? 'end' : 'middle';
  const baseX = direction.x > 0.24 ? 10 : direction.x < -0.24 ? -10 : 0;
  const noteX = atom.x + direction.x * atom.labelOffset;
  const noteY = atom.y + direction.y * atom.labelOffset + jitter(atom.seed + 601, 4);
  return { direction, anchor, baseX, noteX, noteY };
}

// Rough on-screen box of a label in SVG units (13.5px name line + 10.5px detail line). Hangul and
// other wide glyphs take ~1.6x a Latin character.
const LABEL_CHAR_WIDTH = 7.2;
const DETAIL_CHAR_WIDTH = 5.8;
const LABEL_BOX_PADDING = 3;
// Half-width of the area labels stay in (the viewBox is 640 wide).
const LABEL_EDGE = 316;
// Offsets tried in order when a label's natural spot is taken: up/down first, then sideways.
const LABEL_OFFSETS = [
  [0, 0], [0, 18], [0, -18], [0, 32], [0, -32], [0, 46], [0, -46],
  [56, 0], [-56, 0], [56, 28], [-56, 28], [56, -28], [-56, -28],
  [104, 0], [-104, 0], [104, 28], [-104, 28], [104, -28], [-104, -28],
];

function textUnits(text) {
  let units = 0;
  for (const char of String(text ?? '')) {
    units += /[\u3000-\u9fff\uac00-\ud7af]/.test(char) ? 1.6 : 1;
  }
  return units;
}

// Trim repetitive fund/share-class boilerplate so long ETF names don't span half the atom stage
// (the full official name stays intact in the hover and detail cards). On phones (zoom > 1),
// corporate suffixes are also trimmed so the enlarged labels stay legible.
function resolveLabelText(atom, maxLength, zoom) {
  const label = String(atom.label ?? '').trim();
  let short = label
    .replace(/\s+Index\s+Fund\s+ETF\s+Shares$/i, ' ETF')
    .replace(/\s+Index\s+Fund\s+ETF$/i, ' ETF')
    .replace(/\s+ETF\s+Shares$/i, ' ETF')
    .replace(/\s+Exchange[\s-]+Traded\s+Fund$/i, ' ETF')
    .replace(
      /\s+(?:Class\s+[A-Z]\s+Common\s+Stock|Common\s+Stock|Ordinary\s+Shares|American\s+Depositary\s+Shares|Depositary\s+Shares)$/i,
      '',
    );
  if (zoom > 1) {
    short = short.replace(
      /(\.com)?,?\s+(Inc\.?|Corporation|Corp\.?|Company|Platforms,? Inc\.?|Ltd\.?)$|\.com,? Inc\.?$/i,
      '',
    );
  }
  return truncateLabelText(short.trim() || label, maxLength);
}

// Bigger electrons get bigger handwriting, so the label hierarchy matches the size hierarchy.
function resolveLabelScale(atom) {
  return Number.isFinite(atom.sizeRatio) ? 0.86 + 0.34 * Math.sqrt(atom.sizeRatio) : 1;
}

function estimateLabelBox(atom, layout, text, zoom = 1) {
  const scale = resolveLabelScale(atom) * zoom;
  // The detail line ("8.2% · ▼12.8% · …") is often wider than the name, so measure both.
  const width =
    (Math.max(textUnits(text) * LABEL_CHAR_WIDTH, textUnits(buildLabelDetail(atom)) * DETAIL_CHAR_WIDTH) +
      LABEL_BOX_PADDING * 2) *
    scale;
  const originX = layout.noteX + layout.baseX * scale;
  const left =
    layout.anchor === 'start' ? originX : layout.anchor === 'end' ? originX - width : originX - width / 2;
  return {
    left,
    right: left + width,
    top: layout.noteY - 14 * scale,
    bottom: layout.noteY + (atom.issue ? 31 : 17) * scale,
  };
}

function boxesOverlap(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

// While the atom spins, two nodes can project to nearly the same spot. Place labels greedily by
// priority (selected, hovered, then nearest to the viewer): slide a colliding label to
// a free spot, preferably one that doesn't cover an electron either, and fade it only when every
// spot collides with another label.
// Electrons whose projections land on top of each other are nudged apart on screen, so each one
// stays visible and clickable. Overlap is resolved gradually (a few relaxation passes over the
// shortfall), which keeps the motion continuous while the atom turns.
export function separateAtoms(atoms, passes = 4) {
  const next = atoms.map((atom) => ({ ...atom }));
  for (let pass = 0; pass < passes; pass += 1) {
    for (let i = 0; i < next.length; i += 1) {
      for (let j = i + 1; j < next.length; j += 1) {
        const a = next[i];
        const b = next[j];
        const minimum = ((a.node ?? 8) + (b.node ?? 8)) * 1.2;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy);
        if (distance >= minimum) {
          continue;
        }
        // Coincident centers have no direction of their own: part them sideways.
        const ux = distance > 0.01 ? dx / distance : 1;
        const uy = distance > 0.01 ? dy / distance : 0;
        const push = (minimum - distance) / 2;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
      }
    }
  }
  return next;
}

export function computeLabelPlacements(atoms, maxLength = null, zoom = 1) {
  const ordered = [...atoms].sort((left, right) => {
    const score = (atom) =>
      (atom.isSelected ? 10 : 0) + (atom.hoverMix ?? 0) * 5 + (atom.dimmed ? -5 : 0) + (atom.depth ?? 0);
    return score(right) - score(left);
  });
  const nodeBoxes = atoms.map((atom) => {
    const radius = (atom.node ?? 8) * 1.2;
    return { left: atom.x - radius, right: atom.x + radius, top: atom.y - radius, bottom: atom.y + radius };
  });
  const placed = [];
  const placements = new Map();

  for (const atom of ordered) {
    const box = estimateLabelBox(atom, resolveLabelLayout(atom), resolveLabelText(atom, maxLength, zoom), zoom);
    // A long name on an outermost electron would run past the stage and under the drawer.
    const inward = Math.max(0, -LABEL_EDGE - box.left) - Math.max(0, box.right - LABEL_EDGE);
    const candidates = LABEL_OFFSETS.map(([offsetX, offsetY]) => {
      const dx = Math.min(Math.max(offsetX * zoom + inward, -LABEL_EDGE - box.left), LABEL_EDGE - box.right);
      const dy = offsetY * zoom;
      return {
        dx,
        dy,
        box: { left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy },
      };
    });
    const free = candidates.filter((candidate) => !placed.some((other) => boxesOverlap(candidate.box, other)));
    const best =
      free.find((candidate) => !nodeBoxes.some((node) => boxesOverlap(candidate.box, node))) ?? free[0];
    const forced = atom.isSelected || atom.hoverMix > 0.5;

    if (best) {
      placed.push(best.box);
      placements.set(atom.id, { dx: best.dx, dy: best.dy, occluded: false });
    } else {
      if (forced) {
        placed.push(box);
      }
      placements.set(atom.id, { dx: inward, dy: 0, occluded: !forced });
    }
  }

  return placements;
}

export function AtomLabel({ atom, maxLength = null, zoom = 1, occluded = false, dx = 0, dy = 0 }) {
  const { direction, anchor, baseX, noteX, noteY } = resolveLabelLayout(atom);
  const opacity =
    (0.74 + atom.depth * 0.26 + atom.hoverMix * 0.08) *
    (atom.dimmed ? 0.24 : atom.isSelected ? 1.06 : atom.isGroupMatch ? 1.03 : 1) *
    (occluded ? 0.08 : 1);
  // Only the name gets clamped, not the detail (return %) line below it — that's already short
  // ("+12.3%") and truncating it could hide the sign, which matters a lot more than a few extra
  // characters of a company name do.
  const labelText = resolveLabelText(atom, maxLength, zoom);
  const labelScale = resolveLabelScale(atom) * zoom;
  const detailText = buildLabelDetail(atom);

  return (
    <g
      className="label-note"
      transform={`translate(${format(noteX + dx)} ${format(noteY + dy)}) rotate(${format(
        atom.labelTilt + direction.x * 1.5,
      )}) scale(${format(labelScale)})`}
      style={{ opacity }}
    >
      <text className="label-main" textAnchor={anchor} x={baseX} y="-2">
        {labelText}
      </text>
      {detailText ? (
        <text className="label-detail" textAnchor={anchor} x={baseX} y="13">
          {detailText}
        </text>
      ) : null}
      {atom.issue ? (
        <text className="label-issue" textAnchor={anchor} x={baseX} y="27">
          {`⚠ ${atom.issue}`}
        </text>
      ) : null}
    </g>
  );
}

// "52% · ▼0.2%": the holding's share of the portfolio first (what the atom's size shows), then
// its return with an explicit arrow so the direction never depends on color alone.
function buildLabelDetail(atom) {
  const share = Number.isFinite(atom.weightShare) ? atom.weightShare * 100 : null;
  const shareText =
    share === null ? '' : share >= 10 ? `${Math.round(share)}%` : share >= 1 ? `${share.toFixed(1)}%` : '<1%';
  const returnValue = Number.isFinite(atom.returnRate)
    ? atom.returnRate
    : parseLabelReturn(atom.detail);
  const magnitude = returnValue === null ? '' : Math.abs(returnValue);
  const returnText =
    returnValue === null
      ? String(atom.detail ?? '')
      : `${returnValue > 0.005 ? '▲' : returnValue < -0.005 ? '▼' : ''}${
          magnitude >= 100 ? magnitude.toFixed(0) : magnitude >= 10 ? magnitude.toFixed(1) : magnitude.toFixed(2)
        }%`;
  return [shareText, returnText, atom.labelExtra].filter(Boolean).join(' · ');
}

export function PortfolioPreviewAtom({ entry, slot, onSelect, returnFor }) {
  const atoms = generateAtomLayout(entry.items, { returnFor }).slice(0, 9);
  const previewNodes = atoms.map((atom, index) => {
    const direction = new THREE.Vector3(...atom.direction).normalize();
    const radius = 34 + direction.z * 12 + noise(atom.seed + 71) * 9;
    const x = direction.x * radius;
    const y = direction.y * radius;
    const depth = clamp((direction.z + 1) * 0.5, 0, 1);
    const loopOuter = buildLoopPath(6.6 + depth * 2.5 + index * 0.12, atom.seed + 1100);
    const loopMid = buildLoopPath(5.4 + depth * 1.9 + index * 0.1, atom.seed + 1146);
    const loopInner = buildLoopPath(4.1 + depth * 1.5 + index * 0.08, atom.seed + 1180);
    const label = compactLabel(entry.fileName.replace(/\.[^.]+$/, ''), 16);

    return {
      id: atom.id,
      x,
      y,
      depth,
      seed: atom.seed,
      outer: loopOuter,
      mid: loopMid,
      inner: loopInner,
      label,
      wash: resolveWashTone(atom),
    };
  });

  return (
    <button
      type="button"
      className="portfolio-preview"
      onClick={() => onSelect?.(entry.id)}
      style={{
        left: `${slot.x * 100}%`,
        top: `${slot.y * 100}%`,
        transform: `translate3d(-50%, -50%, ${slot.z ?? -180}px) scale(${slot.scale}) rotate(${slot.rotation}deg)`,
        '--preview-z': `${slot.z ?? -180}px`,
        '--preview-scale': `${slot.scale}`,
        '--preview-blur': `${slot.blur ?? 0.3}px`,
        '--preview-opacity': `${slot.opacity ?? 0.78}`,
        '--preview-shadow': `${slot.shadow ?? 10}px`,
        '--preview-twinkle-delay': slot.delay ?? '0s',
        '--preview-twinkle-duration': slot.duration ?? '6.8s',
        '--preview-shift-x': `${(0.5 - slot.x) * 420}px`,
        '--preview-shift-y': `${(0.5 - slot.y) * 420}px`,
        '--preview-rotate-from': `${slot.rotation}deg`,
        '--preview-rotate-to': `${slot.rotation * 0.18}deg`,
        '--preview-focus-scale': `${slot.scale * 4.15}`,
        '--preview-focus-z': `${clamp(Math.abs(slot.z ?? -180) * 0.28, 116, 228)}px`,
      }}
      aria-label={entry.fileName}
    >
      <svg className="portfolio-preview__svg" viewBox="-80 -80 160 160" aria-hidden="true">
        <g className="portfolio-preview__core">
          {previewNodes.map((node, index) => {
            const curve = 5 + jitter(node.seed + 33, 8) + (0.5 - node.depth) * 12;
            const midX = node.x * 0.48 + curve * 0.18;
            const midY = node.y * 0.48 - curve * 0.22;
            const midXTwo = node.x * 0.76 - curve * 0.1;
            const midYTwo = node.y * 0.76 + curve * 0.14;
            const path = `M ${format(jitter(node.seed + 41, 1.8))} ${format(
              jitter(node.seed + 57, 1.8),
            )} C ${format(midX)} ${format(midY)} ${format(midXTwo)} ${format(midYTwo)} ${format(
              node.x,
            )} ${format(node.y)}`;

            return (
              <g key={node.id} opacity={0.46 + node.depth * 0.38 + index * 0.02}>
                <path className="portfolio-preview__bond-ghost" d={path} />
                <path className="portfolio-preview__bond-soft" d={path} />
                <path className="portfolio-preview__bond-main" d={path} />
                <g transform={`translate(${format(node.x)} ${format(node.y)}) rotate(${format(jitter(node.seed + 88, 18))})`}>
                  <path
                    className={node.wash.className}
                    d={node.mid}
                    opacity={0.3 + node.wash.strength * 0.45}
                  />
                  <path className="portfolio-preview__node-soft" d={node.outer} />
                  <path className="portfolio-preview__node-mid" d={node.mid} />
                  <path className="portfolio-preview__node-main" d={node.inner} />
                </g>
              </g>
            );
          })}

          <g transform={`rotate(${format(slot.rotation * 0.8)})`}>
            <path
              className="portfolio-preview__orbit"
              d={buildLoopPath(14.8, 2101 + slot.rotation)}
              opacity="0.46"
            />
            <path
              className="portfolio-preview__orbit"
              d={buildLoopPath(11.4, 2197 + slot.rotation)}
              opacity="0.34"
              transform="scale(0.92 0.78) rotate(18)"
            />
            {CENTER_BLOTS.map((path, index) => (
              <path
                key={`preview-blot-${index}`}
                className="portfolio-preview__center"
                d={path}
                opacity={0.5 + index * 0.12}
              />
            ))}
            {DUST.slice(0, 6).map((dot, index) => (
              <circle
                key={`preview-dust-${index}`}
                className="portfolio-preview__dust"
                cx={dot.x * 0.82}
                cy={dot.y * 0.82}
                r={dot.r * 0.92}
                opacity={0.22 + index * 0.05}
              />
            ))}
          </g>
        </g>
      </svg>
      <span className="portfolio-preview__label">{previewNodes[0]?.label ?? entry.fileName}</span>
    </button>
  );
}

export function AtomSketch({
  atoms: projectedAtoms,
  pulse,
  centerMotion,
  centerClickBurst,
  standalone,
  svgRef,
  ariaLabel,
  maxLabelLength = null,
  labelZoom = 1,
  highlightActive,
  burstKey = 0,
  centerTitle = '',
  onCenterClick,
  onCenterPointerDown,
  onPointerDown,
  onPointerEnter,
  onPointerMove,
  onPointerLeave,
  onKeyboardSelect,
}) {
  const phase = pulse * Math.PI * 2;
  const atoms = separateAtoms(projectedAtoms);
  const backAtoms = atoms
    .filter((atom) => atom.position.z < 0)
    .sort((left, right) => left.position.z - right.position.z);
  const frontAtoms = atoms
    .filter((atom) => atom.position.z >= 0)
    .sort((left, right) => left.position.z - right.position.z);
  const labelPlacements = computeLabelPlacements(atoms, maxLabelLength, labelZoom);
  const centerGlowDrift = standalone ? (Math.sin(centerMotion * 0.56 - 0.6) * 0.5 + 0.5) : 0;
  const centerBlinkWave = standalone ? (Math.sin(centerMotion * 1.74 - 0.85) * 0.5 + 0.5) : 0;
  const centerScale = standalone
    ? 1.4 + centerClickBurst * 0.22
    : 0.985 + Math.sin(phase * 0.5) * 0.012;
  const centerBlink = standalone
    ? 0.34 + centerBlinkWave * 0.88 + centerClickBurst * 0.2
    : 1;
  const centerAuraOpacity = standalone ? 0.04 + centerBlink * 0.92 : 0;
  const centerCoreOpacity = standalone ? 0.08 + centerBlink * 0.72 : 0;
  const centerHighlightOpacity = standalone ? 0.06 + centerBlink * 0.62 : 0;
  const centerAuraScale = standalone
    ? 1 + centerClickBurst * 0.24 + centerGlowDrift * 0.04 + centerBlinkWave * 0.015
    : 1;
  const centerCoreScale = standalone ? 1 + centerClickBurst * 0.1 + centerGlowDrift * 0.02 : 1;

  return (
    <svg
      ref={svgRef}
      className="sketch-svg"
      viewBox="-320 -320 640 640"
      role="img"
      aria-label={ariaLabel}
    >
      <defs>
        <filter id="glow" x="-35%" y="-35%" width="170%" height="170%">
          <feGaussianBlur stdDeviation="4.8" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        {/* Soft halo behind electrons with big gains/losses (SketchAtom's node-glow). Colors are
            inline so the desktop widget, which doesn't load styles.css, gets them too. */}
        <radialGradient id="node-glow-up">
          <stop offset="0%" stopColor="rgb(255, 120, 104)" stopOpacity="0.95" />
          <stop offset="45%" stopColor="rgb(255, 92, 78)" stopOpacity="0.42" />
          <stop offset="100%" stopColor="rgb(255, 80, 66)" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="node-glow-down">
          {/* Blue reads darker than red on the near-black stage, so its halo is lifted a notch. */}
          <stop offset="0%" stopColor="rgb(150, 198, 255)" stopOpacity="1" />
          <stop offset="45%" stopColor="rgb(100, 165, 255)" stopOpacity="0.55" />
          <stop offset="100%" stopColor="rgb(70, 132, 255)" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Apply SVG feGaussianBlur only to the tiny standalone center aura; rotating bond auras
          skip the full-stage CPU blur pass so 60fps spin stays silky smooth on laptops. */}
      <g className="aura-layer">
        {standalone ? (
          <g
            className="center-aura"
            filter="url(#glow)"
            opacity={centerAuraOpacity}
            transform={`scale(${format(centerAuraScale)} ${format(
              0.95 + centerClickBurst * 0.08 + centerGlowDrift * 0.04 + centerBlinkWave * 0.02,
            )})`}
          >
            <ellipse
              className="center-glow-outer"
              cx="0"
              cy="0"
              rx="31"
              ry="24"
              transform="rotate(-18)"
            />
            <ellipse
              className="center-glow-mid"
              cx="3"
              cy="-2"
              rx="22"
              ry="17"
              transform="rotate(11)"
              opacity="0.92"
            />
            <ellipse
              className="center-glow-core"
              cx="-4"
              cy="-7"
              rx="9"
              ry="6"
              transform="rotate(-24)"
              opacity={centerHighlightOpacity}
            />
          </g>
        ) : null}

        {backAtoms.map((atom) => (
          <SketchAura key={`back-aura-${atom.id}`} atom={atom} phase={phase} />
        ))}
        {frontAtoms.map((atom) => (
          <SketchAura key={`front-aura-${atom.id}`} atom={atom} phase={phase} />
        ))}
      </g>

      <g className="sketch-core">
        {backAtoms.map((atom) => (
          <SketchAtom
            key={`back-${atom.id}`}
            atom={atom}
            phase={phase}
            onPointerDown={(event) => onPointerDown(atom.id, event)}
            onPointerEnter={(event) => onPointerEnter(atom.id, event)}
            onPointerMove={(event) => onPointerMove(atom.id, event)}
            onPointerLeave={() => onPointerLeave(atom.id)}
            onKeyboardSelect={(event) => onKeyboardSelect?.(atom.id, event)}
          />
        ))}

        <g
          transform={`rotate(-12) scale(${format(centerScale * centerCoreScale)} ${format(
            centerScale * (0.98 + centerClickBurst * 0.04 + centerGlowDrift * 0.02),
          )})`}
        >
          {standalone ? (
            <g opacity={centerCoreOpacity}>
              <ellipse
                className="center-shell-shadow"
                cx="1"
                cy="2"
                rx="14.8"
                ry="12.3"
                transform="rotate(9)"
              />
              <ellipse
                className="center-shell-rim"
                cx="-1"
                cy="-1"
                rx="13.2"
                ry="10.9"
                transform="rotate(-13)"
              />
              <ellipse
                className="center-shell-highlight"
                cx="-5"
                cy="-7"
                rx="5.8"
                ry="4.1"
                transform="rotate(-26)"
                opacity={centerHighlightOpacity}
              />
            </g>
          ) : null}

          {standalone ? (
            <g
              opacity={0.08 + centerBlink * 0.68}
              transform={`scale(${format(1 + centerClickBurst * 0.06)} ${format(
                1.01 + centerClickBurst * 0.03 + centerGlowDrift * 0.02,
              )})`}
            >
              <path
                className="center-orbit"
                d={CENTER_SPIN_LOOPS[0]}
                transform="rotate(8) scale(0.72 1.06)"
              />
              <path
                className="center-orbit"
                d={CENTER_SPIN_LOOPS[1]}
                transform="rotate(-21) scale(1.08 0.52)"
                opacity="0.78"
              />
            </g>
          ) : null}

          <g transform={standalone ? `scale(${format(1 + centerClickBurst * 0.05)})` : undefined}>
            {CENTER_BLOTS.map((path, index) => (
              <path
                key={`blot-${index}`}
                className="center-blot"
                d={path}
                opacity={
                  (standalone
                    ? 0.46 + centerBlink * 0.78 + index * 0.02
                    : highlightActive
                      ? 0.86 + pulse * 0.08 + index * 0.015
                      : 0.68 + pulse * 0.08) * centerBlink
                }
              />
            ))}

            {DUST.map((dot, index) => (
              <circle
                key={`dust-${index}`}
                className="graphite-dust"
                cx={dot.x}
                cy={dot.y}
                r={dot.r}
                opacity={(dot.opacity + pulse * 0.04) * (standalone ? 0.34 + centerBlink * 1.18 : 1)}
              />
            ))}
          </g>

          {onCenterClick ? (
            <circle
              className="center-hit"
              cx="0"
              cy="0"
              r={standalone ? 60 : 56}
              onPointerDown={(event) => {
                // Optional escape hatch (unused by the web app — App.jsx never passes this prop,
                // so onCenterPointerDown?.(event) is always undefined there and this always falls
                // through to the capture/stopPropagation behavior below, unchanged). Returning
                // exactly `false` opts out of that default entirely and lets the event keep
                // bubbling — see desktop/src/renderer/atom-view.jsx's handleCenterPointerDown for
                // why: a ⌘-held pointerdown on the center needs to reach .atom-visual-stage's own
                // handler to start a window-move drag, the same as it already does for individual
                // node hits.
                if (onCenterPointerDown?.(event) === false) {
                  return;
                }
                event.stopPropagation();
                event.preventDefault();
                event.currentTarget.setPointerCapture?.(event.pointerId);
              }}
              onPointerUp={(event) => {
                // Mirrors the onPointerDown escape hatch above, gated the same way (only for
                // callers that opted in by passing onCenterPointerDown at all — the web app never
                // does, so this branch is dead there regardless of ⌘). A ⌘-held window-move drag
                // that started on this circle keeps the cursor over roughly the same spot on it the
                // whole time (the widget follows 1:1, so its relative position under the cursor
                // barely changes) — without this, the release would still land on this circle and
                // stopPropagation() here, which would both fire an unwanted onCenterClick and, more
                // importantly, swallow the pointerup atom-view.jsx's own window-level listener
                // needs in order to end the drag (see main.js's endAtomWidgetDrag).
                if (onCenterPointerDown && event.metaKey) {
                  return;
                }
                event.stopPropagation();
                event.preventDefault();
                onCenterClick?.();
              }}
            >
              {centerTitle ? <title>{centerTitle}</title> : null}
            </circle>
          ) : null}
        </g>

        {frontAtoms.map((atom) => (
          <SketchAtom
            key={`front-${atom.id}`}
            atom={atom}
            phase={phase}
            onPointerDown={(event) => onPointerDown(atom.id, event)}
            onPointerEnter={(event) => onPointerEnter(atom.id, event)}
            onPointerMove={(event) => onPointerMove(atom.id, event)}
            onPointerLeave={() => onPointerLeave(atom.id)}
            onKeyboardSelect={(event) => onKeyboardSelect?.(atom.id, event)}
          />
        ))}
      </g>

      {/* Refresh feedback (center click): a soft light slides out from the nucleus along every
          bond and settles into its electron as a faint glow. Nothing bursts — travel time grows
          with distance so the wave reads as flowing outward. Keyed by burstKey so every click
          replays it once; coordinates follow the atoms while they keep turning. */}
      {burstKey ? (
        <g className="refresh-burst" key={`burst-${burstKey}`} aria-hidden="true">
          <circle className="refresh-burst__core" cx="0" cy="0" r="22" />
          {atoms.map((atom) => {
            const distance = Math.hypot(atom.x, atom.y);
            const travel = Math.round(900 + Math.min(distance, 320) * 3.2);
            const start = Math.round(Math.min(distance, 320) * 0.5);
            return (
              <g
                key={`burst-${atom.id}`}
                style={{ '--burst-delay': `${start}ms`, '--burst-travel': `${travel}ms` }}
              >
                <line
                  className="refresh-burst__ray-soft"
                  x1="0"
                  y1="0"
                  x2={format(atom.x)}
                  y2={format(atom.y)}
                  pathLength="1"
                />
                <line
                  className="refresh-burst__ray"
                  x1="0"
                  y1="0"
                  x2={format(atom.x)}
                  y2={format(atom.y)}
                  pathLength="1"
                />
                <circle
                  className="refresh-burst__flash"
                  cx={format(atom.x)}
                  cy={format(atom.y)}
                  r={format(atom.node * 1.5)}
                />
              </g>
            );
          })}
        </g>
      ) : null}

      <g className="label-layer">
        {atoms.map((atom) => (
          <AtomLabel
            key={`label-${atom.id}`}
            atom={atom}
            maxLength={maxLabelLength}
            zoom={labelZoom}
            occluded={labelPlacements.get(atom.id)?.occluded}
            dx={labelPlacements.get(atom.id)?.dx}
            dy={labelPlacements.get(atom.id)?.dy}
          />
        ))}
      </g>
    </svg>
  );
}
