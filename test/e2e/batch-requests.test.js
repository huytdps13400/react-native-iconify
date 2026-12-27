const assert = require('node:assert/strict');
const { afterEach, beforeEach, test } = require('node:test');

const { loadIcon, loadIcons } = require('../../lib/api/loader.js');

const originalFetch = globalThis.fetch;
let requests;

/** An API that has every icon except those called `missing`. */
beforeEach(() => {
  requests = [];
  globalThis.fetch = async (url) => {
    const { pathname, searchParams } = new URL(url);
    const prefix = pathname.slice(1, -'.json'.length);
    const names = searchParams.get('icons').split(',');
    requests.push({ prefix, names });
    if (prefix === 'unknown') {
      return new Response('Not found', { status: 404 });
    }
    const found = names.filter((name) => name !== 'missing');
    return Response.json({
      prefix,
      icons: Object.fromEntries(found.map((name) => [name, { body: `<${name}/>` }]))
    });
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('asks for the icons of a collection in one request', async () => {
  const icons = await Promise.all(['a:two', 'b:one', 'a:one', 'a:two'].map(loadIcon));

  assert.deepEqual(icons.map((icon) => icon.name), ['a:two', 'b:one', 'a:one', 'a:two']);
  assert.equal(icons[2].body, '<one/>');
  assert.deepEqual(requests, [
    { prefix: 'a', names: ['one', 'two'] },
    { prefix: 'b', names: ['one'] }
  ]);
});

test('waits for an icon that is already on its way', async () => {
  const respond = globalThis.fetch;
  let second;
  globalThis.fetch = async (url) => {
    // Asked for again after the request was sent, before it is answered
    second ??= loadIcon('a:one');
    await new Promise((resolve) => setTimeout(resolve, 30));
    return respond(url);
  };

  await loadIcon('a:one');
  assert.equal((await second).name, 'a:one');
  assert.equal(requests.length, 1);
});

test('a missing icon does not fail the others', async () => {
  const [found, missing] = await Promise.allSettled([loadIcon('a:one'), loadIcon('a:missing')]);

  assert.equal(found.value.body, '<one/>');
  assert.equal(missing.reason.code, 'NOT_FOUND');
  assert.equal(requests.length, 1);
});

test('can load an icon again after it failed', async () => {
  await assert.rejects(loadIcon('unknown:one'), { code: 'NOT_FOUND' });
  await assert.rejects(loadIcon('unknown:one'), { code: 'NOT_FOUND' });
  assert.equal(requests.length, 2);
});

test('splits a long list, and sends an odd name on its own', async () => {
  const names = Array.from({ length: 60 }, (_, i) => `a:some-long-icon-name-${i}`);
  await Promise.allSettled([...names, 'a:one,two'].map(loadIcon));

  assert.ok(requests.length > 2);
  for (const { names: batch } of requests) {
    assert.ok(batch.join(',').length <= 450);
  }
  assert.deepEqual(requests.flatMap((request) => request.names).length, 62);
});

test('loadIcons returns the icons in order', async () => {
  const icons = await loadIcons(['a:two', 'b:one', 'a:one']);
  assert.deepEqual(icons.map((icon) => icon.name), ['a:two', 'b:one', 'a:one']);
  assert.equal(requests.length, 2);
  await assert.rejects(loadIcons(['a:one', 'a:missing']), { code: 'NOT_FOUND' });
});
