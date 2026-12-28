/** Feature control frames: the content of TOLERANCE entities, and their layout.
 *
 * The symbols are drawn here as strokes, because they come from AutoCAD's font gdt.shx, which no
 * other font can stand in for: its letters would be read as letters. A symbol which is not known
 * for certain fails the whole entity, since a frame with a wrong or a missing symbol states another
 * tolerance than the drawing does.
 */
import {ParseSpecialChars} from "./TextRenderer.js"

/** Font of the symbols, as named by a file or a text style: gdt, gdt.shx, and its line widths. */
const SYMBOL_FONT_RE = /^gdt(_iv\d+)?(\.shx)?$/i
/** Height of a row, in heights of its text. */
const ROW_HEIGHT = 2
/** Space on each side of the content of a cell, in heights of its text. */
const CELL_PADDING = 0.5
/** Space between the parts of a cell, in heights of its text. */
const ITEM_GAP = 0.2

const CIRCLE_SEGMENTS = 48
const SLANT = 1 / Math.tan(Math.PI / 3)

/** @typedef {object} ToleranceSymbol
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

/** Indexed by letter of the font gdt.shx.
 * @type {Map<string, ToleranceSymbol>}
 */
const symbols = new Map(Object.entries({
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

/** @typedef {object} ToleranceItem Either a text or a symbol.
 * @property {?string} text
 * @property {?string} symbol Letter in the font of the symbols.
 */

/** Split the content of a TOLERANCE entity into rows, cells, and what stands in them.
 *
 * Rows are separated by `^J` and cells by `%%v`. A symbol is a lower-case letter in the font gdt,
 * which is selected as in an MTEXT: `{\Fgdt;j}`.
 *
 * @param {string} content
 * @returns {ToleranceItem[][][]} Rows without content and cells without content are left out.
 * @throws {Error} When something in it is not known.
 */
export function ParseTolerance(content) {
    const rows = [[[]]]
    const fonts = [false]
    let text = ""

    function Cell() {
        return rows.at(-1).at(-1)
    }
    function FinishText() {
        const value = ParseSpecialChars(text).trim()
        text = ""
        if (value !== "") {
            Cell().push({text: value})
        }
    }

    for (let i = 0; i < content.length; i++) {
        const c = content[i]
        const rest = content.slice(i)
        if (/^%%v/i.test(rest)) {
            FinishText()
            rows.at(-1).push([])
            i += 2
        } else if (/^\^J/i.test(rest)) {
            FinishText()
            rows.push([[]])
            i++
        } else if (c === "{") {
            FinishText()
            fonts.push(fonts.at(-1))
        } else if (c === "}") {
            FinishText()
            if (fonts.length > 1) {
                fonts.pop()
            }
        } else if (c === "\\") {
            const [code] = rest.match(/^\\(?:U\+[0-9a-f]{4}|M\+[0-9a-f]{5}|.)/is) ?? [""]
            if (code.length > 2) {
                text += code
                i += code.length - 1
            } else if (/^\\[{}\\]$/.test(code)) {
                text += code[1]
                i++
            } else if (code === "\\~") {
                text += " "
                i++
            } else if (/^\\[LlOoKk]$/.test(code)) {
                /* Lines under, over and through a text. */
                i++
            } else if (/^\\[FfHWQTACcp]$/.test(code)) {
                const end = rest.indexOf(";")
                if (end < 0) {
                    throw new Error(`Unfinished format code in a tolerance: ${rest}`)
                }
                if (/f/i.test(code)) {
                    FinishText()
                    const name = rest.slice(2, end).split("|")[0].trim()
                    fonts[fonts.length - 1] = SYMBOL_FONT_RE.test(name)
                    if (!fonts.at(-1) && /gdt/i.test(name)) {
                        throw new Error(`Unknown font of tolerance symbols: ${name}`)
                    }
                }
                i += end
            } else {
                throw new Error(`Unknown format code in a tolerance: ${code}`)
            }
        } else if (fonts.at(-1) && c >= "a" && c <= "z") {
            FinishText()
            if (!symbols.has(c)) {
                throw new Error(`Unknown tolerance symbol: ${c}`)
            }
            Cell().push({symbol: c})
        } else {
            text += c
        }
    }
    FinishText()

    return rows.map(cells => cells.filter(items => items.length > 0))
        .filter(cells => cells.length > 0)
}

/** @param {string} content
 * @returns {string[]} The texts it shows, which are drawn with a font.
 */
export function GetToleranceTexts(content) {
    return ParseTolerance(content).flat(2).filter(item => item.text).map(item => item.text)
}

/** Lay a feature control frame out, for a text height of 1 and with zero in the insertion point,
 * which is the middle of the left edge of its first row.
 *
 * Two tolerances of the same characteristic share its symbol, whose cell then spans both rows.
 *
 * @param {string} content Content of the TOLERANCE entity.
 * @param {function(string): number} GetTextWidth
 * @returns {{frame: number[][][], lines: number[][][], areas: number[][][],
 *  texts: Array<{text: string, x: number, y: number}>}} The frame and the symbols as points of
 *  polylines, and the arrowheads of symbols as points of triangles. A text is placed by the left
 *  end of the middle of its height.
 */
export function LayOutTolerance(content, GetTextWidth) {
    const rows = ParseTolerance(content)
    const result = {frame: [], lines: [], areas: [], texts: []}
    const isShared = rows.length > 1 && rows[0].length > 1 && rows[1].length > 1 &&
        IsSameSymbol(rows[0][0], rows[1][0])

    const GetWidth = item => item.symbol ? symbols.get(item.symbol).width : GetTextWidth(item.text)

    function PlaceItems(items, x, y) {
        for (const item of items) {
            if (item.symbol) {
                const symbol = symbols.get(item.symbol)
                const Move = ([px, py]) => [x + px, y + py]
                result.lines.push(...symbol.lines.map(points => points.map(Move)))
                result.areas.push(...(symbol.areas ?? []).map(points => points.map(Move)))
            } else {
                result.texts.push({text: item.text, x, y})
            }
            x += GetWidth(item) + ITEM_GAP
        }
    }

    rows.forEach((cells, rowIndex) => {
        const y = 0 - rowIndex * ROW_HEIGHT
        const top = y + ROW_HEIGHT / 2
        const bottom = y - ROW_HEIGHT / 2
        let left = 0
        cells.forEach((items, cellIndex) => {
            const width = items.reduce((sum, item) => sum + GetWidth(item), 0) +
                (items.length - 1) * ITEM_GAP + 2 * CELL_PADDING
            const right = left + width
            const sharesCell = isShared && cellIndex === 0
            if (sharesCell && rowIndex === 0) {
                PlaceItems(items, left + CELL_PADDING, y - ROW_HEIGHT / 2)
                result.frame.push([[left, top], [right, top], [right, bottom - ROW_HEIGHT],
                                   [left, bottom - ROW_HEIGHT], [left, top]])
            } else if (!sharesCell || rowIndex > 1) {
                PlaceItems(items, left + CELL_PADDING, y)
                result.frame.push([[left, top], [right, top], [right, bottom], [left, bottom],
                                   [left, top]])
            }
            left = right
        })
    })
    return result
}

function IsSameSymbol(a, b) {
    return a.length === 1 && b.length === 1 && a[0].symbol !== undefined &&
        a[0].symbol === b[0].symbol
}
