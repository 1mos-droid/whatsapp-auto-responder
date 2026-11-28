import React from 'react';
import { ScreenFrame } from '@/screen-frame';
import { ChatsScreen } from '@/screens/ChatsScreen';
import { useResponder } from '@/responder-context';

export default function Chats() {
  const { locked, run } = useResponder();
  return <ScreenFrame title="Chats">{(status, client) => <ChatsScreen status={status} client={client} locked={locked} run={run} />}</ScreenFrame>;
}
