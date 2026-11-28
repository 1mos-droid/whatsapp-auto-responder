import React from 'react';
import { Text, View } from 'react-native';
import type { Status } from '../api';
import { Button, Card, Field, styles } from '../ui';

export function VoiceScreen({ status, draft, setDraft, locked, onSave }: {
  status: Status; draft: string; setDraft: (value: string) => void; locked: boolean; onSave: (prompt: string) => void;
}) {
  const changed = draft !== status.systemPrompt;
  return (
    <View>
      <Card title="How replies are written">
        <Text style={styles.text}>• Reads the other person’s last 3 texts and what you said in between.</Text>
        <Text style={styles.text}>• Copies how you text from your own recent messages ({status.runtime.styleSamples} learned so far).</Text>
        <Text style={styles.text}>• Waits a moment and shows “typing…”. If you reply yourself or they send more, it drops its draft.</Text>
        <Text style={styles.text}>• Only texts in chats you connect, and only while auto-reply is on.</Text>
      </Card>
      <Card title="About you" subtitle="Tell it anything your texts don't show: who you are, what you can agree to, and topics to avoid.">
        <Field label="Instructions" multiline maxLength={8000} value={draft} onChangeText={setDraft}
          placeholder="e.g. I'm Sam, a student. Keep it short and chill. Never agree to meet up or lend money; say I'll check later."
          hint={`${draft.length}/8000`} />
        <Button label={changed ? 'Save instructions' : 'Saved'} disabled={locked || !changed || !draft.trim()} onPress={() => onSave(draft.trim())} />
      </Card>
    </View>
  );
}
