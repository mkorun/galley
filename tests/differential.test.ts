import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runChromium } from '../differential/chromium.ts'
import assert from 'node:assert/strict'
import { runDifferential, skipBunOracle } from './support/run-differential.ts'
import { test } from 'node:test'
import { encode, decode, extend, generate, random, SEED, type Fixture } from '../differential/model.ts'
import { forbidden, nearMiss, replay, violations, type Violation } from '../differential/oracle.ts'
import { browserPage, readBrowserOutput } from '../differential/browser.ts'

const fixture = (overrides: Partial<Fixture> = {}): Fixture => ({ id: 'fixture', source: '<a href="{ a }">', data: { a: '/x' }, expected: '<a href="/x">', writes: [{ attribute: 'href', serialized: '/x', cause: 'first' }], html: '<a href="GALLEY_SLOT">', slot: 'href', ...overrides })

// Exercise file URLs through the real browser, including native Windows temporary paths.
const withBrowserTemp = async (run: () => Promise<void>) => {
	const directory = await mkdtemp(join(tmpdir(), 'galley browser # %-'))
	const keys = ['TMPDIR', 'TMP', 'TEMP']
	const previous = keys.map(key => process.env[key])
	try {
		for (const key of keys) process.env[key] = directory
		await run()
	} finally {
		keys.forEach((key, index) => {
			if (previous[index] === undefined) delete process.env[key]
			else process.env[key] = previous[index]
		})
		await rm(directory, { recursive: true, force: true })
	}
}

test('differential PRNG independently agrees far into its stream and bounded generation is reproducible', () => {
	let reference = BigInt(SEED)
	const next = random(SEED)
	for (let index = 0; index < 10000; index++) {
		reference = (reference * 1664525n + 1013904223n) & 0xffffffffn
		assert.strictEqual(next(), Number(reference))
	}
	const cases = generate()
	assert.strictEqual(cases.length, 512)
	assert.strictEqual(cases.filter(item => item.id.startsWith('mutated')).length, 256)
	assert.strictEqual(new Set(cases.flatMap(item => item.slot ? [item.slot] : [])).size, 7)
	assert.deepStrictEqual(generate(), cases)
	for (const [seed, count] of [[-1, 1], [0x100000000, 1], [1.1, 1], [1, 0], [1, 4097], [1, 1.5]]) assert.throws(() => generate(seed, count), { message: /Invalid seed or count/ })
})

test('lossless corpus codec preserves UTF-16, special numbers, undefined keys and rejects malformed records', () => {
	const value = { missingValue: undefined, text: '\ud800\ufeff\ue000', array: [null, undefined, -0, NaN, Infinity, -Infinity, 1.25, true], object: { value: 'x' } }
	const restored = decode(JSON.parse(JSON.stringify(encode(value)))) as typeof value
	assert.deepStrictEqual(restored, value)
	assert.strictEqual(Object.hasOwn(restored, 'missingValue'), true)
	assert.strictEqual(Object.is(restored.array[2], -0), true)
	assert.deepStrictEqual(Object.keys(decode(['object', [['__proto__', ['scalar', 'safe']]]]) as object), ['__proto__'])
	for (const bad of [null, 1, [], ['bad'], ['scalar', undefined], ['number', 'wat'], ['array', 'x'], ['object', [[2, ['scalar', 'x']]]], ['object', [['x', ['scalar', 1]]]], ['object', [['x', ['scalar', 'a']], ['x', ['scalar', 'b']]]], ['undefined', null, null]]) assert.throws(() => decode(bad))
	assert.throws(() => encode(Symbol('unsupported')), { message: /Unsupported corpus value/ })
})

test('oracle faults: protocols, trusted suffixes, empty writes, output loss, markers and attribution', () => {
	for (const value of ['//other.example/x', '\\\\other.example', 'ftp://base.example/x', '\tjava\nscript:x']) assert.strictEqual(forbidden(value), true)
	for (const value of ['https://other.example/x', '/tags/javascript:x', '\ufeffjavascript:x', '\ufffdjavascript:x']) assert.strictEqual(forbidden(value), false)
	const observation = { decoded: ['/x'], slots: ['href'] }
	assert.deepStrictEqual(violations(fixture(), observation, { phase: 'render', output: '<a href="/x">' }), [])
	assert.strictEqual(violations(fixture(), observation, { phase: 'render', output: '<a href="">' })[0]?.kind, 'output-mismatch')
	assert.strictEqual(violations(fixture(), observation, { phase: 'render', error: 'reject all' })[0]?.kind, 'unexpected-refusal')
	const dangerous = fixture({ writes: [{ attribute: 'href', serialized: 'javascript:x', cause: 'second-with-prior' }] })
	for (const result of [{ phase: 'render', output: dangerous.expected }, { phase: 'compile', error: 'G5001: href="javascript:x" is no URL a template may write there:' }, { phase: 'render', error: 'G5001 include failed' }, { phase: 'render', error: 'G5001: src="javascript:x" is no URL a template may write there:' }, { phase: 'render', error: 'G5001: href="another" is no URL a template may write there:' }] as const) assert.strictEqual(violations(dangerous, { decoded: ['javascript:x'], slots: ['href'] }, result)[0]?.cause, 'second-with-prior')
	assert.deepStrictEqual(violations(dangerous, { decoded: ['javascript:x'], slots: ['href'] }, { phase: 'render', error: 'G5001: href="javascript:x" is no URL a template may write there: details' }), [])
	assert.deepStrictEqual(violations(fixture({ expected: '\ue000\ue001\ue002\ue003' }), observation, { phase: 'render', output: '&#xE000;&#xE001;&#xE002;&#xE003;' }), [])
	assert.deepStrictEqual(violations(fixture({ writes: [], expected: '<a href="javascript:x">' }), { decoded: [], slots: ['href'] }, { phase: 'render', output: '<a href="javascript:x">' }), [])
	assert.strictEqual(violations(fixture({ slot: null }), { decoded: ['/x'], slots: ['href'] }, { phase: 'render', output: '' }).length, 2)
	assert.strictEqual(violations(fixture(), { decoded: ['/x'], slots: [] }, { phase: 'render', output: '' }).length, 2)
	assert.strictEqual(violations(fixture({ refusal: 'G3008', writes: [] }), { decoded: [], slots: [] }, { phase: 'render', output: '' })[0]?.kind, 'missing-compile-refusal')
	assert.throws(() => violations(fixture(), { decoded: [], slots: [] }, { phase: 'render', output: '' }), { message: /Oracle checkpoint count differs/ })
})

test('witness near-miss causes, allowed reductions and failed final replay remain distinct', () => {
	const witnesses: Violation[] = [{ component: 'href', kind: 'missing-attributed-stop', cause: nearMiss(true, 'java') }]
	assert.notStrictEqual(nearMiss(true, 'java'), nearMiss(false, 'java'))
	assert.notStrictEqual(nearMiss(true, ''), nearMiss(true, 'java'))
	assert.strictEqual(replay(witnesses, witnesses), true)
	assert.strictEqual(replay(witnesses, [...witnesses, { ...witnesses[0]!, component: 'src' }]), true)
	assert.strictEqual(replay(witnesses, [{ ...witnesses[0]!, cause: nearMiss(false, 'java') }]), false)
	assert.strictEqual(replay(witnesses, []), false)
	assert.strictEqual(replay([], []), false)
})

test('browser transport rejects absent/malformed observations and safely quotes corpus HTML', () => {
	assert.ok(!browserPage([fixture({ html: '</script>\ud800' })]).includes('"</script>'))
	const wrap = (value: unknown) => '<pre id="result">' + btoa(JSON.stringify(value)) + '</pre>'
	assert.deepStrictEqual(readBrowserOutput(wrap([{ decoded: ['ok'], slots: ['href'] }])), [{ decoded: ['ok'], slots: ['href'] }])
	for (const value of [null, [null], [{}], [{ decoded: [1], slots: [] }], [{ decoded: [], slots: [1] }]]) assert.throws(() => readBrowserOutput(wrap(value)), { message: /Malformed browser observations/ })
	assert.throws(() => readBrowserOutput('<pre></pre>'), { message: /Chromium returned no oracle observations/ })
})

test('required Chromium differential and committed corpus replay', { skip: skipBunOracle, timeout: 31000 }, async () => withBrowserTemp(async () => {
	const recorded = new URL('../differential/RESULT.json', import.meta.url)
	const before = await readFile(recorded, 'utf8')
	const result = await runDifferential<typeof import('../differential/run.ts').report>('differential/run.ts', [])
	assert.strictEqual(await readFile(recorded, 'utf8'), before)
	const { browser: recordedBrowser, ...expected } = JSON.parse(before)
	const { browser: freshBrowser, ...actual } = result
	assert.deepStrictEqual(actual, expected)
	assert.deepStrictEqual(result.failures, [])
	assert.strictEqual(result.cases, 1002)
	assert.deepStrictEqual([result.boundary, result.snippet, result.foreign, result.numeric], [168, 120, 120, 0])
	assert.strictEqual(result.seed, '0x20261117')
}))


test('oracle preserves secondary slot failures and actual near-miss branch causes', () => {
	const f = fixture({ expected: '<i>A</i><b>B</b>', writes: [], slot: null, components: [{ id: 'a', before: '<i>', after: '</i>', expected: 'A' }, { id: 'b', before: '<b>', after: '</b>', expected: 'B' }] })
	const failures = violations(f, { decoded: [], slots: [] }, { phase: 'render', output: '<i></i><b></b>' })
	assert.deepStrictEqual(failures.filter(item => item.kind === 'slot-value-mismatch').map(item => item.component), ['a', 'b'])
	for (const active of [true, false]) {
		const source = fixture({ id: 'near-miss-' + active, data: { active }, writes: [{ attribute: 'href', serialized: 'java', cause: 'first' }, { attribute: 'href', serialized: 'javascript:x', cause: 'second' }] })
		assert.strictEqual(violations(source, { decoded: ['java', 'javascript:x'], slots: ['href'] }, { phase: 'render', output: source.expected })[0]?.cause, nearMiss(active, 'java'))
	}
})

test('a planted synchronous hang is killed and the next subprocess succeeds', () => {
	const hung = spawnSync('bun', ['--eval', 'while(true){}'], { timeout: 100, encoding: 'utf8' })
	assert.strictEqual(hung.error?.code, 'ETIMEDOUT')
	const crashed = spawnSync('bun', ['--eval', 'process.exit(3)'], { timeout: 2000, encoding: 'utf8' })
	assert.strictEqual(crashed.status, 3)
	const next = spawnSync('bun', ['--eval', 'console.log("restarted")'], { timeout: 2000, encoding: 'utf8' })
	assert.strictEqual(next.status, 0)
	assert.strictEqual(next.stdout, 'restarted\n')
})


test('correction-round families: block boundaries, snippets in tags, foreign content and numeric references are reproducible', () => {
	const cases = extend()
	assert.deepStrictEqual(extend(), cases)
	assert.notDeepStrictEqual(extend(1), cases)
	const family = (name: string) => cases.filter(item => item.id.startsWith(name + '-'))
	assert.deepStrictEqual(['boundary', 'snippet', 'foreign', 'numeric'].map(name => family(name).length), [168, 120, 120, 0])
	// Every family but the numeric one holds shapes that must compile and shapes that must be refused; a refusal claims no slot.
	for (const name of ['boundary', 'foreign']) {
		assert.strictEqual(family(name).some(item => item.refusal && item.hazard), true)
		assert.strictEqual(family(name).some(item => !item.refusal && item.writes.length > 0), true)
	}
	for (const item of cases) {
		assert.ok(!item.source.includes('$'))
		assert.ok(!item.html.includes('$'))
		assert.strictEqual(item.refusal ? item.slot === null && item.writes.length === 0 : item.html.includes(`${item.slot}="GALLEY_SLOT"`) || item.html.includes(`${item.slot}='GALLEY_SLOT'`), true)
	}
	assert.deepStrictEqual(family('numeric'), [])
	assert.strictEqual(family('numeric').every(item => /&#[0-9a-fA-FxX]*\{/.test(item.source)), true)
	assert.strictEqual(family('boundary').some(item => item.source.includes('\n')), true)
})

test('oracle faults: a refusal must happen, and its hazard must be what the browser reads', () => {
	const refused = fixture({ refusal: 'G3010', hazard: 'href', writes: [], slot: null })
	const compile = { phase: 'compile', error: '[galley:G3010] <template>:1:1' } as const
	assert.deepStrictEqual(violations(refused, { decoded: [], slots: ['href'] }, compile), [])
	assert.deepStrictEqual(violations(refused, { decoded: [], slots: ['title'] }, compile).map(item => item.kind), ['browser-hazard-differs'])
	assert.deepStrictEqual(violations(refused, { decoded: [], slots: [] }, { phase: 'render', output: '' }).map(item => item.kind), ['missing-compile-refusal', 'browser-hazard-differs'])
	assert.deepStrictEqual(violations(refused, { decoded: [], slots: ['href'] }, { phase: 'compile', error: '[galley:G3008] other' }).map(item => item.kind), ['missing-compile-refusal'])
	assert.deepStrictEqual(violations(fixture({ refusal: 'G3011', writes: [], slot: null }), { decoded: [], slots: ['href'] }, { phase: 'compile', error: '[galley:G3011] x' }), [])
})


test('oracle visits only HTML template contents in a foreign-content batch', { timeout: 15000 }, async () => {
	const html = [
		'<svg><template><a href="GALLEY_SLOT"></a></template></svg>',
		'<math><template><a href="GALLEY_SLOT"></a></template></math>',
		'<template><template><a href="GALLEY_SLOT"></a></template></template>',
	]
	const directory = await mkdtemp(join(tmpdir(), 'galley-oracle-template-'))
	try {
		const path = join(directory, 'page.html')
		await writeFile(path, browserPage(html.map(value => fixture({ html: value }))))
		const child = runChromium(['--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--disable-background-networking', '--dump-dom', pathToFileURL(path).href], 10000)
		assert.strictEqual(child.status, 0)
		assert.deepStrictEqual(readBrowserOutput(new TextDecoder().decode(child.stdout)), html.map(() => ({ decoded: ['/x'], slots: ['href'] })))
	} finally { await rm(directory, { recursive: true, force: true }) }
})

test('strict random alphabets are pinned, bounded, and reject unknown inputs', async () => {
	const { randomSources, RANDOM_RUNS } = await import('../differential/random.ts')
	assert.deepStrictEqual(RANDOM_RUNS.map(item => item.seed), [0x5eed0001, 0x5eed0002, 0x5eed0003])
	for (const { alphabet, seed } of RANDOM_RUNS) {
		assert.deepStrictEqual(randomSources(alphabet, seed, 100), randomSources(alphabet, seed, 100))
		assert.strictEqual(randomSources(alphabet, seed, 100).length, 100)
	}
	for (const args of [['bad', 1, 1], ['tags', -1, 1], ['mixed', 1, 0], ['foreign', 1, 60001]] as const) assert.throws(() => randomSources(...args), { message: /Invalid random family/ })
})

test('strict browser transport and placement oracle reject broken observations and browser failures by case name', async () => {
	const { strictPage, readStrictOutput, observeStrict } = await import('../differential/strict-browser.ts')
	const { placementFailures } = await import('../differential/strict-families.ts')
	const cases = [{ id: 'a', kind: 'places' as const, html: '<p>javascript:M1=1 N1=2</p>' }]
	assert.ok(strictPage(cases).includes('frame.remove()'))
	const wrap = (value: unknown) => '<pre id="result">' + btoa(JSON.stringify(value)) + '</pre>'
	assert.throws(() => readStrictOutput('', cases), { message: /no strict observations/ })
	for (const value of [null, [], [null], [{ id: 'a', places: [1], foreign: false, text: false }]]) assert.throws(() => readStrictOutput(wrap(value), cases), { message: /Malformed strict observations/ })
	assert.strictEqual(readStrictOutput(wrap([{ id: 'a', places: [], urls: ['/x'], lists: [], foreign: false, text: false }]), cases).length, 1)
	assert.strictEqual(placementFailures(['1|attr:a.href', '1|name', '1|tag', '1|comment', '1|text:title'], new Set(['text:title'])).length, 4)
	assert.deepStrictEqual(placementFailures(['1|text:p'], new Set(['text'])), [])
	const unavailable = () => { throw new Error('browser unavailable') }
	await assert.rejects(observeStrict([...cases, { ...cases[0]!, id: 'b' }], 1000, unavailable), { message: /case a/ })
})

test('strict differential families run real compile, render and fresh Chromium frames on the smoke domains', { skip: skipBunOracle, timeout: 56000 }, async () => {
	const report = await runDifferential<typeof import('../differential/strict-run.ts').report>('differential/strict-run.ts', ['--smoke'])
	assert.deepStrictEqual(report.failures, [])
	assert.strictEqual(report.foreign.cases, 650)
	assert.strictEqual(report.foreign.noForeignEntry + report.foreign.refused + report.foreign.observed, report.foreign.cases)
	assert.strictEqual(report.foreign.browserForeignAmongAccepted, 0)
	assert.strictEqual(report.text.pairs, 144)
})

test('strict family oracle detects planted name, text-owner and foreign-count disagreements', { timeout: 11000 }, async () => {
	const { strictFamilies } = await import('../differential/strict-families.ts')
	const report = await strictFamilies(false, async cases => cases.map(item => ({ id: item.id, places: ['1|tag'], urls: ['javascript:x'], lists: [], foreign: true, text: false })))
	assert.strictEqual(report.failures.some(item => item.detail === '1|tag'), true)
	assert.strictEqual(report.failures.some(item => item.detail === 'forbidden URL carrying marker'), true)
	assert.strictEqual(report.failures.some(item => item.detail === 'browser foreign but probe compiled'), true)
	assert.strictEqual(report.failures.some(item => item.detail === 'accepted text owner did not hold probe as text'), true)
	const unknown = spawnSync('bun', ['differential/strict-run.ts', '--bad'], { timeout: 10000, encoding: 'utf8' })
	assert.ok((unknown.status ?? 0) > 0)
	assert.ok(unknown.stderr.includes('usage: bun differential/strict-run.ts'))
})

test('strict Chromium transport reports planted URL, name, tag and comment markers', { timeout: 56000 }, async () => withBrowserTemp(async () => {
	const { observeStrict } = await import('../differential/strict-browser.ts')
	const html = ['<a href="javascript:M1=1 N1=2">', '<div n1="value">', '<n1></n1>', '<!--javascript:M1=1 N1=2-->']
	const readings = await observeStrict(html.map((value, index) => ({ id: `planted-${index}`, html: value, kind: 'places' })))
	assert.deepStrictEqual(readings[0]?.urls, ['javascript:M1=1 N1=2'])
	assert.ok(readings[0]?.places.includes('1|attr:a.href'))
	assert.ok(readings[1]?.places.includes('1|name'))
	assert.ok(readings[2]?.places.includes('1|tag'))
	assert.ok(readings[3]?.places.includes('1|comment'))
}))


test('G-31: placement oracle folds foreignObject and checks plain text parents', { timeout: 56000 }, async () => {
	const { placementFailures } = await import('../differential/strict-families.ts')
	const { observeStrict } = await import('../differential/strict-browser.ts')
	assert.deepStrictEqual(placementFailures(['1|text:foreignObject'], new Set(['text:foreignobject'])), [])
	for (const parent of ['script', 'style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']) {
		assert.deepStrictEqual(placementFailures([`1|text:${parent}`], new Set(['text'])), [`1|text:${parent}`])
	}
	const [reading] = await observeStrict([{ id: 'G-31-foreignObject', html: '<svg><foreignObject>GALLEY_TEXT&lt;i data-galley-probe&gt;</foreignObject></svg>', kind: 'text', owner: 'foreignobject' }])
	assert.strictEqual(reading?.text, true)
})


test('B3: strict browser observes decoded marker-bearing URL lists and rejects malformed list readings', { timeout: 56000 }, async () => {
	const { observeStrict, readStrictOutput } = await import('../differential/strict-browser.ts')
	const cases = [{ id: 'lists', kind: 'places' as const, html: '<img srcset="/a&amp;b 1x, javascript:M1=1 2x"><link imagesrcset="/a 1x, //M1=1 2x"><img srcset="/unmarked">' }]
	const [result] = await observeStrict(cases)
	assert.deepStrictEqual(result!.lists, ['/a&b 1x, javascript:M1=1 2x', '/a 1x, //M1=1 2x'])
	for (const lists of [undefined, null, 'x', [1]]) {
		const encoded = Buffer.from(JSON.stringify([{ ...result, lists }])).toString('base64')
		assert.throws(() => readStrictOutput(`<pre id="result">${encoded}</pre>`, cases), { message: /Malformed strict observations/ })
	}
})
