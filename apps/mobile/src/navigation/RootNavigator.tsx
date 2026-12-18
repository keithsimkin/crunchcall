import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DarkTheme, NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, View } from 'react-native';

import { completeSignIn } from '../api/auth';
import { looksLikeAuthCallback } from '../auth/link';
import { ensureSession } from '../auth/session';
import { LibraryScreen } from '../screens/LibraryScreen';
import { MeetingDetailScreen } from '../screens/MeetingDetailScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { SignInScreen } from '../screens/SignInScreen';
import { UpcomingScreen } from '../screens/UpcomingScreen';
import { colors } from '../theme';
import type { MainTabParamList, RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();

const navTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.surface,
    border: colors.border,
    text: colors.text,
    primary: colors.accent,
  },
};

type Boot = { route: 'SignIn' | 'Main'; notice?: string };

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
      }}
    >
      <Tab.Screen name="Upcoming" component={UpcomingScreen} />
      <Tab.Screen name="Library" component={LibraryScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

export function RootNavigator() {
  const [boot, setBoot] = useState<Boot | null>(null);
  const navigationRef = useNavigationContainerRef<RootStackParamList>();

  useEffect(() => {
    let alive = true;
    void (async () => {
      const initialUrl = await Linking.getInitialURL();
      if (initialUrl && looksLikeAuthCallback(initialUrl)) {
        const done = await completeSignIn(initialUrl, '');
        if (!alive) return;
        if (done.ok) {
          setBoot({ route: 'Main' });
          return;
        }
        const session = await ensureSession();
        if (!alive) return;
        if (session) {
          setBoot({ route: 'Main' });
          return;
        }
        setBoot({ route: 'SignIn', notice: done.message });
        return;
      }
      const session = await ensureSession();
      if (!alive) return;
      setBoot({ route: session ? 'Main' : 'SignIn' });
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({ url }) => {
      if (!looksLikeAuthCallback(url)) return;
      void completeSignIn(url, '').then(async (done) => {
        if (done.ok) {
          navigationRef.reset({ index: 0, routes: [{ name: 'Main' }] });
          return;
        }
        const session = await ensureSession();
        if (session) return;
        navigationRef.reset({
          index: 0,
          routes: [{ name: 'SignIn', params: { notice: done.message } }],
        });
      });
    });
    return () => subscription.remove();
  }, [navigationRef]);

  if (!boot) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef} theme={navTheme}>
      <Stack.Navigator
        initialRouteName={boot.route}
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen
          name="SignIn"
          component={SignInScreen}
          options={{ headerShown: false }}
          initialParams={boot.notice ? { notice: boot.notice } : undefined}
        />
        <Stack.Screen name="Main" component={MainTabs} options={{ headerShown: false }} />
        <Stack.Screen name="MeetingDetail" component={MeetingDetailScreen} options={{ title: 'Meeting' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
