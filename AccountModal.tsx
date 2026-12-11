import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { Palette } from './theme';
import { bandDisplayName } from './bandName';
import {
  DEFAULT_BACKEND_URL,
  loginAccount,
  registerAccount,
  type AccountState,
  type SyncedBandSummary,
} from './cloudSync';

type Props = {
  visible: boolean;
  colors: Palette;
  account?: AccountState;
  connectedAddress?: string;
  configuredBand?: { address?: string; name: string };
  activeDataBandAddress?: string;
  syncedBands: SyncedBandSummary[];
  syncing: boolean;
  syncError: string;
  lastSyncedAt?: string;
  onClose: () => void;
  onAuthenticated: (next: AccountState) => void;
  onSignOut: () => void;
  onSyncNow: () => void;
  onViewBandData: (bandAddress: string) => void;
  onAdoptBandData: (sourceBandAddress: string) => void;
  onUnpairBand: (bandAddress: string, bandName: string, purge: boolean) => void;
};

export default function AccountModal({
  visible,
  colors,
  account,
  connectedAddress,
  configuredBand,
  activeDataBandAddress,
  syncedBands,
  syncing,
  syncError,
  lastSyncedAt,
  onClose,
  onAuthenticated,
  onSignOut,
  onSyncNow,
  onViewBandData,
  onAdoptBandData,
  onUnpairBand,
}: Props) {
  const s = useMemo(() => styles(colors), [colors]);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const backendUrl = DEFAULT_BACKEND_URL;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  async function submit() {
    setAuthError('');
    setBusy(true);
    try {
      const auth =
        mode === 'login'
          ? await loginAccount(backendUrl, email, password)
          : await registerAccount(backendUrl, name, email, password);
      onAuthenticated({
        backendUrl: backendUrl.trim(),
        token: auth.token,
        user: auth.user,
      });
      setPassword('');
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      transparent
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'padding'}
        style={s.backdrop}
      >
        <View style={s.sheet}>
          <View style={s.header}>
            <Text style={s.title}>
              {account ? 'Account & band sync' : 'Sign in to Weave Band'}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close account dialog"
              onPress={onClose}
              style={s.closeBtn}
            >
              <Text style={s.closeText}>✕</Text>
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={s.body}
            keyboardShouldPersistTaps="handled"
          >
            {!account ? (
              <>
                <Text style={s.muted}>
                  Sync your band’s heart rate, sleep, workouts, and health
                  readings to your account and switch data across bands.
                </Text>
                <View style={s.tabs}>
                  {(['login', 'register'] as const).map(item => (
                    <Pressable
                      key={item}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: mode === item }}
                      onPress={() => {
                        setMode(item);
                        setAuthError('');
                      }}
                      style={[s.tab, mode === item && s.tabActive]}
                    >
                      <Text style={s.tabText}>
                        {item === 'login' ? 'Sign in' : 'Create account'}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {mode === 'register' && (
                  <>
                    <Text style={s.label}>Name</Text>
                    <TextInput
                      accessibilityLabel="Name"
                      value={name}
                      onChangeText={setName}
                      placeholder="Your name"
                      placeholderTextColor={colors.caption}
                      style={s.input}
                    />
                  </>
                )}

                <Text style={s.label}>Email</Text>
                <TextInput
                  accessibilityLabel="Email"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="you@example.com"
                  placeholderTextColor={colors.caption}
                  style={s.input}
                />

                <Text style={s.label}>Password</Text>
                <TextInput
                  accessibilityLabel="Password"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  placeholder="At least 6 characters"
                  placeholderTextColor={colors.caption}
                  style={s.input}
                />

                {!!authError && (
                  <Text accessibilityRole="alert" style={s.error}>
                    {authError}
                  </Text>
                )}

                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={submit}
                  style={[s.primaryBtn, busy && s.dim]}
                >
                  {busy ? (
                    <ActivityIndicator color={colors.onAccent} />
                  ) : (
                    <Text style={s.primaryText}>
                      {mode === 'login' ? 'Sign in' : 'Create account'}
                    </Text>
                  )}
                </Pressable>
              </>
            ) : (
              <>
                <View style={s.card}>
                  <Text style={s.cardTitle}>{account.user.name}</Text>
                  <Text style={s.muted}>{account.user.email}</Text>
                  {lastSyncedAt && (
                    <Text style={s.caption}>
                      Last synced: {new Date(lastSyncedAt).toLocaleString()}
                    </Text>
                  )}
                  {!!syncError && (
                    <Text accessibilityRole="alert" style={s.error}>
                      {syncError}
                    </Text>
                  )}
                  <View style={s.row}>
                    <Pressable
                      accessibilityRole="button"
                      disabled={syncing || !connectedAddress}
                      onPress={onSyncNow}
                      style={[
                        s.primaryBtn,
                        s.flexBtn,
                        (syncing || !connectedAddress) && s.dim,
                      ]}
                    >
                      <Text style={s.primaryText}>
                        {syncing ? 'Syncing…' : 'Sync now'}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={onSignOut}
                      style={[s.secondaryBtn, s.flexBtn]}
                    >
                      <Text style={s.secondaryText}>Sign out</Text>
                    </Pressable>
                  </View>
                </View>

                <Text style={s.sectionTitle}>Synced bands in your account</Text>
                {!syncedBands.length ? (
                  <Text style={s.muted}>
                    Connect a band and sync to see its data here.
                  </Text>
                ) : (
                  syncedBands.map(band => {
                    const isConnected = band.bandAddress === connectedAddress;
                    const isViewing =
                      band.bandAddress === activeDataBandAddress;
                    const isPaired = band.isPaired !== false;
                    const displayName = bandDisplayName(
                      band.bandAddress === configuredBand?.address
                        ? configuredBand.name
                        : band.bandName,
                    );
                    return (
                      <View key={band.bandAddress} style={s.card}>
                        <View style={s.header}>
                          <View style={s.flexBtn}>
                            <Text style={s.cardTitle}>{displayName}</Text>
                            <Text style={s.caption}>{band.bandAddress}</Text>
                          </View>
                          <Text
                            style={[
                              s.badge,
                              !isPaired && !isConnected && s.badgeMuted,
                            ]}
                          >
                            {isConnected
                              ? 'Connected'
                              : isPaired
                              ? 'Paired'
                              : 'Unpaired · History'}
                          </Text>
                        </View>
                        <Text style={s.caption}>
                          {band.heartCount} heart · {band.sleepCount} sleep ·{' '}
                          {band.workoutCount} workouts
                        </Text>
                        <View style={s.row}>
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => onViewBandData(band.bandAddress)}
                            style={[
                              s.secondaryBtn,
                              s.flexBtn,
                              isViewing && s.tabActive,
                            ]}
                          >
                            <Text style={s.secondaryText}>
                              {isViewing ? 'Viewing data' : 'Switch to data'}
                            </Text>
                          </Pressable>
                          {connectedAddress && !isConnected && (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => onAdoptBandData(band.bandAddress)}
                              style={[s.primaryBtn, s.flexBtn]}
                            >
                              <Text style={s.primaryText}>
                                Continue on new band
                              </Text>
                            </Pressable>
                          )}
                          {isPaired && (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() =>
                                Alert.alert(
                                  `Unpair ${displayName}?`,
                                  'You can keep synced history in your account or delete it permanently.',
                                  [
                                    { text: 'Cancel', style: 'cancel' },
                                    {
                                      text: 'Unpair (keep history)',
                                      onPress: () =>
                                        onUnpairBand(
                                          band.bandAddress,
                                          displayName,
                                          false,
                                        ),
                                    },
                                    {
                                      text: 'Unpair & delete history',
                                      style: 'destructive',
                                      onPress: () =>
                                        onUnpairBand(
                                          band.bandAddress,
                                          displayName,
                                          true,
                                        ),
                                    },
                                  ],
                                )
                              }
                              style={s.dangerBtn}
                            >
                              <Text style={s.dangerText}>Unpair</Text>
                            </Pressable>
                          )}
                        </View>
                      </View>
                    );
                  })
                )}
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = (c: Palette) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.65)',
      justifyContent: 'flex-end',
    },
    sheet: {
      maxHeight: '88%',
      backgroundColor: c.background,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      borderWidth: 1,
      borderColor: c.border,
      padding: 22,
      gap: 14,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    title: { fontSize: 20, fontWeight: '700', color: c.text },
    closeBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeText: { fontSize: 15, color: c.text, fontWeight: '600' },
    body: { gap: 12, paddingBottom: 20 },
    muted: { fontSize: 13, color: c.muted, lineHeight: 19 },
    caption: { fontSize: 11, color: c.caption, lineHeight: 16 },
    label: { fontSize: 12, fontWeight: '600', color: c.label },
    sectionTitle: {
      fontSize: 15,
      fontWeight: '600',
      color: c.text,
      marginTop: 6,
    },
    tabs: { flexDirection: 'row', gap: 8 },
    tab: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: 'center',
    },
    tabActive: { borderColor: c.accent },
    tabText: { fontSize: 13, fontWeight: '600', color: c.text },
    input: {
      borderWidth: 1,
      borderColor: c.inputBorder,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 11,
      color: c.text,
      backgroundColor: c.inset,
      fontSize: 14,
    },
    error: { fontSize: 13, color: c.errorText },
    card: {
      padding: 16,
      borderRadius: 20,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      gap: 10,
    },
    cardTitle: { fontSize: 16, fontWeight: '600', color: c.text },
    badge: {
      fontSize: 11,
      fontWeight: '700',
      color: c.accent,
    },
    badgeMuted: {
      color: c.caption,
    },
    dangerBtn: {
      minHeight: 44,
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 10,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.errorSurface,
    },
    dangerText: { fontSize: 13, fontWeight: '600', color: c.errorText },
    row: { flexDirection: 'row', gap: 10 },
    flexBtn: { flex: 1 },
    primaryBtn: {
      minHeight: 44,
      borderRadius: 14,
      backgroundColor: c.action,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    primaryText: { fontSize: 13, fontWeight: '700', color: c.onAccent },
    secondaryBtn: {
      minHeight: 44,
      borderRadius: 14,
      backgroundColor: c.secondary,
      borderWidth: 1,
      borderColor: c.secondaryBorder,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    secondaryText: { fontSize: 13, fontWeight: '600', color: c.secondaryText },
    dim: { opacity: 0.45 },
  });
