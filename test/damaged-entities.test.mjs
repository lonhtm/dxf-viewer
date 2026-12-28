/** Whatever happens to one entity, the rest of the drawing is there, and in a reasonable time.
 *
 * An entity of every kind the parser knows is damaged one group at a time: the group is missing,
 * comes twice or before the one ahead of it, ends the entity, or has a value it should not have.
 */
import {test} from "node:test"
import assert from "node:assert"

import DxfParser from "../src/parser/DxfParser.js"
import {DxfScene} from "../src/DxfScene.js"
import {PrimitiveType, SceneReader} from "../src/SceneReader.js"
import {TestFontFetcher} from "./scene-dump.mjs"

const ENTITIES = {
    "3DFACE": "0 3DFACE 8 0 10 0 20 0 30 0 11 5 21 0 31 0 12 5 22 5 32 0 13 0 23 5 33 0 70 1",
    ACAD_TABLE: `0 ACAD_TABLE 8 0 100 AcDbBlockReference 2 BAL 10 0 20 0 30 0 100 AcDbTable 11 1 21 0
        31 0 91 1 92 1`,
    ARC: "0 ARC 8 0 10 0 20 0 30 0 40 5 50 0 51 90 210 0 220 0 230 -1",
    ARC_DIMENSION: "0 ARC_DIMENSION 8 0 2 BAL 10 0 20 0 30 0 11 0 21 0 31 0 70 5 1 n 3 STANDARD",
    ATTDEF: "0 ATTDEF 8 0 10 0 20 0 30 0 40 1 1 A 2 NO 3 N 70 0 7 S 11 5 21 0 31 0 72 1 74 1",
    ATTRIB: "0 ATTRIB 8 0 10 0 20 0 30 0 40 1 1 A 2 NO 70 0 7 S 11 5 21 0 31 0 72 1 74 1",
    CIRCLE: "0 CIRCLE 8 0 6 DASHED 48 1 62 1 10 0 20 0 30 0 40 5 210 0 220 0 230 1",
    DIMENSION: `0 DIMENSION 8 0 2 *D9 3 STANDARD 10 0 20 9 30 0 11 5 21 9 31 0 13 0 23 0 33 0 14 9 24
        0 34 0 50 0 70 0 1 <> 1001 ACAD 1000 DSTYLE 1002 { 1070 41 1040 1 1002 }`,
    ELLIPSE: "0 ELLIPSE 8 0 10 0 20 0 30 0 11 5 21 0 31 0 40 0.5 41 0 42 6 210 0 220 0 230 1",
    HATCH: `0 HATCH 8 0 10 0 20 0 30 0 210 0 220 0 230 1 2 ANSI31 70 0 71 0 91 2 92 1 93 4 72 1 10
        0 20 0 11 9 21 0 72 2 10 9 20 5 40 5 50 270 51 90 73 1 72 1 10 9 20 9 11 0 21 9 72 1
        10 0 20 9 11 0 21 0 97 0 92 2 72 1 73 1 93 3 10 1 20 1 42 0 10 2 20 1 42 0 10 2 20 2
        42 0 97 0 75 0 76 1 52 0 41 1 77 0 78 1 53 45 43 0 44 0 45 -2 46 2 79 0 98 1 10 5 20 5`,
    HELIX: `0 HELIX 8 0 100 AcDbSpline 70 8 71 3 72 8 73 4 74 0 40 0 40 0 40 0 40 0 40 1 40 1 40 1
        40 1 10 0 20 0 30 0 10 1 20 2 30 0 10 3 20 2 30 0 10 4 20 0 30 0 100 AcDbHelix 90 29
        91 63 10 0 20 0 30 0 11 1 21 0 31 0 12 0 22 0 32 1 40 1 41 3 42 1 290 1 280 1`,
    INSERT: `0 INSERT 8 0 2 BAL 10 0 20 0 30 0 41 1 42 1 43 1 50 0 66 1 70 3 71 2 44 5 45 5 0
        ATTRIB 8 0 10 0 20 0 40 1 1 A 2 NO 70 0 0 SEQEND 8 0`,
    LARGE_RADIAL_DIMENSION: "0 LARGE_RADIAL_DIMENSION 8 0 2 BAL 10 0 20 0 30 0 11 0 21 0 31 0 70 5 1 n 3 STANDARD",
    LEADER: `0 LEADER 8 0 3 STANDARD 71 1 72 1 73 0 74 1 75 0 40 1 41 2 76 3 10 0 20 0 30 0 10 5 20
        5 30 0 10 9 20 5 30 0 340 1F 211 1 221 0 231 0 210 0 220 0 230 1 212 0 222 0 232 0 213
        0 223 0 233 0`,
    LINE: "0 LINE 8 0 6 DASHED 48 1 10 0 20 0 30 0 11 5 21 5 31 0",
    LWPOLYLINE: "0 LWPOLYLINE 8 0 90 3 70 1 43 1 10 0 20 0 40 1 41 2 42 0.5 10 5 20 0 10 5 20 5",
    MESH: `0 MESH 8 0 100 AcDbSubDMesh 71 2 72 0 91 0 92 4 10 0 20 0 30 0 10 1 20 0 30 0 10 1 20
        1 30 0 10 0 20 1 30 0 93 5 90 4 90 0 90 1 90 2 90 3 94 0 95 0`,
    MLEADER: `0 MLEADER 8 0 100 AcDbMLeader 270 2 300 CONTEXT_DATA{ 40 1 10 50 20 40 30 0 41 10 140
        1 145 1 290 1 304 M8 11 0 21 0 31 1 12 80 22 45 32 0 13 1 23 0 33 0 43 0 45 1 90
        -1056964608 171 1 296 1 341 B3 14 0 24 0 34 1 15 9 25 9 35 0 16 1 26 1 36 1 46 0 93
        -1056964608 47 1 47 0 302 LEADER{ 290 1 291 1 10 50 20 40 30 0 11 1 21 0 31 0 12 51 22
        40 32 0 13 52 23 40 33 0 90 0 40 20 304 LEADER_LINE{ 10 0 20 0 30 0 10 5 20 5 30 0 90
        0 11 1 21 1 31 0 12 2 22 2 32 0 91 0 305 } 271 0 303 } 301 } 342 AA 94 0 345 AA 330 A1
        177 1 44 0 302 7 170 1 291 1 292 1 173 6 95 6`,
    MLINE: `0 MLINE 8 0 2 STD 340 M1 40 1 70 0 71 1 72 2 73 2 10 0 20 0 30 0 210 0 220 0 230 1 11
        0 21 0 31 0 12 1 22 0 32 0 13 0 23 1 33 0 74 2 41 0 41 0 75 0 74 2 41 1 41 0 75 0 11 5
        21 0 31 0 12 1 22 0 32 0 13 0 23 1 33 0 74 2 41 0 41 0 75 0 74 2 41 1 41 0 75 0`,
    MTEXT: `0 MTEXT 8 0 7 S 10 0 20 0 30 0 40 1 41 9 71 1 72 1 1 {\\Fgdt;n}A\\PB 11 1 21 0 31 0 50
        0 44 1`,
    MULTILEADER: `0 MULTILEADER 8 0 100 AcDbMLeader 270 2 300 CONTEXT_DATA{ 40 1 10 50 20 40 30 0 41 10
        140 1 145 1 290 1 304 M8 11 0 21 0 31 1 12 80 22 45 32 0 13 1 23 0 33 0 43 0 45 1 90
        -1056964608 171 1 296 1 341 B3 14 0 24 0 34 1 15 9 25 9 35 0 16 1 26 1 36 1 46 0 93
        -1056964608 47 1 47 0 302 LEADER{ 290 1 291 1 10 50 20 40 30 0 11 1 21 0 31 0 12 51 22
        40 32 0 13 52 23 40 33 0 90 0 40 20 304 LEADER_LINE{ 10 0 20 0 30 0 10 5 20 5 30 0 90
        0 11 1 21 1 31 0 12 2 22 2 32 0 91 0 305 } 271 0 303 } 301 } 342 AA 94 0 345 AA 330 A1
        177 1 44 0 302 7 170 1 291 1 292 1 173 6 95 6`,
    POINT: "0 POINT 8 0 10 5 20 5 30 0",
    POLYLINE: `0 POLYLINE 8 0 66 1 70 0 40 1 41 1 10 0 20 0 30 0 0 VERTEX 8 0 10 0 20 0 30 0 40 1 41
        2 0 VERTEX 8 0 10 5 20 0 30 0 0 SEQEND 8 0`,
    RAY: "0 RAY 8 0 100 AcDbRay 10 1 20 1 30 0 11 1 21 2 31 0",
    SOLID: "0 SOLID 8 0 10 0 20 0 30 0 11 5 21 0 31 0 12 0 22 5 32 0 13 5 23 5 33 0",
    SPLINE: `0 SPLINE 8 0 70 8 71 3 72 0 73 0 74 4 12 1 22 0 32 0 13 0 23 1 33 0 11 0 21 0 31 0 11
        1 21 3 31 0 11 5 21 3 31 0 11 6 21 0 31 0`,
    TEXT: "0 TEXT 8 0 7 S 10 0 20 0 30 0 40 1 1 A 41 1 50 0 72 1 73 1 11 5 21 0 31 0",
    TOLERANCE: `0 TOLERANCE 8 0 3 STANDARD 10 0 20 0 30 0 1
        {\\Fgdt;j}%%v{\\Fgdt;n}0.1^J{\\Fgdt;j}%%v0.2 11 1 21 0 31 0`,
    TRACE: "0 TRACE 8 0 10 0 20 0 30 0 11 5 21 0 31 0 12 0 22 5 32 0 13 5 23 5 33 0",
    XLINE: "0 XLINE 8 0 100 AcDbXline 10 1 20 1 30 0 11 1 21 2 31 0"
}

const VALUES = ["-1", "0", "nan", "1e300", "70000", "0.5"]

/** Far away from what the entities draw. */
const WITNESSES = [[-900, -900, -901, -900], [-900, 900, -901, 900]]

const Lines = text => text.trim().split(/\s+/)
const Witness = ([x1, y1, x2, y2]) => `0 LINE 8 0 10 ${x1} 20 ${y1} 11 ${x2} 21 ${y2}`

const HEAD = Lines(`
    0 SECTION 2 TABLES
    0 TABLE 2 LTYPE 0 LTYPE 2 DASHED 70 0 72 65 73 2 40 2 49 1 49 -1 0 ENDTAB
    0 TABLE 2 STYLE 0 STYLE 5 F1 2 S 70 0 40 0 3 gdt.shx 0 ENDTAB
    0 ENDSEC
    0 SECTION 2 BLOCKS
    0 BLOCK 8 0 5 B1 330 B3 2 BAL 70 0 10 0 20 0 3 BAL
    0 CIRCLE 8 0 10 0 20 0 40 2 0 ATTDEF 8 0 5 A1 10 0 20 0 40 1 1 X 2 NO 3 N 70 0
    0 ENDBLK 8 0
    0 ENDSEC
    0 SECTION 2 OBJECTS
    0 MLINESTYLE 5 M1 2 STD 70 1360 62 0 71 2 49 1 62 1 6 BYLAYER 49 -1 62 2 6 BYLAYER
    0 ENDSEC
    0 SECTION 2 ENTITIES ${Witness(WITNESSES[0])}`)
const TAIL = Lines(`${Witness(WITNESSES[1])} 0 ENDSEC 0 EOF`)

function* Damage(groups) {
    for (let i = 1; i < groups.length; i++) {
        const [code, value] = groups[i]
        const at = `group ${i}, ${code} ${value}`
        yield [`${at} missing`, groups.toSpliced(i, 1)]
        yield [`${at} twice`, groups.toSpliced(i, 0, groups[i])]
        yield [`${at} last`, groups.slice(0, i)]
        if (i > 1) {
            yield [`${at} early`, groups.toSpliced(i - 1, 2, groups[i], groups[i - 1])]
        }
        if (code !== "0" && !isNaN(value)) {
            for (const other of VALUES) {
                yield [`${at} is ${other}`, groups.toSpliced(i, 1, [code, other])]
            }
        }
    }
}

async function CheckWitnesses(groups, name) {
    const {log, warn} = console
    console.log = console.warn = () => {}
    const start = performance.now()
    let scene
    try {
        const builder = new DxfScene({sceneOptions: {hidingLayerStates: ["off", "frozen"]}})
        const text = [...HEAD, ...groups.flat(), ...TAIL].join("\n") + "\n"
        await builder.Build(new DxfParser().parseSync(text), [TestFontFetcher()])
        scene = builder.scene
    } catch (error) {
        throw new Error(`${name}: the drawing is lost`, {cause: error})
    } finally {
        Object.assign(console, {log, warn})
    }
    assert.ok(performance.now() - start < 5000, `${name}: too slow`)
    assert.ok(Object.values(scene.bounds).every(Number.isFinite), `${name}: no bounds`)
    /* Coordinates of 32 bits lose the small ones beside one of 1e300. */
    if (Math.max(...Object.values(scene.bounds).map(Math.abs)) > 1e5) {
        return
    }
    const drawn = [...new SceneReader(scene).ReadPrimitives()]
        .filter(({type}) => type === PrimitiveType.POLYLINE)
        .map(({vertices}) => vertices.flat().map(v => Math.round(v * 100) / 100 + 0).join(" "))
    for (const witness of WITNESSES) {
        assert.ok(drawn.includes(witness.join(" ")), `${name}: line ${witness} is lost`)
    }
}

test("every kind the parser knows is damaged below", () => {
    assert.deepStrictEqual(Object.keys(ENTITIES).sort(),
                           Object.keys(new DxfParser()._entityHandlers).sort())
})

for (const [kind, text] of Object.entries(ENTITIES)) {
    test(`a damaged ${kind} costs no more than itself`, async () => {
        const values = Lines(text)
        const groups = values.flatMap((v, i) => i % 2 ? [[values[i - 1], v]] : [])
        assert.deepStrictEqual(groups[0], ["0", kind])
        await CheckWitnesses(groups, "whole")
        for (const [name, damaged] of Damage(groups)) {
            await CheckWitnesses(damaged, name)
        }
    })
}
