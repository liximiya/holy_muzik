/** A computer has nothing to shake. */
const nothing = () => Promise.resolve();

export const selectionAsync = nothing;
export const impactAsync = nothing;
export const notificationAsync = nothing;
export const performAndroidHapticsAsync = nothing;

export const ImpactFeedbackStyle = { Light: 'light', Medium: 'medium', Heavy: 'heavy' } as const;
export const NotificationFeedbackType = { Success: 'success', Warning: 'warning', Error: 'error' } as const;
export const AndroidHaptics = { Long_Press: 'long-press' } as const;
