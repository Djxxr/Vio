import type { HomeSlice } from './homeSlice';
import type { SessionSlice } from './sessionSlice';
import type { SettingsSlice } from './settingsSlice';
import type { SplitsSlice } from './splits';
import type { TabsSlice } from './tabsSlice';
import type { TabGroupsSlice } from './tabGroupsSlice';
import type { UiSlice } from './uiSlice';

export type StoreState = TabsSlice &
  TabGroupsSlice &
  SplitsSlice &
  SessionSlice &
  SettingsSlice &
  UiSlice &
  HomeSlice;
