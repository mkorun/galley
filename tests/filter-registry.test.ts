import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import galley, { GalleyDiagnosticError, lint } from '../index.ts'
import util from '../util.ts'

test('B4: built-ins are linked without util; default and unknown filters fail at compile', async () => {
	assert.strictEqual(await (await galley('{#if xs | length}y{:else}n{/if}')).render({ xs: [1] }), 'y')
	for (const name of ['default', 'slugfiy', 'constructor', 'toString']) {
		const source = `line\n{ value | ${name} }`
		const error = await galley(source, { sourceId: 'article.chase' }).catch(error => error)
		assert.ok(error instanceof GalleyDiagnosticError)
		assert.partialDeepStrictEqual(error.diagnostic, { code: 'G3001', severity: 'error', message: `Unknown filter "${name}"` })
		assert.strictEqual(error.diagnostic.span.start, source.indexOf(name))
		assert.ok(error.diagnostic.help.includes('upper'))
		assert.strictEqual((await lint(source))[0]?.code, 'G3001')
	}
})

test('B4: galley and lint share custom filters, overrides and a compile-time snapshot', async () => {
	const filters = { upper: (value: string) => value + '!', custom: (value: string) => value + '?' }
	const source = '{ value | upper | custom }'
	assert.deepStrictEqual(await lint(source, { filters }), [])
	const template = await galley(source, { filters })
	filters.upper = () => 'changed'
	filters.custom = () => 'changed'
	assert.strictEqual(template.render({ value: 'a' }), 'a!?')
	assert.strictEqual(await (await galley('{ x | constructor }', { filters: { constructor: () => 'own' } })).render({}), 'own')
})

test('B4: a custom __proto__ filter remains an own entry and renders', async () => {
	const filters = { ['__proto__']: (value: string) => value + '!' }
	const source = '{ value | __proto__ }'
	assert.deepStrictEqual(await lint(source, { filters }), [])
	assert.strictEqual((await galley(source, { filters })).render({ value: 'own' }), 'own!')
})

test('B4: JavaScript cannot replace a linked filter for this or later renders', async () => {
	const source = '{@js}try { $$filters.upper = () => "changed" } catch (error) { if (!(error instanceof TypeError)) throw error }{@js}{ value | upper }'
	const template = await galley(source, { allowCode: true })
	assert.strictEqual(await template.render({ value: 'first' }), 'FIRST')
	assert.strictEqual(await template.render({ value: 'later' }), 'LATER')
})

test('B4: old API arguments and invalid filter entries fail loudly', async () => {
	for (const allowCode of [false, true]) {
		const template = await galley('ok', { allowCode })
		for (const extra of [{}, undefined]) {
			await assert.rejects(Promise.resolve().then(() => (template.render as any)({}, extra)), { message: /options\.filters/ })
		}
	}
	for (const compile of [galley, lint]) {
		for (const knownFilters of [new Set(), undefined]) await assert.rejects(compile('ok', { knownFilters } as any), TypeError)
		for (const filters of [null, [], 1, { upper: null }, { custom: 1 }]) await assert.rejects(compile('ok', { filters } as any), { message: /options\.filters/ })
	}
})

test('B4: every throwing filter names its own source place and preserves its cause', async () => {
	for (const allowCode of [false, true]) for (const cause of [new Error('boom'), 'thrown value']) {
		const source = 'line\n{ value | upper | explode }'
		const template = await galley(source, { allowCode, sourceId: 'article.chase', filters: { explode() { throw cause } } })
		const error = await Promise.resolve().then(() => template.render({ value: 'v' })).catch(error => error)
		assert.strictEqual(error.message, `G5003: filter explode failed at article.chase:2:19: ${cause instanceof Error ? cause.message : cause}`)
		assert.strictEqual(error.cause, cause)
	}
	const template = await galley('{@partial filters.sort}', { includes: { import: async () => '\n{ value | explode }' }, filters: { explode() { throw new Error('partial') } } })
	assert.throws(() => template.render({}), { message: /filters\.sort:2:11/ })
})

test('B4: successful filter calls do not compute line and column', async () => {
	const source = '{ x | upper }'
	const template = await galley(source)
	const failing = await galley(source, { filters: { upper() { throw new Error('filter failed') } } })
	const charCodeAt = String.prototype.charCodeAt
	let reads = 0
	const scan = mock.method(String.prototype, 'charCodeAt', function (this: string, index: number) {
		if (this === source) reads++
		return charCodeAt.call(this, index)
	})
	try {
		assert.strictEqual(template.render({ x: 'ok' }), 'OK')
		assert.strictEqual(reads, 0)
		assert.throws(() => failing.render({ x: 'ok' }), { message: /G5003/ })
		assert.ok(reads > 0, 'Reporting the filter failure must read the source location')
	} finally { scan.mock.restore() }
})


test('B4: successful and throwing filters restore the direct-call warning policy', async () => {
	const value = { toString() { throw new Error('conversion failed') } }
	const warning = mock.method(console, 'warn', () => {})
	try {
		for (const throws of [false, true]) {
			const template = await galley('{ value | custom }', { debug: true, filters: { custom() {
				if (throws) throw new Error('filter failed')
				return 'ok'
			} } })
			if (throws) assert.throws(() => template.render({}), { message: /G5003/ })
			else assert.strictEqual(template.render({}), 'ok')
			assert.strictEqual(util.number(value as any), '[object Object]')
			assert.strictEqual(warning.mock.callCount(), 0)
		}
	} finally { warning.mock.restore() }
})
