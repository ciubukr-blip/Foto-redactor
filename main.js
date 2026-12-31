'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, session, Menu } = require('electron');
const { spawn } = require('child_process'), fs = require('fs'), fsp = fs.promises, path = require('path'), os = require('os');
const RAW = /\.(nef|nrw|arw|sr2|srf|cr2|cr3|crw|dng|raf|orf|rw2|pef)$/i, IMG = /\.(jpe?g|tiff?|png|webp)$/i;
const DEC = path.join(app.isPackaged ? path.join(process.resourcesPath, 'bin') : path.join(__dirname, 'bin'), process.platform === 'win32' ? 'rawdec.exe' : 'rawdec');
if (process.env.NATIV_DATA && !app.isPackaged) app.setPath('userData', process.env.NATIV_DATA);
app.commandLine.appendSwitch('disable-background-networking'); app.commandLine.appendSwitch('disable-component-update');
// Chromium's own background services get a dead proxy and no DNS, so nothing can leave the computer.
app.commandLine.appendSwitch('proxy-server', 'http://127.0.0.1:1'); app.commandLine.appendSwitch('proxy-bypass-list', '<-loopback>'); app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND , EXCLUDE 127.0.0.1');
let win; const argFiles = a => a.slice(1).filter(x => (RAW.test(x) || IMG.test(x)) && fs.existsSync(x)).map(x => path.resolve(x));
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', (_, a) => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); win.webContents.send('open', argFiles(a)); } });
function decoder(args) {
  return new Promise((ok, no) => {
    const c = spawn(DEC, args, { windowsHide: true }), out = []; let n = 0, err = '';
    c.stdout.on('data', d => { out.push(d); n += d.length; }); c.stderr.on('data', d => err += d); c.on('error', no);
    c.on('close', code => code ? no(Error(err.trim() || 'Decoder error ' + code)) : ok(Buffer.concat(out, n)));
  });
}
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const readJson = async (f, d) => { try { return JSON.parse(await fsp.readFile(f, 'utf8')); } catch { return d; } };
const queue = new Map(); let wn = 0; // writes to one file run in order; a half-written file is never left behind
const writeSafe = (f, d) => { const run = async () => { const t = `${f}.tmp${process.pid}-${++wn}`; try { await fsp.writeFile(t, d); await fsp.rename(t, f); } catch (e) { await fsp.rm(t, { force: true }).catch(() => {}); throw e; } }; const p = (queue.get(f) || Promise.resolve()).catch(() => {}).then(run); queue.set(f, p); return p; };
const side = f => f + '.nativ';
const H = {
  decode: (_, f) => decoder(['decode', f]), thumb: (_, f) => decoder(['thumb', f]), nx: async (_, f) => /\.(nef|nrw)$/i.test(f) ? require('./src/nx2.js').readNx(await fsp.readFile(f)) : null, read: (_, f) => fsp.readFile(f),
  list: async (_, d) => { const o = { dir: d, dirs: [], files: [] }; for (const e of await fsp.readdir(d, { withFileTypes: true })) { if (e.name.startsWith('.') || e.name.startsWith('$')) continue; const p = path.join(d, e.name); if (e.isDirectory()) o.dirs.push({ name: e.name, path: p }); else if (RAW.test(e.name) || IMG.test(e.name)) { try { const s = await fsp.stat(p); o.files.push({ name: e.name, path: p, size: s.size, time: s.mtimeMs, locked: !(s.mode & 0o200), raw: RAW.test(e.name), side: await readJson(side(p), null) }); } catch {} } } const c = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }); o.dirs.sort(c); o.files.sort(c); return o; },
  rename: async (_, f, name) => { // photo and its edits move together; nothing is ever overwritten
    if (!name || /[\\/:*?"<>|]/.test(name) || /^\.|[. ]$/.test(name)) throw Error('BADNAME'); const to = path.join(path.dirname(f), name); if (to === f) return f; const free = async p => { try { return p.toLowerCase() === (p === to ? f : side(f)).toLowerCase() || !(await fsp.stat(p)); } catch { return true; } };
    if (!await free(to) || !await free(side(to))) throw Error('EXISTS'); await queue.get(side(f))?.catch(() => {}); await fsp.rename(f, to); if (fs.existsSync(side(f))) try { await fsp.rename(side(f), side(to)); } catch (e) { await fsp.rename(to, f); throw e; } return to; },
  protect: async (_, f, on) => { const m = (await fsp.stat(f)).mode; await fsp.chmod(f, on ? m & ~0o222 : m | 0o200); },
  mkdir: async (_, d, name) => { if (!name || /[\\/:*?"<>|]/.test(name) || /^\.|[. ]$/.test(name)) throw Error('BADNAME'); const p = path.join(d, name); if (fs.existsSync(p)) throw Error('EXISTS'); await fsp.mkdir(p); },
  bigJpeg: async (_, f) => { // the full-size JPEG of a Canon CR3 (first track), which the decoder does not hand out
    if (!/\.cr3$/i.test(f)) return null; const h = await fsp.open(f, 'r'); try {
      const size = (await h.stat()).size, rd = async (p, n) => { const b = Buffer.alloc(Math.min(n, size - p)); await h.read(b, 0, b.length, p); return b; }; let moov = null;
      for (let p = 0; p + 16 <= size;) { const b = await rd(p, 16); let n = b.readUInt32BE(0); if (n === 1) n = Number(b.readBigUInt64BE(8)); if (n < 8) break; if (b.toString('latin1', 4, 8) === 'moov') { if (n < 5e7) moov = await rd(p, n); break; } p += n; }
      const kid = (b, t) => { for (let p = 8; b && p + 8 <= b.length;) { const n = b.readUInt32BE(p); if (n < 8) return null; if (b.toString('latin1', p + 4, p + 8) === t) return b.subarray(p, p + n); p += n; } return null; }, st = ['trak', 'mdia', 'minf', 'stbl'].reduce(kid, moov), z = kid(st, 'stsz'), c = kid(st, 'co64'); if (!z || !c) return null;
      const len = z.readUInt32BE(12) || z.readUInt32BE(20), at = Number(c.readBigUInt64BE(16)); if (len < 1e5 || len > 1e8 || at + len > size) return null; const j = await rd(at, len); return j[0] === 0xff && j[1] === 0xd8 ? j : null;
    } catch { return null; } finally { await h.close(); } },
  roots: async () => { const r = [['Pictures', app.getPath('pictures')], ['Desktop', app.getPath('desktop')], ['Home', os.homedir()]].filter(x => fs.existsSync(x[1])).map(([name, p]) => ({ name, path: p })); if (process.platform === 'win32') for (let i = 65; i < 91; i++) { const d = String.fromCharCode(i) + ':\\'; try { await fsp.access(d); r.push({ name: d, path: d, drive: true }); } catch {} } else r.push({ name: '/', path: '/', drive: true }); return r; },
  sideGet: (_, f) => readJson(side(f), null), sideSet: (_, f, d) => writeSafe(side(f), JSON.stringify(d)),
  settings: () => readJson(settingsFile(), {}), setSettings: async (_, d) => { await fsp.mkdir(app.getPath('userData'), { recursive: true }); await writeSafe(settingsFile(), JSON.stringify(d)); },
  openFiles: async () => (await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Photos', extensions: ['nef', 'nrw', 'arw', 'sr2', 'cr2', 'cr3', 'dng', 'raf', 'orf', 'rw2', 'jpg', 'jpeg', 'tif', 'tiff', 'png'] }, { name: 'All', extensions: ['*'] }] })).filePaths,
  openDir: async () => (await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] })).filePaths[0],
  saveAs: async (_, def, ext) => (await dialog.showSaveDialog(win, { defaultPath: def, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] })).filePath,
  openAny: async (_, ext) => (await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: ext, extensions: [ext] }] })).filePaths[0],
  write: (_, f, d) => writeSafe(f, d), exists: (_, f) => fs.existsSync(f), join: (_, ...a) => path.join(...a), reveal: (_, f) => shell.showItemInFolder(f),
  confirm: async (_, message, buttons) => (await dialog.showMessageBox(win, { type: 'question', message, buttons, cancelId: buttons.length - 1, noLink: true })).response,
  full: () => win.setFullScreen(!win.isFullScreen()), print: () => new Promise(r => win.webContents.print({ printBackground: true }, r)), quit: () => { win.destroy(); app.quit(); },
  start: () => argFiles(process.argv), version: () => app.getVersion(),
};
for (const k in H) ipcMain.handle(k, H[k]);
app.whenReady().then(() => {
  session.defaultSession.setSpellCheckerDictionaryDownloadURL('file:///'); session.defaultSession.setSpellCheckerLanguages([]); session.defaultSession.setSpellCheckerEnabled(false); // would otherwise download dictionaries
  // Fully local: the program has no network access at all.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['*://*/*', 'ws://*/*', 'wss://*/*'] }, (_, cb) => cb({ cancel: true }));
  session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false));
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({ width: 1500, height: 940, minWidth: 1000, minHeight: 640, show: false, backgroundColor: '#8a8a8a', icon: path.join(__dirname, 'build/icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  win.once('ready-to-show', () => { if (!process.env.NATIV_TEST) win.maximize(); win.show(); }); win.loadFile('src/index.html');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', e => e.preventDefault());
  win.on('close', e => { e.preventDefault(); win.webContents.send('closing'); });
  win.webContents.on('render-process-gone', () => win.destroy());
  if (process.env.NATIV_TEST && !app.isPackaged) require(path.resolve(process.env.NATIV_TEST))(win, app);
});
app.on('window-all-closed', () => app.quit());
