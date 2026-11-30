import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { GalleyDiagnosticError, lint } from '../index.ts'

test('G1106: leading-zero numbers fail at the literal, including negatives and decimals', async () => {
	for (const [number, replacement] of [['007', '7'], ['-01', '-1'], ['00', '0'], ['-00', '-0'], ['00.5', '0.5'], ['0009.50', '9.50']]) {
		for (const source of [`{#if n === ${number}}yes{/if}`, `{@const n = ${number}}`, `{@raw ${number}}`, `{ n ?? ${number} }`, `{ n | oneOf(${number}) }`, `{#snippet s(x)}{ x }{/snippet}{@render s(${number})}`]) {
			const error = await galley(source).catch(error => error)
			assert.ok(error instanceof GalleyDiagnosticError)
			assert.strictEqual(error.diagnostic.code, 'G1106')
			assert.strictEqual(error.diagnostic.span.start, source.indexOf(number!))
			assert.strictEqual(error.diagnostic.span.end, source.indexOf(number!) + number!.length)
			assert.strictEqual(error.diagnostic.help, `Write ${replacement} without leading zeros.`)
			assert.deepStrictEqual((await lint(source))[0], error.diagnostic)
		}
	}
	for (const number of ['0', '-0', '0.5', '-0.5', '10', '-10', '123.45']) {
		assert.strictEqual((await galley(`{@raw ${number}}`)).render({}), String(Number(number)))
	}
})

test('quoted operands form comparisons; invalid literals keep their reason in conditions and outputs', async () => {
	for (const [expression, expected] of [["'x' === 'y'", 'no'], ['"x" === "x"', 'yes'], ["'a' !== 'b'", 'yes'], ["'a' < 'b'", 'yes'], ["'a' === 'a' && 'b' === 'b'", 'yes'], ["'a' === 'b' || 'c' === 'c'", 'yes'], ["'a===b' === 'a===b'", 'yes'], ["'!<=>|?' === '!<=>|?'", 'yes']]) {
		const source = `{#if ${expression}}yes{:else}no{/if}`
		assert.deepStrictEqual(await lint(source), [])
		assert.strictEqual((await galley(source)).render({}), expected)
		assert.strictEqual((await galley(`{@const result = ${expression}}{ result }`)).render({}), expected === 'yes' ? 'true' : 'false')
	}
	for (const literal of ["'it's'", "'a'b'", '"a"b"', "'a<=>b'c'", "'a'b'c'", '"a"b"c"', "'a\\b'", "'a<=>b'c'd'", "'a' + 'b'"]) {
		for (const source of [`{#if ${literal}}yes{/if}`, `{@raw ${literal}}`]) {
			await assert.rejects(galley(source), { message: /G1101/ })
			assert.strictEqual((await lint(source))[0]!.code, 'G1101')
		}
		const source = `{ x ?? ${literal} }`
		const error = await galley(source).catch(error => error)
		assert.strictEqual(error.diagnostic.code, 'G3019')
		assert.ok(error.diagnostic.message.includes('String literals may not contain quotes or escapes'))
		assert.deepStrictEqual(await lint(source), [error.diagnostic])
	}
	assert.strictEqual((await galley(`{@raw "it's"}`)).render({}), "it's")
	await assert.rejects(galley("{@const text = 'it's'}"), { message: /G2108/ })
})

test('a quote at only one end cannot turn a path into a string', async () => {
	for (const value of ["name'", 'name"', "'name", '"name']) {
		for (const directive of ['raw', 'const result =']) {
			const source = `{@${directive} ${value}}`
			const code = directive === 'raw' ? (value.startsWith('name') ? 'G1006' : 'G1001') : 'G2108'
			const error = await galley(source).catch(error => error)
			assert.ok(error instanceof GalleyDiagnosticError)
			assert.strictEqual(error.diagnostic.code, code)
			assert.deepStrictEqual((await lint(source))[0], error.diagnostic)
		}
	}
})

test('outputs containing quoted comparisons render values; escaping the brace preserves text', async () => {
	for (const source of ["<p>{ a || 'x' === 'y' }</p>", "<p>{ a | oneOf('x' === 'y') }</p>"]) {
		assert.strictEqual((await galley(source)).render({ a: 0 }), '<p>false</p>')
		const escaped = source.replace('{', '\\{')
		assert.strictEqual((await galley(escaped)).render({ a: 0 }), source)
	}
})

const numberError = async (source: string, number: string, code: string, help: string) => {
	const error = await galley(source).catch(error => error)
	assert.ok(error instanceof GalleyDiagnosticError)
	assert.strictEqual(error.diagnostic.code, code)
	assert.strictEqual(error.diagnostic.span.start, source.indexOf(number))
	assert.strictEqual(error.diagnostic.span.end, source.indexOf(number) + number.length)
	assert.strictEqual(error.diagnostic.help, help)
	// Numbers stop parsing before lint findings are collected.
	assert.deepStrictEqual(await lint(source), [error.diagnostic])
	return error.diagnostic.message as string
}
const placements = (path: string) => [`{ ${path} }`, `{@raw ${path}}`, `{@const x = ${path}}`, `{#if ${path}}y{/if}`, `{#each ${path} as x}{/each}`, `{#snippet s(x)}{ x }{/snippet}{@render s(${path})}`]

test('G1106: a leading zero in brackets is refused as in a literal, with the same message and spelling', async () => {
	for (const [number, replacement] of [['007', '7'], ['-01', '-1'], ['00', '0'], ['-00', '-0']]) {
		for (const path of [`a[${number}]`, `a[ ${number} ]`, `a.b[${number}].c`]) {
			for (const source of placements(path)) {
				assert.strictEqual(await numberError(source, number, 'G1106', `Write ${replacement} without leading zeros.`), `Number ${number} has a leading zero`)
			}
		}
	}
})

test('G1107: a number beyond Number.MAX_SAFE_INTEGER is refused in brackets and as a literal', async () => {
	const help = 'Write it as a quoted string, or pass it in template data.'
	const nines = '9'.repeat(310)
	for (const number of ['9007199254740992', '9007199254740993', '-9007199254740993', '1000000000000000000000', nines]) {
		for (const source of placements(`a[${number}]`)) {
			assert.strictEqual(await numberError(source, number, 'G1107', help), `Number ${number} exceeds the largest safe integer, ${Number.MAX_SAFE_INTEGER}, in magnitude`)
		}
	}
	for (const number of ['9007199254740992', '9007199254740993', '-9007199254740993', '9007199254740991.5', '1000000000000000000000', nines, `${nines}.5`]) {
		for (const source of [`{@raw ${number}}`, `{#if n === ${number}}y{/if}`, `{@const n = ${number}}`, `{ n ?? ${number} }`, `{ n | oneOf(${number}) }`]) await numberError(source, number, 'G1107', help)
	}
	// Decided on the spelling: Number() rounds each of these to the bound itself.
	const rounded = ['9007199254740991.1', '-9007199254740991.1', '9007199254740991.499', '-9007199254740991.000001', ...'123456789'.split('').map(digit => `9007199254740991.0${digit}`)]
	for (const number of rounded) {
		for (const source of [`{@raw ${number}}`, `{@const n = ${number}}{ n }`, `{ n | oneOf(${number}) }`, `{#snippet s(x)}{ x }{/snippet}{@render s(${number})}`]) await numberError(source, number, 'G1107', help)
		const includes = { import: () => Promise.resolve(`{@raw ${number}}`) }
		for (const result of [await galley('{@partial p.sort}', { includes }).catch(error => error.diagnostic), (await lint('{@partial p.sort}', { includes })).at(-1)]) {
			assert.strictEqual(result.code, 'G1107')
			assert.strictEqual(result.span.source.text.slice(result.span.start, result.span.end), number)
		}
	}
	// Numbers are checked wherever they are read, including in unused snippets.
	const key = 'a[9007199254740992]'
	for (const source of [`{#if p}{ ${key} }{/if}`, `{#if p}x{:else}{ ${key} }{/if}`, `{#each l as i}{ ${key} }{/each}`, `{#each l as i}x{:else}{ ${key} }{/each}`, `{#snippet s()}{ ${key} }{/snippet}`, `{#if !${key}}y{/if}`, `{ ${key} === n }`, `{ ${key} | upper }`]) await numberError(source, '9007199254740992', 'G1107', help)
	// 0.5.0 wrote Infinity as an identifier that a constant could shadow.
	await numberError(`{@const Infinity = 'x'}{ a[${nines}] }`, nines, 'G1107', help)
})

test('a safe integer in brackets reaches the generated code as the integer the template wrote', async () => {
	const a = { '9007199254740991': 'max', '-9007199254740991': 'min', '7': 'seven', '0': 'zero' }
	for (const [path, expected] of [['a[9007199254740991]', 'max'], ['a[-9007199254740991]', 'min'], ['a[ 7 ]', 'seven'], ['a[0]', 'zero'], ['a[-0]', 'zero']]) {
		const source = `{ ${path} }`
		assert.deepStrictEqual(await lint(source), [])
		const template = await galley(source, { debug: true })
		assert.strictEqual(template.render({ a }), expected)
		assert.ok(template.source.includes(`?.[${path.slice(2, -1).trim().replace('-0', '0')}]`))
	}
	for (const number of ['9007199254740991', '-9007199254740991', '9007199254740991.0', '-9007199254740991.000', '9007199254740990.5', '0.5', '1.25', '-1.25']) {
		assert.deepStrictEqual((await lint(`{@raw ${number}}`)).map(diagnostic => diagnostic.code), ['G3002'])
		assert.strictEqual((await galley(`{@raw ${number}}`)).render({}), String(Number(number)))
	}
})

test('numbers are checked as read, even before a later syntax error or a context refusal', async () => {
	for (const [number, code, help] of [['007', 'G1106', 'Write 7 without leading zeros.'], ['9007199254740992', 'G1107', 'Write it as a quoted string, or pass it in template data.']]) {
		for (const source of [
			`<script>if (true) { a[${number}](); }</script>`, `<style>{ a[${number}] === foo-bar }</style>`,
			`<p>{ a[${number}] | nofilter }</p>`, `{ user-name[${number}] }`,
			`{@const a = a[${number}]()}`, `{#each a[${number}]() as x}{/each}`, `{#if a[${number}]()}y{/if}`,
			`{@raw a[${number}]()}`, `{@const x = ${number}}{@js}return (;{@js}`,
		]) await numberError(source, number!, code!, help!)
	}
	// Decimal bracket keys are not in the path grammar; quoting is the supported spelling.
	await assert.rejects(galley('{ a[9007199254740991.1]() }'), { message: /G3019/ })
	const raw = '<p>{@raw a[9007199254740992]}</p>'
	assert.deepStrictEqual((await lint(raw)).map(diagnostic => diagnostic.code), ['G1107'])
})

test('quoted keys and strings are controls for number validation', async () => {
	for (const key of ['007', '-01', '9007199254740993', '9007199254740991.1', '9'.repeat(310)]) {
		for (const quote of ["'", '"']) {
			assert.strictEqual((await galley(`{ a[${quote}${key}${quote}] }`)).render({ a: { [key]: 'kept' } }), 'kept')
			assert.strictEqual((await galley(`{@raw ${quote}${key}${quote}}`)).render({}), key)
		}
	}
})

test('a leading-zero literal is G1106 where it is read, even in a tag that parses no further', async () => {
	for (const source of ['<p>{ n === 007 || f() }</p>', '<p>{ n | oneOf(007, ) }</p>', '<p>{ n | oneOf(007) | 1x }</p>', '<script>if (true) { n === 007 || f() }</script>']) {
		const error = await galley(source).catch(error => error)
		assert.ok(error instanceof GalleyDiagnosticError)
		assert.strictEqual(error.diagnostic.code, 'G1106')
		assert.strictEqual(error.diagnostic.span.start, source.indexOf('007'))
		assert.strictEqual(error.diagnostic.span.end, source.indexOf('007') + 3)
		assert.deepStrictEqual(await lint(source), [error.diagnostic])
	}
})
