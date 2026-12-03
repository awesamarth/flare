import { Alert, type AlertButton } from 'react-native';

/**
 * Alert.alert that closes on a tap outside it or the back button, like
 * Cancel. Every Cancel in Flare does nothing, so dismissing is the same.
 * (Android only: iOS alerts can't be dismissed that way.)
 */
export function ask(title: string, message?: string, buttons?: AlertButton[]) {
  Alert.alert(title, message, buttons, { cancelable: true });
}
