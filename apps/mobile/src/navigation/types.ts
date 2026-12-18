export type RootStackParamList = {
  SignIn: { notice?: string } | undefined;
  Main: undefined;
  MeetingDetail: { meetingId: string; title?: string };
};

export type MainTabParamList = {
  Upcoming: undefined;
  Library: undefined;
  Settings: undefined;
};
