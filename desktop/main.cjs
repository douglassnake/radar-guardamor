const { app, BrowserWindow, Menu, shell, session } = require('electron');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { HOME, isAppUrl, isExternalUrl } = require('./navigation.cjs');

const smoke = process.argv.includes('--smoke-test');
const desktopCss = readFileSync(path.join(__dirname, 'desktop.css'), 'utf8');
let win;
let navigatingHome = false;

function openExternal(url) {
  if (isExternalUrl(url)) shell.openExternal(url).catch(console.error);
}
async function showHome() {
  if (!win || win.isDestroyed() || navigatingHome) return;
  navigatingHome = true;
  try { await win.loadURL(HOME); }
  catch (e) {
    console.warn('Radar indisponível:', e.message);
    if (win && !win.isDestroyed()) await win.loadFile(path.join(__dirname, 'offline.html')).catch(console.error);
  } finally { navigatingHome = false; }
}
function refresh() {
  if (!win || win.isDestroyed()) return;
  showHome();
}
function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Radar', submenu: [
      { label: 'Início', accelerator: 'Ctrl+Home', click: showHome },
      { label: 'Atualizar', accelerator: 'F5', click: refresh },
      { label: 'Avisos INMET', click: () => openExternal('https://avisos.inmet.gov.br/') },
      { type: 'separator' }, { label: 'Sair', role: 'quit' }
    ] },
    { label: 'Exibir', submenu: [
      { label: 'Ampliar', role: 'zoomIn' }, { label: 'Reduzir', role: 'zoomOut' },
      { label: 'Tamanho original', role: 'resetZoom' }, { type: 'separator' },
      { label: 'Tela cheia', role: 'togglefullscreen' }
    ] },
    { label: 'Ajuda', submenu: [
      { label: 'Abrir versão web', click: () => openExternal(HOME) },
      { label: 'Suporte', click: () => openExternal(HOME + 'support.html') },
      { label: 'Privacidade', click: () => openExternal(HOME + 'privacy.html') }
    ] }
  ]));
}
async function createWindow() {
  win = new BrowserWindow({
    title: 'Radar Guarda-Mor', width: 1320, height: 900,
    minWidth: 640, minHeight: 480, backgroundColor: '#061727',
    show: !smoke, autoHideMenuBar: false,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, sandbox: true,
      webSecurity: true, allowRunningInsecureContent: false
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, legacyUrl) => {
    const url = event.url || legacyUrl;
    if (!isAppUrl(url)) { event.preventDefault(); openExternal(url); }
  });
  win.webContents.on('will-redirect', (event, legacyUrl) => {
    const url = event.url || legacyUrl;
    if (event.isMainFrame !== false && !isAppUrl(url)) event.preventDefault();
  });
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  win.webContents.on('did-finish-load', () => {
    if (isAppUrl(win.webContents.getURL())) win.webContents.insertCSS(desktopCss).catch(console.error);
  });
  win.on('closed', () => { win = null; });
  if (smoke) {
    await win.loadFile(path.join(__dirname, 'offline.html'));
    const ok = await win.webContents.executeJavaScript("document.title === 'Radar Guarda-Mor' && typeof require === 'undefined' && !!document.querySelector('main')");
    app.exit(ok ? 0 : 1);
  } else {
    buildMenu();
    await showHome();
  }
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    return createWindow();
  }).catch(e => { console.error(e); app.exit(1); });
  app.on('window-all-closed', () => app.quit());
}
