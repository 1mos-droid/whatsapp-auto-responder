import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { validateServerAddress, type Settings } from '../api';
import { Banner, Button, Card, Field, styles } from '../ui';

export function ConnectScreen({ initial, onConnect, onCancel }: { initial?: Settings | null; onConnect: (settings: Settings) => Promise<string | null>; onCancel?: () => void }) {
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? 'http://');
  const [apiKey, setApiKey] = useState(initial?.apiKey ?? '');
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const submit = async () => {
    const invalid = validateServerAddress(baseUrl) ?? (apiKey.trim() ? null : 'Enter the control API key from your server .env file.');
    if (invalid) return setError(invalid);
    setWorking(true); setError(null);
    const failure = await onConnect({ baseUrl: baseUrl.trim(), apiKey: apiKey.trim() });
    setWorking(false);
    if (failure) setError(failure);
  };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 18 }} keyboardShouldPersistTaps="handled">
        <Text style={[styles.cardTitle, { fontSize: 28, marginVertical: 18 }]} accessibilityRole="header">Connect to your responder</Text>
        <Card subtitle="Use the address of the computer running the server, as reachable from this phone (for example http://192.168.1.20:3000). Your key is stored in this device's secure keychain.">
          <Field label="Server address" value={baseUrl} onChangeText={setBaseUrl} keyboardType="url" autoCapitalize="none" autoCorrect={false} />
          <Field label="Control API key" value={apiKey} onChangeText={setApiKey} secureTextEntry autoCapitalize="none" autoCorrect={false} />
          {error ? <Banner message={error} /> : null}
          <View style={{ gap: 10 }}>
            <Button label="Connect" onPress={submit} loading={working} />
            {onCancel ? <Button label="Cancel" variant="secondary" onPress={onCancel} disabled={working} /> : null}
          </View>
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
