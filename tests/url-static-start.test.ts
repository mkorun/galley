import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { lint } from '../index.ts'
import { render } from './helpers.ts'

test('cached snippet text is checked against every URL-list caller, in either order', async () => {
	for (const attribute of ['srcset', 'imagesrcset']) {
		for (const firstTag of ['img', 'source']) {
			for (const nested of [false, true]) {
				const snippets = '{#snippet q()}?a=1&amp;b=2 1x{/snippet}' + (nested ? '{#snippet outer()}{@render q()}{/snippet}' : '')
				const call = nested ? '{@render outer()}' : '{@render q()}'
				const staticTag = `<${firstTag} ${attribute}="/s.png${call}">`
				const dynamicTag = `<img ${attribute}="{#if p}{ v }, {/if}/b.png${call}">`
				assert.deepStrictEqual(await lint(snippets + staticTag), [])
				for (const tags of [[staticTag, dynamicTag], [dynamicTag, staticTag]]) {
					const source = snippets + tags.join('')
					assert.deepStrictEqual((await lint(source)).map(d => d.code), ['G3015'])
					await assert.rejects(galley(source), { message: /G3015/ })
					await assert.rejects(galley(source), { message: /Move query text into an escaped value/ })
				}
			}
		}
	}
})

test('cached callers retain their own forbidden prefixes and script/style diagnostic help', async () => {
	const snippets = '{#snippet q()}tail{/snippet}'
	const staticTag = '<a href="javascript:{@render q()}">'
	const dynamicTag = '<a href="{ v }{@render q()}">'
	for (const tags of [[staticTag, dynamicTag], [dynamicTag, staticTag]]) {
		assert.deepStrictEqual(await lint(snippets + tags.join('')), [])
		assert.notStrictEqual(await galley(snippets + tags.join('')), undefined)
		const source = snippets + tags.join('') + '<a href="javascript:{ v }{@render q()}">'
		const [refusal] = await lint(source)
		assert.deepStrictEqual([refusal?.code, refusal?.message.includes('forbidden static prefix')], ['G3015', true])
		await assert.rejects(galley(source), { message: /forbidden static prefix/ })
	}
	for (const owner of ['script', 'style']) {
		const source = `{#snippet q()}{ v }{/snippet}<title>{@render q()}</title><title>{@render q()}</title><${owner}>{@render q()}</${owner}>`
		const diagnostic = (await lint(source))[0]!
		assert.strictEqual(diagnostic.code, 'G3018')
		assert.ok(diagnostic.help.includes(`Rendered by {@render q()} at <template>:1:${source.lastIndexOf('{@render') + 1}.`))
		await assert.rejects(galley(source), { diagnostic })
	}
})

test('static-text obligations propagate through cached recursive variants', async () => {
	const snippets = '{#snippet a()}{#if p}{@render b()}{/if}?a=1&amp;b=2 1x{/snippet}{#snippet b()}{@render c()}{/snippet}{#snippet c()}{@render a()}{/snippet}'
	for (const attribute of ['srcset', 'imagesrcset']) {
		const source = snippets + `<img ${attribute}="/s.png{@render a()}"><img ${attribute}="{ v }{@render b()}">`
		assert.deepStrictEqual((await lint(source)).map(d => d.code), ['G3015'])
		await assert.rejects(galley(source), { message: /G3015/ })
	}
})

test('G-34: forbidden static starts need an actual dynamic write', async () => {
	const includes = { import: async () => 'AA==' }
	for (const source of [
		'<script src="//cdn.example.org/lib.js{#if dev}?dev=1{/if}"></script>',
		'<img src="data:image/png;base64,{@partial img.b64}">',
		'<a href="javascript:void(0){#if a} {/if}">x</a>',
		'<a href="ftp://example.org/{#if p}x{/if}">x</a>',
		'<a href="ftp://example.org/{@const x = 1}">',
	]) assert.strictEqual(await render(source, {}, { includes }), source.replace('{#if dev}?dev=1{/if}', '').replace('{@partial img.b64}', 'AA==').replace('{#if a} {/if}', '').replace('{#if p}x{/if}', '').replace('{@const x = 1}', ''))
	await assert.rejects(galley('<a href="//x'), { message: /G3012/ })
	await assert.rejects(galley('<a href="//x{#if p}{ u }{/if}">'), { message: /G3015/ })
})

