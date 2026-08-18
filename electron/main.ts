import { app, BrowserWindow, ipcMain } from "electron";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

process.env.VITE_PUBLIC = app.isPackaged
  ? process.env.DIST
  : path.join(process.env.DIST, "../public");

let win: BrowserWindow | null;
// ----------------------------------------------------------------------
// ZMQ Client Setup
// ----------------------------------------------------------------------
// ZeroMQ IPC transport is POSIX-only; use TCP loopback on Windows.
const DEFAULT_ZMQ_ENDPOINT =
const zmqClient = new ZMQClient({
  endpoint: process.env.ZMQ_ENDPOINT || DEFAULT_ZMQ_ENDPOINT,
  timeout: parseInt(process.env.ZMQ_TIMEOUT || "100000"),
});

async function connectZMQ() {
  try {
    await zmqClient.connect();
    console.log("[Main] ZMQ Connected");
  } catch (error) {
    console.error("[Main] ZMQ Connection Failed:", error);
  }
}

// ----------------------------------------------------------------------
// IPC Handlers
// ----------------------------------------------------------------------

ipcMain.handle("pcb-action", async (event, action: string, payload: any, origin: any) => {
  console.log(`[Main] Received action: ${action}`);
  console.log(`[Main] Received payload: ${JSON.stringify(payload)}`);
  console.log(`[Main] Received origin: ${origin}`);
  if (!zmqClient.isConnected()) {
    try {
      await connectZMQ();
    } catch (e) {
      return {
        status: 500,
        message: "Could not connect to ZMQ server",
      };
    }
  }

  // Map actionName to specific ZMQClient method (handling plural discrepancies)
  let methodName: string = action;
  if (action === 'deleteComponents') methodName = 'deleteComponent';
  if (action === 'rotateComponents') methodName = 'rotateComponent';

  const hasMethod = typeof zmqClient[methodName] === 'function';

  return new Promise((resolve) => {
    const success = (response: any) => {
      console.log(`[Main] ZMQ Response for ${action} received`);
      resolve({
        status: response.status || 0,
        message: "Success",
        data: response.data || response,
      });
    };

    const failure = (error: any) => {
      console.error(`[Main] ZMQ Request for ${action} Failed:`, error);
      resolve({
        status: 500,
        message: typeof error === "string" ? error : "Internal Server Error",
      });
    };

    if (hasMethod && (action === 'closeProject')) {
      zmqClient[methodName](origin || Origin.FOOTPRINT, success, failure);
    } else if (hasMethod) {
      zmqClient[methodName](payload || {}, origin || Origin.FOOTPRINT, success, failure);
    } else {
      const requestId = `req-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      zmqClient.sendRequest(
        {
          type: action,
          requestId,
          payload: action === 'closeProject' ? undefined : payload || {},
        },
        success,
        failure,
      );
    }
  });
});



// ----------------------------------------------------------------------
// Window Creation
// ----------------------------------------------------------------------

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, "preload-custom.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  // Test active push message to Renderer-process.
  win.webContents.on("did-finish-load", () => {
    win?.webContents.send("main-process-message", new Date().toLocaleString());
  });

  // Forward console logs to terminal
  win.webContents.on(
    "console-message",
    (event, level, message, line, sourceId) => {
      const levels = ["DEBUG", "INFO", "WARN", "ERROR"];
      console.log(
        `[Renderer][${levels[level]}] ${message} (${sourceId}:${line})`,
      );
    },
  );

  // Log IPC errors
  win.webContents.on("render-process-gone", (event, details) => {
    console.error("[Main] Renderer process gone:", details);
  });

  win.webContents.on("did-fail-load", (event, errorCode, errorDescription) => {
    console.error("[Main] Failed to load:", errorCode, errorDescription);
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    // win.loadFile('dist/index.html')
    win.loadFile(path.join(process.env.DIST || "", "index.html"));
  }
}

// ----------------------------------------------------------------------
// App Lifecycle
// ----------------------------------------------------------------------

// Handle SIGTERM/SIGINT (e.g. kill from terminal) so they go through app.quit()
process.on("SIGTERM", () => app.quit());
process.on("SIGINT", () => app.quit());

let quitting = false;
app.on("before-quit", (e) => {
  if (quitting || !zmqClient || !zmqClient.isConnected()) return;
  e.preventDefault();
  quitting = true;
  console.log("[Main] Disconnecting ZeroMQ client...");

  // Safety net: force-exit after 3 s if disconnect hangs
  const forceExit = setTimeout(() => {
    console.warn("[Main] ZMQ disconnect timed out — forcing exit");
    app.exit(0);
  }, 3000);

  zmqClient
    .disconnect()
    .catch((err: any) => console.error("[Main] Error disconnecting ZeroMQ:", err))
    .finally(() => {
      clearTimeout(forceExit);
      app.exit(0);
    });
});

app.on("window-all-closed", () => {
  console.log("[Main] window-all-closed event triggered");
  if (process.platform !== "darwin") {
    console.log("[Main] Quitting app");
    app.quit();
  }
});

app.on("activate", () => {
  console.log("[Main] activate event triggered");
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.whenReady().then(async () => {
  console.log("[Main] App ready");
  await connectZMQ(); // Connect on startup
  createWindow();
});
