import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

test('timing probes spawn native paths even when their directory needs URL escaping', async () => {
	// Copied fixture modules belong under the existing tests/** coverage exclusion.
	const directory = await mkdtemp(join(import.meta.dirname, 'galley probes # %-'))
	try {
		for (const [folder, name] of [['support', 'compile-growth.ts'], ['support', 'compile-shapes.ts'], ['bench', 'first-probe.ts']] as const) {
			await writeFile(join(directory, name), await readFile(new URL(`./${folder}/${name}`, import.meta.url)))
		}
		const { measureGrowth } = await import(pathToFileURL(join(directory, 'compile-growth.ts')).href)
		const timingCommands: [string, string][] = []
		await measureGrowth(['textElements'], async (executable: string, [script]: string[]) => {
			timingCommands.push([executable, script!])
			return '{"ms":1,"bytes":1}'
		})
		assert.strictEqual(timingCommands.length, 10)
		for (const command of timingCommands) assert.deepStrictEqual(command, [process.execPath, join(directory, 'compile-time.ts')])

		// The benchmark itself runs on Bun.
		const bench = spawnSync('bun', ['--eval', `
			import { mock } from 'node:test'
			const spawn = mock.method(Bun, 'spawnSync', () => ({ exitCode: 0, stdout: new TextEncoder().encode('1') }))
			const log = console.log
			mock.method(console, 'log', () => {})
			process.argv = [process.execPath, 'first-probe.ts', ${JSON.stringify(directory)}]
			await import(${JSON.stringify(pathToFileURL(join(directory, 'first-probe.ts')).href)})
			log(JSON.stringify(spawn.mock.calls.map(call => call.arguments[0][1])))
		`], { timeout: 10000, encoding: 'utf8' })
		if (bench.error) throw bench.error
		if (bench.status !== 0) throw new Error(bench.stderr)
		const benchmarkPaths = JSON.parse(bench.stdout) as string[]
		assert.strictEqual(benchmarkPaths.length, 4)
		for (const path of benchmarkPaths) assert.strictEqual(path, join(directory, 'first-shape.ts'))
	} finally { await rm(directory, { recursive: true, force: true }) }
})

test('mutation loader recognises both native path separators and instruments loops', async () => {
	const loader = new URL('./support/mutation-budget.ts', import.meta.url)
	const inspection = spawnSync('bun', ['--eval', `
		const { compilerPath } = await import(${JSON.stringify(loader.href)})
		for (const path of ${JSON.stringify(['/tmp/space dir/compiler/probe.ts', 'C:\\space dir\\compiler\\probe.ts'])}) {
			if (!compilerPath.test(path)) throw new Error('Loader missed compiler path: ' + path)
		}
		if (compilerPath.test('/tmp/tests/probe.ts')) throw new Error('Loader includes tests')
	`], { timeout: 2000, encoding: 'utf8' })
	assert.strictEqual(inspection.status, 0, inspection.stderr)
	const directory = await mkdtemp(join(tmpdir(), 'galley loop # %-'))
	try {
		const path = join(directory, 'compiler', 'probe.ts')
		await mkdir(join(directory, 'compiler'))
		await writeFile(path, 'while (true) {}')
		const loop = spawnSync('bun', ['--preload', fileURLToPath(loader), path], { timeout: 2000, encoding: 'utf8' })
		assert.strictEqual(loop.error, undefined)
		assert.ok((loop.status ?? 0) > 0)
		assert.ok(loop.stderr.includes('deterministic loop budget exhausted'))
	} finally { await rm(directory, { recursive: true, force: true }) }
})
