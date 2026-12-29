/** Builds small drawings with a dimension style from DXF text, for the tests of the entities which
 * take their looks from it. Not a test file itself.
 */
import assert from "node:assert"

import DxfParser from "../../src/parser/DxfParser.js"
import {DxfScene} from "../../src/DxfScene.js"
import {PrimitiveType, SceneReader} from "../../src/SceneReader.js"
import {TestFontFetcher} from "../scene-dump.mjs"

/** @param {string} entities Group codes and values separated by spaces.
 * @param {{}} options
 * @param {string} options.style Groups of the dimension style STYLE.
 * @param {string} options.textStyles Records of the text style table.
 * @param {string[]} options.fontGroups Lines in place of FONT_GROUPS, of which some may be empty.
 * @param {string} options.blocks
 * @param {string} options.header
 * @param {string} options.objects A whole section.
 * @param {(function(): Promise<{}>)[]} options.fonts Font fetchers.
 * @returns {Promise<{scene: {}, primitives: object[]}>}
 */
export async function Build(entities, {style = "41 1 147 0.5 140 1", blocks = "", textStyles = "",
                                       fontGroups = [],
                                       header = "", objects = "", sceneOptions = {},
                                       fonts = [TestFontFetcher()]} = {}) {
    const text = `
        0 SECTION 2 HEADER ${header} 0 ENDSEC
        0 SECTION 2 TABLES 0 TABLE 2 LAYER
        0 LAYER 2 0 70 0 62 7 0 LAYER 2 OFF 70 0 62 -1 0 LAYER 2 RED 70 0 62 1 0 ENDTAB
        0 TABLE 2 STYLE ${textStyles} 0 ENDTAB
        0 TABLE 2 DIMSTYLE 0 DIMSTYLE 2 STYLE ${style} 0 ENDTAB 0 ENDSEC
        0 SECTION 2 BLOCKS ${blocks} 0 ENDSEC
        0 SECTION 2 ENTITIES ${entities} 0 ENDSEC ${objects} 0 EOF`
    const {log, warn} = console
    const warnings = []
    console.log = () => {}
    console.warn = (...args) => warnings.push(args.join(" "))
    try {
        const scene = new DxfScene({sceneOptions})
        await scene.Build(new DxfParser().parseSync(text.trim().split(/\s+/)
            .flatMap(line => line === "FONT_GROUPS" ? fontGroups : [line]).join("\n") + "\n"),
                          [...fonts])
        return {
            scene: scene.scene,
            primitives: [...new SceneReader(scene.scene).ReadPrimitives()],
            warnings
        }
    } finally {
        Object.assign(console, {log, warn})
    }
}

const Round = value => Math.round(value * 1000) / 1000 + 0

/** @returns {number[][][]} Points of every line, in the order drawn. The scene holds a line of up
 *  to three points as separate segments, which are joined here.
 */
export function Lines(primitives) {
    const lines = []
    for (const {type, vertices} of primitives) {
        if (type !== PrimitiveType.POLYLINE) {
            continue
        }
        const points = vertices.map(p => p.map(Round))
        const last = lines.at(-1)?.at(-1)
        if (last && last[0] === points[0][0] && last[1] === points[0][1]) {
            lines.at(-1).push(...points.slice(1))
        } else {
            lines.push(points)
        }
    }
    return lines
}

/** @returns {number[][][]} Points of every triangle, in the order drawn. */
export function Triangles(primitives) {
    return primitives.filter(({type}) => type === PrimitiveType.TRIANGLE)
        .map(({vertices}) => vertices.map(p => p.map(Round)))
}

/** Milliseconds in which the growth of a task can not be told from what else the machine does. */
const QUICK = 50

/** Checks that the time of a task grows with its size and not with the square of it, whatever else
 * the machine is doing: the fastest of a few runs is taken, of a size and of eight times as much.
 *
 * @param {function(number)} Run
 * @param {number} size
 * @param {string} name Start of the message when it does not.
 */
export async function CheckLinearTime(Run, size, name = "") {
    async function Fastest(size) {
        let fastest = Infinity
        for (let i = 0; i < 5; i++) {
            const start = performance.now()
            await Run(size)
            fastest = Math.min(fastest, performance.now() - start)
        }
        return fastest
    }
    await Run(size)
    const start = performance.now()
    await Run(size * 8)
    if (performance.now() - start < QUICK) {
        return
    }
    /* A machine which is busy with something else may slow down one measurement, not all. */
    let growth = Infinity
    for (let i = 0; i < 4 && growth >= 28; i++) {
        growth = Math.min(growth, await Fastest(size * 8) / await Fastest(size))
    }
    /* 8 when it is linear, 64 when it is quadratic. */
    assert.ok(growth < 28, `${name}eight times the size takes ${growth.toFixed(1)} times as long`)
}
