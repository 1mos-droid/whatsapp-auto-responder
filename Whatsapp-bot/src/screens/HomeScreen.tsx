import React from 'react';
import { Switch, Text, View } from 'react-native';
import type { Status } from '../api';
import { Button, Card, Stat, colors, styles } from '../ui';

export const connectionLabel = (connection: string) => ({
  open: 'WhatsApp connected',
  awaiting_qr: 'Scan the QR code in the server terminal',
  logged_out: 'WhatsApp logged out · relink on the server',
  action_required: 'WhatsApp session needs attention on the server',
  connecting: 'Connecting to WhatsApp…',
  reconnecting: 'Reconnecting to WhatsApp…',
} as Record<string, string>)[connection] ?? 'WhatsApp connection unavailable';

export function HomeScreen({ status, locked, onToggle, goTo }: { status: Status; locked: boolean; onToggle: (value: boolean) => void; goTo: (route: 'chats' | 'summary' | 'voice') => void }) {
  const count = status.allowedChats.length;
  const noChats = count === 0;
  return (
    <View>
      <Card>
        <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'nowrap' }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>{status.isActive ? 'Auto-reply is on' : 'Auto-reply is paused'}</Text>
            <Text style={styles.muted}>
              {noChats ? 'Connect a chat first. It only ever texts in chats you connect.' :
                status.isActive ? `Replying for you in ${count} connected ${count === 1 ? 'chat' : 'chats'}.` : 'Nothing is sent until you turn it on.'}
            </Text>
          </View>
          <Switch
            accessibilityLabel="Auto-reply"
            value={status.isActive}
            disabled={locked}
            onValueChange={onToggle}
            trackColor={{ true: colors.accent, false: colors.border }}
            thumbColor={colors.text}
          />
        </View>
        <View style={[styles.row, { marginTop: 16 }]}>
          <Stat label="sent" value={status.runtime.sent} tone={colors.accent} />
          <Stat label="pending" value={status.runtime.pending} />
          <Stat label="failed" value={status.runtime.failed} tone={status.runtime.failed ? colors.danger : undefined} />
          <Stat label="skipped" value={status.runtime.skipped} />
        </View>
        <Text style={[styles.hint, { marginTop: 10 }]}>Skipped replies include ones dropped because you answered yourself or a newer message arrived.</Text>
      </Card>
      <Card title="Connected chats" subtitle={noChats ? 'No chats connected yet.' : status.allowedChats.map(jid => status.chatNames[jid] ?? jid).join(' · ')}>
        <Button label={noChats ? 'Connect a chat' : 'Manage chats'} onPress={() => goTo('chats')} variant={noChats ? 'primary' : 'secondary'} />
      </Card>
      <Card title="Your voice" subtitle={status.runtime.styleSamples ?
        `Learned from ${status.runtime.styleSamples} of your recent texts in connected chats.` :
        'It learns how you text from your own messages in connected chats. Send a few to get started.'}>
        <Button label="Edit instructions" variant="secondary" onPress={() => goTo('voice')} />
      </Card>
      <Card title="End-of-day summary" subtitle="A recap of every connected chat plus your to-dos, also sent to your “Message yourself” chat each evening.">
        <Button label="Open summary" variant="secondary" onPress={() => goTo('summary')} />
      </Card>
    </View>
  );
}
