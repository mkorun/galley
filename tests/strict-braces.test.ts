import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { GalleyDiagnosticError, lint, lex, parse } from '../index.ts'

const malformed = ["{ n > 2 ? 'big' : 'small' }", '{ n + 1 }', '{ i + 1 }', "{ 'a' + b }", '{ b.toLowerCase() }', '{!-- note --}', '{ user name }', '{ b | }', '{ n == 3 }', '{ !flag }', '{ (b) }', '{ 7 }', '{}', '{\nb }', '{ b', '{#if b', '{@raw b', '{@js}return 1']
const owners = ['', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'script', 'style', 'attribute', 'comment']
const surround = (body: string, owner: string) => owner === 'attribute' ? `<p title="${body}"></p>` : owner === 'comment' ? `<p><!-- ${body} --></p>` : owner ? `<${owner}>${body}</${owner}>` : body

const braceError = async (source: string, options = {}, offset = source.indexOf('{')) => {
	const error = await galley(source, options).catch(error => error)
	assert.ok(error instanceof GalleyDiagnosticError, source)
	assert.strictEqual(error.diagnostic.code, 'G3019', source)
	assert.strictEqual(error.diagnostic.span.start, offset)
	assert.strictEqual(error.diagnostic.span.end, offset + 1)
	assert.ok(error.diagnostic.help.includes('Write \\{'))
	assert.deepStrictEqual(await lint(source, options), [error.diagnostic])
	return error.diagnostic
}

test('every unescaped opening brace requires a valid tag, in every text context', async () => {
	for (const fragment of malformed) for (const owner of owners) {
		await braceError(surround(fragment, owner))
		const escaped = surround('\\' + fragment, owner)
		assert.strictEqual((await galley(escaped)).render({}), surround(fragment, owner))
	}
	await braceError('{#each xs as x, i}{ i + 1 }{/each}', {}, 18)
	assert.strictEqual((await galley('}')).render({}), '}')
})

test('malformed tags explain the parser reason; invalid openers and missing delimiters explain the grammar', async () => {
	for (const [source, reason] of [['{ n + 1 }', 'Unexpected "+ 1" after path'], ['{ b', 'no closing }'], ['{}', 'a tag begins with a name (preceded only by spaces or tabs), #, :, / or @'], ['{@js}return 1', 'no closing {@js}']]) {
		assert.strictEqual((await braceError(source!)).message, `Invalid template tag: ${reason}`)
	}
	const firstName = await braceError('{ user-name }')
	assert.ok(firstName.message.includes('first path name must be an identifier'))
	assert.ok(firstName.help.includes('$.user-name'))
	for (const text of ['{}', '{ value', '{@js}']) assert.throws(() => lex({ id: 'lex', text }), { message: /G3019/ })
	assert.throws(() => parse({ id: 'parse', text: '{ n + 1 }' }), { message: /G3019/ })
})

test('structural errors explain how to escape literal code braces', async () => {
	for (const [source, code] of [
		['<script>function f() {/* noop */}</script>', 'G2001'],
		['<style>{#id}</style>', 'G2200'], ['<style>{@media}</style>', 'G2100'],
		['<script>x = {:a}</script>', 'G2002'], ['{#each xs as x}{:a}{/each}', 'G2002'],
	]) {
		const error = await galley(source!).catch(error => error)
		assert.ok(error instanceof GalleyDiagnosticError)
		assert.strictEqual(error.diagnostic.code, code)
		assert.ok(error.diagnostic.help.includes('Write \\{ for a literal brace.'))
		assert.deepStrictEqual(await lint(source!), [error.diagnostic])
	}
})

test('every ordinary tag kind ends at the first closing brace, regardless of quotes or line breaks', () => {
	for (const quote of ["'", '"']) for (const newline of ['', '\n', '\r', '\u2028', '\u2029']) {
		for (const [kind, content] of [
			['expression', ` x ?? ${quote}${newline}`], ['block-open', `#if x === ${quote}${newline}`],
			['continuation', `:else if x === ${quote}${newline}`], ['block-close', `/if ${quote}${newline}`],
			['directive', `@raw ${quote}${newline}`],
		]) {
			const text = `{${content}}${quote} }`
			const tokens = lex({ id: 'boundary', text })
			assert.deepStrictEqual(tokens.map(token => token.kind), [kind, 'text'])
			assert.strictEqual(tokens[0]!.span.end, text.indexOf('}') + 1)
			assert.strictEqual(tokens[0]!.value, (kind === 'expression' ? content! : content!.slice(1)).trim())
			assert.strictEqual(tokens[1]!.value, `${quote} }`)
		}
	}
})

test('missing closing braces are G3019 at the brace, without interpreting quotes in later text', async () => {
	for (const source of ["<p>{ name</p>\n<p>Don't</p>", "{ x ?? 'open\nnext", '{@raw "open', '{#if value']) {
		assert.strictEqual((await braceError(source)).message, 'Invalid template tag: no closing }')
	}
})

test('quoted closing braces fail in every text context; strings passed through data still render', async () => {
	for (const expression of ["x ?? '}'", "x | default('}')", "a['}']"]) {
		for (const owner of owners) await braceError(surround(`{ ${expression} }`, owner))
	}
	const options = { filters: { default: (value: unknown, fallback: unknown) => value ?? fallback } }
	for (const source of ['{ x ?? fallback }', '{ x | default(fallback) }', '{ a[key] }']) {
		assert.strictEqual((await galley(source, options)).render({ fallback: '}', key: '}', a: { '}': '}' } }), '}')
		assert.deepStrictEqual(await lint(source, options), [])
	}
})

test('malformed outputs preserve the parser reason without inferring why quotes are unmatched', async () => {
	for (const quote of ["'", '"']) {
		const pathReason = `Expected a path segment, found ${JSON.stringify(quote)}`
		for (const [expression, reason] of [
			[`x ?? ${quote}}${quote}`, pathReason], [`x ?? ${quote}text}${quote}`, pathReason],
			[`x | default(${quote}}${quote})`, 'Pipe default is missing its closing )'],
			[`a[${quote}}${quote}]`, 'Unclosed or escaped bracket string is not supported'],
			[`x ?? ${quote}${quote === "'" ? '"' : "'"}${quote}()`, pathReason],
			[`x | default(${quote}ok${quote})()`, pathReason],
		]) {
			assert.strictEqual((await braceError(`{ ${expression} }`)).message, `Invalid template tag: ${reason}`)
		}
	}
	for (const source of ["{ y ?? 'it's' }", String.raw`{ x ?? 'it\'s' } and Bob's`]) {
		assert.strictEqual((await braceError(source)).message, 'Invalid template tag: String literals may not contain quotes or escapes')
	}
	assert.strictEqual((await braceError("<p>{ name</p>\n<p>Don't</p>{ x }")).message, 'Invalid template tag: Expected a path segment, found "/"')
})

test('only an adjacent backslash escapes the brace; removed sections and JS bodies keep their treatment', async () => {
	for (const source of ['\\ { n + 1 }', 'a\\b{ n + 1 }']) await braceError(source)
	const source = '<galley:config>{ broken</galley:config><!-- { broken -->\n{@js}const o = { k: "{" }; return o.k;{@js}'
	assert.strictEqual(await (await galley(source, { allowCode: true })).render({}), '{')
})

test('malformed snippets are rejected even unused, through partials and every render context', async () => {
	for (const owner of ['', 'p', 'script', 'style']) {
		const body = '\n{#snippet s()}{ n + 1 }{/snippet}'
		const call = owner ? surround('{@render s()}', owner) : ''
		await braceError(body + call, {}, body.indexOf('{ n'))
		const includes = { basedir: 'parts', import: async () => body }
		const error = await braceError('{@partial library.sort}' + call, { includes }, body.indexOf('{ n'))
		assert.strictEqual(error.span.source.id, 'parts/library.sort')
	}
})

test('source removals and strip preserve the original error offset', async () => {
	for (const strip of [false, true]) for (const owner of owners) {
		const before = '<galley:config>{ ignored }</galley:config><!-- { ignored } -->\n\\{ escaped }\n'
		const source = before + surround('{ !flag }', owner)
		const error = await braceError(source, { strip, sourceId: 'braces.chase' }, source.indexOf('{ !flag }'))
		assert.strictEqual(error.span.source.id, 'braces.chase')
	}
})

test('strictBraces is accepted but never read; valid tags keep their context checks', async () => {
	const options = { get strictBraces(): boolean { throw new Error('deprecated option was read') } }
	assert.strictEqual((await galley('{ value }', options)).render({ value: 'ok' }), 'ok')
	assert.deepStrictEqual(await lint('{ value }', options), [])
	await braceError('{ n + 1 }', options)
	for (const [source, code] of [['<script>{ value }</script>', 'G3018'], ['<style>{ value }</style>', 'G3018'], ['<p onclick="{ value }">', 'G3017'], ['<p><!-- { value } --></p>', 'G3013']]) {
		await assert.rejects(galley(source!), { message: new RegExp(RegExp.escape(code!)) })
		assert.strictEqual((await lint(source!))[0]!.code, code!)
	}
})

test('output openers accept spaces and tabs, retaining value spans, but reject other leading whitespace', async () => {
	for (const padding of [' ', '\t', ' \t', '\t ']) {
		const text = `{${padding}value${padding}}`
		assert.strictEqual((await galley(text)).render({ value: 'ok' }), 'ok')
		assert.deepStrictEqual(await lint(text), [])
		const token = lex({ id: 'tabs', text })[0]!
		assert.strictEqual(token.value, 'value')
		assert.strictEqual(token.valueStart, 1 + padding.length)
	}
	for (const whitespace of ['\n', '\r', '\f', '\u00a0']) {
		assert.ok((await braceError(`{${whitespace}value }`)).message.includes('preceded only by spaces or tabs'))
	}
})
