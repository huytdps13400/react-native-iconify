const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const { runTypes } = require('../scripts/icon-types');

const packageRoot = path.join(__dirname, '..');

/** Names an editor suggests for the string that contains `|`. */
function suggestions(cwd, code) {
  const file = path.join(cwd, 'App.tsx');
  fs.writeFileSync(file, code.replace('|', ''));
  const files = [file, path.join(cwd, 'iconify-icons.d.ts')];
  const service = ts.createLanguageService({
    getScriptFileNames: () => files,
    getScriptVersion: () => '1',
    getScriptSnapshot: (name) =>
      fs.existsSync(name) ? ts.ScriptSnapshot.fromString(fs.readFileSync(name, 'utf8')) : undefined,
    getCurrentDirectory: () => cwd,
    getCompilationSettings: () => ({
      jsx: ts.JsxEmit.ReactNative,
      strict: true,
      skipLibCheck: true,
      types: [],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      baseUrl: cwd,
      // The sources, so that the test does not need a build
      paths: { '@huymobile/react-native-iconify': [path.join(packageRoot, 'src/index.tsx')] },
    }),
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  });
  const completions = service.getCompletionsAtPosition(file, code.indexOf('|'), {});
  return completions?.entries.map((entry) => entry.name) ?? [];
}

test('writes types that make an editor suggest icon names', async (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'iconify-types-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const names = { mdi: ['home', 'account'], 'fa6-solid': ['house'] };

  await runTypes({
    cwd,
    log: () => {},
    scan: () => ({ icons: ['mdi:home', 'fa6-solid:house', 'mdi:nope'] }),
    fetchNames: async (prefix) => names[prefix],
  });

  assert.deepEqual(
    suggestions(
      cwd,
      `import { IconifyIcon } from '@huymobile/react-native-iconify';
export const icon = <IconifyIcon name="|" />;`
    ).sort(),
    ['fa6-solid:house', 'mdi:account', 'mdi:home']
  );
});

test('asks for collections when there is nothing to go by', async () => {
  await assert.rejects(runTypes({ scan: () => ({ icons: [] }) }), /types mdi lucide/);
  await assert.rejects(runTypes({ prefixes: ['../x'] }), /not a collection prefix/);
});
