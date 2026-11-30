import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import galley, { GalleyDiagnosticError, lint, parse } from '../index.ts'
import { readContexts } from '../compiler/context.ts'
import { generate } from '../compiler/codegen.ts'
import { UrlPrefix } from '../compiler/url.ts'
import util from '../util.ts'
import { render, countUrlReads } from './helpers.ts'

const stop = async (template: string, data: object, attribute = 'href', prefix?: string) => {
	const compiled = await galley(template)
	assert.throws(() => compiled.render(data), { message: prefix === undefined ? new RegExp(`^G5001: ${attribute}=`) : new RegExp(RegExp.escape(`G5001: ${attribute}=${JSON.stringify(prefix)} is no URL`)) })
}
const refuse = async (source: string, code: string) => {
	try { await galley(source); throw new Error('expected refusal') }
	catch (error) {
		assert.ok(error instanceof GalleyDiagnosticError)
		const diagnostic = (error as GalleyDiagnosticError).diagnostic
		assert.strictEqual(diagnostic.code, code)
		assert.ok(diagnostic.help)
		assert.ok(diagnostic.message.includes('HTML context'))
		assert.strictEqual(diagnostic.span.source.text, source)
	}
}

test('G-1/G-2 appendix near-miss branches both retain their contributions', async () => {
	const source = '<a {#if active}title="a < b"{:else}title="x"{/if} href="{ a }{ b }">'
	for (const active of [true, false]) {
		await stop(source, { active, a: 'java', b: 'script:x' }, 'href', 'javascript:x')
		assert.ok((await render(source, { active, a: '/tags/', b: 'javascript:x' })).includes('/tags/javascript:x'))
	}
})

test('seven URL attributes, both quotes, safe schemes and all four slash pairs', async () => {
	for (const attribute of ['href', 'src', 'action', 'formaction', 'poster', 'cite', 'xlink:href']) for (const quote of ['"', "'"]) {
		const source = `<a ${attribute}=${quote}{ u }${quote}>`
		for (const u of ['javascript:x', 'ftp://base.example/x', '//', '\\\\', '/\\', '\\/']) await stop(source, { u }, attribute, u)
		for (const u of ['http:x', 'https://other.example/x', 'MAILTO:x', 'tel:1', '/tags/javascript:x', 'a+b.c-d', '1:x', './x', '\u00a0javascript:x', '\ufeffjavascript:x', '\x7fjavascript:x']) assert.strictEqual(await render(source, { u }), source.replace('{ u }', u))
	}
})

test('G-3 linear work through 16,000 parts and long scheme candidates', { timeout: 30000 }, async () => {
	for (const length of [0, 1, 8, 64, 500, 1000, 2000, 4000, 8000, 16000]) {
		const url = new UrlPrefix('href'), reads = countUrlReads(url)
		for (let index = 0; index < length; index++) { url.feed('a'); url.check(true) }
		assert.strictEqual(reads.mock.callCount(), length)
		url.feed(':x')
		if (length) assert.throws(() => url.check(true), { message: /G5001/ })
		else url.check(true)
		assert.ok(reads.mock.callCount() <= length + 2)
		const source = '<a href="{#each parts as p}{ p }{/each}">x</a>'
		assert.strictEqual(await render(source, { parts: Array(length).fill('a') }), '<a href="' + 'a'.repeat(length) + '">x</a>')
		if (length) await stop(source, { parts: [...Array(length).fill('a'), ':x'] })
	}
	const candidate = 'a'.repeat(100000)
	await stop('<a href="{ a }{ b }">', { a: candidate, b: ':' })
	const numeric = new UrlPrefix('src'), reads = countUrlReads(numeric)
	numeric.feed('&#' + '0'.repeat(100000) + '106;'); assert.throws(() => numeric.check(true), { message: /G5001/ })
	numeric.feed('avascript:'); assert.throws(() => numeric.check(true), { message: /G5001/ })
	assert.strictEqual(reads.mock.callCount(), 0)
})

test('G-4 raw references and raw quote breakout stays outside the boundary', async () => {
	for (const u of ['&#6s:', '&#106;avascript:alert(1)', '&#x5c/p', '&#x2f\\']) await stop('<a href="{@raw u}">x</a>', { u })
	assert.strictEqual(await render('<a href="{@raw u}">', { u: '" title="outside' }), '<a href="" title="outside">')
	assert.strictEqual(await render('{@raw open}href="{ u }">', { open: '<a ', u: 'javascript:x' }), '<a href="javascript:x">')
})

test('G-6 shared conversion for filters and outputs, with debug warnings and restoration', async () => {
	const values = [{ toString() { throw new Error('no') } }, { toString() { return {} }, valueOf() { return {} } }, Object.create(null)]
	const warning = mock.method(console, 'warn', () => {})
	try {
		for (const value of values) for (const filter of ['', '|join', '|number']) {
			assert.strictEqual(await render(`<p>{ value ${filter}}</p>`, { value }, { debug: true }), '<p>[object Object]</p>')
		}
		assert.strictEqual(warning.mock.callCount(), 9)
		assert.strictEqual(await render('{ value | join }', { value: [values[0], null] }), '[object Object], ')
		const compiled = await galley('{ x | explode }', { debug: true, filters: { explode() { throw new Error('filter error') } } })
		assert.throws(() => compiled.render({}), { message: /filter error/ })
		assert.strictEqual(await render('{ value | number }', { value: values[0] }), '[object Object]')
		assert.strictEqual(warning.mock.callCount(), 9)
	} finally { warning.mock.restore() }
})

test('G-7 five static reference prefixes', async () => {
	for (const [prefix, u] of [['java&#115;', 'cript:x'], ['&#106;', 'avascript:x'], ['java&Tab;', 'script:x'], ['&#x2f;', '/evil.example'], ['java&#58;', 'x']]) await refuse(`<a href="${prefix}{ u }">x</a>`, 'G3015')
})

test('G-9 literal NUL and numeric-zero replacement', async () => {
	for (const u of ['\0javascript:x', '\0//x']) assert.strictEqual(await render('<a href="{ u }">', { u }), `<a href="${u}">`)
	for (const prefix of ['&#0;', '&#x0;', '&#55296;', '&#x110000;', '&#999999999999999999999;', '&#128;', '&#13;', '&#9;']) await refuse(`<a href="${prefix}{ u }">`, 'G3015')
})

test('G-10 complete snippet results have a caller checkpoint, including nested calls', async () => {
	for (const [tail, u] of [['script:x', 'java'], ['/', '/']]) {
		for (const nested of [false, true]) {
			const source = `{#snippet s(v)}{ v }${tail}{/snippet}${nested ? '{#snippet outer(v)}{@render s(v)}{/snippet}' : ''}<a href="{@render ${nested ? 'outer' : 's'}(u)}">`
			await stop(source, { u })
		}
	}
	// A duplicated sink feed turns the single slash into a forbidden pair.
	assert.strictEqual(await render('{#snippet s(v)}{ v }{/snippet}<a href="{@render s(u)}">', { u: '/' }), '<a href="/">')
	await refuse('{#snippet attrs(v)}href="{ v }"{/snippet}<a {@render attrs(u)}>', 'G3009')
})

test('G-11 quoted-context snippet and exact double-escaped script fixture', async () => {
	assert.strictEqual(await render('{#snippet s(v)}a <b { v }{/snippet}<p title="{@render s(u)}">', { u: 'x' }), '<p title="a <b x">')
	const script = '<script><!--<script>\n// </script>\n// <a { u }>\n</script>\n'
	await refuse(script, 'G3013')
	assert.strictEqual(await render('<p title="<a href=\'{ u }\'>">', { u: 'javascript:x' }), '<p title="<a href=\'javascript:x\'>">')
	await refuse('</a title=">" { e }>', 'G3014')
})

test('recursion, specialization, lexical bindings and JS retain their names and isolated buffers', async () => {
	const source = '{#snippet s(v)}{#if v}{ v }{@render s(false)}{/if}{/snippet}<p>{@render s(u)}</p><a href="{@render s(u)}">'
	assert.strictEqual(await render(source, { u: '/ok' }), '<p>/ok</p><a href="/ok">')
	await stop(source, { u: 'javascript:x' })
	const js = '{#snippet s(v)}{ v }{/snippet}<a href="{@js}return s("/ok"){@js}">'
	assert.strictEqual(await render(js, {}, { allowCode: true }), '<a href="/ok">')
	const isolation = '{#snippet s(v)}{ v }script:x{/snippet}<a href="{@js}return s("java"){@js}">'
	await assert.rejects(render(isolation, {}, { allowCode: true }), { message: /^G5001: href="javascript:x"/ })
	const both = '{#snippet s(v)}{ v }{/snippet}<p>{@render s(u)}</p>{@js}return s("x"){@js}'
	assert.strictEqual(await render(both, { u: 'v' }, { allowCode: true }), '<p>v</p>x')
	await assert.rejects(render('<a href="{@js}return "javascript:x"{@js}">', {}, { allowCode: true }), { message: /G5001/ })
})

test('real metadata boundaries: inert contexts, quoted angles, branches, snippets, partials and markers', async () => {
	for (const tag of ['meta content', 'link href']) {
		const [name, attribute] = tag.split(' ')
		const source = `<${name} title="a < b > c" ${attribute}="{#if yes}{ a }{:else}{ b }{/if}">`
		assert.strictEqual(await render(source, { yes: true }), '')
		assert.ok((await render(source, { yes: false, b: 'x' })).includes('="x"'))
		assert.strictEqual(await render(source, {}), '')
		assert.ok((await render(source, {}, { stripEmptyMeta: false })).includes(`${attribute}=""`))
		const snippet = `{#snippet s(v)}{ v }{/snippet}<${name} ${attribute}="{@render s(a)}">`
		assert.strictEqual(await render(snippet), '')
		assert.strictEqual(await render(snippet, { a: 'x' }), `<${name} ${attribute}="x">`)
		assert.strictEqual(await render(`<${name} ${attribute}="{@partial value.sort}">`, {}, { includes: { import: async () => '{ a }' } }), '')
	}
	for (const owner of ['title', 'textarea', 'script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']) {
		const source = `<${owner}><meta content="{ a }"></${owner}>`
		if (owner === 'script' || owner === 'style') {
			await assert.rejects(galley(source), { message: /G3018/ })
			assert.strictEqual(await render(source.replace('{ a }', '{@raw a}')), source.replace('{ a }', ''))
		} else assert.strictEqual(await render(source), source.replace('{ a }', ''))
	}
	assert.strictEqual(await render('<div title="<meta content=\'{ a }\'>">'), '<div title="<meta content=\'\'>">')
	assert.strictEqual(await render('<meta content="{#if yes}{ a }{/if}">'), '<meta content="">')
	assert.strictEqual(await render('A\n \t<META content="{ a }">\r\nB'), 'A\nB')
	assert.strictEqual(await render('{#snippet m()}<meta content="{ a }">{/snippet}{@render m()}'), '')
	const marks = '\ue000galley-meta\ue001\ue002galley-meta\ue003'
	assert.strictEqual(await render('<p>{@raw a}</p><meta content="{ b }">', { a: marks }), `<p>${marks}</p>`)
})

test('compiler boundary diagnostics and independent existing helper branches', async () => {
	assert.strictEqual((await lint('{:else}'))[0]?.code, 'G2002')
	assert.strictEqual((await lint('{@unknown x}'))[0]?.code, 'G2100')
	assert.strictEqual((await lint('{#unknown x}'))[0]?.code, 'G2200')
	assert.ok((await lint('{#snippet s()}A{/snippet}{#snippet s()}B{/snippet}')).map(item => item.code).includes('G3003'))
	await assert.rejects(lint({ indexOf() { throw new Error('host failure') } } as any), { message: /host failure/ })
	const unresolved = parse({ id: 'unresolved', text: '{@render missing()}' })
	assert.throws(() => readContexts(unresolved), { message: /Unresolved checked snippet/ })
	assert.strictEqual(await render('<a {#if p}{@const n = 1}{#snippet unused()}x{/snippet}hidden{/if} >', { p: true }), '<a hidden >')
	assert.strictEqual(await render('{ v | upper }', { v: 'x' }), 'X')
	assert.strictEqual(util.round(1.234, 2), 1.23); assert.strictEqual(util.round('x' as any), 'x')
	assert.strictEqual(util.first([1]), 1); assert.strictEqual(util.first(1 as any), undefined)
	assert.strictEqual(util.last([1]), 1); assert.strictEqual(util.last(1 as any), undefined)
	assert.strictEqual(util.length(null as any), 0)
	await refuse('<p>a < b { u }</p>', 'G3014')
	await refuse('</ <a>', 'G3014')
	assert.strictEqual(await render('x<!---x-->y'), 'x<!---x-->y')
	assert.strictEqual((await lint('{@const x = a | upper( )}'))[0]?.code, 'G2108')
	assert.notStrictEqual(await galley('{#if yes}{@partial p.sort}{/if}', { includes: { import: async () => 'x' } }), undefined)
	assert.throws(() => generate(parse({ id: 'partial', text: '{@partial p.sort}' }), {}, false), { message: /G4002/ })
	const ast = parse({ id: 'direct', text: 'text' })
	assert.ok(generate(ast, {}, false).body.includes('text'))
})


test('DOCTYPE abrupt greater-than follows the browser; partial declarations retain lexical scope', async () => {
	await stop('<!DOCTYPE html PUBLIC "a > <a href="{ u }">', { u: 'javascript:x' })
	const includes = { import: async () => '{#snippet s(v)}<b>{ v }</b>{/snippet}' }
	assert.strictEqual(await render('{@partial s.sort}{@render s(u)}', { u: 'x' }, { includes }), '<b>x</b>')
	assert.strictEqual(await render('{@render s(u)}{@partial s.sort}', { u: 'x' }, { includes }), '<b>x</b>')
	await assert.rejects(galley('{#snippet s()}A{/snippet}{@partial s.sort}', { includes }), { message: /G3003/ })
})


test('metadata duplicate and boolean targets follow the first actual attribute', async () => {
	for (const source of ['<meta content="static" content="{ a }">', '<meta content=x content="{ a }">', '<meta content content="{ a }">']) assert.strictEqual(await render(source), source.replace('{ a }', ''))
	assert.strictEqual(await render('<meta content="{ a }" content="static">'), '')
	assert.strictEqual(await render('<meta {#if p}content="static"{/if} content="{ a }">', { p: true }), '<meta content="static" content="">')
	assert.strictEqual(await render('<meta {#if p}content="static"{/if} content="{ a }">', { p: false }), '')
})


test('complete attributes immediately after literal tag names remain compatible', async () => {
	for (const p of [true, false]) {
		assert.strictEqual(await render('<script{#if p} async{/if}>x</script>', { p }), p ? '<script async>x</script>' : '<script>x</script>')
		assert.strictEqual(await render('<a{#if p} title="x"{/if}>', { p }), p ? '<a title="x">' : '<a>')
	}
	await refuse('{#snippet attrs()} title="x"{/snippet}<a{@render attrs()}>', 'G3009')
	await refuse('<a{#if p}b{/if}>', 'G3014')
})


test('JS-discarded snippet output cannot mutate its caller URL sink', async () => {
	const source = '{#snippet s(v)}{ v }{/snippet}<a href="java{@js}s("script:x");return ""{@js}{ u }">'
	assert.strictEqual(await render(source, { u: 'x' }, { allowCode: true }), '<a href="javax">')
})


test('supplied template scan: every recorded complete shape still compiles', async () => {
	const sources = JSON.parse(await readFile(new URL('./template-scan.json', import.meta.url), 'utf8')) as string[]
	assert.strictEqual(sources.length, 52)
	for (const source of sources) assert.notStrictEqual(await galley(source), undefined)
})


test('JS name aliases retain a cached text specialization at template end', async () => {
	const source = '{@js}return s("x"){@js}{#snippet s(v)}{ v }{/snippet}{@render s(u)}'
	assert.strictEqual(await render(source, { u: 'V' }, { allowCode: true }), 'xV')
})


test('comment stripping uses original source lines across output and block boundaries', async () => {
	for (const source of ['{ u }<!-- inline -->', '<!-- inline -->{ u }', '{#if yes}<!-- inline -->{/if}']) {
		assert.strictEqual(await render(source, { u: 'X', yes: true }), source.startsWith('{#if') ? '<!-- inline -->' : source.replace('{ u }', 'X'))
	}
	assert.strictEqual(await render('{#if yes}\n<!-- standalone -->\n{/if}after', { yes: true }), 'after')
	assert.strictEqual(await render('{ u }\n<!-- standalone -->\nafter', { u: 'X' }), 'X\nafter')
})
