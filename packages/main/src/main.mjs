import { app, BrowserWindow, ipcMain, dialog, Menu, shell } from 'electron';
import startServerOnPort, { broadcastFilesDownload, broadcastChatMessage, app as expressApp } from '../../server/server.mjs';
import settings from 'electron-settings';
import path from 'node:path';
import portfinder from 'portfinder';
import { networkInterfaces } from 'node:os';
import getClassifiedInterfaces from './wifi.mjs';
import IPChangeDectector from './ip-detector.mjs';
import fs from 'node:fs';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
// if (import('electron-squirrel-startup')) {
//   app.quit();
// }

const destname = 'node-share-download';
// settings.setSync('uploaddir', undefined);
(() => {
  if (settings.getSync('uploaddir')) return;
  let specialPath = '';

  try {
    specialPath = path.join(app.getPath('downloads'), destname);
    settings.setSync('uploaddir', specialPath);
    if (!fs.mkdirSync(specialPath, { recursive: true })) {
      throw new Error(`cannot create destination folder:\n ${specialPath}`);
    }
    return;
  } catch {
    console.log('cannot get downloads path');
  }

  try {
    specialPath = path.join(app.getPath('documents'), destname);
    settings.setSync('uploaddir', specialPath);
    if (!fs.mkdirSync(specialPath, { recursive: true })) {
      throw new Error(`cannot create destination folder:\n ${specialPath}`);
    }
    return;
  } catch {
    console.log('cannot get documents path');
  }

  try {
    specialPath = path.join(app.getPath('desktop'), destname);
    settings.setSync('uploaddir', specialPath);
    if (!fs.mkdirSync(specialPath, { recursive: true })) {
      throw new Error(`cannot create destination folder:\n ${specialPath}`);
    }
    return;
  } catch {
    console.log('cannot get desktop path');
  }

  specialPath = path.join(app.getPath('home'), destname);
  settings.setSync('uploaddir', specialPath);
  fs.mkdirSync(specialPath, { recursive: true });

})();


ipcMain.handle('get-dest-folder', (_ev) => settings.get('uploaddir'));
ipcMain.on('open-dest-folder', (_ev) => {
  shell.openPath(settings.getSync('uploaddir'));
})


const createWindow = async () => {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 415,
    height: 700,
    resizable: false,
    webPreferences: {
      preload: path.join(import.meta.dirname, 'preload.mjs'),
      contextIsolation: true,
    },
  });
  expressApp.locals.mainWindow = mainWindow;

  const port = await portfinder.getPortPromise({ port: 8080 });

  ipcMain.handle('open-file-dialog', (_ev) => {
    return dialog.showOpenDialog(mainWindow, {
      properties: ['openFile', 'multiSelections']
    });
  });

  ipcMain.handle('open-folder-dialog', (_ev) => {
    return dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'multiSelections']
    })
  });

  ipcMain.on('send-files', (_ev, filePaths, isDir) => {
    broadcastFilesDownload(Array.from(filePaths), isDir);
  });

  ipcMain.handle('change-dest-folder', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'select destination folder',
      properties: ['openDirectory']
    })
    if (!canceled) {
      settings.setSync('uploaddir', filePaths[0]);
      return true
    }
    return false
  });

  ipcMain.handle('get-autoaccept', (_ev) => {
    if (settings.getSync('autoaccept') === undefined) {
      settings.setSync('autoaccept', true);
    }
    return settings.getSync('autoaccept');
  });

  ipcMain.handle('set-autoaccept', (_ev, value) => {
    settings.setSync('autoaccept', value);
    return true;
  });

  ipcMain.on('send-chat-message', (_ev, message) => {
    broadcastChatMessage(message);
  });


  await startServerOnPort(port);
  console.log('Server is on following address');
  
  const getClassifiedData = () => {
    const { wifi, lan } = getClassifiedInterfaces();
    return { wifi, lan, port };
  };

  ipcMain.handle('get-interfaces', () => getClassifiedData());
  mainWindow.webContents.addListener('did-finish-load', () => {
    mainWindow.webContents.send('interfaces', getClassifiedData());
  })

  const ipChangeDetector = new IPChangeDectector();
  ipChangeDetector.addListener('ipChanged', () => {
    mainWindow.webContents.send('interfaces', getClassifiedData());
  });

  const classified = getClassifiedInterfaces();
  classified.wifi.forEach(w => console.log(`   [Wi-Fi] http://${w.ip}:${port}`));
  classified.lan.forEach(l => console.log(`   [LAN] http://${l.ip}:${port}`));

  ipcMain.handle('get-address', (_ev) => {
    const { wifi, lan } = getClassifiedInterfaces();
    return [wifi, lan];
  });

  Menu.setApplicationMenu(null);
  // and load the index.html of the app.
  mainWindow.loadFile(path.join(import.meta.dirname, 'ui', 'index.html'));
  // await mainWindow.loadURL('http://localhost:3001');
  // Open the DevTools
  // mainWindow.webContents.openDevTools();
  return mainWindow;
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(async () => {
  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });

  const mainWindow = await createWindow();
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
