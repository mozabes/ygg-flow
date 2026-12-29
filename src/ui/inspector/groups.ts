/** Headings for the nodes with many settings. What isn't named here comes first, without a heading. */
const GROUPS: Record<string, Record<string, string>> = {
  render: {
    Camera: 'around above distance lens lookUp lookAcross roll',
    Light: 'light shade shine power shadows shadowReach mirrors',
    'Mesh and points': 'color points glow streaks',
    Background: 'back opacity behind fog fogFrom',
    'Mirror and sharpness': 'mirrored mirrorAt sharp',
  },
  pointsFromTable: {
    Columns: 'x y z sizeBy colorBy',
    Look: 'width height depth size low high',
    Range: 'range xFrom xTo yFrom yTo zFrom zTo',
  },
  chart: {
    Numbers: 'type x y series seconds',
    Range: 'range low high',
    Look: 'sideways colors one two ink text words share turn tilt',
  },
  drift: {
    Start: 'count life width depth out',
    Movement: 'flow tall wander scale gravity drag',
    Look: 'size young old light',
  },
  stamps: {
    Shape: 'size sides turn way',
    Fill: 'inner outer own edge adds',
    Image: 'zoom spin',
    Border: 'line lineColor lineOpacity',
  },
  signalLine: {
    Line: 'how height long line gap glow both most',
    Colors: 'color last',
    Place: 'x y turned',
  },
  shapeCopies: {
    Copies: 'how count rows across up radius part',
    'From one to the next': 'each grow fade',
    Place: 'x y turn',
  },
  emit: {
    Start: 'rate burst life width',
    Movement: 'speed spread turn gravity wander drag',
    Look: 'size young old',
  },
  grid: {
    Points: 'columns rows layers',
    Size: 'width depth height stand',
    Waves: 'raise past',
    Look: 'size low high',
  },
  route: {
    Way: 'ahead behind bends hills length smooth seed',
    Points: 'gap size travel coarse every',
  },
  light: {
    Light: 'how color strength reach cone bulb',
    Place: 'x y z',
    Aim: 'aimX aimY aimZ',
  },
};

/** The group of a setting, or `undefined` if it has none. */
export const groupOf = (kind: string, key: string): string | undefined =>
  Object.entries(GROUPS[kind] ?? {}).find(([, keys]) => keys.split(' ').includes(key))?.[0];
export const groupsOf = (kind: string): string[] => Object.keys(GROUPS[kind] ?? {});
export const GROUPED = Object.entries(GROUPS).map(
  ([kind, groups]) => [kind, Object.values(groups).flatMap((it) => it.split(' '))] as const,
);
