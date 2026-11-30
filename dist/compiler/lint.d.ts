import type { TemplateAst } from './ast.ts';
import type { Diagnostic, FilterMap, SourceSpan } from './types.ts';
export declare const lintAst: (ast: TemplateAst, allowCode: boolean, filters: FilterMap, scripted: ReadonlySet<SourceSpan>) => readonly Diagnostic[];
//# sourceMappingURL=lint.d.ts.map