// Auto-update from GitHub Releases (electron-updater, GitHub provider).
// Packaged builds only: checks once at launch, downloads in the background, then asks
// to restart. Problems go to the log only; the person never sees an update error.
// The feed (owner/repo) comes from the app-update.yml that electron-builder writes from
// the `publish` section of electron-builder.yml. Draft releases are never offered.

const MESSAGE = 'A new version of ShipKit is ready';
const DETAIL =
  'Restart ShipKit to start using it. It only takes a moment.\n\n' +
  'If you choose Later, the new version is used the next time you open ShipKit.';

async function loadAutoUpdater() {
  // electron-updater is CommonJS; its default export carries autoUpdater.
  const { default: updater } = await import('electron-updater');
  return updater.autoUpdater;
}

export async function initUpdater({ app, dialog, log = console, autoUpdater, isBusy = () => false } = {}) {
  if (!app.isPackaged) {
    log.info('updater: development build, not checking for updates');
    return null;
  }

  try {
    const updater = autoUpdater ?? (await loadAutoUpdater());
    updater.logger = log;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true; // "Later" still updates on the next quit

    let prompted = false;
    updater.on('error', (err) => log.warn('updater: ' + (err?.message ?? err)));
    updater.on('update-downloaded', async (info) => {
      if (prompted) return;
      prompted = true;
      log.info(`updater: version ${info?.version} downloaded`);
      // Restarting would kill a running install or login; the update applies on the next quit instead.
      if (isBusy()) return;
      try {
        const { response } = await dialog.showMessageBox({
          type: 'info',
          buttons: ['Restart now', 'Later'],
          defaultId: 0,
          cancelId: 1,
          message: MESSAGE,
          detail: DETAIL,
        });
        if (response === 0) updater.quitAndInstall();
      } catch (err) {
        log.warn('updater: restart prompt failed: ' + (err?.message ?? err));
      }
    });

    updater.checkForUpdates().catch((err) => log.warn('updater: check failed: ' + (err?.message ?? err)));
    return updater;
  } catch (err) {
    log.warn('updater: could not start: ' + (err?.message ?? err));
    return null;
  }
}
