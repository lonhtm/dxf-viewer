/** What reads a file takes a time in line with its size. An expression which may give a character
 * to one of two neighbors tries every way to share a long run of it, and a page stands still.
 *
 * Every format code is tried with a long run of everything which means something to a parser of
 * texts, before it, after it and by turns.
 */
import {test} from "node:test"

import DxfParser from "../../src/parser/DxfParser.js"
import DxfArrayScanner, {IsEntityStart} from "../../src/parser/DxfArrayScanner.js"
import {DxfScene} from "../../src/DxfScene.js"
import {MTextFormatParser} from "../../src/MTextFormatParser.js"
import {EncodeSymbols, IsSymbolFont} from "../../src/SymbolFont.js"
import {ParseSpecialChars} from "../../src/TextRenderer.js"
import {ParseTolerance} from "../../src/Tolerance.js"
import {TestFontFetcher} from "../scene-dump.mjs"
import {CheckLinearTime} from "./annotation-drawing.mjs"

const CODES = ["", ..."ACHQTWcfFpSPXNLlOoKkZUM~".split("").map(letter => `\\${letter}`),
               "\\A1", "\\fgdt", "\\Fgdt;", "\\S1", "\\S1^", "^", "%%", "%%c", "{", "\\pq"]
const RUNS = [" ", "\t", "\0", "\\P", "\\X", "\\", "{", "}", "{}", "{A}", "0", "1", ".", "1.", "-", "+",
              "e", "e1", "x", "a", "A", "AB", "gdt", "_", "q", "|", ",", ";", "%", "%%", "%%c", "%%v",
              "^", "^ ", "^I", "^J", "/", "\\S", "\\H", "\\H1", "\\f", "\\U+", "\\U+0041", "\\M+", "é"]

function* Texts() {
    for (const code of CODES) {
        for (const run of RUNS) {
            const Repeat = (part, size) => part.repeat(Math.ceil(size / part.length))
            yield [`${code} before ${run}`, size => `${code}${Repeat(run, size)}A`]
            yield [`${code} after ${run}`, size => `A${Repeat(run, size)}${code}`]
            yield [`${code} by turns with ${run}`, size => Repeat(code + run, size)]
        }
    }
}

/** A text may make no sense, which costs its entity. It must not take long. */
function Try(Read) {
    try {
        Read()
    } catch {
        /* Skipped. */
    }
}

const READERS = {
    "a text with format codes": text => {
        const parser = new MTextFormatParser()
        parser.Parse(text)
        parser.GetLine()
        Array.from(parser.GetText())
    },
    "a text in the font of symbols": text => EncodeSymbols(text, "gdt"),
    "the name of a font": text => {
        IsSymbolFont(text)
        EncodeSymbols("n", text)
    },
    "special characters": ParseSpecialChars,
    "a tolerance": text => ParseTolerance(text),
    "a tolerance in the font of symbols": text => ParseTolerance(text, "gdt"),
    "the name of an entity": text => {
        IsEntityStart({code: 0, value: text})
        IsEntityStart({code: 0, value: `${text} !`})
    },
    "the lines of an entity which can not be read": text =>
        new DxfArrayScanner(["0", text, text, "0", "ENDSEC"]).SkipEntity(0)
}

for (const [name, Read] of Object.entries(READERS)) {
    test(`${name}: the time grows with the size`, async () => {
        for (const [what, Text] of Texts()) {
            await CheckLinearTime(size => Try(() => Read(Text(size))), 2500, `${what}: `)
        }
    })
}

test("the name of a font is not read again for every part of a text", async () => {
    /* Nothing like a font of symbols, and what goes on like the name of one. */
    for (const name of ["g", "gdt_"]) {
        await CheckLinearTime(size => {
            const font = name + name.at(-1).repeat(size)
            new MTextFormatParser().Parse(`\\f${font};${"{A}".repeat(size)}`)
        }, 2000)
    }
})

/** Through the whole of it, with what lays the texts out. */
for (const [kind, groups] of [["MTEXT", "40 5 41 60"], ["TEXT", "40 5"], ["TOLERANCE", "3 STANDARD"],
                              ["DIMENSION", "70 0 13 0 23 0 14 9 24 0"]]) {
    test(`${kind}: the time grows with the size of its text`, async () => {
        const head = `0 SECTION 2 ENTITIES 0 ${kind} 8 0 10 0 20 9 ${groups} 1`.split(" ")
        async function Draw(text) {
            const {log, warn} = console
            console.log = console.warn = () => {}
            try {
                const scene = new DxfScene()
                await scene.Build(
                    new DxfParser().parseSync([...head, text, "0", "ENDSEC", "0", "EOF"].join("\n")),
                    [TestFontFetcher()])
            } finally {
                Object.assign(console, {log, warn})
            }
        }
        for (const run of [" ", "\t", "\\P", "\\X", "\\", "{", "{A}", "}", "1", "A", "%%c", "^I", "\\S1^2;"]) {
            for (const code of ["", "\\H", "\\fgdt"]) {
                await CheckLinearTime(
                    size => Draw(`A${code}${run.repeat(size / run.length)}A`), 2000,
                    `${code} before ${run}: `)
            }
        }
    })
}
