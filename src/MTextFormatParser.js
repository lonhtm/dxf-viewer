/** Parses MTEXT formatted text into more convenient intermediate representation. The MTEXT
 * formatting is not well documented, the only sources I found:
 * https://web.archive.org/web/20250910173415/https://adndevblog.typepad.com/autocad/2017/09/dissecting-mtext-format-codes.html
 * https://ezdxf.readthedocs.io/en/stable/dxfentities/mtext.html#mtext-inline-codes
 */

import colorTable from "./parser/AutoCadColorIndex.js"
import {EncodeSymbols} from "./SymbolFont.js"

const State = Object.freeze({
    TEXT: 0,
    ESCAPE: 1,
    /* Parsing \S stacking code user data. */
    STACK: 2,
    /* Parsing the character after "^" in a caret control code. */
    CARET: 3
})

const EntityType = Object.freeze({
    TEXT: 0,
    SCOPE: 1,
    PARAGRAPH: 2,
    NON_BREAKING_SPACE: 3,
    /** "alignment" property is either "r", "c", "l", "j", "d" for right, center, left, justify
     * (seems to be the same as left), distribute (justify) alignment, or "*" to reset to the
     * default. Anything else is treated as the default as well.
     */
    PARAGRAPH_ALIGNMENT: 4,
    /** \Cxxx color code. "color" property specified (index resolved to actual color value). */
    COLOR: 5,
    /** \S stacking code. "numerator", "denominator" and "divider" properties specified. The
     * divider is "^" for a tolerance-style stack without a divider line, "/" for a horizontal
     * fraction, "#" for a diagonal one.
     */
    STACK: 6,
    /** "^I" tabulator control code, or a literal tab character. Advances to the next tab stop. */
    TAB: 7,
    /** What follows has another width factor, by a \W code, by the end of its scope, or by the text
     * style. "factor" property specified, which holds whatever scope the next entities are in.
     */
    WIDTH_FACTOR: 8
    /* Many others are not yet implemented. */
})

/** Single letter format codes which only change the looks of the text after them. */
const shortFormats = new Set([
    "L", "l", "O", "o", "K", "k"
])

/** Single letter format codes which set apart what is before and after them. In a dimension, "X"
 * starts the text under its line. "N" starts another column.
 */
const breakFormats = new Set([
    "P", "X", "N"
])

/* No part of these may take a character which the one after it takes as well: a long run of it,
 * with no ";" behind, would be shared out between them in every way there is.
 */
const NUMBER_ARGUMENT = /\s*(?:[-+\d.][\d.]*(?:e[-+]?\d+)?x?\s*)?;/iy
const FONT_ARGUMENT = /[^\\{};]*;/y

/** What format codes with an argument have after their letter. Anything else is no such code, and
 * is shown as it stands: to look for the next ";" instead would take away the text before it.
 */
const longFormats = new Map([
    ["f", FONT_ARGUMENT], ["F", FONT_ARGUMENT],
    ["p", /[-+\w.,* ]*;/y],
    ["A", NUMBER_ARGUMENT], ["C", NUMBER_ARGUMENT], ["c", NUMBER_ARGUMENT],
    ["H", NUMBER_ARGUMENT], ["Q", NUMBER_ARGUMENT], ["T", NUMBER_ARGUMENT],
    ["W", NUMBER_ARGUMENT]
])

const validEscapes = new Set([
    "\\", "{", "}"
])

/** Characters which separate numerator from denominator in a \S stacking code. */
const stackDividers = new Set([
    "^", "/", "#"
])

/** Go through what a parser made of a text in its order, without the scopes. They are not followed
 * by recursion: a text may open more of them than there is room for on the stack.
 *
 * @param {MTextFormatEntity[]} items
 * @returns {Generator<MTextFormatEntity>}
 */
export function* FlattenScopes(items) {
    const stack = [items[Symbol.iterator]()]
    while (stack.length > 0) {
        const {value, done} = stack.at(-1).next()
        if (done) {
            stack.pop()
        } else if (value.type === EntityType.SCOPE) {
            stack.push(value.content[Symbol.iterator]())
        } else {
            yield value
        }
    }
}

export class MTextFormatParser {

    /**
     * @param {?string} fontName Font of the text style.
     * @param {number} widthFactor Width factor of the text style.
     */
    constructor(fontName = null, widthFactor = 1) {
        this.fontName = fontName
        this.widthFactor = widthFactor
        this.entities = []
    }

    Parse(text) {
        const n = text.length
        let textStart = 0
        let state = State.TEXT
        let scopeStack = []
        const formatStack = []
        let curEntities = this.entities
        let curPos = 0
        /* Font and width factor of the current scope. */
        let fontName = this.fontName
        let widthFactor = 1
        const _this = this

        function EmitText() {
            if (state !== State.TEXT || textStart === curPos) {
                return
            }
            curEntities.push({
                type: EntityType.TEXT,
                content: EncodeSymbols(text.slice(textStart, curPos), fontName)
            })
            textStart = curPos
        }

        function EmitEntity(type) {
            curEntities.push({type: type})
        }

        function EmitColor(argument) {
            const colorIndex = parseInt(argument)
            if (isNaN(colorIndex)) {
                return
            }
            if (colorIndex < 1 || colorIndex > 255) {
                return
            }
            /* We actually allow whole color table indices for better compatibility. */
            curEntities.push({type: EntityType.COLOR, color: colorTable[colorIndex]})
        }

        /** The color of a \c code, which has red in its lowest byte. */
        function EmitTrueColor(argument) {
            const value = parseInt(argument)
            if (!isNaN(value)) {
                curEntities.push({
                    type: EntityType.COLOR,
                    color: (value & 0xff) << 16 | (value & 0xff00) | (value >> 16 & 0xff)
                })
            }
        }

        /** "\p" introduces a comma separated argument list: "i", "l" and "r" indents, "q"
         * alignment, "t" tab stops, "s" line spacing, and an "x" marker without a place. Only
         * alignment is acted on, and the order the rest arrives in varies between producers, so it
         * is looked for wherever it is - which is also what ezdxf does, and is why "\pxsm1,qc;" and
         * "\pqc;" mean the same thing as "\pxqc;".
         * See local/ezdxf/docs/source/dxfinternals/entities/mtext.rst.
         */
        function EmitAlignment(argument) {
            /* "*" resets to the default, which is what an unrecognized letter yields too. */
            for (const [, alignment] of argument.matchAll(/q(.)/g)) {
                curEntities.push({type: EntityType.PARAGRAPH_ALIGNMENT, alignment})
            }
        }

        function SetWidthFactor(factor) {
            if (factor !== widthFactor) {
                widthFactor = factor
                curEntities.push({type: EntityType.WIDTH_FACTOR, factor})
            }
        }

        /** A \W code takes the place of the factor before it, and multiplies it with an "x" at its
         * end. The sign means nothing, as in ezdxf.
         */
        function EmitWidthFactor(argument) {
            const isRelative = /x\s*$/i.test(argument)
            const factor = Math.abs(parseFloat(argument)) * (isRelative ? widthFactor : 1)
            if (factor > 0 && Number.isFinite(factor)) {
                SetWidthFactor(factor)
            }
        }

        /** @param {string} format Letter of a format code with an argument.
         * @param {string} argument
         */
        function EmitFormat(format, argument) {
            switch (format) {
            case "p":
                EmitAlignment(argument)
                break
            case "C":
                EmitColor(argument)
                break
            case "c":
                EmitTrueColor(argument)
                break
            case "f":
            case "F":
                fontName = argument.split("|")[0]
                break
            case "W":
                EmitWidthFactor(argument)
                break
            }
        }

        /** Consume a \S stacking code user data, which spans from the character after "S" to the
         * terminating ";". Backslash escapes both the divider characters and the terminator, so
         * the whole expression is scanned here rather than by the main state machine.
         *
         * @param {number} start Index of the first character after "S".
         * @returns {number} Index of the terminating ";", or the text length if not terminated.
         */
        function EmitStack(start) {
            let numerator = ""
            let denominator = null
            let divider = null
            let pos = start
            for (; pos < n; pos++) {
                let c = text.charAt(pos)
                if (c === "\\" && pos + 1 < n) {
                    pos++
                    c = text.charAt(pos)
                } else if (c === ";") {
                    break
                } else if (divider === null && stackDividers.has(c)) {
                    divider = c
                    denominator = ""
                    continue
                }
                if (denominator === null) {
                    numerator += c
                } else {
                    denominator += c
                }
            }
            if (divider === null) {
                /* No divider - nothing is stacked, the user data is plain text. Without an end it
                 * is no code at all.
                 */
                if (pos >= n) {
                    numerator = `\\S${text.slice(start)}`
                }
                if (numerator !== "") {
                    curEntities.push({
                        type: EntityType.TEXT, content: EncodeSymbols(numerator, fontName)
                    })
                }
                return pos
            }
            if (divider === "^" && denominator.startsWith(" ")) {
                /* Producers put a space after "^" so that the caret is not taken for a control
                 * character. It belongs to the encoding, not to the text.
                 */
                denominator = denominator.slice(1)
            }
            curEntities.push({
                type: EntityType.STACK,
                numerator: EncodeSymbols(numerator, fontName),
                denominator: EncodeSymbols(denominator, fontName),
                divider
            })
            return pos
        }

        function PushScope() {
            const scope = {
                type: EntityType.SCOPE,
                content: []
            }
            curEntities.push(scope)
            curEntities = scope.content
            scopeStack.push(scope)
            formatStack.push({fontName, widthFactor})
        }

        function PopScope() {
            if (scopeStack.length === 0) {
                /* Stack underflow, just ignore now. */
                return
            }
            scopeStack.pop()
            const format = formatStack.pop()
            if (scopeStack.length === 0) {
                curEntities = _this.entities
            } else {
                curEntities = scopeStack[scopeStack.length - 1].content
            }
            fontName = format.fontName
            SetWidthFactor(format.widthFactor)
        }

        SetWidthFactor(this.widthFactor)

        for (;curPos < n; curPos++) {
            const c = text.charAt(curPos)

            switch (state) {

            case State.TEXT:
                if (c === "{") {
                    EmitText()
                    PushScope()
                    textStart = curPos + 1
                    continue
                }
                if (c === "}") {
                    EmitText()
                    PopScope()
                    textStart = curPos + 1
                    continue
                }
                if (c === "\\") {
                    EmitText()
                    state = State.ESCAPE
                    continue
                }
                if (c === "^") {
                    EmitText()
                    state = State.CARET
                    continue
                }
                if (c === "\t") {
                    /* A literal tab is the character "^I" encodes, and some producers write it
                     * as such.
                     */
                    EmitText()
                    EmitEntity(EntityType.TAB)
                    textStart = curPos + 1
                    continue
                }
                continue

            case State.ESCAPE: {
                state = State.TEXT
                if (c === "S") {
                    state = State.STACK
                    continue
                }
                if (c === "~") {
                    EmitEntity(EntityType.NON_BREAKING_SPACE)
                }
                if (breakFormats.has(c)) {
                    EmitEntity(EntityType.PARAGRAPH)
                }
                if (c === "~" || breakFormats.has(c) || shortFormats.has(c)) {
                    textStart = curPos + 1
                    continue
                }
                const argumentRe = longFormats.get(c)
                if (argumentRe) {
                    argumentRe.lastIndex = curPos + 1
                    const match = argumentRe.exec(text)
                    if (match) {
                        EmitFormat(c, match[0].slice(0, -1))
                        curPos += match[0].length
                        textStart = curPos + 1
                        continue
                    }
                }
                /* Include current character into a next text chunk. Backslash is also included if
                 * character is not among allowed ones (that is how Autodesk viewer behaves).
                 */
                if (validEscapes.has(c)) {
                    textStart = curPos
                } else {
                    textStart = curPos - 1
                }
                continue
            }

            case State.CARET:
                /* Caret notation: "^" and a letter stand for the control character 64 below it.
                 * Unlike the backslash codes this is an *encoding*, not formatting, so the caret
                 * never reaches the text - which is why "^ " is how a producer writes a literal
                 * one, and why the space after "^" in a \S stack is not part of the denominator.
                 */
                switch (c) {
                case "I":
                    EmitEntity(EntityType.TAB)
                    break
                case "J":
                    /* Line feed. */
                    EmitEntity(EntityType.PARAGRAPH)
                    break
                case "M":
                    /* Carriage return, always paired with "^J" - the line break is that one. */
                    break
                case " ":
                    curEntities.push({type: EntityType.TEXT, content: "^"})
                    break
                default:
                    /* Not a code this parser knows. Keep the caret as text and reprocess the
                     * character in TEXT state, so a "{", "}" or "\" following it is not eaten.
                     */
                    //XXX the rest of the caret range is left verbatim rather than decoded to its
                    // control character, which AutoCAD shows as a box
                    curEntities.push({type: EntityType.TEXT, content: "^"})
                    textStart = curPos
                    state = State.TEXT
                    curPos--
                    continue
                }
                state = State.TEXT
                textStart = curPos + 1
                continue

            case State.STACK: {
                const end = EmitStack(curPos)
                curPos = end
                textStart = end + 1
                state = State.TEXT
                continue
            }

            default:
                throw new Error("Unhandled state")
            }
        }

        if (state === State.ESCAPE || state === State.STACK || state === State.CARET) {
            /* A backslash, a caret, or the code of a stack, with nothing after it. */
            textStart = n - (state === State.STACK ? 2 : 1)
            state = State.TEXT
        }
        EmitText()
    }

    /** @typedef {object} MTextFormatEntity
     * @property {number} type One of EntityType
     *
     * @returns {MTextFormatEntity[]} List of format chunks. Each chunk is either a text chunk with
     * TEXT type or some format entity. Entity with type SCOPE represents format scope which has
     * nested list of entities in "content" property.
     */
    GetContent() {
        return this.entities
    }

    /** @returns {string} All of the text in one line. There is a space wherever a line, a column, a
     *  tabulator or a stack sets it apart, so that no number is made of two.
     */
    GetLine() {
        /* Turned into one space, or none beside another and at the ends. */
        const GAP = "\0"

        const parts = []
        for (const item of FlattenScopes(this.GetContent())) {
            switch (item.type) {
            case EntityType.TEXT:
                parts.push(item.content)
                break
            case EntityType.STACK:
                parts.push(GAP, item.numerator, item.divider === "^" ? GAP : "/",
                           item.denominator, GAP)
                break
            case EntityType.PARAGRAPH:
            case EntityType.TAB:
                parts.push(GAP)
                break
            case EntityType.NON_BREAKING_SPACE:
                parts.push(" ")
                break
            }
        }

        return parts.join("").replace(/ ?\0+ ?/g, GAP).replace(/^\0|\0$/g, "")
            .replaceAll(GAP, " ")
    }

    /** @returns {number} Width factor of the line GetLine() returns: the one its first text has. */
    GetLineWidthFactor() {
        let factor = 1
        for (const item of FlattenScopes(this.GetContent())) {
            if (item.type === EntityType.WIDTH_FACTOR) {
                factor = item.factor
            } else if (item.type === EntityType.TEXT || item.type === EntityType.STACK) {
                break
            }
        }
        return factor
    }

    /** Return only text chunks in a flattened sequence of strings. */
    *GetText() {
        for (const item of FlattenScopes(this.GetContent())) {
            if (item.type === EntityType.TEXT) {
                yield item.content
            } else if (item.type === EntityType.STACK) {
                yield item.numerator
                yield item.denominator
            }
        }
    }
}

MTextFormatParser.EntityType = EntityType
