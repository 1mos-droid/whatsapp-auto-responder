import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { ApiClient, type SummaryResponse } from '../api';
import { Banner, Button, Card, colors, styles } from '../ui';

const pad = (n: number) => String(n).padStart(2, '0');
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const pretty = (day: string) => day === today() ? 'Today' : new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

export function SummaryScreen({ client, toast }: { client: ApiClient; toast: (message: string) => void }) {
  const [day, setDay] = useState(today());
  const [data, setData] = useState<SummaryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<'load' | 'generate' | number | null>('load');
  useEffect(() => {
    let current = true;
    client.summary(day).then(
      result => { if (current) { setData(result); setError(null); } },
      (e: Error) => { if (current) setError(e.message); },
    ).finally(() => { if (current) setWorking(null); });
    return () => { current = false; };
  }, [client, day]);
  const choose = (option: string) => { if (option !== day) { setWorking('load'); setError(null); setDay(option); } };
  const generate = async () => {
    setWorking('generate'); setError(null);
    try { setData(await client.generateSummary(day)); toast('Summary updated'); } catch (e) { setError((e as Error).message); } finally { setWorking(null); }
  };
  const tick = async (index: number, done: boolean) => {
    setWorking(index);
    try {
      const { summary } = await client.setTodo(day, index, done);
      setData(current => current && { ...current, summary });
    } catch (e) { toast((e as Error).message); } finally { setWorking(null); }
  };
  const summary = data?.summary;
  const days = [...new Set([today(), ...(data?.days ?? [])])];
  const remaining = summary?.todos.filter(todo => !todo.done).length ?? 0;
  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }} contentContainerStyle={{ gap: 8 }}>
        {days.map(option => (
          <Pressable key={option} onPress={() => choose(option)} accessibilityRole="button" accessibilityState={{ selected: option === day }}
            style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, backgroundColor: option === day ? colors.accentDim : colors.raised, borderWidth: 1, borderColor: option === day ? colors.accent : colors.border }}>
            <Text style={{ color: option === day ? colors.accent : colors.text, fontWeight: '600' }}>{pretty(option)}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {error ? <Banner message={error} /> : null}
      {working === 'load' ? <ActivityIndicator color={colors.accent} style={{ margin: 24 }} accessibilityLabel="Loading summary" /> : null}
      {working !== 'load' && !summary && !error ? (
        <Card title={`No summary for ${pretty(day).toLowerCase() === 'today' ? 'today' : pretty(day)} yet`}
          subtitle="It's written automatically each evening. You can also create one now from what's been said so far." />
      ) : null}
      {summary ? (
        <>
          <Card title="What happened" subtitle={`${summary.chats} ${summary.chats === 1 ? 'chat' : 'chats'} · ${summary.messages} messages · updated ${new Date(summary.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}>
            <Text style={styles.text} selectable>{summary.summary}</Text>
          </Card>
          <Card title="To do" subtitle={summary.todos.length ? `${remaining} of ${summary.todos.length} left` : 'Nothing to follow up on.'}>
            {summary.todos.map((todo, index) => (
              <Pressable key={`${index}-${todo.text}`} disabled={working !== null} onPress={() => tick(index, !todo.done)}
                accessibilityRole="checkbox" accessibilityState={{ checked: todo.done, disabled: working !== null }} accessibilityLabel={todo.text}
                style={[styles.row, { flexWrap: 'nowrap', paddingVertical: 10 }]}>
                <View style={{ width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: todo.done ? colors.accent : colors.muted, backgroundColor: todo.done ? colors.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                  {working === index ? <ActivityIndicator size="small" color={colors.text} /> : todo.done ? <Text style={{ color: colors.bg, fontWeight: '900' }}>✓</Text> : null}
                </View>
                <Text style={[styles.text, { flex: 1 }, todo.done && { textDecorationLine: 'line-through', color: colors.muted }]}>{todo.text}</Text>
              </Pressable>
            ))}
          </Card>
        </>
      ) : null}
      <Button label={summary ? 'Regenerate summary' : 'Create summary now'} variant={summary ? 'secondary' : 'primary'}
        loading={working === 'generate'} disabled={working !== null} onPress={generate} />
    </View>
  );
}
