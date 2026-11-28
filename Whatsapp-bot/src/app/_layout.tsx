import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { NativeTabs } from 'expo-router/native-tabs';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ResponderProvider, useResponder } from '@/responder-context';
import { ConnectScreen } from '@/screens/ConnectScreen';
import { colors, styles } from '@/ui';

export default function RootLayout() {
  return (
    <ResponderProvider>
      <StatusBar style="light" />
      <Gate />
    </ResponderProvider>
  );
}

// The tabs only appear once the app has a server it can talk to.
export function Gate() {
  const { settings, editing, setEditing, connect, toastText } = useResponder();
  if (settings === undefined) return <ActivityIndicator color={colors.accent} style={{ flex: 1, backgroundColor: colors.bg }} accessibilityLabel="Loading" />;
  if (!settings || editing) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <ConnectScreen initial={settings} onConnect={connect} onCancel={settings ? () => setEditing(false) : undefined} />
      </SafeAreaView>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <NativeTabs backgroundColor={colors.surface} indicatorColor={colors.accentDim} labelStyle={{ selected: { color: colors.accent } }}>
        <NativeTabs.Trigger name="index">
          <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="house.fill" md="home" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="chats">
          <NativeTabs.Trigger.Label>Chats</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="bubble.left.and.bubble.right.fill" md="forum" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="summary">
          <NativeTabs.Trigger.Label>Summary</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="checklist" md="checklist" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="voice">
          <NativeTabs.Trigger.Label>Your voice</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="text.bubble.fill" md="edit_note" />
        </NativeTabs.Trigger>
      </NativeTabs>
      {toastText ? (
        <View pointerEvents="none" accessibilityLiveRegion="polite" style={{ position: 'absolute', left: 18, right: 18, bottom: 110, backgroundColor: colors.raised, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: colors.border }}>
          <Text style={styles.text}>{toastText}</Text>
        </View>
      ) : null}
    </View>
  );
}
