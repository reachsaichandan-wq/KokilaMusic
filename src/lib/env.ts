import Constants, { ExecutionEnvironment } from 'expo-constants';
import { TurboModuleRegistry } from 'react-native';

/** True inside Expo Go, which lacks this app's config plugins and extra native modules. */
export const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

/**
 * True only in this app's own build (EAS dev/preview/production), where the config
 * plugins ran: background audio service and the cookie module both exist. Expo Go or a
 * generic dev client has neither, and touching them logs native errors.
 */
export const isOwnBuild = !isExpoGo && TurboModuleRegistry?.get?.('CookieManager') != null;
