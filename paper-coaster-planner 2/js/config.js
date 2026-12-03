/* Paper Roller Coaster Planner — settings you can edit.
   All lengths are in inches. Sizes marked "estimate" are placeholders until
   real template measurements are entered. */
window.PCP = window.PCP || {};

PCP.CONFIG = {
  // The foam-core base: about 51 cm x 81 cm = roughly 20 in. x 32 in. Edit after measuring.
  base: { length: 32, width: 20, thickness: 0.5 },
  grid: 1,                 // snap size for placing pieces
  significantHeight: 20,   // "significant height" checklist item turns green at this track height
  tallColumn: { enabled: true, every: 18 },  // columns taller than this need a beam (set enabled:false to turn off)
  maxUnsupportedSpan: 9,   // inches of track in a row with nothing under it before a warning
  maxPlacingHeight: 60,
  dropMin: -6, dropMax: 8, // allowed track drop per piece (negative = uphill)

  trackWidth: 2.2,
  wallHeight: 0.9,

  // Piece sizes (estimates)
  sizes: {
    straightLength: 6,
    sharpRadius: 4,
    wideRadius: 8,
    loopRadius: 3, loopOffset: 2.4, loopLead: 2,
    funnelTopRadius: 2.5, funnelBottomRadius: 0.8, funnelDepth: 3.5, funnelOut: 5,
    mergeLength: 6, switchLength: 6,
    diagRun: 4,
    shelfLength: 2.4, shelfWidth: 2.4,
    columnSize: 0.9, beamSize: 0.6
  },

  // Marble test (rolling, no friction yet). Tune these against real builds.
  marble: {
    diameter: 0.625,        // 5/8 in. glass marble
    inertiaFactor: 0.4,     // solid sphere rolling without slipping (I = 2/5 m r^2)
    gravity: 386.09,        // in/s^2
    bendLength: 8,          // paper track bends over about this many inches where two pieces meet at different slopes
    curvatureBaseline: 0.8, // inches used to measure how sharply the track bends
    step: 0.2,              // inches between simulation points
    visualScale: 1.8,       // marble drawn this much bigger than life so kids can see it
    stallTolerance: 0.0005  // inches of drop below which the marble counts as out of energy
  },

  // Piece colors (coaster colors are placeholders — set them to match your cardstock)
  colors: {
    frame: '#f4f2ec',
    straight: '#3b82f6',
    sharp: '#06b6d4',
    wide: '#22c55e',
    funnel: '#f59e0b',
    loop: '#8b5cf6',
    merge: '#84cc16',
    switch: '#64748b',
    flagged: '#e03b3b'
  }
};

// Palette + order-form names (matches the Day 1 order table)
PCP.PIECES = [
  { id: 'column',   group: 'frame',   label: 'Column',            order: 'Columns',                        hint: 'Click the base. The column grows up to the Placing height.' },
  { id: 'beam',     group: 'frame',   label: 'Beam',              order: 'Beams',                          hint: 'Click a column, then click another column.' },
  { id: 'diag',     group: 'frame',   label: 'Diagonal support',  order: 'Diagonal supports for the beam', hint: 'Click where it starts (it snaps to columns). R turns it.' },
  { id: 'shelf',    group: 'frame',   label: 'Shelf',             order: 'Shelf (to hold the track)',      hint: 'Click a column at the Placing height. R turns it.' },
  { id: 'straight', group: 'coaster', label: 'Straight Track',    order: 'Straight Track',                 hint: 'Click the base to start, or click near a green end to keep going.', drop: 1 },
  { id: 'sharp',    group: 'coaster', label: 'Sharp Curve',       order: 'Sharp Curve',                    hint: 'A tight 90° turn. F flips the turn direction.', drop: 1 },
  { id: 'wide',     group: 'coaster', label: 'Wide Curve',        order: 'Wide Curve',                     hint: 'A wide 90° turn. F flips the turn direction.', drop: 1 },
  { id: 'funnel',   group: 'coaster', label: 'Funnel',            order: 'Funnel',                         hint: 'The marble drops through the cone and exits below.', drop: 0 },
  { id: 'loop',     group: 'coaster', label: 'Loop',              order: 'Loop',                           hint: 'A full vertical loop. F flips the side it exits on.', drop: 0 },
  { id: 'merge',    group: 'coaster', label: 'Merge (optional)',  order: 'Merge (optional)',               hint: 'Two tracks join into one.', drop: 1 },
  { id: 'switch',   group: 'coaster', label: 'Switch (optional)', order: 'Switch (optional)',              hint: 'One track splits into two.', drop: 1 }
];
