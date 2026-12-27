const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const parser = require('@babel/parser');

const {
  analyzeFile,
  applyPlans,
  runMigrate,
  toIconifyName,
} = require('../scripts/migrate-vector-icons');

function migrate(code, { filename = 'App.tsx', missing = [] } = {}) {
  const { output, skipped, converted } = applyPlans(
    analyzeFile(code, filename, parser),
    new Set(missing)
  );
  return {
    output,
    reasons: skipped.map((item) => item.reason),
    notes: converted.flatMap((plan) => plan.notes),
  };
}

const jsx = (element, set = 'Ionicons') =>
  `import { ${set} } from '@expo/vector-icons';\nconst a = ${element};\n`;

/** An element that must be left alone, with the reason given for it. */
function assertLeft(element, reason, set) {
  const code = jsx(element, set);
  const { output, reasons } = migrate(code);
  assert.equal(output, code);
  assert.equal(reasons.length, 1);
  assert.match(reasons[0], reason);
}

test('maps names by rule, by exception and by Font Awesome style', () => {
  assert.equal(toIconifyName('MaterialIcons', 'home'), 'ic:baseline-home');
  assert.equal(toIconifyName('AntDesign', 'heart'), 'ant-design:heart-filled');
  assert.equal(toIconifyName('AntDesign', 'calendar'), null);
  assert.equal(toIconifyName('FontAwesome5', 'heart'), 'fa-regular:heart');
  assert.equal(toIconifyName('FontAwesome5', 'heart', 'solid'), 'fa-solid:heart');
  // Not in the regular font, so vector-icons falls back to one that has it
  assert.equal(toIconifyName('FontAwesome5', 'github'), 'fa-brands:github');
  assert.equal(toIconifyName('FontAwesome6', 'house'), 'fa6-solid:house');
  assert.equal(toIconifyName('FontAwesome6', 'no-such-icon'), null);
});

test('converts elements and keeps the formatting around them', () => {
  const { output, reasons } = migrate(`import React from "react";
import { Ionicons, Feather as Line } from "@expo/vector-icons";

export const Tab = ({ focused }) => (
  <>
    <Ionicons
      name={focused ? "home" : "home-outline"} // selected
      size={24}
      color="#f00"
    />
    <Line name="star" accessibilityLabel="Star"></Line>
  </>
);
`);
  assert.deepEqual(reasons, []);
  assert.equal(
    output,
    `import React from "react";
import { IconifyIcon } from "@huymobile/react-native-iconify";

export const Tab = ({ focused }) => (
  <>
    <IconifyIcon
      name={focused ? "ion:home" : "ion:home-outline"} // selected
      size={24}
      color="#f00"
    />
    <IconifyIcon size={12} name="feather:star" accessibilityLabel="Star"></IconifyIcon>
  </>
);
`
  );
});

test('handles default imports from a set and joins several imports', () => {
  const { output } = migrate(
    `import Ionicons from '@expo/vector-icons/Ionicons'
import AntDesign from '@expo/vector-icons/AntDesign'
const a = [<Ionicons name="add" size={1} />, <AntDesign name="heart" size={1} />]
`,
    { filename: 'App.js' }
  );
  assert.equal(
    output,
    `import { IconifyIcon } from '@huymobile/react-native-iconify'
const a = [<IconifyIcon name="ion:add" size={1} />, <IconifyIcon name="ant-design:heart-filled" size={1} />]
`
  );
});

test('uses an IconifyIcon import that is already there', () => {
  const { output } = migrate(`import { IconifyIcon as Icon } from '@huymobile/react-native-iconify';
import { Ionicons } from '@expo/vector-icons';
const a = <Ionicons name="add" size={1} />;
`);
  assert.equal(
    output,
    `import { IconifyIcon as Icon } from '@huymobile/react-native-iconify';
const a = <Icon name="ion:add" size={1} />;
`
  );
});

test('removes Font Awesome style props', () => {
  const { output } = migrate(
    jsx('<FontAwesome5 name="heart" solid brand={false} size={1} />', 'FontAwesome5')
  );
  assert.match(output, /<IconifyIcon name="fa-solid:heart" size=\{1\} \/>/);
  assertLeft('<FontAwesome5 name="heart" solid={on} />', /decided at runtime/, 'FontAwesome5');
});

test('keeps the import while something still uses it', () => {
  const { output, reasons } = migrate(`import { Ionicons, Feather } from '@expo/vector-icons';
type Name = React.ComponentProps<typeof Ionicons>['name'];
const a = <Ionicons name="add" size={1} />;
const b = <Feather name="star" size={1} />;
`);
  assert.deepEqual(reasons, ['is used as a value or a type']);
  assert.equal(
    output,
    `import { IconifyIcon } from '@huymobile/react-native-iconify';
import { Ionicons } from '@expo/vector-icons';
type Name = React.ComponentProps<typeof Ionicons>['name'];
const a = <IconifyIcon name="ion:add" size={1} />;
const b = <IconifyIcon name="feather:star" size={1} />;
`
  );
});

test('leaves what would not look or work the same', () => {
  assertLeft('<Ionicons name={icon} size={1} />', /name is decided at runtime/);
  assertLeft('<Ionicons {...props} name="add" />', /spread/);
  assertLeft('<Ionicons name="add" onPress={go} />', /no `onPress` prop/);
  assertLeft('<Ionicons.Button name="add">Add</Ionicons.Button>', /value or a type/);
  assertLeft('<Text>Hi <Ionicons name="add" /></Text>', /inside a <Text>/);
  assertLeft('<Ionicons name="add" style={{ color: "red" }} />', /style sets color/);
  assertLeft('<AntDesign name="calendar" />', /no match for "calendar"/, 'AntDesign');
  assertLeft('<Zocial name="call" />', /not an icon set/, 'Zocial');
});

test('reads styles defined in the same file and notes the ones it cannot see', () => {
  const file = (style) => `${jsx(`<Ionicons name="add" style={${style}} />`)}
const styles = StyleSheet.create({ gap: { margin: 4 }, big: { fontSize: 40 } });
`;
  assert.deepEqual(migrate(file('styles.gap')).notes, []);
  assert.match(migrate(file('[styles.gap, on && styles.big]')).reasons[0], /fontSize/);
  assert.equal(migrate(file('theme.icon')).notes.length, 1);
});

test('does not touch a different component with the same name', () => {
  const shadowed = `import { Ionicons } from '@expo/vector-icons';
const Row = ({ Ionicons }) => <Ionicons name="add" />;
`;
  assert.equal(migrate(shadowed).output, shadowed);

  const taken = `${jsx('<Ionicons name="add" />')}function IconifyIcon() {}\n`;
  assert.equal(migrate(taken).output, taken);
});

test('leaves an icon Iconify does not have', () => {
  const code = jsx('<Ionicons name="nope" />');
  const { output, reasons } = migrate(code, { missing: ['ion:nope'] });
  assert.equal(output, code);
  assert.deepEqual(reasons, ['Iconify has no "ion:nope"']);
});

test('only writes when asked, and skips node_modules', async (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'iconify-migrate-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  // The app's own @babel/parser
  fs.mkdirSync(path.join(cwd, 'node_modules/@babel'), { recursive: true });
  fs.symlinkSync(
    path.dirname(require.resolve('@babel/parser/package.json')),
    path.join(cwd, 'node_modules/@babel/parser')
  );
  const app = path.join(cwd, 'App.js');
  const dependency = path.join(cwd, 'node_modules/dep.js');
  const code = jsx('<Ionicons name="add" />');
  fs.writeFileSync(app, code);
  fs.writeFileSync(dependency, code);

  const options = { cwd, log: () => {}, findMissing: async () => new Set() };
  assert.deepEqual(await runMigrate(options), { converted: 1, skipped: 0 });
  assert.equal(fs.readFileSync(app, 'utf8'), code);

  await runMigrate({ ...options, write: true });
  assert.match(fs.readFileSync(app, 'utf8'), /<IconifyIcon size=\{12\} name="ion:add" \/>/);
  assert.equal(fs.readFileSync(dependency, 'utf8'), code);
});
