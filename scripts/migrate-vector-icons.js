/**
 * Moves an app from @expo/vector-icons to IconifyIcon.
 *
 * Only elements that will look the same are changed. Everything else is left
 * as it is and listed with the reason, so an app can be migrated in steps.
 * Edits are made by source position, which keeps the formatting of the file.
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

// How each vector-icons 15 name is called in Iconify. A set has a prefix, an
// optional suffix, and exceptions; null means Iconify has no such drawing.
const SETS = require('./vector-icons-names.json');

const SOURCE = '@expo/vector-icons';
const TARGET = '@huymobile/react-native-iconify';
const COMPONENT = 'IconifyIcon';
const EXTENSIONS = /\.(jsx?|tsx?|mjs|cjs)$/;
const SKIPPED_DIRS = new Set(['node_modules', 'ios', 'android', 'dist', 'build']);

/** vector-icons draws at 12 when no size is given, IconifyIcon at 24. */
const DEFAULT_SIZE = 12;
const FONT_AWESOME_STYLES = ['brand', 'light', 'regular', 'solid'];
const KEPT_PROPS =
  /^(name|size|color|style|testID|key|nativeID|id|role|accessible|onLayout|pointerEvents|importantForAccessibility|accessibility[A-Z]\w*|aria-[a-z]+)$/;
const TEXT_STYLES =
  /^(color|fontSize|lineHeight|letterSpacing|includeFontPadding|text[A-Z]\w*)$/;

/**
 * The Iconify name of a vector-icons icon.
 *
 * @returns {string|null} null when there is no matching drawing
 */
function toIconifyName(setName, name, style = 'regular') {
  let set = SETS[setName];

  if (set.styles) {
    // The same choice vector-icons makes: the requested style if the icon has
    // it, otherwise the first of brands, regular and solid that does.
    const wanted = style === 'brand' ? 'brands' : style;
    const has = (key) => set.styles[key]?.names.includes(name);
    const found = has(wanted) ? wanted : Object.keys(set.styles).find(has);
    if (!found) {
      return null;
    }
    set = set.styles[found];
  }

  if (Object.hasOwn(set.exceptions, name)) {
    return set.exceptions[name];
  }
  return `${set.prefix}${name}${set.suffix ?? ''}`;
}

/** Visit every node with its ancestors, nearest last. */
function walk(node, visit, ancestors = []) {
  visit(node, ancestors);
  const next = [...ancestors, node];
  for (const key of Object.keys(node)) {
    if (/Comments$|^(loc|extra|errors|tokens|comments)$/.test(key)) {
      continue;
    }
    for (const child of [].concat(node[key])) {
      if (child && typeof child.type === 'string') {
        walk(child, visit, next);
      }
    }
  }
}

/** String literals an expression can result in, or null if it is not that simple. */
function literalsOf(node) {
  if (!node) {
    return null;
  }
  if (node.type === 'StringLiteral') {
    return [node];
  }
  if (node.type === 'JSXExpressionContainer') {
    return literalsOf(node.expression);
  }
  if (node.type === 'ConditionalExpression') {
    const left = literalsOf(node.consequent);
    const right = literalsOf(node.alternate);
    return left && right && [...left, ...right];
  }
  return null;
}

/** true or false for `solid`, `solid={true}` and `solid={false}`, otherwise null. */
function booleanOf(attribute) {
  if (!attribute.value) {
    return true;
  }
  const { expression } = attribute.value;
  return expression?.type === 'BooleanLiteral' ? expression.value : null;
}

const keyName = (property) =>
  property.computed ? null : (property.key?.name ?? property.key?.value);

/**
 * Text styles used by a style prop. `unknown` is set when part of the style is
 * defined somewhere this file does not show.
 */
function inspectStyle(node, styleSheets) {
  const result = { textStyles: [], unknown: false };

  const inspect = (value) => {
    if (value.type === 'ArrayExpression') {
      value.elements.filter(Boolean).forEach(inspect);
    } else if (value.type === 'ObjectExpression') {
      for (const property of value.properties) {
        const name = keyName(property);
        if (property.type === 'SpreadElement') {
          inspect(property.argument);
        } else if (!name) {
          result.unknown = true;
        } else if (TEXT_STYLES.test(name)) {
          result.textStyles.push(name);
        }
      }
    } else if (value.type === 'ConditionalExpression') {
      inspect(value.consequent);
      inspect(value.alternate);
    } else if (value.type === 'LogicalExpression') {
      if (value.operator !== '&&') {
        inspect(value.left);
      }
      inspect(value.right);
    } else if (
      value.type === 'MemberExpression' &&
      !value.computed &&
      styleSheets.get(value.object.name)?.has(value.property.name)
    ) {
      inspect(styleSheets.get(value.object.name).get(value.property.name));
    } else if (
      !/^(Null|Boolean)Literal$/.test(value.type) &&
      value.name !== 'undefined'
    ) {
      result.unknown = true;
    }
  };

  inspect(node);
  return result;
}

const isTextElement = (node) => {
  if (node.type !== 'JSXElement') {
    return false;
  }
  const { name } = node.openingElement;
  return (name.property?.name ?? name.name) === 'Text';
};

/** Why an icon cannot be converted, or how to convert it. */
function planElement(element, ancestors, setName, styleSheets) {
  const { openingElement: opening } = element;
  const attributes = new Map();

  for (const attribute of opening.attributes) {
    if (attribute.type === 'JSXSpreadAttribute') {
      return { reason: 'has spread props' };
    }
    attributes.set(attribute.name.name, attribute);
  }

  const isFontAwesome = Boolean(SETS[setName].styles);
  const styleProps = [];
  for (const [name, attribute] of attributes) {
    if (isFontAwesome && FONT_AWESOME_STYLES.includes(name)) {
      styleProps.push(attribute);
    } else if (typeof name !== 'string' || !KEPT_PROPS.test(name)) {
      return { reason: `IconifyIcon has no \`${name}\` prop` };
    }
  }

  if (element.children.some((child) => child.type !== 'JSXText' || child.value.trim())) {
    return { reason: 'has children' };
  }
  if (ancestors.some(isTextElement)) {
    return { reason: 'is inside a <Text>, where an SVG is laid out differently' };
  }

  let fontStyle = 'regular';
  for (const attribute of styleProps) {
    const enabled = booleanOf(attribute);
    if (enabled === null) {
      return { reason: `\`${attribute.name.name}\` is decided at runtime` };
    }
    if (enabled) {
      fontStyle = attribute.name.name;
    }
  }

  const literals = literalsOf(attributes.get('name')?.value);
  if (!literals) {
    return { reason: 'the icon name is decided at runtime' };
  }
  const names = [];
  for (const literal of literals) {
    const icon = toIconifyName(setName, literal.value, fontStyle);
    if (!icon) {
      return { reason: `Iconify has no match for "${literal.value}"` };
    }
    names.push({ literal, icon });
  }

  const notes = [];
  const style = attributes.get('style')?.value?.expression;
  if (style) {
    const { textStyles, unknown } = inspectStyle(style, styleSheets);
    if (textStyles.length > 0) {
      return { reason: `the style sets ${textStyles.join(', ')}, use \`size\` and \`color\` props` };
    }
    if (unknown) {
      notes.push('check that its style sets no color or fontSize');
    }
  }

  return { names, styleProps, notes, addSize: !attributes.has('size') };
}

/**
 * Find the vector-icons usages of one file.
 *
 * @returns {null|object} null when the file does not import vector-icons
 */
function analyzeFile(code, filename, parser) {
  const ast = parser.parse(code, {
    sourceType: 'unambiguous',
    allowReturnOutsideFunction: true,
    plugins: /\.tsx?$/.test(filename)
      ? ['typescript', 'decorators-legacy', ...(filename.endsWith('x') ? ['jsx'] : [])]
      : ['flow', 'jsx', 'decorators-legacy'],
  });

  const imports = [];
  const icons = new Map(); // local name -> { setName, specifier }
  const skipped = [];
  const lineOf = (node) => node.loc.start.line;
  let target = null;

  for (const node of ast.program.body) {
    if (node.type !== 'ImportDeclaration') {
      continue;
    }
    const from = node.source.value;
    if (from === TARGET) {
      const own = node.specifiers.find((s) => s.imported?.name === COMPONENT);
      target = own ? own.local.name : target;
    }
    if (from !== SOURCE && !from.startsWith(`${SOURCE}/`)) {
      continue;
    }
    imports.push(node);
    for (const specifier of node.specifiers) {
      const setName =
        specifier.type === 'ImportDefaultSpecifier'
          ? from.slice(SOURCE.length + 1).replace(/^build\//, '')
          : from === SOURCE && specifier.imported?.name;
      if (setName && Object.hasOwn(SETS, setName)) {
        icons.set(specifier.local.name, { setName, specifier });
      } else {
        skipped.push({
          line: lineOf(specifier),
          name: specifier.local.name,
          reason: 'this import is not an icon set Iconify has',
        });
      }
    }
  }

  if (imports.length === 0) {
    return null;
  }

  const styleSheets = new Map();
  const declared = new Set();
  walk(ast.program, (node, ancestors) => {
    if (node.type === 'VariableDeclarator' && node.init?.type === 'CallExpression') {
      const { callee, arguments: args } = node.init;
      if (callee.object?.name === 'StyleSheet' && args[0]?.type === 'ObjectExpression') {
        styleSheets.set(
          node.id.name,
          new Map(args[0].properties.map((p) => [keyName(p), p.value]).filter(([k, v]) => k && v))
        );
      }
    }
    const parent = ancestors[ancestors.length - 1];
    if (node.type === 'Identifier' && isDeclaration(node, parent, ancestors)) {
      declared.add(node.name);
    }
  });

  const plans = [];
  const kept = new Set();
  walk(ast.program, (node, ancestors) => {
    const parent = ancestors[ancestors.length - 1];
    if (node.type !== 'Identifier' && node.type !== 'JSXIdentifier') {
      return;
    }
    const icon = icons.get(node.name);
    if (!icon || /^Import\w*Specifier$/.test(parent.type) || ancestors.some(({ type }) => type === 'JSXClosingElement')) {
      return;
    }
    if (isPropertyName(node, parent)) {
      return;
    }

    const element = ancestors[ancestors.length - 2];
    const isElement = parent.type === 'JSXOpeningElement' && parent.name === node;
    let plan;
    if (declared.has(node.name)) {
      plan = { reason: `\`${node.name}\` is also declared in this file` };
    } else if (!target && declared.has(COMPONENT)) {
      plan = { reason: `this file already has its own ${COMPONENT}` };
    } else if (isElement) {
      plan = planElement(element, ancestors.slice(0, -2), icon.setName, styleSheets);
    } else {
      plan = { reason: 'is used as a value or a type' };
    }

    if (plan.reason) {
      kept.add(node.name);
      skipped.push({ line: lineOf(node), name: node.name, reason: plan.reason });
    } else {
      plans.push({ ...plan, element, name: node.name, line: lineOf(node) });
    }
  });

  return { code, imports, icons, plans, skipped, kept, target };
}

function isPropertyName(node, parent) {
  return (
    (/^(Optional)?MemberExpression$/.test(parent.type) &&
      parent.property === node &&
      !parent.computed) ||
    (parent.type === 'JSXMemberExpression' && parent.property === node) ||
    parent.type === 'JSXAttribute' ||
    (/^(ObjectProperty|ObjectMethod|ClassProperty|ClassMethod|TSPropertySignature)$/.test(
      parent.type
    ) &&
      parent.key === node &&
      !parent.computed &&
      !parent.shorthand)
  );
}

/** Whether an identifier introduces a name: a variable, parameter, function or type. */
function isDeclaration(node, parent, ancestors) {
  if (/(Function|Class|TypeAlias|Interface|Enum)\w*(Declaration|Expression)?$/.test(parent.type)) {
    return parent.id === node || Boolean(parent.params?.includes(node));
  }
  if (parent.type === 'ImportSpecifier' || parent.type === 'ImportDefaultSpecifier') {
    const declaration = ancestors[ancestors.length - 2];
    const from = declaration.source.value;
    return parent.local === node && from !== TARGET && !from.startsWith(SOURCE);
  }
  // Follow a destructuring pattern up to what it belongs to
  let child = node;
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const current = ancestors[i];
    if (current.type === 'VariableDeclarator') {
      return current.id === child;
    }
    if (current.params?.includes(child)) {
      return true;
    }
    const inPattern =
      /^(ObjectPattern|ArrayPattern|RestElement)$/.test(current.type) ||
      (current.type === 'ObjectProperty' && current.value === child) ||
      (current.type === 'AssignmentPattern' && current.left === child);
    if (!inPattern) {
      return false;
    }
    child = current;
  }
  return false;
}

/** Apply the plans whose icons exist. Returns the new code and what was left. */
function applyPlans(file, missing) {
  const { code, imports, icons, target } = file;
  const edits = [];
  const converted = [];
  const skipped = [...file.skipped];
  const kept = new Set(file.kept);
  const component = target ?? COMPONENT;

  for (const plan of file.plans) {
    const absent = plan.names.find(({ icon }) => missing.has(icon));
    if (absent) {
      kept.add(plan.name);
      skipped.push({
        line: plan.line,
        name: plan.name,
        reason: `Iconify has no "${absent.icon}"`,
      });
      continue;
    }

    const { openingElement: opening, closingElement: closing } = plan.element;
    edits.push([
      opening.name.start,
      opening.name.end,
      plan.addSize ? `${component} size={${DEFAULT_SIZE}}` : component,
    ]);
    if (closing) {
      edits.push([closing.name.start, closing.name.end, component]);
    }
    for (const { literal, icon } of plan.names) {
      edits.push([literal.start + 1, literal.end - 1, icon]);
    }
    for (const attribute of plan.styleProps) {
      const before = code.slice(0, attribute.start);
      edits.push([before.trimEnd().length, attribute.end, '']);
    }
    converted.push(plan);
  }

  if (converted.length > 0) {
    const quote = code[imports[0].source.start];
    const ownImport = `import { ${COMPONENT} } from ${quote}${TARGET}${quote}`;
    let needsImport = !target;

    for (const declaration of imports) {
      const remaining = declaration.specifiers.filter(
        ({ local }) =>
          !icons.has(local.name) ||
          kept.has(local.name) ||
          !converted.some((plan) => plan.name === local.name)
      );
      if (remaining.length === declaration.specifiers.length) {
        continue;
      }
      const semicolon = code[declaration.end - 1] === ';' ? ';' : '';
      const lines = [];
      if (needsImport) {
        lines.push(ownImport + semicolon);
        needsImport = false;
      }
      if (remaining.length > 0) {
        const named = remaining.map(({ start, end }) => code.slice(start, end)).join(', ');
        lines.push(
          `import { ${named} } from ${code.slice(declaration.source.start, declaration.source.end)}${semicolon}`
        );
      }
      let { end } = declaration;
      if (lines.length === 0) {
        end += /^\r?\n/.exec(code.slice(end))?.[0].length ?? 0;
      }
      edits.push([declaration.start, end, lines.join('\n')]);
    }

    if (needsImport) {
      edits.push([imports[0].start, imports[0].start, `${ownImport}\n`]);
    }
  }

  let output = code;
  for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0])) {
    output = output.slice(0, start) + text + output.slice(end);
  }
  skipped.sort((a, b) => a.line - b.line);
  return { output, converted, skipped };
}

/** Ask Iconify which of these icons it does not have. */
async function findMissingIcons(names) {
  const byPrefix = new Map();
  for (const name of names) {
    const [prefix, icon] = name.split(':');
    byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), icon]);
  }

  const missing = new Set();
  for (const [prefix, icons] of byPrefix) {
    for (let i = 0; i < icons.length; i += 50) {
      const url = `https://api.iconify.design/${prefix}.json?icons=${icons.slice(i, i + 50).join(',')}`;
      const response = await getJson(url);
      (response.not_found ?? []).forEach((icon) => missing.add(`${prefix}:${icon}`));
    }
  }
  return missing;
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    const fail = (error) =>
      reject(new Error(`Could not check the icon names with Iconify, no file was changed: ${error.message}`));
    https
      .get(url, { timeout: 15000 }, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('error', fail);
        res.on('end', () => {
          try {
            if (res.statusCode !== 200) {
              throw new Error(`HTTP ${res.statusCode}`);
            }
            resolve(JSON.parse(data));
          } catch (error) {
            fail(error);
          }
        });
      })
      .on('timeout', function onTimeout() {
        this.destroy(new Error('timed out'));
      })
      .on('error', fail);
  });
}

function listFiles(target) {
  if (!fs.statSync(target).isDirectory()) {
    return [target];
  }
  return fs.readdirSync(target, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      return SKIPPED_DIRS.has(entry.name) || entry.name.startsWith('.') ? [] : listFiles(full);
    }
    return entry.isFile() && EXTENSIONS.test(entry.name) ? [full] : [];
  });
}

/** Every React Native app has @babel/parser, though not always at the top level. */
function loadParser(cwd) {
  const from = [cwd];
  for (const owner of ['react-native', 'expo', '@babel/core', 'metro']) {
    try {
      from.push(path.dirname(require.resolve(`${owner}/package.json`, { paths: from })));
    } catch {
      // Not installed
    }
  }
  try {
    return require(require.resolve('@babel/parser', { paths: from }));
  } catch {
    throw new Error('@babel/parser was not found. Run this in your app after installing its packages.');
  }
}

async function runMigrate({
  paths = [],
  write = false,
  cwd = process.cwd(),
  log = console.log,
  findMissing = findMissingIcons,
}) {
  const parser = loadParser(cwd);
  const files = [];
  const roots = paths.length > 0 ? paths : ['.'];

  for (const file of new Set(roots.flatMap((p) => listFiles(path.resolve(cwd, p))))) {
    const code = fs.readFileSync(file, 'utf8');
    if (!code.includes(SOURCE)) {
      continue;
    }
    const name = path.relative(cwd, file);
    try {
      const analysis = analyzeFile(code, file, parser);
      if (analysis) {
        files.push({ file, name, analysis });
      }
    } catch (error) {
      log(`${name}: could not be read (${error.message})`);
    }
  }

  const icons = new Set(
    files.flatMap(({ analysis }) =>
      analysis.plans.flatMap((plan) => plan.names.map(({ icon }) => icon))
    )
  );
  const missing = icons.size > 0 ? await findMissing([...icons]) : new Set();

  const total = { converted: 0, skipped: 0 };
  for (const { file, name, analysis } of files) {
    const { output, converted, skipped } = applyPlans(analysis, missing);
    total.converted += converted.length;
    total.skipped += skipped.length;

    log(`\n${name}`);
    for (const plan of converted) {
      const change = plan.names.map(({ literal, icon }) => `${literal.value} → ${icon}`);
      log(`  ✔ ${plan.line}: ${plan.name} ${change.join(', ')}`);
      plan.notes.forEach((note) => log(`      ${note}`));
    }
    for (const item of skipped) {
      log(`  – ${item.line}: ${item.name} left as is: ${item.reason}`);
    }
    if (write && converted.length > 0) {
      fs.writeFileSync(file, output);
    }
  }

  log(
    `\n${total.converted} ${write ? 'converted' : 'can be converted'}, ${total.skipped} left for you.`
  );
  if (!write && total.converted > 0) {
    log('Nothing was changed. Run it again with --write to apply this.');
  }
  return total;
}

module.exports = { runMigrate, analyzeFile, applyPlans, toIconifyName, findMissingIcons };
