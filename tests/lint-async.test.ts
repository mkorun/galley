import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { lint, type CompileOptions, type GalleyDiagnosticError } from '../index.ts'
import { render } from './helpers.ts'

test('only boolean true allows JavaScript in compilation and lint', async () => {
	for (const allowCode of [undefined, null, false, 0, '', 1, 'false', 'yes', {}, [], true]) {
		const options = { allowCode: allowCode as boolean }
		for (const source of ['{@js}return "ran"{@js}', '{@js}return await Promise.resolve("ran"){@js}']) {
			if (allowCode === true) {
				assert.deepStrictEqual(await lint(source, options), [])
				const template = await galley(source, options)
				assert.strictEqual(template.async, true)
				assert.strictEqual(await template.render({}), 'ran')
			} else {
				assert.deepStrictEqual((await lint(source, options)).map(d => d.code), ['G3004'])
				await assert.rejects(galley(source, options), (error: GalleyDiagnosticError) => error?.diagnostic?.code === 'G3004')
			}
		}
	}
})

test('inherited options retain their values and original getter receivers', async () => {
	const options: CompileOptions = Object.create({
		sourceId: 'inherited.sort',
		get strictUndefined() { assert.strictEqual(this, options); return true },
		get filters() { assert.strictEqual(this, options); return { mark: (value: unknown) => `[${value}]` } },
		get includes() { assert.strictEqual(this, options); return { import: async () => '{ missing }' } },
	})
	const template = await galley('{ missing }', options)
	assert.throws(() => template.render({}), { message: /G5002: missing is undefined at inherited\.sort:1:3/ })
	await assert.rejects(galley('{', options), (error: GalleyDiagnosticError) => error?.diagnostic?.code === 'G3019' && error.diagnostic.span.source.id === 'inherited.sort')
	assert.deepStrictEqual((await lint('{', options)).map(d => d.code), ['G3019'])
	const filtered = await galley('{ value | mark }', options)
	assert.strictEqual(await filtered.render({ value: 'V' }), '[V]')
	assert.deepStrictEqual(await lint('{ value | mark }', options), [])
	const partial = await galley('{@partial p.sort}', options)
	assert.throws(() => partial.render({}), { message: /G5002/ })
	assert.deepStrictEqual(await lint('{@partial p.sort}', options), [])
})

test('allowCode is read once per public call and shared by every JS block', async () => {
	const source = '{@js}return "A"{@js}{@js}return await Promise.resolve("B"){@js}'
	for (const value of [undefined, false, 1, 'false', {}, true]) {
		let reads = 0
		const options: CompileOptions = { get allowCode() { reads++; return value as boolean } }
		if (value === true) {
			const template = await galley(source, options)
			assert.strictEqual(template.async, true)
			assert.strictEqual(await template.render({}), 'AB')
		} else await assert.rejects(galley(source, options), (error: GalleyDiagnosticError) => error?.diagnostic?.code === 'G3004')
		assert.strictEqual(reads, 1)
		reads = 0
		assert.deepStrictEqual((await lint(source, options)).map(d => d.code), value === true ? [] : ['G3004', 'G3004'])
		assert.strictEqual(reads, 1)
	}
})

test('G-35: lint always returns a Promise; partials preserve context without a resolver', async () => {
	for (const options of [{}, { includes: { import: async () => '' } }]) {
		const result: Promise<import('../compiler/types.ts').Diagnostic[]> = lint('ok', options)
		assert.ok(result instanceof Promise)
		assert.deepStrictEqual(await result, [])
		assert.deepStrictEqual((await lint('<p>a < b</p>{@partial x.sort}', options)).map(d => d.code), ['G3014'])
		assert.deepStrictEqual((await lint('<a hr\nef="javascript:{ u }">{@partial x.sort}', { ...options, strip: true })).map(d => d.code), ['G3015'])
		assert.deepStrictEqual((await lint('<a hr\nef="javascript:{ u }">{@partial x.sort}', { ...options, strip: false })).map(d => d.code), [])
	}
	assert.deepStrictEqual(await lint('{@partial p.sort}'), [])
	assert.deepStrictEqual((await lint('<p>{ v }{@partial p.sort}</p>')).map(d => d.code), [])
	const options = { includes: { import: async () => ' title="x" ' } }
	const source = '<a hidden{@partial p.sort}href="/ok">'
	assert.deepStrictEqual(await lint(source, options), [])
	assert.notStrictEqual(await galley(source, options), undefined)
})

