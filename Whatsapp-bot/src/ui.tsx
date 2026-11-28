import React, { type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';

export const colors = {
  bg: '#0B141A',
  surface: '#111B21',
  raised: '#1F2C34',
  border: '#2A3942',
  accent: '#25D366',
  accentDim: '#103529',
  text: '#E9EDEF',
  muted: '#8696A0',
  danger: '#F15C6D',
  warn: '#FFB020',
};

export function Card({ title, subtitle, children, style }: { title?: string; subtitle?: string; children?: ReactNode; style?: ViewStyle }) {
  return (
    <View style={[styles.card, style]}>
      {title ? <Text style={styles.cardTitle} accessibilityRole="header">{title}</Text> : null}
      {subtitle ? <Text style={styles.muted}>{subtitle}</Text> : null}
      {children ? <View style={title || subtitle ? styles.cardBody : undefined}>{children}</View> : null}
    </View>
  );
}

type ButtonProps = { label: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'danger'; disabled?: boolean; loading?: boolean; compact?: boolean; accessibilityLabel?: string };
export function Button({ label, onPress, variant = 'primary', disabled, loading, compact, accessibilityLabel }: ButtonProps) {
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        variant === 'primary' ? styles.primary : variant === 'danger' ? styles.dangerButton : styles.secondary,
        inactive && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      {loading ? <ActivityIndicator color={variant === 'primary' ? colors.bg : colors.text} /> : (
        <Text style={[styles.buttonText, variant === 'primary' && { color: colors.bg }, variant === 'danger' && { color: colors.danger }]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.muted} accessibilityLabel={label} {...props} style={[styles.input, props.multiline && styles.multiline, props.style]} />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Banner({ message, actions }: { message: string; actions?: ReactNode }) {
  return (
    <View style={styles.banner} accessibilityRole="alert">
      <Text style={styles.bannerText}>{message}</Text>
      {actions ? <View style={styles.row}>{actions}</View> : null}
    </View>
  );
}

export function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${value} ${label}`}>
      <Text style={[styles.statValue, tone ? { color: tone } : null]}>{value}</Text>
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 18, padding: 18, marginBottom: 14, borderWidth: 1, borderColor: colors.border },
  cardTitle: { color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: 4 },
  cardBody: { marginTop: 14 },
  text: { color: colors.text, fontSize: 15, lineHeight: 22 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' },
  button: { minHeight: 48, paddingHorizontal: 18, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  buttonCompact: { minHeight: 40, paddingHorizontal: 14 },
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: colors.raised },
  dangerButton: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
  buttonText: { color: colors.text, fontWeight: '700', fontSize: 15 },
  field: { marginBottom: 14 },
  label: { color: colors.text, fontWeight: '600', marginBottom: 6 },
  input: { backgroundColor: colors.raised, color: colors.text, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, borderWidth: 1, borderColor: colors.border },
  multiline: { minHeight: 140, textAlignVertical: 'top' },
  hint: { color: colors.muted, fontSize: 12, marginTop: 6 },
  banner: { backgroundColor: '#3B1E24', borderRadius: 14, padding: 14, marginBottom: 14, gap: 10 },
  bannerText: { color: colors.text },
  stat: { flexGrow: 1, flexBasis: '22%', minWidth: 72, backgroundColor: colors.raised, borderRadius: 14, padding: 12 },
  statValue: { color: colors.text, fontSize: 24, fontWeight: '800' },
});
