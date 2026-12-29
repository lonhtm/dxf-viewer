/** The font of drawing symbols: AutoCAD's gdt.shx, and its kin of AutoCAD Mechanical (AMGDT) and
 * Inventor (AIGDT). Lower-case letters are symbols in it, and the other characters are themselves.
 *
 * A text says "n10" where the drawing shows a diameter of 10, so the letters must not show as such.
 * They are turned into code points of a private plane, which stay one character each in the layout
 * of a text, and which the text renderer draws with the strokes given here.
 */
import {ShapeUtils, Vector2} from "three"

/** The names a text or a style gives, with the line widths of the font and its file extension. */
const SYMBOL_FONT_RE = /^(ai|am)?gdt(ans)?(_iv\d+|_*)(\.(shx|ttf))?$/i
/** No name of a font is longer. It is compared for every part of a text. */
const MAX_FONT_NAME_LENGTH = 256
/** Such a font of another program has other letters. SolidWorks has one, SWGDT. */
const OTHER_SYMBOL_FONT_RE = /gdt/i
/** Solid Edge's font of symbols, of which one letter is known: O is the diameter sign. That is
 * inferred from drawings, where it stands alone beside a number, not read from the font.
 */
const SOLID_EDGE_FONT_RE = /^semeca1(\.ttf)?$/i
/** Letters of that font which are not known. A text with one is left as it is. */
const SOLID_EDGE_UNKNOWN_RE = /[A-NP-Za-z]/

/** Code point of a symbol, less the one of its letter. */
const SYMBOL_PLANE = 0xf0000
/** The same for a letter whose symbol is not known, which no font has. */
const UNKNOWN_PLANE = 0x100000

/** Width of a stroke, and space on each side of a symbol in a text, in heights of the text. */
const STROKE_WIDTH = 0.1
const SIDE_BEARING = 0.15

const CIRCLE_SEGMENTS = 48
const SLANT = 1 / Math.tan(Math.PI / 3)

/** @typedef {object} FontSymbol
 * @property {number} width
 * @property {number[][][]} lines Points of polylines.
 * @property {number[][][]} areas Points of filled triangles.
 *
 * Units are text heights, with zero in the middle of the height of the text and on the left edge.
 */

/** @returns {number[][]} Points of an arc. A whole circle ends in its first point. */
function Arc(cx, cy, r, from = 0, to = 360, segments = CIRCLE_SEGMENTS) {
    return Array.from({length: segments + 1}, (_, i) => {
        const a = (from + (to - from) * i / segments) * Math.PI / 180
        return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
    })
}

/** An arrow at 45 degrees, as both runout symbols have it. */
function RunoutArrow(x) {
    const d = 0.55 / Math.SQRT2
    const w = 0.13 / Math.SQRT2
    return {
        line: [[x, -0.6], [x + 1.2, 0.6]],
        area: [[x + 1.2, 0.6], [x + 1.2 - d - w, 0.6 - d + w], [x + 1.2 - d + w, 0.6 - d - w]]
    }
}

function Letter(...strokes) {
    return {width: 1.5, lines: [Arc(0.75, 0, 0.75), ...strokes], areas: []}
}

const runout = RunoutArrow(0)
const secondRunout = RunoutArrow(0.8)

/** Symbols of a feature control frame. Indexed by letter of the font gdt.shx.
 * @type {Map<string, FontSymbol>}
 */
export const symbols = new Map(Object.entries({
    /* Angularity */
    a: {width: 1.5, lines: [[[1.3, 0.43], [0, -0.43], [1.5, -0.43]]]},
    /* Perpendicularity */
    b: {width: 1.4, lines: [[[0, -0.6], [1.4, -0.6]], [[0.7, -0.6], [0.7, 0.6]]]},
    /* Flatness */
    c: {
        width: 1.2 + 0.8 * SLANT,
        lines: [[[0, -0.4], [1.2, -0.4], [1.2 + 0.8 * SLANT, 0.4], [0.8 * SLANT, 0.4], [0, -0.4]]]
    },
    /* Profile of a surface */
    d: {width: 1.6, lines: [[...Arc(0.8, -0.4, 0.8, 0, 180), [1.6, -0.4]]]},
    /* Circularity */
    e: {width: 1.1, lines: [Arc(0.55, 0, 0.55)]},
    /* Parallelism */
    f: {
        width: 0.5 + 1.2 * SLANT,
        lines: [[[0, -0.6], [1.2 * SLANT, 0.6]], [[0.5, -0.6], [0.5 + 1.2 * SLANT, 0.6]]]
    },
    /* Cylindricity: the slanted lines touch the circle */
    g: Cylindricity(),
    /* Circular runout */
    h: {width: 1.2, lines: [runout.line], areas: [runout.area]},
    /* Symmetry */
    i: {
        width: 1.6,
        lines: [[[0.35, 0.4], [1.25, 0.4]], [[0, 0], [1.6, 0]], [[0.35, -0.4], [1.25, -0.4]]]
    },
    /* Position */
    j: {width: 1.4, lines: [Arc(0.7, 0, 0.45), [[0, 0], [1.4, 0]], [[0.7, -0.7], [0.7, 0.7]]]},
    /* Profile of a line */
    k: {width: 1.6, lines: [Arc(0.8, -0.4, 0.8, 0, 180)]},
    /* Least material condition */
    l: Letter([[0.5, 0.45], [0.5, -0.45], [1.05, -0.45]]),
    /* Maximum material condition */
    m: Letter([[0.42, -0.42], [0.42, 0.42], [0.75, -0.1], [1.08, 0.42], [1.08, -0.42]]),
    /* Diameter */
    n: {
        width: 1.1,
        lines: [Arc(0.55, 0, 0.5), [[0.55 - 0.7 * SLANT, -0.7], [0.55 + 0.7 * SLANT, 0.7]]]
    },
    /* Projected tolerance zone */
    p: Letter([[0.52, -0.45], [0.52, 0.45], ...Arc(0.8, 0.22, 0.23, 90, -90, 12), [0.52, -0.01]]),
    /* Concentricity */
    r: {width: 1.4, lines: [Arc(0.7, 0, 0.7), Arc(0.7, 0, 0.4)]},
    /* Regardless of feature size */
    s: Letter([...Arc(0.75, 0.22, 0.22, 20, 270, 16), ...Arc(0.75, -0.22, 0.22, 90, -160, 16)]),
    /* Total runout */
    t: {
        width: 2, lines: [runout.line, secondRunout.line, [[0, -0.6], [0.8, -0.6]]],
        areas: [runout.area, secondRunout.area]
    },
    /* Straightness */
    u: {width: 1.5, lines: [[[0, 0], [1.5, 0]]]}
}))

function Cylindricity() {
    const r = 0.4
    const height = 1.2
    /* Horizontal distance from the center to a line at 60 degrees which touches the circle. */
    const d = r / Math.sin(Math.PI / 3)
    const lean = height / 2 * SLANT
    const cx = d + lean
    return {
        width: 2 * cx,
        lines: [
            Arc(cx, 0, r),
            [[cx - d - lean, -height / 2], [cx - d + lean, height / 2]],
            [[cx + d - lean, -height / 2], [cx + d + lean, height / 2]]
        ]
    }
}

/** Symbols of the notes at a hole, which no feature control frame has.
 * @type {Map<string, FontSymbol>}
 */
const noteSymbols = new Map(Object.entries({
    /* Square */
    o: {width: 1, lines: [[[0, -0.5], [1, -0.5], [1, 0.5], [0, 0.5], [0, -0.5]]], areas: []},
    /* Counterbore */
    v: {width: 1.4, lines: [[[0, 0.35], [0, -0.35], [1.4, -0.35], [1.4, 0.35]]], areas: []},
    /* Countersink */
    w: {width: 1.4, lines: [[[0, 0.35], [0.7, -0.35], [1.4, 0.35]]], areas: []},
    /* Depth */
    x: {
        width: 1, lines: [[[0, 0.5], [1, 0.5]], [[0.5, 0.5], [0.5, -0.2]]],
        areas: [[[0.5, -0.5], [0.72, -0.1], [0.28, -0.1]]]
    }
}))

/** @param {?string} name Font as named by a format code of a text or by a text style.
 * @returns {boolean} True for a font whose letters are known.
 */
export function IsSymbolFont(name) {
    return IsFontNamed(SYMBOL_FONT_RE, name)
}

function IsFontNamed(re, name) {
    return (name?.length ?? 0) <= MAX_FONT_NAME_LENGTH && re.test(name?.trim() ?? "")
}

/** Turn the letters of a text which are symbols in its font into code points of their own, or into
 * the character `%%c` stands for where the symbol is the diameter sign of Solid Edge.
 *
 * @param {string} text
 * @param {?string} fontName
 * @returns {string} The same text for an ordinary font.
 */
export function EncodeSymbols(text, fontName) {
    if (IsFontNamed(SOLID_EDGE_FONT_RE, fontName)) {
        return SOLID_EDGE_UNKNOWN_RE.test(text) ? text : text.replaceAll("O", "\u2205")
    }
    const isKnown = IsSymbolFont(fontName)
    const isOther = !isKnown &&
        OTHER_SYMBOL_FONT_RE.test(fontName?.slice(0, MAX_FONT_NAME_LENGTH) ?? "")
    if (!isKnown && !isOther) {
        return text
    }
    /* What lies above ASCII in the font are symbols as well, except for the characters which a
     * text names by a code, as `%%p` does.
     */
    return text.replace(/[a-z`~\x80-\xaf\xb2-\xd7\xd9-\xff]/g, c => {
        if (isKnown && c === "`") {
            return "\xb1"
        }
        const known = isKnown && (symbols.has(c) || noteSymbols.has(c))
        return String.fromCodePoint((known ? SYMBOL_PLANE : UNKNOWN_PLANE) + c.codePointAt(0))
    })
}

/** @typedef {object} SymbolGlyph Units are text heights, with zero on the base line.
 * @property {number} advance
 * @property {{xMin: number, xMax: number, yMin: number, yMax: number}} bounds
 * @property {Vector2[]} vertices
 * @property {number[]} indices Triangles, clockwise as the ones of a font are.
 */

/** @param {string} char Code point from EncodeSymbols().
 * @returns {?SymbolGlyph} Null for any other character.
 */
export function GetSymbolGlyph(char) {
    const letter = String.fromCodePoint(Math.max(char.codePointAt(0) - SYMBOL_PLANE, 0))
    const symbol = symbols.get(letter) ?? noteSymbols.get(letter)
    if (!symbol) {
        return null
    }
    const vertices = []
    const indices = []
    const Place = ([x, y]) => new Vector2(x + SIDE_BEARING, y + 0.5)

    function AddPolygon(points) {
        if (!ShapeUtils.isClockWise(points)) {
            points.reverse()
        }
        for (let i = 2; i < points.length; i++) {
            indices.push(vertices.length, vertices.length + i - 1, vertices.length + i)
        }
        vertices.push(...points)
    }

    for (const line of symbol.lines) {
        const points = line.map(Place)
        for (let i = 1; i < points.length; i++) {
            const [a, b] = [points[i - 1], points[i]]
            const along = b.clone().sub(a).setLength(STROKE_WIDTH / 2)
            const across = new Vector2(-along.y, along.x)
            /* Longer by half of the width at both ends, so that corners are closed. */
            const [from, to] = [a.clone().sub(along), b.clone().add(along)]
            AddPolygon([from.clone().add(across), to.clone().add(across),
                        to.clone().sub(across), from.clone().sub(across)])
        }
    }
    for (const area of symbol.areas ?? []) {
        AddPolygon(area.map(Place))
    }
    const xs = vertices.map(v => v.x)
    const ys = vertices.map(v => v.y)
    return {
        advance: symbol.width + 2 * SIDE_BEARING,
        bounds: {xMin: Math.min(...xs), xMax: Math.max(...xs),
                 yMin: Math.min(...ys), yMax: Math.max(...ys)},
        vertices, indices
    }
}
