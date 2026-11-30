import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import galley, { lint, parse } from '../index.ts'
import util from '../util.ts'

const render = async (source: string, data: object = {}) => (await galley(source)).render(data)

test('B5: oneOf uses strict equality for literals, paths and every edge', async () => {
	const object = {}, other = {}
	for (const [value, candidate, expected] of [[1, '1', false], [NaN, NaN, false], [object, object, true], [object, other, false], [null, null, true], [0, -0, true]]) {
		assert.strictEqual(util.oneOf(value, candidate), expected as boolean)
		assert.strictEqual(await render('{#if value | oneOf(candidate)}y{:else}n{/if}', { value, candidate }), expected ? 'y' : 'n')
	}
	assert.strictEqual(util.oneOf('x'), false)
	assert.strictEqual(await render("{#if style | oneOf('lines', 'ink', 'dots')}y{/if}", { style: 'ink' }), 'y')
})

test('B5: parenthesized pipes are operands and grouping stays in the AST', async () => {
	const data = { hidden: true, s: 'published', n: 2, xs: ['a', 'b'] }
	for (const condition of ["hidden || (s | oneOf('draft'))", "!(s | oneOf('draft'))", "(s | oneOf('published')) && n > 1", "(s | upper) === 'PUBLISHED'", "(s | upper | lower) === s"]) {
		assert.strictEqual(await render(`{#if ${condition}}y{:else}n{/if}`, data), 'y')
	}
	assert.strictEqual(await render("{ x ?? (s | upper) }", data), 'PUBLISHED')
	assert.strictEqual(await render("{#each xs as x}{#if (isFirst | oneOf(true)) && (isLast | oneOf(false))}{ length }{/if}{/each}", data), '2')
	const ast = parse({ id: 'group', text: '{@const c = (a || b) | upper}' })
	assert.partialDeepStrictEqual(ast.children[0], { expression: { input: { parenthesized: true, kind: 'binary' } } })
})

test('B5: outputs with parenthesized pipes render or report the registered-filter and script/style rules', async () => {
	const output = '{ a || (b | upper) }'
	assert.strictEqual(await render(`<p>${output}</p>`, { b: 'b' }), '<p>B</p>')
	await assert.rejects(galley('<p>{ a || (b | absent) }</p>'), { message: /G3001/ })
	for (const tag of ['script', 'style']) {
		await assert.rejects(galley(`<${tag}>{ a || (b | absent) }</${tag}>`), { message: /G3001/ })
		await assert.rejects(galley(`<${tag}>${output}</${tag}>`), { message: /G3018/ })
	}
	for (const tag of ['p', 'script', 'style']) {
		assert.strictEqual(await render(`<${tag}>\\${output}</${tag}>`), `<${tag}>${output}</${tag}>`)
	}
})

test('B5: operators after a pipe name parentheses in G1102 and G1103 help', async () => {
	for (const operator of ['??', '||', '&&', '===', '!==', '<', '>', '<=', '>=']) {
		for (const [pipe, code] of [['upper', 'G1102'], ["oneOf('published')", 'G1103']]) {
			const source = `{#if s | ${pipe} ${operator} n}y{/if}`
			const [diagnostic] = await lint(source)
			assert.strictEqual(diagnostic?.code, code!)
			assert.ok(diagnostic?.help.includes("{#if (s | oneOf('published')) && n > 1}"))
			await assert.rejects(galley(source), { message: new RegExp(RegExp.escape(code!)) })
		}
	}
	for (const [pipe, code] of [['bad-name', 'G1102'], ["oneOf('||') trailing", 'G1103'], ['upper(a || b', 'G1103'], ['upper[a || b]', 'G1102']]) {
		const [diagnostic] = await lint(`{#if s | ${pipe}}y{/if}`)
		assert.strictEqual(diagnostic?.code, code!)
		assert.strictEqual(diagnostic?.help, undefined)
	}
	assert.strictEqual(await render("{#if (s | oneOf('published')) && n > 1}y{/if}", { s: 'published', n: 2 }), 'y')
	assert.strictEqual(await render('{#if (b | upper) || a}y{/if}', { b: 'b' }), 'y')
})

test('B5: G3022 points at the complete pipe expression, including its nested source', async () => {
	const source = 'line\n{#if flag && (a || b | upper)}y{/if}'
	const error = await galley(source, { sourceId: 'article.chase' }).catch(error => error)
	const [diagnostic] = await lint(source, { sourceId: 'article.chase' })
	for (const item of [diagnostic, error.diagnostic]) {
		assert.strictEqual(item.code, 'G3022')
		assert.strictEqual(item.span.start, source.indexOf('a || b'))
		assert.strictEqual(item.span.end, source.indexOf('upper') + 'upper'.length)
	}
})

test('B5: G3022 refuses ungrouped operators with a rewrite for their position', async () => {
	for (const operator of ['||', '&&', '===', '!==', '<', '>', '<=', '>=']) {
		for (const source of [`{ a ${operator} b | upper }`, `{@const c = a ${operator} b | upper}`, `{#if a ${operator} b | upper}y{/if}`, `{#if no}n{:else if a ${operator} b | upper}y{/if}`]) {
			const [diagnostic] = await lint(source)
			assert.partialDeepStrictEqual(diagnostic, { code: 'G3022', severity: 'error' })
			assert.ok(diagnostic!.help.includes(source.startsWith('{ a') ? '{@const' : 'parentheses'))
			await assert.rejects(galley(source), { message: /G3022/ })
		}
	}
	await assert.rejects(galley('{#if !a | upper}y{/if}'), { message: /G3022/ })
	assert.strictEqual(await render('{@const chosen = a || b}{ chosen | upper }', { b: 'b' }), 'B')
	assert.strictEqual(await render('{@const chosen = (a || b) | upper}{ chosen }', { b: 'b' }), 'B')
	assert.strictEqual(await render('{#if (!a) | oneOf(true)}y{/if}', {}), 'y')
	assert.strictEqual(await render("{ a ?? 'fallback' | upper }"), 'FALLBACK')
	assert.strictEqual(await render("{ a || b ?? 'fallback' | upper }"), 'FALLBACK')
	await assert.rejects(render('{ (a || b) | upper }', { b: 'b' }), { message: /G3019/ })
})

test('B5: lint finds filters and ambiguous pipes throughout expression trees', async () => {
	for (const expression of ['(x | absent) || y', 'x && (y | absent)', '!(x | absent)', '(x | absent) | upper', 'x | oneOf(y | absent)']) {
		assert.deepStrictEqual((await lint(`{#if ${expression}}y{/if}`)).map(item => item.code), ['G3001'])
	}
	for (const expression of ['(a || b | upper) | lower', '!(a || b | upper)', 'x && (a || b | upper)', '(a || b | upper) && x', 'x | oneOf(a || b | upper)']) {
		assert.deepStrictEqual((await lint(`{#if ${expression}}y{/if}`)).map(item => item.code), ['G3022'])
	}
})

test('B5: plural uses host categories, including fractions and negative counts', async () => {
	const forms = { one: 'Kommentar', other: 'Kommentare', few: 'pliki', many: 'plików' }
	for (const [count, locale, expected] of [[1, 'de', 'Kommentar'], [3, 'de', 'Kommentare'], [3, 'pl', 'pliki'], [5, 'pl', 'plików'], [-1, 'de', 'Kommentar'], [1.5, 'de', 'Kommentare']] as const) {
		assert.strictEqual(util.plural(count, locale, forms), expected)
		assert.strictEqual(await render('{ count } { count | plural(locale, forms) }', { count, locale, forms }), `${count} ${expected}`)
	}
})

test('B5: plural rejects guesses with located failures and original error types', async () => {
	for (const count of [NaN, Infinity, -Infinity, '1', null, undefined]) assert.throws(() => util.plural(count as number, 'de', {}), TypeError)
	for (const locale of ['zz', 3, null, undefined]) assert.throws(() => util.plural(1, locale as string, {}), TypeError)
	for (const locale of ['', 'bad_locale']) assert.throws(() => util.plural(1, locale, {}), RangeError)
	for (const forms of [null, undefined, 'word', { few: 3 }, { other: 'fallback' }]) assert.throws(() => util.plural(3, 'pl', forms as any), { message: /plural has no form "few" for 3 in pl/ })
	const template = await galley('{ count | plural(locale, forms) }', { sourceId: 'plural.chase' })
	const error = await Promise.resolve().then(() => template.render({ count: NaN, locale: 'de', forms: {} })).catch(error => error)
	assert.strictEqual(error.message, 'G5003: filter plural failed at plural.chase:1:11: plural needs a finite number, not NaN')
	assert.ok(error.cause instanceof TypeError)
})


test('B5: plural caches rules per locale, without repeating host discovery', () => {
	const supported = mock.method(Intl.PluralRules, 'supportedLocalesOf')
	try {
		const forms = { one: 'one', other: 'other' }
		assert.strictEqual(util.plural(1, 'fr', forms), 'one')
		assert.strictEqual(util.plural(2, 'fr', forms), 'other')
		assert.strictEqual(supported.mock.callCount(), 1)
	} finally { supported.mock.restore() }
})

test('B5: plural keeps the first 100 locales and discovers overflow locales on every render', () => {
	// A fresh process gives the public compiler an empty cache, independent of other tests.
	const child = spawnSync(process.execPath, ['--eval', `
		import galley from './index.ts'
		import assert from 'node:assert/strict'
		let discoveries = 0
		const supported = Intl.PluralRules.supportedLocalesOf
		Intl.PluralRules.supportedLocalesOf = (...args) => { discoveries++; return supported(...args) }
		const template = await galley('{ count | plural(locale, forms) }')
		const totals = []
		for (let pass = 0; pass < 3; pass++) {
			for (let index = 0; index < 101; index++) {
				assert.equal(template.render({ count: 1, locale: 'en-x-cache' + index, forms: { one: 'one' } }), 'one')
			}
			totals.push(discoveries)
		}
		console.log(JSON.stringify(totals))
	`], { encoding: 'utf8', timeout: 3000 })
	assert.strictEqual(child.status, 0, child.stderr.toString())
	assert.deepStrictEqual(JSON.parse(child.stdout.toString()), [101, 102, 103])
})


test('B5: plural requires a locale string and an object of forms, even for host-coercible inputs', () => {
	for (const locale of [['de'], { 0: 'de', length: 1 }, new String('de')]) {
		assert.throws(() => util.plural(1, locale as any, { one: 'one' }), { message: /plural has no rules for the locale/ })
	}
	const callable = Object.assign(() => {}, { one: 'one' })
	assert.throws(() => util.plural(1, 'de', callable as any), { message: /plural has no form "one"/ })
})
