import { CommonActions, type NavigationProp, type ParamListBase } from '@react-navigation/native';

import { clearSession } from '../auth/session';

export async function resetToSignIn(navigation: NavigationProp<ParamListBase>): Promise<void> {
  await clearSession();
  const parent = navigation.getParent() ?? navigation;
  parent.dispatch(
    CommonActions.reset({
      index: 0,
      routes: [{ name: 'SignIn' }],
    }),
  );
}
