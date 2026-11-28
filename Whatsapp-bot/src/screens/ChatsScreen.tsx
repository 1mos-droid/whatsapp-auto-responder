import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { ApiClient, JID_PATTERN, type AvailableChat, type Status } from '../api';
import { Banner, Button, Card, Field, colors, styles } from '../ui';

const MAX_SHOWN = 100;
const kindOf = (jid: string) => (jid.endsWith('@g.us') ? 'Group' : 'Contact');

export function ChatsScreen({ status, client, locked, run }: {
  status: Status; client: ApiClient; locked: boolean;
  run: (action: () => Promise<unknown>, success: string) => Promise<boolean>;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <View>
      <Card title="Connected chats" subtitle="Auto-replies, your voice learning, and the daily summary only ever use these chats. Everything else is ignored.">
        {status.allowedChats.length === 0 ? <Text style={styles.text}>No chats connected yet.</Text> : null}
        {status.allowedChats.map(jid => (
          <View key={jid} style={[styles.row, { flexWrap: 'nowrap', paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }]}>
            <Text style={{ fontSize: 22 }}>{jid.endsWith('@g.us') ? '👥' : '👤'}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.text} numberOfLines={1}>{status.chatNames[jid] ?? jid}</Text>
              <Text style={styles.hint} numberOfLines={1}>{kindOf(jid)} · {jid}</Text>
            </View>
            <Button compact variant="danger" label="Disconnect" accessibilityLabel={`Disconnect ${status.chatNames[jid] ?? jid}`} disabled={locked}
              onPress={() => run(() => client.disconnectChat(jid), 'Chat disconnected')} />
          </View>
        ))}
        <View style={{ marginTop: 12 }}>
          <Button label="Connect a chat" onPress={() => setPicking(true)} disabled={locked} />
        </View>
      </Card>
      {/* Mounted only while open, so every opening starts with a fresh list and empty search. */}
      {picking ? <ChatPicker client={client} locked={locked} onClose={() => setPicking(false)}
        onPick={async (jid, name) => { if (await run(() => client.connectChat(jid, name), `Connected ${name ?? 'chat'}`)) setPicking(false); }} /> : null}
    </View>
  );
}

function ChatPicker({ client, locked, onClose, onPick }: {
  client: ApiClient; locked: boolean; onClose: () => void; onPick: (jid: string, name?: string) => void;
}) {
  const [chats, setChats] = useState<AvailableChat[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [manual, setManual] = useState('');
  const fetchChats = useCallback(() => client.availableChats().then(setChats, (e: Error) => setError(e.message)), [client]);
  useEffect(() => { void fetchChats(); }, [fetchChats]);
  const retry = () => { setChats(null); setError(null); void fetchChats(); };
  const matches = useMemo(() => (chats ?? []).filter(chat => !chat.connected && `${chat.name} ${chat.jid}`.toLowerCase().includes(query.trim().toLowerCase())), [chats, query]);
  // Rendering thousands of contacts at once is slow; search narrows the rest.
  const shown = matches.slice(0, MAX_SHOWN);
  const manualValid = JID_PATTERN.test(manual.trim());
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 18 }}>
        <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 12 }]}>
          <Text style={[styles.cardTitle, { fontSize: 22 }]} accessibilityRole="header">Connect a chat</Text>
          <Button compact variant="secondary" label="Close" onPress={onClose} />
        </View>
        <Field label="Search" placeholder="Name or number" value={query} onChangeText={setQuery} autoCorrect={false} />
        <ScrollView keyboardShouldPersistTaps="handled">
          {error ? <Banner message={error} actions={<Button compact variant="secondary" label="Try again" onPress={retry} />} /> : null}
          {!chats && !error ? <ActivityIndicator color={colors.accent} style={{ margin: 24 }} accessibilityLabel="Loading chats" /> : null}
          {chats && shown.length === 0 ? <Text style={[styles.muted, { marginVertical: 12 }]}>
            {query ? 'No matching chats.' : 'No chats yet. Your contacts and groups appear here once WhatsApp finishes syncing after you link it.'}
          </Text> : null}
          {shown.map(chat => (
            <Pressable key={chat.jid} disabled={locked} accessibilityRole="button" accessibilityLabel={`Connect ${chat.name}`}
              onPress={() => onPick(chat.jid, chat.name)}
              style={({ pressed }) => [styles.row, { flexWrap: 'nowrap', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border }, pressed && styles.pressed]}>
              <Text style={{ fontSize: 22 }}>{chat.kind === 'group' ? '👥' : '👤'}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.text} numberOfLines={1}>{chat.name}</Text>
                <Text style={styles.hint}>{chat.kind === 'group' ? 'Group' : 'Contact'}</Text>
              </View>
              <Text style={{ color: colors.accent, fontWeight: '700' }}>Connect</Text>
            </Pressable>
          ))}
          {matches.length > shown.length ? (
            <Text style={[styles.muted, { marginVertical: 12 }]}>Showing {shown.length} of {matches.length}. Search to find someone else.</Text>
          ) : null}
          <Card title="Enter a chat ID" subtitle="For a chat that isn't listed." style={{ marginTop: 18 }}>
            <Field label="WhatsApp chat ID" placeholder="15551234567@s.whatsapp.net" value={manual} onChangeText={setManual}
              autoCapitalize="none" autoCorrect={false} hint="Contacts end in @s.whatsapp.net or @lid · groups end in @g.us" />
            <Button label="Connect ID" variant="secondary" disabled={locked || !manualValid} onPress={() => onPick(manual.trim())} />
          </Card>
        </ScrollView>
      </View>
    </Modal>
  );
}
