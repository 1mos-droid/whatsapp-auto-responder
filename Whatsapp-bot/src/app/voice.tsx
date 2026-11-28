import React from 'react';
import { ScreenFrame } from '@/screen-frame';
import { VoiceScreen } from '@/screens/VoiceScreen';
import { useResponder } from '@/responder-context';

export default function Voice() {
  const { locked, run, draft, setDraft } = useResponder();
  return (
    <ScreenFrame title="Your voice">
      {(status, client) => (
        <VoiceScreen status={status} draft={draft ?? status.systemPrompt} setDraft={setDraft} locked={locked}
          onSave={prompt => void run(() => client.savePrompt(prompt), 'Instructions saved').then(ok => { if (ok) setDraft(null); })} />
      )}
    </ScreenFrame>
  );
}
