/* Paper Roller Coaster Planner: settings you can edit.
   All lengths are in inches. Piece sizes come from measuring the printed templates
   (Gatt paper roller coaster sheets) and built pieces. Retune anything here. */
window.PCP = window.PCP || {};

PCP.CONFIG = {
  // The foam-core base: about 51 cm x 81 cm = roughly 20 in. x 32 in.
  base: { length: 32, width: 20, thickness: 0.5, guideInset: 1 },
  grid: 1,                 // snap size for placing pieces
  snapRadius: 60,          // pixels: how close the cursor must be to snap onto something
  significantHeight: 20,   // "significant height" turns green at this track height
  tallColumn: { enabled: true, every: 18 },  // a column stack taller than this needs a beam (enabled:false turns it off)
  maxUnsupportedSpan: 10.5,   // inches of track in a row with nothing under it before a warning
  maxPlacingHeight: 60,
  dropMin: -6, dropMax: 8, // allowed track drop per piece (negative = uphill)

  trackWidth: 0.87,        // floor width of the track (2.2 cm)
  wallHeight: 0.63,        // wall height of the track (1.6 cm)

  sizes: {
    straightLength: 10.3,
    // curves: radius of the track's center line. "Across" a 180-degree curve = 2 x radius
    sharpRadius: 1.4,        // about 7 cm across
    wideRadius: 1.8,         // about 9 cm across
    turnMin: 30, turnMax: 180, turnStep: 15, turnDefault: 90,
    // loop: 7.5 cm tall, entry and exit side by side, 2.75 in. wide at the bottom
    loopRadius: 1.45, loopOffset: 1.88, loopLead: 0.5,
    // funnel: 16 cm rim, rim 5 cm above the exit, entry sticks out 7 cm
    funnelRimRadius: 3.15, funnelHoleRadius: 0.45, funnelDepth: 1.97, funnelEntry: 2.76, funnelExit: 2.0, funnelTurns: 1.75,
    mergeLength: 10.3, switchLength: 10.3,
    // frame
    columnSize: 0.87,        // 22 mm square
    columnLength: 11,        // full paper column
    columnFoot: 1,           // bottom 1 in. splays out into feet on the base (so it stands 10 in.)
    columnOverlap: 1,        // a column stacked on another slides 1 in. over it
    columnMin: 3,            // shortest a trimmed column can be
    beamLength: 8.4, beamSize: 0.6,
    hillUp: -1.5, hillDown: 3.5,   // the one-click camel back hill: an uphill straight, then a downhill straight
    diagShort: 4.2, diagLong: 6.3,
    shelfMax: 3.15, shelfDefault: 3.15, shelfWidth: 0.9   // shelf sticks out up to 8 cm; can be cut shorter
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

  // Piece colors (coaster colors are placeholders: set them to match your cardstock)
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
  { id: 'column',   group: 'frame',   label: 'Column',              order: 'Columns',                        hint: 'Click the base to stand a column (its foot stays inside the 1 in. guide line). Click the top of a column to stack another.' },
  { id: 'beam',     group: 'frame',   label: 'Beam',                order: 'Beams',                          hint: 'Click a spot on a column, then click a second spot on a column or beam at the same height. Up to 8.4 in.' },
  { id: 'diag',     group: 'frame',   label: 'Diagonal (short)',    order: 'Diagonal supports for the beam', hint: 'Click a spot on a column, then a spot on a beam, another column, or the base. Up to 4.2 in. long.' },
  { id: 'diagL',    group: 'frame',   label: 'Diagonal (long)',     order: 'Diagonal supports for the beam', hint: 'Click a spot on a column, then a spot on a beam, another column, or the base. Up to 6.3 in. long.' },
  { id: 'shelf',    group: 'frame',   label: 'Shelf',               order: 'Shelf (to hold the track)',      hint: 'Click a spot on a column. R turns it. Cut it shorter in the Selected piece box (up to 3.15 in.).' },
  { id: 'straight', group: 'coaster', label: 'Straight Track',      order: 'Straight Track',                 hint: 'Click the base, a shelf, a column, or a beam to start. Bring it near a green ring and it snaps on. R turns it.', drop: 1 },
  { id: 'sharp',    group: 'coaster', label: 'Sharp Curve',         order: 'Sharp Curve',                    hint: 'A tight curve. + and - change how far it turns (30 to 180 degrees). F flips the direction.', drop: 1 },
  { id: 'wide',     group: 'coaster', label: 'Wide Curve',          order: 'Wide Curve',                     hint: 'A wide curve. + and - change how far it turns (30 to 180 degrees). F flips the direction.', drop: 1 },
  { id: 'hill',     group: 'coaster', label: 'Camel Back Hill',     order: 'Straight Track',                 hint: 'One click adds an uphill track and a downhill track (two straight tracks you can change). Put it after a drop so the top of the hump is lower than the start.' },
  { id: 'funnel',   group: 'coaster', label: 'Funnel',              order: 'Funnel',                         hint: 'The marble spirals down the dish and leaves through the hole. F flips the spin.', drop: 0 },
  { id: 'loop',     group: 'coaster', label: 'Loop',                order: 'Loop',                           hint: 'A vertical loop. The entry and exit sit side by side. F flips the side it exits on.', drop: 0 },
  { id: 'merge',    group: 'coaster', label: 'Merge (optional)',    order: 'Merge (optional)',               hint: 'Two tracks join into one.', drop: 1 },
  { id: 'switch',   group: 'coaster', label: 'Switch (optional)',   order: 'Switch (optional)',              hint: 'One track splits into two.', drop: 1 }
];

// What the marble says when it rolls off the table after a good run (one is picked at random).
// Edit, add, or remove lines freely.
PCP.LOST_MARBLE_MESSAGES = [
  "Uh oh! I rolled off the table. Go find me!",
  "Whoops! Mr. Ward will be mad if we lose me. Find me fast!",
  "Great ride! Terrible landing. Come find me!",
  "Marble down! Marble down! Grab me before Mr. Ward sees!",
  "I think I rolled under a desk. Good luck!",
  "Lost marble alert! Everybody check the floor!",
  "Mr. Ward counts these marbles. Please find me.",
  "I escaped! Now go catch me.",
  "Plot twist: I'm on the floor.",
  "Gravity got me. Now you go get me!",
  "Search party needed! I rolled away!",
  "If you lose me, Mr. Ward will not be happy. Just saying.",
  "Ouch! That was a long way down. Find me please!",
  "Physics says I keep rolling. Physics is not helping you find me.",
  "Don't tell Mr. Ward I'm missing. Just find me!",
  "I rolled right off the table. This is awkward.",
  "Shhh... if Mr. Ward asks, I was never lost.",
  "Where am I? Somewhere on the floor. Hurry!"
];
