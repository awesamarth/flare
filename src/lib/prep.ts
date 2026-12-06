import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import notifee, { AuthorizationStatus } from 'react-native-notify-kit';
import { listSavedAreas, type SavedArea } from '../services/maps';
import type { Group } from '../state/groups';
import { useRuntime } from '../state/runtime';

/** "Before the gig": what makes losing someone recoverable without signal. */
export type PrepKey =
  | 'crew'
  | 'meet'
  | 'map'
  | 'pocket'
  | 'notifications'
  | 'backup';

export type PrepItem = { key: PrepKey; done: boolean };

const inside = (
  { bounds: [w, s, e, n], complete }: SavedArea,
  at: { lat: number; lon: number },
) => complete && at.lon >= w && at.lon <= e && at.lat >= s && at.lat <= n;

/** Checklist state for a crew, re-read whenever the screen comes into focus. */
export function usePrep(group: Group | undefined): PrepItem[] {
  const pocket = useRuntime(s => s.backgroundLocation);
  const position = useRuntime(s => s.position);
  const [areas, setAreas] = useState<SavedArea[]>([]);
  const [notifications, setNotifications] = useState(true);

  useFocusEffect(
    useCallback(() => {
      listSavedAreas()
        .then(setAreas)
        .catch(() => {});
      notifee
        .getNotificationSettings()
        .then(s =>
          setNotifications(
            s.authorizationStatus !== AuthorizationStatus.DENIED,
          ),
        )
        .catch(() => {});
    }, []),
  );

  if (!group) {
    return [];
  }
  // The map that matters is the one around the meeting point (the venue);
  // without one, around wherever we are.
  const spot = group.meet ?? position;
  return [
    { key: 'crew', done: Object.keys(group.members).length > 0 },
    { key: 'meet', done: !!group.meet },
    { key: 'map', done: !!spot && areas.some(a => inside(a, spot)) },
    { key: 'pocket', done: pocket },
    { key: 'notifications', done: notifications },
    { key: 'backup', done: !!group.backupShared },
  ];
}
