/** Minimum wall-clock ratios reduce scheduler noise while including unnamed native work. */
import { execFile } from 'node:child_process'
import { shapes } from './compile-shapes.ts'
import { fileURLToPath } from 'node:url'
export const GROWTH_LIMIT = 32
const runTiming = (executable: string, args: string[], name: string): Promise<string> => new Promise((resolve, reject) => {
	execFile(executable, args, { timeout: 60000 }, (error, stdout, stderr) => {
		if (error) reject(new Error(`Compile timing failed for ${name}: ${stderr || error.message}`, { cause: error }))
		else resolve(stdout)
	})
})
export const measureGrowth = async (names = Object.keys(shapes), run = runTiming) => {
	const rows = []
	for (const name of names) {
		const shape = shapes[name]
		if (!shape) throw new Error(`Unknown shape ${name}`)
		const sizes = [shape.n * 4, shape.n * 64]
		const samples: number[][] = [[], []], bytes: number[] = []
		for (let sample = 0; sample < 5; sample++) {
			// Alternate size order; every observation gets its own process and compiler.
			for (const index of sample % 2 ? [1, 0] : [0, 1]) {
				const stdout = await run(process.execPath, [fileURLToPath(new URL('./compile-time.ts', import.meta.url)), name, String(sizes[index])], name)
				const result = JSON.parse(stdout) as { ms: number; bytes: number }
				if (!(result.ms > 0) || !Number.isFinite(result.ms)) throw new Error(`Invalid timing for ${name}`)
				samples[index]!.push(result.ms); bytes[index] = result.bytes
			}
		}
		const minima = samples.map(values => Math.min(...values))
		rows.push({ name, sizes, repetitions: shape.repetitions ?? 1, bytes, samples, smallMs: minima[0]!, largeMs: minima[1]!, ratio: minima[1]! / minima[0]! })
	}
	return rows
}
if (import.meta.main) console.log(JSON.stringify(await measureGrowth(process.argv.slice(2).length ? process.argv.slice(2) : undefined), null, 2))
