import type { TemplateAst } from './ast.ts';
import type { Token } from './lexer.ts';
import type { SourceFile } from './types.ts';
export declare const parseTokens: (source: SourceFile, input: readonly Token[]) => TemplateAst;
export declare const parse: (source: SourceFile) => TemplateAst;
//# sourceMappingURL=parser.d.ts.map