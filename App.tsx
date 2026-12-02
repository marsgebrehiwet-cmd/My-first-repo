import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Main } from './src/screens/Main';
import { Login, Structures } from './src/screens/Start';
import { StoreProvider, useStore } from './src/store';
import { C } from './src/ui';

function Root() {
  const { phase, current } = useStore();
  if (phase === 'loading') return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.red} size="large" /></View>;
  if (phase === 'signedOut') return <Login />;
  if (phase === 'pickStructure' || !current) return <Structures />;
  return <Main />;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StoreProvider>
        <StatusBar style="auto" />
        <Root />
      </StoreProvider>
    </SafeAreaProvider>
  );
}
