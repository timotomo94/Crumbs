// Installing on an iPhone or iPad. iOS gives a web page no way to offer an "Install" button,
// so the app shows a short hint instead: Share, then Add to Home Screen. Pure function, no DOM.

/**
 * Whether to show the iOS hint.
 *   device:    { userAgent, platform, maxTouchPoints } as the browser reports them
 *   installed: the app is already running from the home screen
 *   dismissed: the user closed the hint before
 */
export function showIosInstallHint({ userAgent = '', platform = '', maxTouchPoints = 0 } = {}, { installed = false, dismissed = false } = {}) {
  // iPads say they are Macs; a Mac with a touch screen is an iPad.
  const ios = /iPad|iPhone|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
  return ios && !installed && !dismissed;
}
