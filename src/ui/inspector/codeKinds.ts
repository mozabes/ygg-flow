/** The nodes whose code is WGSL. It is apart from `wgsl.ts`, which only loads together with the editor. */
const KINDS = ['shader', 'shaderPoints', 'shaderMaterial'] as const;
export type WgslKind = (typeof KINDS)[number];
export const hasWgsl = (kind: string): kind is WgslKind => (KINDS as readonly string[]).includes(kind);
