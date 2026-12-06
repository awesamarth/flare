import { createNavigationContainerRef } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ConversationId } from '../state/messages';

export type RootStackParamList = {
  Onboarding: { edit?: boolean } | undefined;
  Home: undefined;
  Groups: undefined;
  NewGroup: undefined;
  Group: { groupId: string };
  Prep: { groupId: string };
  Chat: { conv: ConversationId };
  ShareCode: { groupId?: string };
  Person: { address: string; name?: string };
  Status: undefined;
  Find: { address: string; groupId?: string };
  /** `at`: a spot held down on the map, to pin instead of our GPS. */
  Meet: { groupId: string; at?: { lat: number; lon: number } };
  /** `focus`: open centred here (e.g. the meeting point) instead of on us. */
  Map: { groupId?: string; focus?: { lat: number; lon: number } };
};

export type ScreenProps<T extends keyof RootStackParamList> =
  NativeStackScreenProps<RootStackParamList, T>;

export const navigationRef = createNavigationContainerRef<RootStackParamList>();
