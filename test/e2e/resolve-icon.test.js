const assert = require('node:assert/strict');
const { test } = require('node:test');

const { resolveIcon } = require('../../lib/api/resolve.js');

const collection = {
  prefix: 'test',
  width: 20,
  height: 10,
  icons: {
    left: { body: '<path/>' },
    offset: { body: '<path/>', left: 2, top: 4, width: 6, height: 8 }
  },
  aliases: {
    same: { parent: 'left' },
    right: { parent: 'left', hFlip: true },
    down: { parent: 'left', rotate: 3 },
    leftAgain: { parent: 'right', hFlip: true },
    turnedOffset: { parent: 'offset', rotate: 1, vFlip: true },
    loop: { parent: 'loop' },
    orphan: { parent: 'missing' }
  }
};

test('takes missing dimensions from the collection, then from Iconify', () => {
  assert.deepEqual(resolveIcon(collection, 'left'), {
    body: '<path/>',
    left: 0,
    top: 0,
    width: 20,
    height: 10
  });

  const globe = resolveIcon({ prefix: 'bi', icons: { globe: { body: '<path/>' } } }, 'globe');
  assert.equal(globe.width, 16);
  assert.equal(globe.height, 16);
});

test('draws a plain alias as its parent', () => {
  assert.deepEqual(resolveIcon(collection, 'same'), resolveIcon(collection, 'left'));
});

test('flips an alias', () => {
  assert.equal(
    resolveIcon(collection, 'right').body,
    '<g transform="translate(10 5) scale(-1 1) translate(-10 -5)"><path/></g>'
  );
});

test('swaps the view box of an alias turned by a quarter', () => {
  assert.deepEqual(resolveIcon(collection, 'down'), {
    body: '<g transform="translate(5 10) rotate(270) translate(-10 -5)"><path/></g>',
    left: 0,
    top: 0,
    width: 10,
    height: 20
  });
  assert.equal(
    resolveIcon(collection, 'turnedOffset').body,
    '<g transform="translate(4 3) rotate(90) scale(1 -1) translate(-5 -8)"><path/></g>'
  );
});

test('undoes a flip when an alias of an alias flips back', () => {
  assert.deepEqual(resolveIcon(collection, 'leftAgain'), resolveIcon(collection, 'left'));
});

test('returns null for an unknown icon, a broken alias and a loop', () => {
  for (const name of ['unknown', 'orphan', 'loop']) {
    assert.equal(resolveIcon(collection, name), null);
  }
});
