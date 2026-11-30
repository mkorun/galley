import assert from 'node:assert/strict'
import { test } from 'node:test'
import { measureHadley, normalizeTemplatePath, runHadley } from '../differential/hadley.ts'

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, posix, win32 } from 'node:path'
import { tmpdir } from 'node:os'
import corpus from '../differential/HADLEY-TEMPLATES.json' with { type: 'json' }

test('hadley: the committed corpus contains only the two public themes, with identical code', async () => {
	assert.deepStrictEqual(corpus.collections.map(collection => collection.name), [
		'hadley/themes/hems/templates', 'hadley/themes/punch/templates',
	])
	assert.strictEqual(corpus.collections.reduce((total, collection) => total + Object.keys(collection.files).length, 0), 31)
	assert.deepStrictEqual(await runHadley([]), { entries: 18, files: 29, compilations: 18 })
	const first = corpus.collections[0]!
	const key = Object.keys(first.outputs)[0]! as keyof typeof first.outputs
	const expected = first.outputs[key]
	try {
		first.outputs[key] = 'wrong'
		await assert.rejects(measureHadley(), { message: /Generated code differs from/ })
	} finally { first.outputs[key] = expected }
})

test('hadley: external template paths use forward slashes', () => {
	const path = win32.join('example', 'templates', 'parts', 'body.sort')
	assert.strictEqual(normalizeTemplatePath(path, win32.sep), 'example/templates/parts/body.sort')
	const posixPath = String.raw`example/templates/parts/body\name.sort`
	assert.strictEqual(normalizeTemplatePath(posixPath, posix.sep), posixPath)
})

test('hadley: an external directory is compared with an explicit reference compiler without recording sources', async () => {
	const root = await mkdtemp(join(tmpdir(), 'galley-hadley-'))
	try {
		const reference = join(root, 'reference.ts')
		await writeFile(reference, `export { default } from ${JSON.stringify(new URL('../index.ts', import.meta.url).href)}`)
		await assert.rejects(runHadley([root]), { message: /Usage:/ })
		await assert.rejects(runHadley([root, reference, 'extra']), { message: /Usage:/ })
		const templates = join(root, 'example', 'templates')
		for (const directory of ['parts', 'markup', 'directory.sort']) await mkdir(join(templates, directory), { recursive: true })
		await assert.rejects(runHadley([root, reference]), { message: /No template collections/ })
		await writeFile(join(templates, 'unused.sort'), 'unused')
		await assert.rejects(runHadley([root, reference]), { message: /No entry templates/ })
		await writeFile(join(templates, 'page.chase'), '{@partial parts/body.sort}')
		await writeFile(join(templates, 'parts', 'body.sort'), '<p>{ title }</p>')
		await writeFile(join(templates, 'markup', 'heading.sort'), '{ title }')
		assert.deepStrictEqual(await runHadley([root, reference]), { entries: 2, files: 3, compilations: 2 })
		const changed = join(root, 'changed.ts')
		await writeFile(changed, 'export default async () => ({ source: "changed" })')
		await assert.rejects(runHadley([root, changed]), { message: /Generated code differs from/ })
		const missing = join(root, 'missing.ts')
		await writeFile(missing, 'export default async () => ({})')
		await assert.rejects(runHadley([root, missing]), { message: /Missing generated code:/ })
		const invalid = join(root, 'invalid.ts')
		await writeFile(invalid, 'export default null')
		await assert.rejects(runHadley([root, invalid]), { message: /Reference compiler must export a default function:/ })
		await writeFile(join(templates, 'page.chase'), '{@partial absent.sort}')
		await assert.rejects(runHadley([root, reference]), { message: /Unknown partial:/ })
	} finally { await rm(root, { recursive: true, force: true }) }
})
