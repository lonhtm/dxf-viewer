/** Feature control frames: the content of TOLERANCE entities, and their layout.
 *
 * A symbol which is not known for certain fails the whole entity, since a frame with a wrong or a
 * missing symbol states another tolerance than the drawing does.
 */
import {EncodeSymbols, IsSymbolFont, symbols} from "./SymbolFont.js"
import {ParseSpecialChars} from "./TextRenderer.js"

/** Height of a row, in heights of its text. */
const ROW_HEIGHT = 2
/** Space on each side of the content of a cell, in heights of its text. */
const CELL_PADDING = 0.5
/** Space between the parts of a cell, in heights of its text. */
const ITEM_GAP = 0.2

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
 * @param {?string} fontName Font of its style.
 * @returns {ToleranceItem[][][]} Rows and cells without content are left out.
 * @throws {Error} When something in it is not known.
 */
export function ParseTolerance(content, fontName = null) {
    const rows = [[[]]]
    const fonts = [fontName]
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
                    fonts[fonts.length - 1] = name
                    if (!IsSymbolFont(name) && /gdt/i.test(name)) {
                        throw new Error(`Unknown font of tolerance symbols: ${name}`)
                    }
                }
                i += end
            } else {
                throw new Error(`Unknown format code in a tolerance: ${code}`)
            }
        } else if (/^%%[a-z%]/i.test(rest)) {
            text += rest.slice(0, 3)
            i += 2
        } else {
            const shown = EncodeSymbols(c, fonts.at(-1))
            if (shown.codePointAt(0) <= 0xffff) {
                text += shown
            } else if (IsSymbolFont(fonts.at(-1)) && symbols.has(c)) {
                FinishText()
                Cell().push({symbol: c})
            } else {
                throw new Error(`Unknown tolerance symbol: ${c}`)
            }
        }
    }
    FinishText()

    return rows.map(cells => cells.filter(items => items.length > 0))
        .filter(cells => cells.length > 0)
}

/** @param {string} content
 * @param {?string} fontName Font of its style.
 * @returns {string[]} The texts it shows, which are drawn with a font.
 */
export function GetToleranceTexts(content, fontName) {
    return ParseTolerance(content, fontName).flat(2).filter(item => item.text)
        .map(item => item.text)
}

/** Lay a feature control frame out, for a text height of 1 and with zero in the insertion point,
 * which is the middle of the left edge of its first row.
 *
 * Two tolerances of the same characteristic share its symbol, whose cell then spans both rows.
 *
 * @param {string} content Content of the TOLERANCE entity.
 * @param {function(string): number} GetTextWidth
 * @param {?string} fontName Font of its style.
 * @returns {{frame: number[][][], lines: number[][][], areas: number[][][],
 *  texts: Array<{text: string, x: number, y: number}>}} The frame and the symbols as points of
 *  polylines, and the arrowheads of symbols as points of triangles. A text is placed by the left
 *  end of the middle of its height.
 */
export function LayOutTolerance(content, GetTextWidth, fontName = null) {
    const rows = ParseTolerance(content, fontName)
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
