import { Capacitor } from '@capacitor/core';
import { buildWidgetData } from './widgetData';
import { isIOS } from './platform';
import { OrbitWidgets } from './widgetQueue';
import type { AppState } from '../types';

// Feeds the home-screen widgets.
//
// A widget is a native view that can't call the server, so the app writes what
// they show into shared storage as one JSON, and the widgets read it back.
//
// Android: the Capacitor Preferences file. The phone redraws them when Orpit
// goes to the background (MainActivity.onPause), every half hour, and when the
// background step check has a new count.
//
// iOS: the App Group the widget extension shares, through the OrbitWidgets
// plugin (ios/App/App/Plugins/OrbitWidgets.swift), which reloads the widgets
// when what they show has changed.

/** Read by Widgets.java (and OrpitStore.swift's file of the same name); keep them in step. */
export const WIDGET_KEY = 'widget_v2';

/**
 * Store the widgets' data. Native only, and deliberately silent: a widget
 * that can't be updated must never disturb the app.
 */
export async function updateWidget(state: AppState | null): Promise<void> {
  if (!state || !Capacitor.isNativePlatform()) return;
  try {
    const json = JSON.stringify(buildWidgetData(state));
    if (isIOS()) {
      await OrbitWidgets.setData({ json });
      return;
    }
    const { Preferences } = await import('@capacitor/preferences');
    await Preferences.set({ key: WIDGET_KEY, value: json });
  } catch {
    /* plugin missing or storage unavailable — the widgets keep their last data */
  }
}
