// Only what utils/pdf.ts uses; the package has no types of its own.
declare module "fontkit" {
  export interface Font {
    hasGlyphForCodePoint(code: number): boolean;
  }
  export const create: (bytes: Uint8Array) => Font;
}
