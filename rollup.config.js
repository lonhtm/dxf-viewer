/* One ES module for a browser import map. Dependencies stay imports, by package name. */
import {minify} from "terser"
import {readFileSync} from "node:fs"

const {dependencies} = JSON.parse(readFileSync("./package.json", "utf-8"))
const PackageOf = id => Object.keys(dependencies).find(
    name => id === name || id.startsWith(`${name}/`))

export default {
    input: "src/index.js",
    external: id => PackageOf(id) !== undefined,
    output: {
        file: "dist/dxf-viewer.js",
        format: "es",
        /* src/ imports two modules of three.js by path, which its main entry exports as well. */
        paths: id => PackageOf(id) ?? id
    },
    plugins: [{
        name: "terser",
        renderChunk: async code => (await minify(code, {module: true})).code
    }]
}
