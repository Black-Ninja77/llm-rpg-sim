const { app, BrowserWindow, ipcMain, safeStorage } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const fsSync = require('node:fs');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');

// The renderer is a small 2D interface; software rendering avoids GPU driver startup faults.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-gpu-compositing');
app.commandLine.appendSwitch('disable-features', 'Vulkan,UseSkiaRenderer');

const crashLog = path.join(os.tmpdir(), 'llm-rpg-simulation-electron-startup.log');
function logStartup(message) {
  try { fsSync.appendFileSync(crashLog, `${new Date().toISOString()} ${message}\n`); } catch { /* diagnostics must not block startup */ }
}
process.on('uncaughtException', (error) => logStartup(`uncaught ${error.stack || error}`));
process.on('unhandledRejection', (error) => logStartup(`rejection ${String(error)}`));
app.on('render-process-gone', (_event, _webContents, details) => logStartup(`renderer-gone ${JSON.stringify(details)}`));
app.on('child-process-gone', (_event, details) => logStartup(`child-gone ${JSON.stringify(details)}`));
logStartup(`starting electron=${process.versions.electron} chromium=${process.versions.chrome} node=${process.versions.node} packaged=${app.isPackaged}`);

const isDev = !app.isPackaged;
const dataFile = () => path.join(app.getPath('userData'), 'secrets.json');
const saveDbFile = () => path.join(app.getPath('userData'), 'simulation.sqlite');
let saveDb;
function database() {
  if (!saveDb) {
    fsSync.mkdirSync(app.getPath('userData'), { recursive: true });
    saveDb = new DatabaseSync(saveDbFile());
    saveDb.exec('CREATE TABLE IF NOT EXISTS appointments (id TEXT PRIMARY KEY, data_json TEXT NOT NULL)');
  }
  return saveDb;
}
const fixtureRoot = () => isDev
  ? path.resolve(__dirname, '../../../fixtures/first-playable-world')
  : path.join(process.resourcesPath, 'fixtures/first-playable-world');

function assertSecureStorage() {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('OS-backed secure storage is unavailable on this device.');
  }
}

ipcMain.handle('rpg:get-world', async () => JSON.parse(await fs.readFile(path.join(fixtureRoot(), 'world.json'), 'utf8')));
ipcMain.handle('rpg:get-schedules', async () => {
  const scheduleDir = path.join(fixtureRoot(), 'schedules');
  const files = ['alice-daily.yaml', 'bob-daily.yaml', 'clara-daily.yaml'];
  return Promise.all(files.map(async (filename) => ({ content: await fs.readFile(path.join(scheduleDir, filename), 'utf8') })));
});
ipcMain.handle('rpg:get-appointments', () => database().prepare('SELECT data_json FROM appointments ORDER BY id').all().map((row) => JSON.parse(row.data_json)));
ipcMain.handle('rpg:save-appointment', (_event, appointment) => {
  if (!appointment || typeof appointment.id !== 'string') throw new Error('Invalid appointment record.');
  database().prepare('INSERT INTO appointments(id,data_json) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data_json=excluded.data_json').run(appointment.id, JSON.stringify(appointment));
  return true;
});
ipcMain.handle('rpg:secure-storage-available', () => safeStorage.isEncryptionAvailable());
ipcMain.handle('rpg:set-api-key', async (_event, apiKey) => {
  assertSecureStorage();
  if (typeof apiKey !== 'string') throw new Error('API key must be text.');
  const encrypted = apiKey ? safeStorage.encryptString(apiKey).toString('base64') : '';
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  await fs.writeFile(dataFile(), JSON.stringify({ apiKey: encrypted }), { encoding: 'utf8', mode: 0o600 });
  return true;
});
ipcMain.handle('rpg:get-api-key', async () => {
  assertSecureStorage();
  try {
    const value = JSON.parse(await fs.readFile(dataFile(), 'utf8'));
    return value.apiKey ? safeStorage.decryptString(Buffer.from(value.apiKey, 'base64')) : '';
  } catch (error) {
    if (error && error.code === 'ENOENT') return '';
    throw error;
  }
});

async function createWindow() {
  logStartup('creating BrowserWindow');
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#0f1117',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  if (isDev && process.env.RPG_SIM_DEV_SERVER) await window.loadURL(process.env.RPG_SIM_DEV_SERVER);
  else {
    const fileUrl = require('node:url').pathToFileURL(path.join(__dirname, '../dist/index.html')).href;
    await window.loadURL(fileUrl);
  }
  logStartup('renderer document loaded');
}

app.whenReady().then(async () => {
  logStartup('app ready');
  await createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) void createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { saveDb?.close(); });
