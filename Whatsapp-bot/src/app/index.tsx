import React from 'react';
import { router } from 'expo-router';
import { ScreenFrame } from '@/screen-frame';
import { HomeScreen } from '@/screens/HomeScreen';
import { useResponder } from '@/responder-context';

export default function Home() {
  const { locked, run } = useResponder();
  return (
    <ScreenFrame title="Responder">
      {(status, client) => (
        <HomeScreen status={status} locked={locked} goTo={route => router.navigate(`/${route}`)}
          onToggle={value => void run(() => client.setActive(value), value ? 'Auto-reply is on' : 'Auto-reply paused')} />
      )}
    </ScreenFrame>
  );
}
