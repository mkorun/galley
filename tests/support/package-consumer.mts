import galley, { lint, parse, type CompiledTemplate, type Diagnostic, type TemplateAst } from '@mkorun/galley'
import util from '@mkorun/galley/util'

const source = '<p>{ title | upper }</p>'
const template: CompiledTemplate<{ title: string }> = await galley<{ title: string }>(source)
const diagnostics: Diagnostic[] = await lint(source)
const ast: TemplateAst = parse({ id: 'consumer', text: source })
if (template.async || template.render({ title: 'A & B' }) !== '<p>A &amp; B</p>') {
	throw new Error('Unexpected output from the packed compiler')
}
if (diagnostics.length || !ast.children.length || util.slugify('Café') !== 'cafe') {
	throw new Error('Unexpected output from a packed export')
}
