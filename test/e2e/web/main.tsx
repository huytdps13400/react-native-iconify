import React, { useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Text, View } from 'react-native';
import { IconifyIcon } from '@huymobile/react-native-iconify';

function SuccessFixture() {
  const [generation, setGeneration] = useState(0);
  const [loadCount, setLoadCount] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');

  const handleLoad = useCallback(() => {
    setLoadCount(count => count + 1);
  }, []);

  const handleError = useCallback((error: Error) => {
    setErrorMessage(error.message);
  }, []);

  return (
    <View>
      <IconifyIcon
        key={generation}
        name="e2e:web"
        size={40}
        color="#123456"
        testID="remote-icon"
        onLoad={handleLoad}
        onError={handleError}
      />
      <Text testID="load-count">{loadCount}</Text>
      <Text testID="error-message">{errorMessage}</Text>
      <button
        data-testid="remount-icon"
        type="button"
        onClick={() => setGeneration(value => value + 1)}
      >
        Remount icon
      </button>
    </View>
  );
}

function ErrorFixture() {
  const [errorMessage, setErrorMessage] = useState('');

  const handleError = useCallback((error: Error) => {
    setErrorMessage(error.message);
  }, []);

  return (
    <View>
      <IconifyIcon
        name="e2e:missing"
        fallback={<Text testID="icon-fallback">Fallback</Text>}
        onError={handleError}
      />
      <Text testID="error-message">{errorMessage}</Text>
    </View>
  );
}

// The callbacks are new functions on every render, and onLoad causes one.
function SwitchFixture() {
  const [name, setName] = useState('e2e:on');
  const [loaded, setLoaded] = useState<string[]>([]);

  return (
    <View>
      <IconifyIcon
        name={name}
        testID="switched-icon"
        onLoad={() => setLoaded(names => [...names, name])}
        onError={() => {}}
      />
      <Text testID="loaded-names">{loaded.join(' ')}</Text>
      {['e2e:on', 'e2e:off', 'e2e:web'].map(next => (
        <button key={next} type="button" onClick={() => setName(next)}>
          {next}
        </button>
      ))}
    </View>
  );
}

const fixture = new URLSearchParams(window.location.search).get('fixture');
const root = createRoot(document.getElementById('root')!);
const fixtures: Record<string, React.ReactElement> = {
  error: <ErrorFixture />,
  success: <SuccessFixture />,
  switch: <SwitchFixture />
};
root.render(fixtures[fixture ?? 'success']);
