import express from 'express';
import { Server } from 'socket.io';
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import { createWriteStream, existsSync } from 'node:fs';
import path from 'node:path';
import archiver from 'archiver';
import cors from 'cors';
import settings from 'electron-settings';
import { ipcMain } from 'electron';

export const app = express();
export const server = createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*"
    }
});

function getCrossPlatformBasename(filepath) {
    const normalized = filepath.replace(/\\/g, '/');
    const parts = normalized.split('/');
    return parts.pop() || parts.pop() || '';
}

async function getFilesRecursively(dir, relativeTo = dir) {
    let results = [];
    const list = await fs.readdir(dir, { withFileTypes: true });
    for (const item of list) {
        const fullPath = path.join(dir, item.name);
        if (item.isDirectory()) {
            const subResults = await getFilesRecursively(fullPath, relativeTo);
            results = results.concat(subResults);
        } else {
            const size = (await fs.stat(fullPath)).size;
            const relPath = path.relative(relativeTo, fullPath).replace(/\\/g, '/');
            results.push({
                name: item.name,
                relativePath: relPath,
                absolutePath: fullPath,
                size
            });
        }
    }
    return results;
}

app.use(cors({
    origin: "*"
}));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Serve static frontend client files
const staticFilesDir = path.resolve(import.meta.dirname, 'static');
app.use(express.static(staticFilesDir));

// GET endpoint to query current uploaded bytes of a file for resume support
app.get('/api/upload/status', async (req, res) => {
    try {
        const fileId = req.query.fileId;
        if (!fileId) {
            return res.status(400).send('Missing fileId');
        }
        const uploaddir = settings.getSync('uploaddir');
        const tempFilePath = path.join(uploaddir, '.tmp', `upload-${fileId}`);
        if (existsSync(tempFilePath)) {
            const stats = await fs.stat(tempFilePath);
            return res.json({ uploadedBytes: stats.size });
        } else {
            return res.json({ uploadedBytes: 0 });
        }
    } catch (err) {
        console.error('Error getting upload status:', err);
        res.status(500).send(err.message);
    }
});

// POST raw binary chunk uploader
app.post('/api/upload/chunk', async (req, res) => {
    try {
        const fileId = req.headers['x-file-id'];
        const fileName = decodeURIComponent(req.headers['x-file-name']); // Relative path
        const chunkIndex = parseInt(req.headers['x-chunk-index']);
        const totalChunks = parseInt(req.headers['x-total-chunks']);

        if (!fileId || !fileName || isNaN(chunkIndex) || isNaN(totalChunks)) {
            return res.status(400).send('Missing upload headers');
        }

        const uploaddir = settings.getSync('uploaddir');
        const targetPath = path.resolve(uploaddir, fileName);

        // Path traversal validation
        if (!targetPath.startsWith(path.resolve(uploaddir))) {
            return res.status(400).send('Path traversal detected');
        }

        // Write chunk to a temp file in same directory structure to ensure instant rename
        const tempDir = path.join(uploaddir, '.tmp');
        await fs.mkdir(tempDir, { recursive: true });
        const tempFilePath = path.join(tempDir, `upload-${fileId}`);

        const flags = chunkIndex === 0 ? 'w' : 'a';
        const writeStream = createWriteStream(tempFilePath, { flags });

        req.pipe(writeStream);

        writeStream.on('finish', async () => {
            if (chunkIndex + 1 === totalChunks) {
                try {
                    await fs.mkdir(path.dirname(targetPath), { recursive: true });
                    await fs.rename(tempFilePath, targetPath);

                    app.locals?.mainWindow.webContents.send('upload-complete', {
                        fileId,
                        fileName,
                        path: targetPath
                    });

                    res.status(200).json({ status: 'completed', path: targetPath });
                } catch (err) {
                    console.error('Error moving temp file to destination:', err);
                    res.status(500).send('Failed to finalize file transfer');
                }
            } else {
                res.status(200).json({ status: 'chunk_received', nextChunk: chunkIndex + 1 });
            }
        });

        writeStream.on('error', (err) => {
            console.error('WriteStream error:', err);
            res.status(500).send('Failed to write chunk data');
        });
    } catch (err) {
        console.error('Chunk upload error:', err);
        res.status(500).send(err.message);
    }
});

// GET file download endpoint supporting range queries
app.get('/api/download', async (req, res) => {
    try {
        const filepath = req.query.p;
        if (!filepath) {
            return res.status(400).send('Missing file path p');
        }

        try {
            await fs.access(filepath, fs.constants.R_OK);
        } catch {
            return res.status(404).send('File not found or inaccessible');
        }

        const stats = await fs.stat(filepath);
        if (stats.isDirectory()) {
            res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(path.basename(filepath))}.zip"`);
            res.setHeader('Content-Type', 'application/zip');
            const archive = archiver('zip', { store: true });
            archive.directory(filepath, path.basename(filepath));
            archive.pipe(res);
            archive.finalize();
            return;
        }

        const filename = getCrossPlatformBasename(filepath);
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
        res.sendFile(path.resolve(filepath), { acceptRanges: true });
    } catch (err) {
        console.error('Download error:', err);
        res.status(500).send(err.message);
    }
});

// GET folder metadata (recursive file list)
app.get('/api/folder-metadata', async (req, res) => {
    try {
        const filepath = req.query.p;
        if (!filepath) {
            return res.status(400).send('Missing path parameter p');
        }
        const stats = await fs.stat(filepath);
        if (!stats.isDirectory()) {
            return res.status(400).send('Path is not a directory');
        }

        const files = await getFilesRecursively(filepath);
        res.json({
            folderName: getCrossPlatformBasename(filepath),
            files
        });
    } catch (err) {
        console.error('Folder metadata retrieval error:', err);
        res.status(500).send(err.message);
    }
});

let activeClients = [];

io.on('connection', (socket) => {
    const userAgent = socket.handshake.headers['user-agent'] || 'Unknown Device';
    const ip = socket.handshake.address;
    const clientInfo = { id: socket.id, userAgent, ip };
    activeClients.push(clientInfo);

    app.locals?.mainWindow?.webContents?.send('clients-updated', activeClients);

    socket.on('disconnect', () => {
        activeClients = activeClients.filter(c => c.id !== socket.id);
        app.locals?.mainWindow?.webContents?.send('clients-updated', activeClients);
    });

    socket.on('chat-message', (msg) => {
        socket.broadcast.emit('chat-message', msg);
        app.locals?.mainWindow?.webContents?.send('chat-message', msg);
    });

    socket.on('request-upload-permission', (data) => {
        app.locals?.mainWindow?.webContents?.send('request-upload-permission', {
            socketId: socket.id,
            ...data
        });
    });

    socket.on('transfer-progress', (data) => {
        app.locals?.mainWindow?.webContents?.send('transfer-progress', data);
    });

    socket.on('cancel-transfer', (data) => {
        app.locals?.mainWindow?.webContents?.send('cancel-transfer', data);
    });
});

ipcMain.on('respond-upload-permission', (_ev, { socketId, fileId, allowed }) => {
    const targetSocket = io.sockets.sockets.get(socketId);
    if (targetSocket) {
        targetSocket.emit('upload-permission-response', { fileId, allowed });
    }
});

export function broadcastFilesDownload(filePaths, isDir) {
    io.emit('downloadFiles', filePaths.map(file => ({
        name: getCrossPlatformBasename(file),
        path: file,
        isDir
    })));
}

export function broadcastChatMessage(msg) {
    io.emit('chat-message', msg);
}

export default function startServerOnPort(port) {
    return new Promise((resolve) => server.listen(port, '0.0.0.0', () => {
        resolve();
    }));
}