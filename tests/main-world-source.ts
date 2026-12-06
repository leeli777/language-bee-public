import { readFileSync } from 'node:fs';
import ts from 'typescript';

const tracks = readFileSync('src/content/netflix-tracks.ts', 'utf8').replace(/^export /gm, '');
const compiled = ts.transpileModule(tracks, { compilerOptions: { target: ts.ScriptTarget.ES2022 } });
export const mainWorldSource = compiled.outputText + '\n' + readFileSync('src/content/main-world.js', 'utf8');
