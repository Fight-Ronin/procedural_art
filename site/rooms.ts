/**
 * What the public page adds to a piece: its room colours, one sentence, the
 * three parameters worth handing to a stranger, and how its first frames start.
 */
export interface Room {
  /** Band and header colour, taken from the picture's own edge. */
  ground: string;
  ink: string;
  about: string;
  /** Uniform names; `uName|Label` shortens a label that would wrap. */
  knobs: string[];
  /** Simulation steps to run before a stateful piece is shown. */
  warm?: number;
  /** Simulation step at which the picture is finished and held. */
  end?: number;
  /** Samples per pixel come in multiples of this: 002 stratifies wavelength over five. */
  strata?: number;
  /** The knobs and presets set the START of the simulation, so a change begins it again. */
  regrow?: boolean;
  /** Quality changes this picture, not only its noise, so it is never lowered. */
  fine?: boolean;
  /** Growth ends at this step and the piece goes on collecting light (Player.develop). */
  develop?: number;
  /** Dragging the picture moves this lamp: uniform names of its azimuth and height, in degrees. */
  lamp?: [string, string];
  /** Deepest zoom. A simulation has a grid, so it stops earlier. */
  deep?: number;
}
export const ROOMS: Record<string, Room> = {
  '001': { ground: '#150d2b', ink: '#fdd59a', knobs: ['uWarp', 'uScale', 'uBands'], fine: true,
    about: 'Noise bent by noise. One layer displaces where the next is read, and contour lines trace the result.' },
  '002': { ground: '#a3a9b6', ink: '#0c1a20', knobs: ['uTwist', 'uSpread|Separation', 'uDisperse'], strata: 5,
    about: 'Welded glass rings. Each wavelength refracts by its own amount, so the edges split into colour.' },
  '003': { ground: '#04070e', ink: '#a8dbe4', knobs: ['uFeed', 'uKill', 'uRelief'], deep: 12,
    about: 'Two chemicals react and diffuse (Gray and Scott, 1984). Spots grow, divide and pack until the plane is full.' },
  '004': { ground: '#2b2219', ink: '#e8dcc4', knobs: ['uFlowScale', 'uFlowAmp|Flow', 'uCellScale|Cells'], fine: true,
    about: 'A cell pattern smeared along a divergence-free flow until it reads as silt in moving water.' },
  '005': { ground: '#c9c1ac', ink: '#1a2433', knobs: ['uFoldScale', 'uDist|Distance', 'uSunYaw'], deep: 24,
    about: 'The inside of a Mandelbox, lit by one sun. Nine folds of one rule build all of it.' },
  '006': { ground: '#0b0a08', ink: '#f0c98a', knobs: ['uAperture', 'uHaze', 'uColumns'],
    about: 'A ring of columns under one small opening. The shaft is light scattered by the air, not a drawn beam.' },
  '007': { ground: '#e8e0d2', ink: '#171a21', knobs: ['uScale', 'uSplit|Splitting', 'uAccent'],
    about: 'A square divided, and divided again wherever a slow field asks for it. Every mark is an exact distance.' },
  '008': { ground: '#050202', ink: '#ffb070', knobs: ['uMajor|Radius', 'uTwist', 'uFloor|Sparseness'],
    about: 'A ring of gas that emits and absorbs its own light. The core is brighter than a screen can show.' },
  '009': { ground: '#020108', ink: '#e7a7b4', knobs: ['uFold', 'uRing', 'uGlow'], fine: true,
    about: 'A shell of glowing gas, folded over and over by the same operator.' },
  '010': { ground: '#12141c', ink: '#ffd9a0', knobs: ['uFlow', 'uFlowRate', 'uSpread'], warm: 40, deep: 12,
    about: 'Points sent through one formula again and again. The curves are where they keep landing.' },
  '011': { ground: '#080b10', ink: '#a6e3d3', knobs: ['uSenseAngle|Sense angle', 'uSenseDist|Sense reach', 'uTurn|Turning'], warm: 30, deep: 12,
    about: 'Agents that sense their own trail and steer towards it (Jones, 2010). No rule mentions a network.' },
  '013': { ground: '#2a2f31', ink: '#dfe9e6', knobs: ['uSwell|Swell', 'uFocus|Focus', 'uDisperse|Dispersion'], warm: 30, deep: 12,
    about: 'Sunlight through moving water, landing on a sloping floor. The bright lines are where rays pile up.' },
  '014': { ground: '#0d1627', ink: '#cdeaf8', knobs: ['uK', 'uWobble', 'uAfterglow'], end: 560, deep: 12,
    about: 'Ice growing into undercooled water (Kobayashi, 1993). Each ring records the water it grew in.' },
  '015': { ground: '#8a7f6d', ink: '#14120d', knobs: ['uSun|Sun height', 'uTiltLog', 'uTau|Cirrus'], warm: 24, deep: 12,
    about: 'Halos from falling ice crystals, traced photon by photon. The sun sits behind the highest peak.' },
  '016': { ground: '#03070c', ink: '#7fe3ee', knobs: ['uMass|Ejecta mass', 'uWall|Cloud wall', 'uContrast|Clouds'], end: 420, deep: 12, regrow: true,
    about: 'A star explodes into uneven gas. The blue rim is the shock, the gold is the star, and the pupil is what the shock has not reached.' },
  '017': { ground: '#07060d', ink: '#a9f5cf', knobs: ['uEnergy|Electron energy', 'uShear', 'uRays'], fine: true, warm: 90, deep: 12,
    about: 'An aurora from directly underneath. Every ray follows the magnetic field, and they all meet overhead.' },
  '018': { ground: '#050506', ink: '#e9ecf4', knobs: ['uSpread|Dispersion', 'uBeam|Beam', 'uRipple|Ripple'], warm: 3, deep: 12,
    develop: 480, lamp: ['uLightAz', 'uLightEl'],
    about: 'Crystals growing through one white beam. Every colour on the floor is where a photon landed after the glass had bent it.' },
  '019': { ground: '#050505', ink: '#e4dfd6', knobs: ['uVent|Eruption', 'uThin|Thinning', 'uDetail|Grain'], warm: 120, deep: 6,
    lamp: ['uLightAz', 'uLightEl'],
    about: 'Volcanic ash from above. The air is solved as a fluid, so the smoke rolls, tears and lets clean air in.' },
  '020': { ground: '#0d1820', ink: '#cfe6ee', knobs: ['uColour|Iridescence', 'uAperture|Depth of field', 'uSway|Sway'], deep: 16,
    lamp: ['uLightAz', 'uLightEl'],
    about: 'A comb jelly. Eight rows of plates beat in waves, and each plate shows colour only while its cilia face the lamp.' },
};
