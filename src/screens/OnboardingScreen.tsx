import React, { useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Avatar,
  Button,
  Card,
  ColorPicker,
  Field,
  SectionTitle,
  Sticker,
  TopBar,
} from '../components/ui';
import { keyboardBehavior } from '../lib/keyboard';
import type { ScreenProps } from '../navigation/types';
import { applyProfile } from '../services/mesh';
import { useProfile } from '../state/profile';
import { MEMBER_COLORS, type, useTheme } from '../theme';

const MAX_NAME = 24;

export function OnboardingScreen({
  navigation,
  route,
}: ScreenProps<'Onboarding'>) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const editing = route.params?.edit === true;
  const profile = useProfile();
  const [name, setName] = useState(profile.name ?? '');
  const [color, setColor] = useState(profile.color);
  const trimmed = name.trim();

  const save = () => {
    if (!trimmed) {
      return;
    }
    Keyboard.dismiss();
    profile.setProfile(trimmed, color);
    if (editing) {
      applyProfile();
      navigation.goBack();
    } else {
      navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: theme.background }]}
      behavior={keyboardBehavior}
    >
      {editing ? (
        <TopBar title="Your profile" onBack={() => navigation.goBack()} />
      ) : null}
      <ScrollView
        keyboardShouldPersistTaps="always"
        contentContainerStyle={[
          styles.content,
          editing ? styles.editTop : { paddingTop: insets.top + 28 },
          { paddingBottom: insets.bottom + 24 },
        ]}
      >
        {!editing ? (
          <>
            <Sticker label="Flare" />
            <Text
              style={[type.display(40), styles.title, { color: theme.text }]}
            >
              Find your crew. No signal needed.
            </Text>
            <Text style={[type.body(15), styles.lead, { color: theme.muted }]}>
              Flare talks phone to phone over Bluetooth, so chat, pings and the
              radar keep working in crowds and places with no internet.
            </Text>
          </>
        ) : null}

        <Card style={styles.preview}>
          <Avatar name={trimmed || '?'} color={color} size={52} />
          <View style={styles.flex}>
            <Text
              numberOfLines={1}
              style={[type.display(22), { color: theme.text }]}
            >
              {trimmed || 'Your name'}
            </Text>
            <Text style={[type.meta(12), { color: theme.muted }]}>
              How you show up on everyone's radar
            </Text>
          </View>
        </Card>

        <SectionTitle style={styles.label}>Your name</SectionTitle>
        <Field
          value={name}
          onChangeText={setName}
          placeholder="What friends call you"
          maxLength={MAX_NAME}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={save}
          style={styles.input}
        />

        <SectionTitle style={styles.label}>Your colour</SectionTitle>
        <ColorPicker colors={MEMBER_COLORS} value={color} onChange={setColor} />
        <Text style={[type.meta(12), styles.hint, { color: theme.muted }]}>
          If someone in a crew already has it, you keep your old one there.
        </Text>

        <Button
          label={editing ? 'Save' : "Let's go"}
          size="lg"
          onPress={save}
          disabled={trimmed.length === 0}
          style={styles.cta}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: 18 },
  title: { marginTop: 16 },
  lead: { marginTop: 12 },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 26,
  },
  label: { marginTop: 24 },
  input: { height: 52, fontSize: 17 },
  hint: { marginTop: 12 },
  cta: { marginTop: 30 },
  editTop: { paddingTop: 8 },
});
