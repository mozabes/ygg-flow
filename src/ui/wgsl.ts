import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { HighlightStyle, StreamLanguage, syntaxHighlighting, type StreamParser } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import type { WgslKind } from './codeKinds.ts';

const words = (text: string) => new Set(text.trim().split(/\s+/));
const KEYWORDS = words(
  'fn let var const override struct return if else for while loop break continue switch case ' +
    'default discard true false alias continuing',
);
const TYPES =
  /^(f32|i32|u32|f16|bool|vec[234][fiuh]?|mat[234]x[234][fh]?|array|ptr|sampler|texture_\w+|atomic|Point|Surface)$/;
const FUNCTIONS = words(`
  abs acos all any arrayLength asin atan atan2 ceil clamp cos cosh cross degrees determinant distance dot
  dpdx dpdy exp exp2 floor fma fract fwidth inverseSqrt length log log2 max min mix modf normalize pow
  radians reflect refract round saturate select sign sin sinh smoothstep sqrt step tan tanh
  textureDimensions textureLoad textureSample textureSampleLevel transpose trunc
`);

/**
 * What each kind of node gives to its code, beside WGSL itself. `src/engine/code.ts` and `src/engine/gpu/filters.ts` are
 * where these are made.
 */
const image = (name: string) => ({ [name]: `(uv) -> vec4f, the image ${name.toUpperCase()}` });
const HEARS = {
  num: '(i) -> f32, a channel of Numbers',
  band: '(0 to 1) -> f32, of Spectrum',
  wave: '(0 to 1) -> f32, of Wave',
  sides: '(0 to 1) -> vec2f, left and right of Wave',
};
const SPACE = { noise: '(at) -> f32, from -1 to 1', curl: '(at) -> vec3f, a current' };
const SETTINGS = { x: 'setting', y: 'setting', z: 'setting', w: 'setting', time: 'in seconds' };
interface Given {
  functions: Record<string, string>;
  names: Record<string, string>;
  fields: Record<string, string>;
}
const GIVEN: Record<WgslKind, Given> = {
  shader: {
    functions: { ...image('a'), ...image('b'), ...image('c'), ...image('d'), ...HEARS },
    names: { ...SETTINGS, aspect: 'width / height', size: 'in pixels' },
    fields: {},
  },
  shaderPoints: {
    functions: {
      before: '(i) -> Point, a frame ago',
      coming: '(i) -> Point, of the input',
      image: '(uv) -> vec4f',
      random: '(i, which) -> f32, from 0 to 1',
      ...SPACE,
      ...HEARS,
    },
    names: {
      ...SETTINGS,
      dt: 'since the last frame',
      aspect: 'width / height',
      event: 'above 0 when there is one',
      frame: 'its number',
      count: 'how many points',
      is_new: 'in its first frame',
    },
    fields: { at: 'vec3f', size: 'f32', color: 'vec4f', speed: 'vec3f', random: 'f32' },
  },
  shaderMaterial: {
    functions: { ...image('a'), ...image('b'), ...SPACE, ...HEARS },
    names: SETTINGS,
    fields: {
      color: 'vec3f',
      opacity: 'f32',
      rough: 'f32',
      metal: 'f32',
      glow: 'vec3f',
      normal: 'vec3f',
      lit: 'f32, 0 is without light',
      at: 'vec3f, on the mesh',
      place: 'vec3f, in the scene',
      uv: 'vec2f',
      to_eye: 'vec3f',
      copy: 'f32, its number',
    },
  },
};

interface State {
  isComment: boolean;
  deep: number;
}
const parser = ({ functions, names }: Given): StreamParser<State> => ({
  startState: () => ({ isComment: false, deep: 0 }),
  token(stream, state) {
    if (state.isComment) {
      if (stream.skipTo('*/')) {
        stream.match('*/');
        state.isComment = false;
      } else stream.skipToEnd();
      return 'comment';
    }
    if (stream.eatSpace()) return null;
    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match('/*')) {
      state.isComment = true;
      return 'comment';
    }
    if (stream.match(/^@\w+/)) return 'meta';
    if (stream.match(/^(0[xX][\da-fA-F]+[iu]?|(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?[fhiu]?)/)) return 'number';
    if (stream.match(/^\.\s*[A-Za-z_]\w*/)) return 'propertyName';
    const found = stream.match(/^[A-Za-z_]\w*/) as RegExpMatchArray | null;
    if (found) {
      const word = found[0];
      if (KEYWORDS.has(word)) return 'keyword';
      if (TYPES.test(word)) return 'typeName';
      // `a` and `x` are also what people call things of their own.
      if (stream.match(/^\s*\(/, false))
        return Object.hasOwn(functions, word) ? 'variableName.special' : 'variableName.function';
      return Object.hasOwn(names, word) ? 'variableName.special' : 'variableName';
    }
    const c = stream.next()!;
    if ('{(['.includes(c)) state.deep++;
    else if ('})]'.includes(c)) state.deep = Math.max(0, state.deep - 1);
    else return 'operator';
    return 'bracket';
  },
  indent: (state, after, { unit }) =>
    state.isComment ? null : Math.max(0, state.deep - (/^\s*[})\]]/.test(after) ? 1 : 0)) * unit,
  languageData: { commentTokens: { line: '//', block: { open: '/*', close: '*/' } }, indentOnInput: /^\s*[})\]]$/ },
});

const listed = (all: Record<string, string>, type: string): Completion[] =>
  Object.entries(all).map(([label, detail]) => ({ label, detail, type, boost: 1 }));
const plain = (all: Iterable<string>, type: string): Completion[] => [...all].map((label) => ({ label, type }));

/** The colors and the words to choose from, for the code of one kind of node. */
export function wgsl(kind: WgslKind) {
  const given = GIVEN[kind];
  const language = StreamLanguage.define(parser(given));
  const fields = listed(given.fields, 'property');
  const all = [
    ...listed(given.functions, 'function'),
    ...listed(given.names, 'variable'),
    ...plain(FUNCTIONS, 'function'),
    ...plain(KEYWORDS, 'keyword'),
    ...plain(['f32', 'i32', 'u32', 'bool', 'vec2f', 'vec3f', 'vec4f', 'mat2x2f', 'mat3x3f'], 'type'),
  ];
  const autocomplete = (it: CompletionContext): CompletionResult | null => {
    if (it.matchBefore(/\/\/.*/)) return null;
    // A number can have a dot too.
    const field = it.matchBefore(/[A-Za-z_)\]][\w]*\.\w*/);
    if (field)
      return fields.length
        ? { from: field.from + field.text.lastIndexOf('.') + 1, options: fields, validFor: /^\w*$/ }
        : null;
    const word = it.matchBefore(/[A-Za-z_]\w*/);
    return word || it.explicit ? { from: word?.from ?? it.pos, options: all, validFor: /^\w*$/ } : null;
  };
  return [language, language.data.of({ autocomplete })];
}

/** All from ygg-ui's tokens, so that it looks like the fields around it. */
const chrome = EditorView.theme(
  {
    '&': { height: '100%', color: 'var(--ygg-body-color)', fontSize: 'var(--ygg-font-size-x-small)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
      fontFamily: 'var(--ygg-font-mono)',
      fontWeight: 'var(--ygg-font-weight-normal)',
      lineHeight: '1.6',
    },
    '.cm-content': { caretColor: 'var(--ygg-text-strong)', paddingBlock: 'var(--ygg-spacing-small)' },
    '.cm-content ::selection': { backgroundColor: 'color-mix(in srgb, var(--ygg-color-primary-500) 35%, transparent)' },
    '.cm-gutters': {
      backgroundColor: 'var(--ygg-panel-background-color)',
      color: 'var(--ygg-text-faint)',
      border: 'none',
    },
    // The whole box gets lighter while it has the focus.
    '&.cm-focused, &.cm-focused .cm-gutters': {
      backgroundColor: 'color-mix(in srgb, var(--ygg-text-strong) 5%, var(--ygg-panel-background-color))',
    },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
      backgroundColor: 'color-mix(in srgb, var(--ygg-color-primary-500) 25%, transparent)',
    },
    '.cm-nonmatchingBracket, &.cm-focused .cm-nonmatchingBracket': {
      backgroundColor: 'var(--ygg-tint-danger-background)',
    },
    '.cm-tooltip': {
      backgroundColor: 'var(--ygg-panel-background-color)',
      color: 'var(--ygg-body-color)',
      border: '1px solid var(--ygg-panel-border-color)',
      borderRadius: 'var(--ygg-border-radius-small)',
      boxShadow: 'var(--ygg-shadow-medium)',
      fontSize: 'var(--ygg-font-size-x-small)',
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: 'var(--ygg-spacing-x-small) var(--ygg-spacing-small)' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: 'var(--ygg-tint-primary-background)',
      color: 'var(--ygg-text-strong)',
    },
    '.cm-completionDetail': { color: 'var(--ygg-text-muted)', fontStyle: 'normal' },
    '.cm-diagnostic': { padding: 'var(--ygg-spacing-small)' },
    '.cm-diagnostic-error': { borderLeft: 'none' },
    '.cm-lintRange-error': {
      backgroundImage: 'none',
      textDecoration: 'underline wavy var(--ygg-tint-danger-foreground)',
    },
  },
  { dark: true },
);
const colors = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--ygg-spectrum-violet)' },
  { tag: t.typeName, color: 'var(--ygg-spectrum-coral)' },
  { tag: t.number, color: 'var(--ygg-spectrum-amber)' },
  { tag: t.function(t.variableName), color: 'var(--ygg-spectrum-sky)' },
  { tag: [t.special(t.variableName), t.meta], color: 'var(--ygg-spectrum-mint)' },
  { tag: [t.variableName, t.propertyName], color: 'var(--ygg-text-strong)' },
  { tag: t.comment, color: 'var(--ygg-text-muted)', fontStyle: 'italic' },
  { tag: [t.operator, t.bracket], color: 'var(--ygg-text-muted)' },
]);
export const look = [chrome, syntaxHighlighting(colors)];
