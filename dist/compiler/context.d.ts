import type { TemplateAst } from './ast.ts';
import type { SourceSpan } from './types.ts';
/** The only HTML reader: accept writing rules, without predicting browser repair. */
export declare const readContexts: (ast: TemplateAst, scripted?: ReadonlySet<SourceSpan>) => TemplateAst;
//# sourceMappingURL=context.d.ts.map