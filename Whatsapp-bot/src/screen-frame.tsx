import React, { type ReactNode } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ApiClient, Status } from './api';
import { useResponder } from './responder-context';
import { connectionLabel } from './screens/HomeScreen';
import { Banner, Button, colors, styles } from './ui';

/** Shared header, pull-to-refresh, and error recovery for every tab. */
export function ScreenFrame({ title, children }: { title: string; children: (status: Status, client: ApiClient) => ReactNode }) {
  const { status, client, error, loading, busy, locked, refresh, setEditing } = useResponder();
  const online = status?.runtime.connection === 'open';
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[styles.row, { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 10, flexWrap: 'nowrap' }]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.cardTitle, { fontSize: 24, marginBottom: 2 }]} accessibilityRole="header">{title}</Text>
          {status ? (
            <View style={[styles.row, { gap: 6 }]} accessible accessibilityLabel={connectionLabel(status.runtime.connection)}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: online ? colors.accent : colors.warn }} />
              <Text style={styles.muted} numberOfLines={1}>{connectionLabel(status.runtime.connection)}</Text>
            </View>
          ) : null}
        </View>
        <Button compact variant="secondary" label="⚙︎" accessibilityLabel="Connection settings" disabled={busy} onPress={() => setEditing(true)} />
      </View>
      <ScrollView
        contentContainerStyle={{ padding: 18, paddingTop: 4, paddingBottom: 32, maxWidth: 720, width: '100%', alignSelf: 'center' }}
        refreshControl={<RefreshControl refreshing={loading && !!status} onRefresh={() => void refresh()} tintColor={colors.accent} />}
        keyboardShouldPersistTaps="handled"
      >
        {error ? (
          <Banner message={error} actions={<>
            <Button compact variant="secondary" label="Retry" onPress={() => void refresh()} disabled={locked} />
            <Button compact variant="secondary" label="Connection settings" onPress={() => setEditing(true)} disabled={busy} />
          </>} />
        ) : null}
        {!status && !error ? <ActivityIndicator color={colors.accent} style={{ margin: 32 }} accessibilityLabel="Contacting server" /> : null}
        {status && client ? children(status, client) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
